import { useEffect, useMemo, useState } from 'react';
import { KeyRound, MessageSquare, Play, Sparkles } from 'lucide-react';
import { sendToAgent } from '../../api/client';
import { DatasetPicker } from '../../components/DatasetPicker';
import { FigureStage } from '../../components/FigureStage';
import { NauticalCompassIcon } from '../../components/Icons';
import { t, useLocale } from '../../i18n';
import { ensureInspectLoaded, executeStudioAction, openKeyModal, patchStudio, selectScopedDataset, showToast, StudioState, togglePinRun } from '../../state/studioStore';
import { filterDatasetsForScope, isFlagVariableName } from '../../utils/datasetCatalog';
import { formatUnits } from '../../utils/formatters';

export function ForecastModule({ state, ctx }: { state: StudioState; ctx: any }) {
  const locale = useLocale();
  const [selectedModels, setSelectedModels] = useState<string[]>(['wenhai', 'xihe', 'hycom']);
  const [leadDays, setLeadDays] = useState<3 | 7 | 10 | 30>(7);
  const [fcstVars, setFcstVars] = useState<string[]>(['sst', 'uv']);
  const [runMode, setRunMode] = useState<'product' | 'cloud' | 'cluster'>('product');
  const [obs, setObs] = useState('');
  const [models, setModels] = useState<string[]>([]);
  const [days, setDays] = useState(7);
  const [baselineVar, setBaselineVar] = useState('');
  const [initialPath, setInitialPath] = useState('');
  const grids = filterDatasetsForScope(state.datasets, 'forecast_initial').all;
  const grid = grids.find(d => d.path === initialPath)
    || grids.find(d => d.path === state.scopedPaths.visual && d.runAction !== 'forecast')
    || grids.find(d => !d.isDerived && d.runAction !== 'forecast') || grids[0];
  const fields = (grid?.header?.variables || []).filter(v => v.dims.some(dim => /^(time|time_counter|date|t)$/i.test(dim)) && !isFlagVariableName(v.name));
  const field = fields.find(v => v.name === baselineVar)?.name || fields[0]?.name;
  useEffect(() => {
    if (grid?.path && !state.scopedInspectCache[grid.path]?.metadata) {
      void ensureInspectLoaded(grid.path);
    }
  }, [grid?.path, state.scopedInspectCache]);
  const gridMeta = grid?.path ? state.scopedInspectCache[grid.path]?.metadata : null;
  const gridInitTimeRaw = gridMeta?.time_coverage?.end || (Array.isArray(gridMeta?.coord_values?.time) ? gridMeta.coord_values.time[gridMeta.coord_values.time.length - 1] : '');
  const gridInitDate = gridInitTimeRaw ? String(gridInitTimeRaw).slice(0, 10) : '';
  const projectedEndDate = useMemo(() => {
    if (!gridInitDate) return '';
    const d = Date.parse(gridInitDate);
    if (Number.isNaN(d)) return '';
    return new Date(d + days * 86400 * 1000).toISOString().slice(0, 10);
  }, [gridInitDate, days]);
  const baseline = state.lastResults.forecast;

  const validHindcasts = useMemo(
    () => filterDatasetsForScope(state.datasets, 'forecast_eval').all,
    [state.datasets],
  );
  const hindcastDs = useMemo(
    () => validHindcasts.find(d => d.path === state.scopedPaths.forecast) || validHindcasts[0] || null,
    [validHindcasts, state.scopedPaths.forecast],
  );

  const evalRes = state.lastResults.evaluate?._path === hindcastDs?.path ? state.lastResults.evaluate : null;
  const evalRows = evalRes?.summary?.models ? Object.entries(evalRes.summary.models) as [string, any][] : [];
  const scoresChanged = evalRes && (obs !== evalRes.summary.obs_var || models.length !== evalRows.length
    || evalRows.some(([name]) => !models.includes(name)));
  const allNames = (hindcastDs?.header?.variables || []).map(v => v.name).filter(n => !isFlagVariableName(n));
  const candidates = allNames.filter(n => !/clim|area|mask|weight/i.test(n));
  useEffect(() => {
    const first = evalRes?.summary?.obs_var || candidates.find(n => /^obs/i.test(n)) || '';
    setObs(first);
    setModels(evalRes ? Object.keys(evalRes.summary.models) : candidates.filter(n => n !== first && /model|wenhai|xihe|hycom|glo12/i.test(n)));
  }, [hindcastDs?.path, evalRes]);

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
    if (!hindcastDs || !obs || !models.length) return;
    await executeStudioAction('evaluate', {
      path: hindcastDs.path, obs_var: obs, model_vars: models, common_mask: true,
      clim_var: allNames.find(name => /clim/i.test(name)),
      weight_var: allNames.find(name => /area|weight/i.test(name)),
    });
  }

  async function runBaseline() {
    if (!grid || !field) return;
    setInitialPath(grid.path);
    const r = await executeStudioAction('forecast', {path: grid.path, variable: field, lead_days: days});
    if (r) patchStudio({activeVariable: field, activeTimeIndex: 0, activeDepthIndex: 0, plotKind: 'map'});
  }

  async function dispatchRemoteForecast() {
    const modeLabel = t(runMode === 'product' ? 'v5.fcst.modeProduct' : runMode === 'cloud' ? 'v5.fcst.modeCloud' : 'v5.fcst.modeCluster', undefined, locale);
    const prompt = t('v5.fcst.promptForecast', {
      bbox: state.bbox.join(', '),
      models: selectedModels.join(', '),
      lead: leadDays,
      vars: fcstVars.join(', '),
      mode: modeLabel,
      file: hindcastDs?.path || t('live.unknown'),
    }, locale);
    const res = await sendToAgent(ctx, state.sessionId, prompt + '\n' + t('live.request'), { autoSend: true });
    showToast(res.sent ? t('toast.askedAgent', undefined, locale) : res.ok ? t('toast.stagedPrompt', undefined, locale) : (res.error || t('toast.noSession', undefined, locale)));
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {scoresChanged && <div className="ocean-warning-box">{t('live.changed')}</div>}
      {evalRes?.artifact_urls?.figure_png && !scoresChanged && (
        <FigureStage
          imageUrl={evalRes.artifact_urls.figure_png}
          pdfUrl={evalRes.artifact_urls.figure_pdf}
          caption={`Taylor · ${evalRes.summary?.best_rmse_model || ''}`}
          runId={evalRes.manifest?.run_id}
          pinned={Boolean(evalRes.manifest?.run_id && state.pinnedRunIds.includes(evalRes.manifest.run_id))}
          onPin={evalRes.manifest?.run_id ? () => void togglePinRun(evalRes.manifest.run_id) : undefined}
          onDiscuss={() => void sendToAgent(ctx, state.sessionId, t('prompt.skillCompare', { file: hindcastDs?.path || t('live.unknown'), best: evalRes.summary?.best_rmse_model || 'model_wenhai' }, locale), { autoSend: true })}
        />
      )}

      {/* Card 1: WenHai & XiHe Multi-Model Forecast Platform */}
      <div className="oc-card">
        <div className="oc-card-h">
          <span className="ocean-card-title"><NauticalCompassIcon size={14} /> <span className="oc-heading-mark">{t('live.available')}</span></span>
          <span className="ocean-pill ocean-pill-ok">{t('skill.badge')}</span>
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
          {hindcastDs && <>
            <div className={hindcastDs.origin === 'benchmark' ? 'ocean-warning-box' : 'ocean-muted'}>
              {hindcastDs.origin === 'benchmark' ? t('live.synthetic') : t('live.scores')}
            </div>
            <div className="oc-chip-label">{t('skill.obsVar')}</div>
            <div className="oc-chip-group">
              {candidates.map(name => <button type="button" key={name} className={'oc-chip' + (obs === name ? ' is-on' : '')} onClick={() => { setObs(name); setModels(models.filter(m => m !== name)); }}>{name}</button>)}
            </div>
            <div className="oc-chip-label">{t('skill.modelsSelected', {n: models.length})}</div>
            <div className="oc-chip-group">
              {candidates.filter(name => name !== obs).map(name => <button type="button" key={name} aria-pressed={models.includes(name)} className={'oc-chip' + (models.includes(name) ? ' is-on tone-mint' : '')} onClick={() => setModels(models.includes(name) ? models.filter(n => n !== name) : [...models, name])}>{name}</button>)}
            </div>
            <div className="ocean-row">
              <button type="button" className="ocean-btn ocean-btn-primary" disabled={!!state.busyAction || !obs || !models.length} onClick={() => void runOneClickEvaluation()}>
                <Play size={12} /> {t('v5.fcst.ctaEvaluate')}
              </button>
            </div>
          </>}
          {evalRes && !scoresChanged && <div className="ocean-muted">{evalRes.summary.obs_var} · {formatUnits(evalRes.summary.units)} · {evalRes.summary.weight_mode}</div>}
          {evalRows.length > 0 && !scoresChanged && (
            <>
              <div className="ocean-table-wrap">
                <table className="ocean-table">
                  <thead>
                    <tr>
                      <th>{t('skill.colModel', undefined, locale)}</th>
                      <th>N</th><th>Bias</th><th>MAE</th>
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
                        <td>{m.n_paired}</td><td>{m.bias}</td><td>{m.mae}</td>
                        <td className="ocean-mono">{m.rmse}</td>
                        <td className="ocean-mono">{m.pearson_r ?? '—'}</td>
                        <td className="ocean-mono">{m.acc ?? '—'}</td>
                        <td className="ocean-mono">{m.skill_score ?? m.murphy_skill_score ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="oc-metric-glossary">{t('hci.evalGlossary', undefined, locale)}</div>
            </>
          )}
        </div>
      </div>

      <div className="oc-card">
        <div className="oc-card-h"><strong>{t('fmt.tool.ocean_forecast')}</strong></div>
        <div className="oc-card-b">
          <div className="ocean-muted">{t('live.persist')}</div>
          <DatasetPicker label={t('live.initial')} scope="forecast_initial" datasets={state.datasets}
            selectedPath={grid?.path || ''} onSelect={path => { setInitialPath(path); setBaselineVar(''); }} />
          {grid?.origin === 'benchmark' && <div className="ocean-warning-box">{t('live.synthetic')}</div>}
          {!field ? <button className="ocean-btn" onClick={() => patchStudio({activeTab: 'visual'})}>{t('live.noSeries')}</button> : <>
            <div className="oc-chip-group">
              {fields.map(v => <button className={'oc-chip' + (field === v.name ? ' is-on' : '')} key={v.name} onClick={() => setBaselineVar(v.name)}>{v.name}</button>)}
            </div>
            {gridInitDate && (
              <div className="oc-scope-strip ocean-mono">
                <span>{t('hci.persistInitDate', { init: gridInitDate, valid: projectedEndDate || '—', n: days }, locale)}</span>
              </div>
            )}
            <div className="oc-chip-group">
              {[1, 3, 7, 10, 30].map(n => <button className={'oc-chip' + (days === n ? ' is-on tone-sun' : '')} key={n} onClick={() => setDays(n)}>{t('v5.fcst.leadDays', {n})}</button>)}
              <button className="ocean-btn ocean-btn-primary" disabled={!!state.busyAction} onClick={() => void runBaseline()}>{t('fmt.tool.ocean_forecast')}</button>
            </div>
          </>}
          {baseline?.artifacts?.dataset_nc && <div className="ocean-row">
            <div className="ocean-muted" style={{overflowWrap: 'anywhere'}}>{t('live.last')} · {baseline.run?.inputPath?.split(/[\\/]/).pop() || baseline.inputPath?.split(/[\\/]/).pop()}</div>
            <span className="ocean-mono">{baseline.summary.variable} · {baseline.summary.reference_time.slice(0,16)} → {baseline.summary.valid_until.slice(0,16)}</span>
            <a className="ocean-btn" download href={baseline.artifact_urls.dataset_nc}>NetCDF</a>
            <button className="ocean-btn" onClick={() => {
              void selectScopedDataset('visual', baseline.artifacts.dataset_nc);
              patchStudio({activeTab:'visual', plotKind:'map', activeVariable:baseline.summary.variable});
            }}>{t('v5.data.toVisual')}</button>
          </div>}
        </div>
      </div>
      <div className="oc-card">
        <div className="oc-card-h">
          <strong>{t('live.remote')}</strong>
          <span className={`ocean-pill ${state.statusInfo?.oceangpt?.forecastBackendReady ? 'ocean-pill-ok' : state.statusInfo?.oceangpt?.configured ? 'ocean-pill-accent' : 'ocean-pill-sun'}`}>
            {t(
              state.statusInfo?.oceangpt?.forecastBackendReady
                ? 'ogpt.fcstLive'
                : state.statusInfo?.oceangpt?.configured
                  ? 'ogpt.fcstKeyPending'
                  : 'ogpt.modeByok',
              undefined,
              locale,
            )}
          </span>
        </div>
        <div className="oc-card-b">
          {!state.statusInfo?.oceangpt?.forecastBackendReady && (
            <div className="ocean-warning-box" style={{ fontSize: 11.5 }}>
              {t('ogpt.forecastPendingNote', undefined, locale)}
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
            <button type="button" className="ocean-btn ocean-btn-primary" onClick={() => void dispatchRemoteForecast()}>
              <MessageSquare size={12} /> {t('v5.fcst.ctaRemote')}
            </button>
            <button
              type="button"
              className="ocean-btn ocean-btn-sm"
              onClick={() => {
                patchStudio({ selectedBasinId: 'zhoushan', bbox: [121, 29, 125, 32] });
                void sendToAgent(ctx, state.sessionId, t('dock.ex3.prompt', undefined, locale), { autoSend: true })
                  .then(res => showToast(res.sent ? t('toast.askedAgent', undefined, locale) : res.ok ? t('toast.stagedPrompt', undefined, locale) : (res.error || t('toast.noSession', undefined, locale))));
              }}
            >
              <Sparkles size={11} /> {t('ogpt.tryZhoushanBtn', undefined, locale)}
            </button>
            <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-ghost" onClick={() => openKeyModal()}>
              <KeyRound size={11} /> {t('ogpt.configKeyBtn', undefined, locale)}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
