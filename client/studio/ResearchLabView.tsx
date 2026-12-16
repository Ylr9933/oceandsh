import { FormEvent, useState } from 'react';
import { BookOpen, CheckCircle2, Code2, Copy, FlaskConical, FolderDown, MessageSquare, Sparkles } from 'lucide-react';
import { oceanApi, sendToAgent } from '../api/client';
import { MetricStrip } from '../components/MetricStrip';
import { executeStudioAction, patchStudio, showToast, StudioState } from '../state/studioStore';
import { highlightCodeLines } from '../utils/formatters';

interface ResearchLabViewProps {
  state: StudioState;
  ctx: any;
}

const REPRO_METRIC_OPTIONS = [
  { value: 'mld_m', label: 'Mixed Layer Depth (m)' },
  { value: 'blt_m', label: 'Barrier Layer Thickness (m)' },
  { value: 'ohc_0_300m_gj_m2', label: 'Upper OHC 0–300m (GJ m⁻²)' },
  { value: 'mean', label: 'Area-Weighted Mean' },
  { value: 'event_count', label: 'Extreme Event Count' },
  { value: 'max_intensity_c', label: 'Peak MHW Intensity (°C)' },
];

export function ResearchLabView({ state, ctx }: ResearchLabViewProps) {
  const sub = state.activeResearchSub;

  const [ogQuery, setOgQuery] = useState('South China Sea spring warm pool formation and decay');
  const [ogMode, setOgMode] = useState<'search_papers' | 'search_events' | 'search_evidence'>('search_papers');

  const [paperTitle, setPaperTitle] = useState('South China Sea Spring Warm Pool & Argo MLD Benchmark');
  const [reproMetric, setReproMetric] = useState('mld_m');
  const [reproExpected, setReproExpected] = useState('35.0');
  const [reproTol, setReproTol] = useState('3.0');
  const [selectedManifest, setSelectedManifest] = useState('');

  const [codeTask, setCodeTask] = useState<'inspect' | 'plot_sst' | 'plot_currents' | 'argo_mld_ts' | 'mhw_hobday' | 'forecast_eval'>('plot_sst');
  const [codeLang, setCodeLang] = useState<'python' | 'matlab'>('python');

  const ogRes = state.lastResults.oceangraph;
  const reproRes = state.lastResults.reproduce;
  const codeRes = state.lastResults.code;
  const candidateRuns = state.runs.filter(r => ['argo', 'evaluate', 'summary', 'events'].includes(r.action));
  const targetManifest = selectedManifest || candidateRuns[0]?.manifestPath || state.runs[0]?.manifestPath || '';

  async function askAgent(prompt: string) {
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? 'Asked Ocean Scientist in chat.' : res.ok ? 'Staged prompt in chat.' : (res.error || 'No active session.'));
  }

  function handleSearchOceanGraph(ev: FormEvent) {
    ev.preventDefault();
    if (state.busyAction) return;
    void executeStudioAction('oceangraph', { mode: ogMode, query: ogQuery, top_k: 6 });
  }

  async function saveScriptToWorkspace() {
    if (!codeRes?.code) return;
    const text = codeLang === 'python' ? codeRes.code.python : codeRes.code.matlab;
    const filename = `${codeTask}.${codeLang === 'python' ? 'py' : 'm'}`;
    const saved = await oceanApi('save_script', { body: { filename, content: text, cwd: state.cwd || undefined } });
    showToast(`Saved script to ${saved.relativePath}`);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="ocean-segmented" role="group" aria-label="Research tools">
        <button type="button" aria-pressed={sub === 'oceangraph'} onClick={() => patchStudio({ activeResearchSub: 'oceangraph' })}>
          <BookOpen size={12} /> Literature &amp; XiHe
        </button>
        <button type="button" aria-pressed={sub === 'reproduce'} onClick={() => patchStudio({ activeResearchSub: 'reproduce' })}>
          <FlaskConical size={12} /> Paper Replication
        </button>
        <button type="button" aria-pressed={sub === 'code'} onClick={() => patchStudio({ activeResearchSub: 'code' })}>
          <Code2 size={12} /> Python / MATLAB
        </button>
      </div>

      {sub === 'oceangraph' && (
        <div className="ocean-card">
          <div className="ocean-card-header">
            <h3 className="ocean-card-title">OceanGraph Knowledge &amp; XiHe Integration</h3>
            <span className={`ocean-pill ${state.statusInfo?.health?.oceangraph_installed ? 'ocean-pill-ok' : 'ocean-pill-warn'}`}>
              {state.statusInfo?.health?.oceangraph_installed ? 'OceanGraph Linked' : 'Local Only'}
            </span>
          </div>
          <form onSubmit={handleSearchOceanGraph} className="ocean-row">
            <div className="ocean-field" style={{ flex: 2 }}>
              <label>Scientific Query</label>
              <input className="ocean-input" value={ogQuery} onChange={e => setOgQuery(e.target.value)} />
            </div>
            <div className="ocean-field" style={{ flex: 1 }}>
              <label>Scope</label>
              <select className="ocean-select" value={ogMode} onChange={e => setOgMode(e.target.value as any)}>
                <option value="search_papers">Papers &amp; Sections</option>
                <option value="search_events">Maritime &amp; Ocean News</option>
                <option value="search_evidence">Combined Evidence</option>
              </select>
            </div>
          </form>
          <div className="ocean-row">
            <button
              type="button"
              className="ocean-btn ocean-btn-primary"
              disabled={Boolean(state.busyAction)}
              onClick={() => void executeStudioAction('oceangraph', { mode: ogMode, query: ogQuery, top_k: 6 })}
            >
              Search Ocean Literature
            </button>
            <button
              type="button"
              className="ocean-btn"
              onClick={() => void askAgent(`Use oceangraph-bridge to investigate: "${ogQuery}". Ground scientific claims in retrieved papers and compare against our active dataset (${state.activePath || 'none'}).`)}
            >
              <Sparkles size={12} /> Ground Claims with Agent
            </button>
            {state.activePath && (
              <button
                type="button"
                className="ocean-btn"
                disabled={Boolean(state.busyAction)}
                onClick={() => void executeStudioAction('oceangraph', { mode: 'xihe_forecast_inspect', path: state.activePath }).then(r => {
                  if (r) showToast('Inspected forecast compatibility.');
                })}
              >
                Inspect Forecast Field
              </button>
            )}
          </div>

          {ogRes?.warnings?.length > 0 && (
            <div className="ocean-warning-box">
              {ogRes.warnings.map((w: string) => <div key={w}>{w}</div>)}
            </div>
          )}

          {ogRes?.summary?.mode === 'xihe_forecast_inspect' && (
            <div className="ocean-card" style={{ padding: 10 }}>
              <div className="ocean-card-header">
                <h4 className="ocean-card-title">XiHe Forecast Compatibility</h4>
                <span className={`ocean-pill ${ogRes.summary.xihe_compatible ? 'ocean-pill-ok' : 'ocean-pill-warn'}`}>
                  {ogRes.summary.xihe_compatible ? 'XiHe Fields Detected' : 'Check Variables'}
                </span>
              </div>
              <MetricStrip
                items={[
                  { label: 'SSH Field', value: ogRes.summary.detected_fields?.ssh || '—' },
                  { label: 'SST Field', value: ogRes.summary.detected_fields?.sst || '—' },
                  { label: 'Zonal (u)', value: ogRes.summary.detected_fields?.u || '—' },
                  { label: 'Meridional (v)', value: ogRes.summary.detected_fields?.v || '—' },
                ]}
              />
              <div className="ocean-row" style={{ marginTop: 6 }}>
                <button
                  type="button"
                  className="ocean-btn ocean-btn-sm ocean-btn-primary"
                  onClick={() => {
                    patchStudio({ activeTab: 'analysis', activeSubLab: 'plots' });
                    void executeStudioAction('plot', {
                      path: state.activePath,
                      kind: ogRes.summary.detected_fields?.u ? 'currents' : 'map',
                      variable: ogRes.summary.detected_fields?.sst || 'sst',
                      u_var: ogRes.summary.detected_fields?.u || 'u',
                      v_var: ogRes.summary.detected_fields?.v || 'v',
                      bg_var: ogRes.summary.detected_fields?.ssh || 'ssh',
                    });
                  }}
                >
                  Visualize Forecast Field
                </button>
                <button
                  type="button"
                  className="ocean-btn ocean-btn-sm"
                  onClick={() => patchStudio({ activeTab: 'analysis', activeSubLab: 'evaluate' })}
                >
                  Open Forecast Skill Lab
                </button>
              </div>
            </div>
          )}

          {Array.isArray(ogRes?.citations) && ogRes.citations.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {ogRes.citations.map((cit: any, idx: number) => (
                <div key={idx} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid var(--oc-border)', background: 'var(--oc-surface)' }}>
                  <div style={{ fontWeight: 600 }}>{cit.title || cit.id || `Source #${idx + 1}`}</div>
                  <div className="ocean-muted" style={{ fontSize: 11 }}>{cit.year || ''} {cit.source || ''}</div>
                  {cit.snippet && <div style={{ marginTop: 4, fontSize: 12 }}>{String(cit.snippet).slice(0, 220)}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {sub === 'reproduce' && (
        <div className="ocean-card">
          <div className="ocean-card-header">
            <h3 className="ocean-card-title"><FlaskConical size={14} /> Paper-to-Experiment Replication</h3>
          </div>
          <div className="ocean-row">
            <div className="ocean-field">
              <label>Paper / Method Reference</label>
              <input className="ocean-input" value={paperTitle} onChange={e => setPaperTitle(e.target.value)} />
            </div>
            <button
              type="button"
              className="ocean-btn"
              style={{ marginTop: 18 }}
              disabled={Boolean(state.busyAction)}
              onClick={() => void executeStudioAction('reproduce', {
                mode: 'plan',
                paper: paperTitle,
                bbox: state.bbox,
                metric: reproMetric,
                expected: Number(reproExpected),
                tolerance: Number(reproTol),
              }).then(r => { if (r) showToast('Structured replication plan ready.'); })}
            >
              Structure Protocol
            </button>
          </div>

          {reproRes?.plan && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 8, border: '1px solid var(--oc-border)', background: 'var(--oc-surface)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: 12.5 }}>Replication Protocol: {reproRes.plan.confirmed_specs?.paper || paperTitle}</strong>
                <button
                  type="button"
                  className="ocean-btn ocean-btn-sm ocean-btn-primary"
                  onClick={() => void askAgent(`Execute this oceanographic replication protocol for "${reproRes.plan.confirmed_specs?.paper || paperTitle}" over ROI [${state.bbox.join(', ')}] and check ${reproMetric} against ${reproExpected} +/- ${reproTol}.`)}
                >
                  Run Protocol with Agent
                </button>
              </div>
              <div className="ocean-grid-2">
                <div>
                  <div className="ocean-kpi-label">Confirmed From Paper</div>
                  <div className="ocean-muted" style={{ fontSize: 11.5 }}>
                    ROI: [{(reproRes.plan.confirmed_specs?.region_bbox || state.bbox).join(', ')}] · Metric: {reproRes.plan.confirmed_specs?.target_metric || reproMetric}
                  </div>
                </div>
                <div>
                  <div className="ocean-kpi-label">Inferred Physical Defaults</div>
                  <div className="ocean-muted" style={{ fontSize: 11.5 }}>
                    {Array.isArray(reproRes.plan.inferred_defaults)
                      ? reproRes.plan.inferred_defaults.slice(0, 2).join('; ')
                      : reproRes.plan.inferred_defaults && typeof reproRes.plan.inferred_defaults === 'object'
                        ? Object.values(reproRes.plan.inferred_defaults).slice(0, 2).join(' · ')
                        : 'IOOS QARTOD · cos(latitude) weighting'}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="ocean-row">
            <div className="ocean-field" style={{ flex: 2 }}>
              <label>Recorded Finding to Verify</label>
              <select className="ocean-select" value={targetManifest} onChange={e => setSelectedManifest(e.target.value)}>
                {state.runs.length === 0 ? <option value="">Run an analysis first…</option> : state.runs.filter(r => r.action !== 'code' && r.action !== 'report').map(r => (
                  <option key={r.runId} value={r.manifestPath}>{r.humanTitle || r.action} ({r.createdAt?.slice(11, 19) || r.runId})</option>
                ))}
              </select>
            </div>
            <div className="ocean-field">
              <label>Target Metric</label>
              <select className="ocean-select" value={reproMetric} onChange={e => setReproMetric(e.target.value)}>
                {REPRO_METRIC_OPTIONS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </div>
            <div className="ocean-field"><label>Expected</label><input className="ocean-input" value={reproExpected} onChange={e => setReproExpected(e.target.value)} /></div>
            <div className="ocean-field"><label>Tolerance</label><input className="ocean-input" value={reproTol} onChange={e => setReproTol(e.target.value)} /></div>
          </div>

          <div className="ocean-row">
            <button
              type="button"
              className="ocean-btn ocean-btn-primary"
              disabled={!targetManifest || Boolean(state.busyAction)}
              onClick={() => void executeStudioAction('reproduce', {
                mode: 'replay',
                manifest_path: targetManifest,
                metric: reproMetric,
                expected: Number(reproExpected),
                tolerance: Number(reproTol),
              })}
            >
              Verify Against Reference
            </button>
            <button
              type="button"
              className="ocean-btn"
              onClick={() => void askAgent(`Use ocean-reproduction for "${paperTitle}" and check metric "${reproMetric}" against ${reproExpected} +/- ${reproTol}. Explain any physical discrepancies.`)}
            >
              <MessageSquare size={12} /> Audit with Agent
            </button>
          </div>

          {reproRes?.summary?.mode === 'replay' && (
            <MetricStrip
              items={[
                { label: 'Outcome', value: reproRes.summary.passed ? 'MATCHED' : 'DEVIATION' },
                { label: 'Reference', value: reproRes.summary.expected },
                { label: 'Computed', value: reproRes.summary.actual },
                { label: 'Diff', value: reproRes.summary.abs_diff },
                { label: 'Input Files', value: reproRes.summary.input_hashes_verified ? 'Unchanged' : 'Modified' },
              ]}
            />
          )}
        </div>
      )}

      {sub === 'code' && (
        <div className="ocean-card">
          <div className="ocean-card-header">
            <h3 className="ocean-card-title"><Code2 size={14} /> Reproducible Analysis Scripts</h3>
            {codeRes?.code?.audit && (
              <span className={`ocean-pill ${codeRes.code.audit.syntax_valid ? 'ocean-pill-ok' : 'ocean-pill-alert'}`}>
                <CheckCircle2 size={11} /> {codeRes.code.audit.syntax_valid ? 'Syntax & Physics Checked' : 'Check Syntax'}
              </span>
            )}
          </div>
          <div className="ocean-row">
            <div className="ocean-field">
              <label>Scientific Template</label>
              <select className="ocean-select" value={codeTask} onChange={e => setCodeTask(e.target.value as any)}>
                <option value="inspect">CF-1.10 Dataset Inspection</option>
                <option value="plot_sst">Area-Weighted SST &amp; cmocean Map</option>
                <option value="plot_currents">Geostrophic Current Quiver Map</option>
                <option value="argo_mld_ts">Argo TEOS-10 MLD &amp; QC Filter</option>
                <option value="mhw_hobday">Seasonal Hobday MHW Detection</option>
                <option value="forecast_eval">Area-Weighted Forecast Skill</option>
              </select>
            </div>
            <div className="ocean-segmented" style={{ marginTop: 18 }}>
              <button type="button" aria-pressed={codeLang === 'python'} onClick={() => setCodeLang('python')}>Python</button>
              <button type="button" aria-pressed={codeLang === 'matlab'} onClick={() => setCodeLang('matlab')}>MATLAB</button>
            </div>
            <button
              type="button"
              className="ocean-btn ocean-btn-primary"
              style={{ marginTop: 18 }}
              disabled={Boolean(state.busyAction)}
              onClick={() => void executeStudioAction('code', {
                task: codeTask,
                path: state.activePath || 'ocean_dataset.nc',
              })}
            >
              Generate Script
            </button>
          </div>

          {codeRes?.code && (
            <>
              <pre className="ocean-code">
                {highlightCodeLines(codeLang === 'python' ? codeRes.code.python : codeRes.code.matlab, codeLang)}
              </pre>
              <div className="ocean-row">
                <button
                  type="button"
                  className="ocean-btn ocean-btn-sm"
                  onClick={() => {
                    const text = codeLang === 'python' ? codeRes.code.python : codeRes.code.matlab;
                    void navigator.clipboard?.writeText(text);
                    showToast(`Copied ${codeLang.toUpperCase()} script.`);
                  }}
                >
                  <Copy size={12} /> Copy
                </button>
                <button
                  type="button"
                  className="ocean-btn ocean-btn-sm"
                  onClick={() => void saveScriptToWorkspace()}
                >
                  <FolderDown size={12} /> Save to Workspace
                </button>
                <button
                  type="button"
                  className="ocean-btn ocean-btn-sm ocean-btn-primary"
                  onClick={() => void askAgent(`Adapt and run this ${codeLang.toUpperCase()} workflow on "${state.activePath || 'our active dataset'}", verifying CF units and cos(lat) weighting.`)}
                >
                  <MessageSquare size={12} /> Refine &amp; Run with Agent
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
