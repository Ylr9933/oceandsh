export interface ApiEnvelope<T = any> {
  ok: boolean;
  data: T | null;
  error: { message: string; code?: string } | null;
}

export async function oceanApi<T = any>(
  endpoint: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const method = options.method || (options.body !== undefined ? 'POST' : 'GET');
  const res = await fetch(`/api/oceandsh/${endpoint}`, {
    method,
    headers: method === 'POST' ? { 'content-type': 'application/json' } : undefined,
    body: method === 'POST' ? JSON.stringify(options.body ?? {}) : undefined,
    signal: options.signal,
  });
  const payload = (await res.json()) as ApiEnvelope<T>;
  if (!res.ok || !payload.ok || payload.data === null) {
    throw new Error(payload.error?.message || `OceanDSH request failed (${res.status})`);
  }
  return payload.data;
}

export function stagePromptInSession(
  ctx: any,
  sessionId: string | undefined,
  prompt: string,
  inputActions?: { setDraft?: (text: string) => void },
): { ok: boolean; error?: string } {
  if (sessionId && ctx?.sessions?.retain && ctx?.conversation?.input?.requestDraftInitialization) {
    const retained = ctx.sessions.retain(sessionId, { source: 'oceandsh-studio' });
    try {
      const result = ctx.conversation.input.requestDraftInitialization(retained.binding, {
        prompt,
        whenDraftExists: 'append',
      });
      if (result !== 'applied') {
        return { ok: false, error: 'Chat composer is currently busy submitting a message.' };
      }
      ctx.uiWorkspace?.openSession?.(sessionId);
      return { ok: true };
    } finally {
      retained.release();
    }
  }
  if (typeof inputActions?.setDraft === 'function') {
    inputActions.setDraft(prompt);
    return { ok: true };
  }
  return { ok: false, error: 'Open an active conversation session to stage a prompt.' };
}

export function openStudioTab(ctx: any, params?: Record<string, unknown>) {
  try {
    ctx?.sidebarRight?.openTab?.('ocean-studio', params ? { params } : undefined);
  } catch {
    // Ignore when no session is mounted yet
  }
}
