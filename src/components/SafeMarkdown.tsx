/**
 * Pure-React Safe Markdown Renderer (zero dangerouslySetInnerHTML, zero XSS).
 * Renders headings, paragraphs, fenced code blocks, inline code, bold, italic,
 * bullet/numbered lists, and safe http/https links only.
 */
import React from 'react';

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex =
    /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-white/10 hud-accent-text font-mono text-[0.85em]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={key} className="italic text-slate-200">
          {token.slice(1, -1)}
        </em>
      );
    } else if (match[2] && match[3] && isSafeHttpUrl(match[3])) {
      nodes.push(
        <a
          key={key}
          href={match[3]}
          target="_blank"
          rel="noopener noreferrer"
          className="hud-accent-text underline underline-offset-2 hover:brightness-125"
        >
          {match[2]}
        </a>
      );
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

export const SafeMarkdown: React.FC<{ content: string }> = ({ content }) => {
  const blocks: React.ReactNode[] = [];
  const parts = content.split(/(```[\s\S]*?```)/g);

  parts.forEach((part, partIndex) => {
    if (!part) return;

    if (part.startsWith('```') && part.endsWith('```')) {
      const inner = part.slice(3, -3);
      const newlineIdx = inner.indexOf('\n');
      const codeBody = newlineIdx >= 0 ? inner.slice(newlineIdx + 1) : inner;
      blocks.push(
        <pre
          key={`code-${partIndex}`}
          className="my-2.5 overflow-x-auto rounded-xl bg-black/55 border border-white/10 p-3.5 text-xs font-mono text-slate-200 leading-relaxed"
        >
          <code>{codeBody.trimEnd()}</code>
        </pre>
      );
      return;
    }

    const lines = part.split('\n');
    let listItems: string[] = [];
    let listOrdered = false;

    const flushList = (keySuffix: string) => {
      if (listItems.length === 0) return;
      const Tag = listOrdered ? 'ol' : 'ul';
      blocks.push(
        <Tag
          key={`list-${partIndex}-${keySuffix}`}
          className={`my-2 space-y-1.5 pl-5 ${listOrdered ? 'list-decimal' : 'list-disc'} text-slate-200`}
        >
          {listItems.map((item, i) => (
            <li key={i} className="leading-relaxed">
              {renderInline(item, `li-${partIndex}-${keySuffix}-${i}`)}
            </li>
          ))}
        </Tag>
      );
      listItems = [];
    };

    lines.forEach((line, lineIdx) => {
      const trimmed = line.trim();
      const bulletMatch = /^[-*]\s+(.+)$/.exec(trimmed);
      const numMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
      const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);

      if (bulletMatch) {
        if (listItems.length > 0 && listOrdered) flushList(`b-${lineIdx}`);
        listOrdered = false;
        listItems.push(bulletMatch[1]);
      } else if (numMatch) {
        if (listItems.length > 0 && !listOrdered) flushList(`n-${lineIdx}`);
        listOrdered = true;
        listItems.push(numMatch[1]);
      } else {
        flushList(`f-${lineIdx}`);
        if (!trimmed) return;
        if (headingMatch) {
          blocks.push(
            <p
              key={`h-${partIndex}-${lineIdx}`}
              className="mt-3 mb-1 text-sm font-semibold text-white"
            >
              {renderInline(headingMatch[2], `ht-${partIndex}-${lineIdx}`)}
            </p>
          );
        } else {
          blocks.push(
            <p key={`p-${partIndex}-${lineIdx}`} className="leading-relaxed mb-2 last:mb-0">
              {renderInline(line, `pt-${partIndex}-${lineIdx}`)}
            </p>
          );
        }
      }
    });

    flushList('end');
  });

  return <div className="text-[15px] text-slate-100 break-words">{blocks}</div>;
};
