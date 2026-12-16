import { useState } from 'react';
import { Flame, Layers, LineChart, Radar, Waves } from 'lucide-react';
import { stagePromptInSession } from '../api/client';
import { FigureStage } from '../components/FigureStage';
import { MetricStrip } from '../components/MetricStrip';
import { executeStudioAction, patchStudio, showToast, StudioState, togglePinRun } from '../state/studioStore';

interface AnalysisPlotViewProps {
  state: StudioState;
  ctx: any;
}

const CMAP_SWATCHES = ['thermal', 'haline', 'dense', 'speed', 'balance', 'oxy', 'algae', 'deep'];

export function AnalysisPlotView({ state, ctx }: AnalysisPlotViewProps) {
  const sub = state.activeSubLab;
  const vars: any[] = (state.inspectMeta?.metadata?.variables || []).filter((v: any) => !String(v.name).toUpperCase().endsWith('_QC'));

  // Plot controls
  const [plotKind, setPlotKind] = useState<'map' | 'currents' | 'section' | 'timeseries'>('map');
  const [plotVar, setPlotVar] = useState('');
  const [uVar, setUVar] = useState('u');
  const [vVar, setVVar] = useState('v');
  const [bgVar, setBgVar] = useState('ssh');
  const [cmap, setCmap] = useState('');

  // Argo controls
  const [argoIdx, setArgoIdx] = useState('0');
  const [argoRefP, setArgoRefP] = useState('10');
  const [argoDelta, setArgoDelta] = useState('0.03');
  const [showTsFigure, setShowTsFigure] = useState(false);

  // Extremes controls
  const [eventMode, setEventMode] = useState<'mhw' | 'mcs' | 'hypoxia' | 'threshold'>('mhw');
  const [eventVar, setEventVar] = useState('');
  const [hypoxiaThresh, setHypoxiaThresh] = useState('2.0');

  // Evaluate controls
  const [obsVar, setObsVar] = useState('obs_sst');
  const [modelVarsText, setModelVarsText] = useState('model_xihe, model_hycom');
  const [climVar, setClimVar] = useState('climatology_sst');
  const [weightVar, setWeightVar] = useState('cell_area');

  const activeVar = plotVar || vars[0]?.name || 'sst';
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

  function findSiblingBenchmark(suffix: string): string {
    const match = state.datasets.find(d => d.name.includes(suffix));
    return match ? match.path : state.activePath;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <FigureStage
        imageUrl={currentImg}
        pdfUrl={currentPdf}
        caption={state.featuredCaption}
        runId={state.featuredRunId}
        pinned={Boolean(state.featuredRunId && state.pinnedRunIds.includes(state.featuredRunId))}
        onPin={state.featuredRunId ? () => void togglePinRun(state.featuredRunId) : undefined}
        onDiscuss={() => {
          const msg = `Review the oceanographic figure (${state.featuredCaption || state.activeSubLab}, run ${state.featuredRunId}) from "${state.activePath}". Interpret physical features, gradients, and limitations.`;
          const res = stagePromptInSession(ctx, state.sessionId, msg);
          showToast(res.ok ? 'Staged figure discussion in chat.' : (res.error || 'No active session.'));
        }}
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
          <Flame size={12} /> Extremes (MHW/O2)
        </button>
        <button type="button" aria-pressed={sub === 'evaluate'} onClick={() => patchStudio({ activeSubLab: 'evaluate' })}>
          <Radar size={12} /> Forecast Skill
        </button>
      </div>

      {sub === 'plots' && (
        <div className="ocean-card">
          <div className="ocean-card-header">
            <h3 className="ocean-card-title"><Layers size={14} /> Publication Graphics (cmocean)</h3>
          </div>
          <div className="ocean-row">
            <div className="ocean-field">
              <label>Plot Kind</label>
              <select className="ocean-select" value={plotKind} onChange={e => setPlotKind(e.target.value as any)}>
                <option value="map">Spatial Scalar Map</option>
                <option value="currents">Surface Currents (Quiver + Background)</option>
                <option value="section">Vertical Cross-Section</option>
                <option value="timeseries">Time Series</option>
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
                <div className="ocean-field"><label>u</label><input className="ocean-input" value={uVar} onChange={e => setUVar(e.target.value)} /></div>
                <div className="ocean-field"><label>v</label><input className="ocean-input" value={vVar} onChange={e => setVVar(e.target.value)} /></div>
                <div className="ocean-field"><label>Backdrop</label><input className="ocean-input" value={bgVar} onChange={e => setBgVar(e.target.value)} /></div>
              </>
            )}
          </div>
          <div className="ocean-row">
            <div className="ocean-field">
              <label>cmocean Colormap</label>
              <select className="ocean-select" value={cmap} onChange={e => setCmap(e.target.value)}>
                <option value="">Auto by CF standard_name</option>
                {CMAP_SWATCHES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <button
              type="button"
              className="ocean-btn ocean-btn-primary"
              style={{ marginTop: 18 }}
              disabled={!state.activePath || Boolean(state.busyAction)}
              onClick={() => void executeStudioAction('plot', {
                path: state.activePath,
                kind: plotKind,
                variable: activeVar,
                u_var: uVar,
                v_var: vVar,
                bg_var: bgVar,
                ...(cmap ? { cmap } : {}),
              })}
            >
              Render PNG &amp; PDF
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
          <div className="ocean-row">
            <div className="ocean-field"><label>Profile Index</label><input className="ocean-input" value={argoIdx} onChange={e => setArgoIdx(e.target.value)} /></div>
            <div className="ocean-field"><label>Ref Pressure (dbar)</label><input className="ocean-input" value={argoRefP} onChange={e => setArgoRefP(e.target.value)} /></div>
            <div className="ocean-field"><label>Delta sigma0 (kg/m^3)</label><input className="ocean-input" value={argoDelta} onChange={e => setArgoDelta(e.target.value)} /></div>
            <button
              type="button"
              className="ocean-btn ocean-btn-primary"
              style={{ marginTop: 18 }}
              disabled={Boolean(state.busyAction)}
              onClick={() => {
                const target = state.activePath.includes('argo') ? state.activePath : findSiblingBenchmark('argo');
                void executeStudioAction('argo', {
                  path: target,
                  profile_index: Number(argoIdx) || 0,
                  ref_pressure_dbar: Number(argoRefP) || 10,
                  density_threshold: Number(argoDelta) || 0.03,
                });
              }}
            >
              Run TEOS-10
            </button>
          </div>

          {argoRes?.summary && (
            <>
              <div className="ocean-row">
                <div className="ocean-segmented">
                  <button type="button" aria-pressed={!showTsFigure} onClick={() => setShowTsFigure(false)}>4-Panel Profile</button>
                  <button type="button" aria-pressed={showTsFigure} onClick={() => setShowTsFigure(true)}>T-S Isopycnal Diagram</button>
                </div>
              </div>
              <MetricStrip
                items={[
                  { label: 'MLD', value: argoRes.summary.mld_m, unit: 'm' },
                  { label: 'ILD', value: argoRes.summary.ild_m, unit: 'm' },
                  { label: 'BLT', value: argoRes.summary.blt_m, unit: 'm' },
                  { label: 'Thermocline', value: argoRes.summary.thermocline_m, unit: 'm' },
                  { label: 'OHC (0-300m)', value: argoRes.summary.ohc_0_300m_gj_m2 ?? '—', unit: 'GJ/m²' },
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
              disabled={Boolean(state.busyAction)}
              onClick={() => {
                const target = state.activePath.includes('mhw') ? state.activePath : findSiblingBenchmark('mhw');
                void executeStudioAction('events', {
                  path: target,
                  mode: eventMode,
                  variable: eventVar || (eventMode === 'hypoxia' ? 'o2' : 'sst'),
                  ...(eventMode === 'hypoxia' || eventMode === 'threshold' ? { threshold: Number(hypoxiaThresh) } : {}),
                });
              }}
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
                  ...(eventsRes.summary.baseline_years !== undefined
                    ? [{ label: 'Baseline', value: eventsRes.summary.baseline_years, unit: 'yr' }]
                    : []),
                  ...(eventsRes.summary.max_intensity_c !== undefined
                    ? [{ label: 'Max Intensity', value: eventsRes.summary.max_intensity_c, unit: '°C' }]
                    : []),
                ]}
              />
              {eventsRes.summary.events?.length > 0 && (
                <table className="ocean-table">
                  <thead>
                    <tr><th>Start</th><th>End</th><th>Days</th><th>Detail</th></tr>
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
            </>
          )}
        </div>
      )}

      {sub === 'evaluate' && (
        <div className="ocean-card">
          <div className="ocean-card-header">
            <h3 className="ocean-card-title">Multi-Model Forecast Skill &amp; Taylor Diagram</h3>
            <span className="ocean-pill ocean-pill-ok">Common-Mask Enforced</span>
          </div>
          <div className="ocean-row">
            <div className="ocean-field"><label>Obs Var</label><input className="ocean-input" value={obsVar} onChange={e => setObsVar(e.target.value)} /></div>
            <div className="ocean-field"><label>Model Vars (comma)</label><input className="ocean-input" value={modelVarsText} onChange={e => setModelVarsText(e.target.value)} /></div>
            <div className="ocean-field"><label>Climatology</label><input className="ocean-input" value={climVar} onChange={e => setClimVar(e.target.value)} /></div>
            <div className="ocean-field"><label>Area Weights</label><input className="ocean-input" value={weightVar} onChange={e => setWeightVar(e.target.value)} /></div>
          </div>
          <div className="ocean-row">
            <button
              type="button"
              className="ocean-btn ocean-btn-primary"
              disabled={Boolean(state.busyAction)}
              onClick={() => {
                const target = state.activePath.includes('hindcast') ? state.activePath : findSiblingBenchmark('hindcast');
                void executeStudioAction('evaluate', {
                  path: target,
                  obs_var: obsVar,
                  model_vars: modelVarsText.split(',').map(s => s.trim()).filter(Boolean),
                  ...(climVar ? { clim_var: climVar } : {}),
                  ...(weightVar ? { weight_var: weightVar } : {}),
                  common_mask: true,
                });
              }}
            >
              Evaluate &amp; Plot Taylor Diagram
            </button>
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
