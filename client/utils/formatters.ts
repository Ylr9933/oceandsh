import { createElement, type ReactNode } from 'react';
import { getLocale, type Locale, type MessageKey, t } from '../i18n';

export function formatGeometry(geo?: string | null, locale: Locale = getLocale()): string {
  switch (geo) {
    case 'rectilinear_1d':
    case 'curvilinear_2d':
    case 'profile_collection':
    case 'timeseries_1d':
      return t(`fmt.geo.${geo}` as MessageKey, undefined, locale);
    default:
      return geo ? geo.replaceAll('_', ' ') : t('fmt.geo.default', undefined, locale);
  }
}

export function formatVerticalKind(kind?: string | null, locale: Locale = getLocale()): string {
  switch (kind) {
    case 'z_depth':
    case 'pressure_dbar':
    case 'sigma_terrain_following':
    case 'surface_or_unknown':
      return t(`fmt.vert.${kind}` as MessageKey, undefined, locale);
    default:
      return kind ? kind.replaceAll('_', ' ') : t('fmt.vert.default', undefined, locale);
  }
}

export function formatCalendar(cal?: string | null, locale: Locale = getLocale()): string {
  if (!cal || cal === 'standard' || cal === 'proleptic_gregorian' || cal === 'gregorian') {
    return t('fmt.cal.gregorian', undefined, locale);
  }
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

export function formatQartodCheck(key: string, locale: Locale = getLocale()): string {
  switch (key) {
    case 'missing':
    case 'gross_range':
    case 'climatology_outlier':
    case 'spike':
    case 'flatline':
    case 'density_inversions':
      return t(`fmt.qc.${key}` as MessageKey, undefined, locale);
    default:
      return key.replaceAll('_', ' ');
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

export function formatToolTitle(
  toolName: string,
  action?: string,
  summary?: Record<string, any>,
  locale: Locale = getLocale(),
): string {
  const key = `fmt.tool.${toolName}` as MessageKey;
  const translated = t(key, undefined, locale);
  const base = translated !== key ? translated : (action || toolName.replace(/^ocean_/, '').replaceAll('_', ' '));
  if (toolName === 'ocean_plot' && summary) {
    const kKey = `fmt.plotKind.${summary.kind}` as MessageKey;
    const kVal = t(kKey, undefined, locale);
    const kLabel = kVal !== kKey ? kVal : base;
    const subj = summary.kind === 'currents' && summary.bg_var ? `${summary.bg_var} + currents` : summary.variable;
    return subj ? `${kLabel} — ${subj}` : kLabel;
  }
  if (summary?.variable) return `${base} — ${summary.variable}`;
  return base;
}

export function formatSummaryChips(
  action: string,
  s: Record<string, any> = {},
  locale: Locale = getLocale(),
): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  if (action === 'inspect') {
    if (s.file) out.push({ label: t('fmt.chip.dataset', undefined, locale), value: String(s.file) });
    if (s.grid_geometry) out.push({ label: t('fmt.chip.grid', undefined, locale), value: formatGeometry(s.grid_geometry, locale) });
    if (s.vertical_kind) out.push({ label: t('fmt.chip.vertical', undefined, locale), value: formatVerticalKind(s.vertical_kind, locale) });
    if (s.variable_count !== undefined) out.push({ label: t('fmt.chip.vars', undefined, locale), value: String(s.variable_count) });
    return out;
  }
  if (action === 'quality') {
    if (s.variable) out.push({ label: t('fmt.chip.variable', undefined, locale), value: String(s.variable) });
    if (s.pass_pct !== undefined) out.push({ label: t('fmt.chip.pass', undefined, locale), value: `${s.pass_pct}%` });
    if (s.fail_count !== undefined) out.push({ label: t('fmt.chip.fail', undefined, locale), value: String(s.fail_count) });
    if (s.missing_count !== undefined) out.push({ label: t('fmt.chip.missing', undefined, locale), value: String(s.missing_count) });
    return out;
  }
  if (action === 'summary') {
    if (s.variable) out.push({ label: t('fmt.chip.variable', undefined, locale), value: String(s.variable) });
    if (s.mean !== undefined) out.push({ label: t('fmt.chip.mean', undefined, locale), value: `${Number(s.mean).toFixed(2)} ${formatUnits(s.units)}`.trim() });
    if (s.weight_mode) out.push({ label: t('fmt.chip.weight', undefined, locale), value: String(s.weight_mode) });
    if (s.missing_cells !== undefined) out.push({ label: t('fmt.chip.missing', undefined, locale), value: String(s.missing_cells) });
    return out;
  }
  if (action === 'argo') {
    if (s.mld_m !== undefined) out.push({ label: 'MLD', value: `${s.mld_lower_bound ? '≥' : ''}${s.mld_m} m` });
    if (s.blt_m != null) out.push({ label: 'BLT', value: `${s.blt_m} m` });
    if (s.valid_levels !== undefined) out.push({ label: t('fmt.chip.levels', undefined, locale), value: String(s.valid_levels) });
    return out;
  }
  if (action === 'events') {
    if (s.event_count !== undefined) out.push({ label: t('fmt.chip.events', undefined, locale), value: String(s.event_count) });
    if (s.max_intensity_c !== undefined) out.push({ label: t('fmt.chip.peakAnomaly', undefined, locale), value: `+${s.max_intensity_c} °C` });
    if (s.baseline_years !== undefined) out.push({ label: t('fmt.chip.baseline', undefined, locale), value: `${s.baseline_years} ${t('fmt.chip.yr', undefined, locale)}` });
    return out;
  }
  if (action === 'evaluate') {
    if (s.best_rmse_model) out.push({ label: t('fmt.chip.topModel', undefined, locale), value: String(s.best_rmse_model) });
    if (s.n_models !== undefined) out.push({ label: t('fmt.chip.models', undefined, locale), value: String(s.n_models) });
    return out;
  }
  if (action === 'plot') {
    if (s.variable) out.push({ label: t('fmt.chip.variable', undefined, locale), value: String(s.variable) });
    if (s.kind) out.push({ label: t('fmt.chip.view', undefined, locale), value: String(s.kind) });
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
