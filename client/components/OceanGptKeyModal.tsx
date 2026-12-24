import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Eye, EyeOff, KeyRound, Sparkles, X } from 'lucide-react';
import { oceanApi } from '../api/client';
import { t, useLocale } from '../i18n';
import { refreshStatusAndCatalog, showToast } from '../state/studioStore';

export interface OceanGptPublicConfig {
  mode: 'oceangpt' | 'byok';
  configured: boolean;
  source: 'env' | 'file' | 'none';
  keyPreview: string;
  apiBase: string;
  forecastEndpoint: string;
  forecastBackendReady: boolean;
}

export function OceanGptKeyModal({
  config,
  onClose,
}: {
  config?: OceanGptPublicConfig | null;
  onClose: () => void;
}) {
  const locale = useLocale();
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [apiBase, setApiBase] = useState(config?.apiBase || 'https://api.oceangpt.org/v1');
  const [forecastEndpoint, setForecastEndpoint] = useState(config?.forecastEndpoint || '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function handleSave() {
    setErr('');
    if (!apiKey.trim() && !config?.configured) {
      setErr(t('ogpt.errEmptyKey', undefined, locale));
      return;
    }
    setSaving(true);
    try {
      await oceanApi('config', {
        body: {
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          apiBase: apiBase.trim(),
          forecastEndpoint: forecastEndpoint.trim(),
        },
      });
      await refreshStatusAndCatalog();
      showToast(t('ogpt.toastSaved', undefined, locale));
      onClose();
    } catch (e: any) {
      setErr(e?.message || 'Failed to save OceanGPT configuration.');
    } finally {
      setSaving(false);
    }
  }

  async function handleClear() {
    setErr('');
    setSaving(true);
    try {
      await oceanApi('config', { body: { clear: true } });
      await refreshStatusAndCatalog();
      showToast(t('ogpt.toastCleared', undefined, locale));
      onClose();
    } catch (e: any) {
      setErr(e?.message || 'Failed to clear OceanGPT key.');
    } finally {
      setSaving(false);
    }
  }

  const isPro = Boolean(config?.configured);

  const node = (
    <div className="oc-palette-overlay" onMouseDown={onClose} role="dialog" aria-modal="true" aria-label={t('ogpt.modalTitle', undefined, locale)}>
      <div className="oc-key-modal" onMouseDown={e => e.stopPropagation()}>
        <div className="oc-key-head">
          <div className="ocean-card-title">
            <KeyRound size={15} />
            <span className="oc-heading-mark">{t('ogpt.modalTitle', undefined, locale)}</span>
          </div>
          <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-ghost" onClick={onClose} aria-label={t('live.close', undefined, locale)}>
            <X size={14} />
          </button>
        </div>

        <div className="oc-key-body">
          <div className="oc-key-status-bar">
            <span className={`ocean-pill ${isPro ? 'ocean-pill-ok' : 'ocean-pill-sun'}`}>
              <Sparkles size={11} /> {t(isPro ? 'ogpt.modeKey' : 'ogpt.modeByok', undefined, locale)}
            </span>
            {isPro && config?.keyPreview && (
              <span className="ocean-mono ocean-muted" style={{ fontSize: 11 }}>
                {config.keyPreview} ({config.source === 'env' ? 'ENV' : '~/.oceangpt'})
              </span>
            )}
          </div>

          <p className="ocean-muted" style={{ margin: 0, fontSize: 12 }}>
            {t('ogpt.modalDesc', undefined, locale)}
          </p>

          <div className="oc-tier-grid">
            <div className={`oc-tier-card ${!isPro ? 'is-active' : ''}`}>
              <div className="oc-tier-title">
                <strong>{t('ogpt.tierFreeTitle', undefined, locale)}</strong>
                <span className="ocean-pill ocean-pill-ok" style={{ height: 19, fontSize: 10 }}>{t('ogpt.tierFreeBadge', undefined, locale)}</span>
              </div>
              <ul>
                <li><Check size={11} /> {t('ogpt.featDshModel', undefined, locale)}</li>
                <li><Check size={11} /> {t('ogpt.featLocalAnalysis', undefined, locale)}</li>
                <li><Check size={11} /> {t('ogpt.featLocalPlot', undefined, locale)}</li>
                <li><Check size={11} /> {t('ogpt.featPublicData', undefined, locale)}</li>
              </ul>
            </div>

            <div className={`oc-tier-card ${isPro ? 'is-active' : ''}`}>
              <div className="oc-tier-title">
                <strong>{t('ogpt.tierKeyTitle', undefined, locale)}</strong>
                <span className="ocean-pill ocean-pill-accent" style={{ height: 19, fontSize: 10 }}>{t('ogpt.tierKeyBadge', undefined, locale)}</span>
              </div>
              <ul>
                <li><Check size={11} /> {t('ogpt.featAllFree', undefined, locale)}</li>
                <li><Check size={11} /> {t('ogpt.featCloudModel', undefined, locale)}</li>
                <li><Check size={11} /> {t('ogpt.featProData', undefined, locale)}</li>
                <li><Check size={11} /> {t('ogpt.featXiheForecast', undefined, locale)}</li>
              </ul>
            </div>
          </div>

          {!config?.forecastBackendReady && (
            <div className="ocean-warning-box" style={{ fontSize: 11.5 }}>
              {t('ogpt.forecastPendingNote', undefined, locale)}
            </div>
          )}

          <div className="ocean-field">
            <label>{t('ogpt.keyInputLabel', undefined, locale)}</label>
            <div className="oc-key-input-row">
              <input
                type={showKey ? 'text' : 'password'}
                className="ocean-input ocean-mono"
                value={apiKey}
                onChange={e => setApiKey(e.target.value)}
                placeholder={isPro ? t('ogpt.keyReplacePlaceholder', undefined, locale) : 'ogpt-xxxxxxxxxxxxxxxx'}
                autoComplete="off"
              />
              <button
                type="button"
                className="ocean-btn ocean-btn-sm ocean-btn-ghost"
                onClick={() => setShowKey(v => !v)}
                aria-label={showKey ? 'Hide key' : 'Show key'}
              >
                {showKey ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
            </div>
          </div>

          <details className="oc-adv-panel">
            <summary>{t('ogpt.advEndpoints', undefined, locale)}</summary>
            <div className="oc-adv-body">
              <div className="ocean-field">
                <label>{t('ogpt.apiBaseLabel', undefined, locale)}</label>
                <input
                  type="text"
                  className="ocean-input ocean-mono"
                  value={apiBase}
                  onChange={e => setApiBase(e.target.value)}
                  placeholder="https://api.oceangpt.org/v1"
                />
              </div>
              <div className="ocean-field">
                <label>{t('ogpt.forecastEndpointLabel', undefined, locale)}</label>
                <input
                  type="text"
                  className="ocean-input ocean-mono"
                  value={forecastEndpoint}
                  onChange={e => setForecastEndpoint(e.target.value)}
                  placeholder={t('ogpt.forecastEndpointPlaceholder', undefined, locale)}
                />
              </div>
            </div>
          </details>

          {err && <div className="ocean-error-box">{err}</div>}

          <div className="ocean-row" style={{ justifyContent: 'space-between' }}>
            {isPro && config?.source !== 'env' ? (
              <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-ghost" disabled={saving} onClick={() => void handleClear()}>
                {t('ogpt.clearBtn', undefined, locale)}
              </button>
            ) : <span />}
            <div className="ocean-row" style={{ gap: 6 }}>
              <button type="button" className="ocean-btn ocean-btn-sm" onClick={onClose}>
                {t('live.close', undefined, locale)}
              </button>
              <button type="button" className="ocean-btn ocean-btn-sm ocean-btn-primary" disabled={saving} onClick={() => void handleSave()}>
                {t('ogpt.saveBtn', undefined, locale)}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(node, document.body) : null;
}
