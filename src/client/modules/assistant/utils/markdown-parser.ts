export type InlineNode =
  | { type: 'text'; text: string }
  | { type: 'bold'; children: InlineNode[] }
  | { type: 'italic'; children: InlineNode[] }
  | { type: 'code'; code: string }
  | { type: 'link'; label: string; href: string };

export type TableAlignment = 'start' | 'center' | 'end';

export type BlockNode =
  | { type: 'heading'; level: 1 | 2 | 3; children: InlineNode[] }
  | { type: 'paragraph'; children: InlineNode[] }
  | { type: 'ul'; items: InlineNode[][] }
  | { type: 'ol'; items: InlineNode[][] }
  | { type: 'blockquote'; lines: InlineNode[][] }
  | { type: 'table'; headers: InlineNode[][]; rows: InlineNode[][][]; alignments?: TableAlignment[] }
  | { type: 'hr' };

export function sanitizeLinkHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/nvmsaOs/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
    return null;
  } catch {
    return null;
  }
}

function pushText(nodes: InlineNode[], text: string): void {
  if (!text) return;
  const prev = nodes[nodes.length - 1];
  if (prev && prev.type === 'text') {
    prev.text += text;
  } else {
    nodes.push({ type: 'text', text });
  }
}

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[\p{L}\p{N}_]/u.test(ch);
}

/**
 * Streaming-safe inline Markdown parser.
 * Supports: **bold**, *italic*, word-bounded _italic_, `code`, and sanitized [label](href).
 * Unclosed delimiters fall back cleanly to plain text.
 */
export function parseInlineMarkdown(input: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    // Inline code: `...`
    if (ch === '`') {
      const close = input.indexOf('`', i + 1);
      if (close > i + 1) {
        nodes.push({ type: 'code', code: input.slice(i + 1, close) });
        i = close + 1;
        continue;
      }
      pushText(nodes, ch);
      i += 1;
      continue;
    }

    // Link: [label](href)
    if (ch === '[') {
      const labelEnd = input.indexOf(']', i + 1);
      if (labelEnd > i + 1 && input[labelEnd + 1] === '(') {
        const hrefEnd = input.indexOf(')', labelEnd + 2);
        if (hrefEnd > labelEnd + 2) {
          const label = input.slice(i + 1, labelEnd);
          const rawHref = input.slice(labelEnd + 2, hrefEnd);
          const safeHref = sanitizeLinkHref(rawHref);
          if (safeHref) {
            nodes.push({ type: 'link', label, href: safeHref });
          } else {
            pushText(nodes, label);
          }
          i = hrefEnd + 1;
          continue;
        }
      }
      pushText(nodes, ch);
      i += 1;
      continue;
    }

    // Bold: **...**
    if (ch === '*' && input[i + 1] === '*') {
      const close = input.indexOf('**', i + 2);
      if (close > i + 2) {
        nodes.push({
          type: 'bold',
          children: parseInlineMarkdown(input.slice(i + 2, close)),
        });
        i = close + 2;
        continue;
      }
      pushText(nodes, '**');
      i += 2;
      continue;
    }

    // Italic: *...*
    if (ch === '*') {
      const close = input.indexOf('*', i + 1);
      if (close > i + 1 && input[i + 1] !== ' ' && input[close - 1] !== ' ') {
        nodes.push({
          type: 'italic',
          children: parseInlineMarkdown(input.slice(i + 1, close)),
        });
        i = close + 1;
        continue;
      }
      pushText(nodes, ch);
      i += 1;
      continue;
    }

    // Word-bounded italic: _..._ (must NOT break snake_case like prepare_score_change)
    if (ch === '_' && !isWordChar(input[i - 1])) {
      let close = input.indexOf('_', i + 1);
      while (close > i + 1) {
        const after = input[close + 1];
        const beforeClose = input[close - 1];
        if (!isWordChar(after) && input[i + 1] !== ' ' && beforeClose !== ' ') {
          nodes.push({
            type: 'italic',
            children: parseInlineMarkdown(input.slice(i + 1, close)),
          });
          i = close + 1;
          break;
        }
        close = input.indexOf('_', close + 1);
      }
      if (close > i) {
        continue;
      }
      pushText(nodes, ch);
      i += 1;
      continue;
    }

    pushText(nodes, ch ?? '');
    i += 1;
  }

  return nodes;
}

const HEADING_RE = /^(#{1,3})\s+(.*)$/;
const UL_RE = /^\s*(?:[-*]|•)\s+(.*)$/;
const OL_RE = /^\s*\d+\.\s+(.*)$/;
const HR_RE = /^\s*(?:---|\*\*\*)\s*$/;
const BLOCKQUOTE_RE = /^\s*>\s?(.*)$/;
const TABLE_SEP_RE = /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/;

function isTableRowLine(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.includes('|') && trimmed.replace(/\|/g, '').trim().length > 0;
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((cell) => cell.trim());
}

function parseTableAlignments(separatorLine: string, colCount: number): TableAlignment[] {
  const cells = splitTableRow(separatorLine);
  return Array.from({ length: colCount }, (_, idx) => {
    const cell = (cells[idx] ?? '').trim();
    const startsColon = cell.startsWith(':');
    const endsColon = cell.endsWith(':');
    if (startsColon && endsColon) return 'center';
    if (endsColon) return 'end';
    return 'start';
  });
}

/**
 * Pure, streaming-safe Markdown block parser supporting headings (1-3),
 * paragraphs, unordered/ordered lists, blockquotes, pipe tables, and horizontal rules.
 */
export function parseMarkdownBlocks(input: string): BlockNode[] {
  const normalized = input.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const blocks: BlockNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (HR_RE.test(line)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    const headingMatch = HEADING_RE.exec(trimmed);
    if (headingMatch) {
      const hashes = headingMatch[1] ?? '#';
      const content = headingMatch[2] ?? '';
      const level = Math.min(3, Math.max(1, hashes.length)) as 1 | 2 | 3;
      blocks.push({ type: 'heading', level, children: parseInlineMarkdown(content) });
      i += 1;
      continue;
    }

    // Pipe table: header row + separator row (+ 0 or more body rows)
    const nextLine = lines[i + 1];
    if (nextLine !== undefined && isTableRowLine(line) && TABLE_SEP_RE.test(nextLine)) {
      const headers = splitTableRow(line).map((cell) => parseInlineMarkdown(cell));
      const alignments = parseTableAlignments(nextLine, headers.length);
      const rows: InlineNode[][][] = [];
      i += 2;
      while (i < lines.length) {
        const rowLine = lines[i] ?? '';
        if (!rowLine.trim() || !isTableRowLine(rowLine)) break;
        const cells = splitTableRow(rowLine);
        const padded = headers.map((_, idx) => parseInlineMarkdown(cells[idx] ?? ''));
        rows.push(padded);
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows, alignments });
      continue;
    }

    if (BLOCKQUOTE_RE.test(line)) {
      const quoteLines: InlineNode[][] = [];
      while (i < lines.length) {
        const match = BLOCKQUOTE_RE.exec(lines[i] ?? '');
        if (!match) break;
        quoteLines.push(parseInlineMarkdown(match[1] ?? ''));
        i += 1;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    if (UL_RE.test(line)) {
      const items: InlineNode[][] = [];
      while (i < lines.length) {
        const match = UL_RE.exec(lines[i] ?? '');
        if (!match) break;
        items.push(parseInlineMarkdown(match[1] ?? ''));
        i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    if (OL_RE.test(line)) {
      const items: InlineNode[][] = [];
      while (i < lines.length) {
        const match = OL_RE.exec(lines[i] ?? '');
        if (!match) break;
        items.push(parseInlineMarkdown(match[1] ?? ''));
        i += 1;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // Paragraph: collect contiguous plain lines until blank or next block starter
    const paraLines: string[] = [];
    while (i < lines.length) {
      const current = lines[i] ?? '';
      const currentTrimmed = current.trim();
      if (
        !currentTrimmed ||
        HR_RE.test(current) ||
        HEADING_RE.test(currentTrimmed) ||
        BLOCKQUOTE_RE.test(current) ||
        UL_RE.test(current) ||
        OL_RE.test(current)
      ) {
        break;
      }
      const peek = lines[i + 1];
      if (peek !== undefined && isTableRowLine(current) && TABLE_SEP_RE.test(peek)) {
        break;
      }
      paraLines.push(currentTrimmed);
      i += 1;
    }
    blocks.push({
      type: 'paragraph',
      children: parseInlineMarkdown(paraLines.join(' ')),
    });
  }

  return blocks;
}
