import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const VENV_PYTHON = join(
  PLUGIN_ROOT,
  '.venv',
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
);

export function resolvePythonExecutable() {
  if (process.env.OCEANDSH_PYTHON) return process.env.OCEANDSH_PYTHON;
  if (existsSync(VENV_PYTHON)) return VENV_PYTHON;
  return null;
}

function buildEnv(action) {
  const exe = resolvePythonExecutable();
  const basePath = process.env.PATH || '';
  const pathPrefix = exe ? `${dirname(exe)}${delimiter}` : '';
  const env = {
    ...process.env,
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    PYTHONPATH: join(PLUGIN_ROOT, 'python'),
    PATH: `${pathPrefix}${basePath}`,
  };
  if (action !== 'oceangraph') {
    delete env.OCEANGRAPH_API_KEY;
    delete env.OCEANGRAPH_LLM_API_KEY;
  }
  return env;
}

async function runViaChildProcess(executable, argv, cwd, stdinData, env, signal) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(executable, argv, {
      cwd,
      env,
      shell: false,
      windowsHide: true,
    });
    const stdoutChunks = [];
    const stderrChunks = [];
    let settled = false;
    const maxBytes = 12 * 1024 * 1024;
    let stdoutBytes = 0;

    const onAbort = () => {
      if (!settled) {
        child.kill();
        settled = true;
        rejectPromise(new Error('Operation aborted.'));
      }
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', chunk => {
      stdoutBytes += chunk.length;
      if (stdoutBytes <= maxBytes) stdoutChunks.push(chunk);
    });
    child.stderr.on('data', chunk => {
      if (stderrChunks.reduce((acc, c) => acc + c.length, 0) < 32768) stderrChunks.push(chunk);
    });
    child.on('error', err => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      rejectPromise(err);
    });
    child.on('close', code => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      resolvePromise({
        exitCode: code ?? 1,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
      });
    });

    child.stdin.end(stdinData, 'utf8');
  });
}

/**
 * Execute an OceanDSH Python engine action via DSH subprocess service or Node fallback.
 */
export async function executePythonAction(subprocess, action, params = {}, options = {}) {
  const cwd = options.cwd || process.cwd();
  const signal = options.signal;
  signal?.throwIfAborted?.();

  const executable = resolvePythonExecutable();
  if (!executable) {
    const err = new Error('Python scientific runtime is not initialized. Click "Setup Runtime" in Ocean Studio or run `npm run setup`.');
    err.code = 'RUNTIME_MISSING';
    throw err;
  }

  const requestPayload = JSON.stringify({ action, ...params, cwd });
  const argv = [executable, '-P', '-m', 'oceandsh.cli'];
  const env = buildEnv(action);

  let exitCode;
  let stdoutText;
  let stderrText;

  if (subprocess && typeof subprocess.spawn === 'function') {
    const handle = subprocess.spawn({
      argv,
      cwd,
      signal,
      graceMs: 1500,
      env,
      stdio: {
        stdin: { data: requestPayload },
        stdout: { maxBytes: 12 * 1024 * 1024 },
        stderr: { maxBytes: 32768 },
      },
    });
    const done = await handle.done;
    signal?.throwIfAborted?.();
    const out = handle.collected.stdout.readFrom(0);
    if (out.lossy) throw new Error('Response payload exceeded 12 MB limit. Select a smaller spatial/time subset.');
    exitCode = done.exitCode;
    stdoutText = out.text;
    stderrText = handle.collected.stderr.readFrom(0).text;
  } else {
    const res = await runViaChildProcess(executable, argv.slice(1), cwd, requestPayload, env, signal);
    exitCode = res.exitCode;
    stdoutText = res.stdout;
    stderrText = res.stderr;
  }

  const trimmed = (stdoutText || '').trim();
  if (!trimmed) {
    throw new Error(`Python engine produced no output (exit ${exitCode}). ${stderrText.slice(-600)}`.trim());
  }

  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error(`Invalid JSON from Python engine: ${trimmed.slice(0, 300)}`);
  }

  if ((parsed.status === 'error' && !parsed.manifest) || exitCode !== 0) {
    const msg = parsed.error?.message || parsed.error || `Scientific action '${action}' failed.`;
    const err = new Error(msg);
    err.code = parsed.error?.type || 'ENGINE_ERROR';
    throw err;
  }

  return parsed;
}
