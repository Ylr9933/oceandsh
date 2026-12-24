import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Download, MessageSquare, Play, RefreshCw, Search, Sparkles } from 'lucide-react';
import { focusAgentChat, sendToAgent } from '../../api/client';
import { BasinMap, DEFAULT_BASINS, getBasinDesc, getBasinLabel } from '../../components/BasinMap';
import { BuoyIcon, FishIcon, OceanHorizonMotif, OceanWaveIcon } from '../../components/Icons';
import { LineageStrip } from '../../components/LineageStrip';
import { RuntimeGate } from '../../components/RuntimeGate';
import { formatHeaderBadge, t, useLocale } from '../../i18n';
import {
  DiscoveredFloat,
  executeStudioAction,
  patchStudio,
  refreshStatusAndCatalog,
  refreshWorkspace,
  selectActiveDataset,
  selectScopedDataset,
  showToast,
  StudioState,
  WorkspaceDataset,
} from '../../state/studioStore';
import {
  formatDatasetSize,
  getCompatibleSlots,
  getDatasetDisambiguator,
  getDatasetDisplayName,
  getDatasetOrigin,
  getDatasetRole,
  isDatasetDerived,
  isValidHindcastDataset,
  type DatasetOrigin,
} from '../../utils/datasetCatalog';

type AcquireChoice = 'oisst' | 'argo' | 'benchmark' | 'skill';
type RepoFilter = 'core' | 'grid' | 'argo' | 'timeseries' | 'hindcast' | 'derived';

function getOriginBadge(origin: DatasetOrigin, locale: any): { label: string; cls: string } {
  switch (origin) {
    case 'noaa': return { label: t('ds.origin.noaa', undefined, locale), cls: 'oc-origin-pill is-noaa' };
    case 'argo': return { label: t('ds.origin.argo', undefined, locale), cls: 'oc-origin-pill is-argo' };
    case 'benchmark': return { label: t('ds.origin.benchmark', undefined, locale), cls: 'oc-origin-pill is-bench' };
    case 'derived_qc': return { label: t('ds.origin.derivedQc', undefined, locale), cls: 'oc-origin-pill is-derived' };
    case 'derived_subset': return { label: t('ds.origin.derivedSubset', undefined, locale), cls: 'oc-origin-pill is-derived' };
    default: return { label: t('ds.origin.local', undefined, locale), cls: 'oc-origin-pill is-local' };
  }
}

function getDateWindow(preset: 'may2024' | 'summer2024' | 'year2023' | 'year2025' | 'recent30'): [string, string] {
  if (preset === 'may2024') return ['2024-05-01', '2024-05-15'];
  if (preset === 'summer2024') return ['2024-06-01', '2024-08-31'];
  if (preset === 'year2023') return ['2023-01-01', '2023-12-31'];
  if (preset === 'year2025') return ['2025-01-01', '2025-12-31'];
  const end = new Date();
  const start = new Date(end.getTime() - 29 * 86400 * 1000);
  return [start.toISOString().slice(0, 10), end.toISOString().slice(0, 10)];
}

export function DataModule({ state, ctx }: { state: StudioState; ctx: any }) {
  const locale = useLocale();
  const [sourceChoice, setSourceChoice] = useState<AcquireChoice>('oisst');
  const [oisstVar, setOisstVar] = useState('sst');
  const [datePreset, setDatePreset] = useState<'may2024' | 'summer2024' | 'year2023' | 'year2025' | 'recent30' | 'custom'>('may2024');
  const [startDate, setStartDate] = useState('2024-05-01');
  const [endDate, setEndDate] = useState('2024-05-15');
  const [customDatesOpen, setCustomDatesOpen] = useState(false);
  const [repoFilter, setRepoFilter] = useState<RepoFilter>('core');
  const [repoQuery, setRepoQuery] = useState('');
  const [repoSort, setRepoSort] = useState<'newest' | 'name'>('newest');
  const [mapCollapsed, setMapCollapsed] = useState<boolean>(() => {
    try { return typeof localStorage !== 'undefined' && localStorage.getItem('oceandsh.mapCollapsed') === '1'; } catch { return false; }
  });
  const [boundsOpen, setBoundsOpen] = useState(false);
  const [starterOpen, setStarterOpen] = useState<boolean>(() => state.datasets.length === 0);
  const [boundDraft, setBoundDraft] = useState<[string, string, string, string]>(() => [
    String(state.bbox[0]), String(state.bbox[1]), String(state.bbox[2]), String(state.bbox[3]),
  ]);

  function toggleMapCollapsed() {
    setMapCollapsed(prev => {
      const next = !prev;
      try { if (typeof localStorage !== 'undefined') localStorage.setItem('oceandsh.mapCollapsed', next ? '1' : '0'); } catch { /* ignore */ }
      return next;
    });
  }

  function applyExactBounds() {
    const vals = boundDraft.map(v => Number(v.trim()));
    if (vals.length !== 4 || !vals.every(Number.isFinite)) {
      showToast(t('hci.boundsInvalid', undefined, locale));
      return;
    }
    const [w, s, e, n] = vals;
    if (w < -180 || e > 180 || s < -90 || n > 90 || w >= e || s >= n) {
      showToast(t('hci.boundsInvalid', undefined, locale));
      return;
    }
    const nextBbox: [number, number, number, number] = [w, s, e, n];
    patchStudio({ selectedBasinId: 'custom', bbox: nextBbox });
    showToast(t('atlas.toastCustomRoi', { bbox: nextBbox.join(', ') }, locale));
  }

  const days = 1 + (Date.parse(endDate) - Date.parse(startDate)) / 86400000;
  const [west, south, east, north] = state.bbox;
  const estimate = Math.ceil((east-west)*4) * Math.ceil((north-south)*4) * 4 * days;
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

  const mapFocusPath = state.dataMapPath || state.scopedPaths.visual || state.activePath;
  const mapFocusMeta = (mapFocusPath ? state.scopedInspectCache[mapFocusPath]?.metadata : null) || state.inspectMeta?.metadata;
  const sb = mapFocusMeta?.spatial_bounds;
  const datasetBounds: [number, number, number, number] | null = sb
    ? [Number(sb.west), Number(sb.south), Number(sb.east), Number(sb.north)]
    : null;
  const argoRes = state.lastResults.argo;
  const argoStation = argoRes?.summary?.station
    ? { lat: Number(argoRes.summary.station.lat), lon: Number(argoRes.summary.station.lon), label: argoRes.summary.station.label }
    : null;

  function applyDatePreset(preset: 'may2024' | 'summer2024' | 'year2023' | 'year2025' | 'recent30' | 'custom') {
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
    const existingGrid = state.datasets.find(d => getDatasetOrigin(d) === 'benchmark' && getDatasetRole(d) === 'grid' && d.name.includes('scs_synthetic_field'));
    if (existingGrid) {
      await selectScopedDataset('visual', existingGrid.path);
      const plot = await executeStudioAction('plot', { path: existingGrid.path, kind: 'map', variable: 'sst' });
      if (!plot) return;
      patchStudio({ activeTab: 'visual', plotKind: 'map', activeVariable: 'sst', activeTimeIndex: 0, activeDepthIndex: 0 });
      showToast(t('hci.toastReusedBenchmark', undefined, locale));
      return;
    }
    const res = await executeStudioAction('sample');
    const primary = res?.summary?.primary_path;
    if (primary) {
      await selectScopedDataset('visual', primary);
      const plot = await executeStudioAction('plot', { path: primary, kind: 'map', variable: 'sst' });
      if (!plot) return;
      patchStudio({ activeTab: 'visual', plotKind: 'map', activeVariable: 'sst', activeTimeIndex: 0, activeDepthIndex: 0 });
      showToast(t('atlas.toastBenchmark', undefined, locale));
    }
  }

  async function runOneClickAcquire() {
    if (sourceChoice === 'benchmark') {
      await runOneClickBenchmark();
      return;
    }
    if (sourceChoice === 'oisst') {
      if (!startDate || !endDate || startDate > endDate) {
        showToast(t('live.invalidDates', undefined, locale));
        return;
      }
      const r = await executeStudioAction('download', {
        dataset: 'noaa_oisst_v21',
        bbox: state.bbox,
        start: startDate,
        end: endDate,
        variable: oisstVar,
      });
      const dlPath = r?.summary?.output_path || r?.summary?.path || r?.artifacts?.dataset_nc;
      if (dlPath) {
        await selectScopedDataset('visual', dlPath);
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
    const dl = await executeStudioAction('float', {
      dac: fl.dac || 'coriolis',
      wmo: fl.wmo,
      cycle: fl.cycle ?? 1,
      mode: fl.mode === 'A' ? 'R' : fl.mode,
    });
    const fpath = dl?.summary?.output_path || dl?.summary?.path || dl?.artifacts?.dataset_nc;
    if (fpath) {
      await selectScopedDataset('argo', fpath);
      patchStudio({ activeTab: 'analysis', activeSubLab: 'argo' });
      if (fl.mode !== 'D' || !await executeStudioAction('argo', { path: fpath, profile_index: 0 })) return;
      showToast(t('atlas.toastArgoAnalyzed', { wmo: fl.wmo, cycle: fl.cycle }, locale));
    }
  }

  async function jumpToModule(ds: WorkspaceDataset, target: 'visual' | 'analysis' | 'forecast') {
    if (target === 'visual') {
      await selectScopedDataset('visual', ds.path);
      patchStudio({ activeTab: 'visual', plotKind: getDatasetRole(ds) === 'timeseries' ? 'timeseries' : 'map' });
    } else if (target === 'forecast') {
      await selectScopedDataset('forecast', ds.path);
      patchStudio({ activeTab: 'forecast' });
    } else {
      const role = getDatasetRole(ds);
      const subLab = role === 'argo' ? 'argo' : (role === 'timeseries' ? 'extremes' : 'schema');
      await selectScopedDataset(subLab, ds.path);
      patchStudio({ activeTab: 'analysis', activeSubLab: subLab });
    }
  }

  const repoCounts = useMemo(() => {
    const core = state.datasets.filter(d => !isDatasetDerived(d));
    return {
      core: core.length,
      grid: core.filter(d => getDatasetRole(d) === 'grid').length,
      argo: core.filter(d => getDatasetRole(d) === 'argo').length,
      timeseries: core.filter(d => getDatasetRole(d) === 'timeseries').length,
      hindcast: core.filter(d => isValidHindcastDataset(d)).length,
      derived: state.datasets.filter(d => isDatasetDerived(d)).length,
    };
  }, [state.datasets]);

  const visibleDatasets = useMemo(() => {
    let list: WorkspaceDataset[];
    if (repoFilter === 'derived') list = state.datasets.filter(d => isDatasetDerived(d));
    else {
      const core = state.datasets.filter(d => !isDatasetDerived(d));
      if (repoFilter === 'core') list = core;
      else if (repoFilter === 'hindcast') list = core.filter(d => isValidHindcastDataset(d));
      else list = core.filter(d => getDatasetRole(d) === repoFilter);
    }
    const q = repoQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(ds => {
        const vars = (ds.header?.variables || []).map(v => v.name).join(' ');
        return `${getDatasetDisplayName(ds)} ${ds.name} ${ds.relativePath || ''} ${vars}`.toLowerCase().includes(q);
      });
    }
    const copy = [...list];
    if (repoSort === 'name') {
      copy.sort((a, b) => getDatasetDisplayName(a).localeCompare(getDatasetDisplayName(b)) || b.modifiedAt.localeCompare(a.modifiedAt));
    } else {
      copy.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
    }
    return copy;
  }, [state.datasets, repoFilter, repoQuery, repoSort]);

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

  async function launchSkillExample(skillIdx: 1 | 2 | 3) {
    if (skillIdx === 1) {
      patchStudio({ selectedBasinId: 'east_china_sea', bbox: [118, 24, 130, 34] });
    } else if (skillIdx === 3) {
      patchStudio({ selectedBasinId: 'zhoushan', bbox: [121, 29, 125, 32] });
    }
    const promptKey = skillIdx === 1 ? 'dock.ex1.prompt' : skillIdx === 2 ? 'dock.ex2.prompt' : 'dock.ex3.prompt';
    const res = await sendToAgent(ctx, state.sessionId, t(promptKey, undefined, locale), { autoSend: true });
    showToast(res.sent ? t('toast.askedAgent', undefined, locale) : res.ok ? t('toast.stagedPrompt', undefined, locale) : (res.error || t('toast.noSession', undefined, locale)));
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {state.statusInfo && !ready && <RuntimeGate statusInfo={state.statusInfo} onReady={() => { void refreshStatusAndCatalog(); void refreshWorkspace(); }} />}

      {/* OceanGPT 3 Core Skills Quick-Start */}
      <div className="oc-card">
        <div className="oc-card-h">
          <button
            type="button"
            className="oc-card-toggle"
            aria-expanded={starterOpen}
            onClick={() => setStarterOpen(v => !v)}
          >
            <Sparkles size={14} /> <span className="oc-heading-mark">{t('ogpt.skillsTitle', undefined, locale)}</span>
            {starterOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>
          <span className="ocean-pill ocean-pill-ok">{t('ogpt.skillsBadge', undefined, locale)}</span>
        </div>
        {starterOpen && (
          <div className="oc-card-b" style={{ gap: 8 }}>
            <div className="oc-tile-grid cols-3">
              <button type="button" className="oc-mode-tile" onClick={() => void launchSkillExample(1)}>
                <div className="oc-mode-tile-top"><span>{t('ogpt.skill1Name', undefined, locale)}</span></div>
                <span className="oc-mode-tile-sub">{t('dock.ex1.prompt', undefined, locale)}</span>
              </button>
              <button type="button" className="oc-mode-tile tone-mint" onClick={() => void launchSkillExample(2)}>
                <div className="oc-mode-tile-top"><span>{t('ogpt.skill2Name', undefined, locale)}</span></div>
                <span className="oc-mode-tile-sub">{t('dock.ex2.prompt', undefined, locale)}</span>
              </button>
              <button type="button" className="oc-mode-tile tone-sun" onClick={() => void launchSkillExample(3)}>
                <div className="oc-mode-tile-top"><span>{t('ogpt.skill3Name', undefined, locale)}</span></div>
                <span className="oc-mode-tile-sub">{t('dock.ex3.prompt', undefined, locale)}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Context Sync Bar */}
      <div className="oc-context-bar">
        <div className="oc-context-main">
          <span className="ocean-muted" style={{ fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap' }}>{t('atlas.contextLabel', undefined, locale)}</span>
          <div className="oc-params">
            <span className="oc-param" title={state.cwd || ''}><i>dir</i>{workspaceTitle}</span>
            <span className="oc-param"><i>roi</i>[{state.bbox.join(',')}]</span>
            {activeDataset && <span className="oc-param" title={activeDataset.relativePath || activeDataset.name}><i>file</i>{activeDataset.name}</span>}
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
          <button
            type="button"
            className="oc-card-toggle"
            aria-expanded={!mapCollapsed}
            onClick={toggleMapCollapsed}
          >
            <OceanWaveIcon size={14} /> <span className="oc-heading-mark">{t('atlas.mapHeader', undefined, locale)}</span>
            {mapCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
          </button>
          <span className="ocean-pill ocean-pill-sun">{activePreset ? getBasinLabel(activePreset.id, locale) : t('atlas.customRoi', undefined, locale)}</span>
        </div>
        {!mapCollapsed && (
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
                setBoundDraft([String(basin.bbox[0]), String(basin.bbox[1]), String(basin.bbox[2]), String(basin.bbox[3])]);
                showToast(t('atlas.toastRoiSynced', { name: getBasinLabel(basin.id, locale), bbox: basin.bbox.join(', ') }, locale));
              }}
              onChangeBbox={nextBbox => {
                patchStudio({ selectedBasinId: 'custom', bbox: nextBbox });
                setBoundDraft([String(nextBbox[0]), String(nextBbox[1]), String(nextBbox[2]), String(nextBbox[3])]);
                showToast(t('atlas.toastCustomRoi', { bbox: nextBbox.join(', ') }, locale));
              }}
            />
            <div className="ocean-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="ocean-muted" style={{ fontSize: 11.5 }}>
                {activePreset ? `${getBasinLabel(activePreset.id, locale)} · ${getBasinDesc(activePreset.id, locale)}` : t('atlas.customRoiDesc', undefined, locale)}
              </span>
              <button
                type="button"
                className="ocean-btn ocean-btn-sm ocean-btn-ghost"
                aria-expanded={boundsOpen}
                onClick={() => {
                  if (!boundsOpen) {
                    setBoundDraft([String(state.bbox[0]), String(state.bbox[1]), String(state.bbox[2]), String(state.bbox[3])]);
                  }
                  setBoundsOpen(v => !v);
                }}
              >
                {t('hci.exactBounds', undefined, locale)}
              </button>
            </div>
            {boundsOpen && (
              <div className="oc-bbox-editor">
                {(['W', 'S', 'E', 'N'] as const).map((edge, idx) => (
                  <label key={edge} className="oc-bbox-field">
                    <span>{edge}</span>
                    <input
                      type="number"
                      step="any"
                      className="ocean-input ocean-mono"
                      value={boundDraft[idx]}
                      onChange={e => {
                        const next = [...boundDraft] as [string, string, string, string];
                        next[idx] = e.target.value;
                        setBoundDraft(next);
                      }}
                    />
                  </label>
                ))}
                <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-primary" onClick={applyExactBounds}>
                  {t('hci.applyBounds', undefined, locale)}
                </button>
              </div>
            )}
          </div>
        )}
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
                {(['year2025', 'may2024', 'summer2024', 'year2023', 'recent30', 'custom'] as const).map(k => (
                  <button key={k} type="button" className={`oc-chip ${datePreset === k ? 'is-on tone-sun' : ''}`} onClick={() => applyDatePreset(k)}>
                    {t(k === 'year2025' ? 'data.dateYear2025' : k === 'may2024' ? 'data.dateMay2024' : k === 'summer2024' ? 'data.dateSummer2024' : k === 'year2023' ? 'data.dateYear2023' : k === 'recent30' ? 'data.dateRecent30' : 'data.dateCustom', undefined, locale)}
                  </button>
                ))}
              </div>
              <div className="ocean-muted">{days > 0 ? startDate + ' → ' + endDate + ' · ' + t('live.estimate') + ' ≈ ' + formatDatasetSize(estimate) : t('live.invalidDates')}</div>
              {customDatesOpen && (
                <div className="ocean-row">
                  <div className="ocean-field">
                    <label>{t('data.startDate', undefined, locale)}</label>
                    <input type="date" aria-label={t('data.startDate')} className="ocean-input ocean-mono" value={startDate} onChange={e => setStartDate(e.target.value)} placeholder="YYYY-MM-DD" />
                  </div>
                  <div className="ocean-field">
                    <label>{t('data.endDate', undefined, locale)}</label>
                    <input type="date" aria-label={t('data.endDate')} className="ocean-input ocean-mono" value={endDate} onChange={e => setEndDate(e.target.value)} placeholder="YYYY-MM-DD" />
                  </div>
                </div>
              )}
            </>
          )}

          <div className="ocean-row">
            <button
              type="button"
              className="ocean-btn ocean-btn-primary"
              disabled={(sourceChoice === 'oisst' && !(days > 0)) || (sourceChoice !== 'skill' && !ready) || Boolean(state.busyAction)}
              onClick={() => void runOneClickAcquire()}
            >
              {sourceChoice === 'benchmark' ? <Play size={12} /> : <Download size={12} />} {ctaLabel}
            </button>
          </div>

          {sourceChoice === 'argo' && state.lastResults.float_search && <div className="ocean-warning-box">{state.lastResults.float_search.summary.source} · {state.discoveredFloats.length}</div>}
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

      {/* Workspace Datasets (Categorized Repository) */}
      <div className="oc-card">
        <div className="oc-card-h">
          <span className="ocean-card-title">
            <FishIcon size={14} /> <span className="oc-heading-mark">{t('atlas.datasetsHeader', undefined, locale)}</span>
          </span>
          <span className="oc-card-h-sub ocean-mono">{workspaceTitle} · {repoCounts.core}{repoCounts.derived > 0 ? ` (+${repoCounts.derived})` : ''}</span>
        </div>
        <div className="oc-card-b">
          {state.datasets.length === 0 ? (
            <div className="oc-empty">
              <OceanHorizonMotif />
              <h4>{t('atlas.emptyTitle', undefined, locale)}</h4>
              <p>{t('atlas.emptyDesc', undefined, locale)}</p>
            </div>
          ) : (
            <>
              <div className="oc-chip-group">
                {(
                  [
                    ['core', t('ds.filter.core', { n: repoCounts.core }, locale), ''],
                    ['grid', t('ds.filter.grid', { n: repoCounts.grid }, locale), ''],
                    ['argo', t('ds.filter.argo', { n: repoCounts.argo }, locale), 'tone-mint'],
                    ['timeseries', t('ds.filter.series', { n: repoCounts.timeseries }, locale), 'tone-sun'],
                    ['hindcast', t('ds.filter.hindcast', { n: repoCounts.hindcast }, locale), 'tone-lilac'],
                    ['derived', t('ds.filter.derived', { n: repoCounts.derived }, locale), ''],
                  ] as const
                ).map(([fid, flbl, tone]) => (
                  <button
                    key={fid}
                    type="button"
                    className={`oc-chip ${repoFilter === fid ? `is-on ${tone}` : ''}`}
                    onClick={() => setRepoFilter(fid)}
                  >
                    {flbl}
                  </button>
                ))}
              </div>
              <div className="oc-repo-toolbar">
                <div className="oc-search-pill oc-repo-search">
                  <Search size={12} style={{ color: 'var(--oc-ink-3)', flexShrink: 0 }} />
                  <input
                    type="text"
                    value={repoQuery}
                    onChange={e => setRepoQuery(e.target.value)}
                    placeholder={t('hci.searchDatasets', undefined, locale)}
                  />
                </div>
                <button
                  type="button"
                  className="oc-chip oc-chip-xs"
                  onClick={() => setRepoSort(s => (s === 'newest' ? 'name' : 'newest'))}
                >
                  {t(repoSort === 'newest' ? 'hci.sortNewest' : 'hci.sortName', undefined, locale)}
                </button>
              </div>
              {visibleDatasets.length === 0 ? (
                <div className="ocean-muted" style={{ fontSize: 12, padding: '8px 4px' }}>
                  {t('ds.empty.filteredNone', undefined, locale)}
                </div>
              ) : (
                <div className="oc-ds-cardgrid">
                  {visibleDatasets.map(ds => {
                    const isSelected = ds.path === state.activePath;
                    const vars = ds.header?.variables || [];
                    const originBadge = getOriginBadge(getDatasetOrigin(ds), locale);
                    const slots = getCompatibleSlots(ds);
                    const derived = isDatasetDerived(ds);
                    const isEval = isValidHindcastDataset(ds);
                    const canPlot = slots.includes('visual');
                    return (
                      <div key={ds.path} className={`oc-ds-card ${isSelected ? 'is-on' : ''} ${derived ? 'is-derived' : ''}`} tabIndex={0}
                        onKeyDown={e => {
                          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            patchStudio({ dataMapPath: ds.path }, { syncToHost: false });
                            void selectActiveDataset(ds.path);
                          }
                        }}
                        onClick={() => {
                          patchStudio({ dataMapPath: ds.path }, { syncToHost: false });
                          void selectActiveDataset(ds.path);
                        }}>
                        <div className="oc-ds-card-top">
                          <span className="oc-ds-card-name ocean-mono" title={ds.relativePath || ds.name}>{getDatasetDisplayName(ds)}</span>
                          <span className="oc-ds-card-size">{formatDatasetSize(ds.bytes)}</span>
                        </div>
                        {getDatasetDisambiguator(ds, state.datasets) && (
                          <div className="oc-ds-disambig ocean-mono">{getDatasetDisambiguator(ds, state.datasets)}</div>
                        )}
                        <div className="ocean-row" style={{ gap: 4 }}>
                          <span className={originBadge.cls}>{originBadge.label}</span>
                          <span className="ocean-pill ocean-pill-accent" style={{ height: 19, fontSize: 10 }}>{formatHeaderBadge(ds.header, ds.kind, locale)}</span>
                          {vars.slice(0, 2).map(v => <span key={v.name} className="oc-var-tag ocean-mono">{v.name}</span>)}
                        </div>
                        <div className="oc-ds-card-foot" onClick={e => e.stopPropagation()}>
                          <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-ghost" onClick={() => void focusWithDataset(ds.path)}>
                            <MessageSquare size={11} /> {t('topbar.chat', undefined, locale)}
                          </button>
                          <div className="ocean-row" style={{ gap: 4 }}>
                            {isEval && (
                              <button type="button" className="ocean-btn ocean-btn-sm" onClick={() => void jumpToModule(ds, 'forecast')}>
                                {t('v5.data.toForecast', undefined, locale)}
                              </button>
                            )}
                            {canPlot && (
                              <button type="button" className="ocean-btn ocean-btn-sm" onClick={() => void jumpToModule(ds, 'visual')}>
                                {t('v5.data.toVisual', undefined, locale)}
                              </button>
                            )}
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
            </>
          )}
        </div>
      </div>

      {/* Visual Data Lineage & Provenance */}
      <LineageStrip datasets={state.datasets} runs={state.runs} pinnedRunIds={state.pinnedRunIds} />
    </div>
  );
}
