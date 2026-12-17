import { OceanWaveIcon } from '../components/Icons';
import { openStudioTab } from '../api/client';
import { t, useLocale } from '../i18n';

export function HeaderToggle({ ctx }: { ctx: any }) {
  const locale = useLocale();
  return (
    <button
      type="button"
      className="ocean-header-btn"
      title={t('header.openTitle', undefined, locale)}
      aria-label={t('brand.studio', undefined, locale)}
      onClick={() => openStudioTab(ctx, { tab: 'observatory' })}
    >
      <OceanWaveIcon size={14} />
      <span>{t('brand.studio', undefined, locale)}</span>
      <span className="ocean-dot" aria-hidden="true" />
    </button>
  );
}
