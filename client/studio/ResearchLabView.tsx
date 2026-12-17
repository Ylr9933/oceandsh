import { FormEvent, useMemo, useState } from 'react';
import { CheckCircle2, Code2, Copy, FlaskConical, FolderDown, MessageSquare, Sparkles } from 'lucide-react';
import { oceanApi, sendToAgent } from '../api/client';
import { MetricStrip } from '../components/MetricStrip';
import { OceanSelect, OceanSelectOption } from '../components/OceanSelect';
import { t, useLocale } from '../i18n';
import { executeStudioAction, patchStudio, showToast, StudioState } from '../state/studioStore';
import { highlightCodeLines } from '../utils/formatters';

interface ResearchLabViewProps {
  state: StudioState;
  ctx: any;
}

function fileNameOnly(p?: string): string {
  if (!p) return 'active_dataset.nc';
  return p.split(/[\\/]/).pop() || p;
}

export function ResearchLabView({ state, ctx }: ResearchLabViewProps) {
  const locale = useLocale();
  const sub = state.activeResearchSub;

  const reproMetricOptions: OceanSelectOption[] = useMemo(() => ([
    { value: 'mld_m', label: t('metric.mld', undefined, locale), meta: 'm (TEOS-10)' },
    { value: 'blt_m', label: t('metric.blt', undefined, locale), meta: 'm' },
    { value: 'ohc_0_300m_gj_m2', label: t('metric.ohc', undefined, locale), meta: 'GJ m⁻²' },
    { value: 'mean', label: t('metric.mean', undefined, locale), meta: 'cos(lat)' },
    { value: 'event_count', label: t('metric.events', undefined, locale), meta: '' },
    { value: 'max_intensity_c', label: t('metric.mhwPeak', undefined, locale), meta: '°C' },
  ]), [locale]);

  const codeTemplateOptions: OceanSelectOption[] = useMemo(() => ([
    { value: 'inspect', label: t('tmpl.inspect', undefined, locale), meta: t('tmpl.inspectMeta', undefined, locale) },
    { value: 'plot_sst', label: t('tmpl.plotSst', undefined, locale), meta: t('tmpl.plotSstMeta', undefined, locale) },
    { value: 'plot_currents', label: t('tmpl.plotCurrents', undefined, locale), meta: t('tmpl.plotCurrentsMeta', undefined, locale) },
    { value: 'argo_mld_ts', label: t('tmpl.argoMld', undefined, locale), meta: t('tmpl.argoMldMeta', undefined, locale) },
    { value: 'mhw_hobday', label: t('tmpl.mhw', undefined, locale), meta: t('tmpl.mhwMeta', undefined, locale) },
    { value: 'forecast_eval', label: t('tmpl.eval', undefined, locale), meta: t('tmpl.evalMeta', undefined, locale) },
  ]), [locale]);

  // Empty defaults with descriptive placeholders (zero hardcoded project strings)
  const [ogQuery, setOgQuery] = useState('');
  const [ogMode, setOgMode] = useState<'search_papers' | 'search_events' | 'search_evidence'>('search_papers');

  const [paperTitle, setPaperTitle] = useState('');
  const [reproMetric, setReproMetric] = useState('mld_m');
  const [reproExpected, setReproExpected] = useState('');
  const [reproTol, setReproTol] = useState('3.0');
  const [selectedManifest, setSelectedManifest] = useState('');

  const [codeTask, setCodeTask] = useState<'inspect' | 'plot_sst' | 'plot_currents' | 'argo_mld_ts' | 'mhw_hobday' | 'forecast_eval'>('plot_sst');
  const [codeLang, setCodeLang] = useState<'python' | 'matlab'>('python');

  const ogRes = state.lastResults.oceangraph;
  const reproRes = state.lastResults.reproduce;
  const codeRes = state.lastResults.code;
  const candidateRuns = state.runs.filter(r => ['argo', 'evaluate', 'summary', 'events'].includes(r.action));
  const verifiableRuns = state.runs.filter(r => r.action !== 'code' && r.action !== 'report' && r.action !== 'sample');
  const targetManifest = selectedManifest || candidateRuns[0]?.manifestPath || verifiableRuns[0]?.manifestPath || '';

  const manifestOptions: OceanSelectOption[] = useMemo(() => (
    verifiableRuns.map(r => ({
      value: r.manifestPath,
      label: r.humanTitle || r.action.toUpperCase(),
      meta: r.createdAt ? r.createdAt.slice(11, 19) + ' UTC' : r.runId,
    }))
  ), [verifiableRuns]);

  async function askAgent(prompt: string) {
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? t('toast.askedAgent', undefined, locale) : res.ok ? t('toast.stagedPrompt', undefined, locale) : (res.error || t('toast.noSession', undefined, locale)));
  }

  function handleSearchOceanGraph(ev: FormEvent) {
    ev.preventDefault();
    if (state.busyAction) return;
    const q = ogQuery.trim();
    if (!q) {
      showToast(t('lab.toastNeedTopic', undefined, locale));
      return;
    }
    void executeStudioAction('oceangraph', { mode: ogMode, query: q, top_k: 6 });
  }

  async function saveScriptToWorkspace() {
    if (!codeRes?.code) return;
    const text = codeLang === 'python' ? codeRes.code.python : codeRes.code.matlab;
    const filename = `${codeTask}.${codeLang === 'python' ? 'py' : 'm'}`;
    const saved = await oceanApi('save_script', { body: { filename, content: text, cwd: state.cwd || undefined } });
    showToast(t('lab.toastSavedScript', { path: saved.relativePath }, locale));
  }

  const activeName = fileNameOnly(state.activePath);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {sub === 'oceangraph' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title">{t('lab.ogTitle', undefined, locale)}</span>
            <span className={`ocean-pill ${state.statusInfo?.health?.oceangraph_installed ? 'ocean-pill-ok' : 'ocean-pill-muted'}`}>
              {state.statusInfo?.health?.oceangraph_installed ? t('lab.ogLinked', undefined, locale) : t('lab.ogLocal', undefined, locale)}
            </span>
          </div>
          <div className="oc-card-b">
            <form onSubmit={handleSearchOceanGraph} className="ocean-row">
              <div className="ocean-field" style={{ flex: 2 }}>
                <label>{t('lab.queryLabel', undefined, locale)}</label>
                <input
                  className="ocean-input"
                  value={ogQuery}
                  onChange={e => setOgQuery(e.target.value)}
                  placeholder={t('lab.queryPlaceholder', undefined, locale)}
                />
              </div>
              <div className="ocean-field" style={{ flex: 1 }}>
                <label>{t('lab.scopeLabel', undefined, locale)}</label>
                <OceanSelect
                  searchable={false}
                  value={ogMode}
                  aria-label={t('lab.scopeLabel', undefined, locale)}
                  options={[
                    { value: 'search_papers', label: t('lab.scopePapers', undefined, locale) },
                    { value: 'search_events', label: t('lab.scopeEvents', undefined, locale) },
                    { value: 'search_evidence', label: t('lab.scopeEvidence', undefined, locale) },
                  ]}
                  onValueChange={v => setOgMode(v as any)}
                />
              </div>
            </form>
            <div className="ocean-row">
              <button
                type="button"
                className="ocean-btn ocean-btn-primary"
                disabled={Boolean(state.busyAction)}
                onClick={() => {
                  const q = ogQuery.trim();
                  if (!q) {
                    showToast(t('lab.toastNeedTopic', undefined, locale));
                    return;
                  }
                  void executeStudioAction('oceangraph', { mode: ogMode, query: q, top_k: 6 });
                }}
              >
                {t('lab.searchLit', undefined, locale)}
              </button>
              <button
                type="button"
                className="ocean-btn"
                onClick={() => {
                  const topic = ogQuery.trim() || t('prompt.labDefaultTopic', undefined, locale);
                  void askAgent(
                    t('prompt.labLiterature', {
                      topic,
                      file: activeName,
                      bbox: state.bbox.join(', '),
                    }, locale),
                  );
                }}
              >
                <Sparkles size={12} /> {t('lab.groundClaims', undefined, locale)}
              </button>
              {state.activePath && (
                <button
                  type="button"
                  className="ocean-btn"
                  disabled={Boolean(state.busyAction)}
                  onClick={() => void executeStudioAction('oceangraph', { mode: 'xihe_forecast_inspect', path: state.activePath }).then(r => {
                    if (r) showToast(t('lab.toastXihe', undefined, locale));
                  })}
                >
                  {t('lab.checkXihe', undefined, locale)}
                </button>
              )}
            </div>

            {ogRes?.warnings?.length > 0 && (
              <div className="ocean-warning-box">
                {ogRes.warnings.map((w: string) => <div key={w}>{w}</div>)}
              </div>
            )}

            {ogRes?.summary?.mode === 'xihe_forecast_inspect' && (
              <div className="oc-sub-divider">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: 12.5 }}>{t('lab.xiheTitle', undefined, locale)}</strong>
                  <span className={`ocean-pill ${ogRes.summary.xihe_compatible ? 'ocean-pill-ok' : 'ocean-pill-warn'}`}>
                    {ogRes.summary.xihe_compatible ? t('lab.xiheDetected', undefined, locale) : t('lab.xiheCheckVars', undefined, locale)}
                  </span>
                </div>
                <MetricStrip
                  items={[
                    { label: t('lab.metric.ssh', undefined, locale), value: ogRes.summary.detected_fields?.ssh || '—' },
                    { label: t('lab.metric.sst', undefined, locale), value: ogRes.summary.detected_fields?.sst || '—' },
                    { label: t('lab.metric.u', undefined, locale), value: ogRes.summary.detected_fields?.u || '—' },
                    { label: t('lab.metric.v', undefined, locale), value: ogRes.summary.detected_fields?.v || '—' },
                  ]}
                />
                <div className="ocean-row">
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm ocean-btn-primary"
                    onClick={() => {
                      const df = ogRes.summary.detected_fields || {};
                      const hasVec = Boolean(df.u && df.v);
                      patchStudio({ activeTab: 'analysis', activeSubLab: 'plots' });
                      void executeStudioAction('plot', {
                        path: state.activePath,
                        kind: hasVec ? 'currents' : 'map',
                        variable: df.sst || df.ssh || state.inspectMeta?.metadata?.variables?.[0]?.name || 'sst',
                        ...(hasVec ? { u_var: df.u, v_var: df.v } : {}),
                        ...(df.ssh ? { bg_var: df.ssh } : {}),
                      });
                    }}
                  >
                    {t('lab.xiheVisualize', undefined, locale)}
                  </button>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm"
                    onClick={() => patchStudio({ activeTab: 'analysis', activeSubLab: 'evaluate' })}
                  >
                    {t('lab.xiheOpenSkill', undefined, locale)}
                  </button>
                </div>
              </div>
            )}

            {Array.isArray(ogRes?.citations) && ogRes.citations.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {ogRes.citations.map((cit: any, idx: number) => (
                  <div key={idx} style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid var(--oc-border)', background: 'var(--oc-surface-alt)' }}>
                    <div style={{ fontWeight: 600 }}>{cit.title || cit.id || `Source #${idx + 1}`}</div>
                    <div className="ocean-muted" style={{ fontSize: 11 }}>{cit.year || ''} {cit.source || ''}</div>
                    {cit.snippet && <div style={{ marginTop: 4, fontSize: 12 }}>{String(cit.snippet).slice(0, 220)}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {sub === 'reproduce' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title"><FlaskConical size={14} /> {t('lab.reproTitle', undefined, locale)}</span>
          </div>
          <div className="oc-card-b">
            <div className="ocean-row-end">
              <div className="ocean-field">
                <label>{t('lab.paperLabel', undefined, locale)}</label>
                <input
                  className="ocean-input"
                  value={paperTitle}
                  onChange={e => setPaperTitle(e.target.value)}
                  placeholder={t('lab.paperPlaceholder', undefined, locale)}
                />
              </div>
              <button
                type="button"
                className="ocean-btn"
                disabled={Boolean(state.busyAction)}
                onClick={() => {
                  const ref = paperTitle.trim();
                  if (!ref) {
                    showToast(t('lab.toastNeedPaper', undefined, locale));
                    return;
                  }
                  void executeStudioAction('reproduce', {
                    mode: 'plan',
                    paper: ref,
                    bbox: state.bbox,
                    metric: reproMetric,
                    ...(reproExpected.trim() ? { expected: Number(reproExpected) } : {}),
                    tolerance: Number(reproTol) || 3.0,
                  }).then(r => { if (r) showToast(t('lab.toastProtocolReady', undefined, locale)); });
                }}
              >
                {t('lab.structureBtn', undefined, locale)}
              </button>
            </div>

            {reproRes?.plan && (
              <div className="oc-sub-divider">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: 12.5 }}>{t('lab.protocolTitle', { paper: reproRes.plan.confirmed_specs?.paper || paperTitle }, locale)}</strong>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm ocean-btn-primary"
                    onClick={() => void askAgent(
                      t('prompt.labProtocol', {
                        paper: reproRes.plan.confirmed_specs?.paper || paperTitle,
                        bbox: state.bbox.join(', '),
                        metric: reproMetric,
                        expectedClause: reproExpected.trim() ? ` (${reproExpected} +/- ${reproTol})` : '',
                      }, locale),
                    )}
                  >
                    {t('lab.runProtocolBtn', undefined, locale)}
                  </button>
                </div>
                <div className="ocean-grid-2">
                  <div>
                    <div className="ocean-kpi-label">{t('lab.confirmedSpec', undefined, locale)}</div>
                    <div className="ocean-muted" style={{ fontSize: 11.5 }}>
                      ROI: [{(reproRes.plan.confirmed_specs?.region_bbox || state.bbox).join(', ')}] · {reproRes.plan.confirmed_specs?.target_metric || reproMetric}
                    </div>
                  </div>
                  <div>
                    <div className="ocean-kpi-label">{t('lab.inferredDefaults', undefined, locale)}</div>
                    <div className="ocean-muted" style={{ fontSize: 11.5 }}>
                      {Array.isArray(reproRes.plan.inferred_defaults)
                        ? reproRes.plan.inferred_defaults.slice(0, 2).join('; ')
                        : reproRes.plan.inferred_defaults && typeof reproRes.plan.inferred_defaults === 'object'
                          ? Object.values(reproRes.plan.inferred_defaults).slice(0, 2).join(' · ')
                          : 'IOOS QARTOD · cos(latitude)'}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="ocean-row">
              <div className="ocean-field" style={{ flex: 2 }}>
                <label>{t('lab.findingLabel', undefined, locale)}</label>
                <OceanSelect
                  value={targetManifest}
                  options={manifestOptions}
                  placeholder={t('lab.findingPlaceholder', undefined, locale)}
                  aria-label={t('lab.findingLabel', undefined, locale)}
                  disabled={manifestOptions.length === 0}
                  onValueChange={v => setSelectedManifest(v)}
                />
              </div>
              <div className="ocean-field">
                <label>{t('lab.metricLabel', undefined, locale)}</label>
                <OceanSelect
                  searchable={false}
                  value={reproMetric}
                  options={reproMetricOptions}
                  aria-label={t('lab.metricLabel', undefined, locale)}
                  onValueChange={v => setReproMetric(v)}
                />
              </div>
            </div>

            <div className="ocean-row">
              <div className="ocean-field">
                <label>{t('lab.expectedLabel', undefined, locale)}</label>
                <input
                  className="ocean-input"
                  value={reproExpected}
                  onChange={e => setReproExpected(e.target.value)}
                  placeholder="35.0"
                />
              </div>
              <div className="ocean-field">
                <label>{t('lab.toleranceLabel', undefined, locale)}</label>
                <input
                  className="ocean-input"
                  value={reproTol}
                  onChange={e => setReproTol(e.target.value)}
                  placeholder="3.0"
                />
              </div>
            </div>

            <div className="ocean-row">
              <button
                type="button"
                className="ocean-btn ocean-btn-primary"
                disabled={!targetManifest || !reproExpected.trim() || Boolean(state.busyAction)}
                onClick={() => void executeStudioAction('reproduce', {
                  mode: 'replay',
                  manifest_path: targetManifest,
                  metric: reproMetric,
                  expected: Number(reproExpected),
                  tolerance: Number(reproTol) || 3.0,
                })}
              >
                {t('lab.verifyBtn', undefined, locale)}
              </button>
              <button
                type="button"
                className="ocean-btn"
                onClick={() => void askAgent(
                  t('prompt.labAudit', {
                    paper: paperTitle.trim() || reproMetric,
                    metric: reproMetric,
                    expectedClause: reproExpected.trim() ? ` (${reproExpected} +/- ${reproTol})` : '',
                    file: activeName,
                  }, locale),
                )}
              >
                <MessageSquare size={12} /> {t('lab.auditBtn', undefined, locale)}
              </button>
            </div>

            {reproRes?.summary?.mode === 'replay' && (
              <MetricStrip
                items={[
                  { label: t('lab.metric.outcome', undefined, locale), value: reproRes.summary.passed ? t('lab.outcomeMatched', undefined, locale) : t('lab.outcomeDeviation', undefined, locale) },
                  { label: t('lab.metric.reference', undefined, locale), value: reproRes.summary.expected },
                  { label: t('lab.metric.computed', undefined, locale), value: reproRes.summary.actual },
                  { label: t('lab.metric.diff', undefined, locale), value: reproRes.summary.abs_diff },
                  { label: t('lab.metric.inputFiles', undefined, locale), value: reproRes.summary.input_hashes_verified ? t('lab.unchanged', undefined, locale) : t('lab.modified', undefined, locale) },
                ]}
              />
            )}
          </div>
        </div>
      )}

      {sub === 'code' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title"><Code2 size={14} /> {t('lab.codeTitle', undefined, locale)}</span>
            {codeRes?.code?.audit && (
              <span className={`ocean-pill ${codeRes.code.audit.syntax_valid ? 'ocean-pill-ok' : 'ocean-pill-alert'}`}>
                <CheckCircle2 size={11} /> {codeRes.code.audit.syntax_valid ? t('lab.codeChecked', undefined, locale) : t('lab.codeCheckSyntax', undefined, locale)}
              </span>
            )}
          </div>
          <div className="oc-card-b">
            <div className="ocean-row-end">
              <div className="ocean-field">
                <label>{t('lab.templateLabel', undefined, locale)}</label>
                <OceanSelect
                  searchable={false}
                  value={codeTask}
                  options={codeTemplateOptions}
                  aria-label={t('lab.templateLabel', undefined, locale)}
                  onValueChange={v => setCodeTask(v as any)}
                />
              </div>
              <div className="ocean-segmented">
                <button type="button" aria-pressed={codeLang === 'python'} onClick={() => setCodeLang('python')}>Python</button>
                <button type="button" aria-pressed={codeLang === 'matlab'} onClick={() => setCodeLang('matlab')}>MATLAB</button>
              </div>
              <button
                type="button"
                className="ocean-btn ocean-btn-primary"
                disabled={Boolean(state.busyAction)}
                onClick={() => {
                  const meta = state.inspectMeta?.metadata;
                  const firstVar = meta?.variables?.find((v: any) => !String(v.name).toUpperCase().endsWith('_QC'))?.name;
                  void executeStudioAction('code', {
                    task: codeTask,
                    path: state.activePath || 'ocean_dataset.nc',
                    ...(firstVar ? { variable: firstVar } : {}),
                    ...(meta?.vertical_coordinate?.name ? { depth_name: meta.vertical_coordinate.name } : {}),
                  });
                }}
              >
                {t('lab.generateScript', undefined, locale)}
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
                      showToast(t('lab.toastCopied', { lang: codeLang.toUpperCase() }, locale));
                    }}
                  >
                    <Copy size={12} /> {t('lab.copy', undefined, locale)}
                  </button>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm"
                    onClick={() => void saveScriptToWorkspace()}
                  >
                    <FolderDown size={12} /> {t('lab.saveWorkspace', undefined, locale)}
                  </button>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm ocean-btn-primary"
                    onClick={() => void askAgent(
                      t('prompt.labRefineCode', {
                        lang: codeLang.toUpperCase(),
                        task: codeTask,
                        file: activeName,
                      }, locale),
                    )}
                  >
                    <MessageSquare size={12} /> {t('lab.refineAgent', undefined, locale)}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
