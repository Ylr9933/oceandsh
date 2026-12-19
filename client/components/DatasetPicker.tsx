import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, FolderOpen } from 'lucide-react';
import { formatHeaderBadge, type MessageKey, t, useLocale } from '../i18n';
import type { WorkspaceDataset } from '../state/studioStore';
import {
  type DatasetOrigin,
  type DatasetRole,
  type DatasetScope,
  filterDatasetsForScope,
  formatDatasetSize,
  getDatasetDisplayName,
  getDatasetOrigin,
  getDatasetRole,
  getPhysicalVariables,
} from '../utils/datasetCatalog';

function getOriginLabelKey(origin: DatasetOrigin): MessageKey {
  switch (origin) {
    case 'noaa': return 'ds.origin.noaa';
    case 'argo': return 'ds.origin.argo';
    case 'benchmark': return 'ds.origin.benchmark';
    case 'derived_qc': return 'ds.origin.derivedQc';
    case 'derived_subset': return 'ds.origin.derivedSubset';
    default: return 'ds.origin.local';
  }
}

function getOriginPillClass(origin: DatasetOrigin): string {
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

function getRoleDotClass(role: DatasetRole): string {
  if (role === 'argo') return 'is-argo';
  if (role === 'hindcast') return 'is-hindcast';
  if (role === 'timeseries') return 'is-series';
  if (role === 'derived_qc' || role === 'derived_subset') return 'is-derived';
  return '';
}

export interface DatasetPickerProps {
  label?: string;
  scope: DatasetScope;
  datasets: WorkspaceDataset[];
  selectedPath: string;
  onSelect: (path: string) => void;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  compact?: boolean;
}

export function DatasetPicker({
  label,
  scope,
  datasets,
  selectedPath,
  onSelect,
  emptyActionLabel,
  onEmptyAction,
  compact = false,
}: DatasetPickerProps) {
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [showDerived, setShowDerived] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const { primary, derived, all } = filterDatasetsForScope(datasets, scope);
  const selected = all.find(d => d.path === selectedPath) || null;
  const selectedIsDerived = selected ? derived.some(d => d.path === selected.path) : false;

  useEffect(() => {
    if (selectedIsDerived && !showDerived) setShowDerived(true);
  }, [selectedIsDerived]);

  useEffect(() => {
    if (!open) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    const onMouseDown = (ev: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, [open]);

  const roleForSelected = selected ? getDatasetRole(selected) : 'other';
  const originForSelected = selected ? getDatasetOrigin(selected) : 'local';
  const displayName = selected ? getDatasetDisplayName(selected) : t('ds.picker.noneSelected', undefined, locale);
  const previewVars = selected ? (scope === 'analysis_schema' ? (selected.header?.variables || []).map(v => v.name) : getPhysicalVariables(selected)) : [];

  function renderOptionRow(ds: WorkspaceDataset) {
    const active = ds.path === selectedPath;
    const role = getDatasetRole(ds);
    const origin = getDatasetOrigin(ds);
    const vars = scope === 'analysis_schema'
      ? (ds.header?.variables || []).map(v => v.name)
      : getPhysicalVariables(ds);
    return (
      <button
        key={ds.path}
        type="button"
        className={`oc-picker-item ${active ? 'is-on' : ''}`}
        onClick={() => {
          onSelect(ds.path);
          setOpen(false);
        }}
        title={ds.relativePath || ds.path}
      >
        <div className="oc-picker-item-top">
          <span className="oc-picker-item-name">
            <span className={`oc-ds-dot ${getRoleDotClass(role)}`} />
            <span className="ocean-mono">{getDatasetDisplayName(ds)}</span>
          </span>
          <span className="oc-picker-item-size">{formatDatasetSize(ds.bytes)}</span>
        </div>
        <div className="oc-picker-item-meta">
          <span className={getOriginPillClass(origin)}>{t(getOriginLabelKey(origin), undefined, locale)}</span>
          <span className="oc-picker-badge">{formatHeaderBadge(ds.header, ds.kind, locale)}</span>
          {vars.slice(0, 3).map(v => (
            <span key={v} className="oc-var-tag ocean-mono">{v}</span>
          ))}
          {vars.length > 3 && <span className="ocean-muted" style={{ fontSize: 10 }}>+{vars.length - 3}</span>}
        </div>
      </button>
    );
  }

  return (
    <div className={`oc-picker ${compact ? 'is-compact' : ''}`} ref={rootRef}>
      {label && <div className="oc-picker-label">{label}</div>}
      <button
        type="button"
        className={`oc-picker-trigger ${open ? 'is-open' : ''} ${all.length === 0 ? 'is-empty' : ''}`}
        aria-expanded={open}
        onClick={() => {
          if (all.length === 0 && onEmptyAction) {
            onEmptyAction();
            return;
          }
          setOpen(v => !v);
        }}
      >
        <div className="oc-picker-trigger-main">
          {selected ? (
            <>
              <span className={`oc-ds-dot ${getRoleDotClass(roleForSelected)}`} />
              <span className={getOriginPillClass(originForSelected)}>{t(getOriginLabelKey(originForSelected), undefined, locale)}</span>
              <span className="oc-picker-name ocean-mono">{displayName}</span>
              {previewVars.length > 0 && (
                <span className="oc-picker-vars ocean-mono">
                  {previewVars.slice(0, 2).join(', ')}{previewVars.length > 2 ? ` +${previewVars.length - 2}` : ''}
                </span>
              )}
            </>
          ) : (
            <>
              <FolderOpen size={13} style={{ color: 'var(--oc-ink-3)', flexShrink: 0 }} />
              <span className="oc-picker-placeholder">
                {all.length === 0 ? t('ds.picker.noMatch', undefined, locale) : t('ds.picker.noneSelected', undefined, locale)}
              </span>
            </>
          )}
        </div>
        <div className="oc-picker-trigger-right">
          <span className="oc-picker-count">{all.length}</span>
          {all.length === 0 && emptyActionLabel ? (
            <span className="oc-picker-cta">{emptyActionLabel}</span>
          ) : (
            <ChevronDown size={13} className={`oc-picker-chev ${open ? 'is-open' : ''}`} />
          )}
        </div>
      </button>

      {open && all.length > 0 && (
        <div className="oc-picker-panel" role="listbox" aria-label={label || t('ds.picker.label', undefined, locale)}>
          {primary.length > 0 && (
            <div className="oc-picker-section">
              <div className="oc-picker-sec-head">
                <span>{t('ds.picker.coreGroup', undefined, locale)}</span>
                <span>{primary.length}</span>
              </div>
              <div className="oc-picker-list">
                {primary.map(renderOptionRow)}
              </div>
            </div>
          )}

          {derived.length > 0 && (
            <div className="oc-picker-section">
              <button
                type="button"
                className="oc-picker-derived-toggle"
                aria-expanded={showDerived}
                onClick={() => setShowDerived(v => !v)}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <ChevronRight size={12} className={`oc-picker-chev-r ${showDerived ? 'is-open' : ''}`} />
                  {t('ds.picker.derivedGroup', undefined, locale)}
                </span>
                <span>{derived.length}</span>
              </button>
              {showDerived && (
                <div className="oc-picker-list" style={{ marginTop: 4 }}>
                  {derived.map(renderOptionRow)}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
