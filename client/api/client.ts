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

export function patchSharedContext(patch: Record<string, unknown>) {
  return oceanApi('context', { body: { ...patch, updatedBy: 'studio' } }).catch(() => null);
}

export async function sendToAgent(
  ctx: any,
  sessionId: string | undefined,
  prompt: string,
  options: { autoSend?: boolean; inputActions?: { setDraft?: (text: string) => void; getDraft?: () => string } } = {},
): Promise<{ ok: boolean; sent?: boolean; error?: string }> {
  const autoSend = options.autoSend ?? true;

  if (autoSend && typeof ctx?.conversation?.send === 'function') {
    try {
      await ctx.conversation.send(prompt);
      if (sessionId) ctx.uiWorkspace?.openSession?.(sessionId);
      return { ok: true, sent: true };
    } catch {
      // Fallback gracefully to composer draft replacement
    }
  }

  if (sessionId && ctx?.sessions?.retain && ctx?.conversation?.input) {
    const retained = ctx.sessions.retain(sessionId, { source: 'oceandsh-studio' });
    try {
      if (autoSend && typeof ctx.conversation.input.for === 'function' && retained?.binding?.ctx) {
        try {
          const input = ctx.conversation.input.for(retained.binding.ctx);
          if (typeof input?.setDraft === 'function' && typeof input?.submit === 'function') {
            input.setDraft(prompt);
            input.submit(undefined, 'click');
            ctx.uiWorkspace?.openSession?.(sessionId);
            return { ok: true, sent: true };
          }
        } catch {
          // Fall back gracefully to composer draft initialization
        }
      }
      if (typeof ctx.conversation.input.for === 'function' && retained?.binding?.ctx) {
        try {
          const inp = ctx.conversation.input.for(retained.binding.ctx);
          if (!autoSend && typeof inp?.setDraft === 'function') {
            const existing = typeof inp.getDraft === 'function' ? String(inp.getDraft() || '').trim() : '';
            inp.setDraft(existing ? `${existing}\n${prompt}` : prompt);
            inp.focus?.();
            ctx.uiWorkspace?.openSession?.(sessionId);
            return { ok: true, sent: false };
          }
        } catch {
          // Fallback to requestDraftInitialization
        }
      }
      if (ctx.conversation.input.requestDraftInitialization) {
        const result = ctx.conversation.input.requestDraftInitialization(retained.binding, {
          prompt,
          whenDraftExists: 'ignore',
        });
        if (result !== 'applied') {
          return { ok: false, error: 'Composer already has an active draft — clear or send it first.' };
        }
        ctx.uiWorkspace?.openSession?.(sessionId);
        return { ok: true, sent: false };
      }
    } finally {
      retained.release();
    }
  }

  if (typeof options.inputActions?.setDraft === 'function') {
    const existing = typeof options.inputActions.getDraft === 'function' ? String(options.inputActions.getDraft() || '').trim() : '';
    options.inputActions.setDraft(!autoSend && existing ? `${existing}\n${prompt}` : prompt);
    return { ok: true, sent: false };
  }
  return { ok: false, error: 'Open an active conversation session to collaborate with the Agent.' };
}

export const stagePromptInSession = (
  ctx: any,
  sessionId: string | undefined,
  prompt: string,
  inputActions?: { setDraft?: (text: string) => void },
) => sendToAgent(ctx, sessionId, prompt, { autoSend: false, inputActions });

export function openStudioTab(ctx: any, params?: Record<string, unknown>) {
  try {
    ctx?.sidebarRight?.openTab?.('ocean-studio', params ? { params } : undefined);
  } catch {
    // Ignore when no session is mounted yet
  }
}

export function focusAgentChat(
  ctx: any,
  sessionId: string | undefined,
): { ok: boolean; error?: string } {
  if (sessionId && ctx?.sessions?.retain && ctx?.conversation?.input) {
    const retained = ctx.sessions.retain(sessionId, { source: 'oceandsh-studio' });
    try {
      ctx.uiWorkspace?.openSession?.(sessionId);
      if (typeof ctx.conversation.input.for === 'function' && retained?.binding?.ctx) {
        try {
          ctx.conversation.input.for(retained.binding.ctx)?.focus?.();
          return { ok: true };
        } catch {
          // Fall through to DOM fallback
        }
      }
    } finally {
      retained.release();
    }
  }
  if (typeof document !== 'undefined') {
    const el = document.querySelector<HTMLElement>('textarea:not([data-oceandsh-studio] *), [contenteditable="true"]');
    if (el) {
      el.focus();
      return { ok: true };
    }
  }
  return { ok: false, error: 'Open or start a chat session first.' };
}
