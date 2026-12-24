import { t } from '../i18n';
import { apiUrl, setApiSession, oceanApi, patchSharedContext } from '../api/client';
import {
  getPreferredSlotForDataset,
  pickDefaultDatasetForScope,
  type ScopedSlot,
} from '../utils/datasetCatalog';

export type StudioTabId = 'data' | 'visual' | 'analysis' | 'forecast' | 'research' | 'observatory' | 'reports';

export function normalizeStudioTab(tab?: string | null): 'data' | 'visual' | 'analysis' | 'forecast' | 'research' {
  switch (tab) {
    case 'visual':
    case 'plots':
      return 'visual';
    case 'analysis':
    case 'explore':
      return 'analysis';
    case 'forecast':
      return 'forecast';
    case 'reports':
    case 'brief':
    case 'research':
      return 'research';
    case 'data':
    case 'observatory':
    case 'atlas':
    default:
      return 'data';
  }
}

export interface DatasetHeaderVariable {
  name: string;
  dims: string[];
  units?: string | null;
}

export interface DatasetHeaderInfo {
  path?: string;
  kind: 'argo' | 'hindcast' | 'grid_4d' | 'grid_3d' | 'grid_2d' | 'timeseries' | 'tabular' | 'derived_qc' | 'unreadable' | string;
  role?: 'grid' | 'argo' | 'timeseries' | 'hindcast' | 'derived_qc' | 'derived_subset' | 'other' | string;
  is_derived?: boolean;
  flag_only?: boolean;
  origin_hint?: 'local' | 'noaa' | 'argo' | 'benchmark' | 'derived_qc' | 'derived_subset' | string;
  display_label?: string | null;
  summary_badge: string;
  dimensions?: Record<string, number>;
  variables: DatasetHeaderVariable[];
  variable_count?: number;
  has_time?: boolean;
  has_depth?: boolean;
  has_currents?: boolean;
  has_latlon?: boolean;
  has_argo_adjusted?: boolean;
  has_argo_raw?: boolean;
  vertical_kind?: string | null;
  vertical_name?: string | null;
}

export interface WorkspaceDataset {
  name: string;
  path: string;
  relativePath: string;
  ext: string;
  bytes: number;
  modifiedAt: string;
  kind: string;
  role?: string;
  origin?: string;
  isDerived?: boolean;
  displayLabel?: string;
  runAction?: string;
  runCreatedAt?: string;
  runVariable?: string;
  sourceFile?: string;
  header?: DatasetHeaderInfo;
}

export interface Activity {
  id: string;
  createdAt: string;
  action: string;
  source: string;
  status: string;
  error?: string;
}

export interface OceanRunEntry {
  source: string;
  params?: Record<string, any>;
  runId: string;
  action: string;
  status: string;
  createdAt: string;
  cwd?: string;
  runDir: string;
  manifestPath: string;
  inputPath?: string | null;
  primaryDatasetPath?: string | null;
  humanTitle?: string;
  summary: Record<string, any>;
  warnings: string[];
  artifacts: Record<string, string>;
  artifactUrls: Record<string, string>;
  citations?: any[] | null;
  code?: { python: string; matlab: string; audit: any } | null;
  plan?: any | null;
  pinned: boolean;
}

export interface DiscoveredFloat {
  wmo: string;
  dac: string;
  cycle: number;
  mode: string;
  lat: number;
  lon: number;
  time: string;
  region?: string;
}

export interface ScopedPaths {
  visual: string;
  schema: string;
  argo: string;
  extremes: string;
  forecast: string;
}

export interface MapOverlayEntry {
  url: string;
  bounds: [number, number, number, number];
  meta: { variable?: string; units?: string; vmin?: number; vmax?: number; cmap?: string } | null;
}

export interface LastAutoSwitch {
  slot: ScopedSlot;
  previousPath: string;
  nextPath: string;
  action: string;
}

export interface StudioState {
  activeTab: StudioTabId;
  activeSubLab: 'schema' | 'argo' | 'extremes' | 'plots' | 'quality' | 'evaluate';
  activeResearchSub: 'dossier' | 'code' | 'oceangraph' | 'reproduce';
  cwd: string;
  sessionId?: string;
  selectedBasinId: string;
  bbox: [number, number, number, number];
  basemap: 'bathymetry' | 'satellite' | 'dark';
  nasaSstEnabled: boolean;
  nasaSstDate: string;
  showDatasetOverlay: boolean;
  datasetOverlayOpacity: number;
  mapOverlayUrl: string;
  mapOverlayBounds: [number, number, number, number] | null;
  mapOverlayMeta: { variable?: string; units?: string; vmin?: number; vmax?: number; cmap?: string } | null;
  mapOverlayByPath: Record<string, MapOverlayEntry>;
  dataMapPath: string;
  lastAutoSwitch: LastAutoSwitch | null;
  keyModalOpen: boolean;
  discoveredFloats: DiscoveredFloat[];
  activePath: string;
  scopedPaths: ScopedPaths;
  scopedInspectCache: Record<string, any>;
  activeVariable: string;
  activeTimeIndex: number;
  activeDepthIndex: number;
  inspectMeta: any | null;
  datasets: WorkspaceDataset[];
  runs: OceanRunEntry[];
  activity: Activity[];
  followAgent: boolean;
  plotKind: 'map' | 'currents' | 'section' | 'timeseries';
  pinnedRunIds: string[];
  featuredFigureUrl: string;
  featuredPdfUrl: string;
  featuredCaption: string;
  featuredRunId: string;
  lastResults: Record<string, any>;
  catalog: any | null;
  statusInfo: any | null;
  busyAction: string | null;
  lastSyncLabel: string;
  liveConnected: boolean;
  error: string | null;
  toast: string | null;
}

type Listener = () => void;

const listeners = new Set<Listener>();
let events: EventSource | undefined;
let generation = 0;
let scanId = 0;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSyncPayload: Record<string, any> = {};

const initialState: StudioState = {
  activeTab: 'data',
  activeSubLab: 'schema',
  activeResearchSub: 'oceangraph',
  cwd: '',
  sessionId: undefined,
  selectedBasinId: 'south_china_sea',
  bbox: [105, 3, 122, 24],
  basemap: 'bathymetry',
  nasaSstEnabled: false,
  nasaSstDate: '2024-05-01',
  showDatasetOverlay: true,
  datasetOverlayOpacity: 0.72,
  mapOverlayUrl: '',
  mapOverlayBounds: null,
  mapOverlayMeta: null,
  mapOverlayByPath: {},
  dataMapPath: '',
  lastAutoSwitch: null,
  keyModalOpen: false,
  discoveredFloats: [],
  activePath: '',
  scopedPaths: {
    visual: '',
    schema: '',
    argo: '',
    extremes: '',
    forecast: '',
  },
  scopedInspectCache: {},
  activeVariable: 'sst',
  activeTimeIndex: 0,
  activeDepthIndex: 0,
  inspectMeta: null,
  datasets: [],
  runs: [],
  activity: [],
  followAgent: true,
  plotKind: 'map',
  pinnedRunIds: [],
  featuredFigureUrl: '',
  featuredPdfUrl: '',
  featuredCaption: '',
  featuredRunId: '',
  lastResults: {},
  catalog: null,
  statusInfo: null,
  busyAction: null,
  lastSyncLabel: '',
  liveConnected: false,
  error: null,
  toast: null,
};

let state = initialState;

function emit() {
  for (const fn of listeners) fn();
}

export function subscribeStudio(fn: Listener) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getStudioState(): StudioState {
  return state;
}

const SYNC_KEYS: (keyof StudioState)[] = [
  'cwd',
  'sessionId',
  'selectedBasinId',
  'bbox',
  'basemap',
  'nasaSstEnabled',
  'nasaSstDate',
  'activePath',
  'scopedPaths',
  'activeVariable',
  'activeTimeIndex',
  'activeDepthIndex',
  'activeTab',
  'plotKind',
  'followAgent',
  'activeSubLab',
];

function scheduleContextPush(partial: Partial<StudioState>) {
  if (typeof window === 'undefined') return;
  let hasKeys = false;
  for (const k of SYNC_KEYS) {
    if (partial[k] !== undefined) {
      pendingSyncPayload[k] = partial[k];
      hasKeys = true;
    }
  }
  if (!hasKeys) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(flushContext, 120);
}

export function flushContext() {
  if (syncTimer) clearTimeout(syncTimer);
  const patch = pendingSyncPayload;
  pendingSyncPayload = {};
  if (Object.keys(patch).length) return patchSharedContext(patch);
}

export function disconnectStudio() {
  generation++;
  scanId++;
  events?.close();
  events = undefined;
  if (syncTimer) clearTimeout(syncTimer);
  pendingSyncPayload = {};
}

export function patchStudio(partial: Partial<StudioState>, options: { syncToHost?: boolean } = {}) {
  const prevTab = state.activeTab;
  state = { ...state, ...partial };
  if (partial.bbox && !partial.discoveredFloats) state.discoveredFloats = [];
  if (partial.activeTab && partial.activeTab !== prevTab && !partial.toast) {
    state.toast = null;
  }
  emit();
  if (options.syncToHost !== false) {
    scheduleContextPush(partial);
  }
}

export function showToast(message: string) {
  patchStudio({ toast: message }, { syncToHost: false });
  setTimeout(() => {
    if (state.toast === message) patchStudio({ toast: null }, { syncToHost: false });
  }, 3200);
}

const slotsByAction: Record<string, ScopedSlot> = {
  inspect: 'schema', summary: 'schema', quality: 'schema', argo: 'argo',
  events: 'extremes', forecast: 'visual', plot: 'visual', evaluate: 'forecast', float: 'argo',
  download: 'visual', subset: 'schema', sample: 'visual',
};

function asResult(run: OceanRunEntry) {
  return {
    ...run, artifact_urls: run.artifactUrls, _path: run.inputPath || run.primaryDatasetPath,
    manifest: { run_id: run.runId, manifest_path: run.manifestPath, params: run.params },
  };
}

export function openRun(run: OceanRunEntry, fromAgent = false) {
  const slot = slotsByAction[run.action];
  const path = run.primaryDatasetPath || run.inputPath;
  const codeHasFigure = run.action === 'run_code' && Boolean(run.artifactUrls?.figure_png);
  const patch: Partial<StudioState> = {
    activeTab: ['plot', 'forecast'].includes(run.action) || codeHasFigure ? 'visual'
      : run.action === 'evaluate' ? 'forecast'
      : ['inspect', 'summary', 'quality', 'argo', 'events', 'float'].includes(run.action) ? 'analysis'
      : ['report', 'code', 'run_code', 'reproduce', 'oceangraph'].includes(run.action) ? 'research' : 'data',
    lastResults: { ...state.lastResults, [run.action]: asResult(run) },
    activeResearchSub: ['run_code', 'code'].includes(run.action) ? 'code'
      : run.action === 'reproduce' ? 'reproduce' : run.action === 'oceangraph' ? 'oceangraph' : 'dossier',
    error: null,
  };
  if (run.artifactUrls?.figure_png) {
    patch.featuredFigureUrl = run.artifactUrls.figure_png;
    patch.featuredPdfUrl = run.artifactUrls.figure_pdf || '';
    patch.featuredRunId = run.runId;
    patch.featuredCaption = run.humanTitle || run.action.toUpperCase();
  }
  if (slot && path) {
    patch.activePath = path;
    patch.scopedPaths = { ...state.scopedPaths, [slot]: path };
    patch.inspectMeta = state.scopedInspectCache[path] || null;
    if (slot === 'schema' || slot === 'extremes' || slot === 'argo') patch.activeSubLab = slot;
    if (path !== state.activePath) {
      patch.activeTimeIndex = patch.activeDepthIndex = 0;
      const savedOv = state.mapOverlayByPath[path];
      if (savedOv) {
        patch.mapOverlayUrl = savedOv.url;
        patch.mapOverlayBounds = savedOv.bounds;
        patch.mapOverlayMeta = savedOv.meta;
        patch.dataMapPath = path;
      }
    }
    if (run.summary.variable || run.params?.variable) patch.activeVariable = run.summary.variable || run.params?.variable;
    if (slot === 'visual') {
      patch.plotKind = run.summary.kind || 'map';
      patch.activeTimeIndex = run.params?.time_index ?? 0;
      patch.activeDepthIndex = run.params?.depth_index ?? 0;
    }
  }
  const sb = run.summary.spatial_bounds;
  if (run.artifactUrls?.overlay_png && sb) {
    const ovEntry: MapOverlayEntry = {
      url: run.artifactUrls.overlay_png,
      bounds: [sb.west, sb.south, sb.east, sb.north],
      meta: run.summary.overlay_meta || null,
    };
    patch.mapOverlayUrl = ovEntry.url;
    patch.mapOverlayBounds = ovEntry.bounds;
    patch.mapOverlayMeta = ovEntry.meta;
    if (path) {
      patch.dataMapPath = path;
      patch.mapOverlayByPath = { ...state.mapOverlayByPath, [path]: ovEntry };
    }
  }
  patchStudio(patch, { syncToHost: !fromAgent });
  if (path && slot) void ensureInspectLoaded(path);
}

function applySnapshot(snapshot: any, run?: OceanRunEntry) {
  const runs: OceanRunEntry[] = [...(snapshot.runs || [])];
  for (const pin of snapshot.pinned || []) {
    if (!runs.some(r => r.runId === pin.runId)) runs.push(pin);
  }
  const lastResults = { ...state.lastResults };
  for (const r of runs) {
    if (state.followAgent || r.source !== 'agent') lastResults[r.action] ??= asResult(r);
  }
  if (run && (run.source !== 'agent' || state.followAgent)) lastResults[run.action] = asResult(run);
  patchStudio({
    runs, lastResults, activity: snapshot.activity || [],
    pinnedRunIds: (snapshot.pinned || []).map((r: OceanRunEntry) => r.runId),
  }, { syncToHost: false });
  if (run?.source === 'agent') {
    if (state.followAgent) openRun(run, true);
    const missing = run.primaryDatasetPath && slotsByAction[run.action] && !state.datasets.some(d => d.path === run.primaryDatasetPath);
    if (missing || run.cwd !== state.cwd || ['sample', 'download', 'float', 'subset', 'quality', 'forecast'].includes(run.action)) {
      void refreshWorkspace(run.cwd);
    }
  }
}

function applyContext(snap: any, initial = false) {
  if (!snap) return;
  const focus = snap.updatedBy === 'focus';
  if (initial || focus) {
    const patch: Partial<StudioState> = {};
    for (const key of SYNC_KEYS) {
      if (key === 'scopedPaths' && snap.scopedPaths && typeof snap.scopedPaths === 'object') {
        const merged = { ...state.scopedPaths };
        for (const sl of ['visual', 'schema', 'argo', 'extremes', 'forecast'] as ScopedSlot[]) {
          if (typeof snap.scopedPaths[sl] === 'string' && snap.scopedPaths[sl]) merged[sl] = snap.scopedPaths[sl];
        }
        patch.scopedPaths = merged;
      } else if (key !== 'cwd' && key !== 'sessionId' && snap[key] != null) {
        Object.assign(patch, { [key]: snap[key] });
      }
    }
    if (patch.activePath) {
      const slot = patch.activeTab === 'visual' ? 'visual' : patch.activeTab === 'forecast' ? 'forecast'
        : patch.activeSubLab === 'argo' || patch.activeSubLab === 'extremes' ? patch.activeSubLab : 'schema';
      patch.scopedPaths = { ...state.scopedPaths, [slot]: patch.activePath };
      patch.inspectMeta = state.scopedInspectCache[patch.activePath] || null;
    }
    patchStudio(patch, { syncToHost: false });
    if (focus && patch.activePath) {
      void ensureInspectLoaded(patch.activePath);
      if (!state.datasets.some(d => d.path === patch.activePath)) void refreshWorkspace(snap.cwd);
    }
  }
  if (initial || (snap.updatedBy === 'agent' && state.followAgent)) {
    const ovPatch: Partial<StudioState> = {
      discoveredFloats: snap.discoveredFloats || [],
    };
    if (snap.mapOverlayUrl && snap.mapOverlayBounds) {
      ovPatch.mapOverlayUrl = snap.mapOverlayUrl;
      ovPatch.mapOverlayMeta = snap.mapOverlayMeta;
      ovPatch.mapOverlayBounds = snap.mapOverlayBounds;
      if (snap.activePath) {
        ovPatch.dataMapPath = snap.activePath;
        ovPatch.mapOverlayByPath = {
          ...state.mapOverlayByPath,
          [snap.activePath]: {
            url: snap.mapOverlayUrl,
            bounds: snap.mapOverlayBounds,
            meta: snap.mapOverlayMeta || null,
          },
        };
      }
    }
    patchStudio(ovPatch, { syncToHost: false });
  }
}

function initLiveSync() {
  if (events || typeof EventSource === 'undefined') return;
  const stream = events = new EventSource(apiUrl('events'));
  stream.onopen = () => patchStudio({ liveConnected: true }, { syncToHost: false });
  stream.onerror = () => patchStudio({ liveConnected: false }, { syncToHost: false });
  const receive = (name: string, fn: (value: any) => void) => {
    stream.addEventListener(name, (ev: MessageEvent) => {
      if (events !== stream) return;
      fn(JSON.parse(ev.data));
    });
  };
  receive('context', value => applyContext(value));
  receive('runs', value => {
    // An EventSource reconnect can deliver a snapshot after missed tool completions.
    const latest = value.runs?.[0];
    const missed = state.runs.length && latest?.source === 'agent'
      && !state.runs.some(r => r.runId === latest.runId) && latest.createdAt >= state.runs[0].createdAt;
    applySnapshot(value, missed ? latest : undefined);
  });
  receive('run', value => applySnapshot(value, value.run));
  receive('activity', activity => patchStudio({ activity }, { syncToHost: false }));
}

export function connectStudio(sessionId?: string, cwd = '') {
  if (sessionId !== state.sessionId || (cwd && cwd !== state.cwd)) {
    void flushContext();
    events?.close();
    events = undefined;
    generation++;
    scanId++;
    setApiSession(sessionId);
    state = { ...initialState, sessionId, cwd };
    emit();
  }
  const epoch = generation;
  initLiveSync();
  void oceanApi('context').then(ctx => {
    if (epoch !== generation) return;
    if (!state.activePath && !state.datasets.length && ctx.updatedBy !== 'init') {
      applyContext(ctx, true);
      const last = state.runs[0];
      if (state.followAgent && last?.source === 'agent' && ctx.updatedBy === 'agent') openRun(last, true);
    }
    const scan = refreshWorkspace(cwd || ctx.cwd);
    void refreshStatusAndCatalog();
    return scan;
  }).catch(err => { if (epoch === generation) patchStudio({ error: err.message }); });
}

export async function refreshStatusAndCatalog() {
  const epoch = generation;
  try {
    const statusInfo = await oceanApi('status');
    if (epoch !== generation) return;
    patchStudio({ statusInfo }, { syncToHost: false });
    if (!state.liveConnected || !state.runs.length) {
      const snapshot = await oceanApi('runs');
      if (epoch === generation) applySnapshot(snapshot);
    }
    if (!state.catalog && statusInfo.ready && epoch === generation) {
      const cat = await oceanApi('run', { body: { action: 'catalog' } });
      if (epoch === generation) patchStudio({ catalog: cat.catalog });
    }
  } catch (err: any) {
    if (epoch === generation) patchStudio({ error: err.message });
  }
}

const inspecting = new Map<string, Promise<any>>();
export function ensureInspectLoaded(path: string) {
  if (!path || state.scopedInspectCache[path]?.metadata) return state.scopedInspectCache[path];
  const epoch = generation;
  const key = epoch + ':' + path;
  if (inspecting.has(key)) return inspecting.get(key);
  const task = oceanApi('run', { body: { action: 'inspect', path, silent: true, cwd: state.cwd } })
    .then(meta => {
      if (!meta?.metadata || epoch !== generation) return null;
      const patch: Partial<StudioState> = { scopedInspectCache: { ...state.scopedInspectCache, [path]: meta } };
      if (state.activePath === path) {
        patch.inspectMeta = meta;
        const vars = meta.metadata.variables || [];
        if (vars.length && !vars.some((v: any) => v.name === state.activeVariable)) patch.activeVariable = vars[0].name;
      }
      patchStudio(patch);
      return meta;
    }).catch(err => {
      if (epoch === generation && state.activePath === path) patchStudio({ error: err.message });
      return null;
    }).finally(() => inspecting.delete(key));
  inspecting.set(key, task);
  return task;
}

function reconcileScopedPaths(datasets: WorkspaceDataset[], current: ScopedPaths): ScopedPaths {
  const validSet = new Set(datasets.map(d => d.path));
  const pick = (cur: string, scope: Parameters<typeof pickDefaultDatasetForScope>[1]) => {
    if (cur && validSet.has(cur)) {
      const ds = datasets.find(d => d.path === cur);
      if (ds && pickDefaultDatasetForScope([ds], scope)) return cur;
    }
    return pickDefaultDatasetForScope(datasets, scope);
  };
  return {
    visual: pick(current.visual, state.plotKind === 'timeseries' ? 'visual_timeseries' : 'visual_map'),
    schema: pick(current.schema, 'analysis_schema'),
    argo: pick(current.argo, 'analysis_argo'),
    extremes: pick(current.extremes, 'analysis_extremes'),
    forecast: pick(current.forecast, 'forecast_eval'),
  };
}

export async function selectScopedDataset(slot: ScopedSlot, path: string) {
  if (!path) return null;
  const ds = state.datasets.find(d => d.path === path);
  const firstVar = ds?.header?.variables?.[0]?.name;
  const nextScoped: ScopedPaths = { ...state.scopedPaths, [slot]: path };
  const cached = state.scopedInspectCache[path] || null;
  const patch: Partial<StudioState> = {
    scopedPaths: nextScoped,
    activePath: path,
    inspectMeta: cached,
  };
  if (path !== state.activePath) {
    patch.activeTimeIndex = patch.activeDepthIndex = 0;
    if (firstVar) patch.activeVariable = firstVar;
  }
  const savedOv = state.mapOverlayByPath[path];
  if (savedOv) {
    patch.mapOverlayUrl = savedOv.url;
    patch.mapOverlayBounds = savedOv.bounds;
    patch.mapOverlayMeta = savedOv.meta;
    patch.dataMapPath = path;
  }
  patchStudio(patch);
  return ensureInspectLoaded(path);
}

export function openKeyModal() {
  patchStudio({ keyModalOpen: true }, { syncToHost: false });
}

export function closeKeyModal() {
  patchStudio({ keyModalOpen: false }, { syncToHost: false });
}

export function dismissAutoSwitch() {
  if (!state.lastAutoSwitch) return;
  patchStudio({ lastAutoSwitch: null }, { syncToHost: false });
}

export async function undoLastAutoSwitch() {
  const sw = state.lastAutoSwitch;
  if (!sw) return;
  patchStudio({ lastAutoSwitch: null }, { syncToHost: false });
  if (sw.previousPath) {
    await selectScopedDataset(sw.slot, sw.previousPath);
  }
}

export async function selectActiveDataset(path: string) {
  if (!path) return null;
  const ds = state.datasets.find(d => d.path === path);
  const slot = ds ? getPreferredSlotForDataset(ds) : 'schema';
  return selectScopedDataset(slot, path);
}

export async function refreshWorkspace(cwd?: string) {
  const request = ++scanId;
  const target = cwd ?? state.cwd;
  try {
    const data = await oceanApi('workspace', { body: { cwd: target || undefined } });
    if (request !== scanId) return;
    const nextDatasets: WorkspaceDataset[] = data.datasets || [];
    const nextScoped = reconcileScopedPaths(nextDatasets, state.scopedPaths);
    const nextPatch: Partial<StudioState> = {
      cwd: data.root || target,
      datasets: nextDatasets,
      scopedPaths: nextScoped,
    };
    const chosenPath = state.activePath && nextDatasets.some(d => d.path === state.activePath)
      ? state.activePath
      : (nextScoped.visual || nextScoped.schema || nextDatasets[0]?.path || '');
    const cache = { ...state.scopedInspectCache };
    for (const old of state.datasets) {
      if (!nextDatasets.some(d => d.path === old.path && d.modifiedAt === old.modifiedAt)) delete cache[old.path];
    }
    nextPatch.scopedInspectCache = cache;
    nextPatch.activePath = chosenPath;
    nextPatch.inspectMeta = cache[chosenPath] || null;
    if (chosenPath && !state.activePath) {
      nextPatch.activeVariable = nextDatasets.find(d => d.path === chosenPath)?.header?.variables[0]?.name || 'sst';
    }
    patchStudio(nextPatch);
    if (chosenPath) void ensureInspectLoaded(chosenPath);
    if (nextScoped.visual) void ensureInspectLoaded(nextScoped.visual);
    if (!state.liveConnected || !state.runs.length) {
      const snapshot = await oceanApi('runs');
      if (request === scanId) applySnapshot(snapshot);
    }
  } catch (err: any) {
    if (request === scanId) patchStudio({ error: err.message }, { syncToHost: false });
  }
}

export async function executeStudioAction(action: string, params: Record<string, any> = {}) {
  if (state.busyAction) return null;
  const epoch = generation;
  await flushContext();
  if (epoch !== generation || state.busyAction) return null;
  patchStudio({ busyAction: action, error: null }, { syncToHost: false });
  try {
    const result = await oceanApi('run', {
      body: {
        action,
        cwd: state.cwd || undefined,
        sessionId: state.sessionId,
        ...params,
      },
    });

    if (epoch !== generation) return null;
    if (result.run) {
      const runs = [result.run, ...state.runs.filter(r => r.runId !== result.run.runId)];
      patchStudio({ runs });
    }
    const taggedResult = { ...result, _path: params.path || result.run?.primaryDatasetPath };
    const nextPatch: Partial<StudioState> = {
      busyAction: null,

      lastResults: { ...state.lastResults, [action]: taggedResult },
    };

    if (action === 'sample' && result.summary?.files) {
      await refreshWorkspace(state.cwd);
      if (epoch !== generation) return null;
      const files = result.summary.files;
      const nextScoped: ScopedPaths = {
        visual: files.spatial_field || state.scopedPaths.visual,
        schema: files.spatial_field || state.scopedPaths.schema,
        argo: files.argo_profile || state.scopedPaths.argo,
        extremes: files.extremes_series || state.scopedPaths.extremes,
        forecast: files.forecast_hindcast || state.scopedPaths.forecast,
      };
      nextPatch.scopedPaths = nextScoped;
      nextPatch.activeTimeIndex = nextPatch.activeDepthIndex = 0;
      nextPatch.activeVariable = 'sst';
      nextPatch.plotKind = 'map';
      if (result.summary.primary_path) nextPatch.activePath = result.summary.primary_path;
      patchStudio(nextPatch, { syncToHost: false });
      return result;
    }
    if (['download', 'forecast'].includes(action) && result.artifacts?.dataset_nc) {
      const p = result.artifacts.dataset_nc;
      const prevVisual = state.scopedPaths.visual;
      await refreshWorkspace(state.cwd);
      if (epoch !== generation) return null;
      nextPatch.activePath = p;
      nextPatch.scopedPaths = { ...state.scopedPaths, visual: p, schema: p };
      nextPatch.activeTimeIndex = nextPatch.activeDepthIndex = 0;
      nextPatch.activeVariable = result.summary.variable;
      nextPatch.plotKind = 'map';
      if (prevVisual && prevVisual !== p) {
        nextPatch.lastAutoSwitch = { slot: 'visual', previousPath: prevVisual, nextPath: p, action };
      }
      patchStudio(nextPatch, { syncToHost: false });
      return result;
    }
    if (action === 'float' && result.artifacts?.dataset_nc) {
      const p = result.artifacts.dataset_nc;
      await refreshWorkspace(state.cwd);
      if (epoch !== generation) return null;
      nextPatch.activePath = p;
      nextPatch.scopedPaths = { ...state.scopedPaths, argo: p, schema: p };
      patchStudio(nextPatch, { syncToHost: false });
      return result;
    }
    if (action === 'subset' && result.artifacts?.dataset_nc) {
      const p = result.artifacts.dataset_nc;
      const prevSchema = state.scopedPaths.schema;
      await refreshWorkspace(state.cwd);
      if (epoch !== generation) return null;
      nextPatch.activePath = p;
      nextPatch.scopedPaths = { ...state.scopedPaths, schema: p };
      if (prevSchema && prevSchema !== p) {
        nextPatch.lastAutoSwitch = { slot: 'schema', previousPath: prevSchema, nextPath: p, action };
      }
      patchStudio(nextPatch, { syncToHost: false });
      return result;
    }
    if (action === 'quality') void refreshWorkspace(state.cwd);
    if (action === 'inspect') {
      nextPatch.inspectMeta = result;
      if (result.summary?.path) {
        nextPatch.activePath = result.summary.path;
        nextPatch.scopedInspectCache = { ...state.scopedInspectCache, [result.summary.path]: result };
      }
      const vars = result.metadata?.variables?.filter((v: any) => !String(v.name).toUpperCase().endsWith('_QC')) || [];
      if (vars.length > 0 && !vars.some((v: any) => v.name === state.activeVariable)) {
        nextPatch.activeVariable = vars[0].name;
      }
    }
    if (action === 'float_search' && Array.isArray(result.floats)) {
      nextPatch.discoveredFloats = result.floats;
    }

    const sb = result.metadata?.spatial_bounds || result.summary?.spatial_bounds;
    const figUrl = result.artifact_urls?.figure_png || result.artifact_urls?.ts_figure_png || '';
    const pdfUrl = result.artifact_urls?.figure_pdf || result.artifact_urls?.ts_figure_pdf || '';
    if (figUrl) {
      nextPatch.featuredFigureUrl = figUrl;
      nextPatch.featuredPdfUrl = pdfUrl;
      nextPatch.featuredRunId = result.manifest?.run_id || '';
      nextPatch.featuredCaption = result.run?.humanTitle || action.toUpperCase();
    }
    if (result.artifact_urls?.overlay_png && sb) {
      const ovPath = params.path || result.summary?.path || result.summary?.primary_path || state.activePath;
      const ovEntry: MapOverlayEntry = {
        url: result.artifact_urls.overlay_png,
        bounds: [sb.west, sb.south, sb.east, sb.north],
        meta: result.summary?.overlay_meta || null,
      };
      nextPatch.mapOverlayUrl = ovEntry.url;
      nextPatch.mapOverlayBounds = ovEntry.bounds;
      nextPatch.mapOverlayMeta = ovEntry.meta;
      if (ovPath) {
        nextPatch.dataMapPath = ovPath;
        nextPatch.mapOverlayByPath = { ...state.mapOverlayByPath, [ovPath]: ovEntry };
      }
    }

    patchStudio(nextPatch, { syncToHost: false });
    return result;
  } catch (err: any) {
    if (epoch === generation) patchStudio({ busyAction: null, error: err.message }, { syncToHost: false });
    return null;
  }
}

export async function togglePinRun(runId: string, pinned?: boolean) {
  const targetPinned = pinned ?? !state.pinnedRunIds.includes(runId);
  const epoch = generation;
  const res = await oceanApi('pin', { body: { runId, pinned: targetPinned } })
    .catch(err => { showToast(err.message); return null; });
  if (!res || epoch !== generation) return;
  patchStudio({
    pinnedRunIds: (res.pinned || []).map((r: OceanRunEntry) => r.runId),
    runs: state.runs.map(r => (r.runId === runId ? { ...r, pinned: targetPinned } : r)),
  }, { syncToHost: false });
  showToast(t(targetPinned ? 'live.pinned' : 'live.unpinned'));
}
