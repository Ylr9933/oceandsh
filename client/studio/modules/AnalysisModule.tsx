import { useEffect, useMemo, useState } from 'react';
import { BarChart3, Download, Flame, LineChart, MessageSquare, Minus, Play, Plus, Sparkles } from 'lucide-react';
import { sendToAgent } from '../../api/client';
import { DatasetPicker } from '../../components/DatasetPicker';
import { FigureStage } from '../../components/FigureStage';
import { BuoyIcon, FishIcon, OceanHorizonMotif } from '../../components/Icons';
import { MetricStrip } from '../../components/MetricStrip';
import { AnalysisHistoryCard, summarizeAnalysisRun } from '../../components/ModuleHistory';
import { t, useLocale } from '../../i18n';
import { executeStudioAction, type OceanRunEntry, patchStudio, selectScopedDataset, showToast, StudioState, togglePinRun } from '../../state/studioStore';
import { doesRoiNarrowDataset, filterDatasetsForScope, formatBoundsShort, getDatasetDisplayName, isFlagVariableName } from '../../utils/datasetCatalog';
import { formatCalendar, formatGeometry, formatUnits, formatVerticalKind } from '../../utils/formatters';

export function AnalysisModule({ state, ctx }: { state: StudioState; ctx: any }) {
  const locale = useLocale();
  const lens = state.activeSubLab === 'argo' || state.activeSubLab === 'extremes' ? state.activeSubLab : 'schema';

  const [argoScheme, setArgoScheme] = useState<'deboyer' | 'shallow' | 'canonical'>('deboyer');
  const [argoRefP, setArgoRefP] = useState(10);
  const [argoDelta, setArgoDelta] = useState(0.03);
  const [argoIdx, setArgoIdx] = useState(0);
  const [allowRawArgo, setAllowRawArgo] = useState(false);
  const [showTsFigure, setShowTsFigure] = useState(false);

  const [eventMode, setEventMode] = useState<'mhw' | 'mcs' | 'hypoxia' | 'sst_anomaly'>('mhw');
  const [eventVar, setEventVar] = useState('sst');
  const [sigmaThresh, setSigmaThresh] = useState(1.5);

  const schemaDatasets = useMemo(() => filterDatasetsForScope(state.datasets, 'analysis_schema').all, [state.datasets]);
  const schemaTargetDs = useMemo(
    () => schemaDatasets.find(d => d.path === state.scopedPaths.schema) || schemaDatasets[0] || null,
    [schemaDatasets, state.scopedPaths.schema],
  );
  const schemaPath = schemaTargetDs?.path || '';
  const schemaMeta = schemaPath ? (state.scopedInspectCache[schemaPath]?.metadata || (state.inspectMeta?.summary?.path === schemaPath ? state.inspectMeta.metadata : null)) : null;
  const vars = useMemo(
    () => (Array.isArray(schemaMeta?.variables) ? schemaMeta.variables.filter((v: any) => !String(v.name).toUpperCase().endsWith('_QC')) : []),
    [schemaMeta],
  );

  useEffect(() => {
    if (state.scopedPaths.schema && !state.datasets.some(d => d.path === state.scopedPaths.schema)) return;
    if (lens === 'schema' && schemaPath && !schemaMeta) {
      void selectScopedDataset('schema', schemaPath);
    }
  }, [lens, schemaPath, schemaMeta, state.scopedPaths.schema, state.datasets]);

  const rawSummaryRes = state.lastResults.summary;
  const summaryRes = rawSummaryRes && (!rawSummaryRes._path || rawSummaryRes._path === schemaPath) ? rawSummaryRes : null;
  const argoRes = state.lastResults.argo?._path === state.scopedPaths.argo ? state.lastResults.argo : null;
  const mld = argoRes?.summary.mld_lower_bound ? '≥' + argoRes.summary.mld_m : argoRes?.summary.mld_m;
  const ild = argoRes?.summary.ild_lower_bound ? '≥' + argoRes.summary.ild_m : argoRes?.summary.ild_m;
  const eventsRes = state.lastResults.events?._path === state.scopedPaths.extremes ? state.lastResults.events : null;
  const qcRes = state.lastResults.quality?._path === schemaPath ? state.lastResults.quality : null;

  const argoDatasets = useMemo(() => filterDatasetsForScope(state.datasets, 'analysis_argo').all, [state.datasets]);
  const argoTargetDs = useMemo(
    () => argoDatasets.find(d => d.path === state.scopedPaths.argo) || argoDatasets[0] || null,
    [argoDatasets, state.scopedPaths.argo],
  );
  const argoRawOnly = Boolean(argoTargetDs?.header?.has_argo_raw && !argoTargetDs?.header?.has_argo_adjusted);

  useEffect(() => {
    setAllowRawArgo(false);
    setArgoIdx(0);
  }, [argoTargetDs?.path]);

  const extremesDatasets = useMemo(() => filterDatasetsForScope(state.datasets, 'analysis_extremes').all, [state.datasets]);
  const extremesTargetDs = useMemo(
    () => extremesDatasets.find(d => d.path === state.scopedPaths.extremes) || extremesDatasets[0] || null,
    [extremesDatasets, state.scopedPaths.extremes],
  );
  const extremesVars = useMemo(() => {
    const raw = extremesTargetDs?.header?.variables || [];
    return raw.filter((v: any) => !isFlagVariableName(String(v.name)));
  }, [extremesTargetDs]);

  useEffect(() => {
    if (extremesVars.length === 0) return;
    if (eventMode === 'hypoxia') {
      const oxy = extremesVars.find((v: any) => /^(o2|oxygen|dissolved_oxygen|do)$/i.test(v.name));
      if (oxy) { setEventVar(oxy.name); return; }
    }
    if (eventMode !== 'hypoxia' || !extremesVars.some((v: any) => v.name === eventVar)) {
      const pref = extremesVars.find((v: any) => /^(sst|tos|temp)$/i.test(v.name)) || extremesVars[0];
      setEventVar(pref.name);
    }
  }, [extremesTargetDs?.path, extremesVars.length, eventMode]);

  useEffect(() => {
    if (!eventsRes) return;
    setEventMode(eventsRes.summary.mode);
    setEventVar(eventsRes.summary.variable);
    if (eventsRes.summary.threshold_sigma) setSigmaThresh(eventsRes.summary.threshold_sigma);
  }, [eventsRes?.manifest?.run_id]);
  useEffect(() => {
    if (argoRes) {
      setArgoIdx(argoRes.summary.profile_index);
      const params = argoRes.manifest?.params;
      if (params?.ref_pressure_dbar != null) setArgoRefP(params.ref_pressure_dbar);
      if (params?.density_threshold != null) setArgoDelta(params.density_threshold);
    }
  }, [argoRes?.manifest?.run_id]);

  useEffect(() => {
    if (lens === 'extremes' && state.activePath === extremesTargetDs?.path && eventVar !== state.activeVariable
      && extremesVars.some(v => v.name === eventVar)) patchStudio({ activeVariable: eventVar });
  }, [eventVar, lens, state.activePath, extremesTargetDs?.path]);

  function applyArgoScheme(scheme: 'deboyer' | 'shallow' | 'canonical') {
    setArgoScheme(scheme);
    if (scheme === 'deboyer') { setArgoRefP(10); setArgoDelta(0.03); }
    else if (scheme === 'shallow') { setArgoRefP(5); setArgoDelta(0.02); }
    else { setArgoRefP(10); setArgoDelta(0.125); }
  }

  async function askAgent(prompt: string) {
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? t('toast.askedAgent', undefined, locale) : res.ok ? t('toast.stagedPrompt', undefined, locale) : (res.error || t('toast.noSession', undefined, locale)));
  }

  async function loadBench() {
    await executeStudioAction('sample');
  }

  const schemaRoiNarrows = Boolean(schemaMeta?.grid_geometry === 'rectilinear_1d' && doesRoiNarrowDataset(state.bbox, schemaMeta?.spatial_bounds));

  const argoDirty = Boolean(
    argoRes?.summary
    && (
      argoIdx !== (argoRes.summary.profile_index ?? 0)
      || argoRefP !== (argoRes.manifest?.params?.ref_pressure_dbar ?? 10)
      || argoDelta !== (argoRes.manifest?.params?.density_threshold ?? 0.03)
    ),
  );

  const extremesDirty = Boolean(
    eventsRes?.summary
    && (
      eventMode !== eventsRes.summary.mode
      || eventVar !== eventsRes.summary.variable
      || (eventMode === 'sst_anomaly' && sigmaThresh !== (eventsRes.summary.threshold_sigma ?? 1.5))
    ),
  );

  async function subsetSchemaToRoi() {
    if (!schemaPath) return;
    const sub = await executeStudioAction('subset', { path: schemaPath, bbox: state.bbox });
    const subPath = sub?.artifacts?.dataset_nc || sub?.summary?.output_path;
    if (subPath) {
      await selectScopedDataset('schema', subPath);
      showToast(t('hci.toastSubsetSwitched', undefined, locale));
    }
  }

  function runArgoNow() {
    if (!argoTargetDs || (argoRawOnly && !allowRawArgo) || Boolean(state.busyAction)) return;
    void executeStudioAction('argo', {
      path: argoTargetDs.path,
      profile_index: argoIdx,
      ref_pressure_dbar: argoRefP,
      density_threshold: argoDelta,
      ...(allowRawArgo ? { allow_raw: true } : {}),
    });
  }

  function runExtremesNow() {
    if (!extremesTargetDs || !eventVar || Boolean(state.busyAction)) return;
    void executeStudioAction('events', {
      path: extremesTargetDs.path,
      mode: eventMode,
      variable: eventVar,
      ...(eventMode === 'sst_anomaly' ? { threshold_sigma: sigmaThresh } : {}),
    });
  }

  function askAboutAnalysisRun(run: OceanRunEntry) {
    const f = (run.inputPath || run.primaryDatasetPath || '').split(/[\\/]/).pop() || 'dataset.nc';
    const prompt = t('hist.prompt.analyzeRun', {
      action: run.action,
      runId: run.runId,
      file: f,
      variable: run.summary?.variable || run.params?.variable || '—',
      metric: summarizeAnalysisRun(run) || '—',
    }, locale);
    void askAgent(prompt);
  }

  function synthesizeAnalysisRuns(records: OceanRunEntry[]) {
    const items = records.map((r, i) => {
      const f = (r.inputPath || r.primaryDatasetPath || '').split(/[\\/]/).pop() || 'dataset.nc';
      const v = r.summary?.variable || r.params?.variable || '—';
      const m = summarizeAnalysisRun(r) || 'completed';
      return `${i + 1}) [${r.action}] ${f} · ${v} · ${m} (run ${r.runId})`;
    }).join('\n');
    void askAgent(t('hist.prompt.synthesize', { items }, locale));
  }

  const activeTargetLabel = lens === 'argo'
    ? (argoTargetDs ? getDatasetDisplayName(argoTargetDs) : '')
    : lens === 'extremes'
      ? (extremesTargetDs ? getDatasetDisplayName(extremesTargetDs) : '')
      : (schemaTargetDs ? getDatasetDisplayName(schemaTargetDs) : '');

  const activeFigImg = lens === 'argo'
    ? (showTsFigure && argoRes?.artifact_urls?.ts_figure_png ? argoRes.artifact_urls.ts_figure_png : argoRes?.artifact_urls?.figure_png)
    : lens === 'extremes' ? eventsRes?.artifact_urls?.figure_png : '';
  const activeFigRunId = lens === 'argo' ? argoRes?.manifest?.run_id : lens === 'extremes' ? eventsRes?.manifest?.run_id : '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="ocean-segmented" role="group" aria-label={t('v5.analysis.lensAria', undefined, locale)}>
        <button type="button" aria-pressed={lens === 'schema'} onClick={() => patchStudio({ activeSubLab: 'schema' })}>
          <FishIcon size={12} /> {t('v5.analysis.lensSchema', undefined, locale)}
        </button>
        <button type="button" aria-pressed={lens === 'argo'} onClick={() => patchStudio({ activeSubLab: 'argo' })}>
          <BuoyIcon size={12} /> {t('v5.analysis.lensArgo', undefined, locale)}
        </button>
        <button type="button" aria-pressed={lens === 'extremes'} onClick={() => patchStudio({ activeSubLab: 'extremes' })}>
          <Flame size={12} /> {t('v5.analysis.lensExtremes', undefined, locale)}
        </button>
      </div>

      {Boolean(activeFigImg) && (
        <FigureStage
          imageUrl={activeFigImg}
          pdfUrl={lens === 'argo' ? (showTsFigure ? argoRes?.artifact_urls?.ts_figure_pdf : argoRes?.artifact_urls?.figure_pdf) : eventsRes?.artifact_urls?.figure_pdf}
          caption={lens === 'argo' ? t(showTsFigure ? 'argo.tsDiagram' : 'argo.panel4') + ' #' + argoRes.summary.profile_index : eventsRes.summary.mode.toUpperCase() + ' · ' + eventsRes.summary.variable}
          runId={activeFigRunId}
          pinned={Boolean(activeFigRunId && state.pinnedRunIds.includes(activeFigRunId))}
          onPin={activeFigRunId ? () => void togglePinRun(activeFigRunId) : undefined}
          onDiscuss={() => void askAgent(t('prompt.exploreFigure', { caption: lens, file: activeTargetLabel || 'dataset.nc' }, locale))}
        />
      )}

      {/* 1. NetCDF Smart Inspection & Variable Stats */}
      {lens === 'schema' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title"><FishIcon size={14} /> <span className="oc-heading-mark">{t('data.varInventoryTitle', undefined, locale)}</span></span>
            {schemaMeta && <span className="ocean-pill ocean-pill-accent ocean-mono">{vars.length}</span>}
          </div>
          <div className="oc-card-b">
            <DatasetPicker
              label={t('ds.picker.schemaLabel', undefined, locale)}
              scope="analysis_schema"
              datasets={state.datasets}
              selectedPath={schemaPath}
              onSelect={p => void selectScopedDataset('schema', p)}
              emptyActionLabel={t('ds.picker.loadBench', undefined, locale)}
              onEmptyAction={() => void loadBench()}
            />
            {!schemaMeta ? (
              <div className="oc-empty">
                <OceanHorizonMotif />
                <h4>{t('data.emptyTitle', undefined, locale)}</h4>
                <p>{t('data.emptyDesc', undefined, locale)}</p>
                <div className="ocean-row" style={{ marginTop: 4 }}>
                  <button type="button" className="ocean-btn ocean-btn-primary" onClick={() => void loadBench()}><Play size={12} /> {t('atlas.loadBenchmark', undefined, locale)}</button>
                </div>
              </div>
            ) : (
              <>
                <MetricStrip
                  items={[
                    { label: t('data.kpi.gridType', undefined, locale), value: formatGeometry(schemaMeta.grid_geometry, locale) },
                    { label: t('data.kpi.verticalAxis', undefined, locale), value: formatVerticalKind(schemaMeta.vertical_coordinate?.kind, locale) },
                    { label: t('data.kpi.calendar', undefined, locale), value: formatCalendar(schemaMeta.calendar, locale) },
                    { label: t('data.kpi.variables', undefined, locale), value: vars.length },
                  ]}
                />
                <div className="ocean-row">
                  <button type="button" className="ocean-btn ocean-btn-sm" disabled={!!state.busyAction} onClick={() => void executeStudioAction('inspect', { path: schemaPath })}>{t('live.fullInspect')}</button>
                  {schemaMeta.grid_geometry === 'rectilinear_1d' && <button className="ocean-btn ocean-btn-sm" disabled={!!state.busyAction} onClick={() => void subsetSchemaToRoi()}>{t('data.saveSubset')} · [{state.bbox.join(', ')}]</button>}
                </div>
                {schemaRoiNarrows && (
                  <div className="oc-roi-banner">
                    <span>{t('hci.roiScopeHint', { fileBounds: formatBoundsShort(schemaMeta.spatial_bounds), roi: state.bbox.join(', ') }, locale)}</span>
                    <button type="button" className="ocean-btn ocean-btn-sm" disabled={Boolean(state.busyAction)} onClick={() => void subsetSchemaToRoi()}>
                      {t('hci.subsetToRoi', undefined, locale)}
                    </button>
                  </div>
                )}
                {schemaMeta.vertical_coordinate?.warning && <div className="ocean-warning-box">{schemaMeta.vertical_coordinate.warning}</div>}
                {qcRes && (() => {
                  const qs = qcRes.summary;
                  const qcLabel = (k: string) => {
                    switch (k) {
                      case 'missing': return t('hci.qc.missing', undefined, locale);
                      case 'gross_range': return t('hci.qc.range', undefined, locale);
                      case 'climatology_outlier': return t('hci.qc.clim', undefined, locale);
                      case 'spike': return t('hci.qc.spike', undefined, locale);
                      case 'flatline': return t('hci.qc.flatline', undefined, locale);
                      case 'density_inversions': return t('hci.qc.inversion', undefined, locale);
                      default: return k;
                    }
                  };
                  return (
                    <>
                      <div className="ocean-row" style={{ justifyContent: 'space-between' }}>
                        <strong>QARTOD · {qs.variable}</strong>
                        <button
                          type="button"
                          className="ocean-btn ocean-btn-sm"
                          onClick={() => void askAgent(t('prompt.qcDiagnose', {
                            file: activeTargetLabel || 'dataset.nc',
                            variable: qs.variable,
                            fail: qs.fail_count ?? 0,
                            suspect: qs.suspect_count ?? 0,
                            missing: qs.missing_count ?? 0,
                            checks: Object.entries(qs.checks || {}).map(([k, n]) => `${k}=${n}`).join(', '),
                          }, locale))}
                        >
                          <MessageSquare size={11} /> {t('hist.qcDiscuss', undefined, locale)}
                        </button>
                      </div>
                      <MetricStrip
                        items={[
                          { label: t('hci.qcValidPass', undefined, locale), value: `${qs.pass_pct}%`, unit: `${qs.pass_count}/${qs.valid_total}` },
                          { label: t('hci.qcCoverage', undefined, locale), value: `${qs.coverage_pct ?? '—'}%`, unit: `${qs.valid_total}/${qs.total}` },
                          { label: t('qc.kpi.suspect', undefined, locale), value: qs.suspect_count ?? 0 },
                          { label: t('qc.kpi.fail', undefined, locale), value: qs.fail_count ?? 0 },
                        ]}
                      />
                      <div className="ocean-row">
                        {Object.entries(qs.checks || {}).map(([k, n]) => (
                          <span key={k} className="ocean-pill" title={k}>{qcLabel(k)} {String(n)}</span>
                        ))}
                        {Array.isArray(qs.bounds) && qs.bounds.length === 2 && (
                          <span className="ocean-muted ocean-mono" style={{ fontSize: 10.5 }}>
                            [{qs.bounds[0]}, {qs.bounds[1]}] {formatUnits(qs.units)}
                          </span>
                        )}
                        {qcRes.artifact_urls?.dataset_nc && <a className="ocean-btn ocean-btn-sm" href={qcRes.artifact_urls.dataset_nc} download>NetCDF</a>}
                      </div>
                      {qcRes.artifact_urls?.figure_png && <FigureStage imageUrl={qcRes.artifact_urls.figure_png} pdfUrl={qcRes.artifact_urls.figure_pdf} caption={'QC · ' + qs.variable} />}
                    </>
                  );
                })()}
                <div className="oc-var-grid">
                  {vars.map((v: any) => (
                    <div key={v.name} className="oc-var-card">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <strong className="ocean-mono" style={{ fontSize: 12.5 }}>{v.name}</strong>
                        <span className={`ocean-pill ${v.units ? 'ocean-pill-accent' : 'ocean-pill-warn'}`} style={{ height: 19, fontSize: 10 }}>
                          {v.units ? formatUnits(v.units) : t('data.unspecified', undefined, locale)}
                        </span>
                      </div>
                      <div className="ocean-muted" style={{ fontSize: 11 }}>{v.meaning}</div>
                      <div className="ocean-row" style={{ gap: 4, fontSize: 10.5 }}>
                        <span className="oc-param" style={{ height: 20, fontSize: 10 }}>{(v.dims || []).join('×') || 'scalar'}</span>
                        <span className={`ocean-pill ${v.missing_count > 0 ? 'ocean-pill-warn' : 'ocean-pill-ok'}`} style={{ height: 19, fontSize: 10 }}>{v.missing_pct == null ? t('live.preview') : v.missing_pct + '%'}</span>
                      </div>
                      {schemaMeta.format === 'netcdf' && !/^(object|str|[|<>=]?[SU]|datetime)/.test(v.dtype) && <div className="ocean-row" style={{ gap: 4, paddingTop: 2 }}>
                        <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-primary" disabled={!!state.busyAction} onClick={() => {
                          patchStudio({activeVariable: v.name, activePath: schemaPath});
                          void executeStudioAction('summary', { path: schemaPath, variable: v.name });
                        }}><BarChart3 size={11} /> {t('data.varCardStats')}</button>
                        {!schemaTargetDs?.header?.flag_only && <button className="ocean-btn ocean-btn-sm" disabled={!!state.busyAction} onClick={() => void executeStudioAction('quality', {path: schemaPath, variable: v.name})}>{t('data.varCardQc')}</button>}
                        {(schemaMeta.grid_geometry === 'rectilinear_1d' && v.dims.includes(schemaMeta.spatial_bounds?.lat_name) && v.dims.includes(schemaMeta.spatial_bounds?.lon_name) || schemaTargetDs?.header?.has_time && v.dims.includes(schemaMeta.time_coverage?.time_name)) &&
                          <button type="button" className="ocean-btn ocean-btn-sm" disabled={!!state.busyAction} onClick={() => {
                            const kind = v.dims.includes(schemaMeta.spatial_bounds?.lat_name) ? 'map' : 'timeseries';
                            void selectScopedDataset('visual', schemaPath);
                            patchStudio({ activeTab: 'visual', activeVariable: v.name, plotKind: kind, activeTimeIndex: 0, activeDepthIndex: 0 });
                            void executeStudioAction('plot', { path: schemaPath, kind, variable: v.name });
                          }}><LineChart size={11} /> {t('data.varCardPlot')}</button>}
                      </div>}
                    </div>
                  ))}
                </div>
                {summaryRes?.summary && (
                  <div className="oc-sub-divider">
                    <div className="ocean-row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                      <span className="ocean-pill ocean-pill-sun ocean-mono">
                        {t('v5.analysis.statsFor', undefined, locale)} {summaryRes.summary.variable}
                      </span>
                      <button
                        type="button"
                        className="ocean-btn ocean-btn-sm"
                        onClick={() => void askAgent(t('prompt.dataSummary', {
                          file: activeTargetLabel || 'dataset.nc',
                          variable: summaryRes.summary.variable,
                          mean: summaryRes.summary.area_weighted_mean ?? summaryRes.summary.mean,
                          std: summaryRes.summary.area_weighted_std ?? summaryRes.summary.std,
                          p05: summaryRes.summary.p05 ?? '—',
                          p95: summaryRes.summary.p95 ?? '—',
                          missing: summaryRes.summary.missing_cells ?? 0,
                        }, locale))}
                      >
                        <MessageSquare size={11} /> {t('data.discussAgent', undefined, locale)}
                      </button>
                    </div>
                    <MetricStrip
                      items={[
                        { label: t('live.mean') + ' · ' + summaryRes.summary.weight_mode, value: summaryRes.summary.area_weighted_mean ?? summaryRes.summary.mean, unit: formatUnits(summaryRes.summary.units) },
                        { label: t('data.kpi.stdDev', undefined, locale), value: summaryRes.summary.area_weighted_std ?? summaryRes.summary.std, unit: formatUnits(summaryRes.summary.units) },
                        { label: t('data.kpi.median', undefined, locale), value: summaryRes.summary.median ?? '—', unit: formatUnits(summaryRes.summary.units) },
                        {
                          label: t('data.kpi.missingCells', undefined, locale),
                          value: summaryRes.summary.total_cells
                            ? `${summaryRes.summary.missing_cells ?? 0} / ${summaryRes.summary.total_cells}`
                            : (summaryRes.summary.missing_cells ?? 0),
                          unit: summaryRes.summary.missing_pct != null ? `${summaryRes.summary.missing_pct}%` : '',
                        },
                      ]}
                    />
                    <div className="oc-scope-strip ocean-mono">
                      {summaryRes.summary.valid_cells != null && (
                        <span>N={summaryRes.summary.valid_cells}</span>
                      )}
                      {summaryRes.summary.dims && summaryRes.summary.shape && (
                        <span>{summaryRes.summary.dims.map((d: string, i: number) => `${d}(${summaryRes.summary.shape[i]})`).join('×')}</span>
                      )}
                      {summaryRes.summary.spatial_bounds && (
                        <span>[{formatBoundsShort(summaryRes.summary.spatial_bounds)}]</span>
                      )}
                      {summaryRes.summary.time_range && (
                        <span>{String(summaryRes.summary.time_range[0]).slice(0, 10)}→{String(summaryRes.summary.time_range[1]).slice(0, 10)}</span>
                      )}
                      {summaryRes.summary.depth_range && (
                        <span>z: {summaryRes.summary.depth_range[0]}–{summaryRes.summary.depth_range[1]} {summaryRes.summary.depth_range[2]}</span>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* 2. Argo TEOS-10 MLD & T-S */}
      {lens === 'argo' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title"><BuoyIcon size={14} /> <span className="oc-heading-mark">{t('argo.title', undefined, locale)}</span></span>
            {argoDatasets.length > 0 && <span className={`ocean-pill ${argoRawOnly ? 'ocean-pill-warn' : 'ocean-pill-ok'}`}>{argoRawOnly ? t('argo.realtimeOnly', undefined, locale) : t('argo.adjustedReady', undefined, locale)}</span>}
          </div>
          <div className="oc-card-b">
            <DatasetPicker
              label={t('ds.picker.argoLabel', undefined, locale)}
              scope="analysis_argo"
              datasets={state.datasets}
              selectedPath={argoTargetDs?.path || ''}
              onSelect={p => void selectScopedDataset('argo', p)}
              emptyActionLabel={t('ds.picker.loadBench', undefined, locale)}
              onEmptyAction={() => void loadBench()}
            />
            {argoDatasets.length === 0 ? (
              <div className="oc-empty">
                <OceanHorizonMotif />
                <h4>{t('argo.emptyTitle', undefined, locale)}</h4>
                <p>{t('argo.emptyDesc', undefined, locale)}</p>
                <div className="ocean-row" style={{ marginTop: 4 }}>
                  <button type="button" className="ocean-btn ocean-btn-primary" onClick={() => void loadBench()}><Play size={12} /> {t('argo.loadBenchSuite', undefined, locale)}</button>
                  <button type="button" className="ocean-btn" onClick={() => patchStudio({ activeTab: 'data' })}><BuoyIcon size={12} /> {t('argo.discoverBtn', undefined, locale)}</button>
                </div>
              </div>
            ) : (
              <>
                <div className="oc-chip-group">
                  {(['deboyer', 'shallow', 'canonical'] as const).map(sid => (
                    <button key={sid} type="button" className={`oc-chip ${argoScheme === sid ? 'is-on' : ''}`} onClick={() => applyArgoScheme(sid)}>
                      {t(sid === 'deboyer' ? 'argo.schemeDeBoyer' : sid === 'shallow' ? 'argo.schemeShallow' : 'argo.schemeThermocline', undefined, locale)}
                    </button>
                  ))}
                </div>
                {argoTargetDs?.header?.has_argo_raw && (
                  <div className="ocean-warning-box">
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                      <input type="checkbox" checked={allowRawArgo} onChange={e => setAllowRawArgo(e.target.checked)} />
                      {t('argo.allowRawLabel', undefined, locale)}
                    </label>
                  </div>
                )}
                <div className="ocean-row" style={{ justifyContent: 'space-between' }}>
                  {(() => {
                    const maxProfs = argoTargetDs?.header?.dimensions?.N_PROF ?? argoRes?.summary?.profile_count ?? 1;
                    const maxIdx = typeof maxProfs === 'number' && maxProfs > 0 ? maxProfs - 1 : null;
                    const safeIdx = maxIdx !== null ? Math.min(argoIdx, maxIdx) : argoIdx;
                    return (
                      <div className="oc-stepper">
                        <button type="button" disabled={safeIdx <= 0} onClick={() => setArgoIdx(i => Math.max(0, i - 1))} aria-label="Decrease profile"><Minus size={11} /></button>
                        <span>#{safeIdx}{maxProfs ? ` / ${maxProfs}` : ''}</span>
                        <button type="button" disabled={maxIdx !== null && safeIdx >= maxIdx} onClick={() => setArgoIdx(i => (maxIdx !== null ? Math.min(maxIdx, i + 1) : i + 1))} aria-label="Increase profile"><Plus size={11} /></button>
                      </div>
                    );
                  })()}
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-primary"
                    disabled={!argoTargetDs || (argoRawOnly && !allowRawArgo) || Boolean(state.busyAction)}
                    onClick={runArgoNow}
                  >
                    {t('v5.analysis.ctaArgo', undefined, locale)}
                  </button>
                </div>
                {argoDirty && (
                  <div className="oc-dirty-bar" role="status">
                    <span>{t('hci.dirtyArgo', undefined, locale)}</span>
                    <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-primary" disabled={Boolean(state.busyAction)} onClick={runArgoNow}>
                      {t('hci.recomputeNow', undefined, locale)}
                    </button>
                  </div>
                )}
                {argoRes?.summary && (
                  <>
                    <div className="ocean-row" style={{ justifyContent: 'space-between' }}>
                      <div className="ocean-segmented">
                        <button type="button" aria-pressed={!showTsFigure} onClick={() => setShowTsFigure(false)}>{t('argo.panel4', undefined, locale)}</button>
                        <button type="button" aria-pressed={showTsFigure} onClick={() => setShowTsFigure(true)}>{t('argo.tsDiagram', undefined, locale)}</button>
                      </div>
                      <button type="button" className="ocean-btn ocean-btn-sm" onClick={() => void askAgent(t('prompt.argoInterpret', { file: activeTargetLabel || 'argo.nc', lat: argoRes.summary.lat, lon: argoRes.summary.lon, mld, ild, blt: argoRes.summary.blt_m ?? '—', thermocline: argoRes.summary.thermocline_m, ohc: argoRes.summary.ohc_0_300m_gj_m2 ?? '—' }, locale))}>
                        <MessageSquare size={12} /> {t('argo.interpretBtn', undefined, locale)}
                      </button>
                    </div>
                    <MetricStrip
                      items={[
                        { label: t('argo.kpi.mld', undefined, locale), value: mld, unit: 'm' },
                        { label: t('argo.kpi.ild', undefined, locale), value: ild, unit: 'm' },
                        { label: t('argo.kpi.blt', undefined, locale), value: argoRes.summary.blt_m ?? '—', unit: 'm' },
                        { label: t('argo.kpi.thermocline', undefined, locale), value: argoRes.summary.thermocline_m, unit: 'm' },
                        { label: t('argo.kpi.ohc', undefined, locale), value: argoRes.summary.ohc_0_300m_gj_m2 ?? t('argo.kpi.tooShallow', undefined, locale), unit: argoRes.summary.ohc_0_300m_gj_m2 !== null ? 'GJ m⁻²' : '' },
                      ]}
                    />
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* 3. Marine Heatwaves, Hypoxia & SST Anomaly */}
      {lens === 'extremes' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title"><Flame size={14} /> <span className="oc-heading-mark">{t('ext.title', undefined, locale)}</span></span>
            {extremesDatasets.length > 0 && <span className="ocean-pill ocean-pill-sun">{extremesDatasets.length}</span>}
          </div>
          <div className="oc-card-b">
            <DatasetPicker
              label={t('ds.picker.extremesLabel', undefined, locale)}
              scope="analysis_extremes"
              datasets={state.datasets}
              selectedPath={extremesTargetDs?.path || ''}
              onSelect={p => void selectScopedDataset('extremes', p)}
              emptyActionLabel={t('ds.picker.loadBench', undefined, locale)}
              onEmptyAction={() => void loadBench()}
            />
            {extremesDatasets.length === 0 ? (
              <div className="oc-empty">
                <OceanHorizonMotif />
                <h4>{t('ext.emptyTitle', undefined, locale)}</h4>
                <p>{t('ext.emptyDesc', undefined, locale)}</p>
                <div className="ocean-row" style={{ marginTop: 4 }}>
                  <button type="button" className="ocean-btn ocean-btn-primary" onClick={() => void loadBench()}><Play size={12} /> {t('atlas.loadBenchmark', undefined, locale)}</button>
                </div>
              </div>
            ) : (
              <>
                <div className="oc-tile-grid">
                  {(
                    [
                      ['mhw', t('ext.modeMhw', undefined, locale), t('ext.modeMhwMeta', undefined, locale), 'tone-peach'],
                      ['mcs', t('ext.modeMcs', undefined, locale), t('ext.modeMcsMeta', undefined, locale), ''],
                      ['hypoxia', t('ext.modeHypoxia', undefined, locale), t('ext.modeHypoxiaMeta', undefined, locale), 'tone-lilac'],
                      ['sst_anomaly', t('ext.modeAnomaly', undefined, locale), t('ext.modeAnomalyMeta', undefined, locale), 'tone-sun'],
                    ] as const
                  ).map(([mId, mTitle, mDesc, tone]) => (
                    <button key={mId} type="button" className={`oc-mode-tile ${tone} ${eventMode === mId ? 'is-on' : ''}`} onClick={() => setEventMode(mId)}>
                      <div className="oc-mode-tile-top"><span>{mTitle}</span></div>
                      <span className="oc-mode-tile-sub">{mDesc}</span>
                    </button>
                  ))}
                </div>
                <div className="oc-chip-group">
                  {extremesVars.map((v: any) => (
                    <button key={v.name} type="button" className={`oc-chip ${eventVar === v.name ? 'is-on' : ''}`} onClick={() => setEventVar(v.name)}>
                      <span className="ocean-mono">{v.name}</span>
                    </button>
                  ))}
                  {eventMode === 'sst_anomaly' && [1.2, 1.5, 2.0].map(s => (
                    <button key={s} type="button" className={`oc-chip ${sigmaThresh === s ? 'is-on tone-sun' : ''}`} onClick={() => setSigmaThresh(s)}>±{s} σ</button>
                  ))}
                </div>
                <div className="ocean-row">
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-primary"
                    disabled={!extremesTargetDs || !eventVar || Boolean(state.busyAction)}
                    onClick={runExtremesNow}
                  >
                    {t('v5.analysis.ctaExtremes', undefined, locale)}
                  </button>
                  {eventsRes?.summary && (
                    <button
                      type="button"
                      className="ocean-btn ocean-btn-sm"
                      onClick={() => void askAgent(t('prompt.extDrivers', {
                        file: activeTargetLabel || 'series.nc',
                        mode: String(eventsRes.summary.mode || eventMode).toUpperCase(),
                        years: eventsRes.summary.baseline_years ?? '—',
                        count: eventsRes.summary.event_count ?? ((eventsRes.summary.warm_event_count ?? 0) + (eventsRes.summary.cold_event_count ?? 0)),
                        peak: eventsRes.summary.max_intensity_c ?? eventsRes.summary.max_warm_anomaly_c ?? 0,
                      }, locale))}
                    >
                      <MessageSquare size={11} /> {t('hist.eventsDiscuss', undefined, locale)}
                    </button>
                  )}
                </div>
                {extremesDirty && (
                  <div className="oc-dirty-bar" role="status">
                    <span>{t('hci.dirtyExtremes', undefined, locale)}</span>
                    <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-primary" disabled={Boolean(state.busyAction)} onClick={runExtremesNow}>
                      {t('hci.recomputeNow', undefined, locale)}
                    </button>
                  </div>
                )}
                {eventsRes?.summary && (
                  <>
                    <MetricStrip
                      items={eventsRes.summary.mode === 'sst_anomaly'
                        ? [
                            { label: t('ext.kpi.warmEvents', undefined, locale), value: eventsRes.summary.warm_event_count ?? 0 },
                            { label: t('ext.kpi.coldEvents', undefined, locale), value: eventsRes.summary.cold_event_count ?? 0 },
                            { label: t('ext.kpi.warmPeak', undefined, locale), value: `+${eventsRes.summary.max_warm_anomaly_c ?? 0}`, unit: '°C' },
                            { label: t('ext.kpi.coldPeak', undefined, locale), value: eventsRes.summary.max_cold_anomaly_c ?? 0, unit: '°C' },
                          ]
                        : eventsRes.summary.mode === 'hypoxia' ? [
                            { label: t('ext.kpi.events'), value: eventsRes.summary.event_count },
                            { label: t('live.minimum'), value: eventsRes.summary.min_observed, unit: formatUnits(eventsRes.summary.units) },
                            { label: t('live.threshold'), value: eventsRes.summary.threshold, unit: formatUnits(eventsRes.summary.units) },
                            { label: t('live.duration'), value: eventsRes.summary.max_duration_days, unit: 'd' },
                          ] : [
                            { label: t('ext.kpi.events', undefined, locale), value: eventsRes.summary.event_count },
                            { label: t('ext.kpi.peak', undefined, locale), value: eventsRes.summary.max_intensity_c ?? 0, unit: '°C' },
                            { label: t('live.duration'), value: eventsRes.summary.max_duration_days ?? 0, unit: 'd' },
                            { label: t('ext.kpi.baseline', undefined, locale), value: eventsRes.summary.baseline_years ?? '—', unit: 'yr' },
                          ]}
                    />
                    <div className="oc-scope-strip ocean-mono">
                      {eventsRes.summary.record_start && eventsRes.summary.record_end && (
                        <span>{t('hci.evtRecordSpan', { start: eventsRes.summary.record_start, end: eventsRes.summary.record_end }, locale)}</span>
                      )}
                      {eventsRes.summary.baseline_start_used && eventsRes.summary.baseline_end_used && (
                        <span>{t('hci.evtBaselineSpan', { start: eventsRes.summary.baseline_start_used, end: eventsRes.summary.baseline_end_used }, locale)}</span>
                      )}
                      {eventsRes.summary.plot_window_start && eventsRes.summary.plot_window_event_count != null && (
                        <span>{t('hci.evtWindowNote', { start: eventsRes.summary.plot_window_start, end: eventsRes.summary.plot_window_end, n: eventsRes.summary.plot_window_event_count }, locale)}</span>
                      )}
                    </div>
                    {Array.isArray(eventsRes.summary.events) && eventsRes.summary.events.length > 0 && (
                      <div className="oc-events-wrap">
                        <div className="ocean-row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                          <span className="oc-chip-label" style={{ margin: 0 }}>{t('hci.evtTableTitle', { n: eventsRes.summary.events.length }, locale)}</span>
                          <button
                            type="button"
                            className="ocean-btn ocean-btn-sm ocean-btn-ghost"
                            onClick={() => {
                              const evList = eventsRes.summary.events as any[];
                              const header = 'start,end,peak_or_type,duration_days,intensity_or_value,category_or_severity';
                              const rows = evList.map(ev => [
                                ev.start || '',
                                ev.end || '',
                                ev.peak_date || ev.polarity || '',
                                ev.duration_days ?? '',
                                ev.intensity_max_c ?? ev.peak_anomaly_c ?? ev.min_value ?? ev.peak_value ?? '',
                                String(ev.category || ev.severity || '').replace(/,/g, ';'),
                              ].join(','));
                              const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = `ocean-events-${eventsRes.summary.mode || 'mhw'}.csv`;
                              a.click();
                              setTimeout(() => URL.revokeObjectURL(url), 1000);
                            }}
                          >
                            <Download size={11} /> CSV
                          </button>
                        </div>
                        <div className="ocean-table-wrap oc-events-table">
                          <table className="ocean-table">
                            <thead>
                              <tr>
                                <th>{t('ext.colStart', undefined, locale)}</th>
                                <th>{t('ext.colEnd', undefined, locale)}</th>
                                <th>{t('ext.colDays', undefined, locale)}</th>
                                <th>{t('ext.colSeverity', undefined, locale)}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {(eventsRes.summary.events as any[]).map((ev, idx) => (
                                <tr key={`${ev.start}-${idx}`}>
                                  <td className="ocean-mono">{ev.start}</td>
                                  <td className="ocean-mono">{ev.end}</td>
                                  <td className="ocean-mono">{ev.duration_days}</td>
                                  <td>
                                    <span className="ocean-mono">
                                      {ev.intensity_max_c ?? ev.peak_anomaly_c ?? ev.min_value ?? ev.peak_value ?? '—'}
                                    </span>
                                    {(ev.category || ev.severity) && (
                                      <span className="ocean-muted" style={{ marginLeft: 5, fontSize: 10.5 }}>
                                        {ev.category || ev.severity}
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Saved Analysis Records & Agent Handoff */}
      <AnalysisHistoryCard
        runs={state.runs}
        pinnedRunIds={state.pinnedRunIds}
        lens={lens}
        onAskAgent={askAboutAnalysisRun}
        onSynthesize={synthesizeAnalysisRuns}
      />

      {/* Offloaded Specialist Skills Pointer */}
      <div className="ocean-row" style={{ justifyContent: 'space-between', padding: '0 4px' }}>
        <span className="ocean-muted" style={{ fontSize: 11 }}>{t('v5.analysis.skillHint', undefined, locale)}</span>
        <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-ghost" onClick={() => patchStudio({ activeTab: 'research' })}>
          <Sparkles size={11} /> {t('v5.tab.research', undefined, locale)} →
        </button>
      </div>
    </div>
  );
}
