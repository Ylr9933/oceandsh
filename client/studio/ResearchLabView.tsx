import { useState } from 'react';
import { BookOpen, CheckCircle2, Code2, Copy, FlaskConical, MessageSquare, Sparkles } from 'lucide-react';
import { stagePromptInSession } from '../api/client';
import { MetricStrip } from '../components/MetricStrip';
import { executeStudioAction, patchStudio, showToast, StudioState } from '../state/studioStore';

interface ResearchLabViewProps {
  state: StudioState;
  ctx: any;
}

export function ResearchLabView({ state, ctx }: ResearchLabViewProps) {
  const sub = state.activeResearchSub;

  // OceanGraph state
  const [ogQuery, setOgQuery] = useState('South China Sea spring warm pool formation and decay');
  const [ogMode, setOgMode] = useState<'search_papers' | 'search_events' | 'search_evidence'>('search_papers');

  // Paper reproduction state
  const [paperTitle, setPaperTitle] = useState('South China Sea Spring Warm Pool & Argo MLD Benchmark');
  const [reproMetric, setReproMetric] = useState('mld_m');
  const [reproExpected, setReproExpected] = useState('35.0');
  const [reproTol, setReproTol] = useState('3.0');
  const [selectedManifest, setSelectedManifest] = useState('');

  // Codegen state
  const [codeTask, setCodeTask] = useState<'inspect' | 'plot_sst' | 'plot_currents' | 'argo_mld_ts' | 'mhw_hobday' | 'forecast_eval'>('plot_sst');
  const [codeLang, setCodeLang] = useState<'python' | 'matlab'>('python');

  const ogRes = state.lastResults.oceangraph;
  const reproRes = state.lastResults.reproduce;
  const codeRes = state.lastResults.code;
  const targetManifest = selectedManifest || state.runs.find(r => ['argo', 'evaluate', 'summary'].includes(r.action))?.manifestPath || state.runs[0]?.manifestPath || '';

  function sendWorkflowPrompt(prompt: string) {
    const res = stagePromptInSession(ctx, state.sessionId, prompt);
    showToast(res.ok ? 'Staged research workflow in chat composer.' : (res.error || 'No active session.'));
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="ocean-segmented" role="group" aria-label="Research tools">
        <button type="button" aria-pressed={sub === 'oceangraph'} onClick={() => patchStudio({ activeResearchSub: 'oceangraph' })}>
          <BookOpen size={12} /> OceanGraph &amp; XiHe
        </button>
        <button type="button" aria-pressed={sub === 'reproduce'} onClick={() => patchStudio({ activeResearchSub: 'reproduce' })}>
          <FlaskConical size={12} /> Paper Reproduction
        </button>
        <button type="button" aria-pressed={sub === 'code'} onClick={() => patchStudio({ activeResearchSub: 'code' })}>
          <Code2 size={12} /> Python / MATLAB Lab
        </button>
      </div>

      {sub === 'oceangraph' && (
        <>
          <div className="ocean-card">
            <div className="ocean-card-header">
              <h3 className="ocean-card-title">OceanGraph Knowledge &amp; XiHe Integration</h3>
              <span className={`ocean-pill ${state.statusInfo?.health?.oceangraph_installed ? 'ocean-pill-ok' : 'ocean-pill-warn'}`}>
                {state.statusInfo?.health?.oceangraph_installed ? 'CLI Ready' : 'CLI Optional'}
              </span>
            </div>
            <div className="ocean-row">
              <div className="ocean-field" style={{ flex: 2 }}>
                <label>Ocean Science / Maritime Query</label>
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
            </div>
            <div className="ocean-row">
              <button
                type="button"
                className="ocean-btn ocean-btn-primary"
                disabled={Boolean(state.busyAction)}
                onClick={() => void executeStudioAction('oceangraph', { mode: ogMode, query: ogQuery, top_k: 6 })}
              >
                Query OceanGraph CLI
              </button>
              <button
                type="button"
                className="ocean-btn"
                onClick={() => sendWorkflowPrompt(`Use the oceangraph-bridge skill to investigate: "${ogQuery}". Ground claims in retrieved literature and distinguish supporting vs conditional evidence.`)}
              >
                <Sparkles size={12} /> Idea Grounding / Claim Check in Chat
              </button>
              {state.activePath && (
                <button
                  type="button"
                  className="ocean-btn"
                  disabled={Boolean(state.busyAction)}
                  onClick={() => void executeStudioAction('oceangraph', { mode: 'xihe_forecast_inspect', path: state.activePath }).then(() => showToast('Inspected forecast fields for XiHe compatibility.'))}
                >
                  Inspect XiHe Forecast
                </button>
              )}
            </div>

            {ogRes?.warnings?.length > 0 && (
              <div className="ocean-warning-box">
                {ogRes.warnings.map((w: string) => <div key={w}>{w}</div>)}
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
        </>
      )}

      {sub === 'reproduce' && (
        <div className="ocean-card">
          <div className="ocean-card-header">
            <h3 className="ocean-card-title"><FlaskConical size={14} /> Paper-to-Experiment Reproduction</h3>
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
              }).then(() => showToast('Generated structured reproduction plan.'))}
            >
              Draft Plan
            </button>
          </div>

          <div className="ocean-row">
            <div className="ocean-field" style={{ flex: 2 }}>
              <label>Saved Run Manifest to Replay</label>
              <select className="ocean-select" value={targetManifest} onChange={e => setSelectedManifest(e.target.value)}>
                {state.runs.length === 0 ? <option value="">Run an analysis first…</option> : state.runs.map(r => (
                  <option key={r.runId} value={r.manifestPath}>{r.runId} ({r.action})</option>
                ))}
              </select>
            </div>
            <div className="ocean-field"><label>Dotted Metric</label><input className="ocean-input" value={reproMetric} onChange={e => setReproMetric(e.target.value)} /></div>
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
              Replay &amp; Verify Tolerance
            </button>
            <button
              type="button"
              className="ocean-btn"
              onClick={() => sendWorkflowPrompt(`Use the ocean-reproduction skill for "${paperTitle}". Separate published assumptions from inferred choices, check "${targetManifest}", and verify metric "${reproMetric}" = ${reproExpected} +/- ${reproTol}.`)}
            >
              <MessageSquare size={12} /> Audit in Chat
            </button>
          </div>

          {reproRes?.summary?.mode === 'replay' && (
            <MetricStrip
              items={[
                { label: 'Result', value: reproRes.summary.passed ? 'PASS' : 'MISMATCH' },
                { label: 'Expected', value: reproRes.summary.expected },
                { label: 'Recomputed', value: reproRes.summary.actual },
                { label: 'Abs Diff', value: reproRes.summary.abs_diff },
                { label: 'SHA-256 Check', value: reproRes.summary.input_hashes_verified ? 'Verified' : 'Changed' },
              ]}
            />
          )}
        </div>
      )}

      {sub === 'code' && (
        <div className="ocean-card">
          <div className="ocean-card-header">
            <h3 className="ocean-card-title"><Code2 size={14} /> Reproducible Code Generator &amp; Linter</h3>
            {codeRes?.code?.audit && (
              <span className={`ocean-pill ${codeRes.code.audit.syntax_valid ? 'ocean-pill-ok' : 'ocean-pill-alert'}`}>
                <CheckCircle2 size={11} /> AST {codeRes.code.audit.syntax_valid ? 'Verified' : 'Error'}
              </span>
            )}
          </div>
          <div className="ocean-row">
            <div className="ocean-field">
              <label>Workflow Template</label>
              <select className="ocean-select" value={codeTask} onChange={e => setCodeTask(e.target.value as any)}>
                <option value="inspect">CF-1.10 Dataset Inspection</option>
                <option value="plot_sst">Area-Weighted SST &amp; cmocean Plot</option>
                <option value="plot_currents">Current Quiver Velocity Plot</option>
                <option value="argo_mld_ts">Argo TEOS-10 MLD &amp; QC Filter</option>
                <option value="mhw_hobday">Hobday MHW P90 Detection</option>
                <option value="forecast_eval">Area-Weighted Hindcast Evaluation</option>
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
              Generate &amp; Audit
            </button>
          </div>

          {codeRes?.code && (
            <>
              <pre className="ocean-code">{codeLang === 'python' ? codeRes.code.python : codeRes.code.matlab}</pre>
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
                  <Copy size={12} /> Copy Script
                </button>
                <button
                  type="button"
                  className="ocean-btn ocean-btn-sm"
                  onClick={() => sendWorkflowPrompt(`Review and adapt this ${codeLang.toUpperCase()} script for "${state.activePath || 'my dataset'}" (${codeRes.summary?.python_path || ''}), ensuring CF units and area weighting are preserved.`)}
                >
                  <MessageSquare size={12} /> Refine &amp; Debug with Agent
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
