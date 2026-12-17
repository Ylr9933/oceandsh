import { FormEvent, useEffect, useMemo, useState } from 'react';
import { BarChart3, Download, Filter, Globe, LineChart, MessageSquare, Search, ShieldCheck } from 'lucide-react';
import { sendToAgent } from '../api/client';
import { BuoyIcon, FishIcon, OceanHorizonMotif } from '../components/Icons';
import { MetricStrip } from '../components/MetricStrip';
import { t, useLocale } from '../i18n';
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

type AcquireSource = 'noaa_oisst_v21' | 'noaa_ersst_v5' | 'argo' | 'erddap';

export function DataQcView({ state, ctx }: DataQcViewProps) {
  const locale = useLocale();
  const [subMode, setSubMode] = useState<'inspect' | 'acquire'>('inspect');

  // Visual source selector & quick presets (ZERO dropdowns, minimal inputs)
  const [acquireSource, setAcquireSource] = useState<AcquireSource>('noaa_oisst_v21');
  const [erddapVar, setErddapVar] = useState('sst');
  const [datePreset, setDatePreset] = useState<'may2024' | 'summer2024' | 'year2023' | 'recent30' | 'custom'>('may2024');
  const [startDate, setStartDate] = useState('2024-05-01');
  const [endDate, setEndDate] = useState('2024-05-15');

  const [erddapQuery, setErddapQuery] = useState('');
  const [showManualWmo, setShowManualWmo] = useState(false);
  const [argoDac, setArgoDac] = useState('coriolis');
  const [argoWmo, setArgoWmo] = useState('');
  const [argoCycle, setArgoCycle] = useState('1');
  const [argoMode, setArgoMode] = useState<'D' | 'R' | 'A'>('D');

  const [summaryVar, setSummaryVar] = useState('');
  const [subsetCustomDates, setSubsetCustomDates] = useState(false);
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

  const erddapVarChips = useMemo(() => {
    if (acquireSource === 'noaa_ersst_v5') {
      return [
        { value: 'sst', label: 'sst', meta: t('data.var.sstMonthly', undefined, locale) },
        { value: 'ssta', label: 'ssta', meta: t('data.var.ssta', undefined, locale) },
      ];
    }
    return [
      { value: 'sst', label: 'sst', meta: t('data.var.sstDaily', undefined, locale) },
      { value: 'anom', label: 'anom', meta: t('data.var.anom', undefined, locale) },
      { value: 'err', label: 'err', meta: t('data.var.err', undefined, locale) },
      { value: 'ice', label: 'ice', meta: t('data.var.ice', undefined, locale) },
    ];
  }, [acquireSource, locale]);

  function applyDatePreset(preset: 'may2024' | 'summer2024' | 'year2023' | 'recent30' | 'custom') {
    setDatePreset(preset);
    if (preset === 'may2024') {
      setStartDate('2024-05-01');
      setEndDate('2024-05-15');
    } else if (preset === 'summer2024') {
      setStartDate('2024-06-01');
      setEndDate('2024-08-31');
    } else if (preset === 'year2023') {
      setStartDate('2023-01-01');
      setEndDate('2023-12-31');
    } else if (preset === 'recent30') {
      const end = new Date();
      end.setDate(end.getDate() - 3);
      const start = new Date(end);
      start.setDate(start.getDate() - 30);
      setStartDate(start.toISOString().slice(0, 10));
      setEndDate(end.toISOString().slice(0, 10));
    }
  }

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
              <OceanHorizonMotif />
              <h4>{t('data.emptyTitle', undefined, locale)}</h4>
              <p>{t('data.emptyDesc', undefined, locale)}</p>
              <button type="button" className="ocean-btn ocean-btn-primary" onClick={() => setSubMode('acquire')}>
                <Globe size={12} /> {t('data.openAcquire', undefined, locale)}
              </button>
            </div>
          ) : !meta ? (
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
                  <span className="oc-heading-mark">{t('data.schemaTitle', undefined, locale)}</span>
                  <span className="ocean-pill ocean-pill-accent">{t('data.dimsCount', { n: Object.keys(meta.dimensions || {}).length }, locale)}</span>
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

              {/* Visual Variable Cards with 1-Click Stats / Plot / QC */}
              <div className="oc-card">
                <div className="oc-card-h">
                  <span className="ocean-card-title"><FishIcon size={14} /> <span className="oc-heading-mark">{t('data.varInventoryTitle', undefined, locale)}</span></span>
                  <span className="ocean-pill ocean-pill-sun">{t('data.varCountLabel', { n: vars.length }, locale)}</span>
                </div>
                <div className="oc-card-b">
                  <div className="oc-var-grid">
                    {vars.map(v => (
                      <div key={v.name} className="oc-var-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                          <strong className="ocean-mono" style={{ fontSize: 12.5 }}>{v.name}</strong>
                          <span className={`ocean-pill ${v.units ? 'ocean-pill-accent' : 'ocean-pill-warn'}`} style={{ height: 19, fontSize: 10 }}>
                            {v.units ? formatUnits(v.units) : t('data.unspecified', undefined, locale)}
                          </span>
                        </div>
                        <div className="ocean-muted" style={{ fontSize: 11, lineHeight: 1.35 }}>{v.meaning}</div>
                        <div className="ocean-row" style={{ gap: 5, fontSize: 10.5 }}>
                          <span className="oc-param" style={{ height: 20, fontSize: 10 }}>
                            {(v.dims || []).join('×') || 'scalar'}
                          </span>
                          <span className="oc-param" style={{ height: 20, fontSize: 10 }}>
                            {v.min !== null && v.max !== null ? `${Number(v.min).toFixed(1)}..${Number(v.max).toFixed(1)}` : '—'}
                          </span>
                          <span className={`ocean-pill ${v.missing_count > 0 ? 'ocean-pill-warn' : 'ocean-pill-ok'}`} style={{ height: 19, fontSize: 10 }}>
                            {v.missing_pct}%
                          </span>
                        </div>
                        <div className="ocean-row" style={{ gap: 4, paddingTop: 3 }}>
                          <button
                            type="button"
                            className="ocean-btn ocean-btn-sm"
                            disabled={!state.activePath || Boolean(state.busyAction)}
                            onClick={() => {
                              setSummaryVar(v.name);
                              void executeStudioAction('summary', { path: state.activePath, variable: v.name });
                            }}
                          >
                            <BarChart3 size={11} /> {t('data.varCardStats', undefined, locale)}
                          </button>
                          <button
                            type="button"
                            className="ocean-btn ocean-btn-sm"
                            onClick={() => {
                              patchStudio({ activeTab: 'analysis', activeSubLab: 'plots', activeVariable: v.name });
                              void executeStudioAction('plot', { path: state.activePath, kind: 'map', variable: v.name });
                            }}
                          >
                            <LineChart size={11} /> {t('data.varCardPlot', undefined, locale)}
                          </button>
                          <button
                            type="button"
                            className="ocean-btn ocean-btn-sm"
                            onClick={() => patchStudio({ activeTab: 'analysis', activeSubLab: 'quality', activeVariable: v.name })}
                          >
                            <ShieldCheck size={11} /> {t('data.varCardQc', undefined, locale)}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Area-Weighted Stats Card with Pill Selector */}
              <div className="oc-card">
                <div className="oc-card-h">
                  <span className="ocean-card-title"><BarChart3 size={14} /> <span className="oc-heading-mark">{t('data.summaryTitle', undefined, locale)}</span></span>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-primary ocean-btn-sm"
                    disabled={!state.activePath || !selectedSummaryVar || Boolean(state.busyAction)}
                    onClick={() => void executeStudioAction('summary', { path: state.activePath, variable: selectedSummaryVar })}
                  >
                    {t('data.computeStats', undefined, locale)}
                  </button>
                </div>
                <div className="oc-card-b">
                  <div className="oc-chip-group">
                    {numericVars.map(v => (
                      <button
                        key={v.name}
                        type="button"
                        className={`oc-chip ${selectedSummaryVar === v.name ? 'is-on' : ''}`}
                        onClick={() => setSummaryVar(v.name)}
                      >
                        <span className="ocean-mono">{v.name}</span>
                      </button>
                    ))}
                  </div>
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
                    <span className="ocean-pill ocean-pill-accent ocean-mono">ROI [{state.bbox.join(', ')}]</span>
                  </div>
                  <div className="oc-card-b">
                    <div className="ocean-row" style={{ justifyContent: 'space-between' }}>
                      <div className="oc-chip-group">
                        <button type="button" className={`oc-chip ${!subsetCustomDates ? 'is-on' : ''}`} onClick={() => setSubsetCustomDates(false)}>
                          {t('data.subsetAll', undefined, locale)}
                        </button>
                        <button type="button" className={`oc-chip ${subsetCustomDates ? 'is-on' : ''}`} onClick={() => setSubsetCustomDates(true)}>
                          {t('data.subsetCustom', undefined, locale)}
                        </button>
                      </div>
                      <button
                        type="button"
                        className="ocean-btn ocean-btn-primary"
                        disabled={Boolean(state.busyAction)}
                        onClick={() => void executeStudioAction('subset', {
                          path: state.activePath,
                          bbox: state.bbox,
                          ...(subsetCustomDates && subsetStart && subsetEnd ? { start: subsetStart, end: subsetEnd } : {}),
                        }).then(r => { if (r) showToast(t('data.toastSubsetSaved', undefined, locale)); })}
                      >
                        {t('data.saveSubset', undefined, locale)}
                      </button>
                    </div>
                    {subsetCustomDates && (
                      <div className="ocean-row">
                        <div className="ocean-field">
                          <label>{t('data.startDateOpt', undefined, locale)}</label>
                          <input type="text" className="ocean-input ocean-mono" value={subsetStart} onChange={e => setSubsetStart(e.target.value)} placeholder="YYYY-MM-DD" />
                        </div>
                        <div className="ocean-field">
                          <label>{t('data.endDateOpt', undefined, locale)}</label>
                          <input type="text" className="ocean-input ocean-mono" value={subsetEnd} onChange={e => setSubsetEnd(e.target.value)} placeholder="YYYY-MM-DD" />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      {subMode === 'acquire' && (
        <>
          {/* Source Selector Tile Grid */}
          <div className="oc-card">
            <div className="oc-card-h">
              <span className="ocean-card-title"><BuoyIcon size={14} /> <span className="oc-heading-mark">{t('data.sourcePickLabel', undefined, locale)}</span></span>
              <span className="ocean-pill ocean-pill-sun ocean-mono">ROI [{state.bbox.join(', ')}]</span>
            </div>
            <div className="oc-card-b">
              <div className="oc-tile-grid">
                <button
                  type="button"
                  className={`oc-mode-tile ${acquireSource === 'noaa_oisst_v21' ? 'is-on' : ''}`}
                  onClick={() => { setAcquireSource('noaa_oisst_v21'); setErddapVar('sst'); }}
                >
                  <div className="oc-mode-tile-top"><span>{t('data.sourceOisst', undefined, locale)}</span></div>
                  <span className="oc-mode-tile-sub">{t('data.oisstMeta', undefined, locale)}</span>
                </button>
                <button
                  type="button"
                  className={`oc-mode-tile tone-lilac ${acquireSource === 'noaa_ersst_v5' ? 'is-on' : ''}`}
                  onClick={() => { setAcquireSource('noaa_ersst_v5'); setErddapVar('sst'); }}
                >
                  <div className="oc-mode-tile-top"><span>{t('data.sourceErsst', undefined, locale)}</span></div>
                  <span className="oc-mode-tile-sub">{t('data.ersstMeta', undefined, locale)}</span>
                </button>
                <button
                  type="button"
                  className={`oc-mode-tile tone-mint ${acquireSource === 'argo' ? 'is-on' : ''}`}
                  onClick={() => setAcquireSource('argo')}
                >
                  <div className="oc-mode-tile-top"><span>{t('data.sourceArgo', undefined, locale)}</span></div>
                  <span className="oc-mode-tile-sub">{t('data.argoTitle', undefined, locale)}</span>
                </button>
                <button
                  type="button"
                  className={`oc-mode-tile tone-sun ${acquireSource === 'erddap' ? 'is-on' : ''}`}
                  onClick={() => setAcquireSource('erddap')}
                >
                  <div className="oc-mode-tile-top"><span>{t('data.sourceErddap', undefined, locale)}</span></div>
                  <span className="oc-mode-tile-sub">{t('data.erddapTitle', undefined, locale)}</span>
                </button>
              </div>
            </div>
          </div>

          {(acquireSource === 'noaa_oisst_v21' || acquireSource === 'noaa_ersst_v5') && (
            <div className="oc-card">
              <div className="oc-card-h">
                <span className="ocean-card-title"><Download size={14} /> {acquireSource === 'noaa_oisst_v21' ? 'NOAA OISST v2.1' : 'NOAA ERSST v5'}</span>
                <span className="ocean-pill ocean-pill-accent ocean-mono">{startDate} → {endDate}</span>
              </div>
              <div className="oc-card-b">
                <div>
                  <div className="oc-chip-label">{t('data.variable', undefined, locale)}</div>
                  <div className="oc-chip-group">
                    {erddapVarChips.map(vc => (
                      <button
                        key={vc.value}
                        type="button"
                        className={`oc-chip ${erddapVar === vc.value ? 'is-on' : ''}`}
                        title={vc.meta}
                        onClick={() => setErddapVar(vc.value)}
                      >
                        <span className="ocean-mono">{vc.label}</span>
                        <span className="oc-chip-sub">{vc.meta}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="oc-chip-label">{t('data.datePresetLabel', undefined, locale)}</div>
                  <div className="oc-chip-group">
                    {(
                      [
                        ['may2024', t('data.dateMay2024', undefined, locale)],
                        ['summer2024', t('data.dateSummer2024', undefined, locale)],
                        ['year2023', t('data.dateYear2023', undefined, locale)],
                        ['recent30', t('data.dateRecent30', undefined, locale)],
                        ['custom', t('data.dateCustom', undefined, locale)],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        className={`oc-chip ${datePreset === k ? 'is-on tone-sun' : ''}`}
                        onClick={() => applyDatePreset(k)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {datePreset === 'custom' && (
                  <div className="ocean-row">
                    <div className="ocean-field">
                      <label>{t('data.startDate', undefined, locale)}</label>
                      <input type="text" className="ocean-input ocean-mono" value={startDate} onChange={e => setStartDate(e.target.value)} placeholder="YYYY-MM-DD" />
                    </div>
                    <div className="ocean-field">
                      <label>{t('data.endDate', undefined, locale)}</label>
                      <input type="text" className="ocean-input ocean-mono" value={endDate} onChange={e => setEndDate(e.target.value)} placeholder="YYYY-MM-DD" />
                    </div>
                  </div>
                )}

                <div className="ocean-row">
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
                        dataset: acquireSource,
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
          )}

          {acquireSource === 'argo' && (
            <div className="oc-card">
              <div className="oc-card-h">
                <span className="ocean-card-title"><BuoyIcon size={14} /> {t('data.argoTitle', undefined, locale)}</span>
                <button
                  type="button"
                  className="ocean-btn ocean-btn-primary ocean-btn-sm"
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
                  <div className="oc-ds-cardgrid">
                    {state.discoveredFloats.slice(0, 6).map(fl => (
                      <div key={`${fl.dac}-${fl.wmo}-${fl.cycle}`} className="oc-var-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                          <strong className="ocean-mono" style={{ fontSize: 12 }}>WMO {fl.wmo}</strong>
                          <span className="ocean-pill ocean-pill-ok">{fl.dac} · #{fl.cycle}</span>
                        </div>
                        <div className="ocean-muted ocean-mono" style={{ fontSize: 11 }}>
                          {fl.lat.toFixed(2)}°, {fl.lon.toFixed(2)}°
                        </div>
                        <button
                          type="button"
                          className="ocean-btn ocean-btn-sm ocean-btn-blue"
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

                <div>
                  <button
                    type="button"
                    className={`oc-chip ${showManualWmo ? 'is-on' : ''}`}
                    onClick={() => setShowManualWmo(v => !v)}
                  >
                    {t('data.manualWmoToggle', undefined, locale)}
                  </button>
                </div>

                {showManualWmo && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div className="oc-chip-group">
                      {(['D', 'R', 'A'] as const).map(m => (
                        <button
                          key={m}
                          type="button"
                          className={`oc-chip ${argoMode === m ? 'is-on' : ''}`}
                          onClick={() => setArgoMode(m)}
                        >
                          {m === 'D' ? t('data.modeDelayed', undefined, locale) : m === 'R' ? t('data.modeRealtime', undefined, locale) : t('data.modeAdjusted', undefined, locale)}
                        </button>
                      ))}
                    </div>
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
                      <button type="button" className="ocean-btn ocean-btn-primary" disabled={Boolean(state.busyAction)} onClick={handleManualFloatFetch}>
                        <Download size={13} /> {t('data.fetchAnalyze', undefined, locale)}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {acquireSource === 'erddap' && (
            <div className="oc-card">
              <div className="oc-card-h">
                <span className="ocean-card-title"><Search size={14} /> {t('data.erddapTitle', undefined, locale)}</span>
              </div>
              <div className="oc-card-b">
                <form className="oc-search-pill" onSubmit={handleErddapSearch}>
                  <Search size={14} style={{ color: 'var(--oc-ink-3)', flexShrink: 0 }} />
                  <input
                    value={erddapQuery}
                    onChange={e => setErddapQuery(e.target.value)}
                    placeholder={t('data.erddapPlaceholder', undefined, locale)}
                  />
                  <button type="submit" className="ocean-btn ocean-btn-primary ocean-btn-sm" disabled={Boolean(state.busyAction)}>
                    {t('data.searchCatalog', undefined, locale)}
                  </button>
                </form>

                <div className="oc-chip-group">
                  {['sea surface temperature', 'chlorophyll', 'salinity', 'ocean currents'].map(kw => (
                    <button
                      key={kw}
                      type="button"
                      className="oc-chip"
                      onClick={() => {
                        setErddapQuery(kw);
                        void executeStudioAction('erddap_search', { query: kw, limit: 8 });
                      }}
                    >
                      {kw}
                    </button>
                  ))}
                </div>

                {Array.isArray(erddapSearchRes?.results) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {erddapSearchRes.results.map((item: any) => (
                      <div key={item.dataset_id} className="oc-var-card">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontSize: 12 }}>{item.title}</div>
                            <div className="ocean-muted ocean-mono" style={{ fontSize: 11 }}>{item.dataset_id} · {item.institution}</div>
                          </div>
                          <button
                            type="button"
                            className="ocean-btn ocean-btn-sm ocean-btn-blue"
                            onClick={() => void askAgent(
                              t('prompt.erddapUse', { datasetId: item.dataset_id, title: item.title, bbox: state.bbox.join(', ') }, locale),
                            )}
                          >
                            <MessageSquare size={11} /> {t('data.useWithAgent', undefined, locale)}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
