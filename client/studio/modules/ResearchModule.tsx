import { FormEvent, useState } from 'react';
import { ExternalLink, Code2, FlaskConical, Search, ShieldCheck, Sparkles } from 'lucide-react';
import { sendToAgent } from '../../api/client';
import { LogbookIcon, SeagullIcon } from '../../components/Icons';
import { LineageStrip } from '../../components/LineageStrip';
import { t, useLocale } from '../../i18n';
import { executeStudioAction, showToast, StudioState } from '../../state/studioStore';
import { getDatasetDisplayName } from '../../utils/datasetCatalog';

export function ResearchModule({ state, ctx }: { state: StudioState; ctx: any }) {
  const locale = useLocale();
  const [question, setQuestion] = useState('');
  const [localPath, setLocalPath] = useState('');
  const [reportTitle, setReportTitle] = useState('');
  const scriptRun = state.activeResearchSub === 'code' || state.activeResearchSub === 'reproduce'
    ? Object.values(state.lastResults).filter(r => state.activeResearchSub === 'code'
      ? ['code', 'run_code'].includes(r.action) : r.action === 'reproduce')
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0] : null;
  const reportRes = state.lastResults.report;
  const online = state.statusInfo?.health?.oceangraph_installed && state.statusInfo?.health?.api_key_configured;
  const scientificRuns = state.runs.filter(r => r.action !== 'report' && r.action !== 'sample' && r.status === 'ok');
  const pinnedRuns = scientificRuns.filter(r => state.pinnedRunIds.includes(r.runId));
  const [selection, setSelection] = useState<string[] | null>(null);
  const targets = selection === null ? (pinnedRuns.length ? pinnedRuns : scientificRuns.slice(0, 8))
    : scientificRuns.filter(run => selection.includes(run.runId));
  const targetIds = targets.map(r => r.runId);
  const codeRunsCount = scientificRuns.filter(r => r.action === 'code' || r.action === 'run_code' || r.action === 'reproduce').length;
  const figRunsCount = scientificRuns.filter(r => r.artifactUrls?.figure_png || r.artifactUrls?.ts_figure_png).length;

  async function compileOneClickReport() {
    if (targets.length === 0) {
      showToast(t('reports.toastNeedRun', undefined, locale));
      return;
    }
    const r = await executeStudioAction('report', {
      manifests: targets.map(x => x.manifestPath),
      title: reportTitle.trim() || t('reports.briefPlaceholder', undefined, locale),
      citations: targets.flatMap(x => x.citations || []),
    });
    if (r) showToast(t(r.summary?.all_verified === false ? 'live.integrityFailed' : 'reports.toastCompiled', undefined, locale));
  }


  const [ogScope, setOgScope] = useState<'search_papers' | 'search_events' | 'search_evidence'>('search_evidence');
  const ogRes = state.lastResults.oceangraph;

  const slotBadges = [
    { key: 'visual', label: t('v5.data.slotGrid', undefined, locale), ds: state.datasets.find(d => d.path === state.scopedPaths.visual) },
    { key: 'argo', label: t('v5.data.slotArgo', undefined, locale), ds: state.datasets.find(d => d.path === state.scopedPaths.argo) },
    { key: 'extremes', label: t('v5.data.slotSeries', undefined, locale), ds: state.datasets.find(d => d.path === state.scopedPaths.extremes) },
    { key: 'forecast', label: t('v5.data.slotForecast', undefined, locale), ds: state.datasets.find(d => d.path === state.scopedPaths.forecast) },
  ].filter(item => Boolean(item.ds));

  const primaryContextDs = state.datasets.find(d => d.path === state.activePath) || slotBadges[0]?.ds || state.datasets.find(d => d.path === state.scopedPaths.schema) || null;
  const activeName = primaryContextDs?.path || t('live.unknown');

  async function launchDeepResearch(customQuestion?: string) {
    const q = (customQuestion ?? question).trim() || t('v5.res.q1Prompt', undefined, locale);
    if (customQuestion) setQuestion(q);
    const evidence = online || localPath.trim() ? await executeStudioAction('oceangraph', {mode: ogScope, query:q, top_k:6, evidence_path:localPath.trim() || undefined}) : null;
    const prompt = t('v5.res.deepResearchPrompt', { question: q + (evidence ? '\n' + evidence.manifest.manifest_path : ''), bbox: state.bbox.join(', '), file: activeName }, locale);
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? t('v5.res.toastStarted', undefined, locale) : res.ok ? t('toast.stagedPrompt', undefined, locale) : (res.error || t('toast.noSession', undefined, locale)));
  }

  function handleSearchLit(ev: FormEvent) {
    ev.preventDefault();
    const q = question.trim();
    if (!q || (!online && !localPath.trim())) return;
    void executeStudioAction('oceangraph', { mode: ogScope, query: q, top_k: 6, evidence_path: localPath.trim() || undefined });
  }

  async function invokeSkill(promptKey: 'v5.skill.qcPrompt' | 'v5.skill.codePrompt' | 'v5.skill.reproPrompt') {
    const prompt = t(promptKey, { file: activeName, variable: state.activeVariable || 'sst' }, locale);
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? t('toast.askedAgent', undefined, locale) : res.ok ? t('toast.stagedPrompt', undefined, locale) : (res.error || t('toast.noSession', undefined, locale)));
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {scriptRun && <div className="oc-card">
        <div className="oc-card-h">{scriptRun.humanTitle || scriptRun.action} · {t(scriptRun.status === 'error' ? 'live.error' : 'live.ok')}</div>
        <div className="oc-card-b">
          {scriptRun.warnings?.map((warning: string) => <div key={warning} className="ocean-warning-box">{warning}</div>)}
          <pre style={{overflow: 'auto', maxHeight: 165}}>{JSON.stringify(scriptRun.summary, null, 2)}</pre>
          <div className="ocean-row">
            {Object.entries(scriptRun.artifact_urls || {}).map(([name, url]) =>
              <a key={name} className="ocean-btn ocean-btn-sm" href={String(url)} download>{name}</a>)}
          </div>
        </div>
      </div>}
      <div className="oc-card">
        <div className="oc-card-h">
          <span className="ocean-card-title"><SeagullIcon size={14} /> <span className="oc-heading-mark">{t('v5.res.title', undefined, locale)}</span></span>
          <span className="ocean-pill ocean-pill-accent">{t('v5.res.subtitle', undefined, locale)}</span>
        </div>
        <div className="oc-card-b">
          <div className="oc-pipeline-strip">
            <span>{t('v5.res.step1', undefined, locale)}</span>
            <span>→</span>
            <span>{t('v5.res.step2', undefined, locale)}</span>
            <span>→</span>
            <span>{t('v5.res.step3', undefined, locale)}</span>
            <span>→</span>
            <span>{t('v5.res.step4', undefined, locale)}</span>
          </div>

          <div className="oc-res-ctx-strip">
            <span className="ocean-muted" style={{ fontWeight: 700 }}>{t('v5.res.contextReady', undefined, locale)}:</span>
            <span className="oc-param" style={{ height: 20, fontSize: 10 }}><i>roi</i>[{state.bbox.join(',')}]</span>
            {slotBadges.length > 0 ? (
              slotBadges.map(s => (
                <span key={s.key} className="oc-role-tag" title={s.ds?.name}>
                  {s.label}: <span className="ocean-mono">{getDatasetDisplayName(s.ds)}</span>
                </span>
              ))
            ) : (
              <span className="ocean-muted" style={{ fontSize: 11 }}>{t('v5.res.contextEmpty', undefined, locale)}</span>
            )}
          </div>

          {!online && <div className="ocean-warning-box">{t('live.connect')}</div>}
          <input className="ocean-input" value={localPath} onChange={e => setLocalPath(e.target.value)} aria-label={t('live.evidence')} placeholder={t('live.evidence')} />
          <form onSubmit={handleSearchLit} className="oc-search-pill">
            <Search size={14} style={{ color: 'var(--oc-ink-3)', flexShrink: 0 }} />
            <input value={question} onChange={e => setQuestion(e.target.value)} placeholder={t('v5.res.placeholder', undefined, locale)} />
            <button type="submit" className="ocean-btn ocean-btn-sm" disabled={!!state.busyAction || !question.trim() || (!online && !localPath.trim())}>
              {t('v5.res.ctaLitSearch', undefined, locale)}
            </button>
          </form>

          <div>
            <div className="oc-chip-label">{t('v5.res.presetsLabel', undefined, locale)}</div>
            <div className="oc-chip-group">
              <button type="button" className="oc-chip tone-sun" onClick={() => setQuestion(t('v5.res.q1Prompt', undefined, locale))}>
                {t('v5.res.q1', undefined, locale)}
              </button>
              <button type="button" className="oc-chip tone-mint" onClick={() => setQuestion(t('v5.res.q2Prompt', undefined, locale))}>
                {t('v5.res.q2', undefined, locale)}
              </button>
              <button type="button" className="oc-chip" onClick={() => setQuestion(t('v5.res.q3Prompt', undefined, locale))}>
                {t('v5.res.q3', undefined, locale)}
              </button>
            </div>
          </div>

          <div className="ocean-row">
            <button type="button" className="ocean-btn ocean-btn-primary" disabled={Boolean(state.busyAction)} onClick={() => void launchDeepResearch()}>
              <Sparkles size={12} /> {t('v5.res.ctaDeepResearch', undefined, locale)}
            </button>
          </div>
        </div>
      </div>

      {/* Card 2: OceanGraph Citations */}
      <div className="oc-card">
        <div className="oc-card-h">
          <span className="ocean-card-title"><SeagullIcon size={14} /> <span className="oc-heading-mark">{t('v5.res.litTitle', undefined, locale)}</span></span>
          <span className={`ocean-pill ${online ? 'ocean-pill-ok' : state.statusInfo?.health?.oceangraph_installed ? 'ocean-pill-warn' : 'ocean-pill-accent'}`}>
            {online ? t('lab.ogConnected', undefined, locale) : state.statusInfo?.health?.oceangraph_installed ? t('lab.ogKeyMissing', undefined, locale) : t('lab.ogLocal', undefined, locale)}
          </span>
        </div>
        <div className="oc-card-b">
          <div className="ocean-row" style={{ justifyContent: 'space-between' }}>
            <div className="oc-chip-group">
              {(
                [
                  ['search_papers', t('lab.scopePapers', undefined, locale)],
                  ['search_events', t('lab.scopeEvents', undefined, locale)],
                  ['search_evidence', t('lab.scopeEvidence', undefined, locale)],
                ] as const
              ).map(([sid, slbl]) => (
                <button key={sid} type="button" className={`oc-chip ${ogScope === sid ? 'is-on' : ''}`} onClick={() => setOgScope(sid)}>
                  {slbl}
                </button>
              ))}
            </div>
            <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-blue" onClick={() => void sendToAgent(ctx, state.sessionId, t('live.hypotheses') + ' · ' + question + '\n' + activeName + '\n' + (ogRes?.manifest?.manifest_path || ''), { autoSend: true })}>
              {t('v5.res.ctaHypothesis', undefined, locale)}
            </button>
          </div>
          {ogRes?.summary?.count === 0 && <div className="ocean-muted">{t('live.noCitations')}</div>}
          {Array.isArray(ogRes?.citations) && ogRes.citations.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {ogRes.citations.map((cit: any, idx: number) => (
                <div key={idx} className="oc-var-card">
                  <div style={{ fontWeight: 700, fontSize: 12 }}>{cit.title || cit.id || `#${idx + 1}`}</div>
                  {/^https?:/i.test(cit.url) && <a target="_blank" rel="noreferrer" href={cit.url}>{cit.doi || cit.url}</a>}
                  {cit.snippet && <div className="ocean-muted" style={{ fontSize: 11.5 }}>{String(cit.snippet).slice(0, 180)}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>


      {/* Data Lineage & Provenance */}
      <LineageStrip datasets={state.datasets} runs={state.runs} pinnedRunIds={state.pinnedRunIds} defaultExpanded />

      <div className="oc-card">
        <div className="oc-card-h">
          <span className="ocean-card-title"><LogbookIcon size={14} /> <span className="oc-heading-mark">{t('v5.fcst.reportTitle', undefined, locale)}</span></span>
          <span className="ocean-pill ocean-pill-sun">{t('reports.autoPinned', { n: targets.length }, locale)}</span>
        </div>
        <div className="oc-card-b">
          <div className="ocean-pill ocean-pill-accent" style={{ alignSelf: 'flex-start' }}>
            <Code2 size={12} /> {t('reports.evidenceSummary', { data: scientificRuns.length, figs: figRunsCount, code: codeRunsCount }, locale)}
          </div>
          <div className="ocean-field">
            <details>
              <summary>{t('live.targets')}</summary>
              <div className="ocean-row" style={{marginBlock: 6}}>
                <button type="button" className="ocean-btn ocean-btn-sm" onClick={() => setSelection(null)}>{t('live.resetTargets')}</button>
                <button type="button" className="ocean-btn ocean-btn-sm" onClick={() => setSelection([])}>{t('live.clearTargets')}</button>
              </div>
              <div style={{maxHeight: 220, overflowY: 'auto'}}>
                {scientificRuns.map(run => <label key={run.runId} style={{display: 'flex', gap: 6, alignItems: 'center', paddingBlock: 4}}>
                  <input type="checkbox" checked={targetIds.includes(run.runId)} onChange={e =>
                    setSelection(e.target.checked ? [...targetIds, run.runId] : targetIds.filter(id => id !== run.runId))} />
                  <span style={{minWidth: 0, overflowWrap: 'anywhere'}}>{run.humanTitle}
                    <small className="ocean-muted" style={{display: 'block'}}>{run.runId}</small>
                  </span>
                </label>)}
              </div>
            </details>
            <label>{t('reports.briefTitle', undefined, locale)}</label>
            <input className="ocean-input" value={reportTitle} onChange={e => setReportTitle(e.target.value)} placeholder={t('reports.briefPlaceholder', undefined, locale)} />
          </div>
          <div className="ocean-row">
            <button type="button" className="ocean-btn ocean-btn-primary" disabled={!!state.busyAction || !targets.length} onClick={() => void compileOneClickReport()}>
              {t('v5.fcst.ctaReport', undefined, locale)}
            </button>
          </div>
          {reportRes?.artifact_urls?.report_html && (
            <div className="ocean-row" style={{ gap: 6 }}>
              <div className="ocean-muted" style={{width: '100%', overflowWrap: 'anywhere'}}>
                {t('live.last')} · {reportRes.summary?.title} · {reportRes.summary?.manifest_count}
              </div>
              {reportRes.summary?.all_verified === false && <div className="ocean-warning-box">{t('live.integrityFailed')}</div>}
              {reportRes.summary?.code_evidence_count > 0 && (
                <span className="ocean-pill ocean-pill-lilac"><Code2 size={11} /> {t('reports.codeEvidenceReady', { n: reportRes.summary.code_evidence_count }, locale)}</span>
              )}
              <a className="ocean-btn ocean-btn-sm ocean-btn-blue" href={reportRes.artifact_urls.report_html} target="_blank" rel="noreferrer">
                <ExternalLink size={12} /> {t('reports.openHtml', undefined, locale)}
              </a>
              {reportRes.artifact_urls.report_md && (
                <a className="ocean-btn ocean-btn-sm" href={reportRes.artifact_urls.report_md} download="ocean-research-brief.md">
                  {t('reports.exportMd', undefined, locale)}
                </a>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Card 3: Specialist Skills Offloaded From Primary UI */}
      <div className="oc-card">
        <div className="oc-card-h">
          <span className="ocean-card-title"><Sparkles size={14} /> <span className="oc-heading-mark">{t('v5.res.skillsTitle', undefined, locale)}</span></span>
        </div>
        <div className="oc-card-b">
          <div className="ocean-muted" style={{ fontSize: 11.5 }}>{t('v5.res.skillsDesc', undefined, locale)}</div>
          <div className="oc-skill-shelf">
            <button type="button" className="oc-chip tone-mint" onClick={() => void invokeSkill('v5.skill.qcPrompt')}>
              <ShieldCheck size={12} /> {t('v5.skill.qc', undefined, locale)}
            </button>
            <button type="button" className="oc-chip tone-sun" onClick={() => void invokeSkill('v5.skill.codePrompt')}>
              <Code2 size={12} /> {t('v5.skill.code', undefined, locale)}
            </button>
            <button type="button" className="oc-chip" onClick={() => void invokeSkill('v5.skill.reproPrompt')}>
              <FlaskConical size={12} /> {t('v5.skill.repro', undefined, locale)}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
