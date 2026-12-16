import { useEffect, useState } from 'react';
import { Flame, Layers, LineChart, MessageSquare, Radar, Waves } from 'lucide-react';
import { sendToAgent } from '../api/client';
import { FigureStage } from '../components/FigureStage';
import { MetricStrip } from '../components/MetricStrip';
import { executeStudioAction, patchStudio, showToast, StudioState, togglePinRun } from '../state/studioStore';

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

export function AnalysisPlotView({ state, ctx }: AnalysisPlotViewProps) {
  const sub = state.activeSubLab;
  const meta = state.inspectMeta?.metadata;
  const vars: any[] = (meta?.variables || []).filter((v: any) => !String(v.name).toUpperCase().endsWith('_QC'));
  const dims = meta?.dimensions || {};
  const timeSteps = Number(dims.time || meta?.time_coverage?.steps || 1);
  const depthLevels = Number(dims.depth || dims.zlev || 1);

  // Plot controls
  const [plotKind, setPlotKind] = useState<'map' | 'currents' | 'section' | 'timeseries'>('map');
  const [plotVar, setPlotVar] = useState('');
  const [uVar, setUVar] = useState('u');
  const [vVar, setVVar] = useState('v');
  const [bgVar, setBgVar] = useState('ssh');
  const [cmap, setCmap] = useState('');
  const [contours, setContours] = useState(true);
  const [sectionAxis, setSectionAxis] = useState<'lon' | 'lat'>('lon');
  const [sliceIndex, setSliceIndex] = useState(25);

  // Explicit per-lab dataset selection (NEVER silently hijack user's active file!)
  const [argoPath, setArgoPath] = useState('');
  const [argoIdx, setArgoIdx] = useState('0');
  const [argoRefP, setArgoRefP] = useState('10');
  const [argoDelta, setArgoDelta] = useState('0.03');
  const [showTsFigure, setShowTsFigure] = useState(false);

  const [extremesPath, setExtremesPath] = useState('');
  const [eventMode, setEventMode] = useState<'mhw' | 'mcs' | 'hypoxia' | 'threshold'>('mhw');
  const [eventVar, setEventVar] = useState('');
  const [hypoxiaThresh, setHypoxiaThresh] = useState('2.0');

  const [evalPath, setEvalPath] = useState('');
  const [obsVar, setObsVar] = useState('obs_sst');
  const [modelVarsText, setModelVarsText] = useState('model_xihe, model_hycom');
  const [climVar, setClimVar] = useState('climatology_sst');
  const [weightVar, setWeightVar] = useState('cell_area');

  const activeVar = plotVar || vars[0]?.name || 'sst';
  const selectedVarMeta = vars.find((v: any) => v.name === activeVar);
  const vertName: string | null = meta?.vertical_coordinate?.name || (dims.depth ? 'depth' : dims.zlev ? 'zlev' : null);
  const hasDepthForVar = Boolean(vertName && selectedVarMeta?.dims?.includes(vertName) && depthLevels > 1);
  const varWithDepth = vars.find((v: any) => vertName && Array.isArray(v.dims) && v.dims.includes(vertName));
  const coordVals = meta?.coord_values || {};

  const isActiveRealOrProfile = Boolean(
    state.activePath
    && (meta?.grid_geometry === 'profile_collection' || /[\\/][DRA]\d{7}_\d{3}\.nc$/i.test(state.activePath) || /argo/i.test(state.activePath)),
  );
  const defaultArgoPath = isActiveRealOrProfile
    ? state.activePath
    : (state.datasets.find(d => /[\\/]?[DRA]\d{7}_\d{3}\.nc$/i.test(d.name))?.path
      || state.datasets.find(d => /argo/i.test(d.name))?.path
      || state.activePath);
  const defaultExtremesPath = state.datasets.find(d => /mhw|extremes|timeseries/i.test(d.name))?.path || state.activePath;
  const defaultEvalPath = state.datasets.find(d => /hindcast|eval|forecast/i.test(d.name))?.path || state.activePath;
  const argoTargetPath = argoPath || defaultArgoPath;
  const extremesTargetPath = extremesPath || defaultExtremesPath;
  const evalTargetPath = evalPath || defaultEvalPath;

  const varSig = vars.map((v: any) => v.name).join(',');
  useEffect(() => {
    if (vars.length > 0 && plotVar && !vars.some((v: any) => v.name === plotVar)) {
      setPlotVar(vars[0].name);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.activePath, varSig]);

  useEffect(() => {
    if (plotKind === 'section' && !hasDepthForVar && varWithDepth) {
      setPlotVar(varWithDepth.name);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plotKind, vertName, varSig]);

  const argoRes = state.lastResults.argo;
  const eventsRes = state.lastResults.events;
  const evalRes = state.lastResults.evaluate;

  const currentImg =
    sub === 'argo' && showTsFigure && argoRes?.artifact_urls?.ts_figure_png
      ? argoRes.artifact_urls.ts_figure_png
      : state.featuredFigureUrl;
  const currentPdf =
    sub === 'argo' && showTsFigure && argoRes?.artifact_urls?.ts_figure_pdf
      ? argoRes.artifact_urls.ts_figure_pdf
      : state.featuredPdfUrl;

  async function askAgent(prompt: string) {
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? 'Asked Ocean Scientist in chat.' : res.ok ? 'Staged prompt in chat.' : (res.error || 'No active session.'));
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <FigureStage
        imageUrl={currentImg}
        pdfUrl={currentPdf}
        caption={sub === 'argo' && showTsFigure ? 'TEOS-10 T-S Isopycnal Diagram' : state.featuredCaption}
        runId={state.featuredRunId}
        pinned={Boolean(state.featuredRunId && state.pinnedRunIds.includes(state.featuredRunId))}
        onPin={state.featuredRunId ? () => void togglePinRun(state.featuredRunId) : undefined}
        onDiscuss={() => void askAgent(
          `Review the oceanographic figure (${state.featuredCaption || state.activeSubLab}) from "${state.activePath || 'active dataset'}". Interpret physical features, vertical/lateral gradients, and caveats.`,
        )}
      />

      {/* Segmented Lab Switcher */}
      <div className="ocean-segmented" role="group" aria-label="Science Labs">
        <button type="button" aria-pressed={sub === 'plots'} onClick={() => patchStudio({ activeSubLab: 'plots' })}>
          <LineChart size={12} /> Ocean Plots
        </button>
        <button type="button" aria-pressed={sub === 'argo'} onClick={() => patchStudio({ activeSubLab: 'argo' })}>
          <Waves size={12} /> Argo TEOS-10
        </button>
        <button type="button" aria-pressed={sub === 'extremes'} onClick={() => patchStudio({ activeSubLab: 'extremes' })}>
          <Flame size={12} /> Extremes
        </button>
        <button type="button" aria-pressed={sub === 'evaluate'} onClick={() => patchStudio({ activeSubLab: 'evaluate' })}>
          <Radar size={12} /> Forecast Skill
        </button>
      </div>

      {sub === 'plots' && (
        <div className="ocean-card">
          <div className="ocean-card-header">
            <h3 className="ocean-card-title"><Layers size={14} /> 4D Oceanographic Graphics</h3>
          </div>
          <div className="ocean-row">
            <div className="ocean-field">
              <label>Plot Kind</label>
              <select className="ocean-select" value={plotKind} onChange={e => setPlotKind(e.target.value as any)}>
                <option value="map">Spatial Scalar Map</option>
                <option value="currents">Surface Currents (Vectors)</option>
                <option value="section">Vertical Cross-Section</option>
                <option value="timeseries">Area-Weighted Time Series</option>
              </select>
            </div>
            {plotKind !== 'currents' ? (
              <div className="ocean-field">
                <label>Variable</label>
                <select className="ocean-select" value={activeVar} onChange={e => setPlotVar(e.target.value)}>
                  {vars.length === 0 ? <option value="sst">sst</option> : vars.map(v => <option key={v.name} value={v.name}>{v.name}</option>)}
                </select>
              </div>
            ) : (
              <>
                <div className="ocean-field" style={{ minWidth: 80 }}><label>Zonal (u)</label><input className="ocean-input" value={uVar} onChange={e => setUVar(e.target.value)} /></div>
                <div className="ocean-field" style={{ minWidth: 80 }}><label>Meridional (v)</label><input className="ocean-input" value={vVar} onChange={e => setVVar(e.target.value)} /></div>
                <div className="ocean-field" style={{ minWidth: 90 }}><label>Scalar Backdrop</label><input className="ocean-input" value={bgVar} onChange={e => setBgVar(e.target.value)} /></div>
              </>
            )}
          </div>

          {/* Interactive 4D time / depth / transect controls */}
          {(timeSteps > 1 || hasDepthForVar || plotKind === 'section') && (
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
              {hasDepthForVar && (plotKind === 'map' || plotKind === 'currents') && (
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
                    <select className="ocean-select" value={sectionAxis} onChange={e => setSectionAxis(e.target.value as 'lon' | 'lat')}>
                      <option value="lon">Zonal (along Longitude)</option>
                      <option value="lat">Meridional (along Latitude)</option>
                    </select>
                  </div>
                  <div className="ocean-field">
                    <label>
                      {sectionAxis === 'lon' ? 'Transect Latitude' : 'Transect Longitude'}
                      {(() => {
                        const arr = sectionAxis === 'lon' ? coordVals.lat : coordVals.lon;
                        const val = Array.isArray(arr) ? arr[Math.min(sliceIndex, Math.max(0, arr.length - 1))] : undefined;
                        if (val === undefined) return ` (slice ${sliceIndex})`;
                        const unit = sectionAxis === 'lon' ? (val >= 0 ? '°N' : '°S') : (val >= 0 ? '°E' : '°W');
                        return `: ${Math.abs(val).toFixed(2)}${unit}`;
                      })()}
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(10, Number((sectionAxis === 'lon' ? dims.lat : dims.lon) || 40) - 1)}
                      value={sliceIndex}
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

          {/* Visual cmocean perceptual colormap swatch picker */}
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
              disabled={!state.activePath || Boolean(state.busyAction)}
              onClick={() => void executeStudioAction('plot', {
                path: state.activePath,
                kind: plotKind,
                variable: activeVar,
                u_var: uVar,
                v_var: vVar,
                bg_var: bgVar,
                time_index: state.activeTimeIndex,
                depth_index: state.activeDepthIndex,
                axis: sectionAxis,
                slice_index: sliceIndex,
                contours,
                ...(cmap ? { cmap } : {}),
              })}
            >
              Render Figure (PNG &amp; PDF)
            </button>
          </div>
        </div>
      )}

      {sub === 'argo' && (
        <div className="ocean-card">
          <div className="ocean-card-header">
            <h3 className="ocean-card-title">TEOS-10 Argo Hydrography</h3>
            <span className="ocean-pill ocean-pill-ok">Adjusted + QC 1/2</span>
          </div>
          {state.datasets.length > 0 && (
            <div className="ocean-field">
              <label>Argo Profile Dataset</label>
              <select className="ocean-select" value={argoTargetPath} onChange={e => setArgoPath(e.target.value)}>
                {state.datasets.map(d => (
                  <option key={d.path} value={d.path}>{d.name}</option>
                ))}
              </select>
            </div>
          )}
          <div className="ocean-row">
            <div className="ocean-field"><label>Profile Index</label><input className="ocean-input" value={argoIdx} onChange={e => setArgoIdx(e.target.value)} /></div>
            <div className="ocean-field"><label>Ref Pressure (dbar)</label><input className="ocean-input" value={argoRefP} onChange={e => setArgoRefP(e.target.value)} /></div>
            <div className="ocean-field"><label>Δσ₀ (kg m⁻³)</label><input className="ocean-input" value={argoDelta} onChange={e => setArgoDelta(e.target.value)} /></div>
            <button
              type="button"
              className="ocean-btn ocean-btn-primary"
              style={{ marginTop: 18 }}
              disabled={!argoTargetPath || Boolean(state.busyAction)}
              onClick={() => void executeStudioAction('argo', {
                path: argoTargetPath,
                profile_index: Number(argoIdx) || 0,
                ref_pressure_dbar: Number(argoRefP) || 10,
                density_threshold: Number(argoDelta) || 0.03,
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
                  onClick={() => void askAgent(`Interpret this Argo TEOS-10 profile at (${argoRes.summary.lat}, ${argoRes.summary.lon}): MLD=${argoRes.summary.mld_m} m, ILD=${argoRes.summary.ild_m} m, BLT=${argoRes.summary.blt_m} m, thermocline=${argoRes.summary.thermocline_m} m, OHC_300m=${argoRes.summary.ohc_0_300m_gj_m2} GJ/m^2.`)}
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
        </div>
      )}

      {sub === 'extremes' && (
        <div className="ocean-card">
          <div className="ocean-card-header">
            <h3 className="ocean-card-title">Ocean Extremes (Hobday MHW &amp; Hypoxia)</h3>
          </div>
          {state.datasets.length > 0 && (
            <div className="ocean-field">
              <label>Time-Series or Gridded Dataset</label>
              <select className="ocean-select" value={extremesTargetPath} onChange={e => setExtremesPath(e.target.value)}>
                {state.datasets.map(d => (
                  <option key={d.path} value={d.path}>{d.name}</option>
                ))}
              </select>
            </div>
          )}
          <div className="ocean-row">
            <div className="ocean-field">
              <label>Event Mode</label>
              <select className="ocean-select" value={eventMode} onChange={e => setEventMode(e.target.value as any)}>
                <option value="mhw">Marine Heatwave (Hobday P90)</option>
                <option value="mcs">Marine Cold Spell (Hobday P10)</option>
                <option value="hypoxia">Dissolved Oxygen Hypoxia</option>
                <option value="threshold">Fixed Threshold Exceedance</option>
              </select>
            </div>
            <div className="ocean-field">
              <label>Variable</label>
              <input className="ocean-input" value={eventVar || (eventMode === 'hypoxia' ? 'o2' : 'sst')} onChange={e => setEventVar(e.target.value)} />
            </div>
            {(eventMode === 'hypoxia' || eventMode === 'threshold') && (
              <div className="ocean-field">
                <label>Threshold</label>
                <input className="ocean-input" value={hypoxiaThresh} onChange={e => setHypoxiaThresh(e.target.value)} />
              </div>
            )}
            <button
              type="button"
              className="ocean-btn ocean-btn-primary"
              style={{ marginTop: 18 }}
              disabled={!extremesTargetPath || Boolean(state.busyAction)}
              onClick={() => void executeStudioAction('events', {
                path: extremesTargetPath,
                mode: eventMode,
                variable: eventVar || (eventMode === 'hypoxia' ? 'o2' : 'sst'),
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
              )}
              <div className="ocean-row">
                <button
                  type="button"
                  className="ocean-btn ocean-btn-sm"
                  onClick={() => void askAgent(`Analyze the detected ${eventMode.toUpperCase()} events in "${extremesTargetPath}": ${eventsRes.summary.event_count} events over ${eventsRes.summary.baseline_years || ''} yr, peak intensity +${eventsRes.summary.max_intensity_c || ''} °C. Discuss physical drivers and onset/decline asymmetry.`)}
                >
                  <MessageSquare size={12} /> Discuss Drivers with Agent
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {sub === 'evaluate' && (
        <div className="ocean-card">
          <div className="ocean-card-header">
            <h3 className="ocean-card-title">Multi-Model Forecast Skill &amp; Taylor Diagram</h3>
            <span className="ocean-pill ocean-pill-ok">Common-Mask + Area Weighted</span>
          </div>
          {state.datasets.length > 0 && (
            <div className="ocean-field">
              <label>Aligned Hindcast Dataset</label>
              <select className="ocean-select" value={evalTargetPath} onChange={e => setEvalPath(e.target.value)}>
                {state.datasets.map(d => (
                  <option key={d.path} value={d.path}>{d.name}</option>
                ))}
              </select>
            </div>
          )}
          <div className="ocean-grid-2">
            <div className="ocean-field"><label>Observation Variable</label><input className="ocean-input" value={obsVar} onChange={e => setObsVar(e.target.value)} /></div>
            <div className="ocean-field"><label>Model Variables (comma-separated)</label><input className="ocean-input" value={modelVarsText} onChange={e => setModelVarsText(e.target.value)} /></div>
            <div className="ocean-field"><label>Climatology Variable</label><input className="ocean-input" value={climVar} onChange={e => setClimVar(e.target.value)} /></div>
            <div className="ocean-field"><label>Cell Area Weight Variable</label><input className="ocean-input" value={weightVar} onChange={e => setWeightVar(e.target.value)} /></div>
          </div>
          <div className="ocean-row">
            <button
              type="button"
              className="ocean-btn ocean-btn-primary"
              disabled={!evalTargetPath || Boolean(state.busyAction)}
              onClick={() => void executeStudioAction('evaluate', {
                path: evalTargetPath,
                obs_var: obsVar,
                model_vars: modelVarsText.split(',').map(s => s.trim()).filter(Boolean),
                ...(climVar ? { clim_var: climVar } : {}),
                ...(weightVar ? { weight_var: weightVar } : {}),
                common_mask: true,
              })}
            >
              Evaluate &amp; Plot Taylor Diagram
            </button>
            {evalRes?.summary?.models && (
              <button
                type="button"
                className="ocean-btn ocean-btn-sm"
                onClick={() => void askAgent(`Interpret the multi-model Taylor evaluation for "${evalTargetPath}" (best RMSE: ${evalRes.summary.best_rmse_model}). Compare Bias, cRMSE, correlation, and Murphy Skill Score across models.`)}
              >
                <MessageSquare size={12} /> Compare Models with Agent
              </button>
            )}
          </div>

          {evalRes?.summary?.models && (
            <table className="ocean-table">
              <thead>
                <tr><th>Model</th><th>N</th><th>Bias</th><th>RMSE</th><th>r</th><th>Skill</th></tr>
              </thead>
              <tbody>
                {Object.entries(evalRes.summary.models).map(([name, m]: [string, any]) => (
                  <tr key={name}>
                    <td>
                      <strong className="ocean-mono">{name}</strong>
                      {name === evalRes.summary.best_rmse_model && <span className="ocean-pill ocean-pill-ok" style={{ marginLeft: 6 }}>Best</span>}
                    </td>
                    <td className="ocean-mono">{m.n_paired}</td>
                    <td className="ocean-mono">{m.bias}</td>
                    <td className="ocean-mono">{m.rmse}</td>
                    <td className="ocean-mono">{m.pearson_r}</td>
                    <td className="ocean-mono">{m.skill_score}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
