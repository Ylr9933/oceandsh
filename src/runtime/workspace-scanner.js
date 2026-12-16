import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';

const SKIP_DIRS = new Set(['.git', '.venv', 'node_modules', '__pycache__', '.pytest_cache', 'build', 'dist']);
const DATA_EXTS = new Set(['.nc', '.nc4', '.cdf', '.h5', '.hdf5', '.csv']);

/**
 * Scan a workspace directory (depth-bounded) for ocean datasets and saved run manifests.
 */
export function scanWorkspace(rootDir, options = {}) {
  const root = resolve(rootDir || process.cwd());
  const maxDepth = options.maxDepth ?? 4;
  const maxFiles = options.maxFiles ?? 80;
  const datasets = [];
  const manifests = [];

  if (!existsSync(root)) {
    return { root, datasets, manifests };
  }

  function walk(dir, depth) {
    if (depth > maxDepth || datasets.length >= maxFiles) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (datasets.length >= maxFiles) break;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = extname(entry.name).toLowerCase();
      if (DATA_EXTS.has(ext)) {
        try {
          const st = statSync(full);
          datasets.push({
            name: entry.name,
            path: full,
            relativePath: relative(root, full).replace(/\\/g, '/'),
            ext,
            bytes: st.size,
            modifiedAt: st.mtime.toISOString(),
            kind: entry.name.toLowerCase().includes('argo')
              ? 'argo'
              : entry.name.toLowerCase().includes('xihe') || entry.name.toLowerCase().includes('forecast')
                ? 'forecast'
                : ext === '.csv'
                  ? 'csv'
                  : 'netcdf',
          });
        } catch {
          // Ignore unreadable transient files
        }
      } else if (entry.name === 'manifest.json') {
        try {
          const data = JSON.parse(readFileSync(full, 'utf8'));
          if (data?.run_id && data?.action) {
            manifests.push({
              run_id: data.run_id,
              action: data.action,
              created_utc: data.created_utc,
              manifest_path: full,
              summary: data.summary || {},
              outputs: data.outputs || [],
            });
          }
        } catch {
          // Ignore malformed manifest files
        }
      }
    }
  }

  walk(root, 0);
  datasets.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  manifests.sort((a, b) => String(b.created_utc || '').localeCompare(String(a.created_utc || '')));
  return { root, datasets, manifests: manifests.slice(0, 25) };
}
