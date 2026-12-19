import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Check,
  Download,
  History,
  Paperclip,
  Plus,
  RotateCcw,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { api, ApiError, formatDateTime, formatTime } from '../lib/api';
import type { ChatMessage, Conversation, ConversationSummary, JamesSettings, OllamaStatus } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';
import { WebbReactor } from './WebbReactor';

interface ChatViewProps {
  settings: JamesSettings;
  ollama: OllamaStatus | null;
  onUnauthorized: () => void;
  onToast: (msg: string, tone?: 'info' | 'error') => void;
  newChatSignal: number;
}

const CORE_EMBLEM_IMG = '/src/assets/images/jwst_core_emblem_1797717013411.jpg';

const STARTER_PROMPTS = [
  'Explique como otimizar o uso de memória RAM no meu servidor Vostro.',
  'Monte um checklist de segurança para liberar automações de arquivos locais.',
  'Escreva um script PowerShell para fazer backup incremental de uma pasta.',
  'Me ajude a planejar uma rotina diária matinal com o James Web.',
];

export const ChatView: React.FC<ChatViewProps> = ({
  settings,
  ollama,
  onUnauthorized,
  onToast,
  newChatSignal,
}) => {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [model, setModel] = useState(settings.defaultModel);
  const [input, setInput] = useState('');
  const [attachment, setAttachment] = useState<{ name: string; content: string } | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [emblemFailed, setEmblemFailed] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setModel(settings.defaultModel);
  }, [settings.defaultModel]);

  const loadConversations = async () => {
    try {
      const list = await api.listConversations();
      setConversations(list);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
    }
  };

  useEffect(() => {
    loadConversations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (newChatSignal > 0) {
      handleNewConversation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newChatSignal]);

  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [messages, streaming]);

  const selectConversation = async (id: string) => {
    if (streaming) abortRef.current?.abort();
    try {
      const conv: Conversation = await api.getConversation(id);
      setActiveId(conv.id);
      setMessages(conv.messages);
      if (conv.model) setModel(conv.model);
      setHistoryOpen(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized();
      } else {
        onToast('Não foi possível abrir a conversa.', 'error');
      }
    }
  };

  const handleNewConversation = () => {
    if (streaming) abortRef.current?.abort();
    setActiveId(null);
    setMessages([]);
    setAttachment(null);
    setHistoryOpen(false);
    window.setTimeout(() => textareaRef.current?.focus(), 40);
  };

  const handleDeleteConversation = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await api.deleteConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeId === id) {
        setActiveId(null);
        setMessages([]);
      }
      onToast('Conversa removida.');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onUnauthorized();
      else onToast('Erro ao remover conversa.', 'error');
    }
  };

  const handleExportMarkdown = () => {
    if (messages.length === 0) return;
    const convTitle = conversations.find((c) => c.id === activeId)?.title || 'conversa-james-web';
    const md = [
      `# ${convTitle}`,
      '',
      `Modelo: ${model}`,
      `Exportado em: ${new Date().toLocaleString('pt-BR')}`,
      '',
      ...messages.map(
        (m) => `### ${m.role === 'user' ? 'Você' : 'James Web'} (${formatTime(m.createdAt)})\n\n${m.content}\n`
      ),
    ].join('\n');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${convTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'james-web'}.md`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Conversa exportada em Markdown.');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 32 * 1024) {
      onToast('Anexe arquivos de texto de até 32 KB.', 'error');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setAttachment({ name: file.name, content });
    };
    reader.onerror = () => onToast('Não foi possível ler o arquivo.', 'error');
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCopyMessage = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      onToast('Não foi possível copiar.', 'error');
    }
  };

  const sendMessage = async (overrideText?: string, baseHistory?: ChatMessage[]) => {
    const rawText = (overrideText ?? input).trim();
    if (!rawText || streaming) return;

    const currentAttachment = overrideText ? null : attachment;
    const composedText = currentAttachment
      ? `${rawText}\n\n[Arquivo anexado: ${currentAttachment.name}]\n\`\`\`\n${currentAttachment.content}\n\`\`\``
      : rawText;

    if (!overrideText) {
      setInput('');
      setAttachment(null);
      if (textareaRef.current) textareaRef.current.style.height = 'auto';
    }

    let targetId = activeId;
    if (!targetId) {
      try {
        const created = await api.createConversation(rawText.slice(0, 56), model);
        targetId = created.id;
        setActiveId(created.id);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          onUnauthorized();
          return;
        }
      }
    }

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: composedText,
      createdAt: new Date().toISOString(),
      attachmentName: currentAttachment?.name,
    };
    const botMsgId = `b-${Date.now()}`;
    const placeholderBot: ChatMessage = {
      id: botMsgId,
      role: 'assistant',
      content: 'Pensando…',
      createdAt: new Date().toISOString(),
      wait: true,
    };

    const prior = baseHistory ?? messages;
    const payloadMessages = [...prior, userMsg]
      .filter((m) => !m.fail)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages([...prior, userMsg, placeholderBot]);
    setStreaming(true);

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let accumulated = '';
    let gotAny = false;

    try {
      const ok = await api.streamChat({
        conversationId: targetId || undefined,
        model,
        messages: payloadMessages,
        attachmentName: currentAttachment?.name,
        signal: ctrl.signal,
        onChunk: (token) => {
          gotAny = true;
          accumulated += token;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botMsgId ? { ...m, content: accumulated, wait: false, fail: false } : m
            )
          );
        },
      });

      if (!ok && !gotAny) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === botMsgId
              ? {
                  ...m,
                  content: 'O James não retornou texto. Verifique se o modelo selecionado está instalado no Ollama.',
                  wait: false,
                  fail: true,
                }
              : m
          )
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setMessages((prev) =>
          gotAny
            ? prev.map((m) =>
                m.id === botMsgId ? { ...m, content: `${accumulated} [interrompido]`, interrupted: true } : m
              )
            : prev.filter((m) => m.id !== botMsgId)
        );
      } else if (err instanceof ApiError && err.status === 401) {
        onUnauthorized();
      } else {
        const errMsg = err instanceof Error ? err.message : 'Erro de conexão com o servidor.';
        setMessages((prev) =>
          prev.map((m) => (m.id === botMsgId ? { ...m, content: errMsg, wait: false, fail: true } : m))
        );
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
      loadConversations();
      window.setTimeout(() => textareaRef.current?.focus(), 40);
    }
  };

  const handleRegenerate = () => {
    if (streaming || messages.length === 0) return;
    const lastUserIdx = [...messages].reverse().findIndex((m) => m.role === 'user');
    if (lastUserIdx === -1) return;
    const idx = messages.length - 1 - lastUserIdx;
    const lastUser = messages[idx];
    const prior = messages.slice(0, idx);
    sendMessage(lastUser.content, prior);
  };

  const availableModels = Array.from(
    new Set([settings.defaultModel, ...(ollama?.models.map((m) => m.name) || [])].filter(Boolean))
  );

  const filteredConvs = conversations.filter((c) =>
    c.title.toLowerCase().includes(historySearch.trim().toLowerCase())
  );

  return (
    <div className="relative flex h-full min-h-0 overflow-hidden">
      {/* Painel lateral de histórico */}
      <aside
        className={`${
          historyOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } fixed inset-y-0 left-0 z-30 flex w-72 flex-col border-r border-[var(--jw-border)] bg-[var(--jw-surface)] transition-transform duration-200 lg:static lg:z-auto lg:w-64 lg:shrink-0`}
      >
        <div className="flex items-center justify-between border-b border-[var(--jw-border)] px-4 py-3">
          <span className="text-xs font-medium text-[var(--jw-muted)]">Histórico local</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleNewConversation}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--jw-muted)] hover:bg-[var(--jw-surface-alt)] hover:text-[var(--jw-ink)]"
              title="Nova conversa"
              aria-label="Nova conversa"
            >
              <Plus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setHistoryOpen(false)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--jw-muted)] hover:bg-[var(--jw-surface-alt)] lg:hidden"
              aria-label="Fechar histórico"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-3">
          <input
            type="text"
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="Filtrar conversas…"
            className="w-full rounded-md border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-1.5 text-sm placeholder:text-[var(--jw-muted)] focus:border-[var(--jw-gold)] focus:outline-none"
          />
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-4">
          {filteredConvs.length === 0 ? (
            <p className="px-2 py-6 text-center text-xs leading-relaxed text-[var(--jw-muted)]">
              Suas conversas ficam salvas localmente no servidor.
            </p>
          ) : (
            <div className="space-y-1">
              {filteredConvs.map((c) => {
                const isActive = c.id === activeId;
                return (
                  <div
                    key={c.id}
                    onClick={() => selectConversation(c.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && selectConversation(c.id)}
                    className={`group flex cursor-pointer items-start justify-between gap-2 rounded-md px-2.5 py-2 text-left transition-colors ${
                      isActive
                        ? 'bg-[var(--jw-gold-soft)] text-[var(--jw-ink)]'
                        : 'text-[var(--jw-muted)] hover:bg-[var(--jw-surface-alt)] hover:text-[var(--jw-ink)]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{c.title}</p>
                      <p className="mt-0.5 text-xs font-mono-tech opacity-75">
                        {formatDateTime(c.updatedAt)} · {c.messageCount} msg
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteConversation(c.id, e)}
                      className="rounded p-1 opacity-0 transition-opacity hover:text-red-500 group-hover:opacity-100 focus:opacity-100"
                      aria-label="Excluir conversa"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {historyOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/50 lg:hidden"
          onClick={() => setHistoryOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Área principal da conversa */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Toolbar contextual */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--jw-border)] bg-[var(--jw-surface)]/70 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--jw-border)] px-2.5 text-xs font-medium text-[var(--jw-ink)] lg:hidden whitespace-nowrap shrink-0"
            >
              <History className="h-3.5 w-3.5" />
              Histórico
            </button>

            <label className="flex items-center gap-2 text-xs text-[var(--jw-muted)]">
              <span className="hidden sm:inline">Modelo</span>
              <select
                value={model}
                onChange={(e) => setModel(e.target.value)}
                disabled={streaming}
                className="rounded-md border border-[var(--jw-border)] bg-[var(--jw-bg)] px-2.5 py-1.5 text-xs font-mono-tech text-[var(--jw-ink)] focus:border-[var(--jw-gold)] focus:outline-none"
              >
                {availableModels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>

            <span className="hidden md:inline text-xs font-mono-tech text-[var(--jw-muted)]">
              Temp {settings.temperature} · Contexto {settings.numCtx}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {messages.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleRegenerate}
                  disabled={streaming}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--jw-border)] px-2.5 py-1.5 text-xs font-medium text-[var(--jw-muted)] transition-colors hover:text-[var(--jw-ink)] disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Regenerar</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportMarkdown}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--jw-border)] px-2.5 py-1.5 text-xs font-medium text-[var(--jw-muted)] transition-colors hover:text-[var(--jw-ink)] whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Exportar</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Log de mensagens */}
        <div ref={logRef} className="flex-1 overflow-y-auto px-4 py-6 sm:px-8" aria-live="polite">
          <div className="mx-auto max-w-3xl">
            {messages.length === 0 ? (
              <div className="flex flex-col items-center py-8 text-center sm:py-12">
                <div className="mb-6 flex h-24 w-24 items-center justify-center overflow-hidden rounded-xl border border-[var(--jw-border)] bg-[#060a11]">
                  {!emblemFailed ? (
                    <img
                      src={CORE_EMBLEM_IMG}
                      alt="Núcleo hexagonal dourado James Web"
                      referrerPolicy="no-referrer"
                      onError={() => setEmblemFailed(true)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <WebbReactor size={64} />
                  )}
                </div>

                <h2 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl [text-wrap:balance]">
                  Como posso ajudar no servidor hoje?
                </h2>
                <p className="mt-2.5 max-w-lg text-sm leading-relaxed text-[var(--jw-muted)]">
                  Suas mensagens vão direto para o Ollama em{' '}
                  <span className="font-mono-tech">
                    {ollama ? `${ollama.host}:${ollama.port}` : '127.0.0.1:11434'}
                  </span>
                  {ollama && !ollama.online && ' (atualmente offline neste ambiente)'}.
                </p>

                <div className="mt-8 grid w-full max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => {
                        setInput(prompt);
                        textareaRef.current?.focus();
                      }}
                      className="jw-surface rounded-lg px-4 py-3 text-left text-sm leading-snug text-[var(--jw-ink)] transition-colors hover:border-[var(--jw-gold)]"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                {messages.map((m) => (
                  <article key={m.id} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                    <div
                      className={
                        m.role === 'user'
                          ? 'max-w-[86%] rounded-xl border border-[var(--jw-border)] bg-[var(--jw-surface-alt)] px-4 py-3'
                          : 'w-full max-w-[96%] py-1'
                      }
                    >
                      <div className="mb-1.5 flex items-center gap-2 text-xs text-[var(--jw-muted)]">
                        {m.role === 'assistant' && <WebbReactor size={18} active={Boolean(m.wait)} />}
                        <span className="font-display font-semibold text-[var(--jw-ink)]">
                          {m.role === 'user' ? 'Você' : 'James Web'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tech">{formatTime(m.createdAt)}</span>
                        {m.attachmentName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tech">{m.attachmentName}</span>
                          </>
                        )}
                        {m.role === 'assistant' && !m.wait && (
                          <button
                            type="button"
                            onClick={() => handleCopyMessage(m)}
                            className="ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs hover:bg-[var(--jw-surface-alt)] hover:text-[var(--jw-ink)]"
                            aria-label="Copiar resposta"
                          >
                            {copiedId === m.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                            {copiedId === m.id ? 'Copiado' : 'Copiar'}
                          </button>
                        )}
                      </div>

                      {m.fail ? (
                        <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-sm leading-relaxed text-red-700 dark:text-red-300">
                          {m.content}
                        </div>
                      ) : m.wait ? (
                        <p className="text-sm text-[var(--jw-muted)]">Pensando…</p>
                      ) : m.role === 'user' ? (
                        <p className="whitespace-pre-wrap text-[15px] leading-relaxed break-words">{m.content}</p>
                      ) : (
                        <MarkdownRenderer content={m.content} />
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Barra de envio */}
        <div className="border-t border-[var(--jw-border)] bg-[var(--jw-surface)] px-4 py-3 sm:px-8">
          <div className="mx-auto max-w-3xl">
            {attachment && (
              <div className="mb-2 flex items-center justify-between rounded-md border border-[var(--jw-border)] bg-[var(--jw-bg)] px-3 py-1.5 text-xs">
                <span className="truncate font-mono-tech text-[var(--jw-ink)]">
                  Anexo: {attachment.name} ({Math.max(1, Math.round(attachment.content.length / 1024))} KB)
                </span>
                <button
                  type="button"
                  onClick={() => setAttachment(null)}
                  className="ml-2 text-[var(--jw-muted)] hover:text-[var(--jw-ink)]"
                  aria-label="Remover anexo"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="flex items-end gap-2.5"
            >
              <input
                ref={fileRef}
                type="file"
                accept=".txt,.md,.json,.js,.ts,.tsx,.py,.sh,.ps1,.csv,.log,.yml,.yaml"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={streaming}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--jw-border)] text-[var(--jw-muted)] transition-colors hover:border-[var(--jw-gold)] hover:text-[var(--jw-ink)] disabled:opacity-40"
                title="Anexar arquivo de texto (máx. 32 KB)"
                aria-label="Anexar arquivo"
              >
                <Paperclip className="h-4 w-4" />
              </button>

              <div className="flex-1 rounded-lg border border-[var(--jw-border)] bg-[var(--jw-bg)] focus-within:border-[var(--jw-gold)]">
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={input}
                  onChange={(e) => {
                    setInput(e.target.value);
                    e.target.style.height = 'auto';
                    e.target.style.height = `${Math.min(e.target.scrollHeight, 180)}px`;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      sendMessage();
                    }
                  }}
                  disabled={streaming}
                  placeholder="Escreva uma mensagem para o James Web…"
                  aria-label="Mensagem"
                  className="w-full resize-none bg-transparent px-3.5 py-2.5 text-[15px] leading-relaxed placeholder:text-[var(--jw-muted)] focus:outline-none disabled:opacity-60"
                />
              </div>

              {streaming ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="inline-flex h-11 items-center gap-2 rounded-lg border border-red-500/50 bg-red-500/10 px-4 text-sm font-semibold text-red-600 dark:text-red-300 transition-colors hover:bg-red-500/20 whitespace-nowrap shrink-0"
                >
                  <Square className="h-4 w-4" />
                  Parar
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="jw-btn-primary inline-flex h-11 items-center gap-2 rounded-lg px-4 text-sm font-semibold whitespace-nowrap shrink-0"
                >
                  <Send className="h-4 w-4" />
                  Enviar
                </button>
              )}
            </form>

            <p className="mt-2 text-xs text-[var(--jw-muted)]">
              Enter envia · Shift + Enter quebra linha · Histórico salvo no servidor local.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
