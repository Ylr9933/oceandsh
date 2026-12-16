import { useState } from 'react';
import { ExternalLink, FileText, Pin, ShieldCheck } from 'lucide-react';
import { executeStudioAction, showToast, StudioState, togglePinRun } from '../state/studioStore';

export function ReportsView({ state }: { state: StudioState }) {
  const [title, setTitle] = useState('Oceanographic Evidence & Analysis Dossier');
  const [notes, setNotes] = useState('');

  const pinnedRuns = state.runs.filter(r => state.pinnedRunIds.includes(r.runId));
  const reportRes = state.lastResults.report;

  async function compileReport() {
    const targets = pinnedRuns.length > 0 ? pinnedRuns : state.runs.slice(0, 5);
    if (targets.length === 0) {
      showToast('Run at least one analysis before compiling a report.');
      return;
    }
    const citations = state.lastResults.oceangraph?.citations || [];
    await executeStudioAction('report', {
      manifests: targets.map(r => r.manifestPath),
      title,
      notes,
      citations,
    });
    showToast('Compiled verified Markdown & HTML scientific dossier.');
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="ocean-card">
        <div className="ocean-card-header">
          <h3 className="ocean-card-title"><FileText size={14} /> Compile Verified Dossier</h3>
          <span className="ocean-pill ocean-pill-accent">{pinnedRuns.length} pinned</span>
        </div>
        <div className="ocean-field">
          <label>Report Title</label>
          <input className="ocean-input" value={title} onChange={e => setTitle(e.target.value)} />
        </div>
        <div className="ocean-field">
          <label>Research Notes &amp; Interpretation (optional)</label>
          <input className="ocean-input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Summarize cruise/study hypotheses or caveats…" />
        </div>
        <div className="ocean-row">
          <button
            type="button"
            className="ocean-btn ocean-btn-primary"
            disabled={state.runs.length === 0 || Boolean(state.busyAction)}
            onClick={() => void compileReport()}
          >
            <ShieldCheck size={13} /> Verify SHA-256 &amp; Build Report
          </button>
        </div>
      </div>

      {reportRes?.artifact_urls?.report_html && (
        <div className="ocean-card" style={{ borderColor: 'var(--oc-teal)' }}>
          <div className="ocean-card-header">
            <h3 className="ocean-card-title">Compiled Dossier Ready</h3>
            <span className={`ocean-pill ${reportRes.summary?.all_verified ? 'ocean-pill-ok' : 'ocean-pill-warn'}`}>
              {reportRes.summary?.all_verified ? 'SHA-256 Verified' : 'Check Warnings'}
            </span>
          </div>
          <div className="ocean-muted">
            Verified {reportRes.summary?.manifest_count} manifests and {reportRes.summary?.figure_count} embedded figures.
          </div>
          <div className="ocean-row">
            <a className="ocean-btn ocean-btn-primary ocean-btn-sm" href={reportRes.artifact_urls.report_html} target="_blank" rel="noreferrer">
              <ExternalLink size={12} /> Open HTML Dossier
            </a>
            {reportRes.artifact_urls.report_md && (
              <a className="ocean-btn ocean-btn-sm" href={reportRes.artifact_urls.report_md} download="oceandsh-report.md">
                Download Markdown
              </a>
            )}
          </div>
        </div>
      )}

      <div className="ocean-card">
        <div className="ocean-card-header">
          <h3 className="ocean-card-title">Session Evidence Ledger</h3>
          <span className="ocean-muted">{state.runs.length} recorded runs</span>
        </div>
        {state.runs.length === 0 ? (
          <div className="ocean-muted">Analyses executed in Ocean Studio or by the Agent appear here with SHA-256 manifests.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {state.runs.map(run => {
              const pinned = state.pinnedRunIds.includes(run.runId);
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
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 12 }}>
                      {run.action.toUpperCase()} <span className="ocean-muted ocean-mono">{run.runId}</span>
                    </div>
                    <div className="ocean-muted" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {Object.entries(run.summary || {}).slice(0, 3).map(([k, v]) => `${k}=${typeof v === 'object' ? '...' : v}`).join(' · ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`ocean-btn ocean-btn-sm ${pinned ? 'ocean-btn-primary' : ''}`}
                    onClick={() => void togglePinRun(run.runId, !pinned)}
                  >
                    <Pin size={11} /> {pinned ? 'Pinned' : 'Pin'}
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
