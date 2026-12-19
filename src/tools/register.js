import { resolve } from 'node:path';
import { executePythonAction } from '../runtime/python-bridge.js';
import { TOOL_SPECS } from './catalog.js';
import { NATIVE_SKILLS, SCIENTIST_SYSTEM_PROMPT } from './guidance.js';

function buildPresentationMeta(toolName, value) {
  const card = {
    toolName,
    action: value?.action || toolName.replace(/^ocean_/, ''),
    status: value?.status || 'ok',
    runId: value?.manifest?.run_id || null,
    sessionId: value?.run?.sessionId || null,
    manifestPath: value?.manifest?.manifest_path || null,
    humanTitle: value?.run?.humanTitle || null,
    inputPath: value?.run?.inputPath || null,
    primaryDatasetPath: value?.run?.primaryDatasetPath || value?.summary?.primary_path || value?.summary?.path || null,
    summary: value?.summary && typeof value.summary === 'object' ? value.summary : {},
    warnings: Array.isArray(value?.warnings) ? value.warnings : [],
    artifactUrls: value?.artifact_urls && typeof value.artifact_urls === 'object' ? value.artifact_urls : {},
    params: value?.run?.params || {},
    hasCode: Boolean(value?.code),
  };
  if (Array.isArray(value?.citations) && value.citations.length > 0) {
    card.citations = value.citations.slice(0, 6);
  }
  return JSON.parse(JSON.stringify({ oceandshCard: card }));
}

export function registerOceanToolsAndGuidance(ctx, { subprocess, forSession }) {
  function sessionKey(context) {
    return context?.session?.header?.id ?? context?.agent?.session?.header?.id ?? '';
  }
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'oceandsh:scientist',
    order: 62,
    interpolate: false,
    text: SCIENTIST_SYSTEM_PROMPT,
  }));

  {
    ctx.effect(() => ctx.systemPrompt.section({
      name: 'oceandsh:live-context',
      order: 63,
      interpolate: false,
      replacement: '',
      text: context => forSession(sessionKey(context)).contextStore.formatForAgentPrompt(),
    }));
  }

  for (const skill of NATIVE_SKILLS) {
    ctx.effect(() => ctx.skills.register(skill));
  }

  for (const [action, spec] of Object.entries(TOOL_SPECS)) {
    const wireName = action === 'oceangraph' ? 'ocean_graph' : `ocean_${action}`;
    ctx.effect(() => ctx.tools.register({
      name: wireName,
      description: spec.description,
      parameters: {
        type: 'object',
        properties: spec.properties,
        required: spec.required,
        additionalProperties: false,
      },
      output: {
        schema: { type: 'object', additionalProperties: true },
        render(_args, value) {
          return [{ type: 'text', text: JSON.stringify(value) }];
        },
        presentationMeta(_args, value) {
          return buildPresentationMeta(wireName, value);
        },
      },
      timeoutMs: 310_000,
      async execute(args, execution) {
        const sessionId = sessionKey(execution);
        const { contextStore, runsStore } = forSession(sessionId);
        const cwd = execution.agent
          ? await ctx.workingDirectory.ensure(execution.agent, execution.signal)
          : (contextStore?.get().cwd || process.cwd());

        if (cwd) {
          runsStore.hydrateFromDisk(cwd);
          if (contextStore.get().cwd !== cwd) contextStore.update({ cwd }, 'workspace');
        }

        return runsStore.track(action, 'agent', async () => {
          if (action === 'studio_focus') {
            const patch = {
              ...(args.tab ? { activeTab: args.tab } : {}),
              ...(args.sub_lab ? { activeSubLab: args.sub_lab } : {}),
              ...(args.bbox ? { bbox: args.bbox, selectedBasinId: 'custom' } : {}),
              ...(args.active_path ? { activePath: resolve(cwd, args.active_path) } : {}),
              ...(args.variable ? { activeVariable: args.variable } : {}),
              ...(args.time_index !== undefined ? { activeTimeIndex: args.time_index } : {}),
              ...(args.depth_index !== undefined ? { activeDepthIndex: args.depth_index } : {}),
              ...(args.basemap ? { basemap: args.basemap } : {}),
              ...(args.nasa_sst_enabled !== undefined ? { nasaSstEnabled: args.nasa_sst_enabled } : {}),
              ...(args.nasa_sst_date ? { nasaSstDate: args.nasa_sst_date } : {}),
              lastSyncLabel: 'Updated from Agent (Studio Focus)',
            };
            if (args.sub_lab === 'plots') patch.activeTab = 'visual';
            if (args.sub_lab === 'evaluate') patch.activeTab = 'forecast';
            const synced = Object.keys(args).length ? contextStore.update(patch, 'focus') : contextStore.get();
            return JSON.parse(JSON.stringify({
              action: 'studio_focus',
              status: 'ok',
              summary: {
                activeTab: synced.activeTab,
                activeSubLab: synced.activeSubLab,
                time_index: synced.activeTimeIndex,
                depth_index: synced.activeDepthIndex,
                bbox: synced.bbox,
                activePath: synced.activePath || null,
                variable: synced.activeVariable || null,
              },
              warnings: [],
            }));
          }

          const result = await executePythonAction(subprocess, action, args, {
            cwd,
            signal: execution.signal,
          });
          const recorded = runsStore.record(result, { sessionId, cwd, source: 'agent', inputPath: args.path });
          const path = recorded.run?.inputPath;
          contextStore.syncFromToolResult(action, path ? { ...args, path } : args, recorded, recorded.run, 'agent');
          return JSON.parse(JSON.stringify(recorded));
        });
      },
    }));
  }
}
