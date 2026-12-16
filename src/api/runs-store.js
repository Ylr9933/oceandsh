import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';

const ACTION_TITLES = {
  sample: 'South China Sea Reference Suite',
  download: 'NOAA Satellite SST Download',
  erddap_search: 'ERDDAP Catalog Discovery',
  float: 'Argo Float Profile Retrieval',
  float_search: 'Argo Basin Float Discovery',
  inspect: 'CF Metadata Inspection',
  subset: 'Lossless NetCDF Subset',
  summary: 'Area-Weighted Ocean Summary',
  quality: 'QARTOD Quality Control',
  plot: 'Oceanographic Visualization',
  argo: 'Argo TEOS-10 Hydrography',
  events: 'Marine Extremes Detection',
  evaluate: 'Forecast Skill & Taylor Evaluation',
  code: 'Reproducible Code Script',
  reproduce: 'Experiment Replication Check',
  report: 'Research Brief Dossier',
  oceangraph: 'OceanGraph Literature & XiHe',
  studio_focus: 'Ocean Studio Focus Update',
};

function buildHumanTitle(action, result = {}) {
  const base = ACTION_TITLES[action] || action.replaceAll('_', ' ');
  const s = result.summary || {};
  if (action === 'plot') {
    const kindMap = { map: 'Spatial Map', currents: 'Surface Currents', section: 'Vertical Section', timeseries: 'Time Series' };
    const kLabel = kindMap[s.kind] || 'Plot';
    const subject = s.kind === 'currents' && s.bg_var ? `${s.bg_var} + currents` : (s.variable || '');
    return subject ? `${kLabel} · ${subject}` : kLabel;
  }
  if (action === 'quality' && s.variable) return `QARTOD QC · ${s.variable}`;
  if (action === 'summary' && s.variable) return `Ocean Summary · ${s.variable}`;
  if (action === 'events' && s.variable) return `${String(s.mode || 'MHW').toUpperCase()} Detection · ${s.variable}`;
  if (action === 'evaluate' && s.best_rmse_model) return `Forecast Evaluation · Best: ${s.best_rmse_model}`;
  if (action === 'argo' && s.station?.lat !== undefined) return `Argo TEOS-10 · ${s.station.lat.toFixed(1)}°, ${s.station.lon.toFixed(1)}°`;
  return base;
}

/**
 * Persistent run ledger and safe artifact resolver backed by <cwd>/artifacts/ocean/manifests.
 */
export function createRunsStore() {
  const runs = new Map();
  const order = [];
  const pinnedIds = new Set();
  const hydratedDirs = new Set();
  const listeners = new Set();
  let activeArtifactRoot = '';

  function emit(evt) {
    for (const fn of listeners) {
      try {
        fn(evt);
      } catch {
        // Ignore disconnected listeners
      }
    }
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }

  function persistPins() {
    if (!activeArtifactRoot) return;
    try {
      const dir = resolve(activeArtifactRoot, 'artifacts', 'ocean');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, '.studio-pins.json'), JSON.stringify({ pinnedIds: Array.from(pinnedIds) }, null, 2), 'utf8');
    } catch {
      // Non-fatal if workspace is read-only
    }
  }

  function decorateArtifacts(result) {
    const runId = result?.manifest?.run_id;
    const runDir = result?.manifest?.run_dir;
    if (!runId || !runDir) return result;

    const artifacts = { ...(result.artifacts || {}) };
    const urls = {};
    for (const [key, val] of Object.entries(artifacts)) {
      if (typeof val === 'string' && existsSync(val)) {
        const rel = relative(runDir, val).replace(/\\/g, '/');
        if (!rel.startsWith('..') && !isAbsolute(rel)) {
          urls[key] = `/api/oceandsh/artifact?runId=${encodeURIComponent(runId)}&file=${encodeURIComponent(rel)}`;
        }
      }
    }
    return { ...result, artifact_urls: urls };
  }

  function insertEntry(entry) {
    runs.set(entry.runId, entry);
    const idx = order.indexOf(entry.runId);
    if (idx !== -1) order.splice(idx, 1);
    order.unshift(entry.runId);
    order.sort((a, b) => String(runs.get(b)?.createdAt || '').localeCompare(String(runs.get(a)?.createdAt || '')));
    while (order.length > 50) {
      const oldest = order.pop();
      if (oldest && !pinnedIds.has(oldest)) runs.delete(oldest);
    }
  }

  function hydrateFromDisk(cwd) {
    if (!cwd) return;
    const root = resolve(cwd);
    activeArtifactRoot = root;
    if (hydratedDirs.has(root)) return;
    hydratedDirs.add(root);

    const oceanDir = join(root, 'artifacts', 'ocean');
    if (!existsSync(oceanDir)) return;

    const pinsFile = join(oceanDir, '.studio-pins.json');
    if (existsSync(pinsFile)) {
      try {
        const parsed = JSON.parse(readFileSync(pinsFile, 'utf8'));
        for (const id of parsed?.pinnedIds || []) {
          if (typeof id === 'string') pinnedIds.add(id);
        }
      } catch {
        // Ignore corrupt pins file
      }
    }

    let entries = [];
    try {
      entries = readdirSync(oceanDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const d of entries) {
      if (!d.isDirectory()) continue;
      const runDir = join(oceanDir, d.name);
      const mPath = join(runDir, 'manifest.json');
      if (!existsSync(mPath)) continue;
      try {
        const m = JSON.parse(readFileSync(mPath, 'utf8'));
        if (!m?.run_id || !m?.action || runs.has(m.run_id)) continue;
        const artifacts = {};
        for (const out of m.outputs || []) {
          if (!out?.path || !existsSync(out.path)) continue;
          const name = basename(out.path).toLowerCase();
          if (name === 'overlay.png') artifacts.overlay_png = out.path;
          else if (name === 'ts_diagram.png') artifacts.ts_figure_png = out.path;
          else if (name === 'ts_diagram.pdf') artifacts.ts_figure_pdf = out.path;
          else if (name === 'figure.png' || (name.endsWith('.png') && !artifacts.figure_png)) artifacts.figure_png = out.path;
          else if (name === 'figure.pdf' || (name.endsWith('.pdf') && !artifacts.figure_pdf)) artifacts.figure_pdf = out.path;
          else if (name === 'report.html') artifacts.report_html = out.path;
          else if (name === 'report.md') artifacts.report_md = out.path;
          else if (name.endsWith('.nc') && !artifacts.dataset_nc) artifacts.dataset_nc = out.path;
        }
        const fakeResult = decorateArtifacts({ action: m.action, summary: m.summary || {}, artifacts, manifest: m });
        const entry = {
          runId: m.run_id,
          action: m.action,
          status: 'ok',
          createdAt: m.created_utc || '',
          runDir,
          manifestPath: mPath,
          sessionId: null,
          cwd: root,
          inputPath: m.inputs?.[0]?.path || null,
          primaryDatasetPath: m.summary?.primary_path || m.summary?.path || artifacts.dataset_nc || m.inputs?.[0]?.path || null,
          humanTitle: buildHumanTitle(m.action, { summary: m.summary }),
          summary: m.summary || {},
          warnings: m.warnings || [],
          artifacts,
          artifactUrls: fakeResult.artifact_urls || {},
          citations: null,
          code: null,
          plan: null,
          pinned: pinnedIds.has(m.run_id),
        };
        insertEntry(entry);
      } catch {
        // Ignore partial manifests
      }
    }
  }

  function record(result, meta = {}) {
    if (meta.cwd) {
      activeArtifactRoot = resolve(meta.cwd);
      hydrateFromDisk(meta.cwd);
    }
    const decorated = decorateArtifacts(result);
    const runId = decorated?.manifest?.run_id;
    if (!runId) return decorated;

    const inputPath = meta.inputPath || decorated.manifest?.inputs?.[0]?.path || null;
    const primaryDatasetPath =
      decorated.summary?.primary_path ||
      decorated.summary?.path ||
      decorated.artifacts?.dataset_nc ||
      inputPath ||
      null;

    const entry = {
      runId,
      action: decorated.action,
      status: decorated.status,
      createdAt: decorated.manifest.created_utc || new Date().toISOString(),
      runDir: decorated.manifest.run_dir,
      manifestPath: decorated.manifest.manifest_path,
      sessionId: meta.sessionId || null,
      cwd: meta.cwd || null,
      inputPath,
      primaryDatasetPath,
      humanTitle: buildHumanTitle(decorated.action, decorated),
      summary: decorated.summary || {},
      warnings: decorated.warnings || [],
      artifacts: decorated.artifacts || {},
      artifactUrls: decorated.artifact_urls || {},
      citations: decorated.citations || null,
      code: decorated.code || null,
      plan: decorated.plan || null,
      pinned: pinnedIds.has(runId),
    };

    insertEntry(entry);
    emit({ type: 'run', run: entry, result: { ...decorated, run: entry } });

    return {
      ...decorated,
      run: entry,
    };
  }

  function list(limit = 30) {
    return order.slice(0, limit).map(id => {
      const item = runs.get(id);
      return item ? { ...item, pinned: pinnedIds.has(id) } : null;
    }).filter(Boolean);
  }

  function setPinned(runId, pinned) {
    if (!runs.has(runId)) {
      throw new Error(`Run '${runId}' not found in active OceanDSH session ledger.`);
    }
    if (pinned) pinnedIds.add(runId);
    else pinnedIds.delete(runId);
    const entry = runs.get(runId);
    entry.pinned = pinned;
    persistPins();
    emit({ type: 'pin', runId, pinned, pinnedIds: Array.from(pinnedIds) });
    return { ...entry };
  }

  function getPinned() {
    return Array.from(pinnedIds).map(id => runs.get(id)).filter(Boolean);
  }

  function resolveArtifactFile(runId, fileName) {
    let entry = runs.get(runId);
    if (!entry && activeArtifactRoot) {
      hydratedDirs.delete(resolve(activeArtifactRoot));
      hydrateFromDisk(activeArtifactRoot);
      entry = runs.get(runId);
    }
    if (!entry || !entry.runDir) {
      throw new Error(`Unknown runId '${runId}'.`);
    }
    const cleanName = String(fileName || '').trim();
    if (!cleanName || cleanName.includes('..') || cleanName.startsWith('/') || cleanName.startsWith('\\')) {
      throw new Error('Invalid artifact file path.');
    }
    const base = resolve(entry.runDir);
    const target = resolve(base, cleanName);
    const rel = relative(base, target);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
      throw new Error('Artifact path escapes run directory.');
    }
    if (!existsSync(target)) {
      throw new Error(`Artifact file '${basename(target)}' not found.`);
    }
    return target;
  }

  return { record, list, setPinned, getPinned, resolveArtifactFile, decorateArtifacts, hydrateFromDisk, subscribe };
}
