import React, { useEffect, useState } from 'react';
import { RefreshCw, Server, HardDrive, Cpu, Network, CheckCircle2, XCircle } from 'lucide-react';
import { api, ApiError, formatBytes, formatUptime } from '../lib/api';
import type { OllamaStatus, SystemTelemetry } from '../types';

interface SystemViewProps {
  ollama: OllamaStatus | null;
  onRefreshOllama: () => void;
  onUnauthorized: () => void;
  refreshSignal: number;
}

export const SystemView: React.FC<SystemViewProps> = ({
  ollama,
  onRefreshOllama,
  onUnauthorized,
  refreshSignal,
}) => {
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);
  const [cpuSeries, setCpuSeries] = useState<number[]>([]);
  const [memSeries, setMemSeries] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchSample = async () => {
    try {
      const data = await api.telemetry();
      setTelemetry(data);
      setError('');
      setCpuSeries((prev) => [...prev.slice(-23), data.cpuUsagePercent]);
      setMemSeries((prev) => [...prev.slice(-23), data.memory.percent]);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else setError(err instanceof Error ? err.message : 'Erro ao consultar telemetria.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSample();
    const id = window.setInterval(fetchSample, 3500);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (refreshSignal > 0) {
      fetchSample();
      onRefreshOllama();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshSignal]);

  const buildPath = (values: number[]) => {
    if (values.length === 0) return '';
    const w = 520;
    const h = 130;
    if (values.length === 1) {
      const y = h - (values[0] / 100) * h;
      return `M 0 ${y.toFixed(1)} L ${w} ${y.toFixed(1)}`;
    }
    const step = w / (values.length - 1);
    return values
      .map((v, i) => `${i === 0 ? 'M' : 'L'} ${(i * step).toFixed(1)} ${(h - (v / 100) * h).toFixed(1)}`)
      .join(' ');
  };

  if (loading && !telemetry) {
    return (
      <div className="mx-auto max-w-6xl space-y-6 p-6 sm:p-8">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="jw-surface h-28 animate-pulse rounded-xl" />
          ))}
        </div>
        <div className="jw-surface h-56 animate-pulse rounded-xl" />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-8 p-6 sm:p-8">
        {error && (
          <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {/* Faixa de métricas reais do servidor */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="jw-surface rounded-xl p-5">
            <div className="flex items-center justify-between text-xs text-[var(--jw-muted)]">
              <span>Uso de CPU</span>
              <Cpu className="h-4 w-4" />
            </div>
            <p className="mt-3 font-mono-tech text-3xl font-semibold">
              {telemetry ? telemetry.cpuUsagePercent.toFixed(1) : '—'}
              <span className="ml-1 text-sm font-normal text-[var(--jw-muted)]">%</span>
            </p>
            <p className="mt-1.5 text-xs text-[var(--jw-muted)] font-mono-tech">
              {telemetry?.cpuCores ?? 0} núcleos · Carga {telemetry?.loadAvg[0] ?? 0}
            </p>
          </div>

          <div className="jw-surface rounded-xl p-5">
            <div className="flex items-center justify-between text-xs text-[var(--jw-muted)]">
              <span>Memória RAM</span>
              <HardDrive className="h-4 w-4" />
            </div>
            <p className="mt-3 font-mono-tech text-3xl font-semibold">
              {telemetry ? telemetry.memory.percent.toFixed(1) : '—'}
              <span className="ml-1 text-sm font-normal text-[var(--jw-muted)]">%</span>
            </p>
            <p className="mt-1.5 text-xs text-[var(--jw-muted)] font-mono-tech">
              {telemetry
                ? `${formatBytes(telemetry.memory.usedBytes)} / ${formatBytes(telemetry.memory.totalBytes)}`
                : '—'}
            </p>
          </div>

          <div className="jw-surface rounded-xl p-5">
            <div className="flex items-center justify-between text-xs text-[var(--jw-muted)]">
              <span>Tempo ativo</span>
              <Server className="h-4 w-4" />
            </div>
            <p className="mt-3 font-mono-tech text-2xl font-semibold">
              {telemetry ? formatUptime(telemetry.uptimeSeconds) : '—'}
            </p>
            <p className="mt-1.5 truncate text-xs text-[var(--jw-muted)] font-mono-tech">
              {telemetry?.hostname || '—'} · Node {telemetry?.nodeVersion || '—'}
            </p>
          </div>

          <div className="jw-surface rounded-xl p-5">
            <div className="flex items-center justify-between text-xs text-[var(--jw-muted)]">
              <span>Serviço Ollama</span>
              {ollama?.online ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              ) : (
                <XCircle className="h-4 w-4 text-amber-500" />
              )}
            </div>
            <p className="mt-3 font-display text-2xl font-semibold">
              {ollama?.online ? 'Conectado' : 'Offline'}
            </p>
            <p className="mt-1.5 text-xs text-[var(--jw-muted)] font-mono-tech">
              {ollama ? `${ollama.host}:${ollama.port}` : '127.0.0.1:11434'}
            </p>
          </div>
        </section>

        {/* Gráfico SVG de série temporal real */}
        <section className="jw-surface rounded-xl p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold">Desempenho em tempo real</h2>
              <p className="text-xs text-[var(--jw-muted)]">
                Amostras coletadas do host Node.js a cada 3,5 segundos.
              </p>
            </div>
            <div className="flex items-center gap-5 text-xs font-mono-tech">
              <span className="flex items-center gap-2">
                <span className="inline-block h-0.5 w-4 bg-[var(--jw-gold)]" />
                CPU ({telemetry?.cpuUsagePercent.toFixed(1) ?? '0'}%)
              </span>
              <span className="flex items-center gap-2">
                <span className="inline-block h-0.5 w-4 bg-[var(--jw-cyan)]" />
                RAM ({telemetry?.memory.percent.toFixed(1) ?? '0'}%)
              </span>
            </div>
          </div>

          <div className="w-full overflow-x-auto">
            <svg viewBox="0 0 540 155" className="h-44 w-full min-w-[360px]" role="img" aria-label="Gráfico de uso de CPU e memória">
              {[0, 25, 50, 75, 100].map((pct) => {
                const y = 138 - (pct / 100) * 130;
                return (
                  <g key={pct}>
                    <line
                      x1="28"
                      y1={y}
                      x2="538"
                      y2={y}
                      stroke="var(--jw-border)"
                      strokeWidth="0.8"
                      strokeDasharray={pct === 0 ? undefined : '3 4'}
                    />
                    <text x="0" y={y + 3} fontSize="9" fill="var(--jw-muted)" className="font-mono-tech">
                      {pct}%
                    </text>
                  </g>
                );
              })}

              <g transform="translate(28, 8)">
                <path
                  d={buildPath(memSeries)}
                  fill="none"
                  stroke="var(--jw-cyan)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={buildPath(cpuSeries)}
                  fill="none"
                  stroke="var(--jw-gold)"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            </svg>
          </div>
        </section>

        {/* Grade Ollama + Hardware */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
          <div className="jw-surface rounded-xl p-6 lg:col-span-7 flex flex-col">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold">Modelos no Ollama</h2>
                <p className="text-xs text-[var(--jw-muted)]">
                  Modelo padrão: <span className="font-mono-tech">{ollama?.defaultModel || 'james'}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={onRefreshOllama}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--jw-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--jw-gold)] whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Testar conexão
              </button>
            </div>

            {!ollama?.online ? (
              <div className="flex flex-1 flex-col justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 p-5 text-sm">
                <p className="font-semibold text-amber-700 dark:text-amber-300">Ollama indisponível neste momento</p>
                <p className="mt-1.5 leading-relaxed text-[var(--jw-muted)]">
                  {ollama?.error || 'Certifique-se de que o Ollama esteja rodando em 127.0.0.1:11434 no seu Vostro.'}
                </p>
              </div>
            ) : ollama.models.length === 0 ? (
              <p className="py-6 text-sm text-[var(--jw-muted)]">
                Ollama conectado, mas nenhum modelo foi encontrado. Use{' '}
                <span className="font-mono-tech">ollama list</span> no terminal.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--jw-border)] text-xs text-[var(--jw-muted)]">
                      <th className="py-2 pr-4 font-medium">Modelo</th>
                      <th className="py-2 pr-4 font-medium">Família</th>
                      <th className="py-2 pr-4 font-medium">Parâmetros</th>
                      <th className="py-2 text-right font-medium">Tamanho</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--jw-border)]">
                    {ollama.models.map((m) => (
                      <tr key={m.name} className="hover:bg-[var(--jw-surface-alt)]/50">
                        <td className="py-2.5 pr-4 font-mono-tech font-medium">{m.name}</td>
                        <td className="py-2.5 pr-4 text-[var(--jw-muted)]">{m.family}</td>
                        <td className="py-2.5 pr-4 font-mono-tech text-[var(--jw-muted)]">{m.parameterSize}</td>
                        <td className="py-2.5 text-right font-mono-tech">{formatBytes(m.size)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="jw-surface rounded-xl p-6 lg:col-span-5 flex flex-col">
            <h2 className="mb-4 font-display text-lg font-semibold">Detalhes do host</h2>
            <dl className="divide-y divide-[var(--jw-border)] text-sm">
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--jw-muted)]">Hostname</dt>
                <dd className="font-mono-tech">{telemetry?.hostname || '—'}</dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--jw-muted)]">Sistema</dt>
                <dd className="font-mono-tech">
                  {telemetry?.platform} {telemetry?.arch}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--jw-muted)]">Processador</dt>
                <dd className="truncate text-right text-xs font-mono-tech" title={telemetry?.cpuModel}>
                  {telemetry?.cpuModel || '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--jw-muted)]">RAM livre</dt>
                <dd className="font-mono-tech">{telemetry ? formatBytes(telemetry.memory.freeBytes) : '—'}</dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-[var(--jw-muted)]">Sessões ativas</dt>
                <dd className="font-mono-tech">{telemetry?.activeSessions ?? 0}</dd>
              </div>
            </dl>

            <div className="mt-5 pt-4 border-t border-[var(--jw-border)]">
              <div className="mb-2 flex items-center gap-2 text-xs text-[var(--jw-muted)]">
                <Network className="h-3.5 w-3.5" />
                <span>Interfaces IPv4 detectadas</span>
              </div>
              {telemetry && telemetry.interfaces.length > 0 ? (
                <ul className="space-y-1.5 text-xs font-mono-tech">
                  {telemetry.interfaces.map((iface) => (
                    <li key={`${iface.name}-${iface.address}`} className="flex justify-between gap-2">
                      <span className="text-[var(--jw-muted)]">{iface.name}</span>
                      <span>{iface.address}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[var(--jw-muted)]">Nenhuma interface externa detectada.</p>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
