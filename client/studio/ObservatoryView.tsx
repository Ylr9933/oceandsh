import { Activity, Compass, Database, FileSpreadsheet, MessageSquare, Play, RefreshCw, Sparkles } from 'lucide-react';
import { stagePromptInSession } from '../api/client';
import { BasinMap, DEFAULT_BASINS } from '../components/BasinMap';
import { MetricStrip } from '../components/MetricStrip';
import { RuntimeGate } from '../components/RuntimeGate';
import {
  executeStudioAction,
  patchStudio,
  refreshStatusAndCatalog,
  refreshWorkspace,
  showToast,
  StudioState,
} from '../state/studioStore';

interface ObservatoryViewProps {
  state: StudioState;
  ctx: any;
}

export function ObservatoryView({ state, ctx }: ObservatoryViewProps) {
  const checking = state.statusInfo === null;
  const ready = state.statusInfo?.ready === true;
  const ogInstalled = state.statusInfo?.health?.oceangraph_installed === true;

  async function launchSample() {
    const res = await executeStudioAction('sample');
    const primary = res.summary?.primary_path;
    if (primary) {
      await executeStudioAction('inspect', { path: primary });
      await executeStudioAction('plot', { path: primary, kind: 'map', variable: 'sst' });
      showToast('Loaded South China Sea benchmark suite & rendered SST.');
    }
  }

  async function inspectAndOpen(path: string, goTab: 'data' | 'analysis' = 'data') {
    await executeStudioAction('inspect', { path });
    patchStudio({ activeTab: goTab });
  }

  function askAgent(prompt: string) {
    const res = stagePromptInSession(ctx, state.sessionId, prompt);
    showToast(res.ok ? 'Staged prompt in chat composer.' : (res.error || 'No active session.'));
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {state.statusInfo && !ready && (
        <RuntimeGate statusInfo={state.statusInfo} onReady={() => void refreshStatusAndCatalog()} />
      )}

      {/* Runtime & Provenance Strip */}
      <MetricStrip
        items={[
          { label: 'Runtime', value: checking ? 'Checking…' : ready ? 'Ready' : 'Setup Needed' },
          { label: 'Datasets', value: state.datasets.length },
          { label: 'Session Runs', value: state.runs.length },
          { label: 'OceanGraph', value: ogInstalled ? 'Linked' : 'Optional' },
        ]}
      />

      {/* Quick Guided Missions */}
      <div className="ocean-card">
        <div className="ocean-card-header">
          <h3 className="ocean-card-title"><Sparkles size={14} /> Guided Ocean Missions</h3>
          <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-ghost" onClick={() => { void refreshStatusAndCatalog(); void refreshWorkspace(); }}>
            <RefreshCw size={12} /> Refresh
          </button>
        </div>
        <div className="ocean-grid-2">
          <button
            type="button"
            className="ocean-btn ocean-btn-primary"
            disabled={!ready || Boolean(state.busyAction)}
            onClick={() => void launchSample()}
            style={{ justifyContent: 'flex-start', height: 'auto', padding: '9px 11px', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontWeight: 600 }}>
              <Play size={13} /> Load Reference Benchmark
            </span>
            <span style={{ fontSize: 11, opacity: 0.85, fontWeight: 400 }}>
              South China Sea SST/Currents, Argo, MHW & Hindcast
            </span>
          </button>

          <button
            type="button"
            className="ocean-btn"
            disabled={!ready || Boolean(state.busyAction)}
            onClick={() => patchStudio({ activeTab: 'data' })}
            style={{ justifyContent: 'flex-start', height: 'auto', padding: '9px 11px', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontWeight: 600 }}>
              <Database size={13} /> Acquire NOAA / Argo
            </span>
            <span className="ocean-muted" style={{ fontSize: 11, fontWeight: 400 }}>
              OISST v2.1, ERSST v5, ERDDAP & GDAC Floats
            </span>
          </button>

          <button
            type="button"
            className="ocean-btn"
            onClick={() => patchStudio({ activeTab: 'research', activeResearchSub: 'oceangraph' })}
            style={{ justifyContent: 'flex-start', height: 'auto', padding: '9px 11px', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontWeight: 600 }}>
              <Compass size={13} /> OceanGraph & XiHe
            </span>
            <span className="ocean-muted" style={{ fontSize: 11, fontWeight: 400 }}>
              Literature, Claim Check & XiHe Forecast Fields
            </span>
          </button>

          <button
            type="button"
            className="ocean-btn"
            onClick={() => askAgent('Use ocean_inspect and ocean_quality to audit my active ocean dataset before computing area-weighted statistics and plotting.')}
            style={{ justifyContent: 'flex-start', height: 'auto', padding: '9px 11px', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontWeight: 600 }}>
              <MessageSquare size={13} /> Ask Ocean Scientist
            </span>
            <span className="ocean-muted" style={{ fontSize: 11, fontWeight: 400 }}>
              Stage a guided CF + QARTOD prompt in chat
            </span>
          </button>
        </div>
      </div>

      {/* Interactive Basin Selector */}
      <div className="ocean-card">
        <div className="ocean-card-header">
          <h3 className="ocean-card-title"><Activity size={14} /> Active Study Region</h3>
          <span className="ocean-pill ocean-mono">[{state.bbox.join(', ')}]</span>
        </div>
        <BasinMap
          selectedId={state.selectedBasinId}
          bbox={state.bbox}
          onSelectBasin={basin => {
            patchStudio({ selectedBasinId: basin.id, bbox: basin.bbox });
            showToast(`Selected ${basin.name} [${basin.bbox.join(', ')}]`);
          }}
        />
        <div className="ocean-muted">
          {DEFAULT_BASINS.find(b => b.id === state.selectedBasinId)?.description || 'Custom bounding box'}
        </div>
      </div>

      {/* Workspace Datasets */}
      <div className="ocean-card">
        <div className="ocean-card-header">
          <h3 className="ocean-card-title"><FileSpreadsheet size={14} /> Workspace Datasets</h3>
          <span className="ocean-muted ocean-mono" style={{ maxWidth: 190, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={state.cwd}>
            {state.cwd || 'Host working directory'}
          </span>
        </div>
        {state.datasets.length === 0 ? (
          <div className="ocean-muted">
            No NetCDF or CSV files found yet in this workspace. Click <strong>Load Reference Benchmark</strong> above or acquire live data in <strong>Data &amp; QC</strong>.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {state.datasets.slice(0, 10).map(ds => {
              const active = state.activePath === ds.path;
              return (
                <div
                  key={ds.path}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '7px 9px',
                    borderRadius: 8,
                    border: `1px solid ${active ? 'var(--oc-accent-border)' : 'var(--oc-border)'}`,
                    background: active ? 'var(--oc-accent-soft)' : 'var(--oc-surface)',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {ds.name}
                    </div>
                    <div className="ocean-muted ocean-mono" style={{ fontSize: 11 }}>
                      {ds.kind.toUpperCase()} · {(ds.bytes / 1024).toFixed(1)} KB
                    </div>
                  </div>
                  <div className="ocean-row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                    <button type="button" className="ocean-btn ocean-btn-sm" onClick={() => void inspectAndOpen(ds.path, 'data')}>
                      Inspect
                    </button>
                    <button type="button" className="ocean-btn ocean-btn-sm" onClick={() => void inspectAndOpen(ds.path, 'analysis')}>
                      Analyze
                    </button>
                    <button
                      type="button"
                      className="ocean-btn ocean-btn-sm ocean-btn-ghost"
                      title="Ask Agent about this file"
                      onClick={() => askAgent(`Inspect "${ds.path}" with ocean_inspect, check CF coordinates and units, and recommend the next diagnostic.`)}
                    >
                      <MessageSquare size={12} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
