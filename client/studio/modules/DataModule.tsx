import { useMemo, useState } from 'react';
import { Download, MessageSquare, Play, RefreshCw } from 'lucide-react';
import { focusAgentChat, sendToAgent } from '../../api/client';
import { BasinMap, DEFAULT_BASINS, getBasinDesc, getBasinLabel } from '../../components/BasinMap';
import { BuoyIcon, FishIcon, OceanHorizonMotif, OceanWaveIcon } from '../../components/Icons';
import { RuntimeGate } from '../../components/RuntimeGate';
import { formatHeaderBadge, t, useLocale } from '../../i18n';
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
} from '../../state/studioStore';

type AcquireChoice = 'oisst' | 'argo' | 'benchmark' | 'skill';

function getDateWindow(preset: 'may2024' | 'summer2024' | 'year2023' | 'recent30'): [string, string] {
  if (preset === 'may2024') return ['2024-05-01', '2024-05-15'];
  if (preset === 'summer2024') return ['2024-06-01', '2024-08-31'];
  if (preset === 'year2023') return ['2023-01-01', '2023-12-31'];
  const end = new Date();
  const start = new Date(end.getTime() - 30 * 86400 * 1000);
  return [start.toISOString().slice(0, 10), end.toISOString().slice(0, 10)];
}

export function DataModule({ state, ctx }: { state: StudioState; ctx: any }) {
  const locale = useLocale();
  const [sourceChoice, setSourceChoice] = useState<AcquireChoice>('oisst');
  const [oisstVar, setOisstVar] = useState('sst');
  const [datePreset, setDatePreset] = useState<'may2024' | 'summer2024' | 'year2023' | 'recent30' | 'custom'>('may2024');
  const [startDate, setStartDate] = useState('2024-05-01');
  const [endDate, setEndDate] = useState('2024-05-15');
  const [customDatesOpen, setCustomDatesOpen] = useState(false);

  const ready = Boolean(state.statusInfo?.ready);
  const activePreset = DEFAULT_BASINS.find(b => b.id === state.selectedBasinId);
  const workspaceTitle = useMemo(() => {
    if (!state.cwd) return t('atlas.activeWorkspace', undefined, locale);
    return state.cwd.split(/[\\/]/).filter(Boolean).pop() || state.cwd;
  }, [state.cwd, locale]);

  const activeDataset = useMemo(
    () => state.datasets.find(ds => ds.path === state.activePath) || null,
    [state.datasets, state.activePath],
  );
  const activeVars = useMemo(() => {
    const hv = activeDataset?.header?.variables?.map(v => v.name) || [];
    if (hv.length > 0) return hv;
    const raw = state.inspectMeta?.metadata?.variables;
    return Array.isArray(raw) ? raw.map((v: any) => String(v.name)).filter((n: string) => !n.toUpperCase().endsWith('_QC')) : [];
  }, [activeDataset, state.inspectMeta]);

  const sb = state.inspectMeta?.metadata?.spatial_bounds;
  const datasetBounds: [number, number, number, number] | null = sb
    ? [Number(sb.west), Number(sb.south), Number(sb.east), Number(sb.north)]
    : null;
  const argoRes = state.lastResults.argo;
  const argoStation = argoRes?.summary?.station
    ? { lat: Number(argoRes.summary.station.lat), lon: Number(argoRes.summary.station.lon), label: argoRes.summary.station.label }
    : null;

  function applyDatePreset(preset: 'may2024' | 'summer2024' | 'year2023' | 'recent30' | 'custom') {
    setDatePreset(preset);
    if (preset === 'custom') {
      setCustomDatesOpen(true);
      return;
    }
    setCustomDatesOpen(false);
    const [s, e] = getDateWindow(preset);
    setStartDate(s);
    setEndDate(e);
  }

  async function runOneClickBenchmark() {
    const res = await executeStudioAction('sample');
    const primary = res?.summary?.primary_path;
    if (primary) {
      await selectActiveDataset(primary);
      await executeStudioAction('plot', { path: primary, kind: 'map', variable: 'sst' });
      showToast(t('atlas.toastBenchmark', undefined, locale));
    }
  }

  async function runOneClickAcquire() {
    if (sourceChoice === 'benchmark') {
      await runOneClickBenchmark();
      return;
    }
    if (sourceChoice === 'oisst') {
      if (!startDate || !endDate) {
        showToast(t('data.toastNeedDates', undefined, locale));
        return;
      }
      const r = await executeStudioAction('download', {
        source: 'noaa_oisst_v21',
        bbox: state.bbox,
        start: startDate,
        end: endDate,
        variable: oisstVar,
      });
      if (r?.summary?.path) {
        await selectActiveDataset(r.summary.path);
        showToast(t('data.toastDownloaded', undefined, locale));
      }
      return;
    }
    if (sourceChoice === 'argo') {
      const r = await executeStudioAction('float_search', { bbox: state.bbox, limit: 8 });
      if (r) showToast(t('data.toastFloatsFound', { n: r.floats?.length || 0 }, locale));
      return;
    }
    const sent = await sendToAgent(ctx, state.sessionId, t('v5.data.skillPrompt', { bbox: state.bbox.join(', ') }, locale), { autoSend: true });
    showToast(sent.ok ? t('v5.data.toastStagedSkill', undefined, locale) : (sent.error || t('toast.noSession', undefined, locale)));
  }

  async function handleSelectFloat(fl: DiscoveredFloat) {
    const dl = await executeStudioAction('float', { wmo: fl.wmo, mode: fl.mode === 'A' ? 'R' : fl.mode });
    const fpath = dl?.summary?.path;
    if (fpath) {
      await selectActiveDataset(fpath);
      await executeStudioAction('argo', { path: fpath, profile_index: 0, allow_raw: fl.mode !== 'D' });
      patchStudio({ activeTab: 'analysis', activeSubLab: 'argo' });
      showToast(t('atlas.toastArgoAnalyzed', { wmo: fl.wmo, cycle: fl.cycle }, locale));
    }
  }

  async function jumpToModule(ds: WorkspaceDataset, target: 'visual' | 'analysis') {
    await selectActiveDataset(ds.path);
    if (target === 'visual') {
      patchStudio({ activeTab: 'visual' });
    } else {
      const subLab = ds.header?.kind === 'argo' ? 'argo' : (ds.header?.kind === 'timeseries' ? 'extremes' : 'schema');
      patchStudio({ activeTab: 'analysis', activeSubLab: subLab });
    }
  }

  async function focusWithDataset(path?: string) {
    if (path && path !== state.activePath) await selectActiveDataset(path);
    const res = await focusAgentChat(ctx, state.sessionId);
    showToast(res.ok ? (path ? t('atlas.toastSynced', { name: path.split(/[\\/]/).pop() || path }, locale) : t('atlas.toastFocused', undefined, locale)) : (res.error || t('atlas.toastNeedSession', undefined, locale)));
  }

  const ctaLabel = sourceChoice === 'oisst'
    ? t('v5.data.ctaOisst', undefined, locale)
    : sourceChoice === 'argo'
      ? t('v5.data.ctaArgo', undefined, locale)
      : sourceChoice === 'benchmark'
        ? t('v5.data.ctaBench', undefined, locale)
        : t('v5.data.ctaSkill', undefined, locale);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {!ready && <RuntimeGate statusInfo={state.statusInfo} onReady={() => { void refreshStatusAndCatalog(); void refreshWorkspace(); }} />}

      {/* Context Sync Bar */}
      <div className="oc-context-bar">
        <div className="oc-context-main">
          <span className="ocean-muted" style={{ fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap' }}>{t('atlas.contextLabel', undefined, locale)}</span>
          <div className="oc-params">
            <span className="oc-param"><i>roi</i>[{state.bbox.join(',')}]</span>
            {activeDataset && <span className="oc-param" title={activeDataset.name}><i>file</i>{activeDataset.name}</span>}
            {activeVars.length > 0 && (
              <span className="oc-param" title={activeVars.join(', ')}>
                <i>vars</i>{activeVars.slice(0, 3).join(',')}{activeVars.length > 3 ? `+${activeVars.length - 3}` : ''}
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

      {/* Study Domain & Bathymetry Map */}
      <div className="oc-card">
        <div className="oc-card-h">
          <span className="ocean-card-title">
            <OceanWaveIcon size={14} /> <span className="oc-heading-mark">{t('atlas.mapHeader', undefined, locale)}</span>
          </span>
          <span className="ocean-pill ocean-pill-sun">{activePreset ? getBasinLabel(activePreset.id, locale) : t('atlas.customRoi', undefined, locale)}</span>
        </div>
        <div className="oc-card-b">
          <BasinMap
            selectedId={state.selectedBasinId}
            bbox={state.bbox}
            basemap={state.basemap}
            onChangeBasemap={bm => patchStudio({ basemap: bm })}
            nasaSstEnabled={state.nasaSstEnabled}
            nasaSstDate={state.nasaSstDate}
            onToggleNasaSst={enabled => patchStudio({ nasaSstEnabled: enabled, ...(enabled && state.showDatasetOverlay ? { showDatasetOverlay: false } : {}) })}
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

      {/* Module 1: One-Click Data Acquisition */}
      <div className="oc-card">
        <div className="oc-card-h">
          <span className="ocean-card-title">
            <BuoyIcon size={14} /> <span className="oc-heading-mark">{t('v5.data.acquireTitle', undefined, locale)}</span>
          </span>
          <span className="ocean-pill ocean-pill-accent">{t('v5.data.oneClickHint', undefined, locale)}</span>
        </div>
        <div className="oc-card-b">
          <div className="oc-tile-grid">
            <button type="button" className={`oc-mode-tile ${sourceChoice === 'oisst' ? 'is-on' : ''}`} onClick={() => setSourceChoice('oisst')}>
              <div className="oc-mode-tile-top"><span>{t('data.sourceOisst', undefined, locale)}</span></div>
              <span className="oc-mode-tile-sub">{t('v5.data.srcOisstMeta', undefined, locale)}</span>
            </button>
            <button type="button" className={`oc-mode-tile tone-mint ${sourceChoice === 'argo' ? 'is-on' : ''}`} onClick={() => setSourceChoice('argo')}>
              <div className="oc-mode-tile-top"><span>{t('v5.data.srcArgo', undefined, locale)}</span></div>
              <span className="oc-mode-tile-sub">{t('v5.data.srcArgoMeta', undefined, locale)}</span>
            </button>
            <button type="button" className={`oc-mode-tile tone-sun ${sourceChoice === 'benchmark' ? 'is-on' : ''}`} onClick={() => setSourceChoice('benchmark')}>
              <div className="oc-mode-tile-top"><span>{t('v5.data.srcBench', undefined, locale)}</span></div>
              <span className="oc-mode-tile-sub">{t('v5.data.srcBenchMeta', undefined, locale)}</span>
            </button>
            <button type="button" className={`oc-mode-tile tone-lilac ${sourceChoice === 'skill' ? 'is-on' : ''}`} onClick={() => setSourceChoice('skill')}>
              <div className="oc-mode-tile-top"><span>{t('v5.data.srcSkill', undefined, locale)}</span></div>
              <span className="oc-mode-tile-sub">{t('v5.data.srcSkillMeta', undefined, locale)}</span>
            </button>
          </div>

          {sourceChoice === 'oisst' && (
            <>
              <div className="oc-chip-group">
                {(['sst', 'anom', 'err', 'ice'] as const).map(v => (
                  <button key={v} type="button" className={`oc-chip ${oisstVar === v ? 'is-on' : ''}`} onClick={() => setOisstVar(v)}>
                    <span className="ocean-mono">{v}</span>
                  </button>
                ))}
                {(['may2024', 'summer2024', 'year2023', 'recent30', 'custom'] as const).map(k => (
                  <button key={k} type="button" className={`oc-chip ${datePreset === k ? 'is-on tone-sun' : ''}`} onClick={() => applyDatePreset(k)}>
                    {t(k === 'may2024' ? 'data.dateMay2024' : k === 'summer2024' ? 'data.dateSummer2024' : k === 'year2023' ? 'data.dateYear2023' : k === 'recent30' ? 'data.dateRecent30' : 'data.dateCustom', undefined, locale)}
                  </button>
                ))}
              </div>
              {customDatesOpen && (
                <div className="ocean-row">
                  <div className="ocean-field">
                    <label>{t('data.startDate', undefined, locale)}</label>
                    <input type="text" className="ocean-input ocean-mono" value={startDate} onChange={e => setStartDate(e.target.value)} placeholder="YYYY-MM-DD" />
                  </div>
                  <div className="ocean-field">
                    <label>{t('data.endDate', undefined, locale)}</label>
                    <input type="text" className="ocean-input ocean-mono" value={endDate} onChange={e => setEndDate(e.target.value)} placeholder="YYYY-MM-DD" />
                  </div>
                </div>
              )}
            </>
          )}

          <div className="ocean-row">
            <button
              type="button"
              className="ocean-btn ocean-btn-primary"
              disabled={(sourceChoice !== 'skill' && !ready) || Boolean(state.busyAction)}
              onClick={() => void runOneClickAcquire()}
            >
              {sourceChoice === 'benchmark' ? <Play size={12} /> : <Download size={12} />} {ctaLabel}
            </button>
          </div>

          {sourceChoice === 'argo' && state.discoveredFloats.length > 0 && (
            <div className="oc-chip-group">
              {state.discoveredFloats.slice(0, 6).map(fl => (
                <button key={`${fl.wmo}-${fl.cycle}`} type="button" className="oc-chip tone-mint" onClick={() => void handleSelectFloat(fl)}>
                  <span className="ocean-mono">WMO {fl.wmo}</span>
                  <span className="oc-chip-sub">{fl.lat.toFixed(1)}°, {fl.lon.toFixed(1)}°</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Workspace Datasets (Clean 2-Col Cards) */}
      <div className="oc-card">
        <div className="oc-card-h">
          <span className="ocean-card-title">
            <FishIcon size={14} /> <span className="oc-heading-mark">{t('atlas.datasetsHeader', undefined, locale)}</span>
          </span>
          <span className="oc-card-h-sub ocean-mono">{workspaceTitle} · {state.datasets.length}</span>
        </div>
        <div className="oc-card-b">
          {state.datasets.length === 0 ? (
            <div className="oc-empty">
              <OceanHorizonMotif />
              <h4>{t('atlas.emptyTitle', undefined, locale)}</h4>
              <p>{t('atlas.emptyDesc', undefined, locale)}</p>
            </div>
          ) : (
            <div className="oc-ds-cardgrid">
              {state.datasets.map(ds => {
                const isSelected = ds.path === state.activePath;
                const vars = ds.header?.variables || [];
                const sizeKb = ds.bytes > 1024 * 1024 ? `${(ds.bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(ds.bytes / 1024))} KB`;
                return (
                  <div key={ds.path} className={`oc-ds-card ${isSelected ? 'is-on' : ''}`} onClick={() => void selectActiveDataset(ds.path)}>
                    <div className="oc-ds-card-top">
                      <span className="oc-ds-card-name ocean-mono" title={ds.name}>{ds.name}</span>
                      <span className="oc-ds-card-size">{sizeKb}</span>
                    </div>
                    <div className="ocean-row" style={{ gap: 4 }}>
                      <span className="ocean-pill ocean-pill-accent" style={{ height: 19, fontSize: 10 }}>{formatHeaderBadge(ds.header, ds.kind, locale)}</span>
                      {vars.slice(0, 3).map(v => <span key={v.name} className="oc-var-tag ocean-mono">{v.name}</span>)}
                    </div>
                    <div className="oc-ds-card-foot" onClick={e => e.stopPropagation()}>
                      <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-ghost" onClick={() => void focusWithDataset(ds.path)}>
                        <MessageSquare size={11} /> {t('topbar.chat', undefined, locale)}
                      </button>
                      <div className="ocean-row" style={{ gap: 4 }}>
                        <button type="button" className="ocean-btn ocean-btn-sm" onClick={() => void jumpToModule(ds, 'visual')}>
                          {t('v5.data.toVisual', undefined, locale)}
                        </button>
                        <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-blue" onClick={() => void jumpToModule(ds, 'analysis')}>
                          {t('v5.data.toAnalysis', undefined, locale)}
                        </button>
                      </div>
                    </div>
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
