import React, { useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Plus,
  RefreshCw,
  Settings,
  Shield,
  Sun,
  Workflow,
  X,
} from 'lucide-react';
import { api, ApiError, setSessionToken } from './lib/api';
import type { JamesSettings, NavSection, OllamaStatus } from './types';
import { AuthView } from './components/AuthView';
import { ChatView } from './components/ChatView';
import { SystemView } from './components/SystemView';
import { PermissionsView } from './components/PermissionsView';
import { AutomationsView } from './components/AutomationsView';
import { ActivityView } from './components/ActivityView';
import { SettingsModal } from './components/SettingsModal';
import { WebbReactor } from './components/WebbReactor';

const DEFAULT_SETTINGS: JamesSettings = {
  defaultModel: 'james',
  temperature: 0.7,
  numCtx: 4096,
  keepAlive: '5m',
  systemPrompt: '',
  injectPermissionsContext: true,
  maxHistory: 16,
};

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'chat', label: 'Conversa', icon: MessageSquare },
  { id: 'system', label: 'Sistema', icon: Cpu },
  { id: 'permissions', label: 'Permissões', icon: Shield },
  { id: 'automations', label: 'Automações', icon: Workflow },
  { id: 'activity', label: 'Atividade', icon: Activity },
];

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = window.localStorage.getItem('jw-theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  const [checkingAuth, setCheckingAuth] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [envOverride, setEnvOverride] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);

  const [section, setSection] = useState<NavSection>('chat');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [settings, setSettings] = useState<JamesSettings>(DEFAULT_SETTINGS);
  const [ollama, setOllama] = useState<OllamaStatus | null>(null);
  const [newChatSignal, setNewChatSignal] = useState(0);
  const [sysRefreshSignal, setSysRefreshSignal] = useState(0);
  const [createAutoSignal, setCreateAutoSignal] = useState(0);

  const [toast, setToast] = useState<{ msg: string; tone: 'info' | 'error' } | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    window.localStorage.setItem('jw-theme', theme);
  }, [theme]);

  const showToast = (msg: string, tone: 'info' | 'error' = 'info') => {
    setToast({ msg, tone });
  };

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const checkAuth = async () => {
    try {
      const status = await api.authStatus();
      setConfigured(status.configured);
      setEnvOverride(status.envOverride);
      setAuthenticated(status.authenticated);
    } catch {
      setAuthenticated(false);
    } finally {
      setCheckingAuth(false);
    }
  };

  useEffect(() => {
    checkAuth();
  }, []);

  const loadBootstrap = async () => {
    try {
      const [s, o] = await Promise.all([api.getSettings(), api.ollamaStatus()]);
      setSettings(s);
      setOllama(o);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setSessionToken(null);
        setAuthenticated(false);
      }
    }
  };

  const refreshOllama = async () => {
    try {
      const o = await api.ollamaStatus();
      setOllama(o);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setSessionToken(null);
        setAuthenticated(false);
      }
    }
  };

  useEffect(() => {
    if (authenticated) {
      loadBootstrap();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticated]);

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Continua limpando sessao local
    }
    setSessionToken(null);
    setAuthenticated(false);
    setSettingsOpen(false);
    setSection('chat');
  };

  const handleUnauthorized = () => {
    setSessionToken(null);
    setAuthenticated(false);
    showToast('Sua sessão expirou. Faça login novamente.', 'error');
  };

  if (checkingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-observatory-grid">
        <div className="flex flex-col items-center gap-4">
          <WebbReactor size={56} active />
          <p className="font-display text-sm tracking-[0.22em] text-[var(--jw-muted)]">JAMES WEB</p>
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <AuthView
        configured={configured}
        envOverride={envOverride}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onAuthenticated={() => {
          setConfigured(true);
          setAuthenticated(true);
        }}
      />
    );
  }

  const activeNav = NAV_ITEMS.find((i) => i.id === section)!;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-observatory-grid">
      {/* Navegação lateral */}
      <aside
        className={`${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        } fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-[var(--jw-border)] bg-[var(--jw-surface)] transition-transform duration-200 md:static md:z-auto md:shrink-0`}
      >
        <div className="flex h-16 items-center justify-between border-b border-[var(--jw-border)] px-5">
          <button
            type="button"
            onClick={() => setSection('chat')}
            className="flex items-center gap-3 whitespace-nowrap shrink-0"
          >
            <WebbReactor size={30} />
            <span className="font-display text-[15px] font-semibold tracking-[0.2em]">JAMES WEB</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="rounded p-1 text-[var(--jw-muted)] md:hidden"
            aria-label="Fechar menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Navegação principal">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  setMobileNavOpen(false);
                }}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--jw-gold-soft)] text-[var(--jw-ink)]'
                    : 'text-[var(--jw-muted)] hover:bg-[var(--jw-surface-alt)] hover:text-[var(--jw-ink)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[var(--jw-border)] p-3 space-y-1">
          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-[var(--jw-muted)] transition-colors hover:bg-[var(--jw-surface-alt)] hover:text-[var(--jw-ink)] whitespace-nowrap shrink-0"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            <span>{theme === 'dark' ? 'Tema claro' : 'Tema escuro'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-[var(--jw-muted)] transition-colors hover:bg-[var(--jw-surface-alt)] hover:text-[var(--jw-ink)] whitespace-nowrap shrink-0"
          >
            <Settings className="h-4 w-4" />
            <span>Configurações</span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-[var(--jw-muted)] transition-colors hover:bg-red-500/10 hover:text-red-600 dark:hover:text-red-400 whitespace-nowrap shrink-0"
          >
            <LogOut className="h-4 w-4" />
            <span>Sair</span>
          </button>
        </div>
      </aside>

      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Área principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Cabeçalho 1 linha, 3 zonas */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-6 border-b border-[var(--jw-border)] bg-[var(--jw-surface)] px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--jw-border)] text-[var(--jw-muted)] md:hidden"
              aria-label="Abrir menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="font-display text-lg font-semibold tracking-tight whitespace-nowrap truncate">
              {activeNav.label}
            </h1>
          </div>

          <div className="hidden sm:flex items-center gap-2 text-xs font-mono-tech text-[var(--jw-muted)] whitespace-nowrap shrink-0">
            <span>{ollama?.online ? 'Ollama online' : 'Ollama offline'}</span>
            <span aria-hidden="true">·</span>
            <span>{settings.defaultModel}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {section === 'chat' && (
              <button
                type="button"
                onClick={() => setNewChatSignal((n) => n + 1)}
                className="jw-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Nova conversa
              </button>
            )}
            {section === 'system' && (
              <button
                type="button"
                onClick={() => setSysRefreshSignal((n) => n + 1)}
                className="jw-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Atualizar
              </button>
            )}
            {section === 'automations' && (
              <button
                type="button"
                onClick={() => setCreateAutoSignal((n) => n + 1)}
                className="jw-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Nova rotina
              </button>
            )}
            {(section === 'permissions' || section === 'activity') && (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="jw-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Configurar
              </button>
            )}
          </div>
        </header>

        {/* Conteúdo da seção ativa */}
        <main className="min-h-0 flex-1 overflow-hidden">
          {section === 'chat' && (
            <ChatView
              settings={settings}
              ollama={ollama}
              onUnauthorized={handleUnauthorized}
              onToast={showToast}
              newChatSignal={newChatSignal}
            />
          )}
          {section === 'system' && (
            <SystemView
              ollama={ollama}
              onRefreshOllama={refreshOllama}
              onUnauthorized={handleUnauthorized}
              refreshSignal={sysRefreshSignal}
            />
          )}
          {section === 'permissions' && (
            <PermissionsView onUnauthorized={handleUnauthorized} onToast={showToast} />
          )}
          {section === 'automations' && (
            <AutomationsView
              onUnauthorized={handleUnauthorized}
              onToast={showToast}
              createSignal={createAutoSignal}
            />
          )}
          {section === 'activity' && (
            <ActivityView onUnauthorized={handleUnauthorized} onToast={showToast} />
          )}
        </main>
      </div>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        envOverride={envOverride}
        onSettingsSaved={(next) => {
          setSettings(next);
          refreshOllama();
        }}
        onUnauthorized={handleUnauthorized}
        onToast={showToast}
      />

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 rounded-lg border px-4 py-2.5 text-sm shadow-lg ${
            toast.tone === 'error'
              ? 'border-red-500/40 bg-[#1a0c0e] text-red-200'
              : 'border-[var(--jw-border)] bg-[var(--jw-surface)] text-[var(--jw-ink)]'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
