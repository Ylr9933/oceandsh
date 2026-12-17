import { useSyncExternalStore } from 'react';
import { openStudioTab } from '../api/client';
import { OceanWaveIcon } from '../components/Icons';
import { t, useLocale } from '../i18n';
import { getStudioState, subscribeStudio } from '../state/studioStore';

export function SessionOceanSection({ ctx }: { ctx: any }) {
  const state = useSyncExternalStore(subscribeStudio, getStudioState, getStudioState);
  const locale = useLocale();

  if (!state.activePath && state.datasets.length === 0 && state.runs.length === 0) {
    return null;
  }

  const label = state.activePath
    ? state.activePath.split(/[\\/]/).pop()
    : t('session.filesCount', { n: state.datasets.length }, locale);

  return (
    <div data-session-panel-row="">
      <button
        type="button"
        data-row-part="body"
        aria-label={t('session.openAria', { label: label || '' }, locale)}
        onClick={() => openStudioTab(ctx, { tab: 'observatory' })}
      >
        <span data-row-part="icon" aria-hidden="true"><OceanWaveIcon size={15} /></span>
        <span data-row-part="lines">
          <span data-row-part="content">{label}</span>
          <span data-row-part="detail">
            {t('session.detail', { runs: state.runs.length, pinned: state.pinnedRunIds.length }, locale)}
          </span>
        </span>
      </button>
    </div>
  );
}
