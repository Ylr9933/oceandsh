import { FormEvent, useEffect, useState } from 'react';
import { BarChart3, Compass, Download, Filter, Globe, MessageSquare, Search, ShieldCheck } from 'lucide-react';
import { sendToAgent } from '../api/client';
import { FigureStage } from '../components/FigureStage';
import { MetricStrip } from '../components/MetricStrip';
import { executeStudioAction, patchStudio, showToast, StudioState } from '../state/studioStore';
import {
  formatCalendar,
  formatGeometry,
  formatQartodCheck,
  formatUnits,
  formatVerticalKind,
  getDefaultQartodBounds,
} from '../utils/formatters';

interface DataQcViewProps {
  state: StudioState;
  ctx: any;
}

export function DataQcView({ state, ctx }: DataQcViewProps) {
  const [subMode, setSubMode] = useState<'inspect' | 'acquire' | 'qc'>('inspect');

  // Acquisition state
  const [erddapDataset, setErddapDataset] = useState<'noaa_oisst_v21' | 'noaa_ersst_v5'>('noaa_oisst_v21');
  const [erddapVar, setErddapVar] = useState('sst');
  const [startDate, setStartDate] = useState('2020-01-01');
  const [endDate, setEndDate] = useState('2020-01-03');
  const [erddapQuery, setErddapQuery] = useState('sea surface temperature');
  const [argoDac, setArgoDac] = useState('coriolis');
  const [argoWmo, setArgoWmo] = useState('6902746');
  const [argoCycle, setArgoCycle] = useState('1');
  const [argoMode, setArgoMode] = useState<'D' | 'R' | 'A'>('D');

  // Subset & QC state
  const [summaryVar, setSummaryVar] = useState('');
  const [qcVar, setQcVar] = useState('');
  const [qcLower, setQcLower] = useState('-2.5');
  const [qcUpper, setQcUpper] = useState('40.0');
  const [subsetStart, setSubsetStart] = useState('');
  const [subsetEnd, setSubsetEnd] = useState('');

  const meta = state.inspectMeta?.metadata;
  const vars: any[] = meta?.variables || [];
  const numericVars = vars.filter(v => !String(v.name).toUpperCase().endsWith('_QC'));
  const selectedSummaryVar = summaryVar || numericVars[0]?.name || 'sst';
  const selectedVar = qcVar || numericVars[0]?.name || 'sst';
  const qcRes = state.lastResults.quality;
  const sumRes = state.lastResults.summary;
  const erddapSearchRes = state.lastResults.erddap_search;
  const varSig = numericVars.map(v => v.name).join(',');

  useEffect(() => {
    if (numericVars.length === 0) return;
    if (summaryVar && !numericVars.some(v => v.name === summaryVar)) {
      setSummaryVar(numericVars[0].name);
    }
    if (!qcVar || !numericVars.some(v => v.name === qcVar)) {
      const next = numericVars[0];
      setQcVar(next.name);
      const [lo, hi] = getDefaultQartodBounds(next.name, next.units);
      setQcLower(lo);
      setQcUpper(hi);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.activePath, varSig]);

  async function askAgent(prompt: string) {
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? 'Asked Ocean Scientist in chat.' : res.ok ? 'Staged prompt in chat.' : (res.error || 'No active session.'));
  }

  function handleSelectQcVar(nextVar: string) {
    setQcVar(nextVar);
    const vMeta = numericVars.find(v => v.name === nextVar);
    const [lo, hi] = getDefaultQartodBounds(nextVar, vMeta?.units);
    setQcLower(lo);
    setQcUpper(hi);
  }

  function handleErddapSearch(ev: FormEvent) {
    ev.preventDefault();
    if (state.busyAction) return;
    void executeStudioAction('erddap_search', { query: erddapQuery, limit: 8 });
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Sub-navigation */}
      <div className="ocean-row" style={{ justifyContent: 'space-between' }}>
        <div className="ocean-segmented" role="group" aria-label="Data and QC mode">
          <button type="button" aria-pressed={subMode === 'inspect'} onClick={() => setSubMode('inspect')}>Overview &amp; Stats</button>
          <button type="button" aria-pressed={subMode === 'acquire'} onClick={() => setSubMode('acquire')}>Acquire Data</button>
          <button type="button" aria-pressed={subMode === 'qc'} onClick={() => setSubMode('qc')}>QARTOD QC</button>
        </div>
        {state.activePath && (
          <span className="ocean-pill ocean-mono" title={state.activePath}>
            {state.activePath.split(/[\\/]/).pop()}
          </span>
        )}
      </div>

      {/* Dataset picker */}
      {state.datasets.length > 0 && (
        <div className="ocean-row">
          <div className="ocean-field">
            <label htmlFor="oceandsh-active-ds">Active Dataset</label>
            <select
              id="oceandsh-active-ds"
              className="ocean-select"
              value={state.activePath}
              onChange={e => {
                const p = e.target.value;
                patchStudio({ activePath: p });
                if (p) void executeStudioAction('inspect', { path: p });
              }}
            >
              <option value="">Select a workspace dataset…</option>
              {state.datasets.map(d => (
                <option key={d.path} value={d.path}>{d.name} ({d.kind})</option>
              ))}
            </select>
          </div>
        </div>
      )}

      {subMode === 'inspect' && (
        <>
          {!meta ? (
            <div className="ocean-card">
              <div className="ocean-muted">
                Select a dataset above or open <strong>Acquire Data</strong> to download live NOAA OISST, ERSST, or Argo float observations.
              </div>
            </div>
          ) : (
            <>
              <MetricStrip
                items={[
                  { label: 'Grid Type', value: formatGeometry(meta.grid_geometry) },
                  { label: 'Vertical Axis', value: formatVerticalKind(meta.vertical_coordinate?.kind) },
                  { label: 'Calendar', value: formatCalendar(meta.calendar) },
                  { label: 'Variables', value: vars.length },
                ]}
              />

              {state.inspectMeta?.warnings?.length > 0 && (
                <div className="ocean-warning-box">
                  {state.inspectMeta.warnings.map((w: string) => <div key={w}>Advisory: {w}</div>)}
                </div>
              )}

              <div className="ocean-card">
                <div className="ocean-card-header">
                  <h3 className="ocean-card-title">CF Variable Inventory</h3>
                  <span className="ocean-muted ocean-mono">
                    {Object.entries(meta.dimensions || {}).map(([k, v]) => `${k}:${v}`).join(' · ')}
                  </span>
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table className="ocean-table">
                    <thead>
                      <tr>
                        <th>Variable</th>
                        <th>Dims</th>
                        <th>Units</th>
                        <th>Range</th>
                        <th>Missing</th>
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
                            {v.units ? <span className="ocean-pill">{formatUnits(v.units)}</span> : <span className="ocean-pill ocean-pill-warn">unspecified</span>}
                          </td>
                          <td className="ocean-mono">
                            {v.min !== null && v.max !== null ? `${v.min} .. ${v.max}` : '—'}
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

              {/* Area-Weighted Summary & Linear Trend Card */}
              <div className="ocean-card">
                <div className="ocean-card-header">
                  <h3 className="ocean-card-title"><BarChart3 size={14} /> Area-Weighted Summary &amp; Trend</h3>
                  <div className="ocean-row" style={{ gap: 6 }}>
                    <select className="ocean-select" style={{ minWidth: 110, flex: '0 1 auto' }} value={selectedSummaryVar} onChange={e => setSummaryVar(e.target.value)}>
                      {numericVars.length === 0 ? <option value="sst">sst</option> : numericVars.map(v => <option key={v.name} value={v.name}>{v.name}</option>)}
                    </select>
                    <button
                      type="button"
                      className="ocean-btn ocean-btn-primary ocean-btn-sm"
                      disabled={!state.activePath || Boolean(state.busyAction)}
                      onClick={() => void executeStudioAction('summary', { path: state.activePath, variable: selectedSummaryVar })}
                    >
                      Compute cos(lat) Stats
                    </button>
                  </div>
                </div>
                {sumRes?.summary ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <MetricStrip
                      items={[
                        { label: 'Weighted Mean', value: Number(sumRes.summary.mean).toFixed(3), unit: formatUnits(sumRes.summary.units) },
                        { label: 'Std Dev', value: Number(sumRes.summary.std).toFixed(3), unit: formatUnits(sumRes.summary.units) },
                        { label: 'Median (P50)', value: Number(sumRes.summary.median).toFixed(3), unit: formatUnits(sumRes.summary.units) },
                        { label: 'P5 – P95', value: `${Number(sumRes.summary.p05).toFixed(2)} .. ${Number(sumRes.summary.p95).toFixed(2)}` },
                        { label: 'Weighting', value: sumRes.summary.weight_mode || 'cos(lat)' },
                        { label: 'Missing Cells', value: `${sumRes.summary.missing_cells} (${sumRes.summary.missing_pct}%)` },
                      ]}
                    />
                    {sumRes.summary.trend && (
                      <div className="ocean-muted" style={{ fontSize: 12 }}>
                        Linear trend: <strong>{sumRes.summary.trend.slope_per_step}</strong> /step (p = {sumRes.summary.trend.p_value}, R² = {sumRes.summary.trend.r_squared})
                      </div>
                    )}
                    <div className="ocean-row">
                      <button
                        type="button"
                        className="ocean-btn ocean-btn-sm"
                        onClick={() => void askAgent(`Interpret the cos(lat)-weighted statistics for ${sumRes.summary.variable} in "${state.activePath}": mean=${sumRes.summary.mean}, std=${sumRes.summary.std}, P5..P95=[${sumRes.summary.p05}, ${sumRes.summary.p95}], missing=${sumRes.summary.missing_cells}.`)}
                      >
                        <MessageSquare size={12} /> Interpret with Agent
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="ocean-muted">Compute latitude-area-weighted mean, quantiles, and 1D trends for any variable.</div>
                )}
              </div>

              {meta.grid_geometry === 'rectilinear_1d' && (
                <div className="ocean-card">
                  <div className="ocean-card-header">
                    <h3 className="ocean-card-title"><Filter size={14} /> Spatio-Temporal Domain Subset</h3>
                    <span className="ocean-pill ocean-mono">ROI [{state.bbox.join(', ')}]</span>
                  </div>
                  <div className="ocean-row">
                    <div className="ocean-field">
                      <label>Start Date (optional)</label>
                      <input type="date" className="ocean-input" value={subsetStart} onChange={e => setSubsetStart(e.target.value)} />
                    </div>
                    <div className="ocean-field">
                      <label>End Date (optional)</label>
                      <input type="date" className="ocean-input" value={subsetEnd} onChange={e => setSubsetEnd(e.target.value)} />
                    </div>
                    <button
                      type="button"
                      className="ocean-btn ocean-btn-primary"
                      style={{ marginTop: 18 }}
                      disabled={Boolean(state.busyAction)}
                      onClick={() => void executeStudioAction('subset', {
                        path: state.activePath,
                        bbox: state.bbox,
                        ...(subsetStart && subsetEnd ? { start: subsetStart, end: subsetEnd } : {}),
                      }).then(r => { if (r) showToast('Saved subset NetCDF to workspace.'); })}
                    >
                      Save Subset NetCDF
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      {subMode === 'acquire' && (
        <>
          <div className="ocean-card">
            <div className="ocean-card-header">
              <h3 className="ocean-card-title"><Globe size={14} /> NOAA Satellite Gridded Products</h3>
              <span className="ocean-pill ocean-mono">ROI [{state.bbox.join(', ')}]</span>
            </div>
            <div className="ocean-row">
              <div className="ocean-field">
                <label>Product</label>
                <select className="ocean-select" value={erddapDataset} onChange={e => {
                  const ds = e.target.value as 'noaa_oisst_v21' | 'noaa_ersst_v5';
                  setErddapDataset(ds);
                  setErddapVar('sst');
                }}>
                  <option value="noaa_oisst_v21">NOAA OISST v2.1 (Daily 0.25°)</option>
                  <option value="noaa_ersst_v5">NOAA ERSST v5 (Monthly 2.0°)</option>
                </select>
              </div>
              <div className="ocean-field">
                <label>Variable</label>
                <select className="ocean-select" value={erddapVar} onChange={e => setErddapVar(e.target.value)}>
                  {(erddapDataset === 'noaa_oisst_v21' ? ['sst', 'anom', 'err', 'ice'] : ['sst', 'ssta']).map(v => (
                    <option key={v} value={v}>{v}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="ocean-row">
              <div className="ocean-field">
                <label>Start Date</label>
                <input type="date" className="ocean-input" value={startDate} onChange={e => setStartDate(e.target.value)} />
              </div>
              <div className="ocean-field">
                <label>End Date</label>
                <input type="date" className="ocean-input" value={endDate} onChange={e => setEndDate(e.target.value)} />
              </div>
              <button
                type="button"
                className="ocean-btn ocean-btn-primary"
                style={{ marginTop: 18 }}
                disabled={Boolean(state.busyAction)}
                onClick={() => void executeStudioAction('download', {
                  dataset: erddapDataset,
                  variable: erddapVar,
                  bbox: state.bbox,
                  start: startDate,
                  end: endDate,
                })
                  .then(r => (r?.artifacts?.dataset_nc ? executeStudioAction('inspect', { path: r.artifacts.dataset_nc }) : null))
                  .then(ins => { if (ins) showToast('Downloaded & inspected NOAA NetCDF.'); })}
              >
                <Download size={13} /> Download
              </button>
            </div>
          </div>

          <div className="ocean-card">
            <div className="ocean-card-header">
              <h3 className="ocean-card-title"><Compass size={14} /> Argo GDAC Fleet Discovery &amp; Retrieval</h3>
              <button
                type="button"
                className="ocean-btn ocean-btn-sm"
                disabled={Boolean(state.busyAction)}
                onClick={() => void executeStudioAction('float_search', { bbox: state.bbox, limit: 8 }).then(r => {
                  if (r) showToast(`Found ${r.floats?.length || 0} Argo floats (plotted on Observatory map).`);
                })}
              >
                Discover Floats in Active ROI
              </button>
            </div>

            {state.discoveredFloats.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {state.discoveredFloats.slice(0, 5).map(fl => (
                  <div
                    key={`${fl.dac}-${fl.wmo}-${fl.cycle}`}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 9px', borderRadius: 8, border: '1px solid var(--oc-border)', background: 'var(--oc-surface)' }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <strong className="ocean-mono" style={{ fontSize: 12 }}>WMO {fl.wmo}</strong>{' '}
                      <span className="ocean-muted" style={{ fontSize: 11.5 }}>
                        ({fl.dac}, cycle {fl.cycle}) · {fl.lat.toFixed(2)}°, {fl.lon.toFixed(2)}°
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
                          showToast(`Analyzed Argo WMO ${fl.wmo} with TEOS-10.`);
                        })}
                    >
                      Analyze Profile
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="ocean-row">
              <div className="ocean-field"><label>DAC</label><input className="ocean-input" value={argoDac} onChange={e => setArgoDac(e.target.value)} /></div>
              <div className="ocean-field"><label>WMO ID</label><input className="ocean-input" value={argoWmo} onChange={e => setArgoWmo(e.target.value)} /></div>
              <div className="ocean-field"><label>Cycle</label><input className="ocean-input" value={argoCycle} onChange={e => setArgoCycle(e.target.value)} /></div>
              <div className="ocean-field">
                <label>Mode</label>
                <select className="ocean-select" value={argoMode} onChange={e => setArgoMode(e.target.value as 'D' | 'R' | 'A')}>
                  <option value="D">Delayed (D)</option>
                  <option value="R">Real-time (R)</option>
                  <option value="A">Adjusted (A)</option>
                </select>
              </div>
              <button
                type="button"
                className="ocean-btn ocean-btn-primary"
                style={{ marginTop: 18 }}
                disabled={Boolean(state.busyAction)}
                onClick={() => void executeStudioAction('float', {
                  dac: argoDac,
                  wmo: argoWmo,
                  cycle: Number(argoCycle) || 1,
                  mode: argoMode,
                })
                  .then(r => (r?.artifacts?.dataset_nc ? executeStudioAction('argo', { path: r.artifacts.dataset_nc }) : null))
                  .then(a => {
                    if (!a) return;
                    patchStudio({ activeTab: 'analysis', activeSubLab: 'argo' });
                    showToast('Fetched Argo profile & computed TEOS-10 diagnostics.');
                  })}
              >
                <Download size={13} /> Fetch &amp; Analyze
              </button>
            </div>
          </div>

          <div className="ocean-card">
            <div className="ocean-card-header">
              <h3 className="ocean-card-title"><Search size={14} /> ERDDAP Catalog Discovery</h3>
            </div>
            <form className="ocean-row" onSubmit={handleErddapSearch}>
              <div className="ocean-field">
                <input className="ocean-input" value={erddapQuery} onChange={e => setErddapQuery(e.target.value)} placeholder="Search chlorophyll, currents, salinity…" />
              </div>
              <button type="submit" className="ocean-btn ocean-btn-primary" disabled={Boolean(state.busyAction)}>
                Search Catalog
              </button>
            </form>
            {Array.isArray(erddapSearchRes?.results) && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {erddapSearchRes.results.map((item: any) => (
                  <div key={item.dataset_id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '7px 9px', borderRadius: 8, border: '1px solid var(--oc-border)', background: 'var(--oc-surface)' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 12 }}>{item.title}</div>
                      <div className="ocean-muted ocean-mono" style={{ fontSize: 11 }}>{item.dataset_id} · {item.institution}</div>
                    </div>
                    <button
                      type="button"
                      className="ocean-btn ocean-btn-sm"
                      onClick={() => void askAgent(`Investigate NOAA ERDDAP dataset "${item.dataset_id}" (${item.title}) for active ROI [${state.bbox.join(', ')}] and help fetch a subset.`)}
                    >
                      <MessageSquare size={11} /> Use with Agent
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {subMode === 'qc' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="ocean-card">
            <div className="ocean-card-header">
              <h3 className="ocean-card-title"><ShieldCheck size={14} /> IOOS QARTOD Quality Screening</h3>
              <span className="ocean-pill ocean-pill-ok">Original File Preserved</span>
            </div>
            <div className="ocean-row">
              <div className="ocean-field">
                <label>Variable</label>
                <select className="ocean-select" value={selectedVar} onChange={e => handleSelectQcVar(e.target.value)}>
                  {numericVars.length === 0 ? <option value="sst">sst</option> : numericVars.map(v => <option key={v.name} value={v.name}>{v.name}</option>)}
                </select>
              </div>
              <div className="ocean-field">
                <label>Physical Lower Bound</label>
                <input className="ocean-input" value={qcLower} onChange={e => setQcLower(e.target.value)} />
              </div>
              <div className="ocean-field">
                <label>Physical Upper Bound</label>
                <input className="ocean-input" value={qcUpper} onChange={e => setQcUpper(e.target.value)} />
              </div>
              <button
                type="button"
                className="ocean-btn ocean-btn-primary"
                style={{ marginTop: 18 }}
                disabled={!state.activePath || Boolean(state.busyAction)}
                onClick={() => void executeStudioAction('quality', {
                  path: state.activePath,
                  variable: selectedVar,
                  lower: Number(qcLower),
                  upper: Number(qcUpper),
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
                    className="ocean-btn ocean-btn-sm ocean-btn-primary"
                    onClick={() => void askAgent(
                      `QARTOD screening of ${selectedVar} in "${state.activePath}" flagged ${qcRes.summary.fail_count} fail, ${qcRes.summary.suspect_count} suspect, and ${qcRes.summary.missing_count} missing cells (${Object.entries(qcRes.summary.checks || {}).map(([k, v]) => `${formatQartodCheck(k)}=${v}`).join(', ')}). Diagnose likely physical features vs sensor spikes.`,
                    )}
                  >
                    <MessageSquare size={12} /> Diagnose Anomalies with Agent
                  </button>
                </div>
              </div>
            )}
          </div>

          {qcRes?.artifact_urls?.figure_png && (
            <FigureStage
              imageUrl={qcRes.artifact_urls.figure_png}
              pdfUrl={qcRes.artifact_urls.figure_pdf}
              caption={`QARTOD Spatial Anomaly Map — ${qcRes.summary?.variable || selectedVar}`}
              runId={qcRes.manifest?.run_id}
              onDiscuss={() => void askAgent(`Inspect the QARTOD spatial anomaly locations for ${selectedVar} in "${state.activePath}" and verify whether any flagged points reflect real coastal upwelling or fronts.`)}
            />
          )}
        </div>
      )}
    </div>
  );
}
