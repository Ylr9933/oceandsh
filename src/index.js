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
  // Tool calls, prompt assembly and the sidebar share a conversation ID.
  const sessions = new Map();
  function forSession(sessionId = '') {
    if (!sessions.has(sessionId)) {
      sessions.set(sessionId, {
        runsStore: createRunsStore(sessionId),
        contextStore: createContextStore(process.cwd()),
      });
    }
    return sessions.get(sessionId);
  }

  ctx.effect(() => () => {
    stop.abort();
    bootstrap.dispose();
  });

  registerOceanToolsAndGuidance(ctx, {
    subprocess: ctx.subprocess,
    forSession,
  });

  ctx.inject(['connection'], scope => {
    registerOceanRoutes(scope, {
      subprocess: ctx.subprocess,
      bootstrap,
      forSession,
      defaultCwd: process.cwd(),
    });
  });
}
