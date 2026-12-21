import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, GitBranch, Pin } from 'lucide-react';
import { type MessageKey, t, useLocale } from '../i18n';
import { type OceanRunEntry, openRun, type WorkspaceDataset } from '../state/studioStore';
import { getDatasetDisplayName, getDatasetOrigin } from '../utils/datasetCatalog';

const IGNORED_ACTIONS = new Set(['sample', 'catalog', 'health', 'status', 'scan_headers', 'float_search', 'erddap_search', 'studio_focus']);

function normPath(p?: string | null): string {
  return (p || '').replace(/\\/g, '/').toLowerCase();
}

function shortName(p?: string | null): string {
  if (!p) return '';
  return p.split(/[\\/]/).pop() || p;
}

function originLabelKey(origin: string): MessageKey {
  switch (origin) {
    case 'noaa': return 'ds.origin.noaa';
    case 'argo': return 'ds.origin.argo';
    case 'benchmark': return 'ds.origin.benchmark';
    case 'derived_qc': return 'ds.origin.derivedQc';
    case 'derived_subset': return 'ds.origin.derivedSubset';
    default: return 'ds.origin.local';
  }
}

function originPillClass(origin: string): string {
  switch (origin) {
    case 'noaa': return 'oc-origin-pill is-noaa';
    case 'argo': return 'oc-origin-pill is-argo';
    case 'benchmark': return 'oc-origin-pill is-bench';
    case 'derived_qc':
    case 'derived_subset':
      return 'oc-origin-pill is-derived';
    default:
      return 'oc-origin-pill is-local';
  }
}

function runChipLabel(run: OceanRunEntry, locale: any): string {
  const s = run.summary || {};
  const v = s.variable || run.params?.variable || '';
  switch (run.action) {
    case 'subset':
      return `${t('hist.act.subset', undefined, locale)}${v ? ` · ${v}` : ''}`;
    case 'quality':
      return `${t('hist.act.quality', undefined, locale)}${s.pass_pct != null ? ` ${s.pass_pct}%` : (v ? ` · ${v}` : '')}`;
    case 'summary':
      return `${t('hist.act.summary', undefined, locale)}${v ? ` · ${v}` : ''}`;
    case 'inspect':
      return t('hist.act.inspect', undefined, locale);
    case 'plot': {
      const k = s.kind === 'currents' ? 'uv' : (s.kind || 'map');
      return `${k}${v ? ` · ${v}` : ''}`;
    }
    case 'argo':
      return `Argo${s.mld_m != null ? ` · MLD ${s.mld_m}m` : ''}`;
    case 'events':
      return `${String(s.mode || 'events').toUpperCase()}${v ? ` · ${v}` : ''}`;
    case 'forecast':
      return `persist${s.lead_days ? ` ${s.lead_days}d` : ''}`;
    case 'evaluate':
      return `eval${s.best_rmse_model ? ` · ${s.best_rmse_model}` : ''}`;
    case 'report':
      return 'report';
    case 'code':
    case 'run_code':
      return 'code';
    case 'reproduce':
      return 'repro';
    default:
      return run.action;
  }
}

export interface LineageChain {
  rootPath: string;
  rootLabel: string;
  origin: string;
  latestAt: string;
  runs: OceanRunEntry[];
}

export function buildLineageChains(datasets: WorkspaceDataset[], runs: OceanRunEntry[]): LineageChain[] {
  const dsByNorm = new Map<string, WorkspaceDataset>();
  for (const ds of datasets) dsByNorm.set(normPath(ds.path), ds);

  // Map derived output file paths back to their parent input dataset path
  const parentByOutput = new Map<string, string>();
  for (const r of runs) {
    if ((r.action === 'subset' || r.action === 'quality' || r.action === 'forecast') && r.inputPath) {
      const outNc = r.artifacts?.dataset_nc || r.primaryDatasetPath;
      if (outNc && normPath(outNc) !== normPath(r.inputPath)) {
        parentByOutput.set(normPath(outNc), r.inputPath);
      }
    }
  }

  function resolveRoot(p: string): string {
    let cur = p;
    const seen = new Set<string>();
    while (cur && !seen.has(normPath(cur))) {
      seen.add(normPath(cur));
      const parent = parentByOutput.get(normPath(cur));
      if (!parent) break;
      cur = parent;
    }
    return cur;
  }

  const buckets = new Map<string, { rootPath: string; runs: OceanRunEntry[]; latestAt: string }>();
  for (const r of runs) {
    if (IGNORED_ACTIONS.has(r.action) || r.status === 'error') continue;
    const src = r.inputPath || r.primaryDatasetPath;
    if (!src) continue;
    const rootPath = resolveRoot(src);
    const key = normPath(rootPath);
    const cur = buckets.get(key) || { rootPath, runs: [], latestAt: '' };
    cur.runs.push(r);
    if (String(r.createdAt || '') > cur.latestAt) cur.latestAt = String(r.createdAt || '');
    buckets.set(key, cur);
  }

  return Array.from(buckets.values())
    .map(b => {
      const ds = dsByNorm.get(normPath(b.rootPath));
      const sorted = [...b.runs].sort((a, bRun) => a.createdAt.localeCompare(bRun.createdAt));
      return {
        rootPath: b.rootPath,
        rootLabel: ds ? getDatasetDisplayName(ds) : shortName(b.rootPath),
        origin: ds ? getDatasetOrigin(ds) : 'local',
        latestAt: b.latestAt,
        runs: sorted.slice(-10),
      };
    })
    .sort((a, b) => b.latestAt.localeCompare(a.latestAt))
    .slice(0, 6);
}

export function LineageStrip({
  datasets,
  runs,
  pinnedRunIds,
  defaultExpanded = false,
}: {
  datasets: WorkspaceDataset[];
  runs: OceanRunEntry[];
  pinnedRunIds: string[];
  defaultExpanded?: boolean;
}) {
  const locale = useLocale();
  const [expanded, setExpanded] = useState(defaultExpanded);

  const chains = useMemo(() => buildLineageChains(datasets, runs), [datasets, runs]);
  const totalRuns = useMemo(() => chains.reduce((acc, c) => acc + c.runs.length, 0), [chains]);

  if (chains.length === 0) return null;

  return (
    <div className="oc-card">
      <button
        type="button"
        className="oc-lineage-head"
        aria-expanded={expanded}
        onClick={() => setExpanded(v => !v)}
      >
        <span className="ocean-card-title">
          <GitBranch size={14} />
          <span className="oc-heading-mark">{t('hci.lineageTitle', { n: chains.length }, locale)}</span>
        </span>
        <span className="oc-lineage-meta">
          <span>{t('hci.lineageOutputs', { n: totalRuns }, locale)}</span>
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </span>
      </button>
      {expanded && (
        <div className="oc-card-b" style={{ gap: 8 }}>
          <div className="oc-lineage-list">
            {chains.map(chain => (
              <div key={chain.rootPath} className="oc-lineage-row">
                <div className="oc-lineage-root" title={chain.rootPath}>
                  <span className={originPillClass(chain.origin)}>{t(originLabelKey(chain.origin), undefined, locale)}</span>
                  <span className="ocean-mono">{chain.rootLabel}</span>
                </div>
                <div className="oc-lineage-nodes">
                  {chain.runs.map((run, idx) => {
                    const isPinned = pinnedRunIds.includes(run.runId);
                    return (
                      <span key={run.runId} className="oc-lineage-step">
                        {idx > 0 && <span className="oc-lineage-arrow" aria-hidden="true">→</span>}
                        <button
                          type="button"
                          className={`oc-lineage-chip ${isPinned ? 'is-pinned' : ''}`}
                          title={`${run.humanTitle || run.action} (${run.runId})`}
                          onClick={() => openRun(run)}
                        >
                          {isPinned && <Pin size={9} />}
                          <span className="ocean-mono">{runChipLabel(run, locale)}</span>
                        </button>
                      </span>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
