import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildSync } from 'esbuild';
import { apply } from '../../src/index.js';
import { createRunsStore } from '../../src/api/runs-store.js';

function harness(cwd, testContext) {
  const tools = {}, routes = {}, prompts = {};
  const ctx = {
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') testContext.after(dispose); },
    inject(_deps, cb) { cb(ctx); },
    tools: { register(tool) { tools[tool.name] = tool; } },
    skills: { register() {} },
    systemPrompt: { section(prompt) { prompts[prompt.name] = prompt; } },
    workingDirectory: { ensure: async () => cwd },
    connection: { fetch: { register(route) { routes[route.path] = route; } } },
  };
  apply(ctx);
  const session = id => ({ header: { id } });
  return {
    execute: (name, params) => tools[name].execute(params, {
      agent: { session: session('A') }, signal: new AbortController().signal,
    }),
    prompt: id => prompts['oceandsh:live-context'].text({ session: session(id) }),
    fetch(url, init) {
      const req = new Request(new URL(url, 'http://localhost'), init);
      return routes[new URL(req.url).pathname].fetch(req);
    },
  };
}

test('DSH tool callbacks, Python, session prompts, SSE, artifacts and restored pins agree', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'ocean-live-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const { fetch, execute, prompt } = harness(cwd, t);
  const api = async (endpoint, body, id = 'A') => {
    const res = await fetch('/api/oceandsh/' + endpoint + '?sessionId=' + id,
      body ? { method: 'POST', body: JSON.stringify(body) } : undefined);
    assert.equal(res.status, 200);
    return (await res.json()).data;
  };
  await api('context', { cwd, bbox: [112, 12, 118, 18], activeVariable: 'oxygen', activeTimeIndex: 6 });
  assert.match(prompt('A'), /112, 12, 118, 18/);
  assert.match(prompt('A'), /variable=oxygen, time_index=6/);
  assert.doesNotMatch(prompt('B'), /oxygen/);
  const response = await fetch('/api/oceandsh/events?sessionId=A');
  const reader = response.body.getReader();
  const events = [];
  const drain = (async () => {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      const [name, data] = new TextDecoder().decode(value).trim().split('\n');
      if (data) events.push([name.slice(7), JSON.parse(data.slice(6))]);
    }
  })();
  try {
    const sample = await execute('ocean_sample', {});
    const path = sample.summary.files.spatial_field;
    const args = { path, kind: 'map', variable: 'temp', time_index: 1, depth_index: 1 };
    const { run } = await execute('ocean_plot', args);
    assert.equal(run.params.depth_index, 1);
    assert.equal(run.source, 'agent');
    assert.match(prompt('A'), /variable=temp, time_index=1, depth_index=1/);
    assert.match(prompt('A'), /Ready Workbench Datasets by Module:/);
    assert.match(prompt('A'), /argo=.*argo/i);
    assert.match(prompt('A'), /forecast=.*hindcast/i);
    const savedOverlay = (await api('context')).mapOverlayUrl;
    assert.ok(savedOverlay, 'plot run should record mapOverlayUrl');
    await api('context', { activePath: sample.summary.files.argo_profile });
    assert.equal((await api('context')).mapOverlayUrl, savedOverlay, 'switching activePath must preserve mapOverlayUrl');
    const png = await fetch(run.artifactUrls.figure_png);
    assert.equal(png.status, 200);
    assert.ok((await png.arrayBuffer()).byteLength > 500);
    await api('pin', { runId: run.runId, pinned: true });
    const restored = createRunsStore('A');
    restored.hydrateFromDisk(cwd);
    assert.equal(restored.getPinned()[0].source, 'agent');
    assert.equal(restored.getPinned()[0].runId, run.runId);
    await api('context', { cwd }, 'B');
    assert.deepEqual((await api('runs', null, 'B')).runs, []);
    await execute('ocean_studio_focus', { tab: 'analysis', sub_lab: 'argo', active_path: sample.summary.files.argo_profile });
    assert.equal((await api('context')).activeSubLab, 'argo');
    await assert.rejects(execute('ocean_studio_focus', { bbox: [0, 5, 3, -4] }), /bounds/);
    assert.ok(events.some(([name, value]) => name === 'activity' && value.some(a => a.status === 'running' && a.action === 'plot')));
    assert.ok(events.some(([name, value]) => name === 'run' && value.run.runId === run.runId));
    assert.ok(events.some(([name, value]) => name === 'activity' && value.some(a => a.status === 'error')));
  } finally {
    await reader.cancel();
    await drain;
  }
});

test('Studio follows new plot runs, respects pause and ignores late events after switching sessions', async () => {
  const { outputFiles } = buildSync({
    entryPoints: ['client/state/studioStore.ts'], platform: 'node', bundle: true, format: 'cjs', write: false,
  });
  let stream;
  class EventSource {
    constructor() { stream = this; }
    addEventListener(name, handler) { this[name] = value => handler({ data: JSON.stringify(value) }); }
    close() { this.closed = true; }
  }
  const module = {};
  const mockDatasets = [
    { path: 'o.nc', name: 'o.nc', kind: 'grid_4d', modifiedAt: '2026-01-01T00:00:00Z', header: { kind: 'grid_4d', has_latlon: true, variables: [{ name: 'temp', dims: ['time', 'lat', 'lon'] }] } },
    { path: 'orig.nc', name: 'orig.nc', kind: 'grid_4d', modifiedAt: '2026-01-01T00:00:00Z', header: { kind: 'grid_4d', has_latlon: true, variables: [{ name: 'sst', dims: ['time', 'lat', 'lon'] }] } },
  ];
  const fetch = async () => Response.json({ ok: true, data: { updatedBy: 'init', datasets: mockDatasets } });
  new Function('module', 'EventSource', 'fetch', outputFiles[0].text)(module, EventSource, fetch);
  const studio = module.exports;
  studio.connectStudio('A');
  await new Promise(resolve => setImmediate(resolve));
  const run = { action: 'plot', source: 'agent', createdAt: '2026-01-01', runId: 'r1', cwd: '', primaryDatasetPath: 'o.nc',
    params: { time_index: 4, depth_index: 2 }, summary: { variable: 'temp', kind: 'map',
      spatial_bounds: { west: 110, south: 10, east: 120, north: 20 } },
    artifactUrls: { overlay_png: '/api/oceandsh/artifact?runId=r1&file=overlay.png' } };
  stream.run({ run, runs: [run] });
  const state = studio.getStudioState();
  assert.equal(state.activeTab, 'visual');
  assert.equal(state.scopedPaths.visual, 'o.nc');
  assert.equal(state.activeTimeIndex, 4);
  assert.equal(state.activeDepthIndex, 2);
  assert.equal(state.mapOverlayByPath['o.nc']?.url, run.artifactUrls.overlay_png);
  assert.equal(state.dataMapPath, 'o.nc');
  studio.selectScopedDataset('schema', 'other.nc');
  assert.equal(studio.getStudioState().mapOverlayUrl, run.artifactUrls.overlay_png, 'switching scoped dataset must preserve map overlay');
  studio.patchStudio({ mapOverlayUrl: '', mapOverlayBounds: null, activePath: 'other.nc' });
  studio.openRun(run, false);
  assert.equal(studio.getStudioState().mapOverlayUrl, run.artifactUrls.overlay_png, 'openRun must restore cached map overlay');
  studio.patchStudio({ lastAutoSwitch: { slot: 'visual', previousPath: 'orig.nc', nextPath: 'fcst.nc', action: 'forecast' } });
  assert.equal(studio.getStudioState().lastAutoSwitch?.previousPath, 'orig.nc');
  await studio.undoLastAutoSwitch();
  assert.equal(studio.getStudioState().lastAutoSwitch, null);
  assert.equal(studio.getStudioState().scopedPaths.visual, 'orig.nc');
  studio.patchStudio({ followAgent: false, activeTab: 'research' });
  const next = { ...run, runId: 'r2' };
  stream.run({ run: next, runs: [next, run] });
  assert.equal(studio.getStudioState().activeTab, 'research');
  assert.equal(studio.getStudioState().runs.length, 2);
  assert.equal(studio.getStudioState().lastResults.plot.runId, 'r1');
  studio.patchStudio({ followAgent: true });
  const missed = { ...run, runId: 'r3', createdAt: '2026-01-02' };
  stream.runs({ runs: [missed, next, run] });
  assert.equal(studio.getStudioState().lastResults.plot.runId, 'r3');
  const prev = stream;
  studio.connectStudio('B');
  prev.run({ run, runs: [run] });
  assert.ok(prev.closed);
  assert.equal(studio.getStudioState().runs.length, 0);
  studio.disconnectStudio();
});
