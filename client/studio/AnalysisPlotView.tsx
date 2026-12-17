import { useEffect, useMemo, useState } from 'react';
import { Compass, Flame, Layers, LineChart, MessageSquare, Play, Radar, ShieldCheck, Waves } from 'lucide-react';
import { sendToAgent } from '../api/client';
import { FigureStage } from '../components/FigureStage';
import { MetricStrip } from '../components/MetricStrip';
import { OceanSelect, OceanSelectOption } from '../components/OceanSelect';
import {
  executeStudioAction,
  patchStudio,
  selectActiveDataset,
  showToast,
  StudioState,
  togglePinRun,
  WorkspaceDataset,
} from '../state/studioStore';
import { formatQartodCheck, formatUnits, getDefaultQartodBounds } from '../utils/formatters';

interface AnalysisPlotViewProps {
  state: StudioState;
  ctx: any;
}

const CMAP_SWATCHES: { id: string; label: string; gradient: string }[] = [
  { id: '', label: 'Auto', gradient: 'linear-gradient(90deg, #0b5c7a 0%, #2dd4bf 50%, #fbbf24 100%)' },
  { id: 'thermal', label: 'Thermal', gradient: 'linear-gradient(90deg, #042333, #573b88, #c85258, #f9c74f)' },
  { id: 'haline', label: 'Haline', gradient: 'linear-gradient(90deg, #2a186c, #1f6f8b, #4ec082, #fdef9a)' },
  { id: 'dense', label: 'Dense', gradient: 'linear-gradient(90deg, #e7f0fa, #7ea8be, #4357ad, #29173c)' },
  { id: 'speed', label: 'Speed', gradient: 'linear-gradient(90deg, #f3f7d4, #6ebc5a, #1d745a, #172313)' },
  { id: 'balance', label: 'Balance', gradient: 'linear-gradient(90deg, #1b2d80, #7fb3d5, #f2f2f2, #d46b57, #611216)' },
  { id: 'oxy', label: 'Oxygen', gradient: 'linear-gradient(90deg, #400505, #d99124, #f5f5f5, #1f5f8b)' },
  { id: 'algae', label: 'Algae', gradient: 'linear-gradient(90deg, #d7f9d1, #5ebc79, #1d6f42, #112a1d)' },
  { id: 'deep', label: 'Deep', gradient: 'linear-gradient(90deg, #fdfdcd, #5ac2a5, #3a6fa1, #28194a)' },
];

function fileNameOnly(p?: string): string {
  if (!p) return 'active dataset';
  return p.split(/[\\/]/).pop() || p;
}

function headerVarsFor(ds: WorkspaceDataset | null | undefined, inspectVars: any[]) {
  const fromHeader = ds?.header?.variables || [];
  if (fromHeader.length > 0) {
    return fromHeader.filter(v => !String(v.name).toUpperCase().endsWith('_QC'));
  }
  return inspectVars
    .filter((v: any) => !String(v.name).toUpperCase().endsWith('_QC'))
    .map((v: any) => ({ name: String(v.name), dims: v.dims || [], units: v.units || '' }));
}

export function AnalysisPlotView({ state, ctx }: AnalysisPlotViewProps) {
  const sub = state.activeSubLab;
  const meta = state.inspectMeta?.metadata;
  const vars: any[] = (meta?.variables || []).filter((v: any) => !String(v.name).toUpperCase().endsWith('_QC'));
  const dims = meta?.dimensions || {};
  const timeDimName = Object.keys(dims).find(d => /^(time|t)$/i.test(d)) || 'time';
  const timeSteps = Number(dims[timeDimName] || meta?.time_coverage?.steps || 1);
  const vertName: string | null = meta?.vertical_coordinate?.name
    || Object.keys(dims).find(d => /^(depth|zlev|deptht|lev|z|s_rho|sigma)$/i.test(d))
    || null;
  const depthLevels = vertName ? Number(dims[vertName] || 1) : 1;
  const latDimName = Object.keys(dims).find(d => /^(lat|latitude|y|nav_lat)$/i.test(d)) || 'lat';
  const lonDimName = Object.keys(dims).find(d => /^(lon|longitude|x|nav_lon)$/i.test(d)) || 'lon';
  const coordVals = meta?.coord_values || {};

  // ---- Plots state ----
  const [plotKind, setPlotKind] = useState<'map' | 'currents' | 'section' | 'timeseries'>('map');
  const [plotVar, setPlotVar] = useState('');
  const [uVar, setUVar] = useState('');
  const [vVar, setVVar] = useState('');
  const [bgVar, setBgVar] = useState('__none__');
  const [cmap, setCmap] = useState('');
  const [contours, setContours] = useState(true);
  const [sectionAxis, setSectionAxis] = useState<'lon' | 'lat'>('lon');
  const [sliceIndex, setSliceIndex] = useState(25);

  // ---- Quality (QARTOD) state ----
  const [qcVar, setQcVar] = useState('');
  const [qcLower, setQcLower] = useState('-2.5');
  const [qcUpper, setQcUpper] = useState('40.0');

  // ---- Argo TEOS-10 state ----
  const [argoPath, setArgoPath] = useState('');
  const [argoIdx, setArgoIdx] = useState('0');
  const [argoRefP, setArgoRefP] = useState('10');
  const [argoDelta, setArgoDelta] = useState('0.03');
  const [allowRawArgo, setAllowRawArgo] = useState(false);
  const [showTsFigure, setShowTsFigure] = useState(false);

  // ---- Extremes state ----
  const [extremesPath, setExtremesPath] = useState('');
  const [eventMode, setEventMode] = useState<'mhw' | 'mcs' | 'hypoxia' | 'threshold'>('mhw');
  const [eventVar, setEventVar] = useState('');
  const [hypoxiaThresh, setHypoxiaThresh] = useState('2.0');

  // ---- Forecast Skill state ----
  const [evalPath, setEvalPath] = useState('');
  const [obsVar, setObsVar] = useState('');
  const [modelVars, setModelVars] = useState<string[]>([]);
  const [climVar, setClimVar] = useState('__none__');
  const [weightVar, setWeightVar] = useState('__auto__');

  const activeVar = plotVar || vars[0]?.name || '';
  const selectedVarMeta = vars.find((v: any) => v.name === activeVar);
  const hasDepthForVar = Boolean(vertName && selectedVarMeta?.dims?.includes(vertName) && depthLevels > 1);
  const varWithDepth = vars.find((v: any) => vertName && Array.isArray(v.dims) && v.dims.includes(vertName));

  const uMeta = vars.find((v: any) => v.name === uVar);
  const vMeta = vars.find((v: any) => v.name === vVar);
  const currentsHaveDepth = Boolean(
    vertName && depthLevels > 1 && (uMeta?.dims?.includes(vertName) || vMeta?.dims?.includes(vertName)),
  );
  const showDepthSlider = (plotKind === 'map' && hasDepthForVar)
    || (plotKind === 'currents' && currentsHaveDepth)
    || (plotKind === 'timeseries' && hasDepthForVar);
  const transectLen = Math.max(1, Number((sectionAxis === 'lon' ? dims[latDimName] : dims[lonDimName]) || 1));
  const safeSliceIndex = Math.min(sliceIndex, Math.max(0, transectLen - 1));

  // Synchronize plot & QARTOD variable selections when active dataset changes
  const varSig = vars.map((v: any) => v.name).join(',');
  useEffect(() => {
    if (vars.length === 0) return;
    if (!plotVar || !vars.some((v: any) => v.name === plotVar)) {
      setPlotVar(vars[0].name);
    }
    const foundU = vars.find((v: any) => /^(u|uo|u_surf|eastward_sea_water_velocity)$/i.test(v.name));
    const foundV = vars.find((v: any) => /^(v|vo|v_surf|northward_sea_water_velocity)$/i.test(v.name));
    const foundBg = vars.find((v: any) => /^(ssh|zos|sst|speed|temp)$/i.test(v.name) && v.name !== foundU?.name && v.name !== foundV?.name);
    if (!uVar || !vars.some((v: any) => v.name === uVar)) setUVar(foundU?.name || '');
    if (!vVar || !vars.some((v: any) => v.name === vVar)) setVVar(foundV?.name || '');
    if (bgVar === '__none__' && foundBg) setBgVar(foundBg.name);

    if (!qcVar || !vars.some((v: any) => v.name === qcVar)) {
      const next = vars[0];
      setQcVar(next.name);
      const [lo, hi] = getDefaultQartodBounds(next.name, next.units);
      setQcLower(lo);
      setQcUpper(hi);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.activePath, varSig]);

  useEffect(() => {
    if (plotKind === 'section' && !hasDepthForVar && varWithDepth) {
      setPlotVar(varWithDepth.name);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plotKind, vertName, varSig]);

  // ---- Real dataset capability matching (NO fake hardcoded defaults!) ----
  const argoDatasets = useMemo(
    () => state.datasets.filter(d => d.header?.kind === 'argo'),
    [state.datasets],
  );
  const argoTargetDs = useMemo(() => {
    if (argoPath && argoDatasets.some(d => d.path === argoPath)) {
      return argoDatasets.find(d => d.path === argoPath) || null;
    }
    const activeArgo = argoDatasets.find(d => d.path === state.activePath);
    return activeArgo || argoDatasets[0] || null;
  }, [argoPath, argoDatasets, state.activePath]);

  const argoRawOnly = Boolean(
    argoTargetDs?.header?.has_argo_raw && !argoTargetDs?.header?.has_argo_adjusted,
  );
  useEffect(() => {
    setAllowRawArgo(false);
  }, [argoTargetDs?.path]);

  // Extremes target dataset & dynamic variable choices
  const extremesTargetDs = useMemo(() => {
    if (extremesPath && state.datasets.some(d => d.path === extremesPath)) {
      return state.datasets.find(d => d.path === extremesPath) || null;
    }
    return (
      state.datasets.find(d => d.header?.kind === 'timeseries')
      || state.datasets.find(d => d.path === state.activePath)
      || state.datasets[0]
      || null
    );
  }, [extremesPath, state.datasets, state.activePath]);

  const extremesVars = useMemo(
    () => headerVarsFor(extremesTargetDs, extremesTargetDs?.path === state.activePath ? vars : []),
    [extremesTargetDs, state.activePath, vars],
  );
  const extremesVarSig = extremesVars.map(v => v.name).join(',');
  useEffect(() => {
    if (extremesVars.length === 0) return;
    if (eventMode === 'hypoxia') {
      const oxy = extremesVars.find(v => /^(o2|oxygen|dissolved_oxygen|do)$/i.test(v.name));
      if (oxy) { setEventVar(oxy.name); return; }
    }
    if (!eventVar || !extremesVars.some(v => v.name === eventVar)) {
      const preferred = extremesVars.find(v => /^(sst|tos|temp|temperature)$/i.test(v.name)) || extremesVars[0];
      setEventVar(preferred.name);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extremesTargetDs?.path, extremesVarSig, eventMode]);

  // Forecast skill target dataset & dynamic obs/models/clim/weight options
  const evalTargetDs = useMemo(() => {
    if (evalPath && state.datasets.some(d => d.path === evalPath)) {
      return state.datasets.find(d => d.path === evalPath) || null;
    }
    return (
      state.datasets.find(d => d.header?.kind === 'hindcast')
      || state.datasets.find(d => d.path === state.activePath && (d.header?.variables?.length || 0) >= 2)
      || state.datasets.find(d => (d.header?.variables?.length || 0) >= 2)
      || null
    );
  }, [evalPath, state.datasets, state.activePath]);

  const evalVars = useMemo(
    () => headerVarsFor(evalTargetDs, evalTargetDs?.path === state.activePath ? vars : []),
    [evalTargetDs, state.activePath, vars],
  );
  const evalVarSig = evalVars.map(v => v.name).join(',');

  useEffect(() => {
    if (evalVars.length === 0) {
      setObsVar('');
      setModelVars([]);
      return;
    }
    const obsCandidate = evalVars.find(v => /^obs/i.test(v.name))
      || evalVars.find(v => /^(sst|tos|temp)$/i.test(v.name))
      || evalVars[0];
    setObsVar(prev => (prev && evalVars.some(v => v.name === prev) ? prev : obsCandidate.name));

    const autoModels = evalVars.filter(v => /^model|^fcst|^xihe|^hycom/i.test(v.name)).map(v => v.name);
    const fallbackModels = evalVars.filter(v => v.name !== obsCandidate.name && !/climatology|clim|area|mask/i.test(v.name)).slice(0, 3).map(v => v.name);
    setModelVars(autoModels.length > 0 ? autoModels : fallbackModels);

    const foundClim = evalVars.find(v => /climatology|clim/i.test(v.name));
    setClimVar(foundClim ? foundClim.name : '__none__');

    const foundWeight = evalVars.find(v => /cell_area|area_weight|^area$/i.test(v.name));
    setWeightVar(foundWeight ? foundWeight.name : '__auto__');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evalTargetDs?.path, evalVarSig]);

  // ---- Combobox Option Lists ----
  const datasetOptions: OceanSelectOption[] = useMemo(() => (
    state.datasets.map(d => ({
      value: d.path,
      label: d.name,
      meta: `${d.header?.summary_badge || d.kind.toUpperCase()} · ${(d.bytes / 1024).toFixed(1)} KB`,
      badge: d.header?.variables?.length ? (d.header.variables.length === 1 ? '1 var' : `${d.header.variables.length} vars`) : undefined,
      badgeTone: d.header?.kind === 'argo' ? 'ok' : d.header?.kind === 'hindcast' ? 'accent' : 'muted',
    }))
  ), [state.datasets]);

  const activeVarOptions: OceanSelectOption[] = useMemo(() => (
    vars.map((v: any) => ({
      value: v.name,
      label: v.name,
      meta: `${(v.dims || []).join(' × ')}${v.units ? ` · ${formatUnits(v.units)}` : ''}`,
    }))
  ), [vars]);

  const argoDatasetOptions: OceanSelectOption[] = useMemo(() => (
    state.datasets.map(d => {
      const isArgo = d.header?.kind === 'argo';
      return {
        value: d.path,
        label: d.name,
        group: isArgo ? 'Argo Profiles' : 'Other Datasets',
        meta: d.header?.summary_badge || d.kind.toUpperCase(),
        badge: isArgo ? (d.header?.has_argo_adjusted ? 'Adjusted' : 'Real-Time') : 'Grid / Series',
        badgeTone: isArgo ? (d.header?.has_argo_adjusted ? 'ok' : 'warn') : 'muted',
        disabled: !isArgo,
        reason: !isArgo ? 'Not an Argo profile dataset' : undefined,
      };
    })
  ), [state.datasets]);

  const extremesVarOptions: OceanSelectOption[] = useMemo(() => (
    extremesVars.map(v => ({
      value: v.name,
      label: v.name,
      meta: `${(v.dims || []).join(' × ')}${v.units ? ` · ${v.units}` : ''}`,
    }))
  ), [extremesVars]);

  const evalDatasetOptions: OceanSelectOption[] = useMemo(() => (
    state.datasets.map(d => {
      const nVars = d.header?.variables?.length || 0;
      const compatible = nVars >= 2 && d.header?.kind !== 'argo';
      return {
        value: d.path,
        label: d.name,
        meta: `${d.header?.summary_badge || d.kind.toUpperCase()} · ${nVars} vars`,
        badge: d.header?.kind === 'hindcast' ? 'Hindcast' : compatible ? 'Multi-var' : 'Single-var',
        badgeTone: d.header?.kind === 'hindcast' ? 'ok' : compatible ? 'accent' : 'muted',
        disabled: !compatible,
        reason: !compatible ? 'Needs ≥ 2 numeric variables (obs + model)' : undefined,
      };
    })
  ), [state.datasets]);

  const plotRes = state.lastResults.plot;
  const qcRes = state.lastResults.quality;
  const argoRes = state.lastResults.argo;
  const eventsRes = state.lastResults.events;
  const evalRes = state.lastResults.evaluate;

  // Strict per-lens figure, PDF, caption, and runId isolation (zero cross-tab pin/figure leakage)
  const currentImg = (() => {
    if (sub === 'plots') return plotRes?.artifact_urls?.figure_png || '';
    if (sub === 'quality') return qcRes?.artifact_urls?.figure_png || '';
    if (sub === 'argo') {
      if (showTsFigure && argoRes?.artifact_urls?.ts_figure_png) return argoRes.artifact_urls.ts_figure_png;
      return argoRes?.artifact_urls?.figure_png || '';
    }
    if (sub === 'extremes') return eventsRes?.artifact_urls?.figure_png || '';
    if (sub === 'evaluate') return evalRes?.artifact_urls?.figure_png || '';
    return '';
  })();

  const currentPdf = (() => {
    if (sub === 'plots') return plotRes?.artifact_urls?.figure_pdf || '';
    if (sub === 'quality') return qcRes?.artifact_urls?.figure_pdf || '';
    if (sub === 'argo') {
      if (showTsFigure && argoRes?.artifact_urls?.ts_figure_pdf) return argoRes.artifact_urls.ts_figure_pdf;
      return argoRes?.artifact_urls?.figure_pdf || '';
    }
    if (sub === 'extremes') return eventsRes?.artifact_urls?.figure_pdf || '';
    if (sub === 'evaluate') return evalRes?.artifact_urls?.figure_pdf || '';
    return '';
  })();

  const currentRunId = (() => {
    if (sub === 'plots') return plotRes?.manifest?.run_id || '';
    if (sub === 'quality') return qcRes?.manifest?.run_id || '';
    if (sub === 'argo') return argoRes?.manifest?.run_id || '';
    if (sub === 'extremes') return eventsRes?.manifest?.run_id || '';
    if (sub === 'evaluate') return evalRes?.manifest?.run_id || '';
    return '';
  })();

  const currentCaption = (() => {
    if (sub === 'plots') return plotRes?.summary?.kind === 'currents'
      ? `Surface Currents · ${plotRes.summary.bg_var || 'speed'}`
      : `Spatial Plot · ${plotRes?.summary?.variable || activeVar}`;
    if (sub === 'quality') return `QARTOD Spatial Anomaly Map — ${qcRes?.summary?.variable || qcVar}`;
    if (sub === 'argo') return showTsFigure ? 'TEOS-10 T-S Isopycnal Diagram' : 'Argo TEOS-10 4-Panel Profile';
    if (sub === 'extremes') return `Ocean Extremes — ${eventsRes?.summary?.variable || eventVar}`;
    if (sub === 'evaluate') return `Taylor Skill Evaluation${evalRes?.summary?.best_rmse_model ? ` · Best: ${evalRes.summary.best_rmse_model}` : ''}`;
    return '';
  })();

  async function askAgent(prompt: string) {
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? 'Asked Ocean Scientist in chat.' : res.ok ? 'Staged prompt in chat.' : (res.error || 'No active session.'));
  }

  function handleSelectQcVar(nextVar: string) {
    setQcVar(nextVar);
    const vMeta = vars.find((v: any) => v.name === nextVar);
    const [lo, hi] = getDefaultQartodBounds(nextVar, vMeta?.units);
    setQcLower(lo);
    setQcUpper(hi);
  }

  function toggleModelVar(name: string) {
    setModelVars(prev => (prev.includes(name) ? prev.filter(v => v !== name) : [...prev, name]));
  }

  async function loadBenchmarkFromEmpty() {
    const res = await executeStudioAction('sample');
    const primary = res?.summary?.primary_path;
    if (primary) {
      await selectActiveDataset(primary);
      showToast('Loaded benchmark dataset suite.');
    }
  }

  const evalSelectableModels = evalVars.filter(v => v.name !== obsVar && v.name !== climVar && v.name !== weightVar);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* 5-Lens Segmented Science Switcher — stays anchored at top regardless of figure */}
      <div className="ocean-segmented" role="group" aria-label="Explore lenses" style={{ overflowX: 'auto' }}>
        <button type="button" aria-pressed={sub === 'plots'} onClick={() => patchStudio({ activeSubLab: 'plots' })}>
          <LineChart size={12} /> Fields &amp; 4D
        </button>
        <button type="button" aria-pressed={sub === 'quality'} onClick={() => patchStudio({ activeSubLab: 'quality' })}>
          <ShieldCheck size={12} /> Quality
        </button>
        <button type="button" aria-pressed={sub === 'argo'} onClick={() => patchStudio({ activeSubLab: 'argo' })}>
          <Waves size={12} /> Argo
        </button>
        <button type="button" aria-pressed={sub === 'extremes'} onClick={() => patchStudio({ activeSubLab: 'extremes' })}>
          <Flame size={12} /> Extremes
        </button>
        <button type="button" aria-pressed={sub === 'evaluate'} onClick={() => patchStudio({ activeSubLab: 'evaluate' })}>
          <Radar size={12} /> Skill
        </button>
      </div>

      {Boolean(currentImg) && (
        <FigureStage
          imageUrl={currentImg}
          pdfUrl={currentPdf}
          caption={currentCaption}
          runId={currentRunId}
          pinned={Boolean(currentRunId && state.pinnedRunIds.includes(currentRunId))}
          onPin={currentRunId ? () => void togglePinRun(currentRunId) : undefined}
          onDiscuss={() => void askAgent(
            `Review this ${currentCaption || sub} figure from ${fileNameOnly(state.activePath)}. Interpret the physical patterns, lateral/vertical gradients, and methodological caveats.`,
          )}
        />
      )}

      {/* ---- Lens 1: Fields & 4D ---- */}
      {sub === 'plots' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title"><Layers size={14} /> 4D Oceanographic Graphics</span>
            {state.activePath && <span className="oc-card-h-sub ocean-mono">{fileNameOnly(state.activePath)}</span>}
          </div>
          <div className="oc-card-b">
            {state.datasets.length === 0 ? (
              <div className="oc-empty">
                <h4>No dataset selected</h4>
                <p>Acquire ocean datasets in Data or load the verification benchmark to render 4D plots.</p>
                <div className="ocean-row">
                  <button type="button" className="ocean-btn ocean-btn-primary" onClick={() => patchStudio({ activeTab: 'data' })}>
                    Open Data Tab
                  </button>
                  <button type="button" className="ocean-btn" onClick={() => void loadBenchmarkFromEmpty()}>
                    <Play size={12} /> Load Benchmark
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="ocean-row">
                  <div className="ocean-field">
                    <label>Dataset</label>
                    <OceanSelect
                      value={state.activePath}
                      options={datasetOptions}
                      placeholder="Choose dataset…"
                      aria-label="Plot Dataset"
                      onValueChange={p => void selectActiveDataset(p)}
                    />
                  </div>
                  <div className="ocean-field">
                    <label>Plot Kind</label>
                    <OceanSelect
                      searchable={false}
                      value={plotKind}
                      aria-label="Plot Kind"
                      options={[
                        { value: 'map', label: 'Spatial Scalar Map', meta: '2D lat/lon contoured field' },
                        { value: 'currents', label: 'Surface Currents (Vectors)', meta: 'Quiver overlay on scalar backdrop' },
                        { value: 'section', label: 'Vertical Cross-Section', meta: 'Depth × transect slice' },
                        { value: 'timeseries', label: 'Area-Weighted Time Series', meta: 'cos(lat)-weighted temporal curve' },
                      ]}
                      onValueChange={val => setPlotKind(val as any)}
                    />
                  </div>
                </div>

                {plotKind !== 'currents' ? (
                  <div className="ocean-field">
                    <label>Variable</label>
                    <OceanSelect
                      value={activeVar}
                      options={activeVarOptions}
                      placeholder="Select numeric variable…"
                      aria-label="Plot Variable"
                      onValueChange={v => setPlotVar(v)}
                    />
                  </div>
                ) : (
                  <>
                    <div className="ocean-row">
                      <div className="ocean-field">
                        <label>Zonal Velocity (u)</label>
                        <OceanSelect
                          value={uVar}
                          options={activeVarOptions}
                          placeholder="Select u variable…"
                          aria-label="Zonal Velocity Variable"
                          onValueChange={v => setUVar(v)}
                        />
                      </div>
                      <div className="ocean-field">
                        <label>Meridional Velocity (v)</label>
                        <OceanSelect
                          value={vVar}
                          options={activeVarOptions}
                          placeholder="Select v variable…"
                          aria-label="Meridional Velocity Variable"
                          onValueChange={v => setVVar(v)}
                        />
                      </div>
                      <div className="ocean-field">
                        <label>Scalar Backdrop</label>
                        <OceanSelect
                          value={bgVar}
                          options={[
                            { value: '__none__', label: 'Current Speed (Auto)', meta: '√(u² + v²)' },
                            ...activeVarOptions,
                          ]}
                          aria-label="Scalar Backdrop Variable"
                          onValueChange={v => setBgVar(v)}
                        />
                      </div>
                    </div>
                    {(!uVar || !vVar) && vars.length > 0 && (
                      <div className="ocean-warning-box">
                        Select explicit u and v velocity components, or switch Plot Kind to Spatial Scalar Map if this dataset contains only scalar fields.
                      </div>
                    )}
                  </>
                )}

                {(timeSteps > 1 || showDepthSlider || plotKind === 'section') && (
                  <div className="ocean-row">
                    {timeSteps > 1 && plotKind !== 'timeseries' && (
                      <div className="ocean-field">
                        <label>
                          Time{coordVals.time?.[state.activeTimeIndex] ? `: ${coordVals.time[state.activeTimeIndex]}` : ''} ({Math.min(state.activeTimeIndex, timeSteps - 1) + 1}/{timeSteps})
                        </label>
                        <input
                          type="range"
                          min={0}
                          max={timeSteps - 1}
                          value={Math.min(state.activeTimeIndex, timeSteps - 1)}
                          onChange={e => patchStudio({ activeTimeIndex: Number(e.target.value) })}
                        />
                      </div>
                    )}
                    {showDepthSlider && (
                      <div className="ocean-field">
                        <label>
                          Depth{coordVals.vertical?.[state.activeDepthIndex] !== undefined ? `: ${coordVals.vertical[state.activeDepthIndex]} m` : ''} ({Math.min(state.activeDepthIndex, depthLevels - 1) + 1}/{depthLevels})
                        </label>
                        <input
                          type="range"
                          min={0}
                          max={depthLevels - 1}
                          value={Math.min(state.activeDepthIndex, depthLevels - 1)}
                          onChange={e => patchStudio({ activeDepthIndex: Number(e.target.value) })}
                        />
                      </div>
                    )}
                    {plotKind === 'section' && (
                      <>
                        <div className="ocean-field">
                          <label>Transect Axis</label>
                          <OceanSelect
                            searchable={false}
                            value={sectionAxis}
                            aria-label="Transect Axis"
                            options={[
                              { value: 'lon', label: 'Zonal (along Longitude)' },
                              { value: 'lat', label: 'Meridional (along Latitude)' },
                            ]}
                            onValueChange={v => setSectionAxis(v as 'lon' | 'lat')}
                          />
                        </div>
                        <div className="ocean-field">
                          <label>
                            {sectionAxis === 'lon' ? 'Transect Latitude' : 'Transect Longitude'}
                            {(() => {
                              const arr = sectionAxis === 'lon' ? coordVals.lat : coordVals.lon;
                              const val = Array.isArray(arr) ? arr[Math.min(safeSliceIndex, Math.max(0, arr.length - 1))] : undefined;
                              if (val === undefined) return ` (slice ${safeSliceIndex})`;
                              const unit = sectionAxis === 'lon' ? (val >= 0 ? '°N' : '°S') : (val >= 0 ? '°E' : '°W');
                              return `: ${Math.abs(val).toFixed(2)}${unit}`;
                            })()}
                          </label>
                          <input
                            type="range"
                            min={0}
                            max={Math.max(0, transectLen - 1)}
                            value={safeSliceIndex}
                            onChange={e => setSliceIndex(Number(e.target.value))}
                          />
                        </div>
                      </>
                    )}
                  </div>
                )}

                {plotKind === 'section' && !varWithDepth && vars.length > 0 && (
                  <div className="ocean-warning-box">
                    The active dataset lacks a 3D vertical dimension. Select a 3D/4D file or switch Plot Kind to Spatial Scalar Map.
                  </div>
                )}

                <div>
                  <div className="ocean-muted" style={{ fontSize: 11, fontWeight: 500, marginBottom: 5 }}>
                    cmocean Perceptual Colormap
                  </div>
                  <div className="ocean-cmap-grid" role="radiogroup" aria-label="cmocean Colormap">
                    {CMAP_SWATCHES.map(sw => (
                      <button
                        key={sw.id || 'auto'}
                        type="button"
                        className={`ocean-cmap-btn ${cmap === sw.id ? 'is-selected' : ''}`}
                        onClick={() => setCmap(sw.id)}
                        title={sw.label}
                      >
                        <span className="ocean-cmap-ramp" style={{ background: sw.gradient }} />
                        <span>{sw.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="ocean-row" style={{ justifyContent: 'space-between' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                    <input type="checkbox" checked={contours} onChange={e => setContours(e.target.checked)} />
                    Draw isolines
                  </label>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-primary"
                    disabled={!state.activePath || Boolean(state.busyAction) || (plotKind === 'currents' && (!uVar || !vVar))}
                    onClick={() => void executeStudioAction('plot', {
                      path: state.activePath,
                      kind: plotKind,
                      variable: activeVar,
                      u_var: uVar,
                      v_var: vVar,
                      ...(bgVar !== '__none__' ? { bg_var: bgVar } : {}),
                      time_index: state.activeTimeIndex,
                      depth_index: state.activeDepthIndex,
                      axis: sectionAxis,
                      slice_index: safeSliceIndex,
                      contours,
                      ...(cmap ? { cmap } : {}),
                    })}
                  >
                    Render Figure (PNG &amp; PDF)
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ---- Lens 2: IOOS QARTOD Quality ---- */}
      {sub === 'quality' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title"><ShieldCheck size={14} /> IOOS QARTOD Quality Screening</span>
            <span className="ocean-pill ocean-pill-ok">Original File Preserved</span>
          </div>
          <div className="oc-card-b">
            {state.datasets.length === 0 ? (
              <div className="oc-empty">
                <h4>No dataset selected for QARTOD screening</h4>
                <p>Select or acquire a NetCDF dataset in Data to check gross range, spikes, and missingness.</p>
              </div>
            ) : (
              <>
                <div className="ocean-row">
                  <div className="ocean-field">
                    <label>Dataset</label>
                    <OceanSelect
                      value={state.activePath}
                      options={datasetOptions}
                      placeholder="Select dataset…"
                      aria-label="QARTOD Dataset"
                      onValueChange={p => void selectActiveDataset(p)}
                    />
                  </div>
                  <div className="ocean-field">
                    <label>Variable</label>
                    <OceanSelect
                      value={qcVar || vars[0]?.name || ''}
                      options={activeVarOptions}
                      placeholder="Select variable…"
                      aria-label="QARTOD Variable"
                      onValueChange={handleSelectQcVar}
                    />
                  </div>
                </div>
                {(timeSteps > 1 || (vertName && depthLevels > 1 && vars.find((v: any) => v.name === (qcVar || vars[0]?.name))?.dims?.includes(vertName))) && (
                  <div className="ocean-row">
                    {timeSteps > 1 && (
                      <div className="ocean-field">
                        <label>
                          Time Slice{coordVals.time?.[state.activeTimeIndex] ? `: ${coordVals.time[state.activeTimeIndex]}` : ''} ({Math.min(state.activeTimeIndex, timeSteps - 1) + 1}/{timeSteps})
                        </label>
                        <input
                          type="range"
                          min={0}
                          max={timeSteps - 1}
                          value={Math.min(state.activeTimeIndex, timeSteps - 1)}
                          onChange={e => patchStudio({ activeTimeIndex: Number(e.target.value) })}
                        />
                      </div>
                    )}
                    {vertName && depthLevels > 1 && vars.find((v: any) => v.name === (qcVar || vars[0]?.name))?.dims?.includes(vertName) && (
                      <div className="ocean-field">
                        <label>
                          Depth Slice{coordVals.vertical?.[state.activeDepthIndex] !== undefined ? `: ${coordVals.vertical[state.activeDepthIndex]} m` : ''} ({Math.min(state.activeDepthIndex, depthLevels - 1) + 1}/{depthLevels})
                        </label>
                        <input
                          type="range"
                          min={0}
                          max={depthLevels - 1}
                          value={Math.min(state.activeDepthIndex, depthLevels - 1)}
                          onChange={e => patchStudio({ activeDepthIndex: Number(e.target.value) })}
                        />
                      </div>
                    )}
                  </div>
                )}
                <div className="ocean-row-end">
                  <div className="ocean-field">
                    <label>
                      Physical Lower Bound
                      {vars.find((v: any) => v.name === (qcVar || vars[0]?.name))?.units
                        ? ` (${formatUnits(vars.find((v: any) => v.name === (qcVar || vars[0]?.name)).units)})`
                        : ''}
                    </label>
                    <input className="ocean-input" value={qcLower} onChange={e => setQcLower(e.target.value)} />
                  </div>
                  <div className="ocean-field">
                    <label>
                      Physical Upper Bound
                      {vars.find((v: any) => v.name === (qcVar || vars[0]?.name))?.units
                        ? ` (${formatUnits(vars.find((v: any) => v.name === (qcVar || vars[0]?.name)).units)})`
                        : ''}
                    </label>
                    <input className="ocean-input" value={qcUpper} onChange={e => setQcUpper(e.target.value)} />
                  </div>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-primary"
                    disabled={!state.activePath || Boolean(state.busyAction)}
                    onClick={() => void executeStudioAction('quality', {
                      path: state.activePath,
                      variable: qcVar || vars[0]?.name || '',
                      lower: Number(qcLower),
                      upper: Number(qcUpper),
                      time_index: state.activeTimeIndex,
                      depth_index: state.activeDepthIndex,
                    }).then(r => {
                      if (r) showToast('Completed QARTOD quality screening.');
                    })}
                  >
                    Run QARTOD QC
                  </button>
                </div>

                {qcRes?.summary && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <MetricStrip
                      items={[
                        { label: 'Valid Pass Rate', value: `${qcRes.summary.pass_pct}%` },
                        { label: 'Pass Cells', value: qcRes.summary.pass_count },
                        { label: 'Suspect', value: qcRes.summary.suspect_count },
                        { label: 'Fail', value: qcRes.summary.fail_count },
                        { label: 'Masked / Land', value: qcRes.summary.missing_count },
                        { label: 'Valid Bounds', value: `${qcRes.summary.bounds?.[0]} .. ${qcRes.summary.bounds?.[1]}` },
                      ]}
                    />
                    <div>
                      <div className="ocean-muted" style={{ fontSize: 11, marginBottom: 4 }}>
                        Cell Disposition Breakdown (100% of {qcRes.summary.total} grid cells):
                      </div>
                      <div className="ocean-qartod-bar" aria-label="QARTOD cell disposition">
                        <div style={{ width: `${(100 * qcRes.summary.pass_count) / Math.max(1, qcRes.summary.total)}%`, background: 'var(--oc-teal)' }} />
                        <div style={{ width: `${(100 * qcRes.summary.suspect_count) / Math.max(1, qcRes.summary.total)}%`, background: 'var(--oc-amber)' }} />
                        <div style={{ width: `${(100 * qcRes.summary.fail_count) / Math.max(1, qcRes.summary.total)}%`, background: 'var(--oc-danger)' }} />
                        <div style={{ width: `${(100 * qcRes.summary.missing_count) / Math.max(1, qcRes.summary.total)}%`, background: '#94A3B8' }} />
                      </div>
                      <div className="ocean-muted" style={{ fontSize: 11, marginTop: 8, marginBottom: 4 }}>
                        Individual Test Triggers (cells can trigger multiple checks):
                      </div>
                      <div className="ocean-row" style={{ gap: 6 }}>
                        {Object.entries(qcRes.summary.checks || {}).map(([k, val]) => (
                          <span key={k} className="ocean-pill">{formatQartodCheck(k)}: <strong>{String(val)}</strong></span>
                        ))}
                      </div>
                    </div>
                    <div className="ocean-row">
                      <button
                        type="button"
                        className="ocean-btn ocean-btn-sm"
                        onClick={() => void askAgent(
                          `QARTOD screening of ${qcRes.summary.variable} in ${fileNameOnly(state.activePath)} flagged ${qcRes.summary.fail_count} fail, ${qcRes.summary.suspect_count} suspect, and ${qcRes.summary.missing_count} missing cells (${Object.entries(qcRes.summary.checks || {}).map(([k, v]) => `${formatQartodCheck(k)}=${v}`).join(', ')}). Diagnose likely physical fronts vs sensor spikes.`,
                        )}
                      >
                        <MessageSquare size={12} /> Diagnose Anomalies with Agent
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ---- Lens 3: TEOS-10 Argo Hydrography ---- */}
      {sub === 'argo' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title">TEOS-10 Argo Hydrography</span>
            {argoDatasets.length > 0 && (
              <span className={`ocean-pill ${argoRawOnly ? 'ocean-pill-warn' : 'ocean-pill-ok'}`}>
                {argoRawOnly ? 'Real-Time Only' : 'Adjusted + QC 1/2'}
              </span>
            )}
          </div>
          <div className="oc-card-b">
            {argoDatasets.length === 0 ? (
              <div className="oc-empty">
                <h4>No Argo profile files in this workspace</h4>
                <p>
                  This workspace currently contains gridded or time-series NetCDF files. Discover live Argo floats in your active basin or load the verification benchmark.
                </p>
                <div className="ocean-row" style={{ marginTop: 4 }}>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-primary"
                    onClick={() => patchStudio({ activeTab: 'data' })}
                  >
                    <Compass size={12} /> Discover Real Argo Floats in Active ROI
                  </button>
                  <button
                    type="button"
                    className="ocean-btn"
                    disabled={Boolean(state.busyAction)}
                    onClick={() => void loadBenchmarkFromEmpty()}
                  >
                    <Play size={12} /> Load Benchmark Suite
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="ocean-field">
                  <label>Argo Profile Dataset</label>
                  <OceanSelect
                    value={argoTargetDs?.path || ''}
                    options={argoDatasetOptions}
                    placeholder="Select Argo profile…"
                    aria-label="Argo Profile Dataset"
                    onValueChange={p => setArgoPath(p)}
                  />
                </div>

                {argoRawOnly && (
                  <div className="ocean-warning-box">
                    <div>
                      <strong>Real-time telemetry detected:</strong> {argoTargetDs?.name} lacks delayed-mode <code>PRES_ADJUSTED</code> / <code>TEMP_ADJUSTED</code> arrays.
                    </div>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', marginTop: 2 }}>
                      <input type="checkbox" checked={allowRawArgo} onChange={e => setAllowRawArgo(e.target.checked)} />
                      Include unadjusted real-time variables (PRES / TEMP / PSAL)
                    </label>
                  </div>
                )}

                <div className="ocean-row-end">
                  <div className="ocean-field"><label>Profile Index</label><input className="ocean-input" value={argoIdx} onChange={e => setArgoIdx(e.target.value)} /></div>
                  <div className="ocean-field"><label>Ref Pressure (dbar)</label><input className="ocean-input" value={argoRefP} onChange={e => setArgoRefP(e.target.value)} /></div>
                  <div className="ocean-field"><label>Δσ₀ (kg m⁻³)</label><input className="ocean-input" value={argoDelta} onChange={e => setArgoDelta(e.target.value)} /></div>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-primary"
                    disabled={!argoTargetDs || (argoRawOnly && !allowRawArgo) || Boolean(state.busyAction)}
                    onClick={() => argoTargetDs && void executeStudioAction('argo', {
                      path: argoTargetDs.path,
                      profile_index: Number(argoIdx) || 0,
                      ref_pressure_dbar: Number(argoRefP) || 10,
                      density_threshold: Number(argoDelta) || 0.03,
                      ...(allowRawArgo ? { allow_raw: true } : {}),
                    })}
                  >
                    Compute TEOS-10
                  </button>
                </div>

                {argoRes?.summary && (
                  <>
                    <div className="ocean-row" style={{ justifyContent: 'space-between' }}>
                      <div className="ocean-segmented">
                        <button type="button" aria-pressed={!showTsFigure} onClick={() => setShowTsFigure(false)}>4-Panel Profile</button>
                        <button type="button" aria-pressed={showTsFigure} onClick={() => setShowTsFigure(true)}>T-S Isopycnal Diagram</button>
                      </div>
                      <button
                        type="button"
                        className="ocean-btn ocean-btn-sm"
                        onClick={() => void askAgent(
                          `Interpret water masses and thermocline structure for Argo profile ${fileNameOnly(argoTargetDs?.path)} at (${argoRes.summary.lat}, ${argoRes.summary.lon}): MLD=${argoRes.summary.mld_m} m, ILD=${argoRes.summary.ild_m} m, BLT=${argoRes.summary.blt_m} m, thermocline=${argoRes.summary.thermocline_m} m, OHC_300m=${argoRes.summary.ohc_0_300m_gj_m2} GJ/m².`,
                        )}
                      >
                        <MessageSquare size={12} /> Interpret Water Masses
                      </button>
                    </div>
                    <MetricStrip
                      items={[
                        { label: 'MLD', value: argoRes.summary.mld_m, unit: 'm' },
                        { label: 'ILD', value: argoRes.summary.ild_m, unit: 'm' },
                        { label: 'BLT', value: argoRes.summary.blt_m, unit: 'm' },
                        { label: 'Thermocline', value: argoRes.summary.thermocline_m, unit: 'm' },
                        { label: 'OHC (0–300m)', value: argoRes.summary.ohc_0_300m_gj_m2 ?? 'Too shallow', unit: argoRes.summary.ohc_0_300m_gj_m2 !== null ? 'GJ m⁻²' : '' },
                        { label: 'Valid Levels', value: argoRes.summary.valid_levels },
                      ]}
                    />
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ---- Lens 4: Ocean Extremes ---- */}
      {sub === 'extremes' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title">Ocean Extremes (Hobday MHW &amp; Hypoxia)</span>
          </div>
          <div className="oc-card-b">
            {state.datasets.length === 0 ? (
              <div className="oc-empty">
                <h4>No dataset selected for extremes detection</h4>
                <p>Select a gridded time-series or moored record to run Hobday percentile MHW/MCS or hypoxia screening.</p>
              </div>
            ) : (
              <>
                <div className="ocean-field">
                  <label>Time-Series or Gridded Dataset</label>
                  <OceanSelect
                    value={extremesTargetDs?.path || ''}
                    options={datasetOptions}
                    placeholder="Select dataset…"
                    aria-label="Extremes Dataset"
                    onValueChange={p => setExtremesPath(p)}
                  />
                </div>
                <div className="ocean-row-end">
                  <div className="ocean-field">
                    <label>Event Mode</label>
                    <OceanSelect
                      searchable={false}
                      value={eventMode}
                      aria-label="Event Mode"
                      options={[
                        { value: 'mhw', label: 'Marine Heatwave (Hobday P90)', meta: '≥5 days above 90th percentile' },
                        { value: 'mcs', label: 'Marine Cold Spell (Hobday P10)', meta: '≥5 days below 10th percentile' },
                        { value: 'hypoxia', label: 'Dissolved Oxygen Hypoxia', meta: 'Sub-threshold O₂ duration' },
                        { value: 'threshold', label: 'Fixed Threshold Exceedance', meta: 'Custom variable threshold' },
                      ]}
                      onValueChange={v => setEventMode(v as any)}
                    />
                  </div>
                  <div className="ocean-field">
                    <label>Variable</label>
                    <OceanSelect
                      value={eventVar}
                      options={extremesVarOptions}
                      placeholder="Select variable…"
                      aria-label="Extremes Variable"
                      onValueChange={v => setEventVar(v)}
                    />
                  </div>
                  {(eventMode === 'hypoxia' || eventMode === 'threshold') && (
                    <div className="ocean-field" style={{ maxWidth: 110 }}>
                      <label>Threshold</label>
                      <input className="ocean-input" value={hypoxiaThresh} onChange={e => setHypoxiaThresh(e.target.value)} />
                    </div>
                  )}
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-primary"
                    disabled={!extremesTargetDs || !eventVar || Boolean(state.busyAction)}
                    onClick={() => extremesTargetDs && void executeStudioAction('events', {
                      path: extremesTargetDs.path,
                      mode: eventMode,
                      variable: eventVar,
                      ...(eventMode === 'hypoxia' || eventMode === 'threshold' ? { threshold: Number(hypoxiaThresh) } : {}),
                    })}
                  >
                    Detect Events
                  </button>
                </div>

                {eventsRes?.warnings?.length > 0 && (
                  <div className="ocean-warning-box">
                    {eventsRes.warnings.map((w: string) => <div key={w}>{w}</div>)}
                  </div>
                )}

                {eventsRes?.summary && (
                  <>
                    <MetricStrip
                      items={[
                        { label: 'Events', value: eventsRes.summary.event_count },
                        { label: 'Event Days', value: eventsRes.summary.total_event_days },
                        ...(eventsRes.summary.baseline_years !== undefined ? [{ label: 'Baseline', value: eventsRes.summary.baseline_years, unit: 'yr' }] : []),
                        ...(eventsRes.summary.max_intensity_c !== undefined ? [{ label: 'Peak Intensity', value: eventsRes.summary.max_intensity_c, unit: '°C' }] : []),
                      ]}
                    />
                    {eventsRes.summary.events?.length > 0 && (
                      <div style={{ overflowX: 'auto', margin: '0 -14px -12px' }}>
                        <table className="ocean-table">
                        <thead>
                          <tr><th>Start</th><th>End</th><th>Days</th><th>Severity / Peak</th></tr>
                        </thead>
                        <tbody>
                          {eventsRes.summary.events.slice(0, 6).map((ev: any, idx: number) => (
                            <tr key={idx}>
                              <td className="ocean-mono">{ev.start}</td>
                              <td className="ocean-mono">{ev.end}</td>
                              <td>{ev.duration_days}</td>
                              <td>
                                {ev.category ? <span className="ocean-pill ocean-pill-alert">{ev.category} (+{ev.intensity_max_c} °C)</span>
                                  : <span className="ocean-pill ocean-pill-warn">{ev.severity || ev.peak_value}</span>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      </div>
                    )}
                    <div className="ocean-row">
                      <button
                        type="button"
                        className="ocean-btn ocean-btn-sm"
                        onClick={() => void askAgent(
                          `Analyze the detected ${eventMode.toUpperCase()} events in ${fileNameOnly(extremesTargetDs?.path)}: ${eventsRes.summary.event_count} events over ${eventsRes.summary.baseline_years || ''} yr, peak intensity +${eventsRes.summary.max_intensity_c || ''} °C. Discuss physical drivers and onset/decline asymmetry.`,
                        )}
                      >
                        <MessageSquare size={12} /> Discuss Drivers with Agent
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ---- Lens 5: Dynamic Forecast Skill & Taylor Diagram ---- */}
      {sub === 'evaluate' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title">Multi-Model Forecast Skill &amp; Taylor Diagram</span>
            {evalTargetDs && evalVars.length >= 2 && (
              <span className="ocean-pill ocean-pill-ok">Common-Mask + Area Weighted</span>
            )}
          </div>
          <div className="oc-card-b">
            {!evalTargetDs || evalVars.length < 2 ? (
              <div className="oc-empty">
                <h4>No aligned multi-model hindcast dataset found</h4>
                <p>
                  Forecast skill verification compares aligned observation and model fields within the same NetCDF file (at least 2 spatial numeric variables).
                </p>
                <div className="ocean-row" style={{ marginTop: 4 }}>
                  <button type="button" className="ocean-btn ocean-btn-primary" disabled={Boolean(state.busyAction)} onClick={() => void loadBenchmarkFromEmpty()}>
                    <Play size={12} /> Load Benchmark Hindcast
                  </button>
                  <button type="button" className="ocean-btn" onClick={() => patchStudio({ activeTab: 'data' })}>
                    Open Data Tab
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="ocean-field">
                  <label>Aligned Hindcast Dataset</label>
                  <OceanSelect
                    value={evalTargetDs.path}
                    options={evalDatasetOptions}
                    placeholder="Select aligned hindcast…"
                    aria-label="Aligned Hindcast Dataset"
                    onValueChange={p => setEvalPath(p)}
                  />
                </div>

                <div className="ocean-grid-2">
                  <div className="ocean-field">
                    <label>Observation Variable</label>
                    <OceanSelect
                      value={obsVar}
                      options={evalVars.map(v => ({ value: v.name, label: v.name, meta: v.units || (v.dims || []).join(' × ') }))}
                      aria-label="Observation Variable"
                      onValueChange={v => {
                        setObsVar(v);
                        setModelVars(prev => prev.filter(m => m !== v));
                      }}
                    />
                  </div>
                  <div className="ocean-field">
                    <label>Climatology Baseline</label>
                    <OceanSelect
                      value={climVar}
                      options={[
                        { value: '__none__', label: 'None (raw field comparison)' },
                        ...evalVars.map(v => ({ value: v.name, label: v.name, meta: 'Climatology reference' })),
                      ]}
                      aria-label="Climatology Variable"
                      onValueChange={v => setClimVar(v)}
                    />
                  </div>
                </div>

                <div className="ocean-field">
                  <label>Model Variables ({modelVars.length} selected)</label>
                  <div className="oc-fchips">
                    {evalSelectableModels.map(v => {
                      const on = modelVars.includes(v.name);
                      return (
                        <button
                          key={v.name}
                          type="button"
                          className={`oc-fchip ${on ? 'is-on' : ''}`}
                          onClick={() => toggleModelVar(v.name)}
                        >
                          {v.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="ocean-field">
                  <label>Spatial Weighting</label>
                  <OceanSelect
                    value={weightVar}
                    options={[
                      { value: '__auto__', label: 'Auto cos(lat) latitude weighting' },
                      ...evalVars.map(v => ({ value: v.name, label: v.name, meta: 'Explicit cell-area weights' })),
                    ]}
                    aria-label="Cell Area Weight"
                    onValueChange={v => setWeightVar(v)}
                  />
                </div>

                <div className="ocean-row">
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-primary"
                    disabled={!obsVar || modelVars.length === 0 || Boolean(state.busyAction)}
                    onClick={() => void executeStudioAction('evaluate', {
                      path: evalTargetDs.path,
                      obs_var: obsVar,
                      model_vars: modelVars,
                      ...(climVar !== '__none__' ? { clim_var: climVar } : {}),
                      ...(weightVar !== '__auto__' ? { weight_var: weightVar } : {}),
                      common_mask: true,
                    })}
                  >
                    Evaluate &amp; Plot Taylor Diagram
                  </button>
                  {evalRes?.summary?.models && (
                    <button
                      type="button"
                      className="ocean-btn ocean-btn-sm"
                      onClick={() => void askAgent(
                        `Interpret the multi-model Taylor evaluation for ${fileNameOnly(evalTargetDs.path)} (lowest RMSE: ${evalRes.summary.best_rmse_model}). Compare Bias, cRMSE, correlation, and Murphy Skill Score across models.`,
                      )}
                    >
                      <MessageSquare size={12} /> Compare Models with Agent
                    </button>
                  )}
                </div>

                {evalRes?.summary?.models && (
                  <div style={{ overflowX: 'auto', margin: '0 -14px -12px' }}>
                    <table className="ocean-table">
                      <thead>
                        <tr><th>Model</th><th>N</th><th>Bias</th><th>RMSE</th><th>cRMSE</th><th>r</th><th>ACC</th><th>SD Ratio</th><th>Skill</th></tr>
                      </thead>
                      <tbody>
                        {Object.entries(evalRes.summary.models).map(([name, m]: [string, any]) => (
                          <tr key={name} className={name === evalRes.summary.best_rmse_model ? 'is-selected' : ''}>
                            <td><strong>{name}</strong></td>
                            <td className="ocean-mono">{m.n_paired ?? m.n ?? '—'}</td>
                            <td className="ocean-mono">{Number.isFinite(m.bias) ? Number(m.bias).toFixed(3) : '—'}</td>
                            <td className="ocean-mono">{Number.isFinite(m.rmse) ? Number(m.rmse).toFixed(3) : '—'}</td>
                            <td className="ocean-mono">{Number.isFinite(m.centered_rmse) ? Number(m.centered_rmse).toFixed(3) : '—'}</td>
                            <td className="ocean-mono">{Number.isFinite(m.pearson_r) ? Number(m.pearson_r).toFixed(3) : '—'}</td>
                            <td className="ocean-mono">{Number.isFinite(m.acc) ? Number(m.acc).toFixed(3) : '—'}</td>
                            <td className="ocean-mono">{Number.isFinite(m.std_ratio) ? Number(m.std_ratio).toFixed(3) : '—'}</td>
                            <td className="ocean-mono">{Number.isFinite(m.skill_score) ? Number(m.skill_score).toFixed(3) : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
