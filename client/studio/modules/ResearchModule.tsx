import { FormEvent, useState } from 'react';
import { Code2, FlaskConical, Search, ShieldCheck, Sparkles } from 'lucide-react';
import { sendToAgent } from '../../api/client';
import { SeagullIcon } from '../../components/Icons';
import { t, useLocale } from '../../i18n';
import { executeStudioAction, showToast, StudioState } from '../../state/studioStore';
import { getDatasetDisplayName } from '../../utils/datasetCatalog';

export function ResearchModule({ state, ctx }: { state: StudioState; ctx: any }) {
  const locale = useLocale();
  const [question, setQuestion] = useState('');
  const [ogScope, setOgScope] = useState<'search_papers' | 'search_events' | 'search_evidence'>('search_evidence');
  const ogRes = state.lastResults.oceangraph;

  const slotBadges = [
    { key: 'visual', label: t('v5.data.slotGrid', undefined, locale), ds: state.datasets.find(d => d.path === state.scopedPaths.visual) },
    { key: 'argo', label: t('v5.data.slotArgo', undefined, locale), ds: state.datasets.find(d => d.path === state.scopedPaths.argo) },
    { key: 'extremes', label: t('v5.data.slotSeries', undefined, locale), ds: state.datasets.find(d => d.path === state.scopedPaths.extremes) },
    { key: 'forecast', label: t('v5.data.slotForecast', undefined, locale), ds: state.datasets.find(d => d.path === state.scopedPaths.forecast) },
  ].filter(item => Boolean(item.ds));

  const primaryContextDs = slotBadges[0]?.ds || state.datasets.find(d => d.path === state.scopedPaths.schema) || null;
  const activeName = primaryContextDs ? getDatasetDisplayName(primaryContextDs) : 'active_dataset.nc';

  async function launchDeepResearch(customQuestion?: string) {
    const q = (customQuestion ?? question).trim() || t('v5.res.q1Prompt', undefined, locale);
    if (customQuestion) setQuestion(q);
    if (state.statusInfo?.health?.oceangraph_installed && state.statusInfo?.health?.api_key_configured) {
      void executeStudioAction('oceangraph', { mode: ogScope, query: q.slice(0, 120), top_k: 6 });
    }
    const prompt = t('v5.res.deepResearchPrompt', { question: q, bbox: state.bbox.join(', '), file: activeName }, locale);
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? t('v5.res.toastStarted', undefined, locale) : res.ok ? t('toast.stagedPrompt', undefined, locale) : (res.error || t('toast.noSession', undefined, locale)));
  }

  function handleSearchLit(ev: FormEvent) {
    ev.preventDefault();
    const q = question.trim() || t('prompt.labDefaultTopic', undefined, locale);
    void executeStudioAction('oceangraph', { mode: ogScope, query: q, top_k: 6 });
  }

  async function invokeSkill(promptKey: 'v5.skill.qcPrompt' | 'v5.skill.codePrompt' | 'v5.skill.reproPrompt') {
    const prompt = t(promptKey, { file: activeName, variable: state.activeVariable || 'sst' }, locale);
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? t('toast.askedAgent', undefined, locale) : res.ok ? t('toast.stagedPrompt', undefined, locale) : (res.error || t('toast.noSession', undefined, locale)));
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Card 1: Ocean DeepResearch */}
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

          <form onSubmit={handleSearchLit} className="oc-search-pill">
            <Search size={14} style={{ color: 'var(--oc-ink-3)', flexShrink: 0 }} />
            <input value={question} onChange={e => setQuestion(e.target.value)} placeholder={t('v5.res.placeholder', undefined, locale)} />
            <button type="submit" className="ocean-btn ocean-btn-sm" disabled={Boolean(state.busyAction)}>
              {t('v5.res.ctaLitSearch', undefined, locale)}
            </button>
          </form>

          <div>
            <div className="oc-chip-label">{t('v5.res.presetsLabel', undefined, locale)}</div>
            <div className="oc-chip-group">
              <button type="button" className="oc-chip tone-sun" onClick={() => void launchDeepResearch(t('v5.res.q1Prompt', undefined, locale))}>
                {t('v5.res.q1', undefined, locale)}
              </button>
              <button type="button" className="oc-chip tone-mint" onClick={() => void launchDeepResearch(t('v5.res.q2Prompt', undefined, locale))}>
                {t('v5.res.q2', undefined, locale)}
              </button>
              <button type="button" className="oc-chip" onClick={() => void launchDeepResearch(t('v5.res.q3Prompt', undefined, locale))}>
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
          <span className={`ocean-pill ${state.statusInfo?.health?.oceangraph_installed ? 'ocean-pill-ok' : 'ocean-pill-accent'}`}>
            {state.statusInfo?.health?.oceangraph_installed ? t('lab.ogLinked', undefined, locale) : t('lab.ogLocal', undefined, locale)}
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
            <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-blue" onClick={() => void sendToAgent(ctx, state.sessionId, t('v5.res.hypothesisPrompt', { file: activeName, bbox: state.bbox.join(', ') }, locale), { autoSend: true })}>
              {t('v5.res.ctaHypothesis', undefined, locale)}
            </button>
          </div>
          {Array.isArray(ogRes?.citations) && ogRes.citations.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {ogRes.citations.slice(0, 4).map((cit: any, idx: number) => (
                <div key={idx} className="oc-var-card">
                  <div style={{ fontWeight: 700, fontSize: 12 }}>{cit.title || cit.id || `#${idx + 1}`}</div>
                  {cit.snippet && <div className="ocean-muted" style={{ fontSize: 11.5 }}>{String(cit.snippet).slice(0, 180)}</div>}
                </div>
              ))}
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
