import type {
  AuthStatus,
  AuditEvent,
  AutomationItem,
  AutomationRunResult,
  Conversation,
  ConversationSummary,
  JamesSettings,
  OllamaStatus,
  PermissionLevel,
  PermissionRule,
  SystemTelemetry,
} from '../types';

// Token mantido exclusivamente em memoria (nunca localStorage/sessionStorage)
let memoryToken: string | null = null;

export function setSessionToken(token: string | null) {
  memoryToken = token;
}

export function getSessionToken(): string | null {
  return memoryToken;
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'JamesWeb',
    ...(extra || {}),
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }
  return headers;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    credentials: 'same-origin',
    headers: authHeaders({
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers as Record<string, string> | undefined),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof data === 'object' && data && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `Erro HTTP ${res.status}`;
    throw new ApiError(msg, res.status);
  }
  return data as T;
}

export const api = {
  authStatus: () => requestJson<AuthStatus>('/api/auth/status'),
  setupPassword: (username: string, password: string, confirm: string) =>
    requestJson<{ ok: boolean; token: string }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ username, password, confirm }),
    }),
  login: (username: string, password: string) =>
    requestJson<{ ok: boolean; token: string }>('/api/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () =>
    requestJson<{ ok: boolean }>('/api/logout', {
      method: 'POST',
    }),
  changePassword: (currentPassword: string, newPassword: string, confirmPassword: string) =>
    requestJson<{ ok: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
    }),

  telemetry: () => requestJson<SystemTelemetry>('/api/system/telemetry'),
  ollamaStatus: () => requestJson<OllamaStatus>('/api/ollama/status'),

  getSettings: () => requestJson<JamesSettings>('/api/settings'),
  updateSettings: (settings: Partial<JamesSettings>) =>
    requestJson<JamesSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  getPermissions: () => requestJson<PermissionRule[]>('/api/permissions'),
  updatePermission: (id: string, data: { level?: PermissionLevel; scope?: string }) =>
    requestJson<PermissionRule>(`/api/permissions/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  lockAllPermissions: () =>
    requestJson<PermissionRule[]>('/api/permissions/lock-all', {
      method: 'POST',
    }),

  getAutomations: () => requestJson<AutomationItem[]>('/api/automations'),
  createAutomation: (payload: Partial<AutomationItem>) =>
    requestJson<AutomationItem>('/api/automations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateAutomation: (id: string, payload: Partial<AutomationItem>) =>
    requestJson<AutomationItem>(`/api/automations/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteAutomation: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/automations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  runAutomation: async (id: string, confirmed = false): Promise<AutomationRunResult> => {
    const res = await fetch(`/api/automations/${encodeURIComponent(id)}/run`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ confirmed }),
    });
    const data = (await res.json().catch(() => ({}))) as AutomationRunResult;
    if (res.status === 401) {
      throw new ApiError(data.error || 'Sessão expirada.', 401);
    }
    return data;
  },

  listConversations: () => requestJson<ConversationSummary[]>('/api/conversations'),
  getConversation: (id: string) => requestJson<Conversation>(`/api/conversations/${encodeURIComponent(id)}`),
  createConversation: (title?: string, model?: string) =>
    requestJson<Conversation>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ title, model }),
    }),
  renameConversation: (id: string, title: string) =>
    requestJson<Conversation>(`/api/conversations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    }),
  deleteConversation: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getAudit: (category = 'all', q = '') => {
    const params = new URLSearchParams();
    if (category && category !== 'all') params.set('category', category);
    if (q.trim()) params.set('q', q.trim());
    const qs = params.toString();
    return requestJson<AuditEvent[]>(`/api/audit${qs ? `?${qs}` : ''}`);
  },
  clearAudit: () => requestJson<{ ok: boolean }>('/api/audit', { method: 'DELETE' }),

  async streamChat(params: {
    conversationId?: string;
    model: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    attachmentName?: string;
    signal: AbortSignal;
    onChunk: (token: string) => void;
  }): Promise<boolean> {
    const res = await fetch('/api/chat', {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        conversationId: params.conversationId,
        model: params.model,
        messages: params.messages,
        attachmentName: params.attachmentName,
      }),
      signal: params.signal,
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      const msg =
        typeof data === 'object' && data && 'error' in data && typeof data.error === 'string'
          ? data.error
          : `Erro HTTP ${res.status}`;
      throw new ApiError(msg, res.status);
    }

    if (!res.body) {
      throw new ApiError('Stream indisponível.', 500);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let gotAny = false;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const parsed = JSON.parse(line) as { message?: { content?: string }; error?: string };
          if (parsed.error) {
            throw new ApiError(parsed.error, 502);
          }
          if (parsed.message?.content) {
            gotAny = true;
            params.onChunk(parsed.message.content);
          }
        } catch (err) {
          if (err instanceof ApiError) throw err;
        }
      }
    }

    if (buf.trim()) {
      try {
        const parsed = JSON.parse(buf) as { message?: { content?: string } };
        if (parsed.message?.content) {
          gotAny = true;
          params.onChunk(parsed.message.content);
        }
      } catch {
        // Ignora sobra incompleta
      }
    }

    return gotAny;
  },
};

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const gb = bytes / (1024 ** 3);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${(bytes / (1024 ** 2)).toFixed(0)} MB`;
}

export function formatUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s}s`;
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
