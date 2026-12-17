import { useEffect, useMemo, useState } from 'react';
import { Flame, MessageSquare, Minus, Play, Plus } from 'lucide-react';
import { sendToAgent } from '../api/client';
import { FigureStage } from '../components/FigureStage';
import { BuoyIcon, LighthouseIcon, NauticalCompassIcon, OceanHorizonMotif, OceanWaveIcon } from '../components/Icons';
import { MetricStrip } from '../components/MetricStrip';
import { formatHeaderBadge, t, useLocale } from '../i18n';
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

const CMAP_DEFS: { id: string; key: 'explore.cmap.auto' | 'explore.cmap.thermal' | 'explore.cmap.haline' | 'explore.cmap.dense' | 'explore.cmap.speed' | 'explore.cmap.balance' | 'explore.cmap.oxy' | 'explore.cmap.algae' | 'explore.cmap.deep'; gradient: string }[] = [
  { id: '', key: 'explore.cmap.auto', gradient: 'linear-gradient(90deg, #0b5c7a 0%, #2dd4bf 50%, #fbbf24 100%)' },
  { id: 'thermal', key: 'explore.cmap.thermal', gradient: 'linear-gradient(90deg, #042333, #573b88, #c85258, #f9c74f)' },
  { id: 'haline', key: 'explore.cmap.haline', gradient: 'linear-gradient(90deg, #2a186c, #1f6f8b, #4ec082, #fdef9a)' },
  { id: 'dense', key: 'explore.cmap.dense', gradient: 'linear-gradient(90deg, #e7f0fa, #7ea8be, #4357ad, #29173c)' },
  { id: 'speed', key: 'explore.cmap.speed', gradient: 'linear-gradient(90deg, #f3f7d4, #6ebc5a, #1d745a, #172313)' },
  { id: 'balance', key: 'explore.cmap.balance', gradient: 'linear-gradient(90deg, #1b2d80, #7fb3d5, #f2f2f2, #d46b57, #611216)' },
  { id: 'oxy', key: 'explore.cmap.oxy', gradient: 'linear-gradient(90deg, #400505, #d99124, #f5f5f5, #1f5f8b)' },
  { id: 'algae', key: 'explore.cmap.algae', gradient: 'linear-gradient(90deg, #d7f9d1, #5ebc79, #1d6f42, #112a1d)' },
  { id: 'deep', key: 'explore.cmap.deep', gradient: 'linear-gradient(90deg, #fdfdcd, #5ac2a5, #3a6fa1, #28194a)' },
];

function fileNameOnly(p?: string): string {
  if (!p) return 'active_dataset.nc';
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
  const locale = useLocale();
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
  const [qcPreset, setQcPreset] = useState<'default' | 'tropical' | 'polar' | 'current' | 'custom'>('default');
  const [qcLower, setQcLower] = useState('-2.5');
  const [qcUpper, setQcUpper] = useState('40.0');

  // ---- Argo TEOS-10 state ----
  const [argoPath, setArgoPath] = useState('');
  const [argoIdx, setArgoIdx] = useState(0);
  const [argoScheme, setArgoScheme] = useState<'deboyer' | 'shallow' | 'canonical'>('deboyer');
  const [argoRefP, setArgoRefP] = useState(10);
  const [argoDelta, setArgoDelta] = useState(0.03);
  const [allowRawArgo, setAllowRawArgo] = useState(false);
  const [showTsFigure, setShowTsFigure] = useState(false);

  // ---- Extremes & SST Anomaly state ----
  const [extremesPath, setExtremesPath] = useState('');
  const [eventMode, setEventMode] = useState<'mhw' | 'mcs' | 'hypoxia' | 'sst_anomaly'>('mhw');
  const [eventVar, setEventVar] = useState('');
  const [hypoxiaThresh, setHypoxiaThresh] = useState(2.0);
  const [sigmaThresh, setSigmaThresh] = useState(1.5);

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

  // Sync plot & QARTOD variables when active dataset or requested activeVariable changes
  const varSig = vars.map((v: any) => v.name).join(',');
  useEffect(() => {
    if (vars.length === 0) return;
    if (state.activeVariable && vars.some((v: any) => v.name === state.activeVariable)) {
      setPlotVar(state.activeVariable);
    } else if (!plotVar || !vars.some((v: any) => v.name === plotVar)) {
      setPlotVar(vars[0].name);
    }
    const foundU = vars.find((v: any) => /^(u|uo|u_surf|eastward_sea_water_velocity)$/i.test(v.name));
    const foundV = vars.find((v: any) => /^(v|vo|v_surf|northward_sea_water_velocity)$/i.test(v.name));
    const foundBg = vars.find((v: any) => /^(ssh|zos|sst|speed|temp)$/i.test(v.name) && v.name !== foundU?.name && v.name !== foundV?.name);
    if (!uVar || !vars.some((v: any) => v.name === uVar)) setUVar(foundU?.name || '');
    if (!vVar || !vars.some((v: any) => v.name === vVar)) setVVar(foundV?.name || '');
    if (bgVar === '__none__' && foundBg) setBgVar(foundBg.name);

    if (!qcVar || !vars.some((v: any) => v.name === qcVar)) {
      const next = vars.find((v: any) => v.name === state.activeVariable) || vars[0];
      setQcVar(next.name);
      const [lo, hi] = getDefaultQartodBounds(next.name, next.units);
      setQcLower(lo);
      setQcUpper(hi);
      setQcPreset('default');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.activePath, varSig, state.activeVariable]);

  useEffect(() => {
    if (plotKind === 'section' && !hasDepthForVar && varWithDepth) {
      setPlotVar(varWithDepth.name);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plotKind, vertName, varSig]);

  // ---- Real dataset capability matching ----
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
    setArgoIdx(0);
  }, [argoTargetDs?.path]);

  // Extremes target dataset & dynamic variable choices (exclude Argo vertical profiles when spatial/series files exist)
  const extremesDatasets = useMemo(() => {
    const nonArgo = state.datasets.filter(d => d.header?.kind !== 'argo' && d.kind !== 'argo');
    return nonArgo.length > 0 ? nonArgo : state.datasets;
  }, [state.datasets]);

  const extremesTargetDs = useMemo(() => {
    if (extremesPath && extremesDatasets.some(d => d.path === extremesPath)) {
      return extremesDatasets.find(d => d.path === extremesPath) || null;
    }
    return (
      extremesDatasets.find(d => d.header?.kind === 'timeseries')
      || extremesDatasets.find(d => d.path === state.activePath)
      || extremesDatasets[0]
      || null
    );
  }, [extremesPath, extremesDatasets, state.activePath]);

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
  const compatibleEvalDatasets = useMemo(
    () => state.datasets.filter(d => (d.header?.variables?.length || 0) >= 2 && d.header?.kind !== 'argo'),
    [state.datasets],
  );
  const evalTargetDs = useMemo(() => {
    if (evalPath && compatibleEvalDatasets.some(d => d.path === evalPath)) {
      return compatibleEvalDatasets.find(d => d.path === evalPath) || null;
    }
    return (
      compatibleEvalDatasets.find(d => d.header?.kind === 'hindcast')
      || compatibleEvalDatasets.find(d => d.path === state.activePath)
      || compatibleEvalDatasets[0]
      || null
    );
  }, [evalPath, compatibleEvalDatasets, state.activePath]);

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

  const plotRes = state.lastResults.plot;
  const qcRes = state.lastResults.quality;
  const argoRes = state.lastResults.argo;
  const eventsRes = state.lastResults.events;
  const evalRes = state.lastResults.evaluate;

  // Strict per-lens figure, PDF, caption, and runId isolation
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
      ? t('explore.captionCurrents', { subj: plotRes.summary.bg_var || 'speed' }, locale)
      : t('explore.captionPlot', { subj: plotRes?.summary?.variable || activeVar }, locale);
    if (sub === 'quality') return t('explore.captionQartod', { subj: qcRes?.summary?.variable || qcVar }, locale);
    if (sub === 'argo') return showTsFigure ? t('explore.captionArgoTs', undefined, locale) : t('explore.captionArgo4Panel', undefined, locale);
    if (sub === 'extremes') {
      const m = eventsRes?.summary?.mode || eventMode;
      return m === 'sst_anomaly'
        ? t('explore.captionAnomaly', { subj: eventsRes?.summary?.variable || eventVar }, locale)
        : t('explore.captionExtremes', { subj: eventsRes?.summary?.variable || eventVar }, locale);
    }
    if (sub === 'evaluate') return evalRes?.summary?.best_rmse_model
      ? t('explore.captionSkillBest', { best: evalRes.summary.best_rmse_model }, locale)
      : t('explore.captionSkill', undefined, locale);
    return '';
  })();

  async function askAgent(prompt: string) {
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? t('toast.askedAgent', undefined, locale) : res.ok ? t('toast.stagedPrompt', undefined, locale) : (res.error || t('toast.noSession', undefined, locale)));
  }

  function handleSelectQcVar(nextVar: string) {
    setQcVar(nextVar);
    const vMeta = vars.find((v: any) => v.name === nextVar);
    const [lo, hi] = getDefaultQartodBounds(nextVar, vMeta?.units);
    setQcLower(lo);
    setQcUpper(hi);
    setQcPreset('default');
  }

  function applyQcPreset(preset: 'default' | 'tropical' | 'polar' | 'current' | 'custom') {
    setQcPreset(preset);
    if (preset === 'default') {
      const vMeta = vars.find((v: any) => v.name === (qcVar || vars[0]?.name));
      const [lo, hi] = getDefaultQartodBounds(qcVar || vars[0]?.name || 'sst', vMeta?.units);
      setQcLower(lo);
      setQcUpper(hi);
    } else if (preset === 'tropical') {
      setQcLower('15.0');
      setQcUpper('36.0');
    } else if (preset === 'polar') {
      setQcLower('-2.2');
      setQcUpper('15.0');
    } else if (preset === 'current') {
      setQcLower('-5.0');
      setQcUpper('5.0');
    }
  }

  function applyArgoScheme(scheme: 'deboyer' | 'shallow' | 'canonical') {
    setArgoScheme(scheme);
    if (scheme === 'deboyer') {
      setArgoRefP(10);
      setArgoDelta(0.03);
    } else if (scheme === 'shallow') {
      setArgoRefP(5);
      setArgoDelta(0.02);
    } else {
      setArgoRefP(10);
      setArgoDelta(0.125);
    }
  }

  function toggleModelVar(name: string) {
    setModelVars(prev => (prev.includes(name) ? prev.filter(v => v !== name) : [...prev, name]));
  }

  async function loadBenchmarkFromEmpty() {
    const res = await executeStudioAction('sample');
    const primary = res?.summary?.primary_path;
    if (primary) {
      await selectActiveDataset(primary);
      showToast(t('toast.loadedBenchSuite', undefined, locale));
    }
  }

  const evalSelectableModels = evalVars.filter(v => v.name !== obsVar && v.name !== climVar && v.name !== weightVar);
  const climCandidates = evalVars.filter(v => v.name !== obsVar && v.name !== weightVar && /clim/i.test(v.name));
  const weightCandidates = evalVars.filter(v => /area|weight/i.test(v.name));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* 5-Lens Segmented Science Switcher */}
      <div className="ocean-segmented" role="group" aria-label={t('explore.lensesAria', undefined, locale)}>
        <button type="button" aria-pressed={sub === 'plots'} onClick={() => patchStudio({ activeSubLab: 'plots' })}>
          <OceanWaveIcon size={12} /> {t('explore.lensPlots', undefined, locale)}
        </button>
        <button type="button" aria-pressed={sub === 'quality'} onClick={() => patchStudio({ activeSubLab: 'quality' })}>
          <LighthouseIcon size={12} /> {t('explore.lensQuality', undefined, locale)}
        </button>
        <button type="button" aria-pressed={sub === 'argo'} onClick={() => patchStudio({ activeSubLab: 'argo' })}>
          <BuoyIcon size={12} /> {t('explore.lensArgo', undefined, locale)}
        </button>
        <button type="button" aria-pressed={sub === 'extremes'} onClick={() => patchStudio({ activeSubLab: 'extremes' })}>
          <Flame size={12} /> {t('explore.lensExtremes', undefined, locale)}
        </button>
        <button type="button" aria-pressed={sub === 'evaluate'} onClick={() => patchStudio({ activeSubLab: 'evaluate' })}>
          <NauticalCompassIcon size={12} /> {t('explore.lensSkill', undefined, locale)}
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
            t('prompt.exploreFigure', {
              caption: currentCaption || sub,
              file: fileNameOnly(state.activePath),
            }, locale),
          )}
        />
      )}

      {/* ---- Lens 1: Fields & 4D (ZERO dropdowns — visual mode tiles & variable chips) ---- */}
      {sub === 'plots' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title"><OceanWaveIcon size={14} /> <span className="oc-heading-mark">{t('explore.plotsTitle', undefined, locale)}</span></span>
            {state.activePath && <span className="ocean-pill ocean-pill-accent ocean-mono">{fileNameOnly(state.activePath)}</span>}
          </div>
          <div className="oc-card-b">
            {state.datasets.length === 0 ? (
              <div className="oc-empty">
                <h4>{t('explore.noDatasetTitle', undefined, locale)}</h4>
                <p>{t('explore.noDatasetDesc', undefined, locale)}</p>
                <div className="ocean-row">
                  <button type="button" className="ocean-btn ocean-btn-primary" onClick={() => patchStudio({ activeTab: 'data' })}>
                    {t('explore.openDataTab', undefined, locale)}
                  </button>
                  <button type="button" className="ocean-btn" onClick={() => void loadBenchmarkFromEmpty()}>
                    <Play size={12} /> {t('explore.loadBenchmark', undefined, locale)}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div>
                  <div className="oc-chip-label">{t('explore.modeGridLabel', undefined, locale)}</div>
                  <div className="oc-tile-grid">
                    {(
                      [
                        ['map', t('explore.kindMap', undefined, locale), t('explore.kindMapMeta', undefined, locale), ''],
                        ['currents', t('explore.kindCurrents', undefined, locale), t('explore.kindCurrentsMeta', undefined, locale), 'tone-mint'],
                        ['section', t('explore.kindSection', undefined, locale), t('explore.kindSectionMeta', undefined, locale), 'tone-lilac'],
                        ['timeseries', t('explore.kindSeries', undefined, locale), t('explore.kindSeriesMeta', undefined, locale), 'tone-sun'],
                      ] as const
                    ).map(([kindId, title, desc, tone]) => (
                      <button
                        key={kindId}
                        type="button"
                        className={`oc-mode-tile ${tone} ${plotKind === kindId ? 'is-on' : ''}`}
                        onClick={() => setPlotKind(kindId)}
                      >
                        <div className="oc-mode-tile-top"><span>{title}</span></div>
                        <span className="oc-mode-tile-sub">{desc}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {plotKind !== 'currents' ? (
                  <div>
                    <div className="oc-chip-label">{t('explore.varChipsLabel', undefined, locale)}</div>
                    <div className="oc-chip-group">
                      {vars.map((v: any) => (
                        <button
                          key={v.name}
                          type="button"
                          className={`oc-chip ${activeVar === v.name ? 'is-on' : ''}`}
                          onClick={() => setPlotVar(v.name)}
                        >
                          <span className="ocean-mono">{v.name}</span>
                          {v.units && <span className="oc-chip-sub">{formatUnits(v.units)}</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div className="ocean-grid-2">
                      <div>
                        <div className="oc-chip-label">{t('explore.uVar', undefined, locale)}</div>
                        <div className="oc-chip-group">
                          {vars.map((v: any) => (
                            <button
                              key={v.name}
                              type="button"
                              className={`oc-chip ${uVar === v.name ? 'is-on tone-mint' : ''}`}
                              onClick={() => setUVar(v.name)}
                            >
                              <span className="ocean-mono">{v.name}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="oc-chip-label">{t('explore.vVar', undefined, locale)}</div>
                        <div className="oc-chip-group">
                          {vars.map((v: any) => (
                            <button
                              key={v.name}
                              type="button"
                              className={`oc-chip ${vVar === v.name ? 'is-on tone-mint' : ''}`}
                              onClick={() => setVVar(v.name)}
                            >
                              <span className="ocean-mono">{v.name}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div>
                      <div className="oc-chip-label">{t('explore.bgVar', undefined, locale)}</div>
                      <div className="oc-chip-group">
                        <button
                          type="button"
                          className={`oc-chip ${bgVar === '__none__' ? 'is-on' : ''}`}
                          onClick={() => setBgVar('__none__')}
                        >
                          {t('explore.bgAuto', undefined, locale)}
                        </button>
                        {vars.map((v: any) => (
                          <button
                            key={v.name}
                            type="button"
                            className={`oc-chip ${bgVar === v.name ? 'is-on' : ''}`}
                            onClick={() => setBgVar(v.name)}
                          >
                            <span className="ocean-mono">{v.name}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    {(!uVar || !vVar) && vars.length > 0 && (
                      <div className="ocean-warning-box">{t('explore.warnNeedUV', undefined, locale)}</div>
                    )}
                  </div>
                )}

                {(timeSteps > 1 || showDepthSlider || plotKind === 'section') && (
                  <div className="ocean-row">
                    {timeSteps > 1 && plotKind !== 'timeseries' && (
                      <div className="ocean-field">
                        <label>
                          {t('explore.timeLabel', undefined, locale)}{coordVals.time?.[state.activeTimeIndex] ? `: ${coordVals.time[state.activeTimeIndex]}` : ''} ({Math.min(state.activeTimeIndex, timeSteps - 1) + 1}/{timeSteps})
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
                          {t('explore.depthLabel', undefined, locale)}{coordVals.vertical?.[state.activeDepthIndex] !== undefined ? `: ${coordVals.vertical[state.activeDepthIndex]} m` : ''} ({Math.min(state.activeDepthIndex, depthLevels - 1) + 1}/{depthLevels})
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
                          <label>{t('explore.transectAxis', undefined, locale)}</label>
                          <div className="oc-chip-group">
                            <button
                              type="button"
                              className={`oc-chip ${sectionAxis === 'lon' ? 'is-on' : ''}`}
                              onClick={() => setSectionAxis('lon')}
                            >
                              {t('explore.axisLon', undefined, locale)}
                            </button>
                            <button
                              type="button"
                              className={`oc-chip ${sectionAxis === 'lat' ? 'is-on' : ''}`}
                              onClick={() => setSectionAxis('lat')}
                            >
                              {t('explore.axisLat', undefined, locale)}
                            </button>
                          </div>
                        </div>
                        <div className="ocean-field">
                          <label>
                            {sectionAxis === 'lon' ? t('explore.transectLat', undefined, locale) : t('explore.transectLon', undefined, locale)}
                            {(() => {
                              const arr = sectionAxis === 'lon' ? coordVals.lat : coordVals.lon;
                              const val = Array.isArray(arr) ? arr[Math.min(safeSliceIndex, Math.max(0, arr.length - 1))] : undefined;
                              if (val === undefined) return ` (${t('explore.sliceWord', undefined, locale)} ${safeSliceIndex})`;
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
                  <div className="ocean-warning-box">{t('explore.warnNoDepth', undefined, locale)}</div>
                )}

                <div>
                  <div className="oc-chip-label">{t('explore.cmapTitle', undefined, locale)}</div>
                  <div className="ocean-cmap-grid" role="radiogroup" aria-label={t('explore.cmapTitle', undefined, locale)}>
                    {CMAP_DEFS.map(sw => {
                      const label = t(sw.key, undefined, locale);
                      return (
                        <button
                          key={sw.id || 'auto'}
                          type="button"
                          className={`ocean-cmap-btn ${cmap === sw.id ? 'is-selected' : ''}`}
                          onClick={() => setCmap(sw.id)}
                          title={label}
                        >
                          <span className="ocean-cmap-ramp" style={{ background: sw.gradient }} />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="ocean-row" style={{ justifyContent: 'space-between' }}>
                  <button
                    type="button"
                    className={`oc-chip ${contours ? 'is-on' : ''}`}
                    onClick={() => setContours(c => !c)}
                  >
                    {t('explore.drawIsolines', undefined, locale)}
                  </button>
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
                    {t('explore.renderFigure', undefined, locale)}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ---- Lens 2: IOOS QARTOD Quality (Zero dropdowns, physical preset chips) ---- */}
      {sub === 'quality' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title"><LighthouseIcon size={14} /> <span className="oc-heading-mark">{t('qc.title', undefined, locale)}</span></span>
            <span className="ocean-pill ocean-pill-ok">{t('qc.preserved', undefined, locale)}</span>
          </div>
          <div className="oc-card-b">
            {state.datasets.length === 0 ? (
              <div className="oc-empty">
                <OceanHorizonMotif />
                <h4>{t('qc.emptyTitle', undefined, locale)}</h4>
                <p>{t('qc.emptyDesc', undefined, locale)}</p>
              </div>
            ) : (
              <>
                <div>
                  <div className="oc-chip-label">{t('data.variable', undefined, locale)}</div>
                  <div className="oc-chip-group">
                    {vars.map((v: any) => (
                      <button
                        key={v.name}
                        type="button"
                        className={`oc-chip ${(qcVar || vars[0]?.name) === v.name ? 'is-on' : ''}`}
                        onClick={() => handleSelectQcVar(v.name)}
                      >
                        <span className="ocean-mono">{v.name}</span>
                        {v.units && <span className="oc-chip-sub">{formatUnits(v.units)}</span>}
                      </button>
                    ))}
                  </div>
                </div>

                {(timeSteps > 1 || (vertName && depthLevels > 1 && vars.find((v: any) => v.name === (qcVar || vars[0]?.name))?.dims?.includes(vertName))) && (
                  <div className="ocean-row">
                    {timeSteps > 1 && (
                      <div className="ocean-field">
                        <label>
                          {t('explore.timeSliceLabel', undefined, locale)}{coordVals.time?.[state.activeTimeIndex] ? `: ${coordVals.time[state.activeTimeIndex]}` : ''} ({Math.min(state.activeTimeIndex, timeSteps - 1) + 1}/{timeSteps})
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
                          {t('explore.depthSliceLabel', undefined, locale)}{coordVals.vertical?.[state.activeDepthIndex] !== undefined ? `: ${coordVals.vertical[state.activeDepthIndex]} m` : ''} ({Math.min(state.activeDepthIndex, depthLevels - 1) + 1}/{depthLevels})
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

                <div>
                  <div className="oc-chip-label">
                    <span>{t('explore.qcRangeLabel', undefined, locale)}</span>
                    <span className="ocean-mono" style={{ fontSize: 11 }}>[{qcLower} .. {qcUpper}]</span>
                  </div>
                  <div className="oc-chip-group">
                    {(
                      [
                        ['default', t('explore.qcDefault', undefined, locale)],
                        ['tropical', t('explore.qcTropical', undefined, locale)],
                        ['polar', t('explore.qcPolar', undefined, locale)],
                        ['current', t('explore.qcCurrent', undefined, locale)],
                        ['custom', t('explore.qcCustom', undefined, locale)],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        className={`oc-chip ${qcPreset === k ? 'is-on tone-sun' : ''}`}
                        onClick={() => applyQcPreset(k)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {qcPreset === 'custom' && (
                  <div className="ocean-row">
                    <div className="ocean-field">
                      <label>{t('qc.lowerBound', undefined, locale)}</label>
                      <input className="ocean-input ocean-mono" value={qcLower} onChange={e => setQcLower(e.target.value)} />
                    </div>
                    <div className="ocean-field">
                      <label>{t('qc.upperBound', undefined, locale)}</label>
                      <input className="ocean-input ocean-mono" value={qcUpper} onChange={e => setQcUpper(e.target.value)} />
                    </div>
                  </div>
                )}

                <div className="ocean-row">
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
                      if (r) showToast(t('qc.toastDone', undefined, locale));
                    })}
                  >
                    {t('qc.runBtn', undefined, locale)}
                  </button>
                </div>

                {qcRes?.summary && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <MetricStrip
                      items={[
                        { label: t('qc.kpi.passRate', undefined, locale), value: `${qcRes.summary.pass_pct}%` },
                        { label: t('qc.kpi.passCells', undefined, locale), value: qcRes.summary.pass_count },
                        { label: t('qc.kpi.suspect', undefined, locale), value: qcRes.summary.suspect_count },
                        { label: t('qc.kpi.fail', undefined, locale), value: qcRes.summary.fail_count },
                        { label: t('qc.kpi.masked', undefined, locale), value: qcRes.summary.missing_count },
                        { label: t('qc.kpi.bounds', undefined, locale), value: `${qcRes.summary.bounds?.[0]} .. ${qcRes.summary.bounds?.[1]}` },
                      ]}
                    />
                    <div>
                      <div className="ocean-muted" style={{ fontSize: 11, marginBottom: 4 }}>
                        {t('qc.breakdown', { total: qcRes.summary.total }, locale)}
                      </div>
                      <div className="ocean-qartod-bar" aria-label={t('qc.title', undefined, locale)}>
                        <div style={{ width: `${(100 * qcRes.summary.pass_count) / Math.max(1, qcRes.summary.total)}%`, background: 'var(--oc-teal)' }} />
                        <div style={{ width: `${(100 * qcRes.summary.suspect_count) / Math.max(1, qcRes.summary.total)}%`, background: 'var(--oc-amber)' }} />
                        <div style={{ width: `${(100 * qcRes.summary.fail_count) / Math.max(1, qcRes.summary.total)}%`, background: 'var(--oc-danger)' }} />
                        <div style={{ width: `${(100 * qcRes.summary.missing_count) / Math.max(1, qcRes.summary.total)}%`, background: '#94A3B8' }} />
                      </div>
                      <div className="ocean-muted" style={{ fontSize: 11, marginTop: 8, marginBottom: 4 }}>
                        {t('qc.triggers', undefined, locale)}
                      </div>
                      <div className="ocean-row" style={{ gap: 6 }}>
                        {Object.entries(qcRes.summary.checks || {}).map(([k, val]) => (
                          <span key={k} className="ocean-pill">{formatQartodCheck(k, locale)}: <strong>{String(val)}</strong></span>
                        ))}
                      </div>
                    </div>
                    <div className="ocean-row">
                      <button
                        type="button"
                        className="ocean-btn ocean-btn-sm"
                        onClick={() => void askAgent(
                          t('prompt.qcDiagnose', {
                            file: fileNameOnly(state.activePath),
                            variable: qcRes.summary.variable,
                            fail: qcRes.summary.fail_count,
                            suspect: qcRes.summary.suspect_count,
                            missing: qcRes.summary.missing_count,
                            checks: Object.entries(qcRes.summary.checks || {}).map(([k, v]) => `${formatQartodCheck(k, locale)}=${v}`).join(', '),
                          }, locale),
                        )}
                      >
                        <MessageSquare size={12} /> {t('qc.diagnoseBtn', undefined, locale)}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ---- Lens 3: TEOS-10 Argo Hydrography (Zero dropdowns, MLD presets & stepper) ---- */}
      {sub === 'argo' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title"><BuoyIcon size={14} /> <span className="oc-heading-mark">{t('argo.title', undefined, locale)}</span></span>
            {argoDatasets.length > 0 && (
              <span className={`ocean-pill ${argoRawOnly ? 'ocean-pill-warn' : 'ocean-pill-ok'}`}>
                {argoRawOnly ? t('argo.realtimeOnly', undefined, locale) : t('argo.adjustedReady', undefined, locale)}
              </span>
            )}
          </div>
          <div className="oc-card-b">
            {argoDatasets.length === 0 ? (
              <div className="oc-empty">
                <OceanHorizonMotif />
                <h4>{t('argo.emptyTitle', undefined, locale)}</h4>
                <p>{t('argo.emptyDesc', undefined, locale)}</p>
                <div className="ocean-row" style={{ marginTop: 4 }}>
                  <button type="button" className="ocean-btn ocean-btn-primary" onClick={() => patchStudio({ activeTab: 'data' })}>
                    <BuoyIcon size={12} /> {t('argo.discoverBtn', undefined, locale)}
                  </button>
                  <button type="button" className="ocean-btn" disabled={Boolean(state.busyAction)} onClick={() => void loadBenchmarkFromEmpty()}>
                    <Play size={12} /> {t('argo.loadBenchSuite', undefined, locale)}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div>
                  <div className="oc-chip-label">{t('argo.profileDataset', undefined, locale)}</div>
                  <div className="oc-chip-group">
                    {argoDatasets.map(d => (
                      <button
                        key={d.path}
                        type="button"
                        className={`oc-chip ${argoTargetDs?.path === d.path ? 'is-on tone-mint' : ''}`}
                        onClick={() => setArgoPath(d.path)}
                      >
                        <span className="ocean-mono">{d.name}</span>
                        <span className="oc-chip-sub">{d.header?.has_argo_adjusted ? t('argo.badgeAdjusted', undefined, locale) : t('argo.badgeRealtime', undefined, locale)}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {argoRawOnly && (
                  <div className="ocean-warning-box">
                    <div>
                      <strong>{t('argo.realtimeWarn', undefined, locale)}</strong> {t('argo.realtimeWarnBody', { name: argoTargetDs?.name || '' }, locale)}
                    </div>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', marginTop: 2 }}>
                      <input type="checkbox" checked={allowRawArgo} onChange={e => setAllowRawArgo(e.target.checked)} />
                      {t('argo.allowRawLabel', undefined, locale)}
                    </label>
                  </div>
                )}

                <div>
                  <div className="oc-chip-label">{t('argo.mldSchemeLabel', undefined, locale)}</div>
                  <div className="oc-chip-group">
                    {(
                      [
                        ['deboyer', t('argo.schemeDeBoyer', undefined, locale)],
                        ['shallow', t('argo.schemeShallow', undefined, locale)],
                        ['canonical', t('argo.schemeThermocline', undefined, locale)],
                      ] as const
                    ).map(([sid, slbl]) => (
                      <button
                        key={sid}
                        type="button"
                        className={`oc-chip ${argoScheme === sid ? 'is-on' : ''}`}
                        onClick={() => applyArgoScheme(sid)}
                      >
                        {slbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="ocean-row" style={{ justifyContent: 'space-between' }}>
                  {(() => {
                    const inspDims = argoTargetDs?.path === state.activePath ? state.inspectMeta?.metadata?.dimensions : null;
                    const maxProfs = argoRes?.summary?.profile_count ?? inspDims?.N_PROF ?? inspDims?.n_prof ?? inspDims?.prof ?? null;
                    const maxIdx = typeof maxProfs === 'number' && maxProfs > 0 ? maxProfs - 1 : null;
                    const safeIdx = maxIdx !== null ? Math.min(argoIdx, maxIdx) : argoIdx;
                    return (
                      <div className="ocean-row" style={{ gap: 8 }}>
                        <span className="ocean-muted" style={{ fontSize: 11.5, fontWeight: 700 }}>{t('argo.profileIdx', undefined, locale)}</span>
                        <div className="oc-stepper">
                          <button type="button" disabled={safeIdx <= 0} onClick={() => setArgoIdx(i => Math.max(0, i - 1))} aria-label="Decrease profile">
                            <Minus size={11} />
                          </button>
                          <span>#{safeIdx}{maxProfs ? ` / ${maxProfs}` : ''}</span>
                          <button
                            type="button"
                            disabled={maxIdx !== null && safeIdx >= maxIdx}
                            onClick={() => setArgoIdx(i => (maxIdx !== null ? Math.min(maxIdx, i + 1) : i + 1))}
                            aria-label="Increase profile"
                          >
                            <Plus size={11} />
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-primary"
                    disabled={!argoTargetDs || (argoRawOnly && !allowRawArgo) || Boolean(state.busyAction)}
                    onClick={() => argoTargetDs && void executeStudioAction('argo', {
                      path: argoTargetDs.path,
                      profile_index: argoIdx,
                      ref_pressure_dbar: argoRefP,
                      density_threshold: argoDelta,
                      ...(allowRawArgo ? { allow_raw: true } : {}),
                    })}
                  >
                    {t('argo.computeBtn', undefined, locale)}
                  </button>
                </div>

                {argoRes?.summary && (
                  <>
                    <div className="ocean-row" style={{ justifyContent: 'space-between' }}>
                      <div className="ocean-segmented">
                        <button type="button" aria-pressed={!showTsFigure} onClick={() => setShowTsFigure(false)}>{t('argo.panel4', undefined, locale)}</button>
                        <button type="button" aria-pressed={showTsFigure} onClick={() => setShowTsFigure(true)}>{t('argo.tsDiagram', undefined, locale)}</button>
                      </div>
                      <button
                        type="button"
                        className="ocean-btn ocean-btn-sm"
                        onClick={() => void askAgent(
                          t('prompt.argoInterpret', {
                            file: fileNameOnly(argoTargetDs?.path),
                            lat: argoRes.summary.lat,
                            lon: argoRes.summary.lon,
                            mld: argoRes.summary.mld_m,
                            ild: argoRes.summary.ild_m,
                            blt: argoRes.summary.blt_m,
                            thermocline: argoRes.summary.thermocline_m,
                            ohc: argoRes.summary.ohc_0_300m_gj_m2 ?? '—',
                          }, locale),
                        )}
                      >
                        <MessageSquare size={12} /> {t('argo.interpretBtn', undefined, locale)}
                      </button>
                    </div>
                    <MetricStrip
                      items={[
                        { label: t('argo.kpi.mld', undefined, locale), value: argoRes.summary.mld_m, unit: 'm' },
                        { label: t('argo.kpi.ild', undefined, locale), value: argoRes.summary.ild_m, unit: 'm' },
                        { label: t('argo.kpi.blt', undefined, locale), value: argoRes.summary.blt_m, unit: 'm' },
                        { label: t('argo.kpi.thermocline', undefined, locale), value: argoRes.summary.thermocline_m, unit: 'm' },
                        { label: t('argo.kpi.ohc', undefined, locale), value: argoRes.summary.ohc_0_300m_gj_m2 ?? t('argo.kpi.tooShallow', undefined, locale), unit: argoRes.summary.ohc_0_300m_gj_m2 !== null ? 'GJ m⁻²' : '' },
                        { label: t('argo.kpi.validLevels', undefined, locale), value: argoRes.summary.valid_levels },
                      ]}
                    />
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ---- Lens 4: Ocean Extremes & SST Anomalies (4 visual event cards + threshold pills) ---- */}
      {sub === 'extremes' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title"><Flame size={14} /> <span className="oc-heading-mark">{t('ext.title', undefined, locale)}</span></span>
            {extremesTargetDs && <span className="ocean-pill ocean-pill-sun ocean-mono">{extremesTargetDs.name}</span>}
          </div>
          <div className="oc-card-b">
            {state.datasets.length === 0 ? (
              <div className="oc-empty">
                <OceanHorizonMotif />
                <h4>{t('ext.emptyTitle', undefined, locale)}</h4>
                <p>{t('ext.emptyDesc', undefined, locale)}</p>
              </div>
            ) : (
              <>
                {extremesDatasets.length > 1 && (
                  <div>
                    <div className="oc-chip-label">{t('ext.datasetLabel', undefined, locale)}</div>
                    <div className="oc-chip-group">
                      {extremesDatasets.map(d => (
                        <button
                          key={d.path}
                          type="button"
                          className={`oc-chip ${extremesTargetDs?.path === d.path ? 'is-on' : ''}`}
                          onClick={() => setExtremesPath(d.path)}
                        >
                          <span className="ocean-mono">{d.name}</span>
                          <span className="oc-chip-sub">{formatHeaderBadge(d.header, d.kind, locale)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div className="oc-chip-label">{t('ext.modeLabel', undefined, locale)}</div>
                  <div className="oc-tile-grid">
                    {(
                      [
                        ['mhw', t('ext.modeMhw', undefined, locale), t('ext.modeMhwMeta', undefined, locale), 'tone-peach'],
                        ['mcs', t('ext.modeMcs', undefined, locale), t('ext.modeMcsMeta', undefined, locale), ''],
                        ['hypoxia', t('ext.modeHypoxia', undefined, locale), t('ext.modeHypoxiaMeta', undefined, locale), 'tone-lilac'],
                        ['sst_anomaly', t('ext.modeAnomaly', undefined, locale), t('ext.modeAnomalyMeta', undefined, locale), 'tone-sun'],
                      ] as const
                    ).map(([mId, mTitle, mDesc, tone]) => (
                      <button
                        key={mId}
                        type="button"
                        className={`oc-mode-tile ${tone} ${eventMode === mId ? 'is-on' : ''}`}
                        onClick={() => setEventMode(mId)}
                      >
                        <div className="oc-mode-tile-top"><span>{mTitle}</span></div>
                        <span className="oc-mode-tile-sub">{mDesc}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="oc-chip-label">{t('data.variable', undefined, locale)}</div>
                  <div className="oc-chip-group">
                    {extremesVars.map(v => (
                      <button
                        key={v.name}
                        type="button"
                        className={`oc-chip ${eventVar === v.name ? 'is-on' : ''}`}
                        onClick={() => setEventVar(v.name)}
                      >
                        <span className="ocean-mono">{v.name}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {eventMode === 'hypoxia' && (
                  <div>
                    <div className="oc-chip-label">{t('ext.threshold', undefined, locale)}</div>
                    <div className="oc-chip-group">
                      {[2.0, 1.4, 0.5].map(v => (
                        <button key={v} type="button" className={`oc-chip ${hypoxiaThresh === v ? 'is-on tone-lilac' : ''}`} onClick={() => setHypoxiaThresh(v)}>
                          &lt; {v} mg L⁻¹
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {eventMode === 'sst_anomaly' && (
                  <div>
                    <div className="oc-chip-label">{t('ext.sigmaLabel', undefined, locale)}</div>
                    <div className="oc-chip-group">
                      {[1.2, 1.5, 2.0].map(s => (
                        <button key={s} type="button" className={`oc-chip ${sigmaThresh === s ? 'is-on tone-sun' : ''}`} onClick={() => setSigmaThresh(s)}>
                          ±{s} σ
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="ocean-row">
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-primary"
                    disabled={!extremesTargetDs || !eventVar || Boolean(state.busyAction)}
                    onClick={() => extremesTargetDs && void executeStudioAction('events', {
                      path: extremesTargetDs.path,
                      mode: eventMode,
                      variable: eventVar,
                      ...(eventMode === 'hypoxia' ? { threshold: hypoxiaThresh } : {}),
                      ...(eventMode === 'sst_anomaly' ? { threshold_sigma: sigmaThresh } : {}),
                    })}
                  >
                    {t('ext.detectBtn', undefined, locale)}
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
                      items={eventsRes.summary.mode === 'sst_anomaly'
                        ? [
                            { label: t('ext.kpi.events', undefined, locale), value: eventsRes.summary.event_count },
                            { label: t('ext.kpi.warmEvents', undefined, locale), value: eventsRes.summary.warm_event_count ?? 0 },
                            { label: t('ext.kpi.coldEvents', undefined, locale), value: eventsRes.summary.cold_event_count ?? 0 },
                            { label: t('ext.kpi.warmPeak', undefined, locale), value: `+${eventsRes.summary.max_warm_anomaly_c}`, unit: '°C' },
                            { label: t('ext.kpi.coldPeak', undefined, locale), value: eventsRes.summary.max_cold_anomaly_c, unit: '°C' },
                          ]
                        : [
                            { label: t('ext.kpi.events', undefined, locale), value: eventsRes.summary.event_count },
                            { label: t('ext.kpi.days', undefined, locale), value: eventsRes.summary.total_event_days },
                            ...(eventsRes.summary.baseline_years !== undefined ? [{ label: t('ext.kpi.baseline', undefined, locale), value: eventsRes.summary.baseline_years, unit: 'yr' }] : []),
                            ...(eventsRes.summary.max_intensity_c !== undefined ? [{ label: t('ext.kpi.peak', undefined, locale), value: eventsRes.summary.max_intensity_c, unit: '°C' }] : []),
                          ]}
                    />
                    {eventsRes.summary.events?.length > 0 && (
                      <div style={{ overflowX: 'auto', margin: '0 -14px -12px' }}>
                        <table className="ocean-table">
                          <thead>
                            <tr><th>{t('ext.colStart', undefined, locale)}</th><th>{t('ext.colEnd', undefined, locale)}</th><th>{t('ext.colDays', undefined, locale)}</th><th>{t('ext.colSeverity', undefined, locale)}</th></tr>
                          </thead>
                          <tbody>
                            {eventsRes.summary.events.slice(0, 6).map((ev: any, idx: number) => (
                              <tr key={idx}>
                                <td className="ocean-mono">{ev.start}</td>
                                <td className="ocean-mono">{ev.end}</td>
                                <td>{ev.duration_days}</td>
                                <td>
                                  {ev.category ? <span className="ocean-pill ocean-pill-alert">{ev.category} (+{ev.intensity_max_c} °C)</span>
                                    : <span className={`ocean-pill ${ev.polarity === 'warm' ? 'ocean-pill-alert' : ev.polarity === 'cold' ? 'ocean-pill-accent' : 'ocean-pill-warn'}`}>{ev.severity || ev.peak_value}</span>}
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
                          t('prompt.extDrivers', {
                            file: fileNameOnly(extremesTargetDs?.path),
                            mode: (eventsRes.summary.mode || eventMode).toUpperCase(),
                            years: eventsRes.summary.baseline_years || '—',
                            count: eventsRes.summary.event_count,
                            peak: eventsRes.summary.max_intensity_c || '0',
                          }, locale),
                        )}
                      >
                        <MessageSquare size={12} /> {t('ext.discussBtn', undefined, locale)}
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ---- Lens 5: Dynamic Forecast Skill & Taylor Diagram (Zero dropdowns — role chip strips) ---- */}
      {sub === 'evaluate' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title"><NauticalCompassIcon size={14} /> <span className="oc-heading-mark">{t('skill.title', undefined, locale)}</span></span>
            {evalTargetDs && evalVars.length >= 2 && (
              <span className="ocean-pill ocean-pill-ok">{t('skill.badge', undefined, locale)}</span>
            )}
          </div>
          <div className="oc-card-b">
            {!evalTargetDs || evalVars.length < 2 ? (
              <div className="oc-empty">
                <OceanHorizonMotif />
                <h4>{t('skill.emptyTitle', undefined, locale)}</h4>
                <p>{t('skill.emptyDesc', undefined, locale)}</p>
                <div className="ocean-row" style={{ marginTop: 4 }}>
                  <button type="button" className="ocean-btn ocean-btn-primary" disabled={Boolean(state.busyAction)} onClick={() => void loadBenchmarkFromEmpty()}>
                    <Play size={12} /> {t('skill.loadBenchHindcast', undefined, locale)}
                  </button>
                  <button type="button" className="ocean-btn" onClick={() => patchStudio({ activeTab: 'data' })}>
                    {t('explore.openDataTab', undefined, locale)}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {compatibleEvalDatasets.length > 1 && (
                  <div>
                    <div className="oc-chip-label">{t('skill.datasetLabel', undefined, locale)}</div>
                    <div className="oc-chip-group">
                      {compatibleEvalDatasets.map(d => (
                        <button
                          key={d.path}
                          type="button"
                          className={`oc-chip ${evalTargetDs.path === d.path ? 'is-on' : ''}`}
                          onClick={() => setEvalPath(d.path)}
                        >
                          <span className="ocean-mono">{d.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div className="oc-chip-label">{t('skill.obsVar', undefined, locale)}</div>
                  <div className="oc-chip-group">
                    {evalVars.map(v => (
                      <button
                        key={v.name}
                        type="button"
                        className={`oc-chip ${obsVar === v.name ? 'is-on' : ''}`}
                        onClick={() => {
                          setObsVar(v.name);
                          setModelVars(prev => prev.filter(m => m !== v.name));
                        }}
                      >
                        <span className="ocean-mono">{v.name}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="oc-chip-label">{t('skill.modelsSelected', { n: modelVars.length }, locale)}</div>
                  <div className="oc-chip-group">
                    {evalSelectableModels.map(v => {
                      const on = modelVars.includes(v.name);
                      return (
                        <button
                          key={v.name}
                          type="button"
                          className={`oc-chip ${on ? 'is-on tone-coral' : ''}`}
                          onClick={() => toggleModelVar(v.name)}
                        >
                          <span className="ocean-mono">{v.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="ocean-grid-2">
                  <div>
                    <div className="oc-chip-label">{t('skill.climVar', undefined, locale)}</div>
                    <div className="oc-chip-group">
                      <button type="button" className={`oc-chip ${climVar === '__none__' ? 'is-on' : ''}`} onClick={() => setClimVar('__none__')}>
                        {t('skill.climNone', undefined, locale)}
                      </button>
                      {climCandidates.map(v => (
                        <button key={v.name} type="button" className={`oc-chip ${climVar === v.name ? 'is-on' : ''}`} onClick={() => setClimVar(v.name)}>
                          <span className="ocean-mono">{v.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="oc-chip-label">{t('skill.weightingLabel', undefined, locale)}</div>
                    <div className="oc-chip-group">
                      <button type="button" className={`oc-chip ${weightVar === '__auto__' ? 'is-on' : ''}`} onClick={() => setWeightVar('__auto__')}>
                        cos(lat)
                      </button>
                      {weightCandidates.map(v => (
                        <button key={v.name} type="button" className={`oc-chip ${weightVar === v.name ? 'is-on' : ''}`} onClick={() => setWeightVar(v.name)}>
                          <span className="ocean-mono">{v.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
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
                    {t('skill.evaluateBtn', undefined, locale)}
                  </button>
                  {evalRes?.summary?.models && (
                    <button
                      type="button"
                      className="ocean-btn ocean-btn-sm"
                      onClick={() => void askAgent(
                        t('prompt.skillCompare', {
                          file: fileNameOnly(evalTargetDs.path),
                          best: evalRes.summary.best_rmse_model || '—',
                        }, locale),
                      )}
                    >
                      <MessageSquare size={12} /> {t('skill.compareBtn', undefined, locale)}
                    </button>
                  )}
                </div>

                {evalRes?.summary?.models && (
                  <div style={{ overflowX: 'auto', margin: '0 -14px -12px' }}>
                    <table className="ocean-table">
                      <thead>
                        <tr><th>{t('skill.colModel', undefined, locale)}</th><th>N</th><th>Bias</th><th>RMSE</th><th>cRMSE</th><th>r</th><th>ACC</th><th>{t('skill.colSD', undefined, locale)}</th><th>{t('skill.colSkill', undefined, locale)}</th></tr>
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
