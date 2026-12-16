import { useEffect, useRef, useState } from 'react';
import { Compass, Database, ExternalLink, FileSpreadsheet, Sparkles } from 'lucide-react';
import { oceanApi, openStudioTab, stagePromptInSession } from '../api/client';
import { DEFAULT_BASINS } from '../components/BasinMap';
import { OceanWaveIcon } from '../components/Icons';
import { patchStudio } from '../state/studioStore';

const WORKFLOW_STARTERS = [
  {
    label: 'Inspect NetCDF & CF Metadata',
    prompt: 'Inspect my active ocean NetCDF file with ocean_inspect, check CF coordinates, calendar, vertical coordinate kind, and missing counts before analysis.',
  },
  {
    label: 'Acquire NOAA OISST v2.1',
    prompt: 'Use ocean_download to fetch NOAA OISST v2.1 sst for South China Sea [105, 3, 122, 24] from 2020-01-01 to 2020-01-03, inspect its coordinates, and plot day 1.',
  },
  {
    label: 'Argo TEOS-10 Profile & MLD',
    prompt: 'Fetch Argo float coriolis/6902746 cycle 1 mode D with ocean_float, run ocean_argo with adjusted QC flags 1 and 2, and report MLD, ILD, BLT, and T-S diagram.',
  },
  {
    label: 'OceanGraph Research & Claim Check',
    prompt: 'Use oceangraph-bridge to retrieve literature evidence on South China Sea spring warm pool formation and decay, summarizing supporting vs conditional findings.',
  },
];

export function ComposerQuickDock({ ctx, sessionId, useDocumentPortal, useWorkspaces, inputActions }: any) {
  const [open, setOpen] = useState(false);
  const [datasets, setDatasets] = useState<any[]>([]);
  const [rect, setRect] = useState<{ left: number; bottom: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const Portal = useDocumentPortal?.();
  const wsDir = useWorkspaces?.((w: any) => w.current?.path || w.active?.path) || '';

  useEffect(() => {
    if (!open) return;
    void oceanApi('workspace', { body: { cwd: wsDir || undefined } })
      .then(d => setDatasets(d.datasets || []))
      .catch(() => {});

    const onDown = (ev: PointerEvent) => {
      const t = ev.target as Node;
      if (!btnRef.current?.contains(t) && !menuRef.current?.contains(t)) {
        setOpen(false);
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, wsDir]);

  function toggleMenu() {
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setRect({ left: Math.max(12, Math.min(r.left, window.innerWidth - 344)), bottom: window.innerHeight - r.top + 8 });
    }
    setOpen(v => !v);
  }

  function insertPrompt(prompt: string) {
    stagePromptInSession(ctx, sessionId, prompt, inputActions);
    setOpen(false);
  }

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center' }}>
      <button
        ref={btnRef}
        type="button"
        className="ocean-quick-btn"
        title="OceanDSH Quick Datasets & Studio"
        aria-label="OceanDSH Quick Datasets & Studio"
        aria-expanded={open}
        onClick={toggleMenu}
      >
        <OceanWaveIcon size={16} />
      </button>

      {open && Portal && rect && (
        <Portal>
          <div
            ref={menuRef}
            className="ocean-portal"
            style={{ left: rect.left, bottom: rect.bottom }}
            role="dialog"
            aria-label="OceanDSH Quick Actions"
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 4px' }}>
              <strong style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 5 }}>
                <Compass size={13} /> OceanDSH Quick Dock
              </strong>
              <button
                type="button"
                className="ocean-btn ocean-btn-primary ocean-btn-sm"
                onClick={() => {
                  setOpen(false);
                  openStudioTab(ctx, { tab: 'observatory' });
                }}
              >
                <ExternalLink size={11} /> Open Studio
              </button>
            </div>

            {datasets.length > 0 && (
              <div>
                <div className="ocean-muted" style={{ fontSize: 10.5, textTransform: 'uppercase', padding: '2px 4px' }}>
                  Workspace Datasets
                </div>
                {datasets.slice(0, 4).map(ds => (
                  <button
                    key={ds.path}
                    type="button"
                    className="ocean-portal-item"
                    onClick={() => insertPrompt(`Inspect "${ds.path}" using ocean_inspect and summarize its CF variables and units.`)}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      <FileSpreadsheet size={13} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ds.name}</span>
                    </span>
                    <span className="ocean-pill">{ds.kind}</span>
                  </button>
                ))}
              </div>
            )}

            <div>
              <div className="ocean-muted" style={{ fontSize: 10.5, textTransform: 'uppercase', padding: '2px 4px' }}>
                Basin Presets
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '2px 4px' }}>
                {DEFAULT_BASINS.slice(0, 5).map(b => (
                  <button
                    key={b.id}
                    type="button"
                    className="ocean-btn ocean-btn-sm"
                    onClick={() => {
                      patchStudio({ selectedBasinId: b.id, bbox: b.bbox });
                      insertPrompt(`Focus study region on ${b.name} (bbox [${b.bbox.join(', ')}]).`);
                    }}
                  >
                    <Database size={11} /> {b.name}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="ocean-muted" style={{ fontSize: 10.5, textTransform: 'uppercase', padding: '2px 4px' }}>
                Scientific Workflows
              </div>
              {WORKFLOW_STARTERS.map(wf => (
                <button key={wf.label} type="button" className="ocean-portal-item" onClick={() => insertPrompt(wf.prompt)}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Sparkles size={12} /> {wf.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </Portal>
      )}
    </div>
  );
}
