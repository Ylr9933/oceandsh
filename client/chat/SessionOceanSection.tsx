import { useSyncExternalStore } from 'react';
import { openStudioTab } from '../api/client';
import { OceanWaveIcon } from '../components/Icons';
import { getStudioState, subscribeStudio } from '../state/studioStore';

export function SessionOceanSection({ ctx }: { ctx: any }) {
  const state = useSyncExternalStore(subscribeStudio, getStudioState, getStudioState);

  if (!state.activePath && state.datasets.length === 0 && state.runs.length === 0) {
    return null;
  }

  const label = state.activePath
    ? state.activePath.split(/[\\/]/).pop()
    : `${state.datasets.length} ocean files`;

  return (
    <div data-session-panel-row="">
      <button
        type="button"
        data-row-part="body"
        aria-label={`Open Ocean Studio (${label})`}
        onClick={() => openStudioTab(ctx, { tab: 'observatory' })}
      >
        <span data-row-part="icon" aria-hidden="true"><OceanWaveIcon size={15} /></span>
        <span data-row-part="lines">
          <span data-row-part="content">{label}</span>
          <span data-row-part="detail">
            {state.runs.length} runs · {state.pinnedRunIds.length} pinned
          </span>
        </span>
      </button>
    </div>
  );
}
