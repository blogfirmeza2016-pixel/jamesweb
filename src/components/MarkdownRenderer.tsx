import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface MarkdownRendererProps {
  content: string;
}

function isSafeUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const CodeBlock: React.FC<{ language: string; code: string }> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Sem permissão de área de transferência
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-[var(--jw-border)] bg-[#080d14] text-[#dce7f3]">
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 text-xs">
        <span className="font-mono-tech text-[#8ca3ba]">{language || 'texto'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs text-[#b8cbe0] transition-colors hover:bg-white/10 hover:text-white whitespace-nowrap shrink-0"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-[13px] leading-relaxed font-mono-tech">
        <code>{code}</code>
      </pre>
    </div>
  );
};

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const tokens: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className="font-semibold text-[var(--jw-ink)]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="rounded bg-[var(--jw-surface-alt)] px-1.5 py-0.5 text-[0.9em] font-mono-tech border border-[var(--jw-border)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (m && isSafeUrl(m[2])) {
        tokens.push(
          <a
            key={`${keyPrefix}-a-${idx++}`}
            href={m[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-4 text-[var(--jw-cyan)] hover:opacity-80"
          >
            {m[1]}
          </a>
        );
      } else {
        tokens.push(token);
      }
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens;
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content }) => {
  const segments = content.split(/(```[\w-]*\n[\s\S]*?```)/g);

  return (
    <div className="space-y-2.5 text-[15px] leading-[1.65] break-words">
      {segments.map((seg, sIdx) => {
        const fence = /^```([\w-]*)\n([\s\S]*?)```$/.exec(seg);
        if (fence) {
          return <CodeBlock key={`code-${sIdx}`} language={fence[1]} code={fence[2].replace(/\n$/, '')} />;
        }

        const blocks = seg.split(/\n{2,}/);
        return blocks.map((block, bIdx) => {
          const trimmed = block.trim();
          if (!trimmed) return null;

          const lines = trimmed.split('\n');
          if (lines.every((l) => /^[-*]\s+/.test(l.trim()))) {
            return (
              <ul key={`ul-${sIdx}-${bIdx}`} className="list-disc space-y-1 pl-5">
                {lines.map((l, lIdx) => (
                  <li key={lIdx}>{renderInline(l.trim().replace(/^[-*]\s+/, ''), `li-${sIdx}-${bIdx}-${lIdx}`)}</li>
                ))}
              </ul>
            );
          }

          if (lines.every((l) => /^\d+\.\s+/.test(l.trim()))) {
            return (
              <ol key={`ol-${sIdx}-${bIdx}`} className="list-decimal space-y-1 pl-5">
                {lines.map((l, lIdx) => (
                  <li key={lIdx}>{renderInline(l.trim().replace(/^\d+\.\s+/, ''), `oli-${sIdx}-${bIdx}-${lIdx}`)}</li>
                ))}
              </ol>
            );
          }

          if (trimmed.startsWith('### ')) {
            return (
              <h4 key={`h4-${sIdx}-${bIdx}`} className="pt-1 font-display text-base font-semibold">
                {renderInline(trimmed.slice(4), `h4-${sIdx}-${bIdx}`)}
              </h4>
            );
          }
          if (trimmed.startsWith('## ')) {
            return (
              <h3 key={`h3-${sIdx}-${bIdx}`} className="pt-1 font-display text-lg font-semibold">
                {renderInline(trimmed.slice(3), `h3-${sIdx}-${bIdx}`)}
              </h3>
            );
          }
          if (trimmed.startsWith('# ')) {
            return (
              <h2 key={`h2-${sIdx}-${bIdx}`} className="pt-1 font-display text-xl font-semibold">
                {renderInline(trimmed.slice(2), `h2-${sIdx}-${bIdx}`)}
              </h2>
            );
          }

          return (
            <p key={`p-${sIdx}-${bIdx}`} className="whitespace-pre-wrap">
              {renderInline(trimmed, `p-${sIdx}-${bIdx}`)}
            </p>
          );
        });
      })}
    </div>
  );
};
