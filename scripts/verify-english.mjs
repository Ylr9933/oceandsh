import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const IGNORE_DIRS = new Set(['.git', '.local', '.venv', 'node_modules', 'artifacts', 'build', 'dist', '__pycache__', '.pytest_cache', '.ruff_cache']);
const IGNORE_FILES = new Set(['package-lock.json']);
const TEXT_EXT = /\.(js|mjs|cjs|ts|tsx|css|json|py|md|yml|yaml|svg|toml|txt|html)$/i;
const CJK_RE = /[\u3400-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF00-\uFFEF]/;

const violations = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (IGNORE_DIRS.has(name) || IGNORE_FILES.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      walk(full);
      continue;
    }
    if (!TEXT_EXT.test(name)) continue;
    const rel = relative(ROOT, full).replace(/\\/g, '/');
    if (rel === 'client/dist/panel.js' || rel === 'client/i18n/zh.ts') continue;
    const text = readFileSync(full, 'utf8');
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (CJK_RE.test(lines[i])) {
        violations.push(`${rel}:${i + 1}: non-English character detected`);
        break;
      }
    }
  }
}

walk(ROOT);

if (violations.length > 0) {
  console.error('English-only repository gate failed:\n' + violations.join('\n'));
  process.exit(1);
}

console.log('English-only gate passed: zero CJK characters in repository sources.');
