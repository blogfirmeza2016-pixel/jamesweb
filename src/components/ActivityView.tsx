import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, Search, Trash2 } from 'lucide-react';
import { api, ApiError, formatDateTime } from '../lib/api';
import type { AuditCategory, AuditEvent } from '../types';

interface ActivityViewProps {
  onUnauthorized: () => void;
  onToast: (msg: string, tone?: 'info' | 'error') => void;
}

const CATEGORY_LABELS: Record<'all' | AuditCategory, string> = {
  all: 'Todos',
  auth: 'Acesso',
  chat: 'Conversa',
  permission: 'Permissões',
  automation: 'Automações',
  settings: 'Configurações',
  system: 'Sistema',
};

const LEVEL_LABELS: Record<AuditEvent['level'], string> = {
  info: 'Info',
  warning: 'Aviso',
  error: 'Erro',
};

export const ActivityView: React.FC<ActivityViewProps> = ({ onUnauthorized, onToast }) => {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [category, setCategory] = useState<'all' | AuditCategory>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);

  const loadEvents = async (cat = category, q = query) => {
    setLoading(true);
    try {
      const list = await api.getAudit(cat, q);
      setEvents(list);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else onToast('Erro ao carregar registros.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEvents(category, query);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);

  const handleExportCsv = () => {
    if (events.length === 0) return;
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = [
      ['Data/Hora', 'Categoria', 'Nível', 'Ação', 'Detalhe', 'IP'].join(','),
      ...events.map((e) =>
        [
          escape(e.timestamp),
          escape(CATEGORY_LABELS[e.category]),
          escape(LEVEL_LABELS[e.level]),
          escape(e.action),
          escape(e.detail),
          escape(e.ip || ''),
        ].join(',')
      ),
    ].join('\n');
    const blob = new Blob([rows], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `james-web-atividade-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Log exportado em CSV.');
  };

  const handleClear = async () => {
    try {
      await api.clearAudit();
      setConfirmClear(false);
      await loadEvents(category, query);
      onToast('Histórico reiniciado.');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else onToast('Erro ao limpar histórico.', 'error');
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-6 p-6 sm:p-8">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[var(--jw-border)] bg-[var(--jw-surface)] p-1">
            {(Object.keys(CATEGORY_LABELS) as Array<'all' | AuditCategory>).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setCategory(key)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  category === key
                    ? 'bg-[var(--jw-gold-soft)] text-[var(--jw-ink)]'
                    : 'text-[var(--jw-muted)] hover:text-[var(--jw-ink)]'
                }`}
              >
                {CATEGORY_LABELS[key]}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadEvents(category, query);
              }}
              className="relative"
            >
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--jw-muted)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar evento…"
                className="w-52 rounded-lg border border-[var(--jw-border)] bg-[var(--jw-surface)] py-1.5 pl-9 pr-3 text-xs focus:border-[var(--jw-gold)] focus:outline-none"
              />
            </form>

            <button
              type="button"
              onClick={() => loadEvents(category, query)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--jw-border)] bg-[var(--jw-surface)] text-[var(--jw-muted)] hover:text-[var(--jw-ink)]"
              aria-label="Atualizar"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={events.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--jw-border)] bg-[var(--jw-surface)] px-3 py-1.5 text-xs font-medium hover:border-[var(--jw-gold)] disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>

            {confirmClear ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleClear}
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0"
                >
                  Confirmar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded-lg border border-[var(--jw-border)] px-2.5 py-1.5 text-xs whitespace-nowrap shrink-0"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--jw-border)] bg-[var(--jw-surface)] px-3 py-1.5 text-xs font-medium text-[var(--jw-muted)] hover:text-red-500 whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Limpar
              </button>
            )}
          </div>
        </div>

        <div className="jw-surface overflow-hidden rounded-xl">
          {loading ? (
            <div className="space-y-2 p-6">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-10 animate-pulse rounded bg-[var(--jw-surface-alt)]" />
              ))}
            </div>
          ) : events.length === 0 ? (
            <div className="p-12 text-center text-sm text-[var(--jw-muted)]">
              Nenhum evento registrado para este filtro.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--jw-border)] text-xs text-[var(--jw-muted)]">
                    <th className="px-4 py-3 font-medium">Data</th>
                    <th className="px-4 py-3 font-medium">Categoria</th>
                    <th className="px-4 py-3 font-medium">Nível</th>
                    <th className="px-4 py-3 font-medium">Ação</th>
                    <th className="px-4 py-3 font-medium">Detalhe</th>
                    <th className="px-4 py-3 text-right font-medium">IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--jw-border)]">
                  {events.map((ev) => (
                    <tr key={ev.id} className="hover:bg-[var(--jw-surface-alt)]/50">
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs font-mono-tech text-[var(--jw-muted)]">
                        {formatDateTime(ev.timestamp)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs">
                        {CATEGORY_LABELS[ev.category]}
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-2.5 text-xs font-medium ${
                          ev.level === 'error'
                            ? 'text-red-600 dark:text-red-400'
                            : ev.level === 'warning'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-[var(--jw-muted)]'
                        }`}
                      >
                        {LEVEL_LABELS[ev.level]}
                      </td>
                      <td className="px-4 py-2.5 font-medium">{ev.action}</td>
                      <td className="max-w-sm truncate px-4 py-2.5 text-xs text-[var(--jw-muted)]" title={ev.detail}>
                        {ev.detail}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right text-xs font-mono-tech text-[var(--jw-muted)]">
                        {ev.ip || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
