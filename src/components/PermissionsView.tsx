import React, { useEffect, useState } from 'react';
import { Lock, Search, ShieldAlert, Check } from 'lucide-react';
import { api, ApiError, formatDateTime } from '../lib/api';
import type { PermissionLevel, PermissionRule } from '../types';

interface PermissionsViewProps {
  onUnauthorized: () => void;
  onToast: (msg: string, tone?: 'info' | 'error') => void;
}

const LEVEL_OPTIONS: Array<{ value: PermissionLevel; label: string }> = [
  { value: 'blocked', label: 'Bloqueado' },
  { value: 'confirm', label: 'Confirmar' },
  { value: 'allowed', label: 'Permitido' },
];

const RISK_LABEL: Record<PermissionRule['risk'], string> = {
  low: 'Risco baixo',
  medium: 'Risco médio',
  high: 'Risco alto',
};

export const PermissionsView: React.FC<PermissionsViewProps> = ({ onUnauthorized, onToast }) => {
  const [rules, setRules] = useState<PermissionRule[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [editingScopeId, setEditingScopeId] = useState<string | null>(null);
  const [scopeDraft, setScopeDraft] = useState('');
  const [confirmLockAll, setConfirmLockAll] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getPermissions()
      .then(setRules)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) onUnauthorized();
        else onToast('Erro ao carregar permissões.', 'error');
      })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const categories = ['all', ...Array.from(new Set(rules.map((r) => r.category)))];

  const handleLevelChange = async (rule: PermissionRule, level: PermissionLevel) => {
    if (rule.level === level) return;
    try {
      const updated = await api.updatePermission(rule.id, { level });
      setRules((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      const names = { blocked: 'Bloqueado', confirm: 'Pedir confirmação', allowed: 'Permitido' };
      onToast(`${updated.name}: ${names[updated.level]}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else onToast('Não foi possível salvar a permissão.', 'error');
    }
  };

  const handleSaveScope = async (id: string) => {
    try {
      const updated = await api.updatePermission(id, { scope: scopeDraft });
      setRules((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setEditingScopeId(null);
      onToast('Escopo atualizado.');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else onToast('Erro ao atualizar escopo.', 'error');
    }
  };

  const handleLockAll = async () => {
    try {
      const updated = await api.lockAllPermissions();
      setRules(updated);
      setConfirmLockAll(false);
      onToast('Bloqueio de segurança ativado.');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else onToast('Erro ao aplicar bloqueio.', 'error');
    }
  };

  const filtered = rules.filter((r) => {
    const matchCat = category === 'all' || r.category === category;
    const q = search.trim().toLowerCase();
    const matchQ =
      !q ||
      r.name.toLowerCase().includes(q) ||
      r.description.toLowerCase().includes(q) ||
      r.scope.toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  const allowedCount = rules.filter((r) => r.level === 'allowed').length;
  const confirmCount = rules.filter((r) => r.level === 'confirm').length;
  const blockedCount = rules.filter((r) => r.level === 'blocked').length;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-6 p-6 sm:p-8">
        {/* Resumo e bloqueio rápido */}
        <div className="jw-surface flex flex-col gap-4 rounded-xl p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-xl font-semibold">Controle de acesso do James Web</h2>
            <p className="mt-1 text-sm text-[var(--jw-muted)]">
              Defina o que o assistente pode acessar automaticamente, pedir confirmação ou manter bloqueado no servidor.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-xs font-mono-tech text-[var(--jw-muted)]">
              <span className="text-emerald-600 dark:text-emerald-400">{allowedCount} permitidas</span>
              <span aria-hidden="true">·</span>
              <span className="text-amber-600 dark:text-amber-400">{confirmCount} pedir confirmação</span>
              <span aria-hidden="true">·</span>
              <span className="text-red-600 dark:text-red-400">{blockedCount} bloqueadas</span>
            </div>
          </div>

          {confirmLockAll ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleLockAll}
                className="rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 whitespace-nowrap shrink-0"
              >
                Confirmar bloqueio
              </button>
              <button
                type="button"
                onClick={() => setConfirmLockAll(false)}
                className="rounded-lg border border-[var(--jw-border)] px-3.5 py-2 text-xs font-medium hover:bg-[var(--jw-surface-alt)] whitespace-nowrap shrink-0"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmLockAll(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-500/20 whitespace-nowrap shrink-0"
            >
              <Lock className="h-3.5 w-3.5" />
              Bloquear tudo
            </button>
          )}
        </div>

        {/* Busca e filtro */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[var(--jw-border)] bg-[var(--jw-surface)] p-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  category === cat
                    ? 'bg-[var(--jw-gold-soft)] text-[var(--jw-ink)]'
                    : 'text-[var(--jw-muted)] hover:text-[var(--jw-ink)]'
                }`}
              >
                {cat === 'all' ? 'Todas' : cat}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--jw-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar permissão…"
              className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-surface)] py-2 pl-9 pr-3 text-sm focus:border-[var(--jw-gold)] focus:outline-none"
            />
          </div>
        </div>

        {/* Lista de regras */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="jw-surface h-24 animate-pulse rounded-xl" />
            ))}
          </div>
        ) : (
          <div className="jw-surface divide-y divide-[var(--jw-border)] rounded-xl overflow-hidden">
            {filtered.map((rule) => (
              <div key={rule.id} className="p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-base font-semibold">{rule.name}</h3>
                    <span className="text-xs text-[var(--jw-muted)]" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-xs text-[var(--jw-muted)]">{rule.category}</span>
                    <span className="text-xs text-[var(--jw-muted)]" aria-hidden="true">
                      ·
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-medium ${
                        rule.risk === 'high'
                          ? 'text-red-600 dark:text-red-400'
                          : rule.risk === 'medium'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-[var(--jw-muted)]'
                      }`}
                    >
                      {rule.risk === 'high' && <ShieldAlert className="h-3 w-3" />}
                      {RISK_LABEL[rule.risk]}
                    </span>
                  </div>

                  <p className="text-sm text-[var(--jw-muted)] leading-relaxed">{rule.description}</p>

                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                    <span className="text-[var(--jw-muted)]">Escopo:</span>
                    {editingScopeId === rule.id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={scopeDraft}
                          onChange={(e) => setScopeDraft(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && handleSaveScope(rule.id)}
                          className="rounded border border-[var(--jw-gold)] bg-[var(--jw-bg)] px-2 py-0.5 font-mono-tech text-xs focus:outline-none"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveScope(rule.id)}
                          className="inline-flex items-center gap-1 rounded bg-[var(--jw-gold-soft)] px-2 py-0.5 font-medium text-[var(--jw-ink)]"
                        >
                          <Check className="h-3 w-3" />
                          Salvar
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingScopeId(null)}
                          className="text-[var(--jw-muted)] hover:text-[var(--jw-ink)]"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingScopeId(rule.id);
                          setScopeDraft(rule.scope);
                        }}
                        className="font-mono-tech underline decoration-dashed underline-offset-4 hover:text-[var(--jw-gold)]"
                        title="Clique para editar o escopo"
                      >
                        {rule.scope}
                      </button>
                    )}
                    <span className="text-[var(--jw-muted)]" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono-tech text-[var(--jw-muted)]">
                      Atualizado {formatDateTime(rule.updatedAt)}
                    </span>
                  </div>
                </div>

                {/* Controle segmentado de nível */}
                <div className="flex shrink-0 items-center rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] p-1">
                  {LEVEL_OPTIONS.map((opt) => {
                    const active = rule.level === opt.value;
                    let activeStyle = 'bg-[var(--jw-surface)] text-[var(--jw-ink)]';
                    if (active && opt.value === 'allowed') {
                      activeStyle = 'bg-emerald-600 text-white';
                    } else if (active && opt.value === 'confirm') {
                      activeStyle = 'bg-amber-600 text-white';
                    } else if (active && opt.value === 'blocked') {
                      activeStyle = 'bg-red-600 text-white';
                    }
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => handleLevelChange(rule, opt.value)}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          active ? activeStyle : 'text-[var(--jw-muted)] hover:text-[var(--jw-ink)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
