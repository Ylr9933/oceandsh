import { useState } from 'react';
import { Download, Filter, Globe, MessageSquare, Search, ShieldCheck } from 'lucide-react';
import { stagePromptInSession } from '../api/client';
import { MetricStrip } from '../components/MetricStrip';
import { executeStudioAction, patchStudio, showToast, StudioState } from '../state/studioStore';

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
  const [qcVar, setQcVar] = useState('');
  const [qcLower, setQcLower] = useState('-2.5');
  const [qcUpper, setQcUpper] = useState('40');
  const [subsetStart, setSubsetStart] = useState('');
  const [subsetEnd, setSubsetEnd] = useState('');

  const meta = state.inspectMeta?.metadata;
  const vars: any[] = meta?.variables || [];
  const numericVars = vars.filter(v => !String(v.name).toUpperCase().endsWith('_QC'));
  const selectedVar = qcVar || numericVars[0]?.name || 'sst';
  const qcRes = state.lastResults.quality;
  const erddapSearchRes = state.lastResults.erddap_search;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Sub-navigation */}
      <div className="ocean-row" style={{ justifyContent: 'space-between' }}>
        <div className="ocean-segmented" role="group" aria-label="Data and QC mode">
          <button type="button" aria-pressed={subMode === 'inspect'} onClick={() => setSubMode('inspect')}>CF Inspector &amp; Subset</button>
          <button type="button" aria-pressed={subMode === 'acquire'} onClick={() => setSubMode('acquire')}>Acquire Data</button>
          <button type="button" aria-pressed={subMode === 'qc'} onClick={() => setSubMode('qc')}>QARTOD QC</button>
        </div>
        {state.activePath && (
          <span className="ocean-pill ocean-mono" title={state.activePath}>
            {state.activePath.split(/[\\/]/).pop()}
          </span>
        )}
      </div>

      {/* Dataset picker when multiple files exist */}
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
          <button
            type="button"
            className="ocean-btn"
            style={{ marginTop: 18 }}
            disabled={!state.activePath || Boolean(state.busyAction)}
            onClick={() => void executeStudioAction('inspect', { path: state.activePath })}
          >
            Inspect CF
          </button>
        </div>
      )}

      {subMode === 'inspect' && (
        <>
          {!meta ? (
            <div className="ocean-card">
              <div className="ocean-muted">
                Select a dataset above or switch to <strong>Acquire Data</strong> to download NOAA OISST / Argo profiles.
              </div>
            </div>
          ) : (
            <>
              <MetricStrip
                items={[
                  { label: 'Geometry', value: meta.grid_geometry },
                  { label: 'Vertical Axis', value: meta.vertical_coordinate?.kind || 'surface' },
                  { label: 'Calendar', value: meta.calendar || 'standard' },
                  { label: 'Variables', value: vars.length },
                ]}
              />

              {state.inspectMeta?.warnings?.length > 0 && (
                <div className="ocean-warning-box">
                  {state.inspectMeta.warnings.map((w: string) => <div key={w}>Warning: {w}</div>)}
                </div>
              )}

              <div className="ocean-card">
                <div className="ocean-card-header">
                  <h3 className="ocean-card-title">CF-1.10 Variable Semantics</h3>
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
                            {v.units ? <span className="ocean-pill">{v.units}</span> : <span className="ocean-pill ocean-pill-warn">missing</span>}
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

              {meta.grid_geometry === 'rectilinear_1d' && (
                <div className="ocean-card">
                  <div className="ocean-card-header">
                    <h3 className="ocean-card-title"><Filter size={14} /> Lossless Spatio-Temporal Subset</h3>
                    <span className="ocean-pill ocean-mono">bbox: [{state.bbox.join(', ')}]</span>
                  </div>
                  <div className="ocean-row">
                    <div className="ocean-field">
                      <label>Start Date (optional)</label>
                      <input className="ocean-input" placeholder="YYYY-MM-DD" value={subsetStart} onChange={e => setSubsetStart(e.target.value)} />
                    </div>
                    <div className="ocean-field">
                      <label>End Date (optional)</label>
                      <input className="ocean-input" placeholder="YYYY-MM-DD" value={subsetEnd} onChange={e => setSubsetEnd(e.target.value)} />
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
                      }).then(() => showToast('Created lossless subset NetCDF.'))}
                    >
                      Save Subset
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
              <h3 className="ocean-card-title"><Globe size={14} /> NOAA ERDDAP Gridded SST</h3>
              <span className="ocean-pill ocean-mono">BBox [{state.bbox.join(', ')}]</span>
            </div>
            <div className="ocean-row">
              <div className="ocean-field">
                <label>Dataset</label>
                <select className="ocean-select" value={erddapDataset} onChange={e => {
                  const ds = e.target.value as 'noaa_oisst_v21' | 'noaa_ersst_v5';
                  setErddapDataset(ds);
                  setErddapVar('sst');
                }}>
                  <option value="noaa_oisst_v21">NOAA OISST v2.1 (Daily 0.25 deg)</option>
                  <option value="noaa_ersst_v5">NOAA ERSST v5 (Monthly 2.0 deg)</option>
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
                }).then(r => executeStudioAction('inspect', { path: r.artifacts.dataset_nc })).then(() => showToast('Downloaded & inspected NOAA dataset.'))}
              >
                <Download size={13} /> Download
              </button>
            </div>
          </div>

          <div className="ocean-card">
            <div className="ocean-card-header">
              <h3 className="ocean-card-title">Argo GDAC Core Profile</h3>
              <div className="ocean-row" style={{ gap: 4 }}>
                <button type="button" className="ocean-btn ocean-btn-sm" onClick={() => { setArgoDac('coriolis'); setArgoWmo('6902746'); setArgoCycle('1'); setArgoMode('D'); }}>
                  Coriolis 6902746
                </button>
                <button type="button" className="ocean-btn ocean-btn-sm" onClick={() => { setArgoDac('aoml'); setArgoWmo('5906468'); setArgoCycle('10'); setArgoMode('D'); }}>
                  AOML 5906468
                </button>
              </div>
            </div>
            <div className="ocean-row">
              <div className="ocean-field"><label>DAC</label><input className="ocean-input" value={argoDac} onChange={e => setArgoDac(e.target.value)} /></div>
              <div className="ocean-field"><label>WMO ID</label><input className="ocean-input" value={argoWmo} onChange={e => setArgoWmo(e.target.value)} /></div>
              <div className="ocean-field"><label>Cycle</label><input className="ocean-input" value={argoCycle} onChange={e => setArgoCycle(e.target.value)} /></div>
              <div className="ocean-field">
                <label>Mode</label>
                <select className="ocean-select" value={argoMode} onChange={e => setArgoMode(e.target.value as 'D' | 'R' | 'A')}>
                  <option value="D">D (Delayed)</option>
                  <option value="R">R (Real-time)</option>
                  <option value="A">A (Adjusted)</option>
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
                }).then(r => executeStudioAction('argo', { path: r.artifacts.dataset_nc })).then(() => {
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
            <div className="ocean-row">
              <div className="ocean-field">
                <input className="ocean-input" value={erddapQuery} onChange={e => setErddapQuery(e.target.value)} placeholder="Search chlorophyll, currents, salinity…" />
              </div>
              <button
                type="button"
                className="ocean-btn"
                disabled={Boolean(state.busyAction)}
                onClick={() => void executeStudioAction('erddap_search', { query: erddapQuery, limit: 8 })}
              >
                Search ERDDAP
              </button>
            </div>
            {Array.isArray(erddapSearchRes?.results) && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {erddapSearchRes.results.map((item: any) => (
                  <div key={item.dataset_id} style={{ padding: '6px 8px', borderRadius: 7, border: '1px solid var(--oc-border)', background: 'var(--oc-surface)' }}>
                    <div style={{ fontWeight: 600, fontSize: 12 }}>{item.title}</div>
                    <div className="ocean-muted ocean-mono" style={{ fontSize: 11 }}>{item.dataset_id} · {item.institution}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {subMode === 'qc' && (
        <div className="ocean-card">
          <div className="ocean-card-header">
            <h3 className="ocean-card-title"><ShieldCheck size={14} /> IOOS QARTOD Quality Screening</h3>
            <span className="ocean-pill ocean-pill-ok">Source File Immutable</span>
          </div>
          <div className="ocean-row">
            <div className="ocean-field">
              <label>Variable</label>
              <select className="ocean-select" value={selectedVar} onChange={e => setQcVar(e.target.value)}>
                {numericVars.length === 0 ? <option value="sst">sst</option> : numericVars.map(v => <option key={v.name} value={v.name}>{v.name}</option>)}
              </select>
            </div>
            <div className="ocean-field">
              <label>Lower Bound</label>
              <input className="ocean-input" value={qcLower} onChange={e => setQcLower(e.target.value)} />
            </div>
            <div className="ocean-field">
              <label>Upper Bound</label>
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
              }).then(() => showToast('Completed QARTOD quality screening.'))}
            >
              Run QARTOD QC
            </button>
          </div>

          {qcRes?.summary && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <MetricStrip
                items={[
                  { label: 'Pass Rate', value: `${qcRes.summary.pass_pct}%` },
                  { label: 'Pass', value: qcRes.summary.pass_count },
                  { label: 'Suspect', value: qcRes.summary.suspect_count },
                  { label: 'Fail', value: qcRes.summary.fail_count },
                  { label: 'Missing', value: qcRes.summary.missing_count },
                ]}
              />
              {/* Visual QARTOD stacked proportion bar */}
              <div>
                <div className="ocean-qartod-bar" aria-label="QARTOD outcome breakdown">
                  <div style={{ width: `${(100 * qcRes.summary.pass_count) / Math.max(1, qcRes.summary.total)}%`, background: 'var(--oc-teal)' }} />
                  <div style={{ width: `${(100 * qcRes.summary.suspect_count) / Math.max(1, qcRes.summary.total)}%`, background: 'var(--oc-amber)' }} />
                  <div style={{ width: `${(100 * qcRes.summary.fail_count) / Math.max(1, qcRes.summary.total)}%`, background: 'var(--oc-danger)' }} />
                  <div style={{ width: `${(100 * qcRes.summary.missing_count) / Math.max(1, qcRes.summary.total)}%`, background: '#94A3B8' }} />
                </div>
                <div className="ocean-row" style={{ marginTop: 6, gap: 6 }}>
                  {Object.entries(qcRes.summary.checks || {}).map(([k, val]) => (
                    <span key={k} className="ocean-pill">{k}: <strong>{String(val)}</strong></span>
                  ))}
                </div>
              </div>
              <div className="ocean-row">
                <button
                  type="button"
                  className="ocean-btn ocean-btn-sm"
                  onClick={() => {
                    const msg = `QARTOD audit of ${selectedVar} in "${state.activePath}" flagged ${qcRes.summary.fail_count} fail, ${qcRes.summary.suspect_count} suspect, and ${qcRes.summary.missing_count} missing cells (${JSON.stringify(qcRes.summary.checks)}). Diagnose physical vs sensor causes.`;
                    const res = stagePromptInSession(ctx, state.sessionId, msg);
                    showToast(res.ok ? 'Staged QC diagnostic prompt in chat.' : (res.error || 'No session.'));
                  }}
                >
                  <MessageSquare size={12} /> Ask Agent to Diagnose Anomalies
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
