import { useState } from 'react';
import { ChevronRight, ExternalLink, Pin } from 'lucide-react';
import { openStudioTab } from '../api/client';
import { OceanWaveIcon } from '../components/Icons';
import { togglePinRun } from '../state/studioStore';

interface ToolCardProps {
  ctx: any;
  phase?: string;
  block?: any;
  toolName?: string;
}

function extractMeta(block: any, toolName: string) {
  const metaCard = block?.meta?.oceandshCard;
  if (metaCard) return metaCard;
  const textEntry = Array.isArray(block?.content) ? block.content.find((c: any) => c?.type === 'text') : null;
  if (typeof textEntry?.text === 'string' && textEntry.text.length < 300_000) {
    try {
      const parsed = JSON.parse(textEntry.text);
      if (parsed && typeof parsed === 'object') {
        return {
          toolName,
          action: parsed.action || toolName.replace(/^ocean_/, ''),
          status: parsed.status || 'ok',
          runId: parsed.manifest?.run_id || null,
          manifestPath: parsed.manifest?.manifest_path || null,
          summary: parsed.summary || {},
          warnings: parsed.warnings || [],
          artifactUrls: parsed.artifact_urls || {},
          citations: parsed.citations,
        };
      }
    } catch {
      // Leave null if unparseable
    }
  }
  return null;
}

const SUBLAB_BY_ACTION: Record<string, { tab: string; subLab?: string; researchSub?: string }> = {
  inspect: { tab: 'data' },
  subset: { tab: 'data' },
  download: { tab: 'data' },
  float: { tab: 'data' },
  quality: { tab: 'data' },
  plot: { tab: 'analysis', subLab: 'plots' },
  argo: { tab: 'analysis', subLab: 'argo' },
  events: { tab: 'analysis', subLab: 'extremes' },
  evaluate: { tab: 'analysis', subLab: 'evaluate' },
  oceangraph: { tab: 'research', researchSub: 'oceangraph' },
  reproduce: { tab: 'research', researchSub: 'reproduce' },
  code: { tab: 'research', researchSub: 'code' },
  report: { tab: 'reports' },
};

export function OceanToolCard({ ctx, phase, block, toolName = 'ocean_tool' }: ToolCardProps) {
  const [pinned, setPinned] = useState(false);

  if (phase === 'preparing' || phase === 'start' || (!block?.content && !block?.meta)) {
    return (
      <div className="ocean-tool-card">
        <div className="ocean-tool-head">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
            <OceanWaveIcon size={14} /> {toolName}
          </span>
          <span className="ocean-pill ocean-pill-accent">Executing…</span>
        </div>
      </div>
    );
  }

  const card = extractMeta(block, toolName);
  if (!card) {
    const rawErr = block?.isError && Array.isArray(block?.content)
      ? block.content.find((c: any) => typeof c?.text === 'string')?.text
      : null;
    return (
      <div className="ocean-tool-card" data-oceandsh-tool={toolName}>
        <div className="ocean-tool-head">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
            <OceanWaveIcon size={14} /> {toolName}
          </span>
          <span className={`ocean-pill ${block?.isError ? 'ocean-pill-danger' : 'ocean-pill-warn'}`}>
            {block?.isError ? 'Error' : 'Completed'}
          </span>
        </div>
        {rawErr && <div className="ocean-error-box">{rawErr}</div>}
      </div>
    );
  }

  const figUrl = card.artifactUrls?.figure_png || card.artifactUrls?.ts_figure_png || '';
  const summaryEntries = Object.entries(card.summary || {})
    .filter(([, v]) => typeof v !== 'object' && v !== null && String(v).length < 64)
    .slice(0, 6);

  function openInStudio() {
    const dest = SUBLAB_BY_ACTION[card.action] || { tab: 'observatory' };
    openStudioTab(ctx, {
      ...dest,
      ...(figUrl ? { figureUrl: figUrl } : {}),
      ...(card.runId ? { runId: card.runId } : {}),
      ...(card.summary?.path ? { path: card.summary.path } : {}),
      caption: card.summary?.kind ? `${card.action.toUpperCase()} (${card.summary.kind})` : card.action.toUpperCase(),
    });
  }

  return (
    <div className="ocean-tool-card" data-oceandsh-tool={toolName}>
      <div className="ocean-tool-head">
        <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, minWidth: 0, overflow: 'hidden' }}>
          <OceanWaveIcon size={14} />
          <span style={{ whiteSpace: 'nowrap' }}>{toolName}</span>
          {card.runId && (
            <span className="ocean-muted ocean-mono" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {card.runId}
            </span>
          )}
        </span>
        <div className="ocean-row" style={{ gap: 5, flexWrap: 'nowrap', flexShrink: 0 }}>
          <span className={`ocean-pill ${card.status === 'ok' ? 'ocean-pill-ok' : 'ocean-pill-warn'}`}>
            {card.status}
          </span>
          <button type="button" className="ocean-btn ocean-btn-sm" onClick={openInStudio}>
            <ExternalLink size={11} /> Studio
          </button>
          {card.runId && (
            <button
              type="button"
              className={`ocean-btn ocean-btn-sm ${pinned ? 'ocean-btn-primary' : ''}`}
              onClick={() => {
                void togglePinRun(card.runId, !pinned).then(() => setPinned(!pinned)).catch(() => {});
              }}
            >
              <Pin size={11} /> {pinned ? 'Pinned' : 'Pin'}
            </button>
          )}
        </div>
      </div>

      {summaryEntries.length > 0 && (
        <div className="ocean-row" style={{ gap: 5 }}>
          {summaryEntries.map(([k, v]) => (
            <span key={k} className="ocean-pill">
              {k}: <strong>{String(v)}</strong>
            </span>
          ))}
        </div>
      )}

      {figUrl && (
        <div>
          <img
            src={figUrl}
            alt={`${toolName} figure`}
            className="ocean-tool-thumb"
            onClick={openInStudio}
          />
        </div>
      )}

      {Array.isArray(card.warnings) && card.warnings.length > 0 && (
        <div className="ocean-warning-box">
          {card.warnings.slice(0, 2).map((w: string) => <div key={w}>{w}</div>)}
        </div>
      )}

      {card.manifestPath && (
        <details style={{ fontSize: 11.5 }}>
          <summary style={{ cursor: 'pointer', color: 'var(--oc-ink-3)', display: 'flex', alignItems: 'center', gap: 4 }}>
            <ChevronRight size={12} /> Provenance &amp; Manifest
          </summary>
          <div className="ocean-mono" style={{ paddingTop: 4, color: 'var(--oc-ink-2)', wordBreak: 'break-all' }}>
            {card.manifestPath}
          </div>
        </details>
      )}
    </div>
  );
}
