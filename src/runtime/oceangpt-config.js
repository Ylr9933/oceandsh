import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const DEFAULT_API_BASE = 'https://api.oceangpt.org/v1';

function resolveConfigPath() {
  return process.env.OCEANGPT_CONFIG_PATH || join(homedir(), '.oceangpt', 'config.json');
}

function maskKey(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.length <= 8) return `${s.slice(0, 2)}••••`;
  return `${s.slice(0, 5)}••••${s.slice(-4)}`;
}

function readStoredFile() {
  const file = resolveConfigPath();
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getPublicOceanGptConfig() {
  const stored = readStoredFile();
  const envKey = String(process.env.OCEANGPT_API_KEY || '').trim();
  const fileKey = String(stored.apiKey || '').trim();
  const activeKey = envKey || fileKey;
  const source = envKey ? 'env' : (fileKey ? 'file' : 'none');

  const apiBase = String(process.env.OCEANGPT_API_BASE || stored.apiBase || DEFAULT_API_BASE).trim() || DEFAULT_API_BASE;
  const forecastEndpoint = String(process.env.OCEANGPT_FORECAST_URL || stored.forecastEndpoint || '').trim();
  const configured = Boolean(activeKey);
  const forecastBackendReady = Boolean(configured && forecastEndpoint);

  return {
    mode: configured ? 'oceangpt' : 'byok',
    configured,
    source,
    keyPreview: maskKey(activeKey),
    apiBase,
    forecastEndpoint,
    forecastBackendReady,
  };
}

export function saveOceanGptConfig(input = {}) {
  const file = resolveConfigPath();
  const stored = readStoredFile();
  const next = { ...stored };

  if (input.clear) {
    delete next.apiKey;
    delete next.forecastEndpoint;
    if (!input.apiBase) delete next.apiBase;
  } else {
    if (typeof input.apiKey === 'string') {
      const cleaned = input.apiKey.trim();
      if (cleaned) next.apiKey = cleaned;
      else delete next.apiKey;
    }
    if (typeof input.apiBase === 'string') {
      const base = input.apiBase.trim();
      if (base && !/^https?:\/\//i.test(base)) {
        throw new Error('OceanGPT API base URL must start with http:// or https://');
      }
      if (base) next.apiBase = base;
      else delete next.apiBase;
    }
    if (typeof input.forecastEndpoint === 'string') {
      const ep = input.forecastEndpoint.trim();
      if (ep && !/^https?:\/\//i.test(ep)) {
        throw new Error('Forecast endpoint URL must start with http:// or https://');
      }
      if (ep) next.forecastEndpoint = ep;
      else delete next.forecastEndpoint;
    }
  }

  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(next, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  if (process.platform !== 'win32') {
    try { chmodSync(file, 0o600); } catch { /* ignore */ }
  }
  return getPublicOceanGptConfig();
}
