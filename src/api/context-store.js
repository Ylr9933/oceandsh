/**
 * Live bidirectional workbench context shared between the Ocean Studio UI and the AI Agent.
 */
export function createContextStore(initialCwd = '') {
  const listeners = new Set();

  let context = {
    sessionId: null,
    cwd: initialCwd || '',
    selectedBasinId: 'south_china_sea',
    bbox: [105, 3, 122, 24],
    basemap: 'bathymetry',
    nasaSstEnabled: false,
    nasaSstDate: '2024-05-01',
    activeTab: 'observatory',
    activeSubLab: 'plots',
    activePath: '',
    activeVariable: 'sst',
    activeTimeIndex: 0,
    activeDepthIndex: 0,
    inspectMeta: null,
    datasetBounds: null,
    argoStation: null,
    discoveredFloats: [],
    featuredRunId: '',
    featuredFigureUrl: '',
    featuredPdfUrl: '',
    featuredCaption: '',
    mapOverlayUrl: '',
    mapOverlayBounds: null,
    mapOverlayMeta: null,
    lastSyncLabel: '',
    updatedAt: new Date().toISOString(),
    updatedBy: 'init',
  };

  function get() {
    return { ...context };
  }

  function emit() {
    const snap = get();
    for (const fn of listeners) {
      try {
        fn(snap);
      } catch {
        // Ignore broken SSE listeners
      }
    }
  }

  function update(patch = {}, source = 'studio') {
    if (!patch || typeof patch !== 'object') return get();
    const clean = {};
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined && Object.hasOwn(context, k)) {
        clean[k] = v;
      }
    }
    if (Object.keys(clean).length === 0) return get();
    context = {
      ...context,
      ...clean,
      updatedAt: new Date().toISOString(),
      updatedBy: source,
    };
    emit();
    return get();
  }

  function syncFromToolResult(action, args = {}, result = {}, runEntry = null, source = 'agent') {
    const patch = {
      lastSyncLabel: source === 'agent' ? `Updated from Agent (${runEntry?.humanTitle || action})` : '',
    };

    if (runEntry?.cwd) patch.cwd = runEntry.cwd;
    if (action === 'sample' && result.summary?.primary_path) {
      patch.activePath = result.summary.primary_path;
    } else if ((action === 'download' || action === 'float' || action === 'subset') && result.artifacts?.dataset_nc) {
      patch.activePath = result.artifacts.dataset_nc;
    } else if (action === 'inspect') {
      patch.inspectMeta = result;
      if (result.summary?.path) patch.activePath = result.summary.path;
      const vars = result.metadata?.variables?.filter(v => !String(v.name).toUpperCase().endsWith('_QC')) || [];
      if (vars.length > 0 && !vars.some(v => v.name === context.activeVariable)) {
        patch.activeVariable = vars[0].name;
      }
    } else if (args?.path && typeof args.path === 'string' && !patch.activePath) {
      patch.activePath = args.path;
    }

    const sb = result.metadata?.spatial_bounds || result.summary?.spatial_bounds;
    if (sb && Number.isFinite(sb.west) && Number.isFinite(sb.south) && Number.isFinite(sb.east) && Number.isFinite(sb.north)) {
      const isPoint = Math.abs(sb.east - sb.west) < 0.01 && Math.abs(sb.north - sb.south) < 0.01;
      if (isPoint) {
        patch.argoStation = { lat: sb.south, lon: sb.west, label: runEntry?.humanTitle || 'Station' };
      } else {
        patch.datasetBounds = [sb.west, sb.south, sb.east, sb.north];
      }
    }

    if (result.summary?.station && Number.isFinite(result.summary.station.lat) && Number.isFinite(result.summary.station.lon)) {
      patch.argoStation = {
        lat: result.summary.station.lat,
        lon: result.summary.station.lon,
        label: result.summary.station.label || 'Argo Float',
      };
    }

    if (action === 'float_search' && Array.isArray(result.floats)) {
      patch.discoveredFloats = result.floats;
    }

    const figUrl = result.artifact_urls?.figure_png || result.artifact_urls?.ts_figure_png || '';
    const pdfUrl = result.artifact_urls?.figure_pdf || result.artifact_urls?.ts_figure_pdf || '';
    if (figUrl) {
      patch.featuredFigureUrl = figUrl;
      patch.featuredPdfUrl = pdfUrl;
      patch.featuredRunId = result.manifest?.run_id || '';
      patch.featuredCaption = runEntry?.humanTitle || action.toUpperCase();
    }

    if (result.artifact_urls?.overlay_png && sb) {
      patch.mapOverlayUrl = result.artifact_urls.overlay_png;
      patch.mapOverlayBounds = [sb.west, sb.south, sb.east, sb.north];
      patch.mapOverlayMeta = result.summary?.overlay_meta || null;
    }

    return update(patch, source);
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }

  function formatForAgentPrompt() {
    const lines = [
      '## Live Ocean Studio Workbench State',
      `- Active Study ROI [west, south, east, north]: [${context.bbox.join(', ')}] (preset: ${context.selectedBasinId})`,
      `- Map Layers: basemap=${context.basemap}, NASA_MUR_SST=${context.nasaSstEnabled ? `ON (${context.nasaSstDate})` : 'OFF'}`,
    ];
    if (context.cwd) lines.push(`- Canonical Workspace Root: ${context.cwd}`);
    if (context.activePath) lines.push(`- Active Dataset in Studio: ${context.activePath}`);
    if (context.activeVariable) {
      lines.push(`- Active Plot Focus: variable=${context.activeVariable}, time_index=${context.activeTimeIndex}, depth_index=${context.activeDepthIndex}`);
    }
    const meta = context.inspectMeta?.metadata;
    if (meta) {
      const varNames = (meta.variables || []).map(v => `${v.name}${v.units ? ` [${v.units}]` : ''}`).slice(0, 8).join(', ');
      lines.push(`- Inspected CF Metadata: geometry=${meta.grid_geometry}, vertical=${meta.vertical_coordinate?.kind || 'surface'}, calendar=${meta.calendar || 'standard'}, variables=[${varNames}]`);
    }
    if (context.featuredCaption) {
      lines.push(`- Current Figure on Stage: ${context.featuredCaption}${context.featuredRunId ? ` (${context.featuredRunId})` : ''}`);
    }
    lines.push('- Collaboration rule: Reuse this active workspace, active dataset, and active ROI unless the user explicitly asks to switch; you can call ocean_studio_focus to update the Ocean Studio map/tab/dataset live for the user.');
    return lines.join('\n');
  }

  return { get, update, syncFromToolResult, subscribe, formatForAgentPrompt };
}
