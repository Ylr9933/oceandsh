import { useEffect } from 'react';
import { ComposerQuickDock } from './chat/ComposerQuickDock';
import { HeaderToggle } from './chat/HeaderToggle';
import { HeroStarter } from './chat/HeroStarter';
import { OceanToolCard } from './chat/OceanToolCard';
import { SessionOceanSection } from './chat/SessionOceanSection';
import { OceanWaveIcon } from './components/Icons';
import { OceanStudio } from './studio/OceanStudio';
import oceanCss from 'oceandsh:styles';

const OCEAN_TOOLS = [
  'ocean_health',
  'ocean_catalog',
  'ocean_sample',
  'ocean_download',
  'ocean_erddap_search',
  'ocean_float',
  'ocean_inspect',
  'ocean_subset',
  'ocean_summary',
  'ocean_quality',
  'ocean_plot',
  'ocean_argo',
  'ocean_events',
  'ocean_evaluate',
  'ocean_code',
  'ocean_reproduce',
  'ocean_report',
  'ocean_graph',
];

const STUDIO_TAB_ID = 'oceandsh/studio';
const STUDIO_TAB_KIND = 'ocean-studio';

function StudioTabTitle({ useTabInfo }: any) {
  const info = useTabInfo?.();
  const title = info?.tab?.title || 'Ocean Studio';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
      <OceanWaveIcon size={13} />
      <span>{title}</span>
    </span>
  );
}

function MountStyles() {
  useEffect(() => {
    const id = 'oceandsh-studio-styles';
    if (document.getElementById(id)) return;
    const style = document.createElement('style');
    style.id = id;
    style.textContent = oceanCss;
    document.head.appendChild(style);
    return () => {
      style.remove();
    };
  }, []);
  return null;
}

export const inject = ['slots'];
export const isPlugin = true;

export function apply(ctx: any) {
  // Shared live service bag populated asynchronously as optional DSH packages mount
  const services: Record<string, any> = {
    slots: ctx.slots,
  };

  ctx.effect(() => {
    if (typeof document === 'undefined') return () => {};
    const style = document.createElement('style');
    style.setAttribute('data-oceandsh-styles', 'true');
    style.textContent = oceanCss;
    document.head.appendChild(style);
    return () => style.remove();
  });

  // Capture conversation & session draft services when available
  ctx.inject?.(['sessions', 'conversation', 'uiWorkspace'], (scope: any) => {
    services.sessions = scope.sessions;
    services.conversation = scope.conversation;
    services.uiWorkspace = scope.uiWorkspace;
    return () => {
      delete services.sessions;
      delete services.conversation;
      delete services.uiWorkspace;
    };
  });

  // 1. Companion Right Sidebar Tab (never covers the chat transcript!)
  ctx.inject?.(['sidebarRightTabs', 'sidebarRight'], (scope: any) => {
    services.sidebarRight = scope.sidebarRight;
    services.sidebarRightTabs = scope.sidebarRightTabs;

    scope.effect(() => scope.sidebarRightTabs.register({
      id: STUDIO_TAB_ID,
      kind: STUDIO_TAB_KIND,
      priority: 'extension',
      keepMounted: true,
      title: () => 'Ocean Studio',
      guide: [{
        id: 'studio',
        order: 12,
        title: () => 'Ocean Studio',
        description: () => 'CF/NetCDF explorer, cmocean plots, Argo TEOS-10, QARTOD QC, MHW & OceanGraph',
        icon: OceanWaveIcon,
      }],
    }));

    scope.effect(() => scope.slots.inject('sidebar.right.pane.tab', () => scope.slots.register(
      { name: 'sidebar.right.pane.tab', key: STUDIO_TAB_ID },
      (props: any) => (
        <>
          <MountStyles />
          <OceanStudio ctx={services} {...props} />
        </>
      ),
    )));

    scope.effect(() => scope.slots.inject('sidebar.right.pane.tab.title', () => scope.slots.register(
      { name: 'sidebar.right.pane.tab.title', key: STUDIO_TAB_ID },
      StudioTabTitle,
    )));

    return () => {
      delete services.sidebarRight;
      delete services.sidebarRightTabs;
    };
  });

  // 2. Conversation Header Toggle beside utilities
  ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register(
    { name: 'conversation.session.header.utilities', id: 'oceandsh-studio-toggle', order: 60, label: 'Ocean Studio' },
    (props: any) => <HeaderToggle ctx={services} {...props} />,
  ));

  // 3. Composer Quick-Launch Dock
  ctx.slots.inject('conversation.input.left', () => ctx.slots.register(
    { name: 'conversation.input.left', id: 'oceandsh-quick-dock', order: 760, label: 'OceanDSH' },
    (props: any) => <ComposerQuickDock ctx={services} {...props} />,
  ));

  // 4. New Session Hero Starter Option
  ctx.slots.inject('conversation.hero.options', () => ctx.slots.register(
    { name: 'conversation.hero.options', id: 'oceandsh-hero-starter', order: 50, label: 'Ocean Research' },
    (props: any) => <HeroStarter ctx={services} {...props} />,
  ));

  // 5. Inline Rich Chat Tool Cards for all 18 ocean_* tools
  ctx.slots.inject('tool.call.toolview', function* () {
    for (const toolName of OCEAN_TOOLS) {
      yield ctx.slots.register(
        { name: 'tool.call.toolview', key: toolName },
        (props: any) => <OceanToolCard ctx={services} toolName={toolName} {...props} />,
      );
    }
  });

  // 6. Session Panel Ocean Workspace Row
  ctx.slots.inject('conversation.session.panel.section', () => ctx.slots.register(
    { name: 'conversation.session.panel.section', id: 'oceandsh-workspace', order: 140, label: 'Ocean Workspace' },
    (props: any) => <SessionOceanSection ctx={services} {...props} />,
  ));
}
