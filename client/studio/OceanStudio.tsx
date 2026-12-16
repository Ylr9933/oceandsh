import { useEffect, useSyncExternalStore } from 'react';
import { BookOpen, Compass, Database, FileText, LineChart, Radio } from 'lucide-react';
import { OceanWaveIcon } from '../components/Icons';
import {
  getStudioState,
  patchStudio,
  refreshStatusAndCatalog,
  refreshWorkspace,
  StudioTabId,
  subscribeStudio,
} from '../state/studioStore';
import { AnalysisPlotView } from './AnalysisPlotView';
import { DataQcView } from './DataQcView';
import { ObservatoryView } from './ObservatoryView';
import { ReportsView } from './ReportsView';
import { ResearchLabView } from './ResearchLabView';

const TABS: { id: StudioTabId; label: string; icon: any }[] = [
  { id: 'observatory', label: 'Observatory', icon: Compass },
  { id: 'data', label: 'Data & QC', icon: Database },
  { id: 'analysis', label: 'Analysis & Plots', icon: LineChart },
  { id: 'research', label: 'Research Lab', icon: BookOpen },
  { id: 'reports', label: 'Reports', icon: FileText },
];

export function OceanStudio({ ctx, useTabInfo, useSessions, useWorkspaces, sessionId }: any) {
  const state = useSyncExternalStore(subscribeStudio, getStudioState, getStudioState);
  const tabInfo = useTabInfo?.();
  const currentSessionId = sessionId || useSessions?.((s: any) => s.current) || undefined;
  const activeWorkspaceDir = useWorkspaces?.((w: any) => w.current?.path || w.active?.path) || '';

  useEffect(() => {
    void refreshStatusAndCatalog();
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
    if (navParams.path) patch.activePath = navParams.path;
    if (navParams.figureUrl) patch.featuredFigureUrl = navParams.figureUrl;
    if (navParams.pdfUrl !== undefined) patch.featuredPdfUrl = navParams.pdfUrl;
    if (navParams.caption) patch.featuredCaption = navParams.caption;
    if (navParams.runId) patch.featuredRunId = navParams.runId;
    if (navParams.overlayUrl && navParams.overlayBounds) {
      patch.mapOverlayUrl = navParams.overlayUrl;
      patch.mapOverlayBounds = navParams.overlayBounds;
    }
    if (Object.keys(patch).length > 0) patchStudio(patch);
  }, [navRev, navParams]);

  return (
    <div className="ocean-studio" data-oceandsh-studio="true">
      <header className="ocean-studio-topbar">
        <div className="ocean-brand">
          <span className="ocean-brand-mark"><OceanWaveIcon size={16} /></span>
          <div style={{ minWidth: 0 }}>
            <div className="ocean-brand-title">Ocean Studio</div>
            <div className="ocean-brand-sub">
              {state.activePath ? state.activePath.split(/[\\/]/).pop() : 'Oceanography Co-Pilot'}
            </div>
          </div>
        </div>
        <div className="ocean-row" style={{ gap: 6, flexWrap: 'nowrap' }}>
          {state.liveConnected && !state.busyAction && (
            <span className="ocean-pill ocean-pill-accent" title="Shared workbench context is synced live with your AI Agent">
              <Radio size={11} /> Co-Pilot Synced
            </span>
          )}
          {state.busyAction ? (
            <span className="ocean-pill ocean-pill-accent">Analyzing…</span>
          ) : (
            <span className={`ocean-pill ${state.statusInfo?.ready ? 'ocean-pill-ok' : 'ocean-pill-warn'}`}>
              {state.statusInfo?.ready ? 'TEOS-10 Ready' : 'Connecting…'}
            </span>
          )}
        </div>
      </header>

      <nav className="ocean-tabs" role="tablist" aria-label="Ocean Studio Sections">
        {TABS.map(tab => {
          const Icon = tab.icon;
          const selected = state.activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              className="ocean-tab"
              onClick={() => patchStudio({ activeTab: tab.id })}
            >
              <Icon size={13} />
              <span>{tab.label}</span>
              {tab.id === 'reports' && state.pinnedRunIds.length > 0 && (
                <span className="ocean-tab-badge">{state.pinnedRunIds.length}</span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="ocean-scroll">
        {state.error && (
          <div className="ocean-error-box" style={{ marginBottom: 10 }}>
            <strong>Note:</strong> {state.error}
          </div>
        )}

        {state.activeTab === 'observatory' && <ObservatoryView state={state} ctx={ctx} />}
        {state.activeTab === 'data' && <DataQcView state={state} ctx={ctx} />}
        {state.activeTab === 'analysis' && <AnalysisPlotView state={state} ctx={ctx} />}
        {state.activeTab === 'research' && <ResearchLabView state={state} ctx={ctx} />}
        {state.activeTab === 'reports' && <ReportsView state={state} ctx={ctx} />}
      </div>

      {state.toast && <div className="ocean-toast" role="status">{state.toast}</div>}
    </div>
  );
}
