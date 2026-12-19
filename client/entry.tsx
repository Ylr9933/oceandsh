import { ComposerQuickDock } from './chat/ComposerQuickDock';
import { HeaderToggle } from './chat/HeaderToggle';
import { HeroStarter } from './chat/HeroStarter';
import { OceanToolCard } from './chat/OceanToolCard';
import { SessionOceanSection } from './chat/SessionOceanSection';
import { DolphinIcon } from './components/Icons';
import { getLocale, t, useLocale } from './i18n';
import { disconnectStudio, flushContext } from './state/studioStore';
import { OceanStudio } from './studio/OceanStudio';
import oceanCss from 'oceandsh:styles';

const OCEAN_TOOLS = [
  'ocean_health',
  'ocean_catalog',
  'ocean_sample',
  'ocean_download',
  'ocean_erddap_search',
  'ocean_float',
  'ocean_float_search',
  'ocean_inspect',
  'ocean_subset',
  'ocean_summary',
  'ocean_quality',
  'ocean_plot',
  'ocean_argo',
  'ocean_events',
  'ocean_forecast',
  'ocean_evaluate',
  'ocean_code',
  'ocean_run_code',
  'ocean_reproduce',
  'ocean_report',
  'ocean_graph',
  'ocean_studio_focus',
];

const STUDIO_TAB_ID = 'oceandsh/studio';
const STUDIO_TAB_KIND = 'ocean-studio';

function StudioTabTitle({ useTabInfo }: any) {
  const locale = useLocale();
  const info = useTabInfo?.();
  const rawTitle = info?.tab?.title;
  const title = !rawTitle || rawTitle === 'Ocean' ? t('brand.tab', undefined, locale) : rawTitle;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
      <DolphinIcon size={13} />
      <span>{title}</span>
    </span>
  );
}

export const inject = ['slots'];
export const isPlugin = true;

export function apply(ctx: any) {
  const services: Record<string, any> = {
    slots: ctx.slots, flushContext,
  };

  ctx.effect(() => disconnectStudio);
  ctx.effect(() => {
    if (typeof document === 'undefined') return () => {};
    const existing = typeof document.querySelector === 'function'
      ? document.querySelector('style[data-oceandsh-styles="true"]')
      : null;
    if (existing) return () => {};
    const style = document.createElement('style');
    style.setAttribute('data-oceandsh-styles', 'true');
    style.textContent = oceanCss;
    document.head.appendChild(style);
    return () => style.remove();
  });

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

  // Companion Right Sidebar Tab (never covers the chat transcript!)
  ctx.inject?.(['sidebarRightTabs', 'sidebarRight'], (scope: any) => {
    services.sidebarRight = scope.sidebarRight;
    services.sidebarRightTabs = scope.sidebarRightTabs;

    scope.effect(() => scope.sidebarRightTabs.register({
      id: STUDIO_TAB_ID,
      kind: STUDIO_TAB_KIND,
      priority: 'extension',
      keepMounted: true,
      title: () => t('brand.tab', undefined, getLocale()),
      guide: [{
        id: 'studio',
        order: 12,
        title: () => t('brand.studio', undefined, getLocale()),
        description: () => t('entry.guideDesc', undefined, getLocale()),
        icon: DolphinIcon,
      }],
    }));

    scope.effect(() => scope.slots.inject('sidebar.right.pane.tab', () => scope.slots.register(
      { name: 'sidebar.right.pane.tab', key: STUDIO_TAB_ID },
      (props: any) => <OceanStudio ctx={services} {...props} />,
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

  ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register(
    { name: 'conversation.session.header.utilities', id: 'oceandsh-studio-toggle', order: 60, label: 'Ocean Studio' },
    (props: any) => <HeaderToggle ctx={services} {...props} />,
  ));

  ctx.slots.inject('conversation.input.left', () => ctx.slots.register(
    { name: 'conversation.input.left', id: 'oceandsh-quick-dock', order: 760, label: 'OceanDSH' },
    (props: any) => <ComposerQuickDock ctx={services} {...props} />,
  ));

  ctx.slots.inject('conversation.hero.options', () => ctx.slots.register(
    { name: 'conversation.hero.options', id: 'oceandsh-hero-starter', order: 50, label: 'Ocean Research' },
    (props: any) => <HeroStarter ctx={services} {...props} />,
  ));

  ctx.slots.inject('tool.call.toolview', function* () {
    for (const toolName of OCEAN_TOOLS) {
      yield ctx.slots.register(
        { name: 'tool.call.toolview', key: toolName },
        (props: any) => <OceanToolCard ctx={services} toolName={toolName} {...props} />,
      );
    }
  });

  ctx.slots.inject('conversation.session.panel.section', () => ctx.slots.register(
    { name: 'conversation.session.panel.section', id: 'oceandsh-workspace', order: 140, label: 'Ocean Workspace' },
    (props: any) => <SessionOceanSection ctx={services} {...props} />,
  ));
}
