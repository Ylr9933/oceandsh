import { useMemo, useState } from 'react';
import { CheckCircle2, Code2, ExternalLink, MessageSquare, Play } from 'lucide-react';
import { sendToAgent } from '../../api/client';
import { DatasetPicker } from '../../components/DatasetPicker';
import { FigureStage } from '../../components/FigureStage';
import { LogbookIcon, NauticalCompassIcon } from '../../components/Icons';
import { t, useLocale } from '../../i18n';
import { executeStudioAction, selectScopedDataset, showToast, StudioState, togglePinRun } from '../../state/studioStore';
import { filterDatasetsForScope, getDatasetDisplayName, isFlagVariableName } from '../../utils/datasetCatalog';

export function ForecastModule({ state, ctx }: { state: StudioState; ctx: any }) {
  const locale = useLocale();
  const [selectedModels, setSelectedModels] = useState<string[]>(['wenhai', 'xihe', 'hycom']);
  const [leadDays, setLeadDays] = useState<3 | 7 | 10 | 30>(7);
  const [fcstVars, setFcstVars] = useState<string[]>(['sst', 'uv']);
  const [runMode, setRunMode] = useState<'product' | 'cloud' | 'cluster'>('product');
  const [reportTitle, setReportTitle] = useState('');

  const validHindcasts = useMemo(
    () => filterDatasetsForScope(state.datasets, 'forecast_eval').all,
    [state.datasets],
  );
  const hindcastDs = useMemo(
    () => validHindcasts.find(d => d.path === state.scopedPaths.forecast) || validHindcasts[0] || null,
    [validHindcasts, state.scopedPaths.forecast],
  );

  const evalRes = state.lastResults.evaluate;
  const reportRes = state.lastResults.report;
  const ogRes = state.lastResults.oceangraph;
  const evalRows = evalRes?.summary?.models ? Object.entries(evalRes.summary.models) as [string, any][] : [];
  const scientificRuns = state.runs.filter(r => r.action !== 'report' && r.action !== 'sample');
  const pinnedRuns = scientificRuns.filter(r => state.pinnedRunIds.includes(r.runId));
  const codeRunsCount = scientificRuns.filter(r => r.action === 'code' || r.action === 'run_code' || r.action === 'reproduce').length;
  const figRunsCount = scientificRuns.filter(r => r.artifactUrls?.figure_png || r.artifactUrls?.ts_figure_png).length;

  function toggleItem(list: string[], setter: (v: string[]) => void, id: string) {
    if (list.includes(id)) {
      if (list.length > 1) setter(list.filter(x => x !== id));
    } else {
      setter([...list, id]);
    }
  }

  async function loadReferenceHindcast() {
    const sampleRes = await executeStudioAction('sample');
    const hc = sampleRes?.summary?.files?.forecast_hindcast;
    if (hc) await selectScopedDataset('forecast', hc);
    return hc || '';
  }

  async function runOneClickEvaluation() {
    let target = hindcastDs;
    if (!target) {
      const hc = await loadReferenceHindcast();
      target = hc
        ? {
          path: hc,
          name: 'scs_synthetic_hindcast.nc',
          header: { variables: [{ name: 'obs_sst' }, { name: 'model_wenhai' }, { name: 'model_xihe' }, { name: 'model_hycom' }, { name: 'climatology_sst' }, { name: 'cell_area' }] },
        } as any
        : null;
    }
    if (!target) return;

    const availNames = (target.header?.variables || [])
      .map((v: any) => String(v.name))
      .filter((n: string) => !isFlagVariableName(n));
    const obsVar = availNames.find((n: string) => /^obs/i.test(n)) || availNames[0];
    const picked: string[] = [];
    if (selectedModels.includes('wenhai')) {
      const w = availNames.find((n: string) => /wenhai/i.test(n));
      if (w) picked.push(w);
    }
    if (selectedModels.includes('xihe')) {
      const x = availNames.find((n: string) => /xihe/i.test(n));
      if (x) picked.push(x);
    }
    if (selectedModels.includes('hycom')) {
      const h = availNames.find((n: string) => /hycom|glo12/i.test(n));
      if (h) picked.push(h);
    }
    const fallbackMods = availNames.filter((n: string) => n !== obsVar && !/clim|area|mask/i.test(n));
    const modelVars = picked.length > 0 ? picked : fallbackMods.slice(0, 3);
    if (!obsVar || modelVars.length === 0) return;
    const climVar = availNames.find((n: string) => /clim/i.test(n));
    const weightVar = availNames.find((n: string) => /area|weight/i.test(n));

    await executeStudioAction('oceangraph', { mode: 'forecast_inspect', path: target.path });
    await executeStudioAction('evaluate', {
      path: target.path,
      obs_var: obsVar,
      model_vars: modelVars,
      ...(climVar ? { clim_var: climVar } : {}),
      ...(weightVar ? { weight_var: weightVar } : {}),
    });
  }

  async function dispatchRemoteForecast() {
    const modeLabel = t(runMode === 'product' ? 'v5.fcst.modeProduct' : runMode === 'cloud' ? 'v5.fcst.modeCloud' : 'v5.fcst.modeCluster', undefined, locale);
    const prompt = t('v5.fcst.promptForecast', {
      bbox: state.bbox.join(', '),
      models: selectedModels.join(', '),
      lead: leadDays,
      vars: fcstVars.join(', '),
      mode: modeLabel,
      file: hindcastDs ? getDatasetDisplayName(hindcastDs) : 'hindcast.nc',
    }, locale);
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? t('toast.askedAgent', undefined, locale) : res.ok ? t('toast.stagedPrompt', undefined, locale) : (res.error || t('toast.noSession', undefined, locale)));
  }

  async function compileOneClickReport() {
    if (scientificRuns.length === 0) await runOneClickEvaluation();
    const targets = pinnedRuns.length > 0 ? pinnedRuns : scientificRuns.slice(0, 8);
    if (targets.length === 0) {
      showToast(t('reports.toastNeedRun', undefined, locale));
      return;
    }
    const r = await executeStudioAction('report', {
      manifests: targets.map(x => x.manifestPath),
      title: reportTitle.trim() || t('reports.briefPlaceholder', undefined, locale),
      citations: state.lastResults.oceangraph?.citations || [],
    });
    if (r) showToast(t('reports.toastCompiled', undefined, locale));
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {evalRes?.artifact_urls?.figure_png && (
        <FigureStage
          imageUrl={evalRes.artifact_urls.figure_png}
          caption={`Taylor · ${evalRes.summary?.best_rmse_model || 'WenHai / XiHe'}`}
          runId={evalRes.manifest?.run_id}
          pinned={Boolean(evalRes.manifest?.run_id && state.pinnedRunIds.includes(evalRes.manifest.run_id))}
          onPin={evalRes.manifest?.run_id ? () => void togglePinRun(evalRes.manifest.run_id) : undefined}
          onDiscuss={() => void sendToAgent(ctx, state.sessionId, t('prompt.skillCompare', { file: hindcastDs ? getDatasetDisplayName(hindcastDs) : 'hindcast.nc', best: evalRes.summary?.best_rmse_model || 'model_wenhai' }, locale), { autoSend: true })}
        />
      )}

      {/* Card 1: WenHai & XiHe Multi-Model Forecast Platform */}
      <div className="oc-card">
        <div className="oc-card-h">
          <span className="ocean-card-title"><NauticalCompassIcon size={14} /> <span className="oc-heading-mark">{t('v5.fcst.title', undefined, locale)}</span></span>
          <span className="ocean-pill ocean-pill-ok">{t('v5.fcst.badge', undefined, locale)}</span>
        </div>
        <div className="oc-card-b">
          <DatasetPicker
            label={t('ds.picker.forecastLabel', undefined, locale)}
            scope="forecast_eval"
            datasets={state.datasets}
            selectedPath={hindcastDs?.path || ''}
            onSelect={p => void selectScopedDataset('forecast', p)}
            emptyActionLabel={t('ds.empty.forecastLoad', undefined, locale)}
            onEmptyAction={() => void loadReferenceHindcast()}
          />
          {!hindcastDs && (
            <div className="ocean-warning-box">
              <strong>{t('ds.empty.forecastTitle', undefined, locale)}</strong>
              <span style={{ fontSize: 11.5 }}>{t('ds.empty.forecastDesc', undefined, locale)}</span>
            </div>
          )}
          <div>
            <div className="oc-chip-label">{t('v5.fcst.modelsLabel', undefined, locale)}</div>
            <div className="oc-tile-grid cols-3">
              <button type="button" className={`oc-mode-tile ${selectedModels.includes('wenhai') ? 'is-on' : ''}`} onClick={() => toggleItem(selectedModels, setSelectedModels, 'wenhai')}>
                <div className="oc-mode-tile-top"><span>{t('v5.fcst.modelWenhai', undefined, locale)}</span></div>
                <span className="oc-mode-tile-sub">{t('v5.fcst.modelWenhaiMeta', undefined, locale)}</span>
              </button>
              <button type="button" className={`oc-mode-tile tone-sun ${selectedModels.includes('xihe') ? 'is-on' : ''}`} onClick={() => toggleItem(selectedModels, setSelectedModels, 'xihe')}>
                <div className="oc-mode-tile-top"><span>{t('v5.fcst.modelXihe', undefined, locale)}</span></div>
                <span className="oc-mode-tile-sub">{t('v5.fcst.modelXiheMeta', undefined, locale)}</span>
              </button>
              <button type="button" className={`oc-mode-tile tone-lilac ${selectedModels.includes('hycom') ? 'is-on' : ''}`} onClick={() => toggleItem(selectedModels, setSelectedModels, 'hycom')}>
                <div className="oc-mode-tile-top"><span>{t('v5.fcst.modelHycom', undefined, locale)}</span></div>
                <span className="oc-mode-tile-sub">{t('v5.fcst.modelHycomMeta', undefined, locale)}</span>
              </button>
            </div>
          </div>

          <div className="oc-chip-group">
            <span className="ocean-muted" style={{ fontSize: 11, fontWeight: 700, marginRight: 2 }}>{t('v5.fcst.leadLabel', undefined, locale)}</span>
            {([3, 7, 10, 30] as const).map(d => (
              <button key={d} type="button" className={`oc-chip ${leadDays === d ? 'is-on tone-sun' : ''}`} onClick={() => setLeadDays(d)}>
                {t('v5.fcst.leadDays', { n: d }, locale)}
              </button>
            ))}
            {(
              [
                ['sst', t('v5.fcst.varSst', undefined, locale)],
                ['uv', t('v5.fcst.varUv', undefined, locale)],
                ['ssh', t('v5.fcst.varSsh', undefined, locale)],
                ['3d', t('v5.fcst.var3d', undefined, locale)],
              ] as const
            ).map(([vid, vlbl]) => (
              <button key={vid} type="button" className={`oc-chip ${fcstVars.includes(vid) ? 'is-on' : ''}`} onClick={() => toggleItem(fcstVars, setFcstVars, vid)}>
                {vlbl}
              </button>
            ))}
          </div>

          <div className="oc-chip-group">
            <span className="ocean-muted" style={{ fontSize: 11, fontWeight: 700, marginRight: 2 }}>{t('v5.fcst.modeLabel', undefined, locale)}</span>
            {(
              [
                ['product', t('v5.fcst.modeProduct', undefined, locale)],
                ['cloud', t('v5.fcst.modeCloud', undefined, locale)],
                ['cluster', t('v5.fcst.modeCluster', undefined, locale)],
              ] as const
            ).map(([mid, mlbl]) => (
              <button key={mid} type="button" className={`oc-chip ${runMode === mid ? 'is-on tone-mint' : ''}`} onClick={() => setRunMode(mid)}>
                {mlbl}
              </button>
            ))}
          </div>

          <div className="ocean-row">
            <button type="button" className="ocean-btn ocean-btn-primary" disabled={Boolean(state.busyAction)} onClick={() => void runOneClickEvaluation()}>
              <Play size={12} /> {t('v5.fcst.ctaEvaluate', undefined, locale)}
            </button>
            <button type="button" className="ocean-btn" onClick={() => void dispatchRemoteForecast()}>
              <MessageSquare size={12} /> {t('v5.fcst.ctaRemote', undefined, locale)}
            </button>
          </div>

          {(ogRes?.summary?.wenhai_compatible || ogRes?.summary?.xihe_compatible) && (
            <div className="ocean-pill ocean-pill-ok" style={{ alignSelf: 'flex-start' }}>
              <CheckCircle2 size={11} /> {t('v5.fcst.compatPill', undefined, locale)}
            </div>
          )}

          {evalRows.length > 0 && (
            <div className="ocean-table-wrap">
              <table className="ocean-table">
                <thead>
                  <tr>
                    <th>{t('skill.colModel', undefined, locale)}</th>
                    <th>Bias</th>
                    <th>RMSE</th>
                    <th>r</th>
                    <th>ACC</th>
                    <th>{t('skill.colSkill', undefined, locale)}</th>
                  </tr>
                </thead>
                <tbody>
                  {evalRows.map(([mName, m]) => (
                    <tr key={mName}>
                      <td><strong>{mName}</strong></td>
                      <td className="ocean-mono">{m.bias}</td>
                      <td className="ocean-mono">{m.rmse}</td>
                      <td className="ocean-mono">{m.pearson_r}</td>
                      <td className="ocean-mono">{m.acc ?? '—'}</td>
                      <td className="ocean-mono">{m.skill_score ?? m.murphy_skill_score ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Card 2: One-Click Evidence & Reproducible Report */}
      <div className="oc-card">
        <div className="oc-card-h">
          <span className="ocean-card-title"><LogbookIcon size={14} /> <span className="oc-heading-mark">{t('v5.fcst.reportTitle', undefined, locale)}</span></span>
          <span className="ocean-pill ocean-pill-sun">{t('reports.autoPinned', { n: Math.min(8, Math.max(1, scientificRuns.length)) }, locale)}</span>
        </div>
        <div className="oc-card-b">
          <div className="ocean-pill ocean-pill-accent" style={{ alignSelf: 'flex-start' }}>
            <Code2 size={12} /> {t('reports.evidenceSummary', { data: scientificRuns.length, figs: figRunsCount, code: codeRunsCount }, locale)}
          </div>
          <div className="ocean-field">
            <label>{t('reports.briefTitle', undefined, locale)}</label>
            <input className="ocean-input" value={reportTitle} onChange={e => setReportTitle(e.target.value)} placeholder={t('reports.briefPlaceholder', undefined, locale)} />
          </div>
          <div className="ocean-row">
            <button type="button" className="ocean-btn ocean-btn-primary" disabled={Boolean(state.busyAction)} onClick={() => void compileOneClickReport()}>
              {t('v5.fcst.ctaReport', undefined, locale)}
            </button>
          </div>
          {reportRes?.artifact_urls?.report_html && (
            <div className="ocean-row" style={{ gap: 6 }}>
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
    </div>
  );
}
