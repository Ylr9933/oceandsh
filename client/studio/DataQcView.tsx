import { FormEvent, useEffect, useMemo, useState } from 'react';
import { BarChart3, Compass, Download, Filter, Globe, MessageSquare, Search } from 'lucide-react';
import { sendToAgent } from '../api/client';
import { MetricStrip } from '../components/MetricStrip';
import { OceanSelect, OceanSelectOption } from '../components/OceanSelect';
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
        meta: `${d.header?.summary_badge || d.kind.toUpperCase()} · ${(d.bytes / 1024).toFixed(1)} KB`,
        badge: varCount > 0 ? (varCount === 1 ? '1 var' : `${varCount} vars`) : undefined,
        badgeTone: d.header?.kind === 'argo' ? 'ok' : d.header?.kind === 'hindcast' ? 'accent' : 'muted',
      };
    })
  ), [state.datasets]);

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
          { value: 'sst', label: 'sst', meta: 'Daily Sea Surface Temperature (°C)' },
          { value: 'anom', label: 'anom', meta: 'SST Anomaly (°C)' },
          { value: 'err', label: 'err', meta: 'Estimated Error (°C)' },
          { value: 'ice', label: 'ice', meta: 'Sea Ice Concentration' },
        ]
      : [
          { value: 'sst', label: 'sst', meta: 'Monthly Sea Surface Temperature (°C)' },
          { value: 'ssta', label: 'ssta', meta: 'Monthly SST Anomaly (°C)' },
        ];
    return varsForDs;
  }, [erddapDataset]);

  async function askAgent(prompt: string) {
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? 'Asked Ocean Scientist in chat.' : res.ok ? 'Staged prompt in chat.' : (res.error || 'No active session.'));
  }

  function handleErddapSearch(ev: FormEvent) {
    ev.preventDefault();
    if (state.busyAction) return;
    const q = erddapQuery.trim();
    if (!q) {
      showToast('Enter keywords such as sea surface temperature, chlorophyll, or salinity.');
      return;
    }
    void executeStudioAction('erddap_search', { query: q, limit: 8 });
  }

  function handleManualFloatFetch() {
    const wmo = argoWmo.trim();
    if (!wmo) {
      showToast('Enter an Argo WMO ID or click Discover Floats in Active ROI above.');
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
        showToast('Fetched Argo profile & computed TEOS-10 diagnostics.');
      });
  }

  const sb = meta?.spatial_bounds;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="ocean-segmented" role="group" aria-label="Data workspace mode">
        <button type="button" aria-pressed={subMode === 'inspect'} onClick={() => setSubMode('inspect')}>
          Schema &amp; Stats
        </button>
        <button type="button" aria-pressed={subMode === 'acquire'} onClick={() => setSubMode('acquire')}>
          Acquire Data
        </button>
      </div>

      {subMode === 'inspect' && (
        <>
          {state.datasets.length === 0 ? (
            <div className="oc-empty">
              <h4>No workspace datasets indexed</h4>
              <p>
                Add NetCDF or CSV files to this workspace or switch to Acquire Data to fetch NOAA OISST, ERSST, or Argo GDAC profiles.
              </p>
              <button
                type="button"
                className="ocean-btn ocean-btn-primary"
                onClick={() => setSubMode('acquire')}
              >
                <Globe size={12} /> Open Data Acquisition
              </button>
            </div>
          ) : (
            <>
              <div className="ocean-row">
                <div className="ocean-field">
                  <label htmlFor="oceandsh-active-ds">Active Dataset</label>
                  <OceanSelect
                    id="oceandsh-active-ds"
                    value={state.activePath}
                    options={datasetOptions}
                    placeholder="Select a workspace dataset…"
                    aria-label="Active Dataset"
                    onValueChange={p => void selectActiveDataset(p)}
                  />
                </div>
              </div>

              {!meta ? (
                <div className="oc-empty">
                  <h4>Select a dataset to view CF coordinates and statistics</h4>
                  <p>Headers are scanned automatically without creating extra run artifacts.</p>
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

                  <div className="oc-card">
                    <div className="oc-card-h">
                      <span>CF Metadata Schema</span>
                      <span className="oc-card-h-sub ocean-mono">{Object.keys(meta.dimensions || {}).length} dims</span>
                    </div>
                    <div className="oc-card-b">
                      <dl className="oc-kv">
                        <dt>Dimensions</dt>
                        <dd className="ocean-mono">
                          {Object.entries(meta.dimensions || {}).map(([k, v]) => `${k}=${v}`).join(' · ') || '—'}
                        </dd>
                        <dt>Spatial Domain</dt>
                        <dd className="ocean-mono">
                          {sb ? `[${sb.west.toFixed(2)}, ${sb.south.toFixed(2)}, ${sb.east.toFixed(2)}, ${sb.north.toFixed(2)}]` : '—'}
                        </dd>
                        <dt>Vertical Coordinate</dt>
                        <dd>
                          {formatVerticalKind(meta.vertical_coordinate?.kind)}
                          {meta.vertical_coordinate?.name ? ` (${meta.vertical_coordinate.name})` : ''}
                        </dd>
                        <dt>Calendar</dt>
                        <dd>{formatCalendar(meta.calendar)}</dd>
                      </dl>
                    </div>
                  </div>

                  {state.inspectMeta?.warnings?.length > 0 && (
                    <div className="ocean-warning-box">
                      {state.inspectMeta.warnings.map((w: string) => <div key={w}>Advisory: {w}</div>)}
                    </div>
                  )}

                  <div className="oc-card">
                    <div className="oc-card-h">
                      <span>CF Variable Inventory</span>
                      <span className="oc-card-h-sub ocean-mono">{vars.length} variables</span>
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
                      <span className="ocean-card-title"><BarChart3 size={14} /> Area-Weighted Summary &amp; Trend</span>
                      <div className="ocean-row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                        <div style={{ minWidth: 140 }}>
                          <OceanSelect
                            compact
                            searchable={false}
                            value={selectedSummaryVar}
                            options={summaryVarOptions}
                            placeholder="Variable…"
                            aria-label="Summary Variable"
                            onValueChange={v => setSummaryVar(v)}
                          />
                        </div>
                        <button
                          type="button"
                          className="ocean-btn ocean-btn-primary ocean-btn-sm"
                          disabled={!state.activePath || !selectedSummaryVar || Boolean(state.busyAction)}
                          onClick={() => void executeStudioAction('summary', { path: state.activePath, variable: selectedSummaryVar })}
                        >
                          Compute cos(lat) Stats
                        </button>
                      </div>
                    </div>
                    <div className="oc-card-b">
                      {sumRes?.summary ? (
                        <>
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
                              onClick={() => void askAgent(
                                `Explain the physical significance of these cos(lat)-weighted statistics for ${sumRes.summary.variable} in ${activeFileName}: mean=${sumRes.summary.mean}, std=${sumRes.summary.std}, P5–P95=[${sumRes.summary.p05}, ${sumRes.summary.p95}], missing=${sumRes.summary.missing_cells}.`,
                              )}
                            >
                              <MessageSquare size={12} /> Discuss with Agent
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="ocean-muted">Compute latitude-area-weighted mean, quantiles, and 1D trends for any variable.</div>
                      )}
                    </div>
                  </div>

                  {meta.grid_geometry === 'rectilinear_1d' && (
                    <div className="oc-card">
                      <div className="oc-card-h">
                        <span className="ocean-card-title"><Filter size={14} /> Spatio-Temporal Domain Subset</span>
                        <span className="ocean-pill ocean-mono">ROI [{state.bbox.join(', ')}]</span>
                      </div>
                      <div className="oc-card-b">
                        <div className="ocean-row-end">
                          <div className="ocean-field">
                            <label>Start Date (optional)</label>
                            <input type="text" className="ocean-input ocean-mono" value={subsetStart} onChange={e => setSubsetStart(e.target.value)} placeholder="YYYY-MM-DD" />
                          </div>
                          <div className="ocean-field">
                            <label>End Date (optional)</label>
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
                            }).then(r => { if (r) showToast('Saved subset NetCDF to workspace.'); })}
                          >
                            Save Subset NetCDF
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
              <span className="ocean-card-title"><Globe size={14} /> NOAA Satellite Gridded Products</span>
              <span className="ocean-pill ocean-mono">ROI [{state.bbox.join(', ')}]</span>
            </div>
            <div className="oc-card-b">
              <div className="ocean-row">
                <div className="ocean-field">
                  <label>Product</label>
                  <OceanSelect
                    searchable={false}
                    value={erddapDataset}
                    aria-label="NOAA Gridded Product"
                    options={[
                      { value: 'noaa_oisst_v21', label: 'NOAA OISST v2.1', meta: 'Daily 0.25° global grid' },
                      { value: 'noaa_ersst_v5', label: 'NOAA ERSST v5', meta: 'Monthly 2.0° reconstruction' },
                    ]}
                    onValueChange={val => {
                      const ds = val as 'noaa_oisst_v21' | 'noaa_ersst_v5';
                      setErddapDataset(ds);
                      setErddapVar('sst');
                    }}
                  />
                </div>
                <div className="ocean-field">
                  <label>Variable</label>
                  <OceanSelect
                    searchable={false}
                    value={erddapVar}
                    aria-label="NOAA Gridded Variable"
                    options={erddapVarOptions}
                    onValueChange={v => setErddapVar(v)}
                  />
                </div>
              </div>
              <div className="ocean-row-end">
                <div className="ocean-field">
                  <label>Start Date</label>
                  <input type="text" className="ocean-input ocean-mono" value={startDate} onChange={e => setStartDate(e.target.value)} placeholder="YYYY-MM-DD" />
                </div>
                <div className="ocean-field">
                  <label>End Date</label>
                  <input type="text" className="ocean-input ocean-mono" value={endDate} onChange={e => setEndDate(e.target.value)} placeholder="YYYY-MM-DD" />
                </div>
                <button
                  type="button"
                  className="ocean-btn ocean-btn-primary"
                  disabled={Boolean(state.busyAction)}
                  onClick={() => {
                    if (!startDate || !endDate) {
                      showToast('Select Start Date and End Date before downloading.');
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
                      .then(ins => { if (ins) showToast('Downloaded & indexed NOAA NetCDF.'); });
                  }}
                >
                  <Download size={13} /> Download
                </button>
              </div>
            </div>
          </div>

          <div className="oc-card">
            <div className="oc-card-h">
              <span className="ocean-card-title"><Compass size={14} /> Argo GDAC Fleet Discovery &amp; Retrieval</span>
              <button
                type="button"
                className="ocean-btn ocean-btn-sm"
                disabled={Boolean(state.busyAction)}
                onClick={() => void executeStudioAction('float_search', { bbox: state.bbox, limit: 8 }).then(r => {
                  if (r) showToast(`Found ${r.floats?.length || 0} Argo floats (plotted on Atlas map).`);
                })}
              >
                Discover Floats in Active ROI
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

              <div className="ocean-row-end">
                <div className="ocean-field">
                  <label>DAC</label>
                  <input className="ocean-input" value={argoDac} onChange={e => setArgoDac(e.target.value)} placeholder="e.g. coriolis" />
                </div>
                <div className="ocean-field">
                  <label>WMO ID</label>
                  <input className="ocean-input" value={argoWmo} onChange={e => setArgoWmo(e.target.value)} placeholder="e.g. 6902746" />
                </div>
                <div className="ocean-field">
                  <label>Cycle</label>
                  <input className="ocean-input" value={argoCycle} onChange={e => setArgoCycle(e.target.value)} placeholder="e.g. 1" />
                </div>
                <div className="ocean-field">
                  <label>Mode</label>
                  <OceanSelect
                    searchable={false}
                    value={argoMode}
                    aria-label="Argo Mode"
                    options={[
                      { value: 'D', label: 'Delayed (D)', meta: 'QC adjusted archive' },
                      { value: 'R', label: 'Real-time (R)', meta: 'Operational telemetry' },
                      { value: 'A', label: 'Adjusted (A)', meta: 'Real-time adjusted' },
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
                  <Download size={13} /> Fetch &amp; Analyze
                </button>
              </div>
            </div>
          </div>

          <div className="oc-card">
            <div className="oc-card-h">
              <span className="ocean-card-title"><Search size={14} /> ERDDAP Catalog Discovery</span>
            </div>
            <div className="oc-card-b">
              <form className="ocean-row" onSubmit={handleErddapSearch}>
                <div className="ocean-field">
                  <input
                    className="ocean-input"
                    value={erddapQuery}
                    onChange={e => setErddapQuery(e.target.value)}
                    placeholder="Search chlorophyll, sea surface temperature, currents, salinity…"
                  />
                </div>
                <button type="submit" className="ocean-btn ocean-btn-primary" disabled={Boolean(state.busyAction)}>
                  Search Catalog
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
                        onClick={() => void askAgent(`Check NOAA ERDDAP dataset ${item.dataset_id} (${item.title}) for our active ROI [${state.bbox.join(', ')}] and fetch a clean subset.`)}
                      >
                        <MessageSquare size={11} /> Use with Agent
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
