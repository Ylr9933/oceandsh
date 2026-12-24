import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function run(cmd, args, label, optional = false) {
  const res = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  if (res.error || res.status !== 0) {
    if (optional) return false;
    throw new Error(`${label} failed (${res.error?.message || `exit ${res.status}`})`);
  }
  return true;
}

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
if (!existsSync(resolve(ROOT, 'node_modules'))) {
  run(npmCmd, ['install', '--no-audit', '--no-fund'], 'Install Node build dependencies');
}

run(process.execPath, [resolve(ROOT, 'scripts/build.mjs')], 'Build Ocean Studio frontend bundle');
run(process.execPath, [resolve(ROOT, 'scripts/setup.mjs')], 'Prepare scientific Python runtime');

const dshCmd = process.env.DSH_BIN || (process.platform === 'win32' ? 'dsh.cmd' : 'dsh');
const installed = run(dshCmd, ['plugin', '--profile', 'web', 'add', ROOT], 'Register OceanDSH in DSH web profile', true);

if (installed) {
  console.log('\nOceanGPT for DSH (v0.2.0) installed into DSH web profile.');
  console.log('Launch DeepSeek Harness (`dsh web`), open any conversation, and click "OceanGPT" in the header.');
} else {
  console.log('\nOceanGPT for DSH (v0.2.0) build & Python environment are ready.');
  console.log(`To install into DSH manually, open Plugins -> Add Plugin and enter:\n  ${ROOT}`);
}
