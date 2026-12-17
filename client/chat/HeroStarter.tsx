import { focusAgentChat, openStudioTab } from '../api/client';
import { OceanWaveIcon } from '../components/Icons';
import { t, useLocale } from '../i18n';

export function HeroStarter({ ctx, sessionId }: { ctx: any; sessionId?: string }) {
  const locale = useLocale();

  function launch() {
    openStudioTab(ctx, { tab: 'observatory' });
    focusAgentChat(ctx, sessionId);
  }

  return (
    <button
      type="button"
      className="ocean-header-btn"
      onClick={launch}
      title={t('hero.title', undefined, locale)}
    >
      <OceanWaveIcon size={14} />
      <span>{t('brand.researchBtn', undefined, locale)}</span>
    </button>
  );
}
