import { FormEvent, useEffect, useState } from 'react';
import { CheckCircle2, Code2, Copy, FlaskConical, FolderDown, MessageSquare, Play, Search, Sparkles, Terminal } from 'lucide-react';
import { oceanApi, sendToAgent } from '../api/client';
import { FigureStage } from '../components/FigureStage';
import { SeagullIcon } from '../components/Icons';
import { MetricStrip } from '../components/MetricStrip';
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

  const [ogQuery, setOgQuery] = useState('');
  const [ogMode, setOgMode] = useState<'search_papers' | 'search_events' | 'search_evidence'>('search_papers');

  const [reproPreset, setReproPreset] = useState<'hobday' | 'deboyer' | 'taylor' | 'custom'>('deboyer');
  const [paperTitle, setPaperTitle] = useState('de Boyer Montégut et al. (2004) Mixed Layer Depth');
  const [reproMetric, setReproMetric] = useState('mld_m');
  const [reproExpected, setReproExpected] = useState('');
  const [reproTol, setReproTol] = useState('3.0');
  const [selectedManifest, setSelectedManifest] = useState('');
  const [showReproScript, setShowReproScript] = useState(false);

  const [codeTask, setCodeTask] = useState<'inspect' | 'plot_sst' | 'plot_currents' | 'argo_mld_ts' | 'mhw_hobday' | 'forecast_eval'>('plot_sst');
  const [codeLang, setCodeLang] = useState<'python' | 'matlab'>('python');
  const [editCodeMode, setEditCodeMode] = useState(false);
  const [codeDrafts, setCodeDrafts] = useState<{ python?: string; matlab?: string }>({});

  const ogRes = state.lastResults.oceangraph;
  const reproRes = state.lastResults.reproduce;
  const codeRes = state.lastResults.code;
  const runCodeRes = state.lastResults.run_code;
  const candidateRuns = state.runs.filter(r => ['argo', 'evaluate', 'summary', 'events'].includes(r.action));
  const verifiableRuns = state.runs.filter(r => r.action !== 'code' && r.action !== 'run_code' && r.action !== 'report' && r.action !== 'sample');
  const targetManifest = selectedManifest || candidateRuns[0]?.manifestPath || verifiableRuns[0]?.manifestPath || '';

  useEffect(() => {
    setCodeDrafts({});
  }, [codeRes?.manifest?.run_id]);

  const activeName = fileNameOnly(state.activePath);
  const effectiveReproPath = (() => {
    if (reproPreset === 'deboyer') {
      return state.datasets.find(d => d.kind === 'argo' || /argo/i.test(d.name))?.path || state.activePath;
    }
    if (reproPreset === 'taylor') {
      return state.datasets.find(d => d.kind === 'hindcast' || /hindcast|skill/i.test(d.name))?.path || state.activePath;
    }
    if (reproPreset === 'hobday') {
      return state.datasets.find(d => /scs|sst|mhw|oisst/i.test(d.name) && d.kind !== 'argo')?.path || state.activePath;
    }
    return state.activePath;
  })();

  async function askAgent(prompt: string) {
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? t('toast.askedAgent', undefined, locale) : res.ok ? t('toast.stagedPrompt', undefined, locale) : (res.error || t('toast.noSession', undefined, locale)));
  }

  function applyReproPreset(preset: 'hobday' | 'deboyer' | 'taylor' | 'custom') {
    setReproPreset(preset);
    if (preset === 'hobday') {
      setPaperTitle('Hobday et al. (2016) Marine Heatwave P90');
      setReproMetric('event_count');
      setReproTol('3.0');
    } else if (preset === 'deboyer') {
      setPaperTitle('de Boyer Montégut et al. (2004) Mixed Layer Depth');
      setReproMetric('mld_m');
      setReproTol('3.0');
    } else if (preset === 'taylor') {
      setPaperTitle('Taylor (2001) Multi-Model Skill Score');
      setReproMetric('models.model_xihe.rmse');
      setReproTol('0.5');
    } else {
      setPaperTitle('');
    }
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

  function generateSelectedRecipe(nextTask: typeof codeTask) {
    setCodeTask(nextTask);
    const meta = state.inspectMeta?.metadata;
    const firstVar = meta?.variables?.find((v: any) => !String(v.name).toUpperCase().endsWith('_QC'))?.name;
    void executeStudioAction('code', {
      task: nextTask,
      path: state.activePath || 'ocean_dataset.nc',
      ...(firstVar ? { variable: firstVar } : {}),
      ...(meta?.vertical_coordinate?.name ? { depth_name: meta.vertical_coordinate.name } : {}),
    });
  }

  async function saveScriptToWorkspace() {
    const text = codeDrafts[codeLang] ?? (codeLang === 'python' ? codeRes?.code?.python : codeRes?.code?.matlab);
    if (!text) return;
    const filename = `${codeTask}.${codeLang === 'python' ? 'py' : 'm'}`;
    const saved = await oceanApi('save_script', { body: { filename, content: text, cwd: state.cwd || undefined } });
    showToast(t('lab.toastSavedScript', { path: saved.relativePath }, locale));
  }

  const displayedCode = codeDrafts[codeLang] ?? (codeRes?.code ? (codeLang === 'python' ? codeRes.code.python : codeRes.code.matlab) : '');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* ---- Code Generation, Live Execution & Auto-Debug ---- */}
      {sub === 'code' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title"><Code2 size={14} /> <span className="oc-heading-mark">{t('lab.codeTitle', undefined, locale)}</span></span>
            <div className="ocean-segmented">
              <button type="button" aria-pressed={codeLang === 'python'} onClick={() => setCodeLang('python')}>Python</button>
              <button type="button" aria-pressed={codeLang === 'matlab'} onClick={() => setCodeLang('matlab')}>MATLAB</button>
            </div>
          </div>
          <div className="oc-card-b">
            <div>
              <div className="oc-chip-label">{t('lab.templateLabel', undefined, locale)}</div>
              <div className="oc-tile-grid cols-3">
                {(
                  [
                    ['inspect', t('tmpl.inspect', undefined, locale), t('tmpl.inspectMeta', undefined, locale), ''],
                    ['plot_sst', t('tmpl.plotSst', undefined, locale), t('tmpl.plotSstMeta', undefined, locale), 'tone-peach'],
                    ['plot_currents', t('tmpl.plotCurrents', undefined, locale), t('tmpl.plotCurrentsMeta', undefined, locale), 'tone-mint'],
                    ['argo_mld_ts', t('tmpl.argoMld', undefined, locale), t('tmpl.argoMldMeta', undefined, locale), ''],
                    ['mhw_hobday', t('tmpl.mhw', undefined, locale), t('tmpl.mhwMeta', undefined, locale), 'tone-sun'],
                    ['forecast_eval', t('tmpl.eval', undefined, locale), t('tmpl.evalMeta', undefined, locale), 'tone-lilac'],
                  ] as const
                ).map(([tid, tTitle, tDesc, tone]) => (
                  <button
                    key={tid}
                    type="button"
                    className={`oc-mode-tile ${tone} ${codeTask === tid ? 'is-on' : ''}`}
                    onClick={() => generateSelectedRecipe(tid)}
                  >
                    <div className="oc-mode-tile-top"><span>{tTitle}</span></div>
                    <span className="oc-mode-tile-sub">{tDesc}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="ocean-row" style={{ justifyContent: 'space-between' }}>
              <button
                type="button"
                className="ocean-btn ocean-btn-blue"
                disabled={Boolean(state.busyAction)}
                onClick={() => generateSelectedRecipe(codeTask)}
              >
                <Code2 size={12} /> {t('lab.generateScript', undefined, locale)}
              </button>
              {codeRes?.code?.audit && (
                <span className={`ocean-pill ${codeRes.code.audit.syntax_valid ? 'ocean-pill-ok' : 'ocean-pill-alert'}`}>
                  <CheckCircle2 size={11} /> {codeRes.code.audit.syntax_valid ? t('lab.codeChecked', undefined, locale) : t('lab.codeCheckSyntax', undefined, locale)}
                </span>
              )}
            </div>

            {(codeRes?.code || codeDrafts[codeLang]) && (
              <>
                {editCodeMode ? (
                  <textarea
                    className="ocean-code-editor"
                    value={displayedCode}
                    onChange={e => setCodeDrafts(prev => ({ ...prev, [codeLang]: e.target.value }))}
                    spellCheck={false}
                  />
                ) : (
                  <pre className="ocean-code">
                    {highlightCodeLines(displayedCode, codeLang)}
                  </pre>
                )}

                <div className="ocean-row">
                  {codeLang === 'python' && (
                    <button
                      type="button"
                      className="ocean-btn ocean-btn-primary ocean-btn-sm"
                      disabled={Boolean(state.busyAction) || !displayedCode.trim()}
                      onClick={() => void executeStudioAction('run_code', { code: displayedCode, task: codeTask })}
                    >
                      <Play size={12} /> {t('lab.runCodeBtn', undefined, locale)}
                    </button>
                  )}
                  <button
                    type="button"
                    className={`ocean-btn ocean-btn-sm ${editCodeMode ? 'ocean-btn-blue' : ''}`}
                    onClick={() => setEditCodeMode(v => !v)}
                  >
                    {editCodeMode ? t('lab.viewModeBtn', undefined, locale) : t('lab.editModeBtn', undefined, locale)}
                  </button>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm"
                    onClick={() => {
                      void navigator.clipboard?.writeText(displayedCode);
                      showToast(t('lab.toastCopied', { lang: codeLang.toUpperCase() }, locale));
                    }}
                  >
                    <Copy size={12} /> {t('lab.copy', undefined, locale)}
                  </button>
                  <button type="button" className="ocean-btn ocean-btn-sm" onClick={() => void saveScriptToWorkspace()}>
                    <FolderDown size={12} /> {t('lab.saveWorkspace', undefined, locale)}
                  </button>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm"
                    onClick={() => void askAgent(
                      t('prompt.labRefineCode', { lang: codeLang.toUpperCase(), task: codeTask, file: activeName }, locale),
                    )}
                  >
                    <MessageSquare size={12} /> {t('lab.refineAgent', undefined, locale)}
                  </button>
                </div>
              </>
            )}

            {runCodeRes?.execution && (
              <div className="oc-run-terminal">
                <div className={`oc-run-terminal-h ${runCodeRes.summary?.passed ? 'is-ok' : 'is-err'}`}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Terminal size={13} />
                    {runCodeRes.summary?.passed
                      ? t('lab.runPassed', { ms: runCodeRes.summary.duration_ms }, locale)
                      : t('lab.runFailed', { err: runCodeRes.execution.diagnostics?.error_type || 'Error' }, locale)}
                  </span>
                  {!runCodeRes.summary?.passed && (
                    <button
                      type="button"
                      className="ocean-btn ocean-btn-sm ocean-btn-primary"
                      onClick={() => void askAgent(
                        t('prompt.fixCode', {
                          errorType: runCodeRes.execution.diagnostics?.error_type || 'RuntimeError',
                          rootCause: runCodeRes.execution.diagnostics?.root_cause || '',
                          code: displayedCode.slice(0, 1800),
                          stderr: String(runCodeRes.execution.stderr || '').slice(0, 1200),
                          file: activeName,
                        }, locale),
                      )}
                    >
                      <Sparkles size={11} /> {t('lab.autoFixAgent', undefined, locale)}
                    </button>
                  )}
                </div>
                {runCodeRes.execution.stdout && <pre>{runCodeRes.execution.stdout}</pre>}
                {runCodeRes.execution.stderr && (
                  <pre style={{ color: 'var(--oc-danger)' }}>{runCodeRes.execution.stderr}</pre>
                )}
                {Array.isArray(runCodeRes.execution.diagnostics?.fix_hints) && (
                  <div style={{ padding: '7px 11px', borderTop: '1px solid var(--oc-border-soft)', fontSize: 11.5 }}>
                    {runCodeRes.execution.diagnostics.fix_hints.map((h: string) => <div key={h}>• {h}</div>)}
                  </div>
                )}
              </div>
            )}

            {runCodeRes?.artifact_urls?.figure_png && (
              <FigureStage imageUrl={runCodeRes.artifact_urls.figure_png} caption={codeTask} />
            )}
          </div>
        </div>
      )}

      {/* ---- OceanGraph Literature & XiHe Forecast ---- */}
      {sub === 'oceangraph' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title"><SeagullIcon size={14} /> <span className="oc-heading-mark">{t('lab.ogTitle', undefined, locale)}</span></span>
            <span className={`ocean-pill ${state.statusInfo?.health?.oceangraph_installed ? 'ocean-pill-ok' : 'ocean-pill-accent'}`}>
              {state.statusInfo?.health?.oceangraph_installed ? t('lab.ogLinked', undefined, locale) : t('lab.ogLocal', undefined, locale)}
            </span>
          </div>
          <div className="oc-card-b">
            <form onSubmit={handleSearchOceanGraph} className="oc-search-pill">
              <Search size={14} style={{ color: 'var(--oc-ink-3)', flexShrink: 0 }} />
              <input
                value={ogQuery}
                onChange={e => setOgQuery(e.target.value)}
                placeholder={t('lab.queryPlaceholder', undefined, locale)}
              />
              <button type="submit" className="ocean-btn ocean-btn-primary ocean-btn-sm" disabled={Boolean(state.busyAction)}>
                {t('lab.searchLit', undefined, locale)}
              </button>
            </form>

            <div className="ocean-row" style={{ justifyContent: 'space-between' }}>
              <div className="oc-chip-group">
                {(
                  [
                    ['search_papers', t('lab.scopePapers', undefined, locale)],
                    ['search_events', t('lab.scopeEvents', undefined, locale)],
                    ['search_evidence', t('lab.scopeEvidence', undefined, locale)],
                  ] as const
                ).map(([mId, mLbl]) => (
                  <button key={mId} type="button" className={`oc-chip ${ogMode === mId ? 'is-on' : ''}`} onClick={() => setOgMode(mId)}>
                    {mLbl}
                  </button>
                ))}
              </div>
              <div className="ocean-row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className="ocean-btn ocean-btn-sm"
                  onClick={() => {
                    const topic = ogQuery.trim() || t('prompt.labDefaultTopic', undefined, locale);
                    void askAgent(t('prompt.labLiterature', { topic, file: activeName, bbox: state.bbox.join(', ') }, locale));
                  }}
                >
                  <Sparkles size={11} /> {t('lab.groundClaims', undefined, locale)}
                </button>
                {state.activePath && (
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm ocean-btn-blue"
                    disabled={Boolean(state.busyAction)}
                    onClick={() => void executeStudioAction('oceangraph', { mode: 'xihe_forecast_inspect', path: state.activePath }).then(r => {
                      if (r) showToast(t('lab.toastXihe', undefined, locale));
                    })}
                  >
                    {t('lab.checkXihe', undefined, locale)}
                  </button>
                )}
              </div>
            </div>

            <div className="oc-chip-group">
              {['South China Sea warm pool', 'Kuroshio intrusion eddies', 'Marine heatwave onset', 'Barrier layer salinity'].map(q => (
                <button
                  key={q}
                  type="button"
                  className="oc-chip"
                  onClick={() => {
                    setOgQuery(q);
                    void executeStudioAction('oceangraph', { mode: ogMode, query: q, top_k: 6 });
                  }}
                >
                  {q}
                </button>
              ))}
            </div>

            {ogRes?.warnings?.length > 0 && (
              <div className="ocean-warning-box">{ogRes.warnings.map((w: string) => <div key={w}>{w}</div>)}</div>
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
                  <div key={idx} className="oc-var-card">
                    <div style={{ fontWeight: 700 }}>{cit.title || cit.id || `#${idx + 1}`}</div>
                    <div className="ocean-muted" style={{ fontSize: 11 }}>{cit.year || ''} {cit.source || ''}</div>
                    {cit.snippet && <div style={{ marginTop: 3, fontSize: 12 }}>{String(cit.snippet).slice(0, 220)}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ---- Paper-to-Experiment Runnable Pipeline Replication ---- */}
      {sub === 'reproduce' && (
        <div className="oc-card">
          <div className="oc-card-h">
            <span className="ocean-card-title"><FlaskConical size={14} /> <span className="oc-heading-mark">{t('lab.reproTitle', undefined, locale)}</span></span>
            {effectiveReproPath && <span className="ocean-pill ocean-pill-accent ocean-mono">{fileNameOnly(effectiveReproPath)}</span>}
          </div>
          <div className="oc-card-b">
            <div>
              <div className="oc-chip-label">{t('lab.reproPresetLabel', undefined, locale)}</div>
              <div className="oc-chip-group">
                {(
                  [
                    ['deboyer', t('lab.preset.deboyer', undefined, locale)],
                    ['hobday', t('lab.preset.hobday', undefined, locale)],
                    ['taylor', t('lab.preset.taylor', undefined, locale)],
                    ['custom', t('lab.reproCustomBtn', undefined, locale)],
                  ] as const
                ).map(([pid, plbl]) => (
                  <button
                    key={pid}
                    type="button"
                    className={`oc-chip ${reproPreset === pid ? 'is-on tone-sun' : ''}`}
                    onClick={() => applyReproPreset(pid)}
                  >
                    {plbl}
                  </button>
                ))}
              </div>
            </div>

            {reproPreset === 'custom' && (
              <div className="ocean-field">
                <label>{t('lab.paperLabel', undefined, locale)}</label>
                <input
                  className="ocean-input"
                  value={paperTitle}
                  onChange={e => setPaperTitle(e.target.value)}
                  placeholder={t('lab.paperPlaceholder', undefined, locale)}
                />
              </div>
            )}

            <div>
              <div className="oc-chip-label">{t('lab.metricLabel', undefined, locale)}</div>
              <div className="oc-chip-group">
                {(
                  [
                    ['mld_m', t('metric.mld', undefined, locale)],
                    ['blt_m', t('metric.blt', undefined, locale)],
                    ['ohc_0_300m_gj_m2', t('metric.ohc', undefined, locale)],
                    ['mean', t('metric.mean', undefined, locale)],
                    ['event_count', t('metric.events', undefined, locale)],
                    ['max_intensity_c', t('metric.mhwPeak', undefined, locale)],
                  ] as const
                ).map(([mk, mlbl]) => (
                  <button
                    key={mk}
                    type="button"
                    className={`oc-chip ${reproMetric === mk ? 'is-on' : ''}`}
                    onClick={() => setReproMetric(mk)}
                  >
                    {mlbl}
                  </button>
                ))}
              </div>
            </div>

            {verifiableRuns.length > 0 && (
              <div>
                <div className="oc-chip-label">{t('lab.findingLabel', undefined, locale)}</div>
                <div className="oc-chip-group">
                  {verifiableRuns.slice(0, 6).map(r => (
                    <button
                      key={r.manifestPath}
                      type="button"
                      className={`oc-chip ${targetManifest === r.manifestPath ? 'is-on tone-mint' : ''}`}
                      onClick={() => setSelectedManifest(r.manifestPath)}
                    >
                      <span>{r.humanTitle || r.action.toUpperCase()}</span>
                    </button>
                  ))}
                  {targetManifest && (
                    <button
                      type="button"
                      className="ocean-btn ocean-btn-sm ocean-btn-blue"
                      disabled={Boolean(state.busyAction)}
                      onClick={() => void executeStudioAction('reproduce', {
                        mode: 'replay',
                        manifest_path: targetManifest,
                        metric: reproMetric,
                        ...(reproExpected.trim() ? { expected: Number(reproExpected) } : {}),
                        tolerance: Number(reproTol) || 3.0,
                      })}
                    >
                      {t('lab.verifyBtn', undefined, locale)}
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="ocean-row-end">
              <div className="ocean-field">
                <label>{t('lab.expectedLabel', undefined, locale)}</label>
                <input
                  className="ocean-input ocean-mono"
                  value={reproExpected}
                  onChange={e => setReproExpected(e.target.value)}
                  placeholder="35.0"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span className="ocean-muted" style={{ fontSize: 11, fontWeight: 700 }}>{t('lab.toleranceLabel', undefined, locale)}</span>
                <div className="oc-chip-group">
                  {['0.5', '1.0', '3.0'].map(tol => (
                    <button key={tol} type="button" className={`oc-chip ${reproTol === tol ? 'is-on' : ''}`} onClick={() => setReproTol(tol)}>
                      ±{tol}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="ocean-row">
              <button
                type="button"
                className="ocean-btn ocean-btn-primary"
                disabled={!state.activePath || Boolean(state.busyAction)}
                onClick={() => void executeStudioAction('reproduce', {
                  mode: 'execute',
                  paper: paperTitle.trim() || 'OceanDSH Paper Experiment',
                  dataset: effectiveReproPath,
                  metric: reproMetric,
                  ...(reproExpected.trim() ? { expected: Number(reproExpected) } : {}),
                  tolerance: Number(reproTol) || 3.0,
                })}
              >
                <Play size={12} /> {t('lab.reproRunPipeline', undefined, locale)}
              </button>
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
                    dataset: effectiveReproPath || undefined,
                    bbox: state.bbox,
                    metric: reproMetric,
                    ...(reproExpected.trim() ? { expected: Number(reproExpected) } : {}),
                    tolerance: Number(reproTol) || 3.0,
                  }).then(r => { if (r) showToast(t('lab.toastProtocolReady', undefined, locale)); });
                }}
              >
                {t('lab.structureBtn', undefined, locale)}
              </button>
              <button
                type="button"
                className="ocean-btn ocean-btn-sm"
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

            {reproRes?.plan && (
              <div className="oc-sub-divider">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: 12.5 }}>{t('lab.protocolTitle', { paper: reproRes.plan.confirmed_specs?.paper || paperTitle }, locale)}</strong>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm ocean-btn-blue"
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
                  <div className="oc-var-card">
                    <div className="ocean-kpi-label">{t('lab.confirmedSpec', undefined, locale)}</div>
                    <div className="ocean-muted" style={{ fontSize: 11.5 }}>
                      ROI: [{(reproRes.plan.confirmed_specs?.region_bbox || state.bbox).join(', ')}] · {reproRes.plan.confirmed_specs?.target_metric || reproMetric}
                    </div>
                  </div>
                  <div className="oc-var-card">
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

            {Array.isArray(reproRes?.steps) && (
              <div className="oc-sub-divider">
                <div className="oc-chip-label">
                  {t('lab.reproStepsTitle', { passed: reproRes.summary?.steps_passed ?? 0, total: reproRes.summary?.steps_total ?? reproRes.steps.length }, locale)}
                </div>
                <div className="oc-step-list">
                  {reproRes.steps.map((st: any) => (
                    <div key={st.id} className="oc-step-item">
                      <span style={{ fontWeight: 700 }}>{st.label}</span>
                      <span className="ocean-pill ocean-pill-ok ocean-mono">{st.detail}</span>
                    </div>
                  ))}
                </div>
                <MetricStrip
                  items={[
                    {
                      label: t('lab.metric.outcome', undefined, locale),
                      value: reproRes.summary?.verification_status === 'baseline'
                        ? t('lab.outcomeBaseline', undefined, locale)
                        : (reproRes.summary?.passed ? t('lab.outcomeMatched', undefined, locale) : t('lab.outcomeDeviation', undefined, locale)),
                    },
                    { label: t('lab.metric.computed', undefined, locale), value: reproRes.summary?.actual ?? '—' },
                    ...(reproRes.summary?.expected !== null && reproRes.summary?.expected !== undefined
                      ? [
                          { label: t('lab.metric.reference', undefined, locale), value: reproRes.summary.expected },
                          { label: t('lab.metric.diff', undefined, locale), value: reproRes.summary.abs_diff },
                        ]
                      : []),
                  ]}
                />
              </div>
            )}

            {reproRes?.script_python && (
              <div>
                <button
                  type="button"
                  className={`oc-chip ${showReproScript ? 'is-on' : ''}`}
                  onClick={() => setShowReproScript(v => !v)}
                >
                  <Code2 size={12} /> {t('lab.reproScriptToggle', undefined, locale)}
                </button>
                {showReproScript && (
                  <pre className="ocean-code" style={{ marginTop: 8 }}>
                    {highlightCodeLines(reproRes.script_python, 'python')}
                  </pre>
                )}
              </div>
            )}

            {reproRes?.artifact_urls?.figure_png && (
              <FigureStage imageUrl={reproRes.artifact_urls.figure_png} caption={reproRes.summary?.paper} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
