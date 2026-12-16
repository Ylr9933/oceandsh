import { executePythonAction } from '../runtime/python-bridge.js';
import { TOOL_SPECS } from './catalog.js';
import { NATIVE_SKILLS, SCIENTIST_SYSTEM_PROMPT } from './guidance.js';

function buildPresentationMeta(toolName, value) {
  const card = {
    toolName,
    action: value?.action || toolName.replace(/^ocean_/, ''),
    status: value?.status || 'ok',
    runId: value?.manifest?.run_id || null,
    manifestPath: value?.manifest?.manifest_path || null,
    summary: value?.summary && typeof value.summary === 'object' ? value.summary : {},
    warnings: Array.isArray(value?.warnings) ? value.warnings : [],
    artifactUrls: value?.artifact_urls && typeof value.artifact_urls === 'object' ? value.artifact_urls : {},
    hasCode: Boolean(value?.code),
  };
  if (Array.isArray(value?.citations) && value.citations.length > 0) {
    card.citations = value.citations.slice(0, 6);
  }
  // Ensure strict lossless JSON round-trip (no undefined keys, NaN, or Infinity)
  return JSON.parse(JSON.stringify({ oceandshCard: card }));
}

export function registerOceanToolsAndGuidance(ctx, { subprocess, runsStore }) {
  ctx.effect(() => ctx.systemPrompt.section({
    name: 'oceandsh:scientist',
    order: 62,
    interpolate: false,
    text: SCIENTIST_SYSTEM_PROMPT,
  }));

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
        const cwd = execution.agent
          ? await ctx.workingDirectory.ensure(execution.agent, execution.signal)
          : process.cwd();
        const result = await executePythonAction(subprocess, action, args, {
          cwd,
          signal: execution.signal,
        });
        return runsStore.record(result, { cwd });
      },
    }));
  }
}
