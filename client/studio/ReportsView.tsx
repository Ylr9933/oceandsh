import { useState } from 'react';
import { CheckCircle2, ExternalLink, FileText, MessageSquare, Pin } from 'lucide-react';
import { sendToAgent } from '../api/client';
import { executeStudioAction, showToast, StudioState, togglePinRun } from '../state/studioStore';

export function ReportsView({ state, ctx }: { state: StudioState; ctx: any }) {
  const [title, setTitle] = useState('Oceanographic Research Brief');
  const [notes, setNotes] = useState('');

  // Show only genuine scientific findings & figures (exclude setup, scripts, and compiled reports)
  const scientificRuns = state.runs.filter(r => r.action !== 'report' && r.action !== 'code' && r.action !== 'sample');
  const pinnedRuns = scientificRuns.filter(r => state.pinnedRunIds.includes(r.runId));
  const reportRes = state.lastResults.report;

  async function compileReport() {
    const targets = pinnedRuns.length > 0 ? pinnedRuns : scientificRuns.slice(0, 6);
    if (targets.length === 0) {
      showToast('Run at least one analysis before compiling a brief.');
      return;
    }
    const citations = state.lastResults.oceangraph?.citations || [];
    const r = await executeStudioAction('report', {
      manifests: targets.map(r => r.manifestPath),
      title,
      notes,
      citations,
    });
    if (r) showToast('Compiled reproducible research brief (HTML & Markdown).');
  }

  async function draftSynthesisWithAgent() {
    const targets = pinnedRuns.length > 0 ? pinnedRuns : scientificRuns.slice(0, 4);
    const items = targets.map(r => r.humanTitle || r.action).join('; ');
    const res = await sendToAgent(
      ctx,
      state.sessionId,
      `Synthesize an executive physical oceanography summary for our research brief ("${title}") covering: ${items}. Highlight spatial gradients, hydrographic stability, anomalies, and caveats.`,
      { autoSend: true },
    );
    showToast(res.sent ? 'Agent is drafting synthesis in chat.' : res.ok ? 'Staged synthesis request in chat.' : (res.error || 'No session.'));
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="ocean-card">
        <div className="ocean-card-header">
          <h3 className="ocean-card-title"><FileText size={14} /> Research Brief Builder</h3>
          <span className="ocean-pill ocean-pill-accent">{pinnedRuns.length} pinned</span>
        </div>
        <div className="ocean-field">
          <label>Brief Title</label>
          <input className="ocean-input" value={title} onChange={e => setTitle(e.target.value)} />
        </div>
        <div className="ocean-field">
          <label>Scientific Synthesis &amp; Caveats</label>
          <textarea
            className="ocean-input"
            style={{ height: 68, padding: '7px 9px', resize: 'vertical', lineHeight: 1.45 }}
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Summarize water-mass features, QARTOD caveats, or cruise context…"
          />
        </div>
        <div className="ocean-row">
          <button
            type="button"
            className="ocean-btn ocean-btn-primary"
            disabled={scientificRuns.length === 0 || Boolean(state.busyAction)}
            onClick={() => void compileReport()}
          >
            <FileText size={13} /> Compile Research Brief
          </button>
          <button
            type="button"
            className="ocean-btn"
            disabled={scientificRuns.length === 0}
            onClick={() => void draftSynthesisWithAgent()}
          >
            <MessageSquare size={12} /> Draft Synthesis with Agent
          </button>
        </div>
      </div>

      {reportRes?.artifact_urls?.report_html && (
        <div className="ocean-card" style={{ borderColor: 'var(--oc-teal)' }}>
          <div className="ocean-card-header">
            <h3 className="ocean-card-title">Research Brief Ready</h3>
            <span className={`ocean-pill ${reportRes.summary?.all_verified ? 'ocean-pill-ok' : 'ocean-pill-warn'}`}>
              <CheckCircle2 size={11} /> {reportRes.summary?.all_verified ? 'Reproducibility Verified' : 'Check Caveats'}
            </span>
          </div>
          <div className="ocean-muted">
            Included {reportRes.summary?.manifest_count} scientific findings and {reportRes.summary?.figure_count} publication figures.
          </div>
          <div className="ocean-row">
            <a className="ocean-btn ocean-btn-primary ocean-btn-sm" href={reportRes.artifact_urls.report_html} target="_blank" rel="noreferrer">
              <ExternalLink size={12} /> Open Interactive HTML Brief
            </a>
            {reportRes.artifact_urls.report_md && (
              <a className="ocean-btn ocean-btn-sm" href={reportRes.artifact_urls.report_md} download="ocean-research-brief.md">
                Export Markdown
              </a>
            )}
          </div>
        </div>
      )}

      <div className="ocean-card">
        <div className="ocean-card-header">
          <h3 className="ocean-card-title">Research Findings &amp; Figures</h3>
          <span className="ocean-muted">{scientificRuns.length} recorded</span>
        </div>
        {scientificRuns.length === 0 ? (
          <div className="ocean-muted">Analyses and plots from Ocean Studio or your AI Agent automatically appear here for one-click brief compilation.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {scientificRuns.map(run => {
              const pinned = state.pinnedRunIds.includes(run.runId);
              const thumb = run.artifactUrls?.figure_png || run.artifactUrls?.ts_figure_png;
              return (
                <div
                  key={run.runId}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '7px 9px',
                    borderRadius: 8,
                    border: `1px solid ${pinned ? 'var(--oc-accent-border)' : 'var(--oc-border)'}`,
                    background: 'var(--oc-surface)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    {thumb && (
                      <img src={thumb} alt="" style={{ width: 42, height: 30, objectFit: 'cover', borderRadius: 4, border: '1px solid var(--oc-border)', flexShrink: 0 }} />
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {run.humanTitle || run.action.toUpperCase()}
                      </div>
                      <div className="ocean-muted" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {run.createdAt ? run.createdAt.slice(0, 19).replace('T', ' ') + ' UTC' : ''}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`ocean-btn ocean-btn-sm ${pinned ? 'ocean-btn-primary' : ''}`}
                    onClick={() => void togglePinRun(run.runId, !pinned)}
                  >
                    <Pin size={11} /> {pinned ? 'Included' : 'Include'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
