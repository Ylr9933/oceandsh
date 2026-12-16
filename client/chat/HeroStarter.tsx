import { openStudioTab, stagePromptInSession } from '../api/client';
import { OceanWaveIcon } from '../components/Icons';

export function HeroStarter({ ctx, sessionId, inputActions }: { ctx: any; sessionId?: string; inputActions?: any }) {
  function launch() {
    openStudioTab(ctx, { tab: 'observatory' });
    stagePromptInSession(
      ctx,
      sessionId,
      'Use ocean-scientist: generate the South China Sea reference benchmark with ocean_sample, inspect its CF metadata, screen SST with ocean_quality, and render a spatial plot.',
      inputActions,
    );
  }

  return (
    <button
      type="button"
      className="ocean-header-btn"
      onClick={launch}
      title="Open Ocean Studio side-by-side and load a guided oceanography workflow"
    >
      <OceanWaveIcon size={14} />
      <span>Ocean Research</span>
    </button>
  );
}
