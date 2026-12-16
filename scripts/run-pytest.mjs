import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VENV_PY = process.platform === 'win32'
  ? join(ROOT, '.venv', 'Scripts', 'python.exe')
  : join(ROOT, '.venv', 'bin', 'python');
const py = process.env.OCEANDSH_PYTHON || (existsSync(VENV_PY) ? VENV_PY : (process.platform === 'win32' ? 'python' : 'python3'));

const res = spawnSync(py, ['-m', 'pytest', '-q', ...process.argv.slice(2)], {
  cwd: ROOT,
  stdio: 'inherit',
  shell: false,
});
process.exit(res.status ?? 1);
