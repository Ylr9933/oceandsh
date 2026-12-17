import { FormEvent, useEffect, useMemo, useState } from 'react';
import { BarChart3, Compass, Download, Filter, Globe, MessageSquare, Search } from 'lucide-react';
import { sendToAgent } from '../api/client';
import { MetricStrip } from '../components/MetricStrip';
import { OceanSelect, OceanSelectOption } from '../components/OceanSelect';
import { formatHeaderBadge, formatVarCountChip, t, useLocale } from '../i18n';
import { executeStudioAction, patchStudio, selectActiveDataset, showToast, StudioState } from '../state/studioStore';
import {
  formatCalendar,
  formatGeometry,
  formatUnits,
  formatVerticalKind,
} from '../utils/formatters';

interface DataQcViewProps {
  state: StudioState;
  ctx: any;
}

export function DataQcView({ state, ctx }: DataQcViewProps) {
  const locale = useLocale();
  const [subMode, setSubMode] = useState<'inspect' | 'acquire'>('inspect');

  // Acquisition state — clean placeholders instead of hardcoded demo values
  const [erddapDataset, setErddapDataset] = useState<'noaa_oisst_v21' | 'noaa_ersst_v5'>('noaa_oisst_v21');
  const [erddapVar, setErddapVar] = useState('sst');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [erddapQuery, setErddapQuery] = useState('');
  const [argoDac, setArgoDac] = useState('');
  const [argoWmo, setArgoWmo] = useState('');
  const [argoCycle, setArgoCycle] = useState('');
  const [argoMode, setArgoMode] = useState<'D' | 'R' | 'A'>('D');

  // Summary & subset state
  const [summaryVar, setSummaryVar] = useState('');
  const [subsetStart, setSubsetStart] = useState('');
  const [subsetEnd, setSubsetEnd] = useState('');

  const meta = state.inspectMeta?.metadata;
  const vars: any[] = meta?.variables || [];
  const numericVars = vars.filter(v => !String(v.name).toUpperCase().endsWith('_QC'));
  const selectedSummaryVar = summaryVar || numericVars[0]?.name || '';
  const sumRes = state.lastResults.summary;
  const erddapSearchRes = state.lastResults.erddap_search;
  const varSig = numericVars.map(v => v.name).join(',');
  const activeFileName = state.activePath?.split(/[\\/]/).pop() || '';

  useEffect(() => {
    if (numericVars.length === 0) return;
    if (!summaryVar || !numericVars.some(v => v.name === summaryVar)) {
      setSummaryVar(numericVars[0].name);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.activePath, varSig]);

  const datasetOptions: OceanSelectOption[] = useMemo(() => (
    state.datasets.map(d => {
      const varCount = d.header?.variables?.length ?? 0;
      return {
        value: d.path,
        label: d.name,
        meta: `${formatHeaderBadge(d.header, d.kind, locale)} · ${(d.bytes / 1024).toFixed(1)} KB`,
        badge: varCount > 0 ? formatVarCountChip(varCount, locale) : undefined,
        badgeTone: d.header?.kind === 'argo' ? 'ok' : d.header?.kind === 'hindcast' ? 'accent' : 'muted',
      };
    })
  ), [state.datasets, locale]);

  const summaryVarOptions: OceanSelectOption[] = useMemo(() => (
    numericVars.map(v => ({
      value: v.name,
      label: v.name,
      meta: `${(v.dims || []).join(' × ')}${v.units ? ` · ${formatUnits(v.units)}` : ''}`,
    }))
  ), [numericVars]);

  const erddapVarOptions: OceanSelectOption[] = useMemo(() => {
    const varsForDs = erddapDataset === 'noaa_oisst_v21'
      ? [
          { value: 'sst', label: 'sst', meta: t('data.var.sstDaily', undefined, locale) },
          { value: 'anom', label: 'anom', meta: t('data.var.anom', undefined, locale) },
          { value: 'err', label: 'err', meta: t('data.var.err', undefined, locale) },
          { value: 'ice', label: 'ice', meta: t('data.var.ice', undefined, locale) },
        ]
      : [
          { value: 'sst', label: 'sst', meta: t('data.var.sstMonthly', undefined, locale) },
          { value: 'ssta', label: 'ssta', meta: t('data.var.ssta', undefined, locale) },
        ];
    return varsForDs;
  }, [erddapDataset, locale]);

  async function askAgent(prompt: string) {
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? t('toast.askedAgent', undefined, locale) : res.ok ? t('toast.stagedPrompt', undefined, locale) : (res.error || t('toast.noSession', undefined, locale)));
  }

  function handleErddapSearch(ev: FormEvent) {
    ev.preventDefault();
    if (state.busyAction) return;
    const q = erddapQuery.trim();
    if (!q) {
      showToast(t('data.toastNeedErddap', undefined, locale));
      return;
    }
    void executeStudioAction('erddap_search', { query: q, limit: 8 });
  }

  function handleManualFloatFetch() {
    const wmo = argoWmo.trim();
    if (!wmo) {
      showToast(t('data.toastNeedWmo', undefined, locale));
      return;
    }
    void executeStudioAction('float', {
      dac: argoDac.trim() || 'coriolis',
      wmo,
      cycle: Number(argoCycle.trim()) || 1,
      mode: argoMode,
    })
      .then(r => (r?.artifacts?.dataset_nc ? executeStudioAction('argo', { path: r.artifacts.dataset_nc }) : null))
      .then(a => {
        if (!a) return;
        patchStudio({ activeTab: 'analysis', activeSubLab: 'argo' });
        showToast(t('data.toastArgoFetched', undefined, locale));
      });
  }

  const sb = meta?.spatial_bounds;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="ocean-segmented" role="group" aria-label={t('data.modeAria', undefined, locale)}>
        <button type="button" aria-pressed={subMode === 'inspect'} onClick={() => setSubMode('inspect')}>
          {t('data.tabSchema', undefined, locale)}
        </button>
        <button type="button" aria-pressed={subMode === 'acquire'} onClick={() => setSubMode('acquire')}>
          {t('data.tabAcquire', undefined, locale)}
        </button>
      </div>

      {subMode === 'inspect' && (
        <>
          {state.datasets.length === 0 ? (
            <div className="oc-empty">
              <h4>{t('data.emptyTitle', undefined, locale)}</h4>
              <p>{t('data.emptyDesc', undefined, locale)}</p>
              <button
                type="button"
                className="ocean-btn ocean-btn-primary"
                onClick={() => setSubMode('acquire')}
              >
                <Globe size={12} /> {t('data.openAcquire', undefined, locale)}
              </button>
            </div>
          ) : (
            <>
              <div className="ocean-row">
                <div className="ocean-field">
                  <label htmlFor="oceandsh-active-ds">{t('data.activeDataset', undefined, locale)}</label>
                  <OceanSelect
                    id="oceandsh-active-ds"
                    value={state.activePath}
                    options={datasetOptions}
                    placeholder={t('data.selectPlaceholder', undefined, locale)}
                    aria-label={t('data.activeDataset', undefined, locale)}
                    onValueChange={p => void selectActiveDataset(p)}
                  />
                </div>
              </div>

              {!meta ? (
                <div className="oc-empty">
                  <h4>{t('data.selectHintTitle', undefined, locale)}</h4>
                  <p>{t('data.selectHintDesc', undefined, locale)}</p>
                </div>
              ) : (
                <>
                  <MetricStrip
                    items={[
                      { label: t('data.kpi.gridType', undefined, locale), value: formatGeometry(meta.grid_geometry, locale) },
                      { label: t('data.kpi.verticalAxis', undefined, locale), value: formatVerticalKind(meta.vertical_coordinate?.kind, locale) },
                      { label: t('data.kpi.calendar', undefined, locale), value: formatCalendar(meta.calendar, locale) },
                      { label: t('data.kpi.variables', undefined, locale), value: vars.length },
                    ]}
                  />

                  <div className="oc-card">
                    <div className="oc-card-h">
                      <span>{t('data.schemaTitle', undefined, locale)}</span>
                      <span className="oc-card-h-sub ocean-mono">{t('data.dimsCount', { n: Object.keys(meta.dimensions || {}).length }, locale)}</span>
                    </div>
                    <div className="oc-card-b">
                      <dl className="oc-kv">
                        <dt>{t('data.dimLabel', undefined, locale)}</dt>
                        <dd className="ocean-mono">
                          {Object.entries(meta.dimensions || {}).map(([k, v]) => `${k}=${v}`).join(' · ') || '—'}
                        </dd>
                        <dt>{t('data.domainLabel', undefined, locale)}</dt>
                        <dd className="ocean-mono">
                          {sb ? `[${sb.west.toFixed(2)}, ${sb.south.toFixed(2)}, ${sb.east.toFixed(2)}, ${sb.north.toFixed(2)}]` : '—'}
                        </dd>
                        <dt>{t('data.vertLabel', undefined, locale)}</dt>
                        <dd>
                          {formatVerticalKind(meta.vertical_coordinate?.kind, locale)}
                          {meta.vertical_coordinate?.name ? ` (${meta.vertical_coordinate.name})` : ''}
                        </dd>
                        <dt>{t('data.calLabel', undefined, locale)}</dt>
                        <dd>{formatCalendar(meta.calendar, locale)}</dd>
                      </dl>
                    </div>
                  </div>

                  {state.inspectMeta?.warnings?.length > 0 && (
                    <div className="ocean-warning-box">
                      {state.inspectMeta.warnings.map((w: string) => <div key={w}>{t('data.advisoryPrefix', { msg: w }, locale)}</div>)}
                    </div>
                  )}

                  <div className="oc-card">
                    <div className="oc-card-h">
                      <span>{t('data.varInventoryTitle', undefined, locale)}</span>
                      <span className="oc-card-h-sub ocean-mono">{t('data.varCountLabel', { n: vars.length }, locale)}</span>
                    </div>
                    <div style={{ overflowX: 'auto' }}>
                      <table className="ocean-table">
                        <thead>
                          <tr>
                            <th>{t('data.colVariable', undefined, locale)}</th>
                            <th>{t('data.colDims', undefined, locale)}</th>
                            <th>{t('data.colUnits', undefined, locale)}</th>
                            <th>{t('data.colRange', undefined, locale)}</th>
                            <th>{t('data.colMissing', undefined, locale)}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {vars.map(v => (
                            <tr key={v.name}>
                              <td>
                                <strong className="ocean-mono">{v.name}</strong>
                                <div className="ocean-muted" style={{ fontSize: 11 }}>{v.meaning}</div>
                              </td>
                              <td className="ocean-mono">{(v.dims || []).join(', ')}</td>
                              <td>
                                {v.units ? <span className="ocean-pill">{formatUnits(v.units)}</span> : <span className="ocean-pill ocean-pill-warn">{t('data.unspecified', undefined, locale)}</span>}
                              </td>
                              <td className="ocean-mono">
                                {v.min !== null && v.max !== null ? `${Number(v.min).toFixed(2)} .. ${Number(v.max).toFixed(2)}` : '—'}
                              </td>
                              <td>
                                <span className={`ocean-pill ${v.missing_count > 0 ? 'ocean-pill-warn' : 'ocean-pill-ok'}`}>
                                  {v.missing_count} ({v.missing_pct}%)
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="oc-card">
                    <div className="oc-card-h">
                      <span className="ocean-card-title"><BarChart3 size={14} /> {t('data.summaryTitle', undefined, locale)}</span>
                      <div className="ocean-row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                        <div style={{ minWidth: 140 }}>
                          <OceanSelect
                            compact
                            searchable={false}
                            value={selectedSummaryVar}
                            options={summaryVarOptions}
                            placeholder={t('data.varPlaceholder', undefined, locale)}
                            aria-label={t('data.variable', undefined, locale)}
                            onValueChange={v => setSummaryVar(v)}
                          />
                        </div>
                        <button
                          type="button"
                          className="ocean-btn ocean-btn-primary ocean-btn-sm"
                          disabled={!state.activePath || !selectedSummaryVar || Boolean(state.busyAction)}
                          onClick={() => void executeStudioAction('summary', { path: state.activePath, variable: selectedSummaryVar })}
                        >
                          {t('data.computeStats', undefined, locale)}
                        </button>
                      </div>
                    </div>
                    <div className="oc-card-b">
                      {sumRes?.summary ? (
                        <>
                          <MetricStrip
                            items={[
                              { label: t('data.kpi.weightedMean', undefined, locale), value: Number(sumRes.summary.mean).toFixed(3), unit: formatUnits(sumRes.summary.units) },
                              { label: t('data.kpi.stdDev', undefined, locale), value: Number(sumRes.summary.std).toFixed(3), unit: formatUnits(sumRes.summary.units) },
                              { label: t('data.kpi.median', undefined, locale), value: Number(sumRes.summary.median).toFixed(3), unit: formatUnits(sumRes.summary.units) },
                              { label: t('data.kpi.p5p95', undefined, locale), value: `${Number(sumRes.summary.p05).toFixed(2)} .. ${Number(sumRes.summary.p95).toFixed(2)}` },
                              { label: t('data.kpi.weighting', undefined, locale), value: sumRes.summary.weight_mode || 'cos(lat)' },
                              { label: t('data.kpi.missingCells', undefined, locale), value: `${sumRes.summary.missing_cells} (${sumRes.summary.missing_pct}%)` },
                            ]}
                          />
                          {sumRes.summary.trend && (
                            <div className="ocean-muted" style={{ fontSize: 12 }}>
                              {t('data.linearTrend', undefined, locale)} <strong>{sumRes.summary.trend.slope_per_step}</strong> {t('data.perStep', undefined, locale)} (p = {sumRes.summary.trend.p_value}, R² = {sumRes.summary.trend.r_squared})
                            </div>
                          )}
                          <div className="ocean-row">
                            <button
                              type="button"
                              className="ocean-btn ocean-btn-sm"
                              onClick={() => void askAgent(
                                t('prompt.dataSummary', {
                                  file: activeFileName,
                                  variable: sumRes.summary.variable,
                                  mean: sumRes.summary.mean,
                                  std: sumRes.summary.std,
                                  p05: sumRes.summary.p05,
                                  p95: sumRes.summary.p95,
                                  missing: sumRes.summary.missing_cells,
                                }, locale),
                              )}
                            >
                              <MessageSquare size={12} /> {t('data.discussAgent', undefined, locale)}
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="ocean-muted">{t('data.summaryEmpty', undefined, locale)}</div>
                      )}
                    </div>
                  </div>

                  {meta.grid_geometry === 'rectilinear_1d' && (
                    <div className="oc-card">
                      <div className="oc-card-h">
                        <span className="ocean-card-title"><Filter size={14} /> {t('data.subsetTitle', undefined, locale)}</span>
                        <span className="ocean-pill ocean-mono">ROI [{state.bbox.join(', ')}]</span>
                      </div>
                      <div className="oc-card-b">
                        <div className="ocean-row-end">
                          <div className="ocean-field">
                            <label>{t('data.startDateOpt', undefined, locale)}</label>
                            <input type="text" className="ocean-input ocean-mono" value={subsetStart} onChange={e => setSubsetStart(e.target.value)} placeholder="YYYY-MM-DD" />
                          </div>
                          <div className="ocean-field">
                            <label>{t('data.endDateOpt', undefined, locale)}</label>
                            <input type="text" className="ocean-input ocean-mono" value={subsetEnd} onChange={e => setSubsetEnd(e.target.value)} placeholder="YYYY-MM-DD" />
                          </div>
                          <button
                            type="button"
                            className="ocean-btn ocean-btn-primary"
                            disabled={Boolean(state.busyAction)}
                            onClick={() => void executeStudioAction('subset', {
                              path: state.activePath,
                              bbox: state.bbox,
                              ...(subsetStart && subsetEnd ? { start: subsetStart, end: subsetEnd } : {}),
                            }).then(r => { if (r) showToast(t('data.toastSubsetSaved', undefined, locale)); })}
                          >
                            {t('data.saveSubset', undefined, locale)}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}

      {subMode === 'acquire' && (
        <>
          <div className="oc-card">
            <div className="oc-card-h">
              <span className="ocean-card-title"><Globe size={14} /> {t('data.noaaTitle', undefined, locale)}</span>
              <span className="ocean-pill ocean-mono">ROI [{state.bbox.join(', ')}]</span>
            </div>
            <div className="oc-card-b">
              <div className="ocean-row">
                <div className="ocean-field">
                  <label>{t('data.product', undefined, locale)}</label>
                  <OceanSelect
                    searchable={false}
                    value={erddapDataset}
                    aria-label={t('data.product', undefined, locale)}
                    options={[
                      { value: 'noaa_oisst_v21', label: 'NOAA OISST v2.1', meta: t('data.oisstMeta', undefined, locale) },
                      { value: 'noaa_ersst_v5', label: 'NOAA ERSST v5', meta: t('data.ersstMeta', undefined, locale) },
                    ]}
                    onValueChange={val => {
                      const ds = val as 'noaa_oisst_v21' | 'noaa_ersst_v5';
                      setErddapDataset(ds);
                      setErddapVar('sst');
                    }}
                  />
                </div>
                <div className="ocean-field">
                  <label>{t('data.variable', undefined, locale)}</label>
                  <OceanSelect
                    searchable={false}
                    value={erddapVar}
                    aria-label={t('data.variable', undefined, locale)}
                    options={erddapVarOptions}
                    onValueChange={v => setErddapVar(v)}
                  />
                </div>
              </div>
              <div className="ocean-row-end">
                <div className="ocean-field">
                  <label>{t('data.startDate', undefined, locale)}</label>
                  <input type="text" className="ocean-input ocean-mono" value={startDate} onChange={e => setStartDate(e.target.value)} placeholder="YYYY-MM-DD" />
                </div>
                <div className="ocean-field">
                  <label>{t('data.endDate', undefined, locale)}</label>
                  <input type="text" className="ocean-input ocean-mono" value={endDate} onChange={e => setEndDate(e.target.value)} placeholder="YYYY-MM-DD" />
                </div>
                <button
                  type="button"
                  className="ocean-btn ocean-btn-primary"
                  disabled={Boolean(state.busyAction)}
                  onClick={() => {
                    if (!startDate || !endDate) {
                      showToast(t('data.toastNeedDates', undefined, locale));
                      return;
                    }
                    void executeStudioAction('download', {
                      dataset: erddapDataset,
                      variable: erddapVar,
                      bbox: state.bbox,
                      start: startDate,
                      end: endDate,
                    })
                      .then(r => (r?.artifacts?.dataset_nc ? selectActiveDataset(r.artifacts.dataset_nc) : null))
                      .then(ins => { if (ins) showToast(t('data.toastDownloaded', undefined, locale)); });
                  }}
                >
                  <Download size={13} /> {t('data.download', undefined, locale)}
                </button>
              </div>
            </div>
          </div>

          <div className="oc-card">
            <div className="oc-card-h">
              <span className="ocean-card-title"><Compass size={14} /> {t('data.argoTitle', undefined, locale)}</span>
              <button
                type="button"
                className="ocean-btn ocean-btn-sm"
                disabled={Boolean(state.busyAction)}
                onClick={() => void executeStudioAction('float_search', { bbox: state.bbox, limit: 8 }).then(r => {
                  if (r) showToast(t('data.toastFloatsFound', { n: r.floats?.length || 0 }, locale));
                })}
              >
                {t('data.discoverFloats', undefined, locale)}
              </button>
            </div>
            <div className="oc-card-b">
              {state.discoveredFloats.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {state.discoveredFloats.slice(0, 5).map(fl => (
                    <div
                      key={`${fl.dac}-${fl.wmo}-${fl.cycle}`}
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 9px', borderRadius: 6, border: '1px solid var(--oc-border)', background: 'var(--oc-surface-alt)' }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <strong className="ocean-mono" style={{ fontSize: 12 }}>WMO {fl.wmo}</strong>{' '}
                        <span className="ocean-muted" style={{ fontSize: 11.5 }}>
                          ({fl.dac}, #{fl.cycle}) · {fl.lat.toFixed(2)}°, {fl.lon.toFixed(2)}°
                        </span>
                      </div>
                      <button
                        type="button"
                        className="ocean-btn ocean-btn-sm ocean-btn-primary"
                        disabled={Boolean(state.busyAction)}
                        onClick={() => void executeStudioAction('float', { dac: fl.dac, wmo: fl.wmo, cycle: fl.cycle, mode: fl.mode })
                          .then(r => (r?.artifacts?.dataset_nc ? executeStudioAction('argo', { path: r.artifacts.dataset_nc }) : null))
                          .then(a => {
                            if (!a) return;
                            patchStudio({ activeTab: 'analysis', activeSubLab: 'argo' });
                            showToast(t('atlas.toastArgoAnalyzed', { wmo: fl.wmo, cycle: fl.cycle }, locale));
                          })}
                      >
                        {t('data.analyzeProfile', undefined, locale)}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="ocean-row-end">
                <div className="ocean-field">
                  <label>{t('data.dac', undefined, locale)}</label>
                  <input className="ocean-input" value={argoDac} onChange={e => setArgoDac(e.target.value)} placeholder="coriolis" />
                </div>
                <div className="ocean-field">
                  <label>{t('data.wmoId', undefined, locale)}</label>
                  <input className="ocean-input" value={argoWmo} onChange={e => setArgoWmo(e.target.value)} placeholder="6902746" />
                </div>
                <div className="ocean-field">
                  <label>{t('data.cycle', undefined, locale)}</label>
                  <input className="ocean-input" value={argoCycle} onChange={e => setArgoCycle(e.target.value)} placeholder="1" />
                </div>
                <div className="ocean-field">
                  <label>{t('data.mode', undefined, locale)}</label>
                  <OceanSelect
                    searchable={false}
                    value={argoMode}
                    aria-label={t('data.mode', undefined, locale)}
                    options={[
                      { value: 'D', label: t('data.modeDelayed', undefined, locale), meta: t('data.modeDelayedMeta', undefined, locale) },
                      { value: 'R', label: t('data.modeRealtime', undefined, locale), meta: t('data.modeRealtimeMeta', undefined, locale) },
                      { value: 'A', label: t('data.modeAdjusted', undefined, locale), meta: t('data.modeAdjustedMeta', undefined, locale) },
                    ]}
                    onValueChange={v => setArgoMode(v as 'D' | 'R' | 'A')}
                  />
                </div>
                <button
                  type="button"
                  className="ocean-btn ocean-btn-primary"
                  disabled={Boolean(state.busyAction)}
                  onClick={handleManualFloatFetch}
                >
                  <Download size={13} /> {t('data.fetchAnalyze', undefined, locale)}
                </button>
              </div>
            </div>
          </div>

          <div className="oc-card">
            <div className="oc-card-h">
              <span className="ocean-card-title"><Search size={14} /> {t('data.erddapTitle', undefined, locale)}</span>
            </div>
            <div className="oc-card-b">
              <form className="ocean-row" onSubmit={handleErddapSearch}>
                <div className="ocean-field">
                  <input
                    className="ocean-input"
                    value={erddapQuery}
                    onChange={e => setErddapQuery(e.target.value)}
                    placeholder={t('data.erddapPlaceholder', undefined, locale)}
                  />
                </div>
                <button type="submit" className="ocean-btn ocean-btn-primary" disabled={Boolean(state.busyAction)}>
                  {t('data.searchCatalog', undefined, locale)}
                </button>
              </form>
              {Array.isArray(erddapSearchRes?.results) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {erddapSearchRes.results.map((item: any) => (
                    <div
                      key={item.dataset_id}
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '7px 9px', borderRadius: 6, border: '1px solid var(--oc-border)', background: 'var(--oc-surface-alt)' }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 12 }}>{item.title}</div>
                        <div className="ocean-muted ocean-mono" style={{ fontSize: 11 }}>{item.dataset_id} · {item.institution}</div>
                      </div>
                      <button
                        type="button"
                        className="ocean-btn ocean-btn-sm"
                        onClick={() => void askAgent(
                          t('prompt.erddapUse', {
                            datasetId: item.dataset_id,
                            title: item.title,
                            bbox: state.bbox.join(', '),
                          }, locale),
                        )}
                      >
                        <MessageSquare size={11} /> {t('data.useWithAgent', undefined, locale)}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
