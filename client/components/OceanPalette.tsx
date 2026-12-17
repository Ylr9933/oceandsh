import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Compass, Database, FileSpreadsheet, Flame, LineChart, MessageSquare, Radar, Search, ShieldCheck, Waves } from 'lucide-react';
import { focusAgentChat } from '../api/client';
import { DEFAULT_BASINS } from './BasinMap';
import { patchStudio, selectActiveDataset, StudioState } from '../state/studioStore';

interface PaletteItem {
  key: string;
  group: string;
  label: string;
  hint?: string;
  searchText: string;
  icon: any;
  run: () => void;
}

export function OceanPalette({ state, ctx, onClose }: { state: StudioState; ctx: any; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const items = useMemo(() => {
    const all: PaletteItem[] = [
      {
        key: 'lens-atlas',
        group: 'Views',
        label: 'Atlas · Ocean Bathymetry & Workspace',
        hint: 'Atlas',
        searchText: 'atlas map observatory bathymetry datasets',
        icon: Compass,
        run: () => patchStudio({ activeTab: 'observatory' }),
      },
      {
        key: 'lens-fields',
        group: 'Views',
        label: 'Explore · Spatial Maps, Currents & 4D Sections',
        hint: 'Explore',
        searchText: 'explore plots map currents section timeseries 4d',
        icon: LineChart,
        run: () => patchStudio({ activeTab: 'analysis', activeSubLab: 'plots' }),
      },
      {
        key: 'lens-qc',
        group: 'Views',
        label: 'Explore · IOOS QARTOD Quality Screening',
        hint: 'Explore',
        searchText: 'qartod qc quality spike range anomalies',
        icon: ShieldCheck,
        run: () => patchStudio({ activeTab: 'analysis', activeSubLab: 'quality' }),
      },
      {
        key: 'lens-argo',
        group: 'Views',
        label: 'Explore · Argo TEOS-10 Hydrography & T-S',
        hint: 'Explore',
        searchText: 'argo teos10 mld ild blt ohc salinity profile',
        icon: Waves,
        run: () => patchStudio({ activeTab: 'analysis', activeSubLab: 'argo' }),
      },
      {
        key: 'lens-extremes',
        group: 'Views',
        label: 'Explore · Hobday Marine Heatwaves & Hypoxia',
        hint: 'Explore',
        searchText: 'extremes mhw mcs heatwave hypoxia oxygen',
        icon: Flame,
        run: () => patchStudio({ activeTab: 'analysis', activeSubLab: 'extremes' }),
      },
      {
        key: 'lens-skill',
        group: 'Views',
        label: 'Explore · Multi-Model Forecast Skill & Taylor',
        hint: 'Explore',
        searchText: 'skill taylor forecast xihe hycom rmse',
        icon: Radar,
        run: () => patchStudio({ activeTab: 'analysis', activeSubLab: 'evaluate' }),
      },
      {
        key: 'lens-data',
        group: 'Views',
        label: 'Data · CF Schema, cos(lat) Stats & NOAA/Argo Acquisition',
        hint: 'Data',
        searchText: 'data schema variables subset acquire noaa erddap argo',
        icon: Database,
        run: () => patchStudio({ activeTab: 'data' }),
      },
      {
        key: 'lens-brief',
        group: 'Views',
        label: 'Brief · Findings, Scripts, Literature & Replication',
        hint: 'Brief',
        searchText: 'brief report code python matlab oceangraph xihe replication',
        icon: FileSpreadsheet,
        run: () => patchStudio({ activeTab: 'reports' }),
      },
      {
        key: 'agent-focus',
        group: 'Agent',
        label: 'Focus Chat Composer with Active Studio Context',
        hint: 'Chat',
        searchText: 'chat agent focus prompt roi dataset',
        icon: MessageSquare,
        run: () => focusAgentChat(ctx, state.sessionId),
      },
    ];

    for (const ds of state.datasets) {
      const vars = ds.header?.variables?.map(v => v.name).join(' ') || '';
      all.push({
        key: `ds-${ds.path}`,
        group: 'Workspace Datasets',
        label: ds.name,
        hint: ds.header?.summary_badge || ds.kind.toUpperCase(),
        searchText: `${ds.name} ${vars} ${ds.header?.kind || ''}`,
        icon: FileSpreadsheet,
        run: () => {
          void selectActiveDataset(ds.path);
          if (ds.header?.kind === 'argo') patchStudio({ activeTab: 'analysis', activeSubLab: 'argo' });
          else if (ds.header?.kind === 'hindcast') patchStudio({ activeTab: 'analysis', activeSubLab: 'evaluate' });
          else if (ds.header?.kind === 'timeseries') patchStudio({ activeTab: 'analysis', activeSubLab: 'extremes' });
        },
      });
    }

    for (const b of DEFAULT_BASINS) {
      all.push({
        key: `basin-${b.id}`,
        group: 'Ocean Basins',
        label: b.name,
        hint: `[${b.bbox.join(', ')}]`,
        searchText: `${b.name} ${b.description} ${b.bbox.join(' ')}`,
        icon: Compass,
        run: () => patchStudio({ selectedBasinId: b.id, bbox: b.bbox, activeTab: 'observatory' }),
      });
    }

    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    return all
      .filter(it => {
        const hay = `${it.label} ${it.hint || ''} ${it.searchText}`.toLowerCase();
        return terms.every(t => hay.includes(t));
      })
      .slice(0, 40);
  }, [query, state.datasets, state.sessionId, ctx]);

  useEffect(() => {
    if (cursor >= items.length) setCursor(Math.max(0, items.length - 1));
  }, [items.length, cursor]);

  useEffect(() => {
    listRef.current?.querySelector('.oc-palette-item.is-on')?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  function activate(item?: PaletteItem) {
    if (!item) return;
    item.run();
    onClose();
  }

  let lastGroup = '';

  const node = (
    <div className="oc-palette-overlay" onMouseDown={onClose} role="dialog" aria-modal="true" aria-label="Ocean Studio Command Palette">
      <div className="oc-palette" onMouseDown={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 12px', borderBottom: '1px solid var(--oc-border)' }}>
          <Search size={14} style={{ color: 'var(--oc-ink-3)', flexShrink: 0 }} aria-hidden="true" />
          <input
            autoFocus
            className="oc-palette-input"
            style={{ borderBottom: 'none', padding: '11px 0' }}
            placeholder="Jump to a dataset, variable, basin, or analysis lens…"
            value={query}
            onChange={e => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setCursor(c => Math.min(c + 1, Math.max(0, items.length - 1)));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setCursor(c => Math.max(0, c - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                activate(items[cursor]);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
          />
        </div>
        <div className="oc-palette-items" ref={listRef}>
          {items.length === 0 && <div className="oc-select-empty">No matching items</div>}
          {items.map((item, idx) => {
            const Icon = item.icon;
            const showGroup = item.group !== lastGroup;
            lastGroup = item.group;
            return (
              <div key={item.key}>
                {showGroup && <div className="oc-palette-group">{item.group}</div>}
                <div
                  className={`oc-palette-item${idx === cursor ? ' is-on' : ''}`}
                  onMouseMove={() => setCursor(idx)}
                  onClick={() => activate(item)}
                >
                  <Icon size={14} className="oc-palette-ico" />
                  <span className="oc-palette-label">{item.label}</span>
                  {item.hint && <span className="oc-palette-hint">{item.hint}</span>}
                </div>
              </div>
            );
          })}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 12px', borderTop: '1px solid var(--oc-border)', background: 'var(--oc-surface-alt)', fontSize: 11, color: 'var(--oc-ink-3)' }}>
          <span>{items.length} matches</span>
          <span>↑↓ Navigate · ↵ Open · Esc Close</span>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : null;
}
