import { OceanWaveIcon } from '../components/Icons';
import { openStudioTab } from '../api/client';

export function HeaderToggle({ ctx }: { ctx: any }) {
  return (
    <button
      type="button"
      className="ocean-header-btn"
      title="Open Ocean Studio beside this conversation"
      aria-label="Open Ocean Studio"
      onClick={() => openStudioTab(ctx, { tab: 'observatory' })}
    >
      <OceanWaveIcon size={14} />
      <span>Ocean Studio</span>
      <span className="ocean-dot" aria-hidden="true" />
    </button>
  );
}
