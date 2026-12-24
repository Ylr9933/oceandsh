import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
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

test('host plugin registers 22 ocean tools with presentationMeta, 3 OceanGPT skills, 2 system prompts, and clean disposal', () => {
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
  assert.equal(tools.length, 22);
  for (const t of tools) {
    assert.ok(t.name.startsWith('ocean_'));
    assert.equal(typeof t.output.presentationMeta, 'function');
    const meta = t.output.presentationMeta({}, { action: 'sample', summary: { ok: 1 }, manifest: { run_id: 'r1' } });
    assert.ok(meta.oceandshCard);
    assert.deepStrictEqual(meta, JSON.parse(JSON.stringify(meta)));
    assert.equal(Object.hasOwn(meta.oceandshCard, 'citations'), false);
  }
  assert.equal(skills.length, 3);
  assert.deepStrictEqual(skills.map(s => s.name), ['ocean-data', 'ocean-analysis', 'ocean-forecast']);
  assert.equal(prompts.length, 2);
  assert.equal(prompts[0].name, 'oceandsh:scientist');
  assert.equal(prompts[1].name, 'oceandsh:live-context');
  assert.equal(routes.length, 12);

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
      querySelector: () => null,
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
  assert.equal(registeredSlots.filter(s => s.opts.name === 'tool.call.toolview').length, 22);
});

test('contextStore, SSE events stream, save_script safety, and disk run hydration work end-to-end', async () => {
  const { createContextStore } = await import('../../src/api/context-store.js');
  const workDir = mkdtempSync(join(tmpdir(), 'oceandsh-ctx-'));
  try {
    const contextStore = createContextStore(workDir);
    const runsStore = createRunsStore();
    const handlers = createOceanApiHandlers({
      subprocess: null,
      bootstrap: { getStatus: async () => ({ ready: Boolean(resolvePythonExecutable()), bootstrap: { status: 'idle' } }) },
      runsStore,
      contextStore,
      defaultCwd: workDir,
    });

    // 1. Update live context via POST /api/oceandsh/context and verify dynamic prompt formatting
    const ctxResp = await handlers.context.handler(new Request('http://localhost/api/oceandsh/context', {
      method: 'POST',
      body: JSON.stringify({
        selectedBasinId: 'kuroshio',
        bbox: [122, 22, 148, 38],
        activeVariable: 'sst',
        activeTab: 'analysis',
      }),
    }));
    assert.equal(ctxResp.selectedBasinId, 'kuroshio');
    assert.deepStrictEqual(ctxResp.bbox, [122, 22, 148, 38]);
    const promptSection = contextStore.formatForAgentPrompt();
    assert.ok(promptSection.includes('kuroshio'));
    assert.ok(promptSection.includes('[122, 22, 148, 38]'));

    // 2. Run a sample through /api/oceandsh/run -> syncs contextStore + persists manifest on disk
    const sampleRes = await handlers.run.handler(new Request('http://localhost/api/oceandsh/run', {
      method: 'POST',
      body: JSON.stringify({ action: 'sample', cwd: workDir }),
    }));
    assert.equal(sampleRes.status, 'ok');
    assert.ok(contextStore.get().activePath);

    // 2b. Verify POST /api/oceandsh/workspace returns enriched NetCDF headers per file
    const wsRes = await handlers.workspace.handler(new Request('http://localhost/api/oceandsh/workspace', {
      method: 'POST',
      body: JSON.stringify({ cwd: workDir }),
    }));
    const gridFile = wsRes.datasets.find(d => d.path === sampleRes.summary.primary_path);
    assert.ok(gridFile?.header, 'workspace route must enrich datasets with header metadata');
    assert.equal(gridFile.header.kind, 'grid_4d');
    assert.equal(gridFile.origin, 'benchmark');
    assert.equal(gridFile.role, 'grid');
    assert.equal(gridFile.isDerived, false);
    assert.ok(gridFile.relativePath.startsWith('data/ocean/benchmark/'), `Expected benchmark storage under data/ocean/benchmark/, got ${gridFile.relativePath}`);
    assert.ok(gridFile.header.variables.some(v => v.name === 'sst'));

    // 2c. Verify QARTOD QC outputs are variable-scoped, marked derived_qc, and NEVER classified as hindcast
    const qcRes = await handlers.run.handler(new Request('http://localhost/api/oceandsh/run', {
      method: 'POST',
      body: JSON.stringify({ action: 'quality', cwd: workDir, path: sampleRes.summary.primary_path, variable: 'sst', lower: -2.0, upper: 40.0 }),
    }));
    assert.ok(qcRes.artifacts.dataset_nc.includes('qc_sst_'), `Expected variable-scoped QC filename, got ${qcRes.artifacts.dataset_nc}`);
    const wsAfterQc = await handlers.workspace.handler(new Request('http://localhost/api/oceandsh/workspace', {
      method: 'POST',
      body: JSON.stringify({ cwd: workDir }),
    }));
    const qcEntry = wsAfterQc.datasets.find(d => d.path === qcRes.artifacts.dataset_nc);
    assert.ok(qcEntry, 'QC output must be discoverable in workspace');
    assert.equal(qcEntry.origin, 'derived_qc');
    assert.equal(qcEntry.role, 'derived_qc');
    assert.equal(qcEntry.isDerived, true);
    assert.notEqual(qcEntry.header?.kind, 'hindcast', 'QC flag output must never be classified as hindcast');
    assert.ok(qcEntry.displayLabel.startsWith('qc(sst)'), `Expected qc(sst) display label, got ${qcEntry.displayLabel}`);
    const hindcastEntry = wsAfterQc.datasets.find(d => d.path === sampleRes.summary.files.forecast_hindcast);
    assert.equal(hindcastEntry?.role, 'hindcast');
    assert.equal(hindcastEntry?.isDerived, false);

    // 3. Re-hydrate a brand new runsStore from disk & verify non-default plot filenames survive
    const curPlot = await handlers.run.handler(new Request('http://localhost/api/oceandsh/run', {
      method: 'POST',
      body: JSON.stringify({ action: 'plot', cwd: workDir, path: sampleRes.summary.primary_path, kind: 'currents', bg_var: 'ssh' }),
    }));
    assert.ok(curPlot.artifact_urls.figure_png);
    const secPlot = await handlers.run.handler(new Request('http://localhost/api/oceandsh/run', {
      method: 'POST',
      body: JSON.stringify({ action: 'plot', cwd: workDir, path: sampleRes.summary.primary_path, kind: 'section', variable: 'temp' }),
    }));
    assert.ok(secPlot.artifact_urls.figure_png);

    const hydratedStore = createRunsStore();
    hydratedStore.hydrateFromDisk(workDir);
    assert.ok(hydratedStore.list().some(r => r.runId === sampleRes.manifest.run_id));
    const rehydratedCur = hydratedStore.list().find(r => r.runId === curPlot.manifest.run_id);
    const rehydratedSec = hydratedStore.list().find(r => r.runId === secPlot.manifest.run_id);
    assert.ok(rehydratedCur?.artifactUrls?.figure_png, 'currents.png must survive disk hydration');
    assert.ok(rehydratedCur?.artifactUrls?.figure_pdf, 'currents.pdf must survive disk hydration');
    assert.ok(rehydratedSec?.artifactUrls?.figure_png, 'section.png must survive disk hydration');

    // 3b. Verify /api/oceandsh/coastlines serves valid GeoJSON FeatureCollection
    const coast = await handlers.coastlines.handler(new Request('http://localhost/api/oceandsh/coastlines'));
    assert.equal(coast.type, 'FeatureCollection');
    assert.ok(Array.isArray(coast.features) && coast.features.length > 500);

    // 4. Verify SSE /api/oceandsh/events stream emits initial snapshot
    const abort = new AbortController();
    const sseResp = await handlers.events.handler(new Request('http://localhost/api/oceandsh/events', { signal: abort.signal }));
    assert.equal(sseResp.status, 200);
    assert.ok(sseResp.headers.get('content-type').includes('text/event-stream'));
    const reader = sseResp.body.getReader();
    const chunk = await reader.read();
    const text = new TextDecoder().decode(chunk.value);
    assert.ok(text.includes('event: context'));
    abort.abort();

    // 5. Verify /api/oceandsh/config persists OceanGPT Key safely without exposing raw secret
    const prevCfgPath = process.env.OCEANGPT_CONFIG_PATH;
    const prevEnvKey = process.env.OCEANGPT_API_KEY;
    process.env.OCEANGPT_CONFIG_PATH = join(workDir, 'oceangpt-config.json');
    delete process.env.OCEANGPT_API_KEY;
    try {
      const cfgInit = await handlers.config.handler(new Request('http://localhost/api/oceandsh/config'));
      assert.equal(cfgInit.mode, 'byok');
      assert.equal(cfgInit.configured, false);

      const secretKey = 'ogpt-secret-test-key-987654321';
      const cfgSaved = await handlers.config.handler(new Request('http://localhost/api/oceandsh/config', {
        method: 'POST',
        body: JSON.stringify({ apiKey: secretKey, apiBase: 'https://api.oceangpt.org/v1' }),
      }));
      assert.equal(cfgSaved.mode, 'oceangpt');
      assert.equal(cfgSaved.configured, true);
      assert.equal(JSON.stringify(cfgSaved).includes(secretKey), false, 'Raw OceanGPT Key must never be returned by API');
      assert.ok(cfgSaved.keyPreview.endsWith('4321'));

      const cfgCleared = await handlers.config.handler(new Request('http://localhost/api/oceandsh/config', {
        method: 'POST',
        body: JSON.stringify({ clear: true }),
      }));
      assert.equal(cfgCleared.mode, 'byok');
      assert.equal(cfgCleared.configured, false);
    } finally {
      if (prevCfgPath === undefined) delete process.env.OCEANGPT_CONFIG_PATH;
      else process.env.OCEANGPT_CONFIG_PATH = prevCfgPath;
      if (prevEnvKey !== undefined) process.env.OCEANGPT_API_KEY = prevEnvKey;
    }

    // 6. Verify /api/oceandsh/save_script writes workspace script & blocks path traversal
    const saveOk = await handlers.save_script.handler(new Request('http://localhost/api/oceandsh/save_script', {
      method: 'POST',
      body: JSON.stringify({ cwd: workDir, filename: 'analysis_mhw.py', content: 'print("hello ocean")\n' }),
    }));
    assert.ok(saveOk.savedPath.endsWith('analysis_mhw.py'));

    await assert.rejects(
      () => handlers.save_script.handler(new Request('http://localhost/api/oceandsh/save_script', {
        method: 'POST',
        body: JSON.stringify({ cwd: workDir, filename: '../evil.py', content: 'x = 1' }),
      })),
      /Invalid/,
    );
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('client TSX contains zero native <select> elements, zero <OceanSelect> dropdowns in studio views, and zero canned prompt templates', () => {
  const tsxFiles = [];
  function walk(dir) {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, ent.name);
      if (ent.isDirectory() && ent.name !== 'dist' && ent.name !== 'node_modules') {
        walk(p);
      } else if (ent.isFile() && ent.name.endsWith('.tsx')) {
        tsxFiles.push(p);
      }
    }
  }
  walk(join(ROOT, 'client'));
  assert.ok(tsxFiles.length > 0);
  for (const file of tsxFiles) {
    const src = readFileSync(file, 'utf8');
    assert.equal(/<select[\s>]/i.test(src), false, `Native <select> forbidden in ${file}`);
    if (file.includes('studio')) {
      assert.equal(src.includes('<OceanSelect'), false, `Dropdown <OceanSelect> forbidden in Studio view ${file}`);
    }
  }

  const bundle = readFileSync(join(ROOT, 'client', 'dist', 'panel.js'), 'utf8');
  assert.equal(bundle.includes('Use ocean-scientist:'), false, 'Canned Use ocean-scientist prompt forbidden');
  assert.equal(bundle.includes('with ocean_inspect'), false, 'Canned Inspect prompt forbidden');
  assert.ok(bundle.includes('\u6d77\u6d0b\u5de5\u4f5c\u53f0') && bundle.includes('OceanGPT Studio'), 'Bundle must ship both zh and en UI dictionaries');

  // Verify feature-driven scoped selection invariants (no global ribbon, no unsafe hindcast fallback)
  const studioShell = readFileSync(join(ROOT, 'client', 'studio', 'OceanStudio.tsx'), 'utf8');
  assert.equal(studioShell.includes('oc-dataset-ribbon'), false, 'Global flat dataset ribbon must stay removed');
  const forecastMod = readFileSync(join(ROOT, 'client', 'studio', 'modules', 'ForecastModule.tsx'), 'utf8');
  assert.ok(forecastMod.includes('forecast_eval'), 'ForecastModule must strictly filter by forecast_eval scope');
  assert.equal(forecastMod.includes('variables?.length || 0) >= 2'), false, 'Unsafe non-hindcast fallback forbidden');

  // Verify agent guidance does not advertise unbundled Cartopy and documents Unicode-safe NetCDF loading
  const guidanceSrc = readFileSync(join(ROOT, 'src', 'tools', 'guidance.js'), 'utf8');
  assert.equal(guidanceSrc.includes('gsw/Cartopy'), false, 'Must not advertise unbundled Cartopy in skill description');
  assert.ok(guidanceSrc.includes('h5netcdf'), 'Must document engine="h5netcdf" for Windows non-ASCII NetCDF paths');
  assert.ok(guidanceSrc.includes('draw_land_mask'), 'Must document built-in draw_land_mask helper');

  // Verify in-module history galleries, strict plot-kind matching, dirty-state hints, compare mode, ROI bridge, and lineage
  const visualMod = readFileSync(join(ROOT, 'client', 'studio', 'modules', 'VisualModule.tsx'), 'utf8');
  assert.ok(visualMod.includes('<PlotHistoryStrip'), 'VisualModule must expose saved plot filmstrip gallery');
  assert.ok(visualMod.includes("lastPlot.summary?.kind || 'map') === plotKind"), 'VisualModule must match displayed figure by plot kind');
  assert.ok(visualMod.includes('<FigureCompareStage'), 'VisualModule must support side-by-side figure comparison');
  assert.ok(visualMod.includes('doesRoiNarrowDataset'), 'VisualModule must offer ROI-to-subset bridge');
  assert.ok(visualMod.includes('plotParamsDirty'), 'VisualModule must warn on stale plot parameters');
  const analysisMod = readFileSync(join(ROOT, 'client', 'studio', 'modules', 'AnalysisModule.tsx'), 'utf8');
  assert.ok(analysisMod.includes('<AnalysisHistoryCard'), 'AnalysisModule must expose saved analysis records card');
  assert.ok(analysisMod.includes('doesRoiNarrowDataset'), 'AnalysisModule must offer ROI-to-subset bridge in Schema tab');
  assert.ok(analysisMod.includes('argoDirty') && analysisMod.includes('extremesDirty'), 'AnalysisModule must show dirty-state recompute hints');
  const dataMod = readFileSync(join(ROOT, 'client', 'studio', 'modules', 'DataModule.tsx'), 'utf8');
  assert.ok(dataMod.includes('<LineageStrip'), 'DataModule must render data lineage strip');
  assert.ok(dataMod.includes('dataMapPath'), 'DataModule must isolate map focus path');
  const researchMod = readFileSync(join(ROOT, 'client', 'studio', 'modules', 'ResearchModule.tsx'), 'utf8');
  assert.ok(researchMod.includes('<LineageStrip'), 'ResearchModule must render data lineage strip');
  assert.equal(researchMod.includes("oceangraph_installed ? t('lab.ogLinked'"), false, 'ResearchModule must not show contradictory readiness badge');
  const lineageMod = readFileSync(join(ROOT, 'client', 'components', 'LineageStrip.tsx'), 'utf8');
  assert.ok(lineageMod.includes('directRuns') && lineageMod.includes('branches'), 'LineageStrip must separate parallel runs from derived branches');
  assert.ok(visualMod.includes('oc-visual-workspace') && visualMod.includes('scale_mode'), 'VisualModule must support responsive split layout and color scale mode');
  assert.ok(analysisMod.includes('coverage_pct') && analysisMod.includes('oc-events-table'), 'AnalysisModule must show QC coverage rate and structured events table');
  assert.ok(dataMod.includes('mapCollapsed') && dataMod.includes('oc-bbox-editor'), 'DataModule must support collapsible map and exact bounds editor');

  // Verify en.ts and zh.ts share 100% identical translation keys
  const enSrc = readFileSync(join(ROOT, 'client', 'i18n', 'en.ts'), 'utf8');
  const zhSrc = readFileSync(join(ROOT, 'client', 'i18n', 'zh.ts'), 'utf8');
  const extractKeys = txt => [...txt.matchAll(/^\s*'([^']+)'\s*:/gm)].map(m => m[1]);
  const enKeys = new Set(extractKeys(enSrc));
  const zhKeys = new Set(extractKeys(zhSrc));
  for (const k of enKeys) assert.ok(zhKeys.has(k), `Missing zh translation for key: ${k}`);
  for (const k of zhKeys) assert.ok(enKeys.has(k), `Extra zh translation key not in en.ts: ${k}`);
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
