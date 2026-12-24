import { createReadStream, readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, extname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPublicOceanGptConfig, saveOceanGptConfig } from '../runtime/oceangpt-config.js';
import { executePythonAction } from '../runtime/python-bridge.js';
import { scanWorkspace } from '../runtime/workspace-scanner.js';

let cachedCoastlinesGeo = null;
function loadCoastlinesGeoJson() {
  if (cachedCoastlinesGeo) return cachedCoastlinesGeo;
  const jsonPath = fileURLToPath(new URL('../../python/oceandsh/plotting/land_50m.json', import.meta.url));
  const raw = JSON.parse(readFileSync(jsonPath, 'utf8'));
  cachedCoastlinesGeo = {
    type: 'FeatureCollection',
    features: (raw.polygons || []).map((p, idx) => ({
      type: 'Feature',
      id: idx,
      properties: {},
      geometry: { type: 'Polygon', coordinates: p.rings },
    })),
  };
  return cachedCoastlinesGeo;
}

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

export function createOceanApiHandlers({ subprocess, bootstrap, runsStore, contextStore, defaultCwd }) {
  const headerCache = new Map();

  function resolveCwd(requestedCwd) {
    return requestedCwd || contextStore?.get().cwd || defaultCwd || process.cwd();
  }

  async function handleStatus(_req, signal) {
    const cwd = resolveCwd();
    runsStore.hydrateFromDisk(cwd);
    const status = await bootstrap.getStatus(signal);
    return {
      ...status,
      cwd,
      oceangpt: getPublicOceanGptConfig(),
      pinnedCount: runsStore.getPinned().length,
      recentRunsCount: runsStore.list().length,
    };
  }

  async function handleConfig(req) {
    if (req.method === 'GET') {
      return getPublicOceanGptConfig();
    }
    const body = await req.json().catch(() => ({}));
    return saveOceanGptConfig(body);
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
    const cwd = resolveCwd(body?.cwd);
    runsStore.hydrateFromDisk(cwd);
    if (body?.cwd && contextStore && contextStore.get().cwd !== cwd) {
      contextStore.update({ cwd }, 'studio');
    }
    const scanned = scanWorkspace(cwd);
    const ncNeed = [];
    for (const ds of scanned.datasets || []) {
      const cacheKey = `${ds.path}:${ds.bytes}:${ds.modifiedAt}`;
      if (headerCache.has(cacheKey)) {
        ds.header = headerCache.get(cacheKey);
      } else if (['.nc', '.nc4', '.cdf', '.h5', '.hdf5'].includes(ds.ext) && ncNeed.length < 90) {
        ncNeed.push(ds);
      }
    }
    if (ncNeed.length > 0) {
      try {
        const res = await executePythonAction(
          subprocess,
          'scan_headers',
          { paths: ncNeed.map(d => d.path) },
          { cwd, signal: req.signal },
        );
        const hdrs = res?.headers || {};
        for (const ds of ncNeed) {
          const h = hdrs[ds.path];
          if (h) {
            const cacheKey = `${ds.path}:${ds.bytes}:${ds.modifiedAt}`;
            headerCache.set(cacheKey, h);
            ds.header = h;
          }
        }
      } catch {
        // Non-fatal when Python runtime is not bootstrapped yet
      }
    }
    // Reconcile semantic role, origin, derived status, and disambiguated label after header enrichment
    for (const ds of scanned.datasets || []) {
      const h = ds.header;
      if (!h) continue;
      if (h.role) ds.role = h.role;
      if (h.is_derived !== undefined) ds.isDerived = Boolean(h.is_derived || ds.isDerived);
      if (ds.origin === 'local' && h.origin_hint && h.origin_hint !== 'local') {
        ds.origin = h.origin_hint;
      }
      if (ds.displayLabel === ds.name && h.display_label) {
        ds.displayLabel = h.display_label;
      }
    }
    if (headerCache.size > 500) headerCache.clear();
    if (contextStore) {
      const workspaceFiles = (scanned.datasets || []).slice(0, 12).map(ds => ({
        name: ds.name,
        relativePath: ds.relativePath || ds.name,
        vars: (ds.header?.variables || []).map(v => v.name).slice(0, 6),
      }));
      contextStore.update({ workspaceFiles }, 'workspace');
    }
    return scanned;
  }

  async function handleContext(req) {
    if (req.method === 'GET') {
      return contextStore ? contextStore.get() : { cwd: resolveCwd() };
    }
    const body = await req.json().catch(() => ({}));
    if (!contextStore) return body;
    return contextStore.update(body, 'studio');
  }

  async function handleEvents(req) {
    const encoder = new TextEncoder();
    let cleanup = () => {};

    const stream = new ReadableStream({
      start(controller) {
        const send = (event, payload) => {
          try {
            controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`));
          } catch {
            // Stream closed
          }
        };

        if (contextStore) {
          send('context', contextStore.get());
        }
        send('runs', snapshot());

        const unsubCtx = contextStore ? contextStore.subscribe(snap => send('context', snap)) : () => {};
        const unsubRuns = runsStore.subscribe(evt => {
          if (evt.type === 'activity') {
            send('activity', evt.activity);
          } else if (evt.type === 'pin') {
            send('runs', snapshot());
          } else {
            send('run', { type: 'run', run: evt.run, ...snapshot() });
          }
        });
        const heartbeat = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(': keepalive\n\n'));
          } catch {
            // Closed
          }
        }, 20_000);

        cleanup = () => {
          clearInterval(heartbeat);
          unsubCtx();
          unsubRuns();
        };

        req.signal?.addEventListener?.('abort', () => {
          cleanup();
          try {
            controller.close();
          } catch {
            // Already closed
          }
        });
      },
      cancel() {
        cleanup();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        'connection': 'keep-alive',
      },
    });
  }

  async function handleSaveScript(req) {
    const body = await req.json().catch(() => ({}));
    const cwd = resolve(resolveCwd(body?.cwd));
    const rawInput = String(body?.filename || '').trim();
    if (!rawInput || rawInput.includes('..') || rawInput.includes('/') || rawInput.includes('\\')) {
      throw new Error('Invalid script filename.');
    }
    const rawName = basename(rawInput);
    const ext = extname(rawName).toLowerCase();
    if (!rawName || (ext !== '.py' && ext !== '.m')) {
      throw new Error('Filename must end with .py or .m.');
    }
    const content = String(body?.content || '');
    if (!content.trim()) {
      throw new Error('Script content is empty.');
    }
    const scriptsDir = resolve(cwd, 'scripts');
    const target = resolve(scriptsDir, rawName);
    const rel = relative(scriptsDir, target);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
      throw new Error('Invalid script path.');
    }
    await mkdir(scriptsDir, { recursive: true });
    await writeFile(target, content, { encoding: 'utf8', flag: 'wx' });
    return { savedPath: target, relativePath: `scripts/${rawName}` };
  }

  async function handleCoastlines() {
    return loadCoastlinesGeoJson();
  }

  function snapshot() {
    return { runs: runsStore.list(), pinned: runsStore.getPinned(), activity: runsStore.getActivity() };
  }

  async function handleRun(req) {
    const body = await req.json();
    const action = body?.action;
    if (!action || typeof action !== 'string') {
      throw new Error('Missing OceanDSH action name.');
    }
    const cwd = resolveCwd(body?.cwd);
    const silent = Boolean(body?.silent);
    const params = { ...body };
    delete params.action;
    delete params.cwd;
    delete params.sessionId;
    delete params.silent;

    if (silent && action === 'inspect') {
      // Prefetches must never change the active dataset or create research evidence.
      return executePythonAction(subprocess, action, { ...params, preview: true }, { cwd, signal: req.signal });
    }
    const execute = () => executePythonAction(subprocess, action, params, { cwd, signal: req.signal });
    if (['catalog', 'health', 'scan_headers'].includes(action)) return execute();
    return runsStore.track(action, 'studio', async () => {
      const result = await execute();
      const recorded = runsStore.record(result, { sessionId: body?.sessionId, cwd, inputPath: params?.path });
      contextStore?.syncFromToolResult(action, params, recorded, recorded.run, 'studio');
      return recorded;
    });
  }

  async function handleRuns() {
    runsStore.hydrateFromDisk(resolveCwd());
    return snapshot();
  }

  async function handlePin(req) {
    const body = await req.json();
    if (!body?.runId) throw new Error('Missing runId.');
    const entry = runsStore.setPinned(body.runId, Boolean(body.pinned));
    return { entry, pinned: runsStore.getPinned() };
  }

  async function handleArtifact(req) {
    const url = new URL(req.url, 'http://localhost');
    const runId = url.searchParams.get('runId');
    const file = url.searchParams.get('file');
    const target = runsStore.resolveArtifactFile(runId, file);
    const bytes = Readable.toWeb(createReadStream(target));
    const mime = MIME_BY_EXT[extname(target).toLowerCase()] || 'application/octet-stream';
    return new Response(bytes, {
      status: 200,
      headers: {
        'content-type': mime,
        'cache-control': 'private, max-age=300',
      },
    });
  }

  return {
    status: { methods: ['GET'], handler: handleStatus },
    config: { methods: ['GET', 'POST'], handler: handleConfig },
    bootstrap: { methods: ['GET', 'POST'], handler: handleBootstrap },
    workspace: { methods: ['POST'], handler: handleWorkspace },
    context: { methods: ['GET', 'POST'], handler: handleContext },
    events: { methods: ['GET'], raw: true, handler: handleEvents },
    coastlines: { methods: ['GET'], handler: handleCoastlines },
    save_script: { methods: ['POST'], handler: handleSaveScript },
    run: { methods: ['POST'], handler: handleRun },
    runs: { methods: ['GET'], handler: handleRuns },
    pin: { methods: ['POST'], handler: handlePin },
    artifact: { methods: ['GET'], raw: true, handler: handleArtifact },
  };
}

export function registerOceanRoutes(ctx, deps) {
  const handlers = new WeakMap();
  function routesFor(id) {
    if (!deps.forSession) return createOceanApiHandlers(deps);
    const session = deps.forSession(id);
    if (!handlers.has(session)) handlers.set(session, createOceanApiHandlers({ ...deps, ...session }));
    return handlers.get(session);
  }
  const routes = routesFor('');
  for (const [name, route] of Object.entries(routes)) {
    ctx.effect(() => ctx.connection.fetch.register({
      path: `/api/oceandsh/${name}`,
      methods: route.methods,
      ...(route.methods.includes('POST') ? { requestBody: 'buffered' } : {}),
      async fetch(request) {
        try {
          const id = new URL(request.url, 'http://localhost').searchParams.get('sessionId') || '';
          const route = routesFor(id)[name];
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
