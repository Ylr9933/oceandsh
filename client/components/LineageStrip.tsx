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
      const k = s.kind === 'currents'
        ? t('fmt.plotKind.currents', undefined, locale)
        : s.kind === 'section'
          ? t('fmt.plotKind.section', undefined, locale)
          : s.kind === 'timeseries'
            ? t('fmt.plotKind.timeseries', undefined, locale)
            : t('fmt.plotKind.map', undefined, locale);
      return `${k}${v ? ` · ${v}` : ''}`;
    }
    case 'argo':
      return `${t('hist.act.argo', undefined, locale)}${s.mld_m != null ? ` · MLD ${s.mld_m}m` : ''}`;
    case 'events':
      return `${t('hist.act.events', undefined, locale)}${v ? ` · ${v}` : ''}`;
    case 'forecast':
      return `${t('hci.act.forecast', undefined, locale)}${s.lead_days ? ` ${s.lead_days}d` : ''}`;
    case 'evaluate':
      return `${t('hci.act.evaluate', undefined, locale)}${s.best_rmse_model ? ` · ${s.best_rmse_model}` : ''}`;
    case 'report':
      return t('hci.act.report', undefined, locale);
    case 'code':
    case 'run_code':
      return t('hci.act.code', undefined, locale);
    case 'reproduce':
      return t('hci.act.reproduce', undefined, locale);
    default:
      return run.action;
  }
}

export interface LineageBranch {
  outputPath: string;
  outputLabel: string;
  producerRun: OceanRunEntry;
  downstreamRuns: OceanRunEntry[];
}

export interface LineageChain {
  rootPath: string;
  rootLabel: string;
  origin: string;
  latestAt: string;
  directRuns: OceanRunEntry[];
  branches: LineageBranch[];
  totalRuns: number;
}

export function buildLineageChains(datasets: WorkspaceDataset[], runs: OceanRunEntry[]): LineageChain[] {
  const dsByNorm = new Map<string, WorkspaceDataset>();
  for (const ds of datasets) dsByNorm.set(normPath(ds.path), ds);

  const validRuns = runs.filter(r => !IGNORED_ACTIONS.has(r.action) && r.status !== 'error');

  // Map derived output file paths back to their producer run & parent input dataset path
  const producerByOutput = new Map<string, OceanRunEntry>();
  const parentByOutput = new Map<string, string>();
  for (const r of validRuns) {
    if ((r.action === 'subset' || r.action === 'quality' || r.action === 'forecast') && r.inputPath) {
      const outNc = r.artifacts?.dataset_nc || r.primaryDatasetPath;
      if (outNc && normPath(outNc) !== normPath(r.inputPath)) {
        const key = normPath(outNc);
        if (!producerByOutput.has(key)) {
          producerByOutput.set(key, r);
          parentByOutput.set(key, r.inputPath);
        }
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

  const producerRunIds = new Set(Array.from(producerByOutput.values()).map(r => r.runId));
  const buckets = new Map<string, {
    rootPath: string;
    directRuns: OceanRunEntry[];
    branchMap: Map<string, LineageBranch>;
    latestAt: string;
  }>();

  const ensureBucket = (rootPath: string) => {
    const key = normPath(rootPath);
    let b = buckets.get(key);
    if (!b) {
      b = { rootPath, directRuns: [], branchMap: new Map(), latestAt: '' };
      buckets.set(key, b);
    }
    return b;
  };

  // Seed derived branches first so downstream runs attach cleanly
  for (const [outKey, prod] of producerByOutput.entries()) {
    const outPath = prod.artifacts?.dataset_nc || prod.primaryDatasetPath || '';
    const rootPath = resolveRoot(prod.inputPath || outPath);
    const b = ensureBucket(rootPath);
    const outDs = dsByNorm.get(outKey);
    b.branchMap.set(outKey, {
      outputPath: outPath,
      outputLabel: outDs ? getDatasetDisplayName(outDs) : shortName(outPath),
      producerRun: prod,
      downstreamRuns: [],
    });
    if (String(prod.createdAt || '') > b.latestAt) b.latestAt = String(prod.createdAt || '');
  }

  for (const r of validRuns) {
    if (producerRunIds.has(r.runId)) continue;
    const src = r.inputPath || r.primaryDatasetPath;
    if (!src) continue;
    const srcKey = normPath(src);
    const rootPath = resolveRoot(src);
    const b = ensureBucket(rootPath);
    if (String(r.createdAt || '') > b.latestAt) b.latestAt = String(r.createdAt || '');
    const branch = b.branchMap.get(srcKey);
    if (branch) {
      branch.downstreamRuns.push(r);
    } else {
      b.directRuns.push(r);
    }
  }

  return Array.from(buckets.values())
    .map(b => {
      const ds = dsByNorm.get(normPath(b.rootPath));
      const directRuns = [...b.directRuns].sort((a, bRun) => bRun.createdAt.localeCompare(a.createdAt)).slice(0, 8);
      const branches = Array.from(b.branchMap.values())
        .map(br => ({
          ...br,
          downstreamRuns: [...br.downstreamRuns].sort((a, bRun) => bRun.createdAt.localeCompare(a.createdAt)).slice(0, 6),
        }))
        .sort((a, br) => String(br.producerRun.createdAt || '').localeCompare(String(a.producerRun.createdAt || '')))
        .slice(0, 6);
      const totalRuns = directRuns.length + branches.reduce((acc, br) => acc + 1 + br.downstreamRuns.length, 0);
      return {
        rootPath: b.rootPath,
        rootLabel: ds ? getDatasetDisplayName(ds) : shortName(b.rootPath),
        origin: ds ? getDatasetOrigin(ds) : 'local',
        latestAt: b.latestAt,
        directRuns,
        branches,
        totalRuns,
      };
    })
    .filter(c => c.totalRuns > 0)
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
  const totalRuns = useMemo(() => chains.reduce((acc, c) => acc + c.totalRuns, 0), [chains]);

  if (chains.length === 0) return null;

  const renderChip = (run: OceanRunEntry) => {
    const isPinned = pinnedRunIds.includes(run.runId);
    return (
      <button
        key={run.runId}
        type="button"
        className={`oc-lineage-chip ${isPinned ? 'is-pinned' : ''}`}
        title={`${run.humanTitle || run.action} (${run.runId})`}
        onClick={() => openRun(run)}
      >
        {isPinned && <Pin size={9} />}
        <span className="ocean-mono">{runChipLabel(run, locale)}</span>
      </button>
    );
  };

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
          <div className="ocean-muted" style={{ fontSize: 10.5 }}>
            {t('hci.lineageLegend', undefined, locale)}
          </div>
          <div className="oc-lineage-list">
            {chains.map(chain => (
              <div key={chain.rootPath} className="oc-lineage-row">
                <div className="oc-lineage-root" title={chain.rootPath}>
                  <span className={originPillClass(chain.origin)}>{t(originLabelKey(chain.origin), undefined, locale)}</span>
                  <span className="ocean-mono">{chain.rootLabel}</span>
                </div>
                {chain.directRuns.length > 0 && (
                  <div className="oc-lineage-nodes">
                    <span className="oc-lineage-group-label">{t('hci.lineageParallel', undefined, locale)}</span>
                    {chain.directRuns.map(renderChip)}
                  </div>
                )}
                {chain.branches.map(br => (
                  <div key={br.outputPath} className="oc-lineage-branch">
                    <span className="oc-lineage-arrow" aria-hidden="true">↳</span>
                    {renderChip(br.producerRun)}
                    <span className="oc-lineage-arrow" aria-hidden="true">→</span>
                    <span className="oc-lineage-derived-name ocean-mono" title={br.outputPath}>{br.outputLabel}</span>
                    {br.downstreamRuns.map(renderChip)}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
