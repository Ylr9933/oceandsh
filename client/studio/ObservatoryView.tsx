import { Activity, Compass, Database, FileSpreadsheet, MessageSquare, Play, RefreshCw, Sparkles } from 'lucide-react';
import { stagePromptInSession } from '../api/client';
import { BasinMap, DEFAULT_BASINS } from '../components/BasinMap';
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

  const sb = state.inspectMeta?.metadata?.spatial_bounds;
  const isPoint = sb && Math.abs(sb.east - sb.west) < 0.01 && Math.abs(sb.north - sb.south) < 0.01;
  const datasetBounds: [number, number, number, number] | null = sb && !isPoint
    ? [sb.west, sb.south, sb.east, sb.north]
    : null;
  const argoStation = sb && isPoint
    ? { lat: sb.south, lon: sb.west, label: state.activePath?.split(/[\\/]/).pop() || 'Argo Profile' }
    : null;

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

  const activePreset = DEFAULT_BASINS.find(b => b.id === state.selectedBasinId);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
      {state.statusInfo && !ready && (
        <RuntimeGate statusInfo={state.statusInfo} onReady={() => void refreshStatusAndCatalog()} />
      )}

      {/* Compact single-line Telemetry Strip */}
      <div className="ocean-telemetry">
        <div className="ocean-row" style={{ gap: 10 }}>
          <span className="ocean-telemetry-item">
            <span className={`ocean-telemetry-dot ${ready ? 'is-ok' : 'is-warn'}`} />
            <strong>{checking ? 'Checking…' : ready ? 'TEOS-10 Core Ready' : 'Setup Needed'}</strong>
          </span>
          <span className="ocean-telemetry-sep" />
          <span className="ocean-telemetry-item ocean-mono">
            {state.datasets.length} {state.datasets.length === 1 ? 'dataset' : 'datasets'}
          </span>
          <span className="ocean-telemetry-sep" />
          <span className="ocean-telemetry-item ocean-mono">
            {state.runs.length} {state.runs.length === 1 ? 'run' : 'runs'}
          </span>
          <span className="ocean-telemetry-sep" />
          <span className="ocean-telemetry-item">
            OceanGraph: <strong>{ogInstalled ? 'Linked' : 'Optional'}</strong>
          </span>
        </div>
        <button
          type="button"
          className="ocean-btn ocean-btn-sm ocean-btn-ghost"
          onClick={() => { void refreshStatusAndCatalog(); void refreshWorkspace(); }}
          title="Refresh runtime and workspace datasets"
        >
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      {/* Real Interactive Ocean Bathymetry & Satellite SST Map — Front and Center */}
      <div className="ocean-card" style={{ padding: 10 }}>
        <div className="ocean-card-header">
          <h3 className="ocean-card-title">
            <Activity size={14} /> Ocean Bathymetry &amp; Study Domain
          </h3>
          <span className="ocean-pill ocean-mono">[{state.bbox.join(', ')}]</span>
        </div>
        <BasinMap
          selectedId={state.selectedBasinId}
          bbox={state.bbox}
          datasetBounds={datasetBounds}
          argoStation={argoStation}
          onSelectBasin={basin => {
            patchStudio({ selectedBasinId: basin.id, bbox: basin.bbox });
            showToast(`Selected ${basin.name} [${basin.bbox.join(', ')}]`);
          }}
          onChangeBbox={nextBbox => {
            patchStudio({ selectedBasinId: 'custom', bbox: nextBbox });
            showToast(`Custom ROI set [${nextBbox.join(', ')}]`);
          }}
        />
        <div className="ocean-muted" style={{ fontSize: 11.5 }}>
          {activePreset ? `${activePreset.name}: ${activePreset.description}` : 'Custom drawn bounding box — synced directly to Data & QC acquisition and subsetting.'}
        </div>
      </div>

      {/* Guided Ocean Missions */}
      <div className="ocean-card">
        <div className="ocean-card-header">
          <h3 className="ocean-card-title"><Sparkles size={14} /> Guided Ocean Missions</h3>
        </div>
        <div className="ocean-grid-2">
          <button
            type="button"
            className="ocean-btn ocean-btn-primary ocean-mission-btn"
            disabled={!ready || Boolean(state.busyAction)}
            onClick={() => void launchSample()}
          >
            <span className="ocean-mission-title">
              <Play size={13} /> Load Reference Benchmark
            </span>
            <span className="ocean-mission-sub">
              South China Sea SST/Currents, Argo, MHW &amp; Hindcast
            </span>
          </button>

          <button
            type="button"
            className="ocean-btn ocean-mission-btn"
            disabled={!ready || Boolean(state.busyAction)}
            onClick={() => patchStudio({ activeTab: 'data' })}
          >
            <span className="ocean-mission-title">
              <Database size={13} /> Acquire NOAA / Argo
            </span>
            <span className="ocean-muted ocean-mission-sub">
              OISST v2.1, ERSST v5, ERDDAP &amp; GDAC Floats
            </span>
          </button>

          <button
            type="button"
            className="ocean-btn ocean-mission-btn"
            onClick={() => patchStudio({ activeTab: 'research', activeResearchSub: 'oceangraph' })}
          >
            <span className="ocean-mission-title">
              <Compass size={13} /> OceanGraph &amp; XiHe
            </span>
            <span className="ocean-muted ocean-mission-sub">
              Literature, Claim Check &amp; XiHe Forecast Fields
            </span>
          </button>

          <button
            type="button"
            className="ocean-btn ocean-mission-btn"
            onClick={() => askAgent('Use ocean_inspect and ocean_quality to audit my active ocean dataset before computing area-weighted statistics and plotting.')}
          >
            <span className="ocean-mission-title">
              <MessageSquare size={13} /> Ask Ocean Scientist
            </span>
            <span className="ocean-muted ocean-mission-sub">
              Stage a guided CF + QARTOD prompt in chat
            </span>
          </button>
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
