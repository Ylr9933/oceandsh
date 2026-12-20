import { useEffect, useState } from 'react';
import { Download, MessageSquare, Minus, Pin, Plus } from 'lucide-react';
import { t, useLocale } from '../i18n';

interface FigureStageProps {
  imageUrl: string;
  pdfUrl?: string;
  caption?: string;
  runId?: string;
  pinned?: boolean;
  emptyText?: string;
  onPin?: () => void;
  onDiscuss?: () => void;
}

export function FigureStage({ imageUrl, pdfUrl, caption, runId, pinned, emptyText, onPin, onDiscuss }: FigureStageProps) {
  const locale = useLocale();
  const [zoom, setZoom] = useState(1);

  useEffect(() => setZoom(1), [imageUrl]);

  if (!imageUrl) {
    return (
      <div className="ocean-card" style={{ alignItems: 'center', textAlign: 'center', padding: '20px 16px' }}>
        <div className="ocean-muted">{emptyText || t('figure.empty', undefined, locale)}</div>
      </div>
    );
  }

  return (
    <div className="ocean-figure-stage">
      <div className="ocean-figure-viewport">
        <img
          src={imageUrl}
          alt={caption || t('figure.defaultCaption', undefined, locale)}
          className={zoom === 1 ? 'is-fit' : undefined}
          style={zoom === 1 ? undefined : { width: `${zoom * 100}%`, maxWidth: 'none' }}
        />
      </div>
      <div className="ocean-figure-bar">
        <span className="ocean-muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {caption || t('figure.defaultCaption', undefined, locale)}
        </span>
        <div className="ocean-row" style={{ gap: 4, flexWrap: 'nowrap' }}>
          <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-ghost" disabled={zoom <= 0.75} onClick={() => setZoom(z => Math.max(0.75, +(z - 0.25).toFixed(2)))} title={t('figure.zoomOut', undefined, locale)} aria-label={t('figure.zoomOut', undefined, locale)}>
            <Minus size={12} />
          </button>
          <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-ghost" title={t('live.reset')} onClick={() => setZoom(1)} style={{ fontSize: 11, minWidth: 34, textAlign: 'center' }}>
            {Math.round(zoom * 100)}%
          </button>
          <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-ghost" disabled={zoom >= 2.25} onClick={() => setZoom(z => Math.min(2.25, +(z + 0.25).toFixed(2)))} title={t('figure.zoomIn', undefined, locale)} aria-label={t('figure.zoomIn', undefined, locale)}>
            <Plus size={12} />
          </button>
          <a className="ocean-btn ocean-btn-sm" href={imageUrl} download><Download size={12} /> PNG</a>
          {pdfUrl && (
            <a className="ocean-btn ocean-btn-sm" href={pdfUrl} target="_blank" rel="noreferrer" download>
              <Download size={12} /> {t('figure.pdf', undefined, locale)}
            </a>
          )}
          {onPin && (
            <button type="button" className={`ocean-btn ocean-btn-sm ${pinned ? 'ocean-btn-primary' : ''}`} onClick={onPin}>
              <Pin size={12} /> {pinned ? t('figure.pinned', undefined, locale) : t('figure.pin', undefined, locale)}
            </button>
          )}
          {onDiscuss && (
            <button type="button" className="ocean-btn ocean-btn-sm" onClick={onDiscuss}>
              <MessageSquare size={12} /> {t('figure.discuss', undefined, locale)}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
