import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VENV_DIR = join(ROOT, '.venv');
const VENV_PY = process.platform === 'win32'
  ? join(VENV_DIR, 'Scripts', 'python.exe')
  : join(VENV_DIR, 'bin', 'python');

function run(cmd, args, label) {
  const res = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', shell: false });
  if (res.error || res.status !== 0) {
    throw new Error(`${label} failed (${res.error?.message || `exit ${res.status}`})`);
  }
}

const hasUv = spawnSync('uv', ['--version'], { shell: false }).status === 0;
if (!existsSync(VENV_PY)) {
  if (hasUv) {
    run('uv', ['venv', '.venv', '--python', '3.12'], 'Create Python 3.12 venv with uv');
  } else {
    const pyCmd = process.platform === 'win32' ? 'python' : 'python3';
    run(pyCmd, ['-m', 'venv', '.venv'], 'Create Python venv');
  }
}

const extras = process.argv.slice(2).filter(Boolean);
const targets = ['.[test]', ...extras];
const siblingOceanGraph = resolve(ROOT, '..', 'OceanGraph', 'OceanGraph', 'oceangraph');
if (existsSync(join(siblingOceanGraph, 'pyproject.toml')) && !extras.includes(siblingOceanGraph)) {
  targets.push(siblingOceanGraph);
}

function runTry(cmd, args, label) {
  const res = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', shell: false });
  return !(res.error || res.status !== 0);
}

const tsMirror = 'https://pypi.tuna.tsinghua.edu.cn/simple';
if (hasUv) {
  const ok = runTry('uv', ['pip', 'install', '--python', VENV_PY, '-e', targets[0], ...targets.slice(1)], 'Install OceanGPT Python dependencies with uv');
  if (!ok) {
    console.log('Retrying Python package install with Tsinghua PyPI mirror...');
    run('uv', ['pip', 'install', '--index-url', tsMirror, '--python', VENV_PY, '-e', targets[0], ...targets.slice(1)], 'Install OceanGPT Python dependencies via Tsinghua mirror');
  }
} else {
  const ok = runTry(VENV_PY, ['-m', 'pip', 'install', '-e', targets[0], ...targets.slice(1)], 'Install OceanGPT Python dependencies with pip');
  if (!ok) {
    console.log('Retrying Python package install with Tsinghua PyPI mirror...');
    run(VENV_PY, ['-m', 'pip', 'install', '-i', tsMirror, '-e', targets[0], ...targets.slice(1)], 'Install OceanGPT Python dependencies via Tsinghua mirror');
  }
}

run(
  VENV_PY,
  ['-c', 'import oceandsh, numpy, scipy, xarray, netCDF4, h5netcdf, gsw, cmocean, matplotlib, pandas; print("OceanGPT Python runtime verified.")'],
  'Verify scientific Python imports',
);
