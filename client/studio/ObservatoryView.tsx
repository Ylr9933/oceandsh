import { Activity, Compass, Database, FileSpreadsheet, MessageSquare, Play, RefreshCw, Sparkles } from 'lucide-react';
import { sendToAgent } from '../api/client';
import { BasinMap, DEFAULT_BASINS } from '../components/BasinMap';
import { RuntimeGate } from '../components/RuntimeGate';
import {
  DiscoveredFloat,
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
    const primary = res?.summary?.primary_path;
    if (primary) {
      await executeStudioAction('inspect', { path: primary });
      await executeStudioAction('plot', { path: primary, kind: 'map', variable: 'sst' });
      showToast('Loaded South China Sea suite, coastlines & SST field.');
    }
  }

  async function inspectAndOpen(path: string, goTab: 'data' | 'analysis' = 'data') {
    await executeStudioAction('inspect', { path });
    patchStudio({ activeTab: goTab });
  }

  async function askAgentDirectly(prompt: string) {
    const res = await sendToAgent(ctx, state.sessionId, prompt, { autoSend: true });
    showToast(res.sent ? 'Asked Ocean Scientist in chat.' : res.ok ? 'Staged request in chat.' : (res.error || 'No active session.'));
  }

  async function handleSelectFloat(fl: DiscoveredFloat) {
    const r = await executeStudioAction('float', { dac: fl.dac, wmo: fl.wmo, cycle: fl.cycle, mode: fl.mode });
    if (r?.artifacts?.dataset_nc) {
      await executeStudioAction('argo', { path: r.artifacts.dataset_nc });
      patchStudio({ activeTab: 'analysis', activeSubLab: 'argo' });
      showToast(`Analyzed Argo WMO ${fl.wmo} cycle ${fl.cycle} with TEOS-10.`);
    }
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
            <strong>{checking ? 'Connecting…' : ready ? 'Scientific Core' : 'Setup Needed'}</strong>
          </span>
          <span className="ocean-telemetry-sep" />
          <span className="ocean-telemetry-item ocean-mono">
            {state.datasets.length} {state.datasets.length === 1 ? 'dataset' : 'datasets'}
          </span>
          <span className="ocean-telemetry-sep" />
          <span className="ocean-telemetry-item ocean-mono">
            {state.runs.length} {state.runs.length === 1 ? 'finding' : 'findings'}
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
          title="Refresh workspace datasets and sync status"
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
            showToast(`ROI synced to ${basin.name} [${basin.bbox.join(', ')}]`);
          }}
          onChangeBbox={nextBbox => {
            patchStudio({ selectedBasinId: 'custom', bbox: nextBbox });
            showToast(`Custom ROI synced [${nextBbox.join(', ')}]`);
          }}
        />
        <div className="ocean-muted" style={{ fontSize: 11.5 }}>
          {activePreset ? `${activePreset.name}: ${activePreset.description}` : 'Custom bounding box synced live with Agent and Data & QC workflows.'}
        </div>
      </div>

      {/* Co-Pilot Ocean Missions */}
      <div className="ocean-card">
        <div className="ocean-card-header">
          <h3 className="ocean-card-title"><Sparkles size={14} /> Co-Pilot Ocean Missions</h3>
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
              Geostrophic SCS field, Argo TEOS-10, MHW &amp; Hindcast
            </span>
          </button>

          <button
            type="button"
            className="ocean-btn ocean-mission-btn"
            disabled={!ready || Boolean(state.busyAction)}
            onClick={() => patchStudio({ activeTab: 'data', ...(state.datasets.length === 0 ? {} : {}) })}
          >
            <span className="ocean-mission-title">
              <Database size={13} /> Acquire NOAA &amp; Argo
            </span>
            <span className="ocean-muted ocean-mission-sub">
              Download OISST/ERSST or discover floats in active ROI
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
              Literature grounding &amp; XiHe forecast evaluation
            </span>
          </button>

          <button
            type="button"
            className="ocean-btn ocean-mission-btn"
            onClick={() => void askAgentDirectly(
              `Inspect my active ocean context (ROI [${state.bbox.join(', ')}]${state.activePath ? `, dataset "${state.activePath}"` : ''}), verify CF units and QARTOD quality, and plot the key physical features directly in Ocean Studio.`,
            )}
          >
            <span className="ocean-mission-title">
              <MessageSquare size={13} /> Diagnose ROI with Agent
            </span>
            <span className="ocean-muted ocean-mission-sub">
              Ask AI Scientist using live map ROI &amp; dataset
            </span>
          </button>
        </div>
      </div>

      {/* Workspace Datasets */}
      <div className="ocean-card">
        <div className="ocean-card-header">
          <h3 className="ocean-card-title"><FileSpreadsheet size={14} /> Workspace Datasets</h3>
          <span className="ocean-muted ocean-mono" style={{ maxWidth: 190, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={state.cwd || 'Active workspace'}>
            {(state.cwd && state.cwd.split(/[\\/]/).filter(Boolean).pop()) || 'Active workspace'}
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
                      title="Ask Agent to inspect this dataset"
                      onClick={() => void askAgentDirectly(`Inspect "${ds.path}" with ocean_inspect, check CF coordinates and QARTOD flags, and summarize key diagnostics.`)}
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
