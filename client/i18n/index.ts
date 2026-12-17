import { useSyncExternalStore } from 'react';
import type { DatasetHeaderInfo } from '../state/studioStore';
import { EN_MESSAGES, type MessageKey } from './en';
import { ZH_MESSAGES } from './zh';

export type Locale = 'zh' | 'en';
export type { MessageKey };

const STORAGE_KEY = 'oceandsh.locale';
const listeners = new Set<() => void>();

function detectInitialLocale(): Locale {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage?.getItem(STORAGE_KEY);
      if (saved === 'zh' || saved === 'en') return saved;
    } catch {
      // Ignore storage access restrictions
    }
    const forced = (window as any).__OCEANDSH_LOCALE__;
    if (forced === 'zh' || forced === 'en') return forced;
  }
  if (typeof navigator !== 'undefined' && navigator.language) {
    return /^en/i.test(navigator.language) ? 'en' : 'zh';
  }
  return 'zh';
}

let currentLocale: Locale = detectInitialLocale();

export function getLocale(): Locale {
  return currentLocale;
}

export function setLocale(next: Locale) {
  if (next === currentLocale) return;
  currentLocale = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage?.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors
    }
  }
  for (const fn of listeners) fn();
}

export function toggleLocale(): Locale {
  const next: Locale = currentLocale === 'zh' ? 'en' : 'zh';
  setLocale(next);
  return next;
}

export function subscribeLocale(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale, getLocale);
}

export function t(
  key: MessageKey,
  vars?: Record<string, string | number>,
  locale: Locale = currentLocale,
): string {
  const dict = locale === 'zh' ? ZH_MESSAGES : EN_MESSAGES;
  let text: string = dict[key] ?? EN_MESSAGES[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

export function formatHeaderBadge(header?: DatasetHeaderInfo | null, fallbackKind?: string, locale: Locale = currentLocale): string {
  if (!header) return (fallbackKind || 'dataset').toUpperCase();
  if (locale === 'en' && header.summary_badge) return header.summary_badge;
  const nVars = header.variable_count ?? header.variables?.length ?? 0;
  const timeDim = Object.entries(header.dimensions || {}).find(([k]) => /^(time|t)$/i.test(k))?.[1] || 0;
  switch (header.kind) {
    case 'argo':
      return header.has_argo_adjusted
        ? t('hdr.argoAdjusted', undefined, locale)
        : t('hdr.argoRealtime', undefined, locale);
    case 'hindcast':
      return t('hdr.hindcast', { n: nVars }, locale);
    case 'grid_4d':
      return t('hdr.grid4d', { n: nVars }, locale);
    case 'grid_3d':
      return t('hdr.grid3d', { n: nVars }, locale);
    case 'grid_2d':
      return t('hdr.grid2d', { n: nVars }, locale);
    case 'timeseries':
      return t('hdr.timeseries', { n: timeDim }, locale);
    case 'unreadable':
      return t('hdr.unreadable', undefined, locale);
    default:
      return t('hdr.dataset', { n: nVars }, locale);
  }
}

export function formatVarCountChip(n: number, locale: Locale = currentLocale): string {
  return n === 1
    ? t('hdr.varCountOne', { n }, locale)
    : t('hdr.varCountMany', { n }, locale);
}
