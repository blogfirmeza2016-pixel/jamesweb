import React, { useEffect, useState } from 'react';
import { Play, Plus, Trash2, X, Pencil } from 'lucide-react';
import { api, ApiError, formatDateTime } from '../lib/api';
import type { AutomationItem, AutomationTrigger, PermissionRule } from '../types';

interface AutomationsViewProps {
  onUnauthorized: () => void;
  onToast: (msg: string, tone?: 'info' | 'error') => void;
  createSignal: number;
}

const TRIGGER_LABELS: Record<AutomationTrigger, string> = {
  manual: 'Manual',
  daily: 'Diária',
  startup: 'Ao iniciar',
};

const ACTION_LABELS: Record<AutomationItem['actionType'], string> = {
  system_summary: 'Resumo do servidor',
  memory_check: 'Verificar memória RAM',
  ollama_probe: 'Sondar Ollama',
  network_check: 'Listar rede IPv4',
  command_preview: 'Pré-visualização de comando',
};

export const AutomationsView: React.FC<AutomationsViewProps> = ({
  onUnauthorized,
  onToast,
  createSignal,
}) => {
  const [items, setItems] = useState<AutomationItem[]>([]);
  const [permissions, setPermissions] = useState<PermissionRule[]>([]);
  const [filter, setFilter] = useState<'all' | AutomationTrigger>('all');
  const [loading, setLoading] = useState(true);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [confirmRun, setConfirmRun] = useState<{ item: AutomationItem; permName: string } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AutomationItem | null>(null);
  const [form, setForm] = useState({
    name: '',
    description: '',
    category: 'Geral',
    trigger: 'manual' as AutomationTrigger,
    schedule: 'Sob demanda',
    permissionId: 'sys_telemetry',
    actionType: 'command_preview' as AutomationItem['actionType'],
    commandPreview: '',
  });

  const loadData = async () => {
    try {
      const [autos, perms] = await Promise.all([api.getAutomations(), api.getPermissions()]);
      setItems(autos);
      setPermissions(perms);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else onToast('Erro ao carregar automações.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (createSignal > 0) {
      openCreate();
    }
  }, [createSignal]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: '',
      description: '',
      category: 'Geral',
      trigger: 'manual',
      schedule: 'Sob demanda',
      permissionId: 'sys_telemetry',
      actionType: 'command_preview',
      commandPreview: '',
    });
    setModalOpen(true);
  };

  const openEdit = (item: AutomationItem) => {
    setEditing(item);
    setForm({
      name: item.name,
      description: item.description,
      category: item.category,
      trigger: item.trigger,
      schedule: item.schedule,
      permissionId: item.permissionId,
      actionType: item.actionType,
      commandPreview: item.commandPreview,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    try {
      if (editing) {
        const updated = await api.updateAutomation(editing.id, form);
        setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
        onToast('Automação atualizada.');
      } else {
        const created = await api.createAutomation(form);
        setItems((prev) => [created, ...prev]);
        onToast('Automação criada.');
      }
      setModalOpen(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else onToast(err instanceof Error ? err.message : 'Erro ao salvar automação.', 'error');
    }
  };

  const handleToggle = async (item: AutomationItem) => {
    try {
      const updated = await api.updateAutomation(item.id, { enabled: !item.enabled });
      setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
      onToast(updated.enabled ? 'Automação ativada.' : 'Automação pausada.');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else onToast('Erro ao alterar status.', 'error');
    }
  };

  const handleDelete = async (item: AutomationItem) => {
    try {
      await api.deleteAutomation(item.id);
      setItems((prev) => prev.filter((i) => i.id !== item.id));
      onToast('Automação excluída.');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else onToast('Erro ao excluir automação.', 'error');
    }
  };

  const handleRun = async (item: AutomationItem, confirmed = false) => {
    setRunningId(item.id);
    setConfirmRun(null);
    try {
      const result = await api.runAutomation(item.id, confirmed);
      if (result.needsConfirmation) {
        setConfirmRun({ item, permName: result.permissionName || item.permissionId });
        return;
      }
      if (result.automation) {
        setItems((prev) => prev.map((i) => (i.id === result.automation!.id ? result.automation! : i)));
      }
      if (result.ok) {
        onToast(`Rotina executada: ${item.name}`);
      } else {
        onToast(result.error || 'Execução bloqueada.', 'error');
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else onToast('Erro ao executar rotina.', 'error');
    } finally {
      setRunningId(null);
    }
  };

  const permNameById = (id: string) => permissions.find((p) => p.id === id)?.name || id;
  const filtered = filter === 'all' ? items : items.filter((i) => i.trigger === filter);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-6 p-6 sm:p-8">
        {/* Filtros e ação */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded-lg border border-[var(--jw-border)] bg-[var(--jw-surface)] p-1">
            {(['all', 'manual', 'daily', 'startup'] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filter === key
                    ? 'bg-[var(--jw-gold-soft)] text-[var(--jw-ink)]'
                    : 'text-[var(--jw-muted)] hover:text-[var(--jw-ink)]'
                }`}
              >
                {key === 'all' ? 'Todas' : TRIGGER_LABELS[key]}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={openCreate}
            className="jw-btn-primary inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Nova automação
          </button>
        </div>

        {/* Lista */}
        {loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="jw-surface h-44 animate-pulse rounded-xl" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="jw-surface rounded-xl p-10 text-center">
            <p className="text-sm text-[var(--jw-muted)]">Nenhuma automação encontrada para este filtro.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filtered.map((item) => (
              <div key={item.id} className="jw-surface flex flex-col justify-between rounded-xl p-5">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-display text-base font-semibold truncate">{item.name}</h3>
                      <p className="mt-1 text-xs text-[var(--jw-muted)]">
                        {item.category} · {TRIGGER_LABELS[item.trigger]} ({item.schedule})
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggle(item)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        item.enabled
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'border-[var(--jw-border)] bg-[var(--jw-bg)] text-[var(--jw-muted)]'
                      }`}
                    >
                      {item.enabled ? 'Ativa' : 'Pausada'}
                    </button>
                  </div>

                  <p className="mt-3 text-sm leading-relaxed text-[var(--jw-muted)]">{item.description}</p>

                  <div className="mt-3 space-y-1 text-xs font-mono-tech text-[var(--jw-muted)]">
                    <p>Permissão: {permNameById(item.permissionId)}</p>
                    <p className="truncate">Comando: {item.commandPreview}</p>
                  </div>

                  {item.lastOutput && (
                    <pre className="mt-3 max-h-28 overflow-y-auto rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] p-3 text-xs leading-relaxed font-mono-tech whitespace-pre-wrap">
                      {item.lastOutput}
                    </pre>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--jw-border)] pt-3">
                  <span className="text-xs font-mono-tech text-[var(--jw-muted)]">
                    {item.runCount} exec. · Última: {formatDateTime(item.lastRunAt)}
                  </span>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEdit(item)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--jw-border)] text-[var(--jw-muted)] hover:text-[var(--jw-ink)]"
                      aria-label="Editar automação"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--jw-border)] text-[var(--jw-muted)] hover:text-red-500"
                      aria-label="Excluir automação"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRun(item)}
                      disabled={runningId === item.id}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--jw-gold)] bg-[var(--jw-gold-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--jw-ink)] hover:opacity-90 disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      <Play className="h-3 w-3" />
                      {runningId === item.id ? 'Executando…' : 'Executar'}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal de confirmação quando permissão está em "Confirmar" */}
      {confirmRun && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="jw-surface w-full max-w-md rounded-xl p-6 space-y-4">
            <h3 className="font-display text-lg font-semibold">Confirmar execução</h3>
            <p className="text-sm leading-relaxed text-[var(--jw-muted)]">
              A automação <strong className="text-[var(--jw-ink)]">{confirmRun.item.name}</strong> exige confirmação
              porque a permissão <strong className="text-[var(--jw-ink)]">{confirmRun.permName}</strong> está
              configurada para pedir aprovação.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmRun(null)}
                className="rounded-lg border border-[var(--jw-border)] px-4 py-2 text-xs font-medium hover:bg-[var(--jw-surface-alt)]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => handleRun(confirmRun.item, true)}
                className="jw-btn-primary rounded-lg px-4 py-2 text-xs font-semibold"
              >
                Autorizar agora
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal criar/editar automação */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="jw-surface max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl p-6">
            <div className="mb-5 flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold">
                {editing ? 'Editar automação' : 'Nova automação'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded p-1 text-[var(--jw-muted)] hover:text-[var(--jw-ink)]"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium">Nome</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ex.: Diagnóstico diário do disco"
                  className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-2 text-sm focus:border-[var(--jw-gold)] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium">Descrição</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="O que essa rotina faz no servidor."
                  className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-2 text-sm focus:border-[var(--jw-gold)] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium">Categoria</label>
                  <input
                    type="text"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-2 text-sm focus:border-[var(--jw-gold)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Gatilho</label>
                  <select
                    value={form.trigger}
                    onChange={(e) => setForm({ ...form, trigger: e.target.value as AutomationTrigger })}
                    className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-2 text-sm focus:border-[var(--jw-gold)] focus:outline-none"
                  >
                    <option value="manual">Manual</option>
                    <option value="daily">Diária</option>
                    <option value="startup">Ao iniciar</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium">Agenda / Horário</label>
                  <input
                    type="text"
                    value={form.schedule}
                    onChange={(e) => setForm({ ...form, schedule: e.target.value })}
                    placeholder="Ex.: 08:00 ou Sob demanda"
                    className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-2 text-sm focus:border-[var(--jw-gold)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium">Permissão vinculada</label>
                  <select
                    value={form.permissionId}
                    onChange={(e) => setForm({ ...form, permissionId: e.target.value })}
                    className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-2 text-sm focus:border-[var(--jw-gold)] focus:outline-none"
                  >
                    {permissions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {!editing && (
                <div>
                  <label className="mb-1 block text-xs font-medium">Tipo de ação</label>
                  <select
                    value={form.actionType}
                    onChange={(e) =>
                      setForm({ ...form, actionType: e.target.value as AutomationItem['actionType'] })
                    }
                    className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-2 text-sm focus:border-[var(--jw-gold)] focus:outline-none"
                  >
                    {(Object.keys(ACTION_LABELS) as AutomationItem['actionType'][]).map((k) => (
                      <option key={k} value={k}>
                        {ACTION_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium">Referência / Comando</label>
                <input
                  type="text"
                  value={form.commandPreview}
                  onChange={(e) => setForm({ ...form, commandPreview: e.target.value })}
                  placeholder="Ex.: internal:telemetry.summary"
                  className="w-full rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-2 font-mono-tech text-xs focus:border-[var(--jw-gold)] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-[var(--jw-border)] px-4 py-2 text-xs font-medium hover:bg-[var(--jw-surface-alt)]"
                >
                  Cancelar
                </button>
                <button type="submit" className="jw-btn-primary rounded-lg px-4 py-2 text-xs font-semibold">
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
