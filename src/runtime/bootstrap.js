import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PLUGIN_ROOT, VENV_PYTHON, executePythonAction, resolvePythonExecutable } from './python-bridge.js';

export function createRuntimeBootstrap(subprocess) {
  let state = {
    status: 'idle',
    logs: [],
    startedAt: null,
    finishedAt: null,
    error: null,
  };
  let activeChild = null;

  function appendLog(line) {
    if (!line) return;
    const lines = String(line).split(/\r?\n/).filter(Boolean);
    state.logs = [...state.logs, ...lines].slice(-120);
  }

  async function getStatus(signal) {
    const exe = resolvePythonExecutable();
    if (!exe || !existsSync(exe)) {
      return {
        ready: false,
        executable: null,
        bootstrap: { ...state },
        health: null,
      };
    }
    try {
      const res = await executePythonAction(subprocess, 'health', {}, { cwd: PLUGIN_ROOT, signal });
      return {
        ready: Boolean(res.summary?.ready),
        executable: exe,
        bootstrap: { ...state },
        health: { ...res.summary, api_key_configured: !!process.env.OCEANGRAPH_API_KEY?.trim() },
      };
    } catch (error) {
      return {
        ready: false,
        executable: exe,
        bootstrap: { ...state },
        health: { error: error.message },
      };
    }
  }

  function start(mirror) {
    if (state.status === 'running') {
      return { ...state };
    }
    state = {
      status: 'running',
      logs: [`Initializing OceanDSH scientific runtime in ${PLUGIN_ROOT}...`],
      startedAt: new Date().toISOString(),
      finishedAt: null,
      error: null,
    };

    const env = { ...process.env };
    if (mirror === 'cn' || mirror === 'tsinghua') {
      env.UV_INDEX_URL = 'https://pypi.tuna.tsinghua.edu.cn/simple';
      env.PIP_INDEX_URL = 'https://pypi.tuna.tsinghua.edu.cn/simple';
      appendLog('Using Tsinghua PyPI mirror.');
    }

    const setupScript = join(PLUGIN_ROOT, 'scripts', 'setup.mjs');
    const child = spawn(process.execPath, [setupScript], {
      cwd: PLUGIN_ROOT,
      env,
      shell: false,
      windowsHide: true,
    });
    activeChild = child;

    child.stdout.on('data', chunk => appendLog(chunk.toString('utf8')));
    child.stderr.on('data', chunk => appendLog(chunk.toString('utf8')));
    child.on('error', err => {
      activeChild = null;
      state.status = 'error';
      state.error = err.message;
      state.finishedAt = new Date().toISOString();
    });
    child.on('close', code => {
      activeChild = null;
      state.finishedAt = new Date().toISOString();
      if (code === 0 && existsSync(VENV_PYTHON)) {
        state.status = 'done';
        appendLog('Scientific Python environment is ready.');
      } else {
        state.status = 'error';
        state.error = `Setup exited with code ${code}.`;
      }
    });

    return { ...state };
  }

  function dispose() {
    if (activeChild) {
      activeChild.kill();
      activeChild = null;
    }
  }

  return { getStatus, start, dispose };
}
