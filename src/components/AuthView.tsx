import React, { useState } from 'react';
import { Eye, EyeOff, Moon, Sun } from 'lucide-react';
import { api, setSessionToken } from '../lib/api';
import { WebbReactor } from './WebbReactor';

interface AuthViewProps {
  configured: boolean;
  envOverride: boolean;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onAuthenticated: () => void;
}

const BACKDROP_IMG = '/src/assets/images/jwst_login_backdrop_1797717013927.jpg';

export const AuthView: React.FC<AuthViewProps> = ({
  configured,
  theme,
  onToggleTheme,
  onAuthenticated,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  const isSetup = !configured;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (isSetup) {
        if (username.trim().length < 2) {
          setError('Informe um usuário válido.');
          setLoading(false);
          return;
        }
        if (password.length < 10) {
          setError('Mínimo 10 caracteres.');
          setLoading(false);
          return;
        }
        if (password !== confirm) {
          setError('As senhas não conferem.');
          setLoading(false);
          return;
        }
        const res = await api.setupPassword(username.trim(), password, confirm);
        setSessionToken(res.token);
      } else {
        const res = await api.login(username.trim(), password);
        setSessionToken(res.token);
      }
      setPassword('');
      setConfirm('');
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao entrar.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-observatory-grid p-6">
      {!imgFailed && (
        <img
          src={BACKDROP_IMG}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`pointer-events-none absolute inset-0 h-full w-full object-cover object-center transition-opacity ${
            theme === 'dark' ? 'opacity-28' : 'opacity-10'
          }`}
        />
      )}

      <button
        type="button"
        onClick={onToggleTheme}
        className="absolute right-5 top-5 z-10 inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--jw-border)] bg-[var(--jw-surface)]/80 text-[var(--jw-muted)] backdrop-blur-sm transition-colors hover:text-[var(--jw-ink)]"
        aria-label={theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'}
      >
        {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>

      <div className="relative z-10 w-full max-w-sm rounded-xl border border-[var(--jw-border)] bg-[var(--jw-surface)]/92 p-8 backdrop-blur-md">
        <div className="mb-7 flex flex-col items-center gap-3 text-center">
          <WebbReactor size={58} active={loading} />
          <h1 className="font-display text-2xl font-semibold tracking-[0.22em]">JAMES WEB</h1>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="jw-username" className="block text-sm font-medium">
              Usuário
            </label>
            <input
              id="jw-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoFocus
              required
              className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3.5 py-2.5 text-[15px] transition-colors focus:border-[var(--jw-gold)] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="jw-password" className="block text-sm font-medium">
              Senha
            </label>
            <div className="relative">
              <input
                id="jw-password"
                type={showPw ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                required
                minLength={isSetup ? 10 : 1}
                className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3.5 py-2.5 pr-11 text-[15px] transition-colors focus:border-[var(--jw-gold)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-[var(--jw-muted)] hover:text-[var(--jw-ink)]"
                aria-label={showPw ? 'Ocultar senha' : 'Mostrar senha'}
              >
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {isSetup && (
            <div className="space-y-1.5">
              <label htmlFor="jw-confirm" className="block text-sm font-medium">
                Confirmar senha
              </label>
              <input
                id="jw-confirm"
                type={showPw ? 'text' : 'password'}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                required
                className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3.5 py-2.5 text-[15px] transition-colors focus:border-[var(--jw-gold)] focus:outline-none"
              />
            </div>
          )}

          {error && (
            <p role="alert" className="text-center text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="jw-btn-primary mt-2 w-full rounded-lg px-4 py-2.5 text-sm font-semibold"
          >
            {loading ? 'Aguarde…' : isSetup ? 'Salvar' : 'Entrar'}
          </button>
        </form>
      </div>
    </div>
  );
};
