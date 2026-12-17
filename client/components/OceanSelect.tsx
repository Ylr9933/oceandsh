import { Fragment, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';
import { t, useLocale } from '../i18n';

export interface OceanSelectOption {
  value: string;
  label: string;
  meta?: string;
  badge?: string;
  badgeTone?: 'accent' | 'ok' | 'warn' | 'muted';
  group?: string;
  disabled?: boolean;
  reason?: string;
}

interface OceanSelectProps {
  id?: string;
  value: string;
  options: OceanSelectOption[];
  onValueChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  searchable?: boolean;
  disabled?: boolean;
  compact?: boolean;
  title?: string;
  'aria-label': string;
}

function matchOptions(options: OceanSelectOption[], query: string): OceanSelectOption[] {
  const q = query.trim().normalize('NFKC').toLocaleLowerCase();
  if (!q) return options;
  return options.filter(opt =>
    `${opt.label} ${opt.meta || ''} ${opt.badge || ''}`.normalize('NFKC').toLocaleLowerCase().includes(q),
  );
}

export function OceanSelect({
  id: explicitId,
  value,
  options,
  onValueChange,
  placeholder,
  searchPlaceholder,
  searchable,
  disabled,
  compact,
  title,
  'aria-label': ariaLabel,
}: OceanSelectProps) {
  const locale = useLocale();
  const resolvedPlaceholder = placeholder ?? t('select.placeholder', undefined, locale);
  const resolvedSearchPlaceholder = searchPlaceholder ?? t('select.searchPlaceholder', undefined, locale);
  const autoId = useId();
  const listId = explicitId ? `${explicitId}-listbox` : `${autoId}-listbox`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const portalRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const [position, setPosition] = useState({ left: 0, top: 0, width: 220, maxHeight: 300 });

  const enableSearch = searchable ?? options.length > 6;
  const visible = useMemo(
    () => (open && enableSearch ? matchOptions(options, query) : options),
    [open, enableSearch, options, query],
  );
  const enabledIndices = useMemo(
    () => visible.map((o, i) => (o.disabled ? -1 : i)).filter(i => i >= 0),
    [visible],
  );
  const selected = options.find(o => o.value === value);
  const groups = useMemo(() => new Set(visible.map(o => o.group).filter(Boolean)), [visible]);
  const activeId = open && visible[active] ? `${listId}-${active}` : undefined;

  function openMenu(initialIndex?: number) {
    if (disabled || options.length === 0) return;
    setQuery('');
    const idx = initialIndex !== undefined
      ? initialIndex
      : selected && !selected.disabled
        ? options.indexOf(selected)
        : enabledIndices[0] ?? 0;
    setActive(idx);
    setOpen(true);
  }

  function closeAndRestoreFocus() {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  function choose(idx: number) {
    const opt = visible[idx];
    if (!opt || opt.disabled) return;
    closeAndRestoreFocus();
    if (opt.value !== value) onValueChange(opt.value);
  }

  function moveActive(delta: number) {
    if (!enabledIndices.length) return;
    const pos = enabledIndices.indexOf(active);
    const nextPos = pos === -1
      ? (delta > 0 ? 0 : enabledIndices.length - 1)
      : Math.max(0, Math.min(enabledIndices.length - 1, pos + delta));
    setActive(enabledIndices[nextPos]);
  }

  function onTriggerKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) openMenu();
      else moveActive(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (open) choose(active);
      else openMenu();
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  }

  function onSearchKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      moveActive(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(active);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeAndRestoreFocus();
    } else if (e.key === 'Tab') {
      closeAndRestoreFocus();
    }
  }

  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      if (!triggerRef.current || !menuRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const edge = 10;
      const gap = 5;
      const below = window.innerHeight - rect.bottom - gap - edge;
      const above = rect.top - gap - edge;
      const flipAbove = below < Math.min(menuRef.current.scrollHeight, 220) && above > below;
      const maxHeight = Math.max(96, Math.min(320, flipAbove ? above : below));
      const width = Math.min(Math.max(rect.width, enableSearch ? 260 : 210), window.innerWidth - edge * 2);
      const height = Math.min(menuRef.current.scrollHeight, maxHeight);
      const left = Math.max(edge, Math.min(rect.left, window.innerWidth - width - edge));
      const top = flipAbove ? Math.max(edge, rect.top - gap - height) : rect.bottom + gap;
      setPosition({ left, top, width, maxHeight });
    }
    function handleOutside(ev: Event) {
      const target = ev.target as Node;
      if (!triggerRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
    }
    function handleScroll(ev: Event) {
      const target = ev.target as Node;
      if (menuRef.current?.contains(target)) return;
      if (ev.target === document || ev.target === window || (target instanceof Element && target.contains(triggerRef.current))) {
        setOpen(false);
      }
    }
    place();
    document.addEventListener('pointerdown', handleOutside, true);
    document.addEventListener('focusin', handleOutside, true);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      document.removeEventListener('pointerdown', handleOutside, true);
      document.removeEventListener('focusin', handleOutside, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open, enableSearch, visible.length]);

  useLayoutEffect(() => {
    if (open && enableSearch) {
      searchRef.current?.focus({ preventScroll: true });
    }
  }, [open, enableSearch]);

  useLayoutEffect(() => {
    if (activeId) {
      document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeId, query]);

  return (
    <>
      <button
        id={explicitId}
        ref={triggerRef}
        type="button"
        role="combobox"
        className={`oc-select${compact ? ' is-compact' : ''}`}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={enableSearch ? undefined : activeId}
        disabled={disabled || options.length === 0}
        title={title || selected?.label || resolvedPlaceholder}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onTriggerKeyDown}
      >
        <span className="oc-select-val">
          <span className="oc-select-label">{selected?.label || resolvedPlaceholder}</span>
          {selected?.badge && (
            <span className={`oc-select-badge tone-${selected.badgeTone || 'muted'}`}>{selected.badge}</span>
          )}
        </span>
        <ChevronDown size={14} className="oc-select-chev" aria-hidden="true" />
      </button>

      {open && typeof document !== 'undefined' && createPortal(
        <div ref={portalRef} className="oc-select-portal">
          <div
            ref={menuRef}
            className={`oc-select-menu${enableSearch ? ' is-searchable' : ''}`}
            style={{ left: position.left, top: position.top, width: position.width, maxHeight: position.maxHeight }}
          >
            {enableSearch && (
              <div className="oc-select-search">
                <Search size={13} aria-hidden="true" />
                <input
                  ref={searchRef}
                  type="text"
                  aria-label={resolvedSearchPlaceholder}
                  placeholder={resolvedSearchPlaceholder}
                  aria-autocomplete="list"
                  aria-controls={listId}
                  aria-activedescendant={activeId}
                  value={query}
                  onKeyDown={onSearchKeyDown}
                  onChange={e => {
                    const next = e.target.value;
                    setQuery(next);
                    const filtered = matchOptions(options, next);
                    setActive(filtered.findIndex(o => !o.disabled));
                  }}
                />
              </div>
            )}
            <div id={listId} className="oc-select-options" role="listbox" aria-label={ariaLabel}>
              {visible.map((opt, idx) => {
                const isSelected = opt.value === value;
                const showGroup = groups.size > 1 && opt.group && opt.group !== visible[idx - 1]?.group;
                return (
                  <Fragment key={opt.value}>
                    {showGroup && <div className="oc-select-group">{opt.group}</div>}
                    <div
                      id={`${listId}-${idx}`}
                      role="option"
                      aria-selected={isSelected}
                      aria-disabled={opt.disabled || undefined}
                      className={`oc-select-option${idx === active ? ' is-active' : ''}${opt.disabled ? ' is-disabled' : ''}`}
                      onPointerMove={() => { if (!opt.disabled) setActive(idx); }}
                      onMouseDown={e => e.preventDefault()}
                      onClick={() => choose(idx)}
                    >
                      <div className="oc-select-opt-main">
                        <div className="oc-select-opt-top">
                          <span className="oc-select-opt-title">{opt.label}</span>
                          {opt.badge && (
                            <span className={`oc-select-badge tone-${opt.badgeTone || 'muted'}`}>{opt.badge}</span>
                          )}
                        </div>
                        {(opt.meta || opt.reason) && (
                          <div className="oc-select-opt-meta">
                            {opt.reason || opt.meta}
                          </div>
                        )}
                      </div>
                      {isSelected && <Check size={14} className="oc-select-check" aria-hidden="true" />}
                    </div>
                  </Fragment>
                );
              })}
              {visible.length === 0 && (
                <div className="oc-select-empty" role="status">{t('select.empty', undefined, locale)}</div>
              )}
            </div>
          </div>
        </div>,
        triggerRef.current?.closest('dialog') || document.body,
      )}
    </>
  );
}
