import { useSyncExternalStore } from 'react';
import { ExternalLink, Pin } from 'lucide-react';
import { openStudioTab } from '../api/client';
import { OceanWaveIcon } from '../components/Icons';
import { getStudioState, subscribeStudio, togglePinRun } from '../state/studioStore';
import { formatSummaryChips, formatToolTitle } from '../utils/formatters';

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
          humanTitle: parsed.run?.humanTitle || null,
          primaryDatasetPath: parsed.run?.primaryDatasetPath || parsed.summary?.primary_path || parsed.summary?.path || null,
          summary: parsed.summary || {},
          warnings: parsed.warnings || [],
          artifactUrls: parsed.artifact_urls || {},
          citations: parsed.citations,
        };
      }
    } catch {
      // Leave null
    }
  }
  return null;
}

const SUBLAB_BY_ACTION: Record<string, { tab: string; subLab?: string; researchSub?: string }> = {
  inspect: { tab: 'data' },
  subset: { tab: 'data' },
  summary: { tab: 'data' },
  download: { tab: 'data' },
  float: { tab: 'data' },
  float_search: { tab: 'observatory' },
  quality: { tab: 'analysis', subLab: 'quality' },
  plot: { tab: 'analysis', subLab: 'plots' },
  argo: { tab: 'analysis', subLab: 'argo' },
  events: { tab: 'analysis', subLab: 'extremes' },
  evaluate: { tab: 'analysis', subLab: 'evaluate' },
  oceangraph: { tab: 'reports', researchSub: 'oceangraph' },
  reproduce: { tab: 'reports', researchSub: 'reproduce' },
  code: { tab: 'reports', researchSub: 'code' },
  report: { tab: 'reports', researchSub: 'dossier' },
};

export function OceanToolCard({ ctx, phase, block, toolName = 'ocean_tool' }: ToolCardProps) {
  const studio = useSyncExternalStore(subscribeStudio, getStudioState, getStudioState);

  if (phase === 'preparing' || phase === 'start' || (!block?.content && !block?.meta)) {
    return (
      <div className="ocean-tool-card">
        <div className="ocean-tool-head">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
            <OceanWaveIcon size={14} /> {formatToolTitle(toolName)}
          </span>
          <span className="ocean-pill ocean-pill-accent">Analyzing…</span>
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
            <OceanWaveIcon size={14} /> {formatToolTitle(toolName)}
          </span>
          <span className={`ocean-pill ${block?.isError ? 'ocean-pill-danger' : 'ocean-pill-warn'}`}>
            {block?.isError ? 'Issue' : 'Done'}
          </span>
        </div>
        {rawErr && <div className="ocean-error-box">{rawErr}</div>}
      </div>
    );
  }

  const figUrl = card.artifactUrls?.figure_png || card.artifactUrls?.ts_figure_png || '';
  const pdfUrl = card.artifactUrls?.figure_pdf || card.artifactUrls?.ts_figure_pdf || '';
  const overlayUrl = card.artifactUrls?.overlay_png || '';
  const sb = card.summary?.spatial_bounds;
  const overlayBounds = sb ? [sb.west, sb.south, sb.east, sb.north] : undefined;
  const pinned = Boolean(card.runId && studio.pinnedRunIds.includes(card.runId));
  const title = card.humanTitle || formatToolTitle(toolName, card.action, card.summary);
  const chips = formatSummaryChips(card.action, card.summary);

  function openInStudio() {
    const dest = SUBLAB_BY_ACTION[card.action] || { tab: 'observatory' };
    openStudioTab(ctx, {
      ...dest,
      action: card.action,
      summary: card.summary,
      warnings: card.warnings,
      citations: card.citations,
      artifactUrls: card.artifactUrls,
      ...(figUrl ? { figureUrl: figUrl } : {}),
      ...(pdfUrl ? { pdfUrl } : {}),
      ...(overlayUrl && overlayBounds ? { overlayUrl, overlayBounds } : {}),
      ...(card.runId ? { runId: card.runId } : {}),
      ...(card.primaryDatasetPath || card.summary?.path ? { path: card.primaryDatasetPath || card.summary.path } : {}),
      caption: title,
    });
  }

  return (
    <div className="ocean-tool-card" data-oceandsh-tool={toolName}>
      <div className="ocean-tool-head">
        <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, minWidth: 0, overflow: 'hidden' }}>
          <OceanWaveIcon size={14} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
        </span>
        <div className="ocean-row" style={{ gap: 5, flexWrap: 'nowrap', flexShrink: 0 }}>
          <span className={`ocean-pill ${card.status === 'ok' ? 'ocean-pill-ok' : 'ocean-pill-warn'}`}>
            {card.status === 'ok' ? 'Complete' : card.status}
          </span>
          <button type="button" className="ocean-btn ocean-btn-sm" onClick={openInStudio}>
            <ExternalLink size={11} /> Studio
          </button>
          {card.runId && (
            <button
              type="button"
              className={`ocean-btn ocean-btn-sm ${pinned ? 'ocean-btn-primary' : ''}`}
              onClick={() => void togglePinRun(card.runId, !pinned).catch(() => {})}
            >
              <Pin size={11} /> {pinned ? 'Saved' : 'Pin'}
            </button>
          )}
        </div>
      </div>

      {chips.length > 0 && (
        <div className="ocean-row" style={{ gap: 5 }}>
          {chips.map(ch => (
            <span key={ch.label} className="ocean-pill">
              {ch.label}: <strong>{ch.value}</strong>
            </span>
          ))}
        </div>
      )}

      {figUrl && (
        <div>
          <img
            src={figUrl}
            alt={title}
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
    </div>
  );
}
