import { focusAgentChat, openStudioTab } from '../api/client';
import { OceanWaveIcon } from '../components/Icons';

export function HeroStarter({ ctx, sessionId }: { ctx: any; sessionId?: string }) {
  function launch() {
    openStudioTab(ctx, { tab: 'observatory' });
    focusAgentChat(ctx, sessionId);
  }

  return (
    <button
      type="button"
      className="ocean-header-btn"
      onClick={launch}
      title="Open Ocean Studio beside this conversation"
    >
      <OceanWaveIcon size={14} />
      <span>Ocean Research</span>
    </button>
  );
}
