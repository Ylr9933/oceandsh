import { useMemo, useState } from 'react';
import {
  Activity,
  Compass,
  Database,
  FileSpreadsheet,
  LineChart,
  MessageSquare,
  Play,
  RefreshCw,
} from 'lucide-react';
import { focusAgentChat } from '../api/client';
import { BasinMap, DEFAULT_BASINS, getBasinDesc, getBasinLabel } from '../components/BasinMap';
import { RuntimeGate } from '../components/RuntimeGate';
import { formatHeaderBadge, t, useLocale } from '../i18n';
import {
  DiscoveredFloat,
  executeStudioAction,
  patchStudio,
  refreshStatusAndCatalog,
  refreshWorkspace,
  selectActiveDataset,
  showToast,
  StudioState,
  WorkspaceDataset,
} from '../state/studioStore';

interface ObservatoryViewProps {
  state: StudioState;
  ctx: any;
}

type DatasetFilter = 'all' | 'grids' | 'argo' | 'series';

function classifyFilterBucket(ds: WorkspaceDataset): DatasetFilter {
  const kind = ds.header?.kind;
  if (kind === 'argo') return 'argo';
  if (kind === 'timeseries' || kind === 'tabular') return 'series';
  return 'grids';
}

function bestLensForDataset(ds: WorkspaceDataset): 'plots' | 'argo' | 'evaluate' {
  const kind = ds.header?.kind;
  if (kind === 'argo') return 'argo';
  if (kind === 'hindcast') return 'evaluate';
  return 'plots';
}

export function ObservatoryView({ state, ctx }: ObservatoryViewProps) {
  const locale = useLocale();
  const [filter, setFilter] = useState<DatasetFilter>('all');
  const ready = state.statusInfo?.ready === true;
  const ogInstalled = state.statusInfo?.health?.oceangraph_installed === true;

  const sb = state.inspectMeta?.metadata?.spatial_bounds;
  const isPoint = sb && Math.abs(sb.east - sb.west) < 0.01 && Math.abs(sb.north - sb.south) < 0.01;
  const datasetBounds: [number, number, number, number] | null = sb && !isPoint
    ? [sb.west, sb.south, sb.east, sb.north]
    : null;
  const argoStation = sb && isPoint
    ? { lat: sb.south, lon: sb.west, label: state.activePath?.split(/[\\/]/).pop() || 'Argo Profile' }
    : null;

  const activeDataset = useMemo(
    () => state.datasets.find(ds => ds.path === state.activePath) || null,
    [state.datasets, state.activePath],
  );
  const activeVars = useMemo(() => {
    const headerVars = activeDataset?.header?.variables?.map(v => v.name) || [];
    if (headerVars.length > 0) return headerVars;
    const rawMetaVars = state.inspectMeta?.metadata?.variables;
    if (!Array.isArray(rawMetaVars)) return [];
    return rawMetaVars
      .map((v: any) => String(v.name))
      .filter((n: string) => !n.toUpperCase().endsWith('_QC'));
  }, [activeDataset, state.inspectMeta]);

  const filterCounts = useMemo(() => {
    let grids = 0;
    let argo = 0;
    let series = 0;
    for (const ds of state.datasets) {
      const bucket = classifyFilterBucket(ds);
      if (bucket === 'grids') grids += 1;
      else if (bucket === 'argo') argo += 1;
      else series += 1;
    }
    return { all: state.datasets.length, grids, argo, series };
  }, [state.datasets]);

  const filteredDatasets = useMemo(() => {
    if (filter === 'all') return state.datasets;
    return state.datasets.filter(ds => classifyFilterBucket(ds) === filter);
  }, [state.datasets, filter]);

  async function launchSample() {
    const res = await executeStudioAction('sample');
    const primary = res?.summary?.primary_path;
    if (primary) {
      await selectActiveDataset(primary);
      await executeStudioAction('plot', { path: primary, kind: 'map', variable: 'sst' });
      showToast(t('atlas.toastBenchmark', undefined, locale));
    }
  }

  async function openBestExplore(ds: WorkspaceDataset) {
    await selectActiveDataset(ds.path);
    const subLab = bestLensForDataset(ds);
    patchStudio({ activeTab: 'analysis', activeSubLab: subLab });
  }

  async function focusWithDataset(path?: string) {
    if (path && path !== state.activePath) {
      await selectActiveDataset(path);
    }
    const res = await focusAgentChat(ctx, state.sessionId);
    if (!res.ok) {
      showToast(res.error || t('atlas.toastNeedSession', undefined, locale));
      return;
    }
    const name = (path || state.activePath)?.split(/[\\/]/).pop();
    showToast(name ? t('atlas.toastSynced', { name }, locale) : t('atlas.toastFocused', undefined, locale));
  }

  async function handleSelectFloat(fl: DiscoveredFloat) {
    const r = await executeStudioAction('float', { dac: fl.dac, wmo: fl.wmo, cycle: fl.cycle, mode: fl.mode });
    if (r?.artifacts?.dataset_nc) {
      await executeStudioAction('argo', { path: r.artifacts.dataset_nc });
      patchStudio({ activeTab: 'analysis', activeSubLab: 'argo' });
      showToast(t('atlas.toastArgoAnalyzed', { wmo: fl.wmo, cycle: fl.cycle }, locale));
    }
  }

  const activePreset = DEFAULT_BASINS.find(b => b.id === state.selectedBasinId);
  const workspaceTitle = (state.cwd && state.cwd.split(/[\\/]/).filter(Boolean).pop()) || t('atlas.activeWorkspace', undefined, locale);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {state.statusInfo && !ready && (
        <RuntimeGate statusInfo={state.statusInfo} onReady={() => void refreshStatusAndCatalog()} />
      )}

      {/* Live Agent Context Strip */}
      <div className="oc-context-bar">
        <div className="oc-context-main">
          <span className="ocean-muted" style={{ fontSize: 11.5, fontWeight: 600, whiteSpace: 'nowrap' }}>{t('atlas.contextLabel', undefined, locale)}</span>
          <div className="oc-params">
            <span className="oc-param">
              <i>roi</i>[{state.bbox.join(',')}]
            </span>
            {activeDataset && (
              <span className="oc-param" title={activeDataset.name}>
                <i>file</i>{activeDataset.name}
              </span>
            )}
            {activeVars.length > 0 && (
              <span className="oc-param" title={activeVars.join(', ')}>
                <i>vars</i>{activeVars.slice(0, 3).join(',')}
                {activeVars.length > 3 ? `+${activeVars.length - 3}` : ''}
              </span>
            )}
            {ogInstalled && (
              <span className="oc-param">
                <i>og</i>linked
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          className="ocean-btn ocean-btn-sm ocean-btn-ghost"
          style={{ flexShrink: 0 }}
          onClick={() => { void refreshStatusAndCatalog(); void refreshWorkspace(); }}
          title={t('atlas.refreshTitle', undefined, locale)}
        >
          <RefreshCw size={12} /> {t('atlas.refresh', undefined, locale)}
        </button>
      </div>

      {/* Real Interactive Ocean Bathymetry & Satellite SST Map */}
      <div className="oc-card">
        <div className="oc-card-h">
          <span className="ocean-card-title">
            <Activity size={14} /> {t('atlas.mapHeader', undefined, locale)}
          </span>
          <span className="oc-card-h-sub">{activePreset ? getBasinLabel(activePreset.id, locale) : t('atlas.customRoi', undefined, locale)}</span>
        </div>
        <div className="oc-card-b">
          <BasinMap
            selectedId={state.selectedBasinId}
            bbox={state.bbox}
            basemap={state.basemap}
            onChangeBasemap={bm => patchStudio({ basemap: bm })}
            nasaSstEnabled={state.nasaSstEnabled}
            nasaSstDate={state.nasaSstDate}
            onToggleNasaSst={enabled => patchStudio({
              nasaSstEnabled: enabled,
              ...(enabled && state.showDatasetOverlay ? { showDatasetOverlay: false } : {}),
            })}
            onChangeNasaSstDate={d => patchStudio({ nasaSstDate: d })}
            overlayUrl={state.mapOverlayUrl}
            overlayBounds={state.mapOverlayBounds}
            overlayMeta={state.mapOverlayMeta}
            showOverlay={state.showDatasetOverlay}
            overlayOpacity={state.datasetOverlayOpacity}
            onToggleOverlay={v => patchStudio({ showDatasetOverlay: v }, { syncToHost: false })}
            onChangeOverlayOpacity={v => patchStudio({ datasetOverlayOpacity: v }, { syncToHost: false })}
            datasetBounds={datasetBounds}
            argoStation={argoStation}
            floats={state.discoveredFloats}
            onSelectFloat={fl => void handleSelectFloat(fl)}
            onSelectBasin={basin => {
              patchStudio({ selectedBasinId: basin.id, bbox: basin.bbox });
              showToast(t('atlas.toastRoiSynced', { name: getBasinLabel(basin.id, locale), bbox: basin.bbox.join(', ') }, locale));
            }}
            onChangeBbox={nextBbox => {
              patchStudio({ selectedBasinId: 'custom', bbox: nextBbox });
              showToast(t('atlas.toastCustomRoi', { bbox: nextBbox.join(', ') }, locale));
            }}
          />
          <div className="ocean-muted" style={{ fontSize: 11.5 }}>
            {activePreset ? `${getBasinLabel(activePreset.id, locale)} · ${getBasinDesc(activePreset.id, locale)}` : t('atlas.customRoiDesc', undefined, locale)}
          </div>
        </div>
      </div>

      {/* Orbit Hairline Workspace Datasets Table */}
      <div className="oc-card">
        <div className="oc-card-h">
          <span className="ocean-card-title">
            <FileSpreadsheet size={14} /> {t('atlas.datasetsHeader', undefined, locale)}
          </span>
          <span className="oc-card-h-sub ocean-mono" title={state.cwd || workspaceTitle}>
            {workspaceTitle}
          </span>
        </div>

        <div className="oc-card-b">
          {state.datasets.length === 0 ? (
            <div className="oc-empty">
              <h4>{t('atlas.emptyTitle', undefined, locale)}</h4>
              <p>
                {t('atlas.emptyDesc', undefined, locale)}
              </p>
              <div className="ocean-row" style={{ marginTop: 4 }}>
                <button
                  type="button"
                  className="ocean-btn ocean-btn-primary"
                  disabled={!ready || Boolean(state.busyAction)}
                  onClick={() => void launchSample()}
                >
                  <Play size={12} /> {t('atlas.loadBenchmark', undefined, locale)}
                </button>
                <button
                  type="button"
                  className="ocean-btn"
                  disabled={!ready || Boolean(state.busyAction)}
                  onClick={() => patchStudio({ activeTab: 'data' })}
                >
                  <Database size={12} /> {t('atlas.acquireData', undefined, locale)}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <div className="oc-fchips">
                  {(
                    [
                      ['all', t('atlas.filterAll', { n: filterCounts.all }, locale)],
                      ['grids', t('atlas.filterGrids', { n: filterCounts.grids }, locale)],
                      ['argo', t('atlas.filterArgo', { n: filterCounts.argo }, locale)],
                      ['series', t('atlas.filterSeries', { n: filterCounts.series }, locale)],
                    ] as Array<[DatasetFilter, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`oc-fchip ${filter === key ? 'is-on' : ''}`}
                      onClick={() => setFilter(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="ocean-row" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm ocean-btn-ghost"
                    disabled={!ready || Boolean(state.busyAction)}
                    onClick={() => patchStudio({ activeTab: 'data' })}
                  >
                    <Database size={12} /> {t('atlas.quickAcquire', undefined, locale)}
                  </button>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm ocean-btn-ghost"
                    onClick={() => patchStudio({ activeTab: 'reports', activeResearchSub: 'oceangraph' })}
                  >
                    <Compass size={12} /> {t('atlas.quickXihe', undefined, locale)}
                  </button>
                  <button
                    type="button"
                    className="ocean-btn ocean-btn-sm ocean-btn-ghost"
                    disabled={!ready || Boolean(state.busyAction)}
                    onClick={() => void launchSample()}
                  >
                    <Play size={12} /> {t('atlas.quickBenchmark', undefined, locale)}
                  </button>
                </div>
              </div>

              <div style={{ overflowX: 'auto', margin: '0 -14px -12px' }}>
                <table className="ocean-table">
                  <thead>
                    <tr>
                      <th>{t('atlas.colDataset', undefined, locale)}</th>
                      <th>{t('atlas.colVariables', undefined, locale)}</th>
                      <th style={{ textAlign: 'right' }}>{t('atlas.colActions', undefined, locale)}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDatasets.map(ds => {
                      const active = state.activePath === ds.path;
                      const vars = ds.header?.variables || [];
                      return (
                        <tr
                          key={ds.path}
                          className={`is-click ${active ? 'is-selected' : ''}`}
                          onClick={() => void selectActiveDataset(ds.path)}
                        >
                          <td style={{ minWidth: 165, maxWidth: 240 }}>
                            <div style={{ fontWeight: active ? 600 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={ds.name}>
                              {ds.name}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3 }}>
                              <span className={`ocean-pill ${ds.header?.kind === 'argo' ? 'ocean-pill-ok' : ds.header?.kind === 'hindcast' ? 'ocean-pill-accent' : ''}`} style={{ height: 18, fontSize: 10 }}>
                                {formatHeaderBadge(ds.header, ds.kind, locale)}
                              </span>
                              <span className="ocean-muted ocean-mono" style={{ fontSize: 10.5 }}>
                                {(ds.bytes / 1024).toFixed(1)} KB
                              </span>
                            </div>
                          </td>
                          <td>
                            {vars.length > 0 ? (
                              <div className="oc-params">
                                {vars.slice(0, 3).map(v => (
                                  <span key={v.name} className="oc-param" title={v.units ? `${v.name} (${v.units})` : v.name}>
                                    {v.name}
                                  </span>
                                ))}
                                {vars.length > 3 && (
                                  <span className="ocean-muted ocean-mono" style={{ fontSize: 10.5 }}>+{vars.length - 3}</span>
                                )}
                              </div>
                            ) : (
                              <span className="ocean-muted">—</span>
                            )}
                          </td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <div className="ocean-row" style={{ gap: 4, justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                              <button
                                type="button"
                                className="ocean-btn ocean-btn-sm"
                                onClick={e => {
                                  e.stopPropagation();
                                  void openBestExplore(ds);
                                }}
                              >
                                <LineChart size={11} /> {t('atlas.exploreBtn', undefined, locale)}
                              </button>
                              <button
                                type="button"
                                className="ocean-btn ocean-btn-sm ocean-btn-ghost"
                                title={t('atlas.chatTitle', undefined, locale)}
                                onClick={e => {
                                  e.stopPropagation();
                                  void focusWithDataset(ds.path);
                                }}
                              >
                                <MessageSquare size={12} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
