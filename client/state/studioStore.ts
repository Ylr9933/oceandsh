import { oceanApi } from '../api/client';

export type StudioTabId = 'observatory' | 'data' | 'analysis' | 'research' | 'reports';

export interface WorkspaceDataset {
  name: string;
  path: string;
  relativePath: string;
  ext: string;
  bytes: number;
  modifiedAt: string;
  kind: string;
}

export interface OceanRunEntry {
  runId: string;
  action: string;
  status: string;
  createdAt: string;
  runDir: string;
  manifestPath: string;
  summary: Record<string, any>;
  warnings: string[];
  artifacts: Record<string, string>;
  artifactUrls: Record<string, string>;
  citations?: any[] | null;
  code?: { python: string; matlab: string; audit: any } | null;
  plan?: any | null;
  pinned: boolean;
}

export interface StudioState {
  activeTab: StudioTabId;
  activeSubLab: 'plots' | 'argo' | 'extremes' | 'evaluate';
  activeResearchSub: 'oceangraph' | 'reproduce' | 'code';
  cwd: string;
  sessionId?: string;
  selectedBasinId: string;
  bbox: [number, number, number, number];
  activePath: string;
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
  error: string | null;
  toast: string | null;
}

type Listener = () => void;

const listeners = new Set<Listener>();

let state: StudioState = {
  activeTab: 'observatory',
  activeSubLab: 'plots',
  activeResearchSub: 'oceangraph',
  cwd: '',
  sessionId: undefined,
  selectedBasinId: 'south_china_sea',
  bbox: [105, 3, 122, 24],
  activePath: '',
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

export function patchStudio(partial: Partial<StudioState>) {
  state = { ...state, ...partial };
  emit();
}

export function showToast(message: string) {
  patchStudio({ toast: message });
  setTimeout(() => {
    if (state.toast === message) patchStudio({ toast: null });
  }, 3200);
}

export async function refreshStatusAndCatalog() {
  try {
    const [statusInfo, runsPayload] = await Promise.all([
      oceanApi('status'),
      oceanApi('runs'),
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
    patchStudio(patch);
  } catch (err: any) {
    patchStudio({ error: err.message });
  }
}

export async function refreshWorkspace(cwd?: string) {
  const target = cwd ?? state.cwd;
  try {
    const data = await oceanApi('workspace', { body: { cwd: target || undefined } });
    patchStudio({
      cwd: data.root || target,
      datasets: data.datasets || [],
    });
  } catch (err: any) {
    patchStudio({ error: err.message });
  }
}

export async function executeStudioAction(action: string, params: Record<string, any> = {}) {
  patchStudio({ busyAction: action, error: null });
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
    const nextPatch: Partial<StudioState> = {
      busyAction: null,
      runs: runsPayload.runs || [],
      pinnedRunIds: (runsPayload.pinned || []).map((r: OceanRunEntry) => r.runId),
      lastResults: { ...state.lastResults, [action]: result },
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
    }

    const figUrl = result.artifact_urls?.figure_png || result.artifact_urls?.ts_figure_png || '';
    const pdfUrl = result.artifact_urls?.figure_pdf || result.artifact_urls?.ts_figure_pdf || '';
    if (figUrl) {
      nextPatch.featuredFigureUrl = figUrl;
      nextPatch.featuredPdfUrl = pdfUrl;
      nextPatch.featuredRunId = result.manifest?.run_id || '';
      nextPatch.featuredCaption = `${action.toUpperCase()} · ${result.summary?.variable || result.summary?.mode || result.summary?.best_rmse_model || result.manifest?.run_id || ''}`;
    }

    patchStudio(nextPatch);
    return result;
  } catch (err: any) {
    patchStudio({ busyAction: null, error: err.message });
    throw err;
  }
}

export async function togglePinRun(runId: string, pinned?: boolean) {
  const targetPinned = pinned ?? !state.pinnedRunIds.includes(runId);
  const res = await oceanApi('pin', { body: { runId, pinned: targetPinned } });
  patchStudio({
    pinnedRunIds: (res.pinned || []).map((r: OceanRunEntry) => r.runId),
    runs: state.runs.map(r => (r.runId === runId ? { ...r, pinned: targetPinned } : r)),
  });
  showToast(targetPinned ? 'Pinned to Reports evidence basket.' : 'Removed from evidence basket.');
}
