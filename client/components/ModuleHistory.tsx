import { useMemo, useState } from 'react';
import { History, MessageSquare, Pin } from 'lucide-react';
import { type MessageKey, t, useLocale } from '../i18n';
import { type OceanRunEntry, openRun, togglePinRun } from '../state/studioStore';

function shortFile(path?: string | null): string {
  if (!path) return '';
  return path.split(/[\\/]/).pop() || path;
}

function shortTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function runPath(run: OceanRunEntry): string {
  return run.inputPath || run.primaryDatasetPath || '';
}

function sourceTag(source?: string): string {
  if (source === 'agent') return 'Agent';
  if (source === 'studio') return 'Studio';
  return 'Disk';
}

function plotKindLabelKey(kind?: string): MessageKey {
  switch (kind) {
    case 'currents': return 'fmt.plotKind.currents';
    case 'section': return 'fmt.plotKind.section';
    case 'timeseries': return 'fmt.plotKind.timeseries';
    default: return 'fmt.plotKind.map';
  }
}

export function summarizeAnalysisRun(run: OceanRunEntry): string {
  const s = run.summary || {};
  if (run.action === 'summary') {
    const val = s.area_weighted_mean ?? s.mean;
    return val != null ? `mean ${val}${s.units ? ' ' + s.units : ''}` : '';
  }
  if (run.action === 'quality') {
    return s.pass_pct != null ? `${s.pass_pct}% PASS` : '';
  }
  if (run.action === 'argo') {
    const mld = s.mld_m != null ? `MLD ${s.mld_lower_bound ? '≥' : ''}${s.mld_m} m` : '';
    const blt = s.blt_m != null ? `BLT ${s.blt_m} m` : '';
    return [mld, blt].filter(Boolean).join(' · ');
  }
  if (run.action === 'events') {
    if (s.mode === 'sst_anomaly') {
      return `warm ${s.warm_event_count ?? 0} / cold ${s.cold_event_count ?? 0}`;
    }
    return `${s.event_count ?? 0} events`;
  }
  if (run.action === 'inspect') {
    const n = Array.isArray(s.variables) ? s.variables.length : s.variable_count;
    return n != null ? `${n} vars` : (s.grid_geometry || '');
  }
  if (run.action === 'subset') {
    return Array.isArray(s.variables) ? `${s.variables.length} vars` : '';
  }
  return '';
}

function analysisActionLabelKey(action: string): MessageKey {
  switch (action) {
    case 'summary': return 'hist.act.summary';
    case 'quality': return 'hist.act.quality';
    case 'argo': return 'hist.act.argo';
    case 'events': return 'hist.act.events';
    case 'subset': return 'hist.act.subset';
    default: return 'hist.act.inspect';
  }
}

export function PlotHistoryStrip({
  runs,
  pinnedRunIds,
  activePath,
  activeRunId,
  onSelectRun,
  onAskAgent,
  onCompareRecent,
}: {
  runs: OceanRunEntry[];
  pinnedRunIds: string[];
  activePath: string;
  activeRunId?: string;
  onSelectRun: (run: OceanRunEntry) => void;
  onAskAgent: (run: OceanRunEntry) => void;
  onCompareRecent: (pair: [OceanRunEntry, OceanRunEntry]) => void;
}) {
  const locale = useLocale();
  const [filter, setFilter] = useState<'all' | 'file' | 'pinned'>('all');

  const plotRuns = useMemo(
    () => runs
      .filter(r => r.action === 'plot' && r.status !== 'error' && Boolean(r.artifactUrls?.figure_png))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [runs],
  );

  const fileRuns = useMemo(
    () => (activePath ? plotRuns.filter(r => runPath(r) === activePath) : []),
    [plotRuns, activePath],
  );
  const pinnedRuns = useMemo(
    () => plotRuns.filter(r => pinnedRunIds.includes(r.runId)),
    [plotRuns, pinnedRunIds],
  );
  const visible = filter === 'file' ? fileRuns : filter === 'pinned' ? pinnedRuns : plotRuns;

  if (plotRuns.length === 0) return null;

  const comparePair: [OceanRunEntry, OceanRunEntry] | null = visible.length >= 2
    ? [visible[0], visible[1]]
    : plotRuns.length >= 2
      ? [plotRuns[0], plotRuns[1]]
      : null;

  return (
    <div className="oc-hist-card">
      <div className="oc-hist-head">
        <span className="oc-hist-title">
          <History size={13} />
          <span>{t('hist.plotTitle', { n: plotRuns.length }, locale)}</span>
        </span>
        <div className="oc-hist-filters">
          <button type="button" className={`oc-chip oc-chip-xs ${filter === 'all' ? 'is-on' : ''}`} onClick={() => setFilter('all')}>
            {t('hist.filterAll', { n: plotRuns.length }, locale)}
          </button>
          <button type="button" className={`oc-chip oc-chip-xs ${filter === 'file' ? 'is-on' : ''}`} onClick={() => setFilter('file')}>
            {t('hist.filterFile', { n: fileRuns.length }, locale)}
          </button>
          <button type="button" className={`oc-chip oc-chip-xs ${filter === 'pinned' ? 'is-on tone-sun' : ''}`} onClick={() => setFilter('pinned')}>
            {t('hist.filterPinned', { n: pinnedRuns.length }, locale)}
          </button>
          {comparePair && (
            <button
              type="button"
              className="ocean-btn ocean-btn-sm ocean-btn-blue"
              onClick={() => onCompareRecent(comparePair)}
              title={t('hist.comparePlotsTitle', undefined, locale)}
            >
              <MessageSquare size={11} /> {t('hist.comparePlots', undefined, locale)}
            </button>
          )}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="ocean-muted" style={{ fontSize: 11.5, padding: '6px 2px' }}>
          {t('hist.emptyFilter', undefined, locale)}
        </div>
      ) : (
        <div className="oc-plot-strip" role="list" aria-label={t('hist.plotTitle', { n: visible.length }, locale)}>
          {visible.slice(0, 18).map(run => {
            const isSelected = Boolean(activeRunId && run.runId === activeRunId);
            const isPinned = pinnedRunIds.includes(run.runId);
            const kind = run.summary?.kind || 'map';
            const subj = kind === 'currents'
              ? `${run.summary?.bg_var || 'speed'} + uv`
              : (run.summary?.variable || run.params?.variable || '');
            return (
              <div
                key={run.runId}
                role="listitem"
                className={`oc-plot-thumb-card ${isSelected ? 'is-on' : ''}`}
                onClick={() => onSelectRun(run)}
                title={`${t(plotKindLabelKey(kind), undefined, locale)} · ${subj}\n${shortFile(runPath(run))}`}
              >
                <div className="oc-plot-thumb-imgwrap">
                  <img src={run.artifactUrls.figure_png} alt={`${kind} ${subj}`} loading="lazy" />
                  <span className={`oc-hist-src ${run.source === 'agent' ? 'is-agent' : ''}`}>
                    {sourceTag(run.source)}
                  </span>
                </div>
                <div className="oc-plot-thumb-meta">
                  <div className="oc-plot-thumb-title">
                    <span className="ocean-mono">{subj || t(plotKindLabelKey(kind), undefined, locale)}</span>
                  </div>
                  <div className="oc-plot-thumb-sub">
                    <span>{t(plotKindLabelKey(kind), undefined, locale)}</span>
                    <span>{shortTime(run.createdAt)}</span>
                  </div>
                  <div className="oc-plot-thumb-file ocean-mono">{shortFile(runPath(run))}</div>
                </div>
                <div className="oc-plot-thumb-actions" onClick={e => e.stopPropagation()}>
                  <button
                    type="button"
                    className={`oc-mini-icon-btn ${isPinned ? 'is-on' : ''}`}
                    title={t(isPinned ? 'figure.pinned' : 'figure.pin', undefined, locale)}
                    aria-label={t(isPinned ? 'figure.pinned' : 'figure.pin', undefined, locale)}
                    onClick={() => void togglePinRun(run.runId)}
                  >
                    <Pin size={11} />
                  </button>
                  <button
                    type="button"
                    className="oc-mini-icon-btn"
                    title={t('hist.askAgent', undefined, locale)}
                    aria-label={t('hist.askAgent', undefined, locale)}
                    onClick={() => onAskAgent(run)}
                  >
                    <MessageSquare size={11} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const ANALYSIS_ACTIONS = new Set(['summary', 'quality', 'argo', 'events', 'inspect', 'subset']);

export function AnalysisHistoryCard({
  runs,
  pinnedRunIds,
  lens,
  onAskAgent,
  onSynthesize,
}: {
  runs: OceanRunEntry[];
  pinnedRunIds: string[];
  lens: 'schema' | 'argo' | 'extremes';
  onAskAgent: (run: OceanRunEntry) => void;
  onSynthesize: (records: OceanRunEntry[]) => void;
}) {
  const locale = useLocale();
  const [filter, setFilter] = useState<'all' | 'lens' | 'pinned'>('all');

  const analysisRuns = useMemo(
    () => runs
      .filter(r => ANALYSIS_ACTIONS.has(r.action) && r.status !== 'error')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [runs],
  );

  const lensRuns = useMemo(() => {
    if (lens === 'argo') return analysisRuns.filter(r => r.action === 'argo');
    if (lens === 'extremes') return analysisRuns.filter(r => r.action === 'events');
    return analysisRuns.filter(r => ['summary', 'quality', 'inspect', 'subset'].includes(r.action));
  }, [analysisRuns, lens]);

  const pinnedRuns = useMemo(
    () => analysisRuns.filter(r => pinnedRunIds.includes(r.runId)),
    [analysisRuns, pinnedRunIds],
  );

  const visible = filter === 'lens' ? lensRuns : filter === 'pinned' ? pinnedRuns : analysisRuns;

  if (analysisRuns.length === 0) return null;

  return (
    <div className="oc-card">
      <div className="oc-card-h">
        <span className="ocean-card-title">
          <History size={14} /> <span className="oc-heading-mark">{t('hist.analysisTitle', { n: analysisRuns.length }, locale)}</span>
        </span>
        {visible.length > 0 && (
          <button
            type="button"
            className="ocean-btn ocean-btn-sm ocean-btn-blue"
            onClick={() => onSynthesize(visible.slice(0, 6))}
          >
            <MessageSquare size={11} /> {t('hist.synthesizeBtn', undefined, locale)}
          </button>
        )}
      </div>
      <div className="oc-card-b" style={{ gap: 8 }}>
        <div className="oc-hist-filters">
          <button type="button" className={`oc-chip oc-chip-xs ${filter === 'all' ? 'is-on' : ''}`} onClick={() => setFilter('all')}>
            {t('hist.filterAll', { n: analysisRuns.length }, locale)}
          </button>
          <button type="button" className={`oc-chip oc-chip-xs ${filter === 'lens' ? 'is-on' : ''}`} onClick={() => setFilter('lens')}>
            {t('hist.filterLens', { n: lensRuns.length }, locale)}
          </button>
          <button type="button" className={`oc-chip oc-chip-xs ${filter === 'pinned' ? 'is-on tone-sun' : ''}`} onClick={() => setFilter('pinned')}>
            {t('hist.filterPinned', { n: pinnedRuns.length }, locale)}
          </button>
        </div>

        {visible.length === 0 ? (
          <div className="ocean-muted" style={{ fontSize: 11.5 }}>{t('hist.emptyFilter', undefined, locale)}</div>
        ) : (
          <div className="oc-ahist-list">
            {visible.slice(0, 12).map(run => {
              const isPinned = pinnedRunIds.includes(run.runId);
              const metric = summarizeAnalysisRun(run);
              const vName = run.summary?.variable || run.params?.variable || '';
              return (
                <div key={run.runId} className="oc-ahist-row">
                  <div className="oc-ahist-main">
                    <div className="oc-ahist-top">
                      <span className="ocean-pill ocean-pill-accent" style={{ height: 19, fontSize: 10 }}>
                        {t(analysisActionLabelKey(run.action), undefined, locale)}
                      </span>
                      {vName && <strong className="ocean-mono" style={{ fontSize: 11.5 }}>{vName}</strong>}
                      {metric && <span className="oc-ahist-metric ocean-mono">{metric}</span>}
                      <span className={`oc-hist-src-inline ${run.source === 'agent' ? 'is-agent' : ''}`}>
                        {sourceTag(run.source)}
                      </span>
                    </div>
                    <div className="oc-ahist-sub">
                      <span className="ocean-mono">{shortFile(runPath(run))}</span>
                      <span>{shortTime(run.createdAt)}</span>
                    </div>
                  </div>
                  <div className="oc-ahist-actions">
                    <button type="button" className="ocean-btn ocean-btn-sm" onClick={() => openRun(run)}>
                      {t('live.open', undefined, locale)}
                    </button>
                    <button
                      type="button"
                      className={`oc-mini-icon-btn ${isPinned ? 'is-on' : ''}`}
                      title={t(isPinned ? 'figure.pinned' : 'figure.pin', undefined, locale)}
                      aria-label={t(isPinned ? 'figure.pinned' : 'figure.pin', undefined, locale)}
                      onClick={() => void togglePinRun(run.runId)}
                    >
                      <Pin size={11} />
                    </button>
                    <button
                      type="button"
                      className="oc-mini-icon-btn"
                      title={t('hist.askAgent', undefined, locale)}
                      aria-label={t('hist.askAgent', undefined, locale)}
                      onClick={() => onAskAgent(run)}
                    >
                      <MessageSquare size={11} />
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
