import { oceanApi, patchSharedContext } from '../api/client';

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
    case 'reports':
    case 'brief':
      return 'forecast';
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
  kind: 'argo' | 'hindcast' | 'grid_4d' | 'grid_3d' | 'grid_2d' | 'timeseries' | 'tabular' | 'unreadable' | string;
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
  header?: DatasetHeaderInfo;
}

export interface OceanRunEntry {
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
  discoveredFloats: DiscoveredFloat[];
  activePath: string;
  activeVariable: string;
  activeTimeIndex: number;
  activeDepthIndex: number;
  inspectMeta: any | null;
  datasets: WorkspaceDataset[];
  runs: OceanRunEntry[];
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
let sseStarted = false;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSyncPayload: Record<string, any> = {};

let state: StudioState = {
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
  discoveredFloats: [],
  activePath: '',
  activeVariable: 'sst',
  activeTimeIndex: 0,
  activeDepthIndex: 0,
  inspectMeta: null,
  datasets: [],
  runs: [],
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
  'activeVariable',
  'activeTimeIndex',
  'activeDepthIndex',
  'activeTab',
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
  if (!hasKeys && Object.keys(pendingSyncPayload).length === 0) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    const flush = { ...pendingSyncPayload };
    pendingSyncPayload = {};
    syncTimer = null;
    if (Object.keys(flush).length > 0) {
      void patchSharedContext(flush);
    }
  }, 160);
}

export function patchStudio(partial: Partial<StudioState>, options: { syncToHost?: boolean } = {}) {
  const prevTab = state.activeTab;
  state = { ...state, ...partial };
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

function applyHostContextSnapshot(ctxSnap: any) {
  if (!ctxSnap || typeof ctxSnap !== 'object') return;
  const patch: Partial<StudioState> = {};
  const fromAgent = ctxSnap.updatedBy === 'agent';

  if (ctxSnap.cwd && ctxSnap.cwd !== state.cwd) {
    patch.cwd = ctxSnap.cwd;
    void refreshWorkspace(ctxSnap.cwd);
  }
  if (ctxSnap.activePath && (fromAgent || !state.activePath)) patch.activePath = ctxSnap.activePath;
  if (ctxSnap.inspectMeta && (fromAgent || !state.inspectMeta)) patch.inspectMeta = ctxSnap.inspectMeta;
  if (ctxSnap.activeVariable && fromAgent) patch.activeVariable = ctxSnap.activeVariable;
  if (Array.isArray(ctxSnap.discoveredFloats) && ctxSnap.discoveredFloats.length > 0 && fromAgent) {
    patch.discoveredFloats = ctxSnap.discoveredFloats;
  }
  if (ctxSnap.featuredFigureUrl && (fromAgent || !state.featuredFigureUrl)) {
    patch.featuredFigureUrl = ctxSnap.featuredFigureUrl;
    patch.featuredPdfUrl = ctxSnap.featuredPdfUrl || '';
    patch.featuredRunId = ctxSnap.featuredRunId || '';
    patch.featuredCaption = ctxSnap.featuredCaption || '';
  }
  if (ctxSnap.mapOverlayUrl && ctxSnap.mapOverlayBounds) {
    patch.mapOverlayUrl = ctxSnap.mapOverlayUrl;
    patch.mapOverlayBounds = ctxSnap.mapOverlayBounds;
    if (ctxSnap.mapOverlayMeta !== undefined) patch.mapOverlayMeta = ctxSnap.mapOverlayMeta;
  }
  if (fromAgent) {
    if (Array.isArray(ctxSnap.bbox) && ctxSnap.bbox.length === 4) patch.bbox = ctxSnap.bbox;
    if (ctxSnap.selectedBasinId) patch.selectedBasinId = ctxSnap.selectedBasinId;
    if (ctxSnap.activeTab) patch.activeTab = ctxSnap.activeTab;
    if (ctxSnap.activeSubLab) patch.activeSubLab = ctxSnap.activeSubLab;
    if (ctxSnap.basemap) patch.basemap = ctxSnap.basemap;
    if (ctxSnap.nasaSstEnabled !== undefined) patch.nasaSstEnabled = Boolean(ctxSnap.nasaSstEnabled);
    if (ctxSnap.nasaSstDate) patch.nasaSstDate = ctxSnap.nasaSstDate;
    if (ctxSnap.lastSyncLabel) patch.lastSyncLabel = ctxSnap.lastSyncLabel;
  }

  if (Object.keys(patch).length > 0) {
    patchStudio(patch, { syncToHost: false });
  }
}

export function initLiveSync() {
  if (sseStarted || typeof window === 'undefined' || typeof EventSource === 'undefined') return;
  sseStarted = true;
  try {
    const es = new EventSource('/api/oceandsh/events');
    es.onopen = () => patchStudio({ liveConnected: true }, { syncToHost: false });
    es.addEventListener('context', (ev: MessageEvent) => {
      try {
        applyHostContextSnapshot(JSON.parse(ev.data));
      } catch {
        // Ignore malformed SSE payload
      }
    });
    es.addEventListener('runs', (ev: MessageEvent) => {
      try {
        const payload = JSON.parse(ev.data);
        patchStudio({
          runs: payload.runs || [],
          pinnedRunIds: (payload.pinned || []).map((r: OceanRunEntry) => r.runId),
        }, { syncToHost: false });
      } catch {
        // Ignore malformed payload
      }
    });
    es.addEventListener('run', (ev: MessageEvent) => {
      try {
        const payload = JSON.parse(ev.data);
        const run = payload.run as OceanRunEntry | undefined;
        const result = payload.result;
        const patch: Partial<StudioState> = {
          runs: payload.runs || state.runs,
          pinnedRunIds: (payload.pinned || []).map((r: OceanRunEntry) => r.runId),
        };
        if (run?.action && result) {
          patch.lastResults = { ...state.lastResults, [run.action]: result };
        }
        if (run?.cwd && run.cwd !== state.cwd) {
          void refreshWorkspace(run.cwd);
        } else if (run && ['sample', 'download', 'float', 'subset', 'quality'].includes(run.action)) {
          void refreshWorkspace(state.cwd);
        }
        patchStudio(patch, { syncToHost: false });
      } catch {
        // Ignore malformed run SSE frame
      }
    });
    es.onerror = () => patchStudio({ liveConnected: false }, { syncToHost: false });
  } catch {
    // Fallback gracefully to manual refresh if EventSource unavailable
  }
}

export async function refreshStatusAndCatalog() {
  initLiveSync();
  try {
    const [statusInfo, runsPayload, sharedCtx] = await Promise.all([
      oceanApi('status'),
      oceanApi('runs'),
      oceanApi('context').catch(() => null),
    ]);
    const patch: Partial<StudioState> = {
      statusInfo,
      runs: runsPayload.runs || [],
      pinnedRunIds: (runsPayload.pinned || []).map((r: OceanRunEntry) => r.runId),
    };
    if (!state.catalog && statusInfo?.ready) {
      const cat = await oceanApi('run', { body: { action: 'catalog' } });
      patch.catalog = cat.catalog || null;
    }
    patchStudio(patch, { syncToHost: false });
    if (sharedCtx) applyHostContextSnapshot(sharedCtx);
  } catch (err: any) {
    patchStudio({ error: err.message }, { syncToHost: false });
  }
}

export async function selectActiveDataset(path: string) {
  if (!path) return null;
  const switched = path !== state.activePath;
  const ds = state.datasets.find(d => d.path === path);
  const firstVar = ds?.header?.variables?.[0]?.name;
  const patch: Partial<StudioState> = { activePath: path };
  if (firstVar) patch.activeVariable = firstVar;
  if (switched) {
    const nextResults = { ...state.lastResults };
    if (nextResults.summary?._path && nextResults.summary._path !== path) delete nextResults.summary;
    if (nextResults.quality?._path && nextResults.quality._path !== path) delete nextResults.quality;
    if (nextResults.plot?._path && nextResults.plot._path !== path) delete nextResults.plot;
    patch.lastResults = nextResults;
  }
  patchStudio(patch);
  if (state.inspectMeta?.summary?.path === path) return state.inspectMeta;
  try {
    const meta = await oceanApi('run', {
      body: {
        action: 'inspect',
        path,
        silent: true,
        cwd: state.cwd || undefined,
      },
    });
    if (state.activePath === path && meta?.metadata) {
      const vars = meta.metadata.variables?.filter((v: any) => !String(v.name).toUpperCase().endsWith('_QC')) || [];
      const nextPatch: Partial<StudioState> = { inspectMeta: meta };
      if (vars.length > 0 && !vars.some((v: any) => v.name === state.activeVariable)) {
        nextPatch.activeVariable = vars[0].name;
      }
      patchStudio(nextPatch, { syncToHost: false });
    }
    return meta;
  } catch {
    return null;
  }
}

export async function refreshWorkspace(cwd?: string) {
  const target = cwd ?? state.cwd;
  try {
    const data = await oceanApi('workspace', { body: { cwd: target || undefined } });
    const nextDatasets: WorkspaceDataset[] = data.datasets || [];
    const nextPatch: Partial<StudioState> = {
      cwd: data.root || target,
      datasets: nextDatasets,
    };
    const chosenPath = state.activePath && nextDatasets.some(d => d.path === state.activePath)
      ? state.activePath
      : (nextDatasets[0]?.path || '');
    if (chosenPath && chosenPath !== state.activePath) {
      nextPatch.activePath = chosenPath;
    }
    patchStudio(nextPatch, { syncToHost: false });
    if (chosenPath && state.inspectMeta?.summary?.path !== chosenPath) {
      void selectActiveDataset(chosenPath);
    }
  } catch (err: any) {
    patchStudio({ error: err.message }, { syncToHost: false });
  }
}

export async function executeStudioAction(action: string, params: Record<string, any> = {}) {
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

    const runsPayload = await oceanApi('runs');
    const taggedResult = { ...result, _path: params.path || state.activePath };
    const nextPatch: Partial<StudioState> = {
      busyAction: null,
      runs: runsPayload.runs || [],
      pinnedRunIds: (runsPayload.pinned || []).map((r: OceanRunEntry) => r.runId),
      lastResults: { ...state.lastResults, [action]: taggedResult },
    };

    if (action === 'sample' && result.summary?.primary_path) {
      nextPatch.activePath = result.summary.primary_path;
      await refreshWorkspace(state.cwd);
    }
    if ((action === 'download' || action === 'float' || action === 'subset') && result.artifacts?.dataset_nc) {
      nextPatch.activePath = result.artifacts.dataset_nc;
      await refreshWorkspace(state.cwd);
    }
    if (action === 'inspect') {
      nextPatch.inspectMeta = result;
      if (result.summary?.path) nextPatch.activePath = result.summary.path;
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
      nextPatch.mapOverlayUrl = result.artifact_urls.overlay_png;
      nextPatch.mapOverlayBounds = [sb.west, sb.south, sb.east, sb.north];
      nextPatch.mapOverlayMeta = result.summary?.overlay_meta || null;
    }

    patchStudio(nextPatch, { syncToHost: false });
    return result;
  } catch (err: any) {
    patchStudio({ busyAction: null, error: err.message }, { syncToHost: false });
    return null;
  }
}

export async function togglePinRun(runId: string, pinned?: boolean) {
  const targetPinned = pinned ?? !state.pinnedRunIds.includes(runId);
  const res = await oceanApi('pin', { body: { runId, pinned: targetPinned } });
  patchStudio({
    pinnedRunIds: (res.pinned || []).map((r: OceanRunEntry) => r.runId),
    runs: state.runs.map(r => (r.runId === runId ? { ...r, pinned: targetPinned } : r)),
  }, { syncToHost: false });
  showToast(targetPinned ? 'Saved finding to Research Brief.' : 'Removed finding from Research Brief.');
}
