import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Compass, Database, ExternalLink, FileSpreadsheet, Sparkles } from 'lucide-react';
import { focusAgentChat, patchSharedContext, oceanApi, openStudioTab, sendToAgent } from '../api/client';
import { DEFAULT_BASINS, getBasinLabel } from '../components/BasinMap';
import { OceanWaveIcon } from '../components/Icons';
import { formatHeaderBadge, t, useLocale } from '../i18n';
import { getStudioState, patchStudio, selectActiveDataset, subscribeStudio } from '../state/studioStore';

export function ComposerQuickDock({ ctx, sessionId, useDocumentPortal, useWorkspaces, inputActions }: any) {
  const [open, setOpen] = useState(false);
  const [datasets, setDatasets] = useState<any[]>([]);
  const [rect, setRect] = useState<{ left: number; bottom: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const Portal = useDocumentPortal?.();
  const wsDir = useWorkspaces?.((w: any) => w.current?.path || w.active?.path) || '';
  const studio = useSyncExternalStore(subscribeStudio, getStudioState, getStudioState);
  const connected = sessionId === studio.sessionId;
  const activePath = connected ? studio.activePath : '';
  const locale = useLocale();

  const examples = [
    { label: t('dock.ex1.label', undefined, locale), prompt: t('dock.ex1.prompt', undefined, locale) },
    { label: t('dock.ex2.label', undefined, locale), prompt: t('dock.ex2.prompt', undefined, locale) },
    { label: t('dock.ex3.label', undefined, locale), prompt: t('dock.ex3.prompt', undefined, locale) },
  ];

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setDatasets([]);
    void oceanApi('workspace', { sessionId, signal: controller.signal, body: { cwd: wsDir || undefined } })
      .then(d => setDatasets(d.datasets || []))
      .catch(() => {});

    const onDown = (ev: PointerEvent) => {
      const tNode = ev.target as Node;
      if (!btnRef.current?.contains(tNode) && !menuRef.current?.contains(tNode)) {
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
      controller.abort();
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open, wsDir, sessionId]);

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
        title={t('dock.title', undefined, locale)}
        aria-label={t('dock.title', undefined, locale)}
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
            aria-label={t('dock.contextHeader', undefined, locale)}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 4px' }}>
              <strong style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 5 }}>
                <Compass size={13} /> {t('dock.contextHeader', undefined, locale)}
              </strong>
              <button
                type="button"
                className="ocean-btn ocean-btn-primary ocean-btn-sm"
                onClick={() => {
                  setOpen(false);
                  openStudioTab(ctx, { tab: 'observatory' });
                }}
              >
                <ExternalLink size={11} /> {t('dock.openStudio', undefined, locale)}
              </button>
            </div>

            {datasets.length > 0 && (
              <div>
                <div className="ocean-muted" style={{ fontSize: 10.5, padding: '2px 4px' }}>
                  {t('dock.attachDataset', undefined, locale)}
                </div>
                {datasets.slice(0, 5).map(ds => {
                  const isAttached = activePath === ds.path;
                  return (
                    <button
                      key={ds.path}
                      type="button"
                      className="ocean-portal-item"
                      onClick={() => {
                        if (connected) void selectActiveDataset(ds.path);
                        else void patchSharedContext({ activePath: ds.path, activeVariable: ds.header?.variables?.[0]?.name }, sessionId);
                        focusAgentChat(ctx, sessionId);
                        setOpen(false);
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <FileSpreadsheet size={13} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ds.name}</span>
                      </span>
                      <span className={`ocean-pill ${isAttached ? 'ocean-pill-accent' : ''}`}>
                        {isAttached ? t('dock.attached', undefined, locale) : formatHeaderBadge(ds.header, ds.kind, locale)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div>
              <div className="ocean-muted" style={{ fontSize: 10.5, padding: '2px 4px' }}>
                {t('dock.syncBasin', undefined, locale)}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '2px 4px' }}>
                {DEFAULT_BASINS.slice(0, 5).map(b => (
                  <button
                    key={b.id}
                    type="button"
                    className="ocean-btn ocean-btn-sm"
                    onClick={() => {
                      const patch = { selectedBasinId: b.id, bbox: b.bbox };
                      if (connected) patchStudio(patch);
                      else void patchSharedContext(patch, sessionId);
                      focusAgentChat(ctx, sessionId);
                      setOpen(false);
                    }}
                  >
                    <Database size={11} /> {getBasinLabel(b.id, locale)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="ocean-muted" style={{ fontSize: 10.5, padding: '2px 4px' }}>
                {t('dock.askAgent', undefined, locale)}
              </div>
              {examples.map(wf => (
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
