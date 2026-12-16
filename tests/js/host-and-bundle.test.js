import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { Script, createContext } from 'node:vm';
import { createOceanApiHandlers } from '../../src/api/routes.js';
import { createRunsStore } from '../../src/api/runs-store.js';
import { apply as applyHost } from '../../src/index.js';
import { resolvePythonExecutable } from '../../src/runtime/python-bridge.js';
import { TOOL_SPECS } from '../../src/tools/catalog.js';

const ROOT = resolve(import.meta.dirname, '..', '..');

test('host plugin registers 18 ocean tools with presentationMeta, 3 skills, system prompt, and clean disposal', () => {
  const disposers = [];
  const tools = [];
  const skills = [];
  const prompts = [];
  const routes = [];

  const runEffect = fn => {
    if (typeof fn === 'function') {
      const cleanup = fn();
      if (typeof cleanup === 'function') disposers.push(cleanup);
    }
    return () => {};
  };

  const ctx = {
    effect: runEffect,
    inject(deps, cb) {
      if (deps.includes('connection')) {
        cb({
          effect: runEffect,
          connection: { fetch: { register: r => { routes.push(r); return () => {}; } } },
        });
      }
    },
    tools: { register: t => { tools.push(t); return () => {}; } },
    skills: { register: s => { skills.push(s); return () => {}; } },
    systemPrompt: { section: p => { prompts.push(p); return () => {}; } },
    workingDirectory: { ensure: async () => ROOT },
    subprocess: {},
  };

  applyHost(ctx);

  assert.equal(tools.length, Object.keys(TOOL_SPECS).length);
  assert.equal(tools.length, 18);
  for (const t of tools) {
    assert.ok(t.name.startsWith('ocean_'));
    assert.equal(typeof t.output.presentationMeta, 'function');
    const meta = t.output.presentationMeta({}, { action: 'sample', summary: { ok: 1 }, manifest: { run_id: 'r1' } });
    assert.ok(meta.oceandshCard);
    assert.deepStrictEqual(meta, JSON.parse(JSON.stringify(meta)));
    assert.equal(Object.hasOwn(meta.oceandshCard, 'citations'), false);
  }
  assert.equal(skills.length, 3);
  assert.equal(prompts.length, 1);
  assert.equal(routes.length, 7);

  for (const d of disposers) d();
});

test('API handlers execute sample + inspect, serve PNG artifact, and reject path traversal', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'oceandsh-api-'));
  try {
    const runsStore = createRunsStore();
    const handlers = createOceanApiHandlers({
      subprocess: null,
      bootstrap: { getStatus: async () => ({ ready: Boolean(resolvePythonExecutable()), bootstrap: { status: 'idle' } }) },
      runsStore,
      defaultCwd: workDir,
    });

    const sampleRes = await handlers.run.handler(new Request('http://localhost/api/oceandsh/run', {
      method: 'POST',
      body: JSON.stringify({ action: 'sample', cwd: workDir }),
    }));
    assert.equal(sampleRes.status, 'ok');

    const plotRes = await handlers.run.handler(new Request('http://localhost/api/oceandsh/run', {
      method: 'POST',
      body: JSON.stringify({ action: 'plot', cwd: workDir, path: sampleRes.summary.primary_path, kind: 'map', variable: 'sst' }),
    }));
    assert.ok(plotRes.artifact_urls.figure_png);

    const artUrl = new URL(plotRes.artifact_urls.figure_png, 'http://localhost');
    const imgResp = await handlers.artifact.handler(new Request(artUrl));
    assert.equal(imgResp.status, 200);
    assert.equal(imgResp.headers.get('content-type'), 'image/png');

    await assert.rejects(
      () => handlers.artifact.handler(new Request(`http://localhost/api/oceandsh/artifact?runId=${plotRes.manifest.run_id}&file=../../secret.txt`)),
      /Invalid artifact/,
    );
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('client bundle registers companion Right-Sidebar Ocean Studio without hijacking main panel', () => {
  const bundlePath = join(ROOT, 'client', 'dist', 'panel.js');
  assert.ok(existsSync(bundlePath), 'client/dist/panel.js must be built');
  const code = readFileSync(bundlePath, 'utf8');

  let loadedModule = null;
  const mockReact = {
    createElement: () => null,
    Fragment: Symbol('Fragment'),
    forwardRef: fn => fn,
    memo: fn => fn,
    useEffect: () => {},
    useState: v => [typeof v === 'function' ? v() : v, () => {}],
    useRef: v => ({ current: v }),
    useCallback: fn => fn,
    useMemo: fn => fn(),
    useSyncExternalStore: (_s, g) => g(),
  };

  const sandbox = createContext({
    window: {
      __ModuleLoader__: {
        load(mod) {
          loadedModule = mod;
        },
      },
    },
    document: {
      createElement: () => ({ setAttribute: () => {}, remove: () => {} }),
      head: { appendChild: () => {} },
    },
    console,
    setTimeout,
    clearTimeout,
  });

  new Script(code, { filename: 'client/dist/panel.js' }).runInContext(sandbox);
  assert.ok(loadedModule && loadedModule.id === 'oceandsh');

  const exports = loadedModule.factory(id => {
    if (id === 'react') return mockReact;
    if (id === 'react-dom') return {};
    throw new Error(`Unexpected external require: ${id}`);
  });

  const injectedSlots = [];
  const registeredSlots = [];
  const registeredTabTypes = [];

  const mockCtx = {
    effect: fn => {
      if (typeof fn === 'function') fn();
      return () => {};
    },
    inject: (_deps, cb) => cb(mockCtx),
    sidebarRightTabs: { register: def => { registeredTabTypes.push(def); return () => {}; } },
    sidebarRight: { openTab: () => {} },
    sessions: { retain: () => ({ binding: {}, release: () => {} }) },
    conversation: { input: { requestDraftInitialization: () => 'applied' } },
    uiWorkspace: { openSession: () => {} },
    slots: {
      inject(slotName, cb) {
        injectedSlots.push(slotName);
        const out = cb();
        if (out && typeof out[Symbol.iterator] === 'function') {
          for (const _ of out) { /* exhaust generator */ }
        }
        return () => {};
      },
      register(opts, comp) {
        registeredSlots.push({ opts, comp });
        return () => {};
      },
    },
  };

  exports.apply(mockCtx);

  // Critical UX invariant: NEVER cover the chat transcript via sidebar.panellist or main
  assert.equal(injectedSlots.includes('main'), false);
  assert.equal(injectedSlots.includes('sidebar.panellist'), false);

  assert.ok(injectedSlots.includes('sidebar.right.pane.tab'));
  assert.ok(injectedSlots.includes('sidebar.right.pane.tab.title'));
  assert.ok(injectedSlots.includes('conversation.session.header.utilities'));
  assert.ok(injectedSlots.includes('conversation.input.left'));
  assert.ok(injectedSlots.includes('conversation.hero.options'));
  assert.ok(injectedSlots.includes('tool.call.toolview'));
  assert.ok(injectedSlots.includes('conversation.session.panel.section'));
  assert.equal(registeredTabTypes[0].id, 'oceandsh/studio');
  assert.equal(registeredSlots.filter(s => s.opts.name === 'tool.call.toolview').length, 18);
});

test('repository passes English-only gate and npm pack dry-run includes required bundle files', () => {
  execFileSync(process.execPath, [join(ROOT, 'scripts', 'verify-english.mjs')], { cwd: ROOT, stdio: 'pipe' });
  const packOut = process.platform === 'win32'
    ? execFileSync(process.env.ComSpec || 'cmd.exe', ['/c', 'npm', 'pack', '--dry-run', '--json'], { cwd: ROOT, encoding: 'utf8' })
    : execFileSync('npm', ['pack', '--dry-run', '--json'], { cwd: ROOT, encoding: 'utf8' });
  const [packInfo] = JSON.parse(packOut);
  const paths = new Set(packInfo.files.map(f => f.path));
  assert.ok(paths.has('src/index.js'));
  assert.ok(paths.has('client/dist/panel.js'));
  assert.ok(paths.has('cordis.patch.yml'));
  assert.ok(paths.has('pyproject.toml'));
});
