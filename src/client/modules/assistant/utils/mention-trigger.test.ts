import { describe, expect, it } from 'vitest';
import {
  detectInlineMention,
  removeInlineMention,
} from './mention-trigger';

describe('detectInlineMention', () => {
  it('detects bare @ at start of input', () => {
    expect(detectInlineMention('@', 1)).toEqual({
      query: '',
      start: 0,
      end: 1,
    });
  });

  it('detects English query at start of input', () => {
    expect(detectInlineMention('@ahmed', 6)).toEqual({
      query: 'ahmed',
      start: 0,
      end: 6,
    });
  });

  it('detects Arabic multi-word query after whitespace', () => {
    expect(detectInlineMention('Ask about @أحمد علي', 19)).toEqual({
      query: 'أحمد علي',
      start: 10,
      end: 19,
    });
  });

  it('detects mention at cursor position in the middle of text with multiple @ tokens', () => {
    expect(detectInlineMention('Compare @scome and @ahmed', 14)).toEqual({
      query: 'scome',
      start: 8,
      end: 14,
    });
  });

  it('detects the second mention when cursor is at the end', () => {
    expect(detectInlineMention('Compare @scome and @ahmed', 25)).toEqual({
      query: 'ahmed',
      start: 19,
      end: 25,
    });
  });

  it('rejects email addresses and @ preceded by non-whitespace characters', () => {
    expect(detectInlineMention('ahmed@gmail.com', 15)).toBeNull();
    expect(detectInlineMention('email:test@nvmsa.org', 20)).toBeNull();
    expect(detectInlineMention('@@ahmed', 7)).toBeNull();
  });

  it('rejects mentions with more than 2 spaces after @', () => {
    expect(detectInlineMention('@ahmed ali mohamed', 18)).toEqual({
      query: 'ahmed ali mohamed',
      start: 0,
      end: 18,
    });
    expect(detectInlineMention('@ahmed ali mohamed hassan', 25)).toBeNull();
  });

  it('allows queries up to 40 characters and rejects queries of 41 or more characters', () => {
    const fortyChars = 'a'.repeat(40);
    const fortyOneChars = 'a'.repeat(41);

    expect(detectInlineMention(`@${fortyChars}`, 41)).toEqual({
      query: fortyChars,
      start: 0,
      end: 41,
    });
    expect(detectInlineMention(`@${fortyOneChars}`, 42)).toBeNull();
    expect(detectInlineMention(`Ask @${fortyOneChars}`, 46)).toBeNull();
  });

  it('returns null when cursor is at start, negative, out of bounds, or separated by newline', () => {
    expect(detectInlineMention('@ahmed', 0)).toBeNull();
    expect(detectInlineMention('@ahmed', -1)).toBeNull();
    expect(detectInlineMention('@ahmed', 7)).toBeNull();
    expect(detectInlineMention('@ahmed\nnext line', 16)).toBeNull();
  });

  it('detects mention after a newline boundary', () => {
    expect(detectInlineMention('First line\n@scome', 17)).toEqual({
      query: 'scome',
      start: 11,
      end: 17,
    });
  });
});

describe('removeInlineMention', () => {
  it('removes an inline mention and collapses the duplicate surrounding space', () => {
    expect(
      removeInlineMention('Ask @ahmed about score', {
        query: 'ahmed',
        start: 4,
        end: 10,
      }),
    ).toEqual({
      nextText: 'Ask about score',
      nextCursorPos: 4,
    });
  });

  it('removes a leading mention and trims the single trailing space', () => {
    expect(
      removeInlineMention('@ahmed hello world', {
        query: 'ahmed',
        start: 0,
        end: 6,
      }),
    ).toEqual({
      nextText: 'hello world',
      nextCursorPos: 0,
    });
  });

  it('removes a trailing mention while preserving the preceding space', () => {
    expect(
      removeInlineMention('Ask @ahmed', {
        query: 'ahmed',
        start: 4,
        end: 10,
      }),
    ).toEqual({
      nextText: 'Ask ',
      nextCursorPos: 4,
    });
  });
});
