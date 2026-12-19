import React, { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { JamesSettings } from '../types';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: JamesSettings;
  envOverride: boolean;
  onSettingsSaved: (next: JamesSettings) => void;
  onUnauthorized: () => void;
  onToast: (msg: string, tone?: 'info' | 'error') => void;
}

const VOSTRO_ENV_SNIPPET = `PORT=3100
OLLAMA_HOST=127.0.0.1
OLLAMA_PORT=11434
JAMES_MODEL=james
JAMES_USERNAME=admin
JAMES_PASSWORD=defina-uma-senha-forte-aqui`;

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  settings,
  envOverride,
  onSettingsSaved,
  onUnauthorized,
  onToast,
}) => {
  const [tab, setTab] = useState<'model' | 'security' | 'deploy'>('model');
  const [draft, setDraft] = useState<JamesSettings>(settings);
  const [saving, setSaving] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  React.useEffect(() => {
    if (open) {
      setDraft(settings);
      setPwError('');
    }
  }, [open, settings]);

  if (!open) return null;

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await api.updateSettings(draft);
      onSettingsSaved(updated);
      onToast('Configurações salvas.');
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else onToast(err instanceof Error ? err.message : 'Erro ao salvar.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    if (newPassword.length < 10) {
      setPwError('A nova senha precisa ter pelo menos 10 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('As novas senhas não conferem.');
      return;
    }
    setPwSaving(true);
    try {
      await api.changePassword(currentPassword, newPassword, confirmPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onToast('Senha atualizada com sucesso.');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && err.message.includes('Sessão')) {
        onUnauthorized();
      } else {
        setPwError(err instanceof Error ? err.message : 'Não foi possível alterar a senha.');
      }
    } finally {
      setPwSaving(false);
    }
  };

  const copyEnv = async () => {
    try {
      await navigator.clipboard.writeText(VOSTRO_ENV_SNIPPET);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onToast('Não foi possível copiar.', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="jw-surface flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl">
        <div className="flex items-center justify-between border-b border-[var(--jw-border)] px-6 py-4">
          <h2 className="font-display text-lg font-semibold">Configurações</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-[var(--jw-muted)] hover:bg-[var(--jw-surface-alt)] hover:text-[var(--jw-ink)]"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-1 border-b border-[var(--jw-border)] bg-[var(--jw-bg)] px-6 py-2">
          {(
            [
              { id: 'model', label: 'Modelo & IA' },
              { id: 'security', label: 'Segurança' },
              { id: 'deploy', label: 'Rodar no Vostro' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === t.id
                  ? 'bg-[var(--jw-gold-soft)] text-[var(--jw-ink)]'
                  : 'text-[var(--jw-muted)] hover:text-[var(--jw-ink)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {tab === 'model' && (
            <form onSubmit={handleSaveSettings} className="space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium">Modelo padrão do Ollama</label>
                  <input
                    type="text"
                    value={draft.defaultModel}
                    onChange={(e) => setDraft({ ...draft, defaultModel: e.target.value })}
                    className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-2 font-mono-tech text-sm focus:border-[var(--jw-gold)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Manter na memória (keep_alive)</label>
                  <input
                    type="text"
                    value={draft.keepAlive}
                    onChange={(e) => setDraft({ ...draft, keepAlive: e.target.value })}
                    placeholder="2m, 5m, 10m, 0"
                    className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-2 font-mono-tech text-sm focus:border-[var(--jw-gold)] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 flex justify-between text-xs font-medium">
                    <span>Temperatura</span>
                    <span className="font-mono-tech text-[var(--jw-muted)]">{draft.temperature}</span>
                  </label>
                  <input
                    type="range"
                    min="0"
                    max="1.5"
                    step="0.05"
                    value={draft.temperature}
                    onChange={(e) => setDraft({ ...draft, temperature: Number(e.target.value) })}
                    className="mt-2 w-full accent-[var(--jw-gold)]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Janela de contexto</label>
                  <input
                    type="number"
                    min={512}
                    max={32768}
                    step={512}
                    value={draft.numCtx}
                    onChange={(e) => setDraft({ ...draft, numCtx: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-2 font-mono-tech text-sm focus:border-[var(--jw-gold)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Mensagens no histórico</label>
                  <input
                    type="number"
                    min={4}
                    max={50}
                    value={draft.maxHistory}
                    onChange={(e) => setDraft({ ...draft, maxHistory: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-2 font-mono-tech text-sm focus:border-[var(--jw-gold)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium">Instruções base do James Web</label>
                <textarea
                  rows={4}
                  value={draft.systemPrompt}
                  onChange={(e) => setDraft({ ...draft, systemPrompt: e.target.value })}
                  className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-2 text-sm leading-relaxed focus:border-[var(--jw-gold)] focus:outline-none"
                />
              </div>

              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] p-3.5 text-sm">
                <input
                  type="checkbox"
                  checked={draft.injectPermissionsContext}
                  onChange={(e) => setDraft({ ...draft, injectPermissionsContext: e.target.checked })}
                  className="mt-0.5 h-4 w-4 accent-[var(--jw-gold)]"
                />
                <span>
                  <span className="block font-medium">Incluir resumo das permissões no contexto</span>
                  <span className="mt-0.5 block text-xs text-[var(--jw-muted)]">
                    Informa automaticamente ao modelo quais ações estão permitidas, pedem confirmação ou estão bloqueadas.
                  </span>
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[var(--jw-border)] px-4 py-2 text-xs font-medium hover:bg-[var(--jw-surface-alt)]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="jw-btn-primary rounded-lg px-4 py-2 text-xs font-semibold"
                >
                  {saving ? 'Salvando…' : 'Salvar alterações'}
                </button>
              </div>
            </form>
          )}

          {tab === 'security' && (
            <div className="space-y-4">
              {envOverride ? (
                <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-4 text-sm leading-relaxed">
                  A senha atual é gerenciada pela variável de ambiente{' '}
                  <span className="font-mono-tech">JAMES_PASSWORD</span>. Para alterá-la, atualize o valor no arquivo{' '}
                  <span className="font-mono-tech">.env</span> ou no painel de segredos e reinicie o servidor.
                </div>
              ) : (
                <form onSubmit={handleChangePassword} className="space-y-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium">Senha atual</label>
                    <input
                      type="password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-2 text-sm focus:border-[var(--jw-gold)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium">Nova senha (mínimo 10 caracteres)</label>
                    <input
                      type="password"
                      required
                      minLength={10}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-2 text-sm focus:border-[var(--jw-gold)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium">Repita a nova senha</label>
                    <input
                      type="password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-2 text-sm focus:border-[var(--jw-gold)] focus:outline-none"
                    />
                  </div>

                  {pwError && (
                    <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                      {pwError}
                    </div>
                  )}

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={pwSaving}
                      className="jw-btn-primary rounded-lg px-4 py-2 text-xs font-semibold"
                    >
                      {pwSaving ? 'Atualizando…' : 'Atualizar senha'}
                    </button>
                  </div>
                </form>
              )}
              <p className="text-xs leading-relaxed text-[var(--jw-muted)]">
                Ao trocar a senha, todas as outras sessões abertas em outros navegadores são encerradas automaticamente.
              </p>
            </div>
          )}

          {tab === 'deploy' && (
            <div className="space-y-4 text-sm leading-relaxed">
              <p className="text-[var(--jw-muted)]">
                Para rodar esta central direto no seu Dell Vostro conectada ao Ollama local na porta 3100:
              </p>

              <div className="overflow-hidden rounded-lg border border-[var(--jw-border)] bg-[#080d14] text-[#dce7f3]">
                <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2 text-xs">
                  <span className="font-mono-tech text-[#8ca3ba]">.env</span>
                  <button
                    type="button"
                    onClick={copyEnv}
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs hover:bg-white/10"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copiado' : 'Copiar'}
                  </button>
                </div>
                <pre className="overflow-x-auto p-3.5 text-xs font-mono-tech leading-relaxed">
                  <code>{VOSTRO_ENV_SNIPPET}</code>
                </pre>
              </div>

              <div className="space-y-2 rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] p-4 text-xs font-mono-tech">
                <p>1. npm install</p>
                <p>2. npm run build</p>
                <p>3. NODE_ENV=production npm start</p>
                <p className="pt-1 font-sans text-[var(--jw-muted)]">
                  Os dados de conversas, permissões, automações e log ficam salvos em <span className="font-mono-tech">.james-data/</span> na própria pasta do projeto.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
