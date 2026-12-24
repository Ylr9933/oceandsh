import { getPublicOceanGptConfig } from '../runtime/oceangpt-config.js';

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
    activeTab: 'data',
    plotKind: 'map',
    followAgent: true,
    activeSubLab: 'schema',
    activePath: '',
    scopedPaths: {
      visual: '',
      schema: '',
      argo: '',
      extremes: '',
      forecast: '',
    },
    activeVariable: 'sst',
    activeTimeIndex: 0,
    activeDepthIndex: 0,
    inspectMeta: null,
    datasetBounds: null,
    argoStation: null,
    discoveredFloats: [],
    workspaceFiles: [],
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
    if (Object.hasOwn(clean, 'scopedPaths') && clean.scopedPaths && typeof clean.scopedPaths === 'object') {
      const merged = { ...context.scopedPaths };
      for (const slot of ['visual', 'schema', 'argo', 'extremes', 'forecast']) {
        if (typeof clean.scopedPaths[slot] === 'string') merged[slot] = clean.scopedPaths[slot];
      }
      clean.scopedPaths = merged;
    }
    if (Object.hasOwn(clean, 'activePath') && clean.activePath !== context.activePath) {
      clean.inspectMeta ??= null;
      clean.activeTimeIndex ??= 0;
      clean.activeDepthIndex ??= 0;
    }
    if (Object.hasOwn(clean, 'bbox') && (!Array.isArray(clean.bbox) || clean.bbox.length !== 4 ||
      !clean.bbox.every(Number.isFinite) || clean.bbox[0] >= clean.bbox[2] ||
      clean.bbox[1] >= clean.bbox[3] || clean.bbox[0] < -180 || clean.bbox[2] > 360 ||
      clean.bbox[1] < -90 || clean.bbox[3] > 90)) throw new Error('Invalid study bounds.');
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

    if (source === 'agent' && !context.followAgent) return get();
    if (runEntry?.cwd) patch.cwd = runEntry.cwd;
    if (action === 'sample' && result.summary?.primary_path) {
      patch.activePath = result.summary.primary_path;
    } else if ((action === 'forecast' || action === 'download' || action === 'float' || action === 'subset') && result.artifacts?.dataset_nc) {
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

    if (action === 'sample' && result.summary?.files) {
      const f = result.summary.files;
      patch.scopedPaths = {
        ...context.scopedPaths,
        ...(f.spatial_field ? { visual: f.spatial_field, schema: f.spatial_field } : {}),
        ...(f.argo_profile ? { argo: f.argo_profile } : {}),
        ...(f.extremes_series ? { extremes: f.extremes_series } : {}),
        ...(f.forecast_hindcast ? { forecast: f.forecast_hindcast } : {}),
      };
    } else if (patch.activePath) {
      const slotByAct = {
        plot: 'visual', forecast: 'visual', download: 'visual',
        inspect: 'schema', summary: 'schema', quality: 'schema', subset: 'schema',
        argo: 'argo', float: 'argo', events: 'extremes', evaluate: 'forecast',
      };
      const slot = slotByAct[action];
      if (slot) patch.scopedPaths = { ...context.scopedPaths, [slot]: patch.activePath };
    }

    if (source === 'agent') {
      const views = {
        plot: 'visual', forecast: 'visual', evaluate: 'forecast', report: 'research', code: 'research',
        reproduce: 'research', run_code: 'research', oceangraph: 'research',
        argo: 'analysis', events: 'analysis', summary: 'analysis', inspect: 'analysis', quality: 'analysis',
        sample: 'data', download: 'data', float_search: 'data', subset: 'data', float: 'analysis',
      };
      if (views[action]) patch.activeTab = views[action];
      if (patch.activeTab === 'analysis') patch.activeSubLab = action === 'events' ? 'extremes' : ['argo','float'].includes(action) ? 'argo' : 'schema';
    }
    if (args.variable) patch.activeVariable = args.variable;
    if (action === 'plot') {
      patch.plotKind = args.kind || 'map';
      patch.activeTimeIndex = args.time_index ?? 0;
      patch.activeDepthIndex = args.depth_index ?? 0;
    }
    if (['forecast', 'download', 'sample'].includes(action)) patch.plotKind = 'map';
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
    lines.push(`- Studio view: ${context.activeTab} / ${context.activeTab === 'visual' ? context.plotKind : context.activeSubLab}`);
    if (context.cwd) lines.push(`- Canonical Workspace Root: ${context.cwd}`);
    if (context.activePath) lines.push(`- Active Dataset in Studio: ${context.activePath}`);
    const slotEntries = Object.entries(context.scopedPaths || {}).filter(([, p]) => Boolean(p));
    if (slotEntries.length > 0) {
      const slotSummary = slotEntries.map(([slot, p]) => `${slot}=${p}`).join(' | ');
      lines.push(`- Ready Workbench Datasets by Module: ${slotSummary}`);
    }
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
    if (Array.isArray(context.workspaceFiles) && context.workspaceFiles.length > 0) {
      const filesSummary = context.workspaceFiles
        .slice(0, 12)
        .map(f => `${f.relativePath || f.name}${f.vars?.length ? ` (${f.vars.slice(0, 4).join(',')})` : ''}`)
        .join('; ');
      lines.push(`- Workspace NetCDF Files (${context.workspaceFiles.length}): ${filesSummary}`);
    }
    const ogpt = getPublicOceanGptConfig();
    if (ogpt.configured) {
      lines.push(`- OceanGPT Service Mode: OceanGPT Key active (${ogpt.keyPreview}; cloud_forecast_backend=${ogpt.forecastBackendReady ? 'connected' : 'pending_launch'})`);
    } else {
      lines.push('- OceanGPT Service Mode: Free BYOK Local (using DSH model; local analysis, plotting & public NOAA/Argo downloads are unlimited; cloud XiHe forecast service requires an OceanGPT Key once enabled)');
    }
    lines.push('- Collaboration rule: Reuse this active workspace, active dataset, and active ROI unless the user explicitly asks to switch; you can call ocean_studio_focus to update the Ocean Studio map/tab/dataset live for the user.');
    return lines.join('\n');
  }

  return { get, update, syncFromToolResult, subscribe, formatForAgentPrompt };
}
