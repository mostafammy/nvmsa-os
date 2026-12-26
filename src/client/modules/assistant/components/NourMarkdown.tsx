import { Fragment, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  parseMarkdownBlocks,
  type BlockNode,
  type InlineNode,
} from '../utils/markdown-parser';

function renderInline(
  nodes: readonly InlineNode[],
  keyPrefix: string,
  onNavigate?: () => void,
): ReactNode[] {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text':
        return <Fragment key={key}>{node.text}</Fragment>;
      case 'bold':
        return (
          <strong key={key} className="font-semibold text-ink">
            {renderInline(node.children, key, onNavigate)}
          </strong>
        );
      case 'italic':
        return <em key={key}>{renderInline(node.children, key, onNavigate)}</em>;
      case 'code':
        return (
          <code
            key={key}
            className="bg-surface/85 font-mono text-[12px] text-brand-text"
            style={{
              padding: '0.1rem 0.35rem',
              borderRadius: '0.375rem',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              direction: 'ltr',
              unicodeBidi: 'isolate',
            }}
          >
            {node.code}
          </code>
        );
      case 'link': {
        if (node.href.startsWith('/nvmsaOs/')) {
          const to = node.href.slice('/nvmsaOs'.length) || '/';
          return (
            <Link
              key={key}
              to={to}
              onClick={onNavigate}
              className="font-medium text-brand-text"
              style={{ textDecoration: 'underline', textUnderlineOffset: '2px' }}
            >
              {node.label}
            </Link>
          );
        }
        const isExternal = node.href.startsWith('http://') || node.href.startsWith('https://');
        return (
          <a
            key={key}
            href={node.href}
            className="font-medium text-brand-text"
            style={{ textDecoration: 'underline', textUnderlineOffset: '2px' }}
            {...(isExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
          >
            {node.label}
          </a>
        );
      }
    }
  });
}

function renderBlock(block: BlockNode, idx: number, onNavigate?: () => void): ReactNode {
  const key = `b-${idx}`;
  switch (block.type) {
    case 'heading': {
      const fontSize = block.level === 1 ? '15px' : block.level === 2 ? '14px' : '13px';
      const content = renderInline(block.children, key, onNavigate);
      const cls = 'font-display font-semibold text-ink';
      const style = { fontSize, lineHeight: 1.35, margin: '0.2rem 0 0' };
      if (block.level === 1) return <h3 key={key} className={cls} style={style}>{content}</h3>;
      if (block.level === 2) return <h4 key={key} className={cls} style={style}>{content}</h4>;
      return <h5 key={key} className={cls} style={style}>{content}</h5>;
    }

    case 'paragraph':
      return (
        <p key={key} style={{ margin: 0 }}>
          {renderInline(block.children, key, onNavigate)}
        </p>
      );

    case 'ul':
      return (
        <ul
          key={key}
          style={{
            margin: 0,
            paddingInlineStart: '1.25rem',
            listStyleType: 'disc',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.25rem',
          }}
        >
          {block.items.map((item, i) => (
            <li key={`${key}-i-${i}`} style={{ textAlign: 'start' }}>
              {renderInline(item, `${key}-i-${i}`, onNavigate)}
            </li>
          ))}
        </ul>
      );

    case 'ol':
      return (
        <ol
          key={key}
          style={{
            margin: 0,
            paddingInlineStart: '1.35rem',
            listStyleType: 'decimal',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.25rem',
          }}
        >
          {block.items.map((item, i) => (
            <li key={`${key}-i-${i}`} style={{ textAlign: 'start' }}>
              {renderInline(item, `${key}-i-${i}`, onNavigate)}
            </li>
          ))}
        </ol>
      );

    case 'blockquote':
      return (
        <blockquote
          key={key}
          className="bg-surface/85 text-[13px] text-ink-soft"
          style={{
            margin: 0,
            padding: '0.45rem 0.7rem',
            borderInlineStart: '2px solid rgba(212, 175, 55, 0.7)',
            borderRadius: '0.5rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.2rem',
          }}
        >
          {block.lines.map((line, i) => (
            <p key={`${key}-q-${i}`} style={{ margin: 0 }}>
              {renderInline(line, `${key}-q-${i}`, onNavigate)}
            </p>
          ))}
        </blockquote>
      );

    case 'table':
      return (
        <div
          key={key}
          style={{
            overflowX: 'auto',
            borderRadius: '0.875rem',
            border: '1px solid rgba(255, 241, 214, 0.14)',
            background:
              'linear-gradient(180deg, rgba(28, 23, 19, 0.92) 0%, rgba(19, 16, 13, 0.96) 100%)',
            boxShadow:
              '0 10px 28px -18px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(255, 241, 214, 0.06)',
            scrollbarWidth: 'thin',
          }}
        >
          <table
            className="text-[12px] tabular-nums"
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              borderSpacing: 0,
              lineHeight: 1.45,
            }}
          >
            <thead>
              <tr
                style={{
                  background: 'rgba(229, 162, 36, 0.09)',
                  borderBottom: '1px solid rgba(246, 196, 83, 0.22)',
                }}
              >
                {block.headers.map((header, cIdx) => (
                  <th
                    key={`${key}-h-${cIdx}`}
                    className="font-semibold text-brand-text"
                    style={{
                      padding: '0.55rem 0.75rem',
                      textAlign: block.alignments?.[cIdx] ?? 'start',
                      whiteSpace: 'nowrap',
                      fontSize: '11px',
                      letterSpacing: '0.03em',
                    }}
                  >
                    {renderInline(header, `${key}-h-${cIdx}`, onNavigate)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rIdx) => (
                <tr
                  key={`${key}-r-${rIdx}`}
                  style={{
                    background:
                      rIdx % 2 === 1 ? 'rgba(255, 241, 214, 0.025)' : 'transparent',
                    borderBottom:
                      rIdx < block.rows.length - 1
                        ? '1px solid rgba(255, 241, 214, 0.07)'
                        : undefined,
                  }}
                >
                  {row.map((cell, cIdx) => (
                    <td
                      key={`${key}-r-${rIdx}-c-${cIdx}`}
                      className="text-ink-soft"
                      style={{
                        padding: '0.52rem 0.75rem',
                        textAlign: block.alignments?.[cIdx] ?? 'start',
                        verticalAlign: 'top',
                      }}
                    >
                      {renderInline(cell, `${key}-r-${rIdx}-c-${cIdx}`, onNavigate)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );

    case 'hr':
      return (
        <hr
          key={key}
          style={{
            border: 0,
            borderTop: '1px solid rgba(255, 255, 255, 0.08)',
            margin: '0.25rem 0',
          }}
        />
      );
  }
}

interface NourMarkdownProps {
  content: string;
  onNavigate?: () => void;
}

export function NourMarkdown({ content, onNavigate }: NourMarkdownProps) {
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);
  return (
    <div className="space-y-2">{blocks.map((block, idx) => renderBlock(block, idx, onNavigate))}</div>
  );
}
