import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { executePythonAction } from '../runtime/python-bridge.js';
import { scanWorkspace } from '../runtime/workspace-scanner.js';

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.pdf': 'application/pdf',
  '.html': 'text/html; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.py': 'text/x-python; charset=utf-8',
  '.m': 'text/plain; charset=utf-8',
  '.nc': 'application/x-netcdf',
};

export function createOceanApiHandlers({ subprocess, bootstrap, runsStore, defaultCwd }) {
  async function handleStatus(_req, signal) {
    const status = await bootstrap.getStatus(signal);
    return {
      ...status,
      pinnedCount: runsStore.getPinned().length,
      recentRunsCount: runsStore.list().length,
    };
  }

  async function handleBootstrap(req) {
    if (req.method === 'GET') {
      return (await bootstrap.getStatus(req.signal)).bootstrap;
    }
    const body = await req.json().catch(() => ({}));
    return bootstrap.start(body?.mirror || 'default');
  }

  async function handleWorkspace(req) {
    const body = await req.json().catch(() => ({}));
    const targetDir = body?.cwd || defaultCwd || process.cwd();
    return scanWorkspace(targetDir);
  }

  async function handleRun(req) {
    const body = await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new Error('Request payload must be a JSON object.');
    }
    const { action, cwd, sessionId, ...params } = body;
    if (!action || typeof action !== 'string') {
      throw new Error('Missing required string field: action.');
    }
    const resolvedCwd = cwd || defaultCwd || process.cwd();
    const result = await executePythonAction(subprocess, action, params, {
      cwd: resolvedCwd,
      signal: req.signal,
    });
    return runsStore.record(result, { sessionId, cwd: resolvedCwd });
  }

  async function handleRuns() {
    return {
      runs: runsStore.list(30),
      pinned: runsStore.getPinned(),
    };
  }

  async function handlePin(req) {
    const body = await req.json();
    if (!body?.runId) throw new Error('Missing runId.');
    const run = runsStore.setPinned(String(body.runId), body.pinned !== false);
    return { run, pinned: runsStore.getPinned() };
  }

  async function handleArtifact(req) {
    const url = new URL(req.url, 'http://localhost');
    const runId = url.searchParams.get('runId') || '';
    const file = url.searchParams.get('file') || '';
    const target = runsStore.resolveArtifactFile(runId, file);
    const bytes = await readFile(target);
    const ext = extname(target).toLowerCase();
    return new Response(bytes, {
      status: 200,
      headers: {
        'content-type': MIME_BY_EXT[ext] || 'application/octet-stream',
        'cache-control': 'private, max-age=3600',
      },
    });
  }

  return {
    status: { methods: ['GET'], handler: handleStatus },
    bootstrap: { methods: ['GET', 'POST'], handler: handleBootstrap },
    workspace: { methods: ['POST'], handler: handleWorkspace },
    run: { methods: ['POST'], handler: handleRun },
    runs: { methods: ['GET'], handler: handleRuns },
    pin: { methods: ['POST'], handler: handlePin },
    artifact: { methods: ['GET'], raw: true, handler: handleArtifact },
  };
}

export function registerOceanRoutes(ctx, deps) {
  const routes = createOceanApiHandlers(deps);
  for (const [name, route] of Object.entries(routes)) {
    ctx.effect(() => ctx.connection.fetch.register({
      path: `/api/oceandsh/${name}`,
      methods: route.methods,
      ...(route.methods.includes('POST') ? { requestBody: 'buffered' } : {}),
      async fetch(request) {
        try {
          if (route.raw) {
            return await route.handler(request);
          }
          const data = await route.handler(request, request.signal);
          return Response.json({ ok: true, data, error: null });
        } catch (error) {
          const status = error.code === 'RUNTIME_MISSING' ? 503 : 400;
          return Response.json(
            { ok: false, data: null, error: { message: error.message, code: error.code || 'BAD_REQUEST' } },
            { status },
          );
        }
      },
    }));
  }
}
