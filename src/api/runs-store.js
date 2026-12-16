import { existsSync } from 'node:fs';
import { basename, isAbsolute, relative, resolve } from 'node:path';

/**
 * In-memory ledger of OceanDSH runs, pinned evidence manifests, and safe artifact URL mapping.
 */
export function createRunsStore() {
  const runs = new Map();
  const order = [];
  const pinnedIds = new Set();

  function decorateArtifacts(result) {
    const runId = result?.manifest?.run_id;
    const runDir = result?.manifest?.run_dir;
    if (!runId || !runDir) return result;

    const artifacts = { ...(result.artifacts || {}) };
    const urls = {};
    for (const [key, val] of Object.entries(artifacts)) {
      if (typeof val === 'string' && existsSync(val)) {
        const rel = relative(runDir, val).replace(/\\/g, '/');
        if (!rel.startsWith('..') && !isAbsolute(rel)) {
          urls[key] = `/api/oceandsh/artifact?runId=${encodeURIComponent(runId)}&file=${encodeURIComponent(rel)}`;
        }
      }
    }
    return { ...result, artifact_urls: urls };
  }

  function record(result, meta = {}) {
    const decorated = decorateArtifacts(result);
    const runId = decorated?.manifest?.run_id;
    if (!runId) return decorated;

    const entry = {
      runId,
      action: decorated.action,
      status: decorated.status,
      createdAt: decorated.manifest.created_utc || new Date().toISOString(),
      runDir: decorated.manifest.run_dir,
      manifestPath: decorated.manifest.manifest_path,
      sessionId: meta.sessionId || null,
      cwd: meta.cwd || null,
      summary: decorated.summary || {},
      warnings: decorated.warnings || [],
      artifacts: decorated.artifacts || {},
      artifactUrls: decorated.artifact_urls || {},
      citations: decorated.citations || null,
      code: decorated.code || null,
      plan: decorated.plan || null,
      pinned: pinnedIds.has(runId),
    };

    runs.set(runId, entry);
    const idx = order.indexOf(runId);
    if (idx !== -1) order.splice(idx, 1);
    order.unshift(runId);
    while (order.length > 40) {
      const oldest = order.pop();
      if (oldest && !pinnedIds.has(oldest)) runs.delete(oldest);
    }

    return {
      ...decorated,
      run: entry,
    };
  }

  function list(limit = 20) {
    return order.slice(0, limit).map(id => {
      const item = runs.get(id);
      return item ? { ...item, pinned: pinnedIds.has(id) } : null;
    }).filter(Boolean);
  }

  function setPinned(runId, pinned) {
    if (!runs.has(runId)) {
      throw new Error(`Run '${runId}' not found in active OceanDSH session ledger.`);
    }
    if (pinned) pinnedIds.add(runId);
    else pinnedIds.delete(runId);
    const entry = runs.get(runId);
    entry.pinned = pinned;
    return { ...entry };
  }

  function getPinned() {
    return Array.from(pinnedIds).map(id => runs.get(id)).filter(Boolean);
  }

  function resolveArtifactFile(runId, fileName) {
    const entry = runs.get(runId);
    if (!entry || !entry.runDir) {
      throw new Error(`Unknown runId '${runId}'.`);
    }
    const cleanName = String(fileName || '').trim();
    if (!cleanName || cleanName.includes('..') || cleanName.startsWith('/') || cleanName.startsWith('\\')) {
      throw new Error('Invalid artifact file path.');
    }
    const base = resolve(entry.runDir);
    const target = resolve(base, cleanName);
    const rel = relative(base, target);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
      throw new Error('Artifact path escapes run directory.');
    }
    if (!existsSync(target)) {
      throw new Error(`Artifact file '${basename(target)}' not found.`);
    }
    return target;
  }

  return { record, list, setPinned, getPinned, resolveArtifactFile, decorateArtifacts };
}
