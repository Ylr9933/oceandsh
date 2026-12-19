import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';

const SKIP_DIRS = new Set(['.git', '.venv', 'node_modules', '__pycache__', '.pytest_cache', 'build', 'dist']);
const DATA_EXTS = new Set(['.nc', '.nc4', '.cdf', '.h5', '.hdf5', '.csv']);

function formatShortStamp(iso) {
  if (!iso || typeof iso !== 'string') return '';
  const m = iso.match(/^\d{4}-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  return m ? `${m[1]}-${m[2]} ${m[3]}:${m[4]}` : '';
}

function inferOriginFromPathAndName(relPath, name) {
  const rel = relPath.toLowerCase();
  const low = name.toLowerCase();
  if (low.startsWith('qc_') || (rel.startsWith('artifacts/ocean/') && low.startsWith('qc'))) {
    return 'derived_qc';
  }
  if (low.startsWith('subset_') || (rel.startsWith('artifacts/ocean/') && low.includes('subset_'))) {
    return 'derived_subset';
  }
  if (rel.startsWith('data/ocean/benchmark/') || low.includes('synthetic')) return 'benchmark';
  if (rel.startsWith('data/ocean/noaa/') || low.startsWith('noaa_oisst') || low.startsWith('noaa_ersst')) return 'noaa';
  if (rel.startsWith('data/ocean/argo/') || low.includes('argo') || /^[dra]\d{7}_\d+\.nc$/i.test(low)) return 'argo';
  return 'local';
}

function inferRoleFromOriginAndName(origin, ext, name) {
  const low = name.toLowerCase();
  if (origin === 'derived_qc') return 'derived_qc';
  if (origin === 'derived_subset') return 'derived_subset';
  if (origin === 'argo' || low.includes('argo')) return 'argo';
  if (low.includes('hindcast') || low.includes('forecast') || low.includes('xihe') || low.includes('wenhai')) return 'hindcast';
  if (low.includes('mhw') || low.includes('series')) return 'timeseries';
  if (ext === '.csv') return 'other';
  return 'grid';
}

/**
 * Scan a workspace directory (depth-bounded) for ocean datasets and saved run manifests.
 * Primary user/acquired datasets are prioritized ahead of derived run outputs.
 */
export function scanWorkspace(rootDir, options = {}) {
  const root = resolve(rootDir || process.cwd());
  const maxDepth = options.maxDepth ?? 4;
  const maxPrimary = options.maxPrimary ?? 60;
  const maxDerived = options.maxDerived ?? 30;
  const primaryDatasets = [];
  const derivedDatasets = [];
  const manifests = [];
  const outputMetaByPath = new Map();

  if (!existsSync(root)) {
    return { root, datasets: [], manifests };
  }

  function walk(dir, depth) {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!entry.name.startsWith('.partial-') && !SKIP_DIRS.has(entry.name)) walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = extname(entry.name).toLowerCase();
      if (DATA_EXTS.has(ext)) {
        try {
          const st = statSync(full);
          const relPath = relative(root, full).replace(/\\/g, '/');
          const origin = inferOriginFromPathAndName(relPath, entry.name);
          const isDerived = origin === 'derived_qc' || origin === 'derived_subset';
          const role = inferRoleFromOriginAndName(origin, ext, entry.name);
          const kind = isDerived
            ? origin
            : role === 'argo'
              ? 'argo'
              : role === 'hindcast'
                ? 'forecast'
                : ext === '.csv'
                  ? 'csv'
                  : 'netcdf';
          const item = {
            name: entry.name,
            path: full,
            relativePath: relPath,
            ext,
            bytes: st.size,
            modifiedAt: st.mtime.toISOString(),
            kind,
            role,
            origin,
            isDerived,
            displayLabel: entry.name,
          };
          if (isDerived) {
            if (derivedDatasets.length < maxDerived * 2) derivedDatasets.push(item);
          } else if (primaryDatasets.length < maxPrimary * 2) {
            primaryDatasets.push(item);
          }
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
            for (const out of data.outputs || []) {
              if (!out?.path) continue;
              const normOut = resolve(out.path).toLowerCase();
              outputMetaByPath.set(normOut, {
                action: data.action,
                created_utc: data.created_utc,
                origin: data.source?.origin || null,
                variable: data.source?.variable || data.summary?.variable || null,
                source_file: data.source?.source_file || data.summary?.source_file || null,
              });
            }
          }
        } catch {
          // Ignore malformed manifest files
        }
      }
    }
  }

  walk(root, 0);

  function enrichWithManifest(ds) {
    const meta = outputMetaByPath.get(resolve(ds.path).toLowerCase());
    if (!meta) return ds;
    const nextOrigin = meta.origin || (meta.action === 'sample' ? 'benchmark' : meta.action === 'download' ? 'noaa' : meta.action === 'float' ? 'argo' : meta.action === 'quality' ? 'derived_qc' : meta.action === 'subset' ? 'derived_subset' : ds.origin);
    const isDerived = nextOrigin === 'derived_qc' || nextOrigin === 'derived_subset' || meta.action === 'forecast';
    const nextRole = meta.action === 'forecast' ? 'grid' : isDerived ? nextOrigin : ds.role;
    const stamp = formatShortStamp(meta.created_utc || ds.modifiedAt);
    let displayLabel = ds.name;
    if (meta.action === 'forecast') {
      displayLabel = ['Persistence', meta.variable, stamp].filter(Boolean).join(' · ');
    } else if (nextOrigin === 'derived_qc' && meta.variable) {
      displayLabel = stamp ? `qc(${meta.variable}) · ${stamp}` : `qc(${meta.variable})`;
    } else if (nextOrigin === 'derived_subset') {
      displayLabel = stamp ? `${ds.name} · ${stamp}` : ds.name;
    }
    return {
      ...ds,
      origin: nextOrigin,
      role: nextRole,
      isDerived,
      kind: isDerived ? nextOrigin : ds.kind,
      runAction: meta.action,
      runCreatedAt: meta.created_utc,
      runVariable: meta.variable || undefined,
      sourceFile: meta.source_file || undefined,
      displayLabel,
    };
  }

  const enrichedPrimary = primaryDatasets
    .map(enrichWithManifest)
    .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  const enrichedDerived = derivedDatasets
    .map(enrichWithManifest)
    .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));

  // Re-bucket in case manifest elevated/demoted an entry
  const finalPrimary = [];
  const finalDerived = [];
  for (const ds of [...enrichedPrimary, ...enrichedDerived]) {
    if (ds.isDerived) {
      if (finalDerived.length < maxDerived) finalDerived.push(ds);
    } else if (finalPrimary.length < maxPrimary) {
      finalPrimary.push(ds);
    }
  }

  manifests.sort((a, b) => String(b.created_utc || '').localeCompare(String(a.created_utc || '')));
  return { root, datasets: [...finalPrimary, ...finalDerived], manifests: manifests.slice(0, 25) };
}
