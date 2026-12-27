export interface InlineMentionMatch {
  query: string;
  start: number;
  end: number;
}

const MAX_MENTION_SPACES = 2;
const MAX_MENTION_CHARS = 40;

function isBoundaryWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\u00a0';
}

export function detectInlineMention(
  text: string,
  cursorPos: number,
): InlineMentionMatch | null {
  if (cursorPos <= 0 || cursorPos > text.length) {
    return null;
  }

  let spaceCount = 0;

  for (let i = cursorPos - 1; i >= 0; i -= 1) {
    const ch = text[i];

    if (ch === '@') {
      const prev = text[i - 1];
      const hasValidBoundary =
        i === 0 || (prev !== undefined && isBoundaryWhitespace(prev));
      if (!hasValidBoundary) {
        return null;
      }
      return {
        query: text.slice(i + 1, cursorPos),
        start: i,
        end: cursorPos,
      };
    }

    if (cursorPos - i > MAX_MENTION_CHARS) {
      return null;
    }

    if (ch === '\n' || ch === '\r' || ch === '\t') {
      return null;
    }

    if (ch === ' ') {
      spaceCount += 1;
      if (spaceCount > MAX_MENTION_SPACES) {
        return null;
      }
    }
  }

  return null;
}

export function removeInlineMention(
  text: string,
  match: InlineMentionMatch,
): { nextText: string; nextCursorPos: number } {
  const start = Math.max(0, Math.min(match.start, text.length));
  const end = Math.max(start, Math.min(match.end, text.length));
  const before = text.slice(0, start);
  const rawAfter = text.slice(end);
  const shouldCollapseLeadingSpace =
    (before.length === 0 || before.endsWith(' ') || before.endsWith('\t')) &&
    rawAfter.startsWith(' ');
  const after = shouldCollapseLeadingSpace ? rawAfter.slice(1) : rawAfter;

  return {
    nextText: before + after,
    nextCursorPos: before.length,
  };
}
