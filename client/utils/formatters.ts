import { createElement, type ReactNode } from 'react';

export function formatGeometry(geo?: string | null): string {
  switch (geo) {
    case 'rectilinear_1d': return 'Regular Lat–Lon Grid';
    case 'curvilinear_2d': return 'Curvilinear Grid';
    case 'profile_collection': return 'Vertical Profiles';
    case 'timeseries_1d': return '1D Time Series';
    default: return geo ? geo.replaceAll('_', ' ') : 'Structured Dataset';
  }
}

export function formatVerticalKind(kind?: string | null): string {
  switch (kind) {
    case 'z_depth': return 'Depth (m)';
    case 'pressure_dbar': return 'Pressure (dbar)';
    case 'sigma_terrain_following': return 'Sigma (Terrain)';
    case 'surface_or_unknown': return 'Surface (2D)';
    default: return kind ? kind.replaceAll('_', ' ') : 'Surface';
  }
}

export function formatCalendar(cal?: string | null): string {
  if (!cal || cal === 'standard' || cal === 'proleptic_gregorian' || cal === 'gregorian') return 'Standard Gregorian';
  return cal.replaceAll('_', ' ');
}

export function formatUnits(units?: string | null): string {
  if (!units) return '';
  const u = String(units).trim();
  const low = u.toLowerCase();
  if (low === 'degree_c' || low === 'degc' || low === 'degrees_c') return '°C';
  if (low === 'm s-1' || low === 'm/s') return 'm s⁻¹';
  if (low === 'mg l-1' || low === 'mg/l') return 'mg L⁻¹';
  if (low === 'psu') return 'PSU';
  return u;
}

export function formatQartodCheck(key: string): string {
  switch (key) {
    case 'missing': return 'Missing';
    case 'gross_range': return 'Gross Range';
    case 'climatology_outlier': return 'Regional Outlier';
    case 'spike': return 'Spike';
    case 'flatline': return 'Flatline';
    case 'density_inversions': return 'Density Inversion';
    default: return key.replaceAll('_', ' ');
  }
}

export function getDefaultQartodBounds(varName: string, units?: string | null): [string, string] {
  const low = (varName || '').toLowerCase();
  if (units?.trim().toLowerCase() === 'k' && (low.includes('sst') || low.includes('temp'))) {
    return ['270.65', '313.15'];
  }
  if (low.includes('sst') || low.includes('temp') || low.includes('thetao')) return ['-2.5', '40.0'];
  if (low.includes('sss') || low.includes('sal') || low.includes('psal') || low === 'so') return ['0.0', '45.0'];
  if (low.includes('ssh') || low.includes('zos') || low.includes('sla') || low.includes('adt')) return ['-4.0', '4.0'];
  if (low === 'u' || low === 'v' || low === 'uo' || low === 'vo' || low.includes('vel')) return ['-5.0', '5.0'];
  if (low === 'o2' || low.includes('oxy')) return ['0.0', '18.0'];
  if (low.includes('chl')) return ['0.0', '100.0'];
  return ['-100', '100'];
}

const TOOL_DISPLAY_TITLES: Record<string, string> = {
  ocean_health: 'Scientific Environment Check',
  ocean_catalog: 'Ocean Catalog & Baselines',
  ocean_sample: 'South China Sea Reference Suite',
  ocean_download: 'NOAA Satellite Data Download',
  ocean_erddap_search: 'ERDDAP Catalog Search',
  ocean_float: 'Argo Float Profile Retrieval',
  ocean_float_search: 'Argo Basin Float Discovery',
  ocean_inspect: 'CF Metadata Inspection',
  ocean_subset: 'Geographic & Time Subset',
  ocean_summary: 'Area-Weighted Statistics',
  ocean_quality: 'QARTOD Quality Screening',
  ocean_plot: 'Oceanographic Visualization',
  ocean_argo: 'Argo TEOS-10 Hydrography',
  ocean_events: 'Marine Extremes Detection',
  ocean_evaluate: 'Forecast Skill & Taylor Diagram',
  ocean_code: 'Reproducible Code Script',
  ocean_reproduce: 'Experiment Replication Check',
  ocean_report: 'Research Brief Compilation',
  ocean_graph: 'OceanGraph Knowledge & XiHe',
  ocean_studio_focus: 'Ocean Studio Canvas Sync',
};

export function formatToolTitle(toolName: string, action?: string, summary?: Record<string, any>): string {
  const base = TOOL_DISPLAY_TITLES[toolName] || action || toolName.replace(/^ocean_/, '').replaceAll('_', ' ');
  if (toolName === 'ocean_plot' && summary) {
    const kindLabels: Record<string, string> = {
      map: 'Spatial Ocean Map',
      currents: 'Surface Currents',
      section: 'Vertical Cross-Section',
      timeseries: 'Ocean Time Series',
    };
    const kLabel = kindLabels[summary.kind] || base;
    const subj = summary.kind === 'currents' && summary.bg_var ? `${summary.bg_var} + currents` : summary.variable;
    return subj ? `${kLabel} — ${subj}` : kLabel;
  }
  if (summary?.variable) return `${base} — ${summary.variable}`;
  return base;
}

export function formatSummaryChips(action: string, s: Record<string, any> = {}): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  if (action === 'inspect') {
    if (s.file) out.push({ label: 'Dataset', value: String(s.file) });
    if (s.grid_geometry) out.push({ label: 'Grid', value: formatGeometry(s.grid_geometry) });
    if (s.vertical_kind) out.push({ label: 'Vertical', value: formatVerticalKind(s.vertical_kind) });
    if (s.variable_count !== undefined) out.push({ label: 'Vars', value: String(s.variable_count) });
    return out;
  }
  if (action === 'quality') {
    if (s.variable) out.push({ label: 'Variable', value: String(s.variable) });
    if (s.pass_pct !== undefined) out.push({ label: 'Pass', value: `${s.pass_pct}%` });
    if (s.fail_count !== undefined) out.push({ label: 'Fail', value: String(s.fail_count) });
    if (s.missing_count !== undefined) out.push({ label: 'Missing', value: String(s.missing_count) });
    return out;
  }
  if (action === 'summary') {
    if (s.variable) out.push({ label: 'Variable', value: String(s.variable) });
    if (s.mean !== undefined) out.push({ label: 'Mean', value: `${Number(s.mean).toFixed(2)} ${formatUnits(s.units)}`.trim() });
    if (s.weight_mode) out.push({ label: 'Weight', value: String(s.weight_mode) });
    if (s.missing_cells !== undefined) out.push({ label: 'Missing', value: String(s.missing_cells) });
    return out;
  }
  if (action === 'argo') {
    if (s.mld_m !== undefined) out.push({ label: 'MLD', value: `${s.mld_m} m` });
    if (s.blt_m !== undefined) out.push({ label: 'BLT', value: `${s.blt_m} m` });
    if (s.valid_levels !== undefined) out.push({ label: 'Levels', value: String(s.valid_levels) });
    return out;
  }
  if (action === 'events') {
    if (s.event_count !== undefined) out.push({ label: 'Events', value: String(s.event_count) });
    if (s.max_intensity_c !== undefined) out.push({ label: 'Peak Anomaly', value: `+${s.max_intensity_c} °C` });
    if (s.baseline_years !== undefined) out.push({ label: 'Baseline', value: `${s.baseline_years} yr` });
    return out;
  }
  if (action === 'evaluate') {
    if (s.best_rmse_model) out.push({ label: 'Top Model', value: String(s.best_rmse_model) });
    if (s.n_models !== undefined) out.push({ label: 'Models', value: String(s.n_models) });
    return out;
  }
  if (action === 'plot') {
    if (s.variable) out.push({ label: 'Variable', value: String(s.variable) });
    if (s.kind) out.push({ label: 'View', value: String(s.kind) });
    return out;
  }
  for (const [k, v] of Object.entries(s)) {
    if (out.length >= 4) break;
    if (typeof v !== 'object' && v !== null && String(v).length < 38 && !String(k).includes('path') && !String(k).includes('_png') && !String(k).includes('_pdf')) {
      out.push({ label: k.replaceAll('_', ' '), value: String(v) });
    }
  }
  return out;
}

const PY_KW = new Set(['import', 'from', 'as', 'def', 'return', 'if', 'else', 'elif', 'for', 'in', 'with', 'try', 'except', 'True', 'False', 'None', 'and', 'or', 'not']);
const MAT_KW = new Set(['function', 'end', 'if', 'else', 'elseif', 'for', 'while', 'return', 'nan']);

export function highlightCodeLines(code: string, lang: 'python' | 'matlab'): ReactNode[] {
  const kws = lang === 'python' ? PY_KW : MAT_KW;
  const commentChar = lang === 'python' ? '#' : '%';
  return code.split(/\r?\n/).map((line, i) => {
    const trimmed = line.trimStart();
    if (trimmed.startsWith(commentChar)) {
      return createElement('div', { key: i, className: 'oc-tok-cmt' }, line || ' ');
    }
    const parts = line.split(/(\s+|r?"[^"]*"|'[^']*'|[(),.[\]=:]+)/);
    return createElement(
      'div',
      { key: i },
      parts.map((tok, j) => {
        if (!tok) return null;
        if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('r"')) {
          return createElement('span', { key: j, className: 'oc-tok-str' }, tok);
        }
        if (kws.has(tok)) {
          return createElement('span', { key: j, className: 'oc-tok-kw' }, tok);
        }
        if (/^\d+(\.\d+)?$/.test(tok)) {
          return createElement('span', { key: j, className: 'oc-tok-num' }, tok);
        }
        return createElement('span', { key: j }, tok);
      }),
    );
  });
}
