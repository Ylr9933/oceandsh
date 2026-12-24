import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, MessageSquare, Play } from 'lucide-react';
import { sendToAgent } from '../../api/client';
import { DatasetPicker } from '../../components/DatasetPicker';
import { FigureStage } from '../../components/FigureStage';
import { OceanHorizonMotif, OceanWaveIcon } from '../../components/Icons';
import { FigureCompareStage, PlotHistoryStrip } from '../../components/ModuleHistory';
import { t, useLocale } from '../../i18n';
import { executeStudioAction, ensureInspectLoaded, type OceanRunEntry, openRun, patchStudio, selectScopedDataset, showToast, StudioState, togglePinRun } from '../../state/studioStore';
import { type DatasetScope, doesRoiNarrowDataset, filterDatasetsForScope, formatBoundsShort, getDatasetDisplayName, isFlagVariableName } from '../../utils/datasetCatalog';
import { formatUnits } from '../../utils/formatters';

function getVisualScope(kind: 'map' | 'currents' | 'section' | 'timeseries'): DatasetScope {
  if (kind === 'currents') return 'visual_currents';
  if (kind === 'section') return 'visual_section';
  if (kind === 'timeseries') return 'visual_timeseries';
  return 'visual_map';
}

export function VisualModule({ state, ctx }: { state: StudioState; ctx: any }) {
  const locale = useLocale();
  const plotKind = state.plotKind;
  const [plotVar, setPlotVar] = useState(state.activeVariable || 'sst');
  const [uVar, setUVar] = useState('u');
  const [vVar, setVVar] = useState('v');
  const [background, setBackground] = useState('');
  const [alongLon, setAlongLon] = useState(true);
  const [sliceIndex, setSliceIndex] = useState<number>();
  const [cmapName, setCmapName] = useState('auto');
  const [scaleMode, setScaleMode] = useState<'robust' | 'full' | 'manual'>('robust');
  const [manualVmin, setManualVmin] = useState('');
  const [manualVmax, setManualVmax] = useState('');
  const [quiverStep, setQuiverStep] = useState<string>('auto');
  const [compareMode, setCompareMode] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);

  const scope = getVisualScope(plotKind);
  const { all: compatibleDatasets } = useMemo(
    () => filterDatasetsForScope(state.datasets, scope),
    [state.datasets, scope],
  );
  const targetDs = useMemo(
    () => compatibleDatasets.find(d => d.path === state.scopedPaths.visual) || compatibleDatasets[0] || null,
    [compatibleDatasets, state.scopedPaths.visual],
  );
  const targetPath = targetDs?.path || '';
  const targetMeta = targetPath ? state.scopedInspectCache[targetPath]?.metadata : null;

  useEffect(() => {
    if (state.scopedPaths.visual && !state.datasets.some(d => d.path === state.scopedPaths.visual)) return;
    if (targetPath && targetPath !== state.scopedPaths.visual) {
      void selectScopedDataset('visual', targetPath);
    } else if (targetPath && !targetMeta) {
      void ensureInspectLoaded(targetPath);
    }
  }, [targetPath, state.scopedPaths.visual, state.datasets, targetMeta]);

  const sb = targetMeta?.spatial_bounds;
  const time = targetMeta?.time_coverage?.time_name;
  const vertical = targetMeta?.vertical_coordinate;
  const sizes = targetMeta?.dimensions || {};
  const coords = targetMeta?.coord_values || {};
  const vars = useMemo(() => {
    const raw = targetMeta?.variables || targetDs?.header?.variables || [];
    return raw.filter((v: any) => {
      if (isFlagVariableName(v.name)) return false;
      if (!targetMeta) return true;
      if (plotKind === 'timeseries') return v.dims.includes(time);
      return v.dims.includes(sb?.lat_name) && v.dims.includes(sb?.lon_name)
        && (plotKind !== 'section' || v.dims.includes(vertical?.name));
    });
  }, [targetMeta, targetDs, plotKind]);
  const selected = vars.find((v: any) => v.name === (plotKind === 'currents' ? uVar : plotVar));
  const nTime = selected?.dims.includes(time) ? sizes[time] || 0 : 0;
  const nDepth = selected?.dims.includes(vertical?.name) ? sizes[vertical.name] || 0 : 0;
  const hasTime = nTime > 1 && plotKind !== 'timeseries';
  const hasDepth = nDepth > 1 && plotKind !== 'section';
  const timeIndex = hasTime ? Math.min(state.activeTimeIndex, nTime - 1) : 0;
  const depthIndex = hasDepth ? Math.min(state.activeDepthIndex, nDepth - 1) : 0;
  const across = alongLon ? sb?.lat_name : sb?.lon_name;
  const sectionCount = sizes[across] || 1;
  const sectionIndex = Math.min(sliceIndex ?? Math.floor(sectionCount / 2), sectionCount - 1);
  const sectionCoord = coords[alongLon ? 'lat' : 'lon']?.[sectionIndex];
  const components = vars.filter((v: any) => /^(u|v|uo|vo|[uv]_vel|[uv]gos)$/i.test(v.name) || /eastward|northward/.test(v.standard_name));
  const plotRuns = useMemo(
    () => state.runs
      .filter(r => (r.action === 'plot' || r.action === 'run_code') && r.status !== 'error' && Boolean(r.artifactUrls?.figure_png))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [state.runs],
  );
  const kindCounts = useMemo(() => {
    const counts: Record<'map' | 'currents' | 'section' | 'timeseries', number> = { map: 0, currents: 0, section: 0, timeseries: 0 };
    for (const r of plotRuns) {
      const k = r.summary?.kind;
      if (k === 'currents') counts.currents += 1;
      else if (k === 'section') counts.section += 1;
      else if (k === 'timeseries') counts.timeseries += 1;
      else counts.map += 1;
    }
    return counts;
  }, [plotRuns]);

  const featuredRun = state.featuredRunId ? plotRuns.find(r => r.runId === state.featuredRunId) || null : null;
  const featuredIsCodeFig = Boolean(featuredRun && featuredRun.action === 'run_code' && featuredRun.artifactUrls?.figure_png);
  const lastPlot = state.lastResults.plot;
  const lastPlotMatches = Boolean(
    lastPlot
    && lastPlot._path === targetPath
    && (lastPlot.summary?.kind || 'map') === plotKind
    && lastPlot.artifact_urls?.figure_png,
  );
  const matchingKindRun = useMemo(
    () => plotRuns.find(r => r.action === 'plot' && (r.inputPath || r.primaryDatasetPath) === targetPath && (r.summary?.kind || 'map') === plotKind) || null,
    [plotRuns, targetPath, plotKind],
  );
  const plotRes = featuredIsCodeFig && featuredRun
    ? { ...featuredRun, artifact_urls: featuredRun.artifactUrls, _path: targetPath, manifest: { run_id: featuredRun.runId, params: featuredRun.params } }
    : lastPlotMatches
      ? lastPlot
      : (matchingKindRun ? { ...matchingKindRun, artifact_urls: matchingKindRun.artifactUrls, _path: targetPath, manifest: { run_id: matchingKindRun.runId, params: matchingKindRun.params } } : null);
  const currentImg = plotRes?.artifact_urls?.figure_png || '';
  const currentPdf = plotRes?.artifact_urls?.figure_pdf;
  const currentRunId = plotRes?.manifest?.run_id;
  const displayedKind = plotRes?.summary?.kind || plotKind;
  const displayedVar = plotRes?.summary?.bg_var || plotRes?.summary?.variable || plotVar;
  const currentCaption = featuredIsCodeFig
    ? `${t('hci.act.code', undefined, locale)} · ${featuredRun?.summary?.task || featuredRun?.humanTitle || 'Python'}`
    : (plotRes ? t(('fmt.plotKind.' + displayedKind) as any, undefined, locale) + ' · ' + displayedVar : '');

  const renderedParams = plotRes?.manifest?.params || {};
  const plotParamsDirty = Boolean(plotRes && selected && !compareMode && (
    plotKind === 'currents'
      ? (uVar !== (renderedParams.u_var || uVar) || vVar !== (renderedParams.v_var || vVar) || background !== (renderedParams.bg_var || ''))
      : ((plotVar || vars[0]?.name) !== (plotRes.summary?.variable || renderedParams.variable || plotVar))
  )) || Boolean(plotRes && !compareMode && (
    (hasTime && timeIndex !== (renderedParams.time_index ?? 0))
    || (hasDepth && depthIndex !== (renderedParams.depth_index ?? 0))
    || (plotKind === 'section' && sb && ((alongLon ? sb.lon_name : sb.lat_name) !== (renderedParams.axis || sb.lon_name) || (renderedParams.slice_index != null && sectionIndex !== renderedParams.slice_index)))
    || (plotKind !== 'timeseries' && cmapName !== (renderedParams.cmap || 'auto'))
    || (plotKind !== 'timeseries' && scaleMode !== (renderedParams.scale_mode || (plotKind === 'section' ? 'full' : 'robust')))
    || (plotKind !== 'timeseries' && scaleMode === 'manual' && (manualVmin !== String(renderedParams.vmin ?? '') || manualVmax !== String(renderedParams.vmax ?? '')))
    || (plotKind === 'currents' && quiverStep !== String(renderedParams.quiver_step ?? 'auto'))
  ));

  const roiNarrowsFile = Boolean(targetMeta?.grid_geometry === 'rectilinear_1d' && doesRoiNarrowDataset(state.bbox, sb));

  const compareRunA = compareIds[0] ? plotRuns.find(r => r.runId === compareIds[0]) || null : null;
  const compareRunB = compareIds[1] ? plotRuns.find(r => r.runId === compareIds[1]) || null : null;

  function toggleCompareMode() {
    if (compareMode) {
      setCompareMode(false);
      return;
    }
    const anchor = (currentRunId && plotRuns.find(r => r.runId === currentRunId)) || plotRuns[0];
    let seed: string[] = [];
    if (anchor) {
      const aKind = anchor.summary?.kind || 'map';
      const aVar = anchor.summary?.bg_var || anchor.summary?.variable || anchor.params?.variable || '';
      const sameBoth = plotRuns.find(r => r.runId !== anchor.runId && (r.summary?.kind || 'map') === aKind && (r.summary?.bg_var || r.summary?.variable || r.params?.variable || '') === aVar);
      const sameKind = plotRuns.find(r => r.runId !== anchor.runId && (r.summary?.kind || 'map') === aKind);
      const mate = sameBoth || sameKind || plotRuns.find(r => r.runId !== anchor.runId);
      seed = mate ? [anchor.runId, mate.runId] : [anchor.runId];
    }
    setCompareIds(seed);
    setCompareMode(true);
  }

  function toggleComparePick(runId: string) {
    setCompareIds(prev => {
      if (prev.includes(runId)) return prev.filter(id => id !== runId);
      if (prev.length < 2) return [...prev, runId];
      return [prev[0], runId];
    });
  }

  async function runRender() {
    if (!targetPath || !selected) return;
    if (plotKind === 'section' && (!targetMeta || !sb)) return;
    if (plotKind === 'currents' && uVar === vVar) return;
    if (plotKind !== 'timeseries' && scaleMode === 'manual') {
      const lo = Number(manualVmin);
      const hi = Number(manualVmax);
      if (manualVmin.trim() && manualVmax.trim() && (!Number.isFinite(lo) || !Number.isFinite(hi) || lo >= hi)) {
        showToast(t('hci.scaleInvalid', undefined, locale));
        return;
      }
    }
    setCompareMode(false);
    await executeStudioAction('plot', {
      path: targetPath,
      kind: plotKind,
      variable: plotKind === 'currents' ? uVar : plotVar || vars[0]?.name || 'sst',
      time_index: timeIndex,
      depth_index: depthIndex,
      ...(plotKind === 'section' && sb ? { axis: alongLon ? sb.lon_name : sb.lat_name, slice_index: sectionIndex } : {}),
      ...(plotKind === 'currents' ? { u_var: uVar, v_var: vVar, bg_var: background } : {}),
      ...(plotKind === 'currents' && quiverStep !== 'auto' ? { quiver_step: Number(quiverStep) } : {}),
      ...(plotKind !== 'timeseries' && cmapName !== 'auto' ? { cmap: cmapName } : {}),
      ...(plotKind !== 'timeseries' ? { scale_mode: scaleMode } : {}),
      ...(plotKind !== 'timeseries' && scaleMode === 'manual' && manualVmin.trim() ? { vmin: Number(manualVmin) } : {}),
      ...(plotKind !== 'timeseries' && scaleMode === 'manual' && manualVmax.trim() ? { vmax: Number(manualVmax) } : {}),
    });
  }

  async function subsetVisualToRoi() {
    if (!targetPath) return;
    const sub = await executeStudioAction('subset', { path: targetPath, bbox: state.bbox });
    const subPath = sub?.artifacts?.dataset_nc || sub?.summary?.output_path;
    if (subPath) {
      await selectScopedDataset('visual', subPath);
      showToast(t('hci.toastSubsetSwitched', undefined, locale));
    }
  }

  function describePlotRun(run: OceanRunEntry): string {
    const k = run.summary?.kind || 'map';
    const v = k === 'currents' ? `${run.summary?.bg_var || 'speed'} + uv` : (run.summary?.variable || run.params?.variable || '');
    const f = (run.inputPath || run.primaryDatasetPath || '').split(/[\\/]/).pop() || 'dataset.nc';
    return `${t(('fmt.plotKind.' + k) as any, undefined, locale)} (${v}) on ${f} [run ${run.runId}]`;
  }

  async function askAboutPlotRun(run: OceanRunEntry) {
    const k = run.summary?.kind || 'map';
    const v = k === 'currents' ? `${run.summary?.bg_var || 'speed'} + uv` : (run.summary?.variable || run.params?.variable || 'sst');
    const prompt = t('v5.visual.promptRefine', {
      kind: t(`fmt.plotKind.${k}` as any, undefined, locale),
      variable: v,
      file: run.inputPath || run.primaryDatasetPath || t('live.unknown'),
      caption: describePlotRun(run),
    }, locale);
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? t('toast.askedAgent', undefined, locale) : res.ok ? t('toast.stagedPrompt', undefined, locale) : (res.error || t('toast.noSession', undefined, locale)));
  }

  async function compareTwoPlots(pair: [OceanRunEntry, OceanRunEntry]) {
    const prompt = t('hist.prompt.comparePlots', {
      a: describePlotRun(pair[0]),
      b: describePlotRun(pair[1]),
    }, locale);
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? t('toast.askedAgent', undefined, locale) : res.ok ? t('toast.stagedPrompt', undefined, locale) : (res.error || t('toast.noSession', undefined, locale)));
  }

  useEffect(() => {
    if (state.activeTab !== 'visual' || !vars.length) return;
    const next = vars.find((v: any) => v.name === state.activeVariable) || vars[0];
    setPlotVar(next.name);
    if (targetPath === state.activePath && next.name !== state.activeVariable) patchStudio({ activeVariable: next.name });
  }, [vars, state.activeVariable, state.activeTab, state.activePath]);
  useEffect(() => {
    const params = plotRes?.manifest?.params || {};
    setUVar(params.u_var || components.find((v: any) => /^(u|uo|u_vel|ugos)$/i.test(v.name))?.name || 'u');
    setVVar(params.v_var || components.find((v: any) => /^(v|vo|v_vel|vgos)$/i.test(v.name))?.name || 'v');
    setBackground(params.bg_var || '');
    setAlongLon(!params.axis || params.axis !== sb?.lat_name);
    setSliceIndex(params.slice_index);
    setCmapName(params.cmap || 'auto');
    setScaleMode(params.scale_mode || (plotKind === 'section' ? 'full' : 'robust'));
    setManualVmin(params.vmin != null ? String(params.vmin) : '');
    setManualVmax(params.vmax != null ? String(params.vmax) : '');
    setQuiverStep(params.quiver_step != null ? String(params.quiver_step) : 'auto');
  }, [targetPath, plotRes, targetMeta]);

  async function loadBenchmark() {
    const res = await executeStudioAction('sample');
    const primary = res?.summary?.primary_path;
    if (primary) {
      await selectScopedDataset('visual', primary);
      await executeStudioAction('plot', { path: primary, kind: 'map', variable: 'sst' });
    }
  }

  async function refineInChat() {
    const prompt = t('v5.visual.promptRefine', {
      kind: t(`fmt.plotKind.${displayedKind}` as any, undefined, locale),
      variable: displayedVar || 'sst',
      file: targetPath || t('live.unknown'),
      caption: currentCaption || displayedKind,
    }, locale);
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? t('toast.askedAgent', undefined, locale) : res.ok ? t('toast.stagedPrompt', undefined, locale) : (res.error || t('toast.noSession', undefined, locale)));
  }

  const emptyTitleKey = plotKind === 'currents'
    ? 'ds.empty.currentsTitle'
    : plotKind === 'section'
      ? 'ds.empty.sectionTitle'
      : plotKind === 'timeseries'
        ? 'ds.empty.seriesTitle'
        : 'explore.noDatasetTitle';
  const emptyDescKey = plotKind === 'currents'
    ? 'ds.empty.currentsDesc'
    : plotKind === 'section'
      ? 'ds.empty.sectionDesc'
      : plotKind === 'timeseries'
        ? 'ds.empty.seriesDesc'
        : 'explore.noDatasetDesc';

  return (
    <div className="oc-visual-workspace">
      <div className="oc-visual-main">
      {compareMode && compareRunA && compareRunB ? (
        <FigureCompareStage
          runA={compareRunA}
          runB={compareRunB}
          onSwap={() => setCompareIds([compareRunB.runId, compareRunA.runId])}
          onClose={() => setCompareMode(false)}
          onAskAgent={() => void compareTwoPlots([compareRunA, compareRunB])}
          onOpenRun={run => {
            setCompareMode(false);
            openRun(run);
          }}
        />
      ) : (
        <FigureStage
          imageUrl={currentImg}
          pdfUrl={currentPdf}
          caption={currentCaption}
          runId={currentRunId}
          pinned={Boolean(currentRunId && state.pinnedRunIds.includes(currentRunId))}
          emptyText={targetDs ? t('hist.emptyPlotKind', { kind: t(`fmt.plotKind.${plotKind}`, undefined, locale), file: getDatasetDisplayName(targetDs) }, locale) : undefined}
          onPin={currentRunId ? () => void togglePinRun(currentRunId) : undefined}
          onDiscuss={() => void refineInChat()}
        />
      )}

      {plotParamsDirty && (
        <div className="oc-dirty-bar" role="status">
          <span>{t('hci.dirtyPlot', undefined, locale)}</span>
          <button
            type="button"
            className="ocean-btn ocean-btn-sm ocean-btn-primary"
            disabled={Boolean(state.busyAction)}
            onClick={() => void runRender()}
          >
            {t('hci.reRenderNow', undefined, locale)}
          </button>
        </div>
      )}

      <PlotHistoryStrip
        runs={state.runs}
        pinnedRunIds={state.pinnedRunIds}
        activePath={targetPath}
        activeRunId={currentRunId}
        compareMode={compareMode}
        compareIds={compareIds}
        onToggleCompareMode={toggleCompareMode}
        onToggleComparePick={toggleComparePick}
        onSelectRun={run => openRun(run)}
        onAskAgent={run => void askAboutPlotRun(run)}
        onCompareRecent={pair => void compareTwoPlots(pair)}
      />
      </div>

      <div className="oc-visual-controls">
      <div className="oc-card">
        <div className="oc-card-h">
          <span className="ocean-card-title">
            <OceanWaveIcon size={14} /> <span className="oc-heading-mark">{t('v5.visual.title', undefined, locale)}</span>
          </span>
          <span className="ocean-pill ocean-pill-accent">{t(`fmt.plotKind.${plotKind}`, undefined, locale)}</span>
        </div>
        <div className="oc-card-b">
          <div className="oc-tile-grid">
            {(
              [
                ['map', t('explore.kindMap', undefined, locale), t('explore.kindMapMeta', undefined, locale), ''],
                ['currents', t('explore.kindCurrents', undefined, locale), t('explore.kindCurrentsMeta', undefined, locale), 'tone-mint'],
                ['section', t('explore.kindSection', undefined, locale), t('explore.kindSectionMeta', undefined, locale), 'tone-sun'],
                ['timeseries', t('explore.kindSeries', undefined, locale), t('explore.kindSeriesMeta', undefined, locale), 'tone-lilac'],
              ] as const
            ).map(([kindId, title, desc, tone]) => (
              <button
                key={kindId}
                type="button"
                className={`oc-mode-tile ${tone} ${plotKind === kindId ? 'is-on' : ''}`}
                aria-pressed={plotKind === kindId} onClick={() => patchStudio({ plotKind: kindId })}
              >
                <div className="oc-mode-tile-top">
                  <span>{title}</span>
                  <span className={`oc-tile-count ${kindCounts[kindId] > 0 ? 'has-items' : ''}`}>{kindCounts[kindId]}</span>
                </div>
                <span className="oc-mode-tile-sub">{desc}</span>
              </button>
            ))}
          </div>

          <DatasetPicker
            label={t('ds.picker.visualLabel', undefined, locale)}
            scope={scope}
            datasets={state.datasets}
            selectedPath={targetPath}
            onSelect={p => void selectScopedDataset('visual', p)}
            emptyActionLabel={t('ds.picker.loadBench', undefined, locale)}
            onEmptyAction={() => void loadBenchmark()}
          />

          {roiNarrowsFile && (
            <div className="oc-roi-banner">
              <span>{t('hci.roiScopeHint', { fileBounds: formatBoundsShort(sb), roi: state.bbox.join(', ') }, locale)}</span>
              <button
                type="button"
                className="ocean-btn ocean-btn-sm"
                disabled={Boolean(state.busyAction)}
                onClick={() => void subsetVisualToRoi()}
              >
                {t('hci.subsetToRoi', undefined, locale)}
              </button>
            </div>
          )}

          {!targetDs ? (
            <div className="oc-empty">
              <OceanHorizonMotif />
              <h4>{t(emptyTitleKey, undefined, locale)}</h4>
              <p>{t(emptyDescKey, undefined, locale)}</p>
              <div className="ocean-row" style={{ marginTop: 4 }}>
                <button type="button" className="ocean-btn ocean-btn-primary" onClick={() => void loadBenchmark()}>
                  <Play size={12} /> {t('explore.loadBenchmark', undefined, locale)}
                </button>
                <button type="button" className="ocean-btn" onClick={() => patchStudio({ activeTab: 'data' })}>
                  {t('explore.openDataTab', undefined, locale)}
                </button>
              </div>
            </div>
          ) : (
            <>
              {plotKind === 'currents' ? (
                <div className="ocean-grid-2">
                  <div>
                    <div className="oc-chip-label">{t('explore.uVar', undefined, locale)}</div>
                    <div className="oc-chip-group">
                      {components.map((v: any) => (
                        <button key={`u-${v.name}`} type="button" className={`oc-chip ${uVar === v.name ? 'is-on tone-mint' : ''}`} onClick={() => setUVar(v.name)}>
                          <span className="ocean-mono">{v.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="oc-chip-label">{t('explore.vVar', undefined, locale)}</div>
                    <div className="oc-chip-group">
                      {components.map((v: any) => (
                        <button key={`v-${v.name}`} type="button" className={`oc-chip ${vVar === v.name ? 'is-on tone-mint' : ''}`} onClick={() => setVVar(v.name)}>
                          <span className="ocean-mono">{v.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="oc-chip-label">{t('explore.varChipsLabel', undefined, locale)}</div>
                  <div className="oc-chip-group">
                    {vars.map((v: any) => (
                      <button
                        key={v.name}
                        type="button"
                        className={`oc-chip ${(plotVar || vars[0]?.name) === v.name ? 'is-on' : ''}`}
                        onClick={() => { setPlotVar(v.name); patchStudio({ activeVariable: v.name }); }}
                      >
                        <span className="ocean-mono">{v.name}</span>
                        {v.units && <span className="oc-chip-sub">{formatUnits(v.units)}</span>}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {plotKind === 'currents' && <div className="oc-chip-group">
                <span>{t('live.background')}</span>
                {['', ...vars.map((v: any) => v.name)].map(v =>
                  <button type="button" key={v} className={'oc-chip' + (background === v ? ' is-on' : '')} onClick={() => setBackground(v)}>{v || t('live.speed')}</button>)}
              </div>}
              {plotKind === 'section' && sb && <div>
                <div className="oc-chip-group">
                  {[true, false].map(b => <button type="button" key={String(b)} className={'oc-chip' + (alongLon === b ? ' is-on' : '')} onClick={() => { setAlongLon(b); setSliceIndex(undefined); }}>{t(b ? 'live.longitude' : 'live.latitude')}</button>)}
                  <span className="ocean-mono">{across} {sectionCoord != null ? sectionCoord + '°' : '#' + sectionIndex}</span>
                </div>
                <input type="range" aria-label={across} min={0} max={sectionCount - 1} value={sectionIndex} onChange={e => setSliceIndex(Number(e.target.value))} />
              </div>}
              {(hasTime || hasDepth) && (
                <div className="ocean-grid-2">
                  {hasTime && (
                    <div>
                      <div className="oc-chip-label">
                        <span>{t('explore.timeLabel', undefined, locale)}</span>
                        <span className="ocean-mono">{String(coords.time?.[timeIndex] ?? '#' + timeIndex).slice(0, 16)} ({timeIndex + 1}/{nTime})</span>
                      </div>
                      <div className="oc-time-row">
                        <button
                          type="button"
                          className="oc-mini-icon-btn"
                          disabled={timeIndex <= 0}
                          aria-label={t('hci.prevStep', undefined, locale)}
                          onClick={() => patchStudio({ activeTimeIndex: Math.max(0, timeIndex - 1) })}
                        >
                          <ChevronLeft size={13} />
                        </button>
                        <input type="range" min={0} max={nTime - 1} value={timeIndex} aria-label={t('explore.timeLabel')} onChange={e => patchStudio({ activeTimeIndex: Number(e.target.value) })} />
                        <button
                          type="button"
                          className="oc-mini-icon-btn"
                          disabled={timeIndex >= nTime - 1}
                          aria-label={t('hci.nextStep', undefined, locale)}
                          onClick={() => patchStudio({ activeTimeIndex: Math.min(nTime - 1, timeIndex + 1) })}
                        >
                          <ChevronRight size={13} />
                        </button>
                      </div>
                    </div>
                  )}
                  {hasDepth && (
                    <div>
                      <div className="oc-chip-label">
                        <span>{t('explore.depthLabel', undefined, locale)}</span>
                        <span className="ocean-mono">{coords.vertical?.[depthIndex] ?? '#' + depthIndex} {vertical?.units} ({depthIndex + 1}/{nDepth})</span>
                      </div>
                      <input type="range" min={0} max={nDepth - 1} value={depthIndex} aria-label={t('explore.depthLabel')} onChange={e => patchStudio({ activeDepthIndex: Number(e.target.value) })} />
                    </div>
                  )}
                </div>
              )}

              {plotKind !== 'timeseries' && <div className="oc-chip-group">
                {(['auto', 'cmo.thermal', 'cmo.haline', 'cmo.balance', 'cmo.speed'] as const).map(cm => (
                  <button key={cm} type="button" className={`oc-chip ${cmapName === cm ? 'is-on tone-sun' : ''}`} onClick={() => setCmapName(cm)}>
                    {cm === 'auto' ? t('explore.cmap.auto', undefined, locale) : cm}
                  </button>
                ))}
              </div>}
              {plotKind !== 'timeseries' && (
                <details className="oc-adv-panel">
                  <summary>{t('hci.advScaleTitle', undefined, locale)}</summary>
                  <div className="oc-adv-body">
                    <div className="oc-chip-label">{t('hci.scaleModeLabel', undefined, locale)}</div>
                    <div className="oc-chip-group">
                      {(['robust', 'full', 'manual'] as const).map(sm => (
                        <button
                          key={sm}
                          type="button"
                          className={`oc-chip oc-chip-xs ${scaleMode === sm ? 'is-on tone-sun' : ''}`}
                          onClick={() => {
                            setScaleMode(sm);
                            if (sm === 'manual' && !manualVmin && !manualVmax) {
                              const lim = plotRes?.summary?.color_limits || (plotRes?.summary?.overlay_meta ? [plotRes.summary.overlay_meta.vmin, plotRes.summary.overlay_meta.vmax] : null);
                              if (Array.isArray(lim) && lim.length === 2) {
                                setManualVmin(String(lim[0]));
                                setManualVmax(String(lim[1]));
                              }
                            }
                          }}
                        >
                          {t(sm === 'robust' ? 'hci.scaleRobust' : sm === 'full' ? 'hci.scaleFull' : 'hci.scaleManual', undefined, locale)}
                        </button>
                      ))}
                    </div>
                    {scaleMode === 'manual' && (
                      <div className="ocean-grid-2">
                        <label className="oc-bbox-field">
                          <span>vmin</span>
                          <input type="number" step="any" className="ocean-input ocean-mono" value={manualVmin} onChange={e => setManualVmin(e.target.value)} placeholder="auto" />
                        </label>
                        <label className="oc-bbox-field">
                          <span>vmax</span>
                          <input type="number" step="any" className="ocean-input ocean-mono" value={manualVmax} onChange={e => setManualVmax(e.target.value)} placeholder="auto" />
                        </label>
                      </div>
                    )}
                    {plotKind === 'currents' && (
                      <>
                        <div className="oc-chip-label">{t('hci.quiverDensity', undefined, locale)}</div>
                        <div className="oc-chip-group">
                          {([['auto', 'hci.quiverAuto'], ['1', 'hci.quiverDense'], ['2', 'hci.quiverMed'], ['4', 'hci.quiverSparse']] as const).map(([val, lblKey]) => (
                            <button
                              key={val}
                              type="button"
                              className={`oc-chip oc-chip-xs ${quiverStep === val ? 'is-on tone-mint' : ''}`}
                              onClick={() => setQuiverStep(val)}
                            >
                              {t(lblKey, undefined, locale)}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </details>
              )}
              {targetMeta && !selected && <span className="ocean-warning-box">{t('live.noData')}</span>}
              {!targetMeta && plotKind === 'section' && <span className="ocean-muted" style={{ fontSize: 11.5 }}>{t('topbar.analyzing', undefined, locale)}</span>}
              <div className="ocean-row">
                <button
                  type="button"
                  className="ocean-btn ocean-btn-primary"
                  disabled={!selected || (plotKind === 'section' && (!targetMeta || !sb)) || (plotKind === 'currents' && uVar === vVar) || Boolean(state.busyAction)}
                  onClick={() => void runRender()}
                >
                  {t('v5.visual.ctaPlot', undefined, locale)}
                </button>
                <button type="button" className="ocean-btn" onClick={() => void refineInChat()}>
                  <MessageSquare size={12} /> {t('v5.visual.chatRefine', undefined, locale)}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      </div>
    </div>
  );
}
