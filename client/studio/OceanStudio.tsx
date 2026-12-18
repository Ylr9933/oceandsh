import { useEffect, useState, useSyncExternalStore } from 'react';
import { MessageSquare, Search } from 'lucide-react';
import { focusAgentChat } from '../api/client';
import { BuoyIcon, DolphinIcon, FishIcon, NauticalCompassIcon, OceanWaveIcon, SeagullIcon } from '../components/Icons';
import { OceanPalette } from '../components/OceanPalette';
import { t, toggleLocale, useLocale } from '../i18n';
import {
  getStudioState,
  normalizeStudioTab,
  patchStudio,
  refreshStatusAndCatalog,
  refreshWorkspace,
  selectActiveDataset,
  StudioTabId,
  subscribeStudio,
} from '../state/studioStore';
import { AnalysisModule } from './modules/AnalysisModule';
import { DataModule } from './modules/DataModule';
import { ForecastModule } from './modules/ForecastModule';
import { ResearchModule } from './modules/ResearchModule';
import { VisualModule } from './modules/VisualModule';

export function OceanStudio({ ctx, useTabInfo, useSessions, useWorkspaces, sessionId }: any) {
  const state = useSyncExternalStore(subscribeStudio, getStudioState, getStudioState);
  const locale = useLocale();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const tabInfo = useTabInfo?.();
  const currentSessionId = sessionId || useSessions?.((s: any) => s.current) || undefined;
  const activeWorkspaceDir = useWorkspaces?.((w: any) => w.current?.path || w.active?.path) || '';

  useEffect(() => {
    void refreshStatusAndCatalog();
  }, []);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        const ae = document.activeElement as HTMLElement | null;
        if (ae && !ae.closest('[data-oceandsh-studio="true"]') && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT' || ae.isContentEditable)) {
          return;
        }
        ev.preventDefault();
        setPaletteOpen(v => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (currentSessionId !== state.sessionId || (activeWorkspaceDir && activeWorkspaceDir !== state.cwd)) {
      patchStudio({ sessionId: currentSessionId, ...(activeWorkspaceDir ? { cwd: activeWorkspaceDir } : {}) });
      void refreshWorkspace(activeWorkspaceDir || undefined);
    } else if (!state.cwd) {
      void refreshWorkspace();
    }
  }, [currentSessionId, activeWorkspaceDir, state.sessionId, state.cwd]);

  const navParams = tabInfo?.tab?.navigation?.params;
  const navRev = tabInfo?.tab?.navigation?.revision;
  useEffect(() => {
    if (!navParams) return;
    const patch: any = {};
    if (navParams.tab) patch.activeTab = navParams.tab;
    if (navParams.subLab) patch.activeSubLab = navParams.subLab;
    if (navParams.researchSub) patch.activeResearchSub = navParams.researchSub;
    if (navParams.path) void selectActiveDataset(navParams.path);
    if (navParams.figureUrl) patch.featuredFigureUrl = navParams.figureUrl;
    if (navParams.pdfUrl !== undefined) patch.featuredPdfUrl = navParams.pdfUrl;
    if (navParams.caption) patch.featuredCaption = navParams.caption;
    if (navParams.runId) patch.featuredRunId = navParams.runId;
    if (navParams.overlayUrl && navParams.overlayBounds) {
      patch.mapOverlayUrl = navParams.overlayUrl;
      patch.mapOverlayBounds = navParams.overlayBounds;
    }
    if (navParams.action && navParams.summary) {
      patch.lastResults = {
        ...state.lastResults,
        [navParams.action]: {
          action: navParams.action,
          summary: navParams.summary,
          warnings: navParams.warnings || [],
          citations: navParams.citations,
          artifact_urls: navParams.artifactUrls || {},
        },
      };
    }
    if (Object.keys(patch).length > 0) patchStudio(patch);
  }, [navRev, navParams]);

  const currentTab = normalizeStudioTab(state.activeTab);
  const activeFileName = state.activePath ? state.activePath.split(/[\\/]/).pop() : '';
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || '');
  const kbdShortcut = isMac ? '⌘K' : 'Ctrl+K';

  const tabs: { id: 'data' | 'visual' | 'analysis' | 'forecast' | 'research'; targetTab: StudioTabId; label: string; icon: any }[] = [
    { id: 'data', targetTab: 'data', label: t('v5.tab.data', undefined, locale), icon: BuoyIcon },
    { id: 'visual', targetTab: 'visual', label: t('v5.tab.visual', undefined, locale), icon: OceanWaveIcon },
    { id: 'analysis', targetTab: 'analysis', label: t('v5.tab.analysis', undefined, locale), icon: FishIcon },
    { id: 'forecast', targetTab: 'forecast', label: t('v5.tab.forecast', undefined, locale), icon: NauticalCompassIcon },
    { id: 'research', targetTab: 'research', label: t('v5.tab.research', undefined, locale), icon: SeagullIcon },
  ];

  return (
    <div className="ocean-studio" data-oceandsh-studio="true">
      <header className="ocean-studio-topbar">
        <div className="ocean-brand">
          <span className="ocean-brand-mark"><DolphinIcon size={16} /></span>
          <div className="ocean-crumbs">
            <span className="ocean-crumbs-root">{t('brand.studio', undefined, locale)}</span>
            {activeFileName && (
              <>
                <span className="ocean-crumbs-sep">/</span>
                <span className="ocean-crumbs-here ocean-mono" title={state.activePath}>{activeFileName}</span>
              </>
            )}
          </div>
        </div>
        <div className="ocean-row" style={{ gap: 5, flexWrap: 'nowrap' }}>
          <button
            type="button"
            className="ocean-btn ocean-btn-sm ocean-btn-ghost"
            onClick={() => toggleLocale()}
            title={t('lang.switchTitle', undefined, locale)}
            aria-label="Switch language"
            style={{ padding: '0 7px', fontWeight: 600 }}
          >
            {t('lang.switchBtn', undefined, locale)}
          </button>
          <button
            type="button"
            className="ocean-btn ocean-btn-sm ocean-btn-ghost"
            onClick={() => setPaletteOpen(true)}
            title={t('topbar.paletteTitle', { key: kbdShortcut }, locale)}
            aria-label={t('topbar.paletteAria', undefined, locale)}
          >
            <Search size={12} />
            <kbd className="ocean-kbd">{kbdShortcut}</kbd>
          </button>
          <button
            type="button"
            className="ocean-btn ocean-btn-sm"
            onClick={() => focusAgentChat(ctx, state.sessionId)}
            title={t('topbar.chatTitle', undefined, locale)}
          >
            <MessageSquare size={12} />
            <span>{t('topbar.chat', undefined, locale)}</span>
          </button>
          {state.busyAction ? (
            <span className="ocean-pill ocean-pill-accent">{t('topbar.analyzing', undefined, locale)}</span>
          ) : (
            <span
              className={`ocean-pill ${state.statusInfo?.ready ? 'ocean-pill-ok' : 'ocean-pill-warn'}`}
              title={state.liveConnected ? t('topbar.liveTitle', undefined, locale) : t('topbar.runtimeTitle', undefined, locale)}
            >
              <span className={`ocean-telemetry-dot ${state.statusInfo?.ready ? 'is-ok' : 'is-warn'}`} />
              {state.statusInfo?.ready ? t('topbar.ready', undefined, locale) : t('topbar.connecting', undefined, locale)}
            </span>
          )}
        </div>
      </header>

      <div className="ocean-nav-wrap">
        <nav className="ocean-tabs" role="tablist" aria-label={t('brand.studio', undefined, locale)}>
          {tabs.map(tab => {
            const Icon = tab.icon;
            const selected = currentTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                className="ocean-tab"
                onClick={() => patchStudio({ activeTab: tab.targetTab })}
              >
                <Icon size={13} />
                <span>{tab.label}</span>
                {tab.id === 'forecast' && state.pinnedRunIds.length > 0 && (
                  <span className="ocean-tab-badge">{state.pinnedRunIds.length}</span>
                )}
                {tab.id === 'data' && state.datasets.length > 0 && (
                  <span className="ocean-tab-badge">{state.datasets.length}</span>
                )}
              </button>
            );
          })}
        </nav>

        {state.datasets.length > 0 && (
          <div className="oc-dataset-ribbon" aria-label={t('studio.ribbonLabel', undefined, locale)}>
            <span className="ocean-muted" style={{ fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0 }}>
              {t('studio.ribbonLabel', undefined, locale)}
            </span>
            {state.datasets.map(ds => {
              const on = ds.path === state.activePath;
              const k = ds.header?.kind || ds.kind;
              const dotCls = k === 'argo' ? 'is-argo' : k === 'hindcast' ? 'is-hindcast' : (k === 'timeseries' || k === 'tabular') ? 'is-series' : '';
              return (
                <button
                  key={ds.path}
                  type="button"
                  className={`oc-ds-pill ${on ? 'is-on' : ''}`}
                  title={ds.name}
                  onClick={() => void selectActiveDataset(ds.path)}
                >
                  <span className={`oc-ds-dot ${dotCls}`} />
                  <span className="ocean-mono">{ds.name}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {state.toast && (
        <div
          className="ocean-toast"
          role="status"
          onClick={() => patchStudio({ toast: '' })}
          title="Click to dismiss"
        >
          <span>{state.toast}</span>
          <span aria-hidden="true" style={{ fontSize: 12, opacity: 0.75 }}>×</span>
        </div>
      )}

      <div className="ocean-scroll">
        {state.error && (
          <div className="ocean-error-box" style={{ marginBottom: 4 }}>
            <strong>{t('topbar.notePrefix', undefined, locale)}</strong> {state.error}
          </div>
        )}

        {currentTab === 'data' && <DataModule state={state} ctx={ctx} />}
        {currentTab === 'visual' && <VisualModule state={state} ctx={ctx} />}
        {currentTab === 'analysis' && <AnalysisModule state={state} ctx={ctx} />}
        {currentTab === 'forecast' && <ForecastModule state={state} ctx={ctx} />}
        {currentTab === 'research' && <ResearchModule state={state} ctx={ctx} />}
      </div>

      {paletteOpen && <OceanPalette state={state} ctx={ctx} onClose={() => setPaletteOpen(false)} />}
    </div>
  );
}
