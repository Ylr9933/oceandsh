import { useState } from 'react';
import { BarChart3, CheckCircle2, Code2, ExternalLink, FileText, MessageSquare, Pin } from 'lucide-react';
import { sendToAgent } from '../api/client';
import { LogbookIcon, OceanHorizonMotif } from '../components/Icons';
import { t, useLocale } from '../i18n';
import { executeStudioAction, showToast, StudioState, togglePinRun } from '../state/studioStore';
import { formatToolTitle } from '../utils/formatters';

export function ReportsView({ state, ctx }: { state: StudioState; ctx: any }) {
  const locale = useLocale();
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');

  const scientificRuns = state.runs.filter(r => r.action !== 'report' && r.action !== 'sample');
  const pinnedRuns = scientificRuns.filter(r => state.pinnedRunIds.includes(r.runId));
  const codeRunsCount = scientificRuns.filter(r => r.action === 'code' || r.action === 'run_code' || r.action === 'reproduce').length;
  const figRunsCount = scientificRuns.filter(r => r.artifactUrls?.figure_png || r.artifactUrls?.ts_figure_png).length;
  const reportRes = state.lastResults.report;
  const effectiveTitle = title.trim() || t('reports.briefPlaceholder', undefined, locale);

  async function compileReport() {
    const targets = pinnedRuns.length > 0 ? pinnedRuns : scientificRuns.slice(0, 6);
    if (targets.length === 0) {
      showToast(t('reports.toastNeedRun', undefined, locale));
      return;
    }
    const citations = state.lastResults.oceangraph?.citations || [];
    const r = await executeStudioAction('report', {
      manifests: targets.map(r => r.manifestPath),
      title: effectiveTitle,
      notes,
      citations,
    });
    if (r) showToast(t('reports.toastCompiled', undefined, locale));
  }

  async function draftSynthesisWithAgent() {
    const targets = pinnedRuns.length > 0 ? pinnedRuns : scientificRuns.slice(0, 4);
    const items = targets
      .map(r => (locale === 'zh'
        ? formatToolTitle(`ocean_${r.action}`, r.action, r.summary, locale)
        : (r.humanTitle || r.action)))
      .join('; ');
    const prompt = t('prompt.synthesis', { title: effectiveTitle, items }, locale);
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? t('toast.draftingSynth', undefined, locale) : res.ok ? t('toast.stagedSynth', undefined, locale) : (res.error || t('toast.noSession', undefined, locale)));
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="oc-card">
        <div className="oc-card-h">
          <span className="ocean-card-title"><LogbookIcon size={14} /> <span className="oc-heading-mark">{t('reports.title', undefined, locale)}</span></span>
          <span className="ocean-pill ocean-pill-sun">
            {pinnedRuns.length > 0
              ? t('reports.pinnedCount', { n: pinnedRuns.length }, locale)
              : t('reports.autoPinned', { n: Math.min(6, scientificRuns.length) }, locale)}
          </span>
        </div>
        <div className="oc-card-b">
          <div className="ocean-pill ocean-pill-accent" style={{ alignSelf: 'flex-start' }}>
            <Code2 size={12} /> {t('reports.evidenceSummary', { data: scientificRuns.length, figs: figRunsCount, code: codeRunsCount }, locale)}
          </div>
          <div className="ocean-field">
            <label>{t('reports.briefTitle', undefined, locale)}</label>
            <input
              className="ocean-input"
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder={t('reports.briefPlaceholder', undefined, locale)}
            />
          </div>
          <div className="ocean-field">
            <label>{t('reports.notesLabel', undefined, locale)}</label>
            <textarea
              className="ocean-input"
              style={{ height: 64, padding: '8px 12px', borderRadius: 14, resize: 'vertical', lineHeight: 1.45 }}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder={t('reports.notesPlaceholder', undefined, locale)}
            />
          </div>
          <div className="ocean-row">
            <button
              type="button"
              className="ocean-btn ocean-btn-primary"
              disabled={scientificRuns.length === 0 || Boolean(state.busyAction)}
              onClick={() => void compileReport()}
            >
              <FileText size={13} /> {t('reports.compileBtn', undefined, locale)}
            </button>
            <button
              type="button"
              className="ocean-btn"
              disabled={scientificRuns.length === 0}
              onClick={() => void draftSynthesisWithAgent()}
            >
              <MessageSquare size={12} /> {t('reports.draftBtn', undefined, locale)}
            </button>
          </div>
        </div>
      </div>

      {reportRes?.artifact_urls?.report_html && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title">{t('reports.readyTitle', undefined, locale)}</span>
            <div className="ocean-row" style={{ gap: 6 }}>
              {reportRes.summary?.code_evidence_count > 0 && (
                <span className="ocean-pill ocean-pill-lilac">
                  <Code2 size={11} /> {t('reports.codeEvidenceReady', { n: reportRes.summary.code_evidence_count }, locale)}
                </span>
              )}
              <span className={`ocean-pill ${reportRes.summary?.all_verified ? 'ocean-pill-ok' : 'ocean-pill-warn'}`}>
                <CheckCircle2 size={11} /> {reportRes.summary?.all_verified ? t('reports.verified', undefined, locale) : t('reports.checkCaveats', undefined, locale)}
              </span>
            </div>
          </div>
          <div className="oc-card-b">
            <div className="ocean-muted">
              {t('reports.readyDesc', { manifests: reportRes.summary?.manifest_count ?? 0, figures: reportRes.summary?.figure_count ?? 0 }, locale)}
            </div>
            <div className="ocean-row">
              <a className="ocean-btn ocean-btn-primary ocean-btn-sm" href={reportRes.artifact_urls.report_html} target="_blank" rel="noreferrer">
                <ExternalLink size={12} /> {t('reports.openHtml', undefined, locale)}
              </a>
              {reportRes.artifact_urls.report_md && (
                <a className="ocean-btn ocean-btn-sm" href={reportRes.artifact_urls.report_md} download="ocean-research-brief.md">
                  {t('reports.exportMd', undefined, locale)}
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="oc-card">
        <div className="oc-card-h">
          <span className="ocean-card-title"><span className="oc-heading-mark">{t('reports.findingsTitle', undefined, locale)}</span></span>
          <span className="ocean-pill ocean-pill-accent ocean-mono">{t('reports.recordedCount', { n: scientificRuns.length }, locale)}</span>
        </div>
        <div className="oc-card-b">
          {scientificRuns.length === 0 ? (
            <div className="oc-empty">
              <OceanHorizonMotif />
              <h4>{t('reports.emptyTitle', undefined, locale)}</h4>
              <p>{t('reports.emptyDesc', undefined, locale)}</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {scientificRuns.map(run => {
                const pinned = state.pinnedRunIds.includes(run.runId);
                const thumb = run.artifactUrls?.figure_png || run.artifactUrls?.ts_figure_png;
                return (
                  <div
                    key={run.runId}
                    className={`oc-ds-card ${pinned ? 'is-on' : ''}`}
                    style={{ flexDirection: 'row', alignItems: 'center', padding: '8px 10px' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      {thumb ? (
                        <img src={thumb} alt="" style={{ width: 44, height: 32, objectFit: 'cover', borderRadius: 6, border: '1.2px solid var(--oc-border)', flexShrink: 0 }} />
                      ) : (
                        <span
                          style={{
                            width: 44,
                            height: 32,
                            borderRadius: 6,
                            border: '1.2px solid var(--oc-border-soft)',
                            background: 'var(--oc-surface)',
                            color: 'var(--oc-ink-3)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                          aria-hidden="true"
                        >
                          {run.action === 'code' || run.action === 'run_code' ? <Code2 size={14} /> : <BarChart3 size={14} />}
                        </span>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {locale === 'zh'
                            ? formatToolTitle(`ocean_${run.action}`, run.action, run.summary, locale)
                            : (run.humanTitle || run.action.toUpperCase())}
                        </div>
                        <div className="ocean-muted ocean-mono" style={{ fontSize: 10.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {run.createdAt ? run.createdAt.slice(0, 19).replace('T', ' ') + ' UTC' : ''}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`ocean-btn ocean-btn-sm ${pinned ? 'ocean-btn-primary' : ''}`}
                      onClick={() => void togglePinRun(run.runId, !pinned)}
                    >
                      <Pin size={11} /> {pinned ? t('reports.included', undefined, locale) : t('reports.include', undefined, locale)}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
