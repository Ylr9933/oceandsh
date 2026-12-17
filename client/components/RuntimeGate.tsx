import { useEffect, useState } from 'react';
import { CheckCircle2, Play, RefreshCw } from 'lucide-react';
import { oceanApi } from '../api/client';
import { t, useLocale } from '../i18n';

interface RuntimeGateProps {
  statusInfo: any;
  onReady: () => void;
}

export function RuntimeGate({ statusInfo, onReady }: RuntimeGateProps) {
  const locale = useLocale();
  const [mirror, setMirror] = useState<'default' | 'cn'>(locale === 'zh' ? 'cn' : 'default');
  const [bootState, setBootState] = useState<any>(statusInfo?.bootstrap || null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (bootState?.status !== 'running') return;
    const timer = setInterval(async () => {
      try {
        const next = await oceanApi('bootstrap');
        setBootState(next);
        if (next.status === 'done') {
          clearInterval(timer);
          onReady();
        }
      } catch (err: any) {
        setError(err.message);
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [bootState?.status, onReady]);

  async function startSetup() {
    setError('');
    try {
      const next = await oceanApi('bootstrap', { body: { mirror } });
      setBootState(next);
    } catch (err: any) {
      setError(err.message);
    }
  }

  return (
    <div className="ocean-card" style={{ borderColor: 'var(--oc-accent-border)' }}>
      <div className="ocean-card-header">
        <h3 className="ocean-card-title">{t('runtime.title', undefined, locale)}</h3>
        <span className="ocean-pill ocean-pill-warn">{t('runtime.badge', undefined, locale)}</span>
      </div>
      <p className="ocean-muted" style={{ margin: 0 }}>
        {t('runtime.desc', undefined, locale)}
      </p>
      <div className="ocean-row">
        <div className="ocean-segmented" role="group" aria-label={t('runtime.mirrorAria', undefined, locale)}>
          <button type="button" aria-pressed={mirror === 'default'} onClick={() => setMirror('default')}>{t('runtime.defaultMirror', undefined, locale)}</button>
          <button type="button" aria-pressed={mirror === 'cn'} onClick={() => setMirror('cn')}>{t('runtime.tsinghuaMirror', undefined, locale)}</button>
        </div>
        <button
          type="button"
          className="ocean-btn ocean-btn-primary"
          disabled={bootState?.status === 'running'}
          onClick={() => void startSetup()}
        >
          {bootState?.status === 'running' ? <RefreshCw size={13} /> : <Play size={13} />}
          {bootState?.status === 'running' ? t('runtime.installing', undefined, locale) : t('runtime.setupBtn', undefined, locale)}
        </button>
        <button type="button" className="ocean-btn" onClick={onReady}>
          <CheckCircle2 size={13} /> {t('runtime.recheck', undefined, locale)}
        </button>
      </div>
      {error && <div className="ocean-error-box">{error}</div>}
      {Array.isArray(bootState?.logs) && bootState.logs.length > 0 && (
        <pre className="ocean-code" style={{ maxHeight: 150 }}>{bootState.logs.join('\n')}</pre>
      )}
    </div>
  );
}
