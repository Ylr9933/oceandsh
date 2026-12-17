import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Compass, Database, ExternalLink, FileSpreadsheet, Sparkles } from 'lucide-react';
import { focusAgentChat, oceanApi, openStudioTab, sendToAgent } from '../api/client';
import { DEFAULT_BASINS } from '../components/BasinMap';
import { OceanWaveIcon } from '../components/Icons';
import { getStudioState, patchStudio, selectActiveDataset, subscribeStudio } from '../state/studioStore';

const NATURAL_EXAMPLES = [
  {
    label: 'Download & Map Recent SST',
    prompt: 'Fetch NOAA OISST sea surface temperature for my active study region and plot the spatial gradients.',
  },
  {
    label: 'Analyze Argo Water Masses',
    prompt: 'Retrieve a recent Argo float profile in my active study region and compute mixed layer depth, barrier layer thickness, and a T-S diagram.',
  },
  {
    label: 'Warm Pool Literature & Dynamics',
    prompt: 'Search recent oceanography literature on warm pool dynamics in my active study region and summarize the key physical mechanisms.',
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
  const { activePath } = useSyncExternalStore(subscribeStudio, getStudioState, getStudioState);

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
      setRect({ left: Math.max(12, Math.min(r.left, window.innerWidth - 352)), bottom: window.innerHeight - r.top + 8 });
    }
    setOpen(v => !v);
  }

  function insertExamplePrompt(prompt: string) {
    void sendToAgent(ctx, sessionId, prompt, { autoSend: false, inputActions });
    setOpen(false);
  }

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center' }}>
      <button
        ref={btnRef}
        type="button"
        className="ocean-quick-btn"
        title="Attach Ocean Context & Studio"
        aria-label="Attach Ocean Context & Studio"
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
            aria-label="Ocean Studio Context"
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 4px' }}>
              <strong style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 5 }}>
                <Compass size={13} /> Ocean Context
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
                  Attach Workspace Dataset
                </div>
                {datasets.slice(0, 5).map(ds => {
                  const isAttached = activePath === ds.path;
                  return (
                    <button
                      key={ds.path}
                      type="button"
                      className="ocean-portal-item"
                      onClick={() => {
                        void selectActiveDataset(ds.path);
                        focusAgentChat(ctx, sessionId);
                        setOpen(false);
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <FileSpreadsheet size={13} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ds.name}</span>
                      </span>
                      <span className={`ocean-pill ${isAttached ? 'ocean-pill-accent' : ''}`}>
                        {isAttached ? 'Attached' : (ds.header?.summary_badge || ds.kind)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div>
              <div className="ocean-muted" style={{ fontSize: 10.5, textTransform: 'uppercase', padding: '2px 4px' }}>
                Set Active Study Basin
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '2px 4px' }}>
                {DEFAULT_BASINS.slice(0, 5).map(b => (
                  <button
                    key={b.id}
                    type="button"
                    className="ocean-btn ocean-btn-sm"
                    onClick={() => {
                      patchStudio({ selectedBasinId: b.id, bbox: b.bbox });
                      focusAgentChat(ctx, sessionId);
                      setOpen(false);
                    }}
                  >
                    <Database size={11} /> {b.name}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="ocean-muted" style={{ fontSize: 10.5, textTransform: 'uppercase', padding: '2px 4px' }}>
                Ask Ocean Scientist
              </div>
              {NATURAL_EXAMPLES.map(wf => (
                <button key={wf.label} type="button" className="ocean-portal-item" onClick={() => insertExamplePrompt(wf.prompt)}>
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
