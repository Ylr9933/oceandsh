import { useEffect, useMemo, useState } from 'react';
import { MessageSquare, Play } from 'lucide-react';
import { sendToAgent } from '../../api/client';
import { FigureStage } from '../../components/FigureStage';
import { OceanHorizonMotif, OceanWaveIcon } from '../../components/Icons';
import { t, useLocale } from '../../i18n';
import { executeStudioAction, patchStudio, selectActiveDataset, showToast, StudioState, togglePinRun } from '../../state/studioStore';
import { formatUnits } from '../../utils/formatters';

function fileNameOnly(p?: string): string {
  return p ? (p.split(/[\\/]/).pop() || p) : 'active_dataset.nc';
}

export function VisualModule({ state, ctx }: { state: StudioState; ctx: any }) {
  const locale = useLocale();
  const [plotKind, setPlotKind] = useState<'map' | 'currents' | 'section' | 'timeseries'>('map');
  const [plotVar, setPlotVar] = useState(state.activeVariable || 'sst');
  const [uVar, setUVar] = useState('u');
  const [vVar, setVVar] = useState('v');
  const [scalarBg] = useState('speed');
  const [cmapName, setCmapName] = useState('auto');

  const vars = useMemo(() => {
    const raw = state.inspectMeta?.metadata?.variables;
    if (!Array.isArray(raw)) return [];
    return raw.filter((v: any) => !String(v.name).toUpperCase().endsWith('_QC'));
  }, [state.inspectMeta]);

  const coordsMeta = state.inspectMeta?.metadata?.coordinates || {};
  const timeValues = Array.isArray(coordsMeta.time_values) ? coordsMeta.time_values : [];
  const depthValues = Array.isArray(coordsMeta.depth_values) ? coordsMeta.depth_values : [];
  const selectedVarMeta = vars.find((v: any) => v.name === (plotVar || vars[0]?.name));
  const selectedDims: string[] = Array.isArray(selectedVarMeta?.dims) ? selectedVarMeta.dims : [];
  const hasTime = timeValues.length > 1 && selectedDims.some(d => /^(time|t)$/i.test(d));
  const hasDepth = depthValues.length > 1 && selectedDims.some(d => /^(depth|zlev|lev|pres)/i.test(d));

  useEffect(() => {
    if (vars.length === 0) return;
    if (!vars.some((v: any) => v.name === plotVar)) {
      const pref = vars.find((v: any) => /^(sst|tos|temp)$/i.test(v.name)) || vars[0];
      setPlotVar(pref.name);
    }
    const foundU = vars.find((v: any) => /^(u|uo|u_vel|ugos)$/i.test(v.name));
    const foundV = vars.find((v: any) => /^(v|vo|v_vel|vgos)$/i.test(v.name));
    if (foundU) setUVar(foundU.name);
    if (foundV) setVVar(foundV.name);
  }, [state.activePath, vars.length]);

  const dsIsProfile = state.datasets.find(d => d.path === state.activePath)?.header?.kind === 'argo';
  const plotRes = state.lastResults.plot;
  const currentImg = plotRes?.artifact_urls?.figure_png || state.featuredFigureUrl;
  const currentPdf = plotRes?.artifact_urls?.figure_pdf || state.featuredPdfUrl;
  const currentRunId = plotRes?.manifest?.run_id || state.featuredRunId;
  const currentCaption = plotRes ? `${t(`fmt.plotKind.${plotKind}`, undefined, locale)} · ${plotVar}` : state.featuredCaption;

  async function loadBenchmark() {
    const res = await executeStudioAction('sample');
    const primary = res?.summary?.primary_path;
    if (primary) {
      await selectActiveDataset(primary);
      await executeStudioAction('plot', { path: primary, kind: 'map', variable: 'sst' });
    }
  }

  async function refineInChat() {
    const prompt = t('v5.visual.promptRefine', {
      kind: t(`fmt.plotKind.${plotKind}`, undefined, locale),
      variable: plotVar || 'sst',
      file: fileNameOnly(state.activePath),
      caption: currentCaption || plotKind,
    }, locale);
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? t('toast.askedAgent', undefined, locale) : res.ok ? t('toast.stagedPrompt', undefined, locale) : (res.error || t('toast.noSession', undefined, locale)));
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <FigureStage
        imageUrl={currentImg}
        pdfUrl={currentPdf}
        caption={currentCaption}
        runId={currentRunId}
        pinned={Boolean(currentRunId && state.pinnedRunIds.includes(currentRunId))}
        onPin={currentRunId ? () => void togglePinRun(currentRunId) : undefined}
        onDiscuss={() => void refineInChat()}
      />

      <div className="oc-card">
        <div className="oc-card-h">
          <span className="ocean-card-title">
            <OceanWaveIcon size={14} /> <span className="oc-heading-mark">{t('v5.visual.title', undefined, locale)}</span>
          </span>
          {state.activePath && <span className="ocean-pill ocean-pill-accent ocean-mono">{fileNameOnly(state.activePath)}</span>}
        </div>
        <div className="oc-card-b">
          {state.datasets.length === 0 ? (
            <div className="oc-empty">
              <OceanHorizonMotif />
              <h4>{t('explore.noDatasetTitle', undefined, locale)}</h4>
              <p>{t('explore.noDatasetDesc', undefined, locale)}</p>
              <div className="ocean-row" style={{ marginTop: 4 }}>
                <button type="button" className="ocean-btn ocean-btn-primary" onClick={() => void loadBenchmark()}>
                  <Play size={12} /> {t('explore.loadBenchmark', undefined, locale)}
                </button>
                <button type="button" className="ocean-btn" onClick={() => patchStudio({ activeTab: 'data' })}>
                  {t('explore.openDataTab', undefined, locale)}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="oc-tile-grid">
                {(
                  [
                    ['map', t('explore.kindMap', undefined, locale), t('explore.kindMapMeta', undefined, locale), ''],
                    ['currents', t('explore.kindCurrents', undefined, locale), t('explore.kindCurrentsMeta', undefined, locale), 'tone-mint'],
                    ['section', t('explore.kindSection', undefined, locale), t('explore.kindSectionMeta', undefined, locale), 'tone-sun'],
                    ['timeseries', t('explore.kindSeries', undefined, locale), t('explore.kindSeriesMeta', undefined, locale), 'tone-lilac'],
                  ] as const
                ).map(([kindId, title, desc, tone]) => (
                  <button
                    key={kindId}
                    type="button"
                    className={`oc-mode-tile ${tone} ${plotKind === kindId ? 'is-on' : ''}`}
                    onClick={() => setPlotKind(kindId)}
                  >
                    <div className="oc-mode-tile-top"><span>{title}</span></div>
                    <span className="oc-mode-tile-sub">{desc}</span>
                  </button>
                ))}
              </div>

              {plotKind === 'currents' ? (
                <div className="ocean-grid-2">
                  <div>
                    <div className="oc-chip-label">{t('explore.uVar', undefined, locale)}</div>
                    <div className="oc-chip-group">
                      {vars.map((v: any) => (
                        <button key={`u-${v.name}`} type="button" className={`oc-chip ${uVar === v.name ? 'is-on tone-mint' : ''}`} onClick={() => setUVar(v.name)}>
                          <span className="ocean-mono">{v.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="oc-chip-label">{t('explore.vVar', undefined, locale)}</div>
                    <div className="oc-chip-group">
                      {vars.map((v: any) => (
                        <button key={`v-${v.name}`} type="button" className={`oc-chip ${vVar === v.name ? 'is-on tone-mint' : ''}`} onClick={() => setVVar(v.name)}>
                          <span className="ocean-mono">{v.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="oc-chip-label">{t('explore.varChipsLabel', undefined, locale)}</div>
                  <div className="oc-chip-group">
                    {vars.map((v: any) => (
                      <button
                        key={v.name}
                        type="button"
                        className={`oc-chip ${(plotVar || vars[0]?.name) === v.name ? 'is-on' : ''}`}
                        onClick={() => { setPlotVar(v.name); patchStudio({ activeVariable: v.name }); }}
                      >
                        <span className="ocean-mono">{v.name}</span>
                        {v.units && <span className="oc-chip-sub">{formatUnits(v.units)}</span>}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {(hasTime || hasDepth) && (
                <div className="ocean-grid-2">
                  {hasTime && (
                    <div>
                      <div className="oc-chip-label">
                        <span>{t('explore.timeLabel', undefined, locale)}</span>
                        <span className="ocean-mono">{String(timeValues[state.activeTimeIndex] || state.activeTimeIndex).slice(0, 16)} ({state.activeTimeIndex + 1}/{timeValues.length})</span>
                      </div>
                      <input type="range" min={0} max={timeValues.length - 1} value={Math.min(state.activeTimeIndex, timeValues.length - 1)} onChange={e => patchStudio({ activeTimeIndex: Number(e.target.value) })} />
                    </div>
                  )}
                  {hasDepth && plotKind !== 'section' && (
                    <div>
                      <div className="oc-chip-label">
                        <span>{t('explore.depthLabel', undefined, locale)}</span>
                        <span className="ocean-mono">{Number(depthValues[state.activeDepthIndex] ?? 0).toFixed(1)} m ({state.activeDepthIndex + 1}/{depthValues.length})</span>
                      </div>
                      <input type="range" min={0} max={depthValues.length - 1} value={Math.min(state.activeDepthIndex, depthValues.length - 1)} onChange={e => patchStudio({ activeDepthIndex: Number(e.target.value) })} />
                    </div>
                  )}
                </div>
              )}

              <div className="oc-chip-group">
                {(['auto', 'cmo.thermal', 'cmo.haline', 'cmo.balance', 'cmo.speed'] as const).map(cm => (
                  <button key={cm} type="button" className={`oc-chip ${cmapName === cm ? 'is-on tone-sun' : ''}`} onClick={() => setCmapName(cm)}>
                    {cm === 'auto' ? t('explore.cmap.auto', undefined, locale) : cm}
                  </button>
                ))}
              </div>

              {(dsIsProfile || (plotKind === 'section' && !hasDepth)) && (
                <div className="ocean-warning-box">{t('explore.warnNoDepth', undefined, locale)}</div>
              )}

              <div className="ocean-row">
                <button
                  type="button"
                  className="ocean-btn ocean-btn-primary"
                  disabled={!state.activePath || Boolean(state.busyAction)}
                  onClick={() => void executeStudioAction('plot', {
                    path: state.activePath,
                    kind: plotKind,
                    variable: plotVar || vars[0]?.name || 'sst',
                    time_index: state.activeTimeIndex,
                    depth_index: state.activeDepthIndex,
                    ...(plotKind === 'currents' ? { u_var: uVar, v_var: vVar, scalar_bg: scalarBg } : {}),
                    ...(cmapName !== 'auto' ? { cmap: cmapName } : {}),
                  })}
                >
                  {t('v5.visual.ctaPlot', undefined, locale)}
                </button>
                <button type="button" className="ocean-btn" onClick={() => void refineInChat()}>
                  <MessageSquare size={12} /> {t('v5.visual.chatRefine', undefined, locale)}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
