import { createContextStore } from './api/context-store.js';
import { createRunsStore } from './api/runs-store.js';
import { registerOceanRoutes } from './api/routes.js';
import { createRuntimeBootstrap } from './runtime/bootstrap.js';
import { registerOceanToolsAndGuidance } from './tools/register.js';

export const name = 'oceandsh';
export const inject = ['tools', 'workingDirectory', 'systemPrompt', 'subprocess', 'skills'];

export function apply(ctx) {
  const stop = new AbortController();
  const bootstrap = createRuntimeBootstrap(ctx.subprocess);
  const runsStore = createRunsStore();
  const contextStore = createContextStore(process.cwd());

  ctx.effect(() => () => {
    stop.abort();
    bootstrap.dispose();
  });

  registerOceanToolsAndGuidance(ctx, {
    subprocess: ctx.subprocess,
    runsStore,
    contextStore,
  });

  ctx.inject(['connection'], scope => {
    registerOceanRoutes(scope, {
      subprocess: ctx.subprocess,
      bootstrap,
      runsStore,
      contextStore,
      defaultCwd: process.cwd(),
    });
  });
}
