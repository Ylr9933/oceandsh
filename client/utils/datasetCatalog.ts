import type { WorkspaceDataset } from '../state/studioStore';

export type DatasetRole = 'grid' | 'argo' | 'timeseries' | 'hindcast' | 'derived_qc' | 'derived_subset' | 'other';
export type DatasetOrigin = 'local' | 'noaa' | 'argo' | 'benchmark' | 'derived_qc' | 'derived_subset';
export type ScopedSlot = 'visual' | 'schema' | 'argo' | 'extremes' | 'forecast';
export type DatasetScope =
  | 'visual_map'
  | 'visual_currents'
  | 'visual_section'
  | 'visual_timeseries'
  | 'analysis_schema'
  | 'analysis_argo'
  | 'analysis_extremes'
  | 'forecast_eval'
  | 'forecast_initial'
  | 'all';

const FLAG_SUFFIXES = ['_qartod_flag', '_range_fail', '_spike_fail', '_flatline_fail', '_qc_flag'];

export function isFlagVariableName(name: string): boolean {
  const low = (name || '').toLowerCase();
  return low.endsWith('_qc') || FLAG_SUFFIXES.some(sfx => low.endsWith(sfx));
}

export function getDatasetOrigin(ds?: WorkspaceDataset | null): DatasetOrigin {
  if (!ds) return 'local';
  const raw = (ds.origin || ds.header?.origin_hint || 'local').toLowerCase();
  if (raw === 'noaa' || raw === 'argo' || raw === 'benchmark' || raw === 'derived_qc' || raw === 'derived_subset') {
    return raw;
  }
  const low = (ds.name || '').toLowerCase();
  if (low.startsWith('qc_')) return 'derived_qc';
  if (low.startsWith('subset_')) return 'derived_subset';
  if (low.includes('synthetic')) return 'benchmark';
  if (low.startsWith('noaa_oisst') || low.startsWith('noaa_ersst')) return 'noaa';
  if (low.includes('argo')) return 'argo';
  return 'local';
}

export function isDatasetDerived(ds?: WorkspaceDataset | null): boolean {
  if (!ds) return false;
  if (ds.isDerived || ds.header?.is_derived) return true;
  const orig = getDatasetOrigin(ds);
  return orig === 'derived_qc' || orig === 'derived_subset';
}

export function getDatasetRole(ds?: WorkspaceDataset | null): DatasetRole {
  if (!ds) return 'other';
  const rawRole = (ds.role || ds.header?.role || '').toLowerCase();
  if (rawRole === 'derived_qc') return 'derived_qc';
  if (rawRole === 'derived_subset') return 'derived_subset';
  if (rawRole === 'argo') return 'argo';
  if (rawRole === 'hindcast') return 'hindcast';
  if (rawRole === 'timeseries') return 'timeseries';
  if (rawRole === 'grid') return 'grid';

  const orig = getDatasetOrigin(ds);
  if (orig === 'derived_qc') return 'derived_qc';
  if (orig === 'derived_subset') return 'derived_subset';

  const k = (ds.header?.kind || ds.kind || '').toLowerCase();
  if (k === 'derived_qc') return 'derived_qc';
  if (k === 'argo') return 'argo';
  if (k === 'hindcast') return 'hindcast';
  if (k === 'timeseries') return 'timeseries';
  if (k === 'grid_4d' || k === 'grid_3d' || k === 'grid_2d' || ds.header?.has_latlon) return 'grid';
  return 'other';
}

export function getDatasetDisplayName(ds?: WorkspaceDataset | null): string {
  if (!ds) return '';
  if (ds.displayLabel && ds.displayLabel !== ds.name) return ds.displayLabel;
  if (ds.header?.display_label) return ds.header.display_label;
  return ds.name;
}

export function getPhysicalVariables(ds?: WorkspaceDataset | null): string[] {
  const vars = ds?.header?.variables || [];
  return vars.map(v => v.name).filter(n => !isFlagVariableName(n));
}

export function isValidHindcastDataset(ds?: WorkspaceDataset | null): boolean {
  if (!ds) return false;
  const role = getDatasetRole(ds);
  if (role === 'derived_qc' || role === 'argo') return false;
  if (ds.header?.flag_only) return false;
  if (role !== 'hindcast' && ds.header?.kind !== 'hindcast') return false;
  const phys = getPhysicalVariables(ds);
  return phys.length >= 2;
}

export interface ScopedDatasetBuckets {
  primary: WorkspaceDataset[];
  derived: WorkspaceDataset[];
  all: WorkspaceDataset[];
}

export function filterDatasetsForScope(datasets: WorkspaceDataset[], scope: DatasetScope): ScopedDatasetBuckets {
  const primary: WorkspaceDataset[] = [];
  const derived: WorkspaceDataset[] = [];

  for (const ds of datasets) {
    const role = getDatasetRole(ds);
    const derivedFlag = isDatasetDerived(ds);
    const hdr = ds.header;

    let ok = false;
    switch (scope) {
      case 'all':
      case 'analysis_schema':
        ok = true;
        break;
      case 'analysis_argo':
        ok = role === 'argo';
        break;
      case 'analysis_extremes':
        ok = role !== 'argo' && role !== 'derived_qc' && !hdr?.flag_only && Boolean(hdr?.has_time || role === 'timeseries');
        break;
      case 'forecast_initial':
        ok = role !== 'argo' && role !== 'derived_qc' && !hdr?.flag_only && !!hdr?.has_latlon
          && hdr.variables.some(v => !isFlagVariableName(v.name) && v.dims.some(dim => /^(time|time_counter|date|t)$/i.test(dim)));
        break;
      case 'forecast_eval':
        ok = isValidHindcastDataset(ds);
        break;
      case 'visual_map':
        ok = role !== 'argo' && role !== 'derived_qc' && !hdr?.flag_only && Boolean(hdr?.has_latlon || role === 'grid' || role === 'hindcast');
        break;
      case 'visual_currents':
        ok = role !== 'argo' && role !== 'derived_qc' && !hdr?.flag_only && Boolean(hdr?.has_currents);
        break;
      case 'visual_section':
        ok = role !== 'argo' && role !== 'derived_qc' && !hdr?.flag_only && Boolean(hdr?.has_depth && hdr?.has_latlon);
        break;
      case 'visual_timeseries':
        ok = role !== 'argo' && role !== 'derived_qc' && !hdr?.flag_only && Boolean(hdr?.has_time || role === 'timeseries');
        break;
    }

    if (!ok) continue;
    if (derivedFlag) derived.push(ds);
    else primary.push(ds);
  }

  // Sort extremes so dedicated timeseries appear ahead of 4D grids
  if (scope === 'analysis_extremes' || scope === 'visual_timeseries') {
    const rank = (d: WorkspaceDataset) => (getDatasetRole(d) === 'timeseries' ? 0 : 1);
    primary.sort((a, b) => rank(a) - rank(b) || b.modifiedAt.localeCompare(a.modifiedAt));
    derived.sort((a, b) => rank(a) - rank(b) || b.modifiedAt.localeCompare(a.modifiedAt));
  }

  return { primary, derived, all: [...primary, ...derived] };
}

export function pickDefaultDatasetForScope(datasets: WorkspaceDataset[], scope: DatasetScope): string {
  const { primary, derived } = filterDatasetsForScope(datasets, scope);
  return primary[0]?.path || derived[0]?.path || '';
}

export function getCompatibleSlots(ds: WorkspaceDataset): ScopedSlot[] {
  const role = getDatasetRole(ds);
  const hdr = ds.header;
  const slots: ScopedSlot[] = ['schema'];
  if (role === 'argo') {
    slots.push('argo');
    return slots;
  }
  if (role === 'derived_qc' || hdr?.flag_only) {
    return slots;
  }
  if (isValidHindcastDataset(ds)) {
    slots.push('forecast');
  }
  if (hdr?.has_latlon || role === 'grid' || role === 'hindcast' || hdr?.has_time || role === 'timeseries') {
    slots.push('visual');
  }
  if (hdr?.has_time || role === 'timeseries') {
    slots.push('extremes');
  }
  return slots;
}

export function getPreferredSlotForDataset(ds: WorkspaceDataset): ScopedSlot {
  const role = getDatasetRole(ds);
  if (role === 'argo') return 'argo';
  if (isValidHindcastDataset(ds)) return 'forecast';
  if (role === 'timeseries') return 'extremes';
  if (role === 'grid') return 'visual';
  return 'schema';
}

export function formatDatasetSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export interface SpatialBoundsLike {
  west?: number;
  south?: number;
  east?: number;
  north?: number;
}

/**
 * Return true when the active study ROI overlaps a rectilinear dataset and strictly
 * narrows its spatial extent by more than 0.5 deg on any edge.
 */
export function doesRoiNarrowDataset(
  roi: [number, number, number, number],
  sb?: SpatialBoundsLike | null,
): boolean {
  if (!sb) return false;
  const w = Number(sb.west);
  const s = Number(sb.south);
  const e = Number(sb.east);
  const n = Number(sb.north);
  if (![w, s, e, n].every(Number.isFinite)) return false;
  if (e - w < 0.5 || n - s < 0.5) return false;
  const [rw, rs, re, rn] = roi;
  const overlaps = Math.min(e, re) > Math.max(w, rw) && Math.min(n, rn) > Math.max(s, rs);
  if (!overlaps) return false;
  return (rw > w + 0.5) || (re < e - 0.5) || (rs > s + 0.5) || (rn < n - 0.5);
}

export function formatBoundsShort(sb?: SpatialBoundsLike | null): string {
  if (!sb) return '';
  const vals = [sb.west, sb.south, sb.east, sb.north].map(v => Number(v));
  if (!vals.every(Number.isFinite)) return '';
  return vals.map(v => Number(v.toFixed(1))).join(', ');
}

/**
 * When multiple datasets share the same display name, return a concise folder + date tag
 * (e.g. "benchmark/run-0412 · 12-22 13:05") so users can tell duplicates apart immediately.
 */
export function getDatasetDisambiguator(ds: WorkspaceDataset, allDatasets: WorkspaceDataset[]): string {
  const label = getDatasetDisplayName(ds);
  const dupCount = allDatasets.filter(d => getDatasetDisplayName(d) === label).length;
  if (dupCount < 2) return '';
  const rawPath = (ds.relativePath || ds.path || '').replace(/\\/g, '/');
  const segs = rawPath.split('/').filter(Boolean);
  const parents = segs.length > 1 ? segs.slice(Math.max(0, segs.length - 3), segs.length - 1).join('/') : '';
  let shortDate = '';
  if (ds.modifiedAt) {
    const dt = new Date(ds.modifiedAt);
    if (!Number.isNaN(dt.getTime())) {
      const mm = String(dt.getMonth() + 1).padStart(2, '0');
      const dd = String(dt.getDate()).padStart(2, '0');
      const hh = String(dt.getHours()).padStart(2, '0');
      const mi = String(dt.getMinutes()).padStart(2, '0');
      shortDate = `${mm}-${dd} ${hh}:${mi}`;
    }
  }
  return [parents, shortDate].filter(Boolean).join(' · ');
}
