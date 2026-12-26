import { describe, expect, it } from 'vitest';
import {
  parseInlineMarkdown,
  parseMarkdownBlocks,
  sanitizeLinkHref,
} from './markdown-parser';

describe('markdown-parser', () => {
  it('parses the scorecard summary message with bold spans intact', () => {
    const msg =
      "For the current term (**TERM-26-27**), your personal scorecard currently stands at **0.00 total points** across all 5 pillars, placing you at **Rank 26 out of 79** eligible members. There are no approved ledger entries recorded in your recent history yet. If you'd like, we can check specific scoring rules or review audit logs if you're expecting recent updates!";

    const blocks = parseMarkdownBlocks(msg);
    expect(blocks).toHaveLength(1);
    const para = blocks[0];
    expect(para?.type).toBe('paragraph');
    if (para?.type !== 'paragraph') return;

    const boldTexts = para.children
      .filter((n) => n.type === 'bold')
      .map((n) => (n.type === 'bold' && n.children[0]?.type === 'text' ? n.children[0].text : ''));

    expect(boldTexts).toEqual(['TERM-26-27', '0.00 total points', 'Rank 26 out of 79']);
  });

  it('parses headings, lists, blockquotes, horizontal rules, and 5-pillar tables', () => {
    const md = [
      '### 📊 Scorecard Summary',
      '',
      '| Pillar | Points |',
      '| --- | --- |',
      '| Managerial | `0.00` |',
      '| Discipline | `0.00` |',
      '',
      '- First item',
      '* Second item',
      '• Third item',
      '',
      '1. Step one',
      '2. Step two',
      '',
      '> Review the card below and press **Confirm change**.',
      '',
      '---',
    ].join('\n');

    const blocks = parseMarkdownBlocks(md);
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'table',
      'ul',
      'ol',
      'blockquote',
      'hr',
    ]);

    const table = blocks[1];
    expect(table?.type).toBe('table');
    if (table?.type === 'table') {
      expect(table.headers).toHaveLength(2);
      expect(table.rows).toHaveLength(2);
      expect(table.rows[0]?.[1]).toEqual([{ type: 'code', code: '0.00' }]);
    }

    const ul = blocks[2];
    expect(ul?.type).toBe('ul');
    if (ul?.type === 'ul') expect(ul.items).toHaveLength(3);

    const ol = blocks[3];
    expect(ol?.type).toBe('ol');
    if (ol?.type === 'ol') expect(ol.items).toHaveLength(2);
  });

  it('preserves snake_case identifiers without italicizing them', () => {
    const nodes = parseInlineMarkdown(
      'Use `prepare_score_change` or plain prepare_score_change and TERM_26_27, plus _emphasized_ and *italic*.',
    );
    const italics = nodes.filter((n) => n.type === 'italic');
    expect(italics).toHaveLength(2);
    const fullText = nodes
      .filter((n) => n.type === 'text')
      .map((n) => n.text)
      .join('');
    expect(fullText).toContain('prepare_score_change');
    expect(fullText).toContain('TERM_26_27');
  });

  it('sanitizes link hrefs and drops unsafe schemes', () => {
    expect(sanitizeLinkHref('https://nvmsa.org/rules')).toBe('https://nvmsa.org/rules');
    expect(sanitizeLinkHref('http://localhost:5173/nvmsaOs')).toBe('http://localhost:5173/nvmsaOs');
    expect(sanitizeLinkHref('/nvmsaOs/scoring')).toBe('/nvmsaOs/scoring');
    expect(sanitizeLinkHref('javascript:alert(1)')).toBeNull();
    expect(sanitizeLinkHref('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeLinkHref('vbscript:msgbox(1)')).toBeNull();

    const parsed = parseInlineMarkdown(
      'Safe [Scoring](/nvmsaOs/scoring) and bad [Click](javascript:alert(1))',
    );
    expect(parsed.find((n) => n.type === 'link')).toEqual({
      type: 'link',
      label: 'Scoring',
      href: '/nvmsaOs/scoring',
    });
    expect(parsed.filter((n) => n.type === 'link')).toHaveLength(1);
    const joinedText = parsed
      .filter((n) => n.type === 'text')
      .map((n) => n.text)
      .join('');
    expect(joinedText).toContain('Click');
  });

  it('is streaming-safe with unclosed bold, code, italic, and link tokens', () => {
    const partial = 'Currently at **12.50 pts and `TERM-26-27 and *note and [open](https://ex';
    const nodes = parseInlineMarkdown(partial);
    expect(nodes.length).toBeGreaterThan(0);
    const text = nodes.map((n) => (n.type === 'text' ? n.text : '')).join('');
    expect(text).toContain('**12.50 pts');
    expect(text).toContain('`TERM-26-27');
  });

  it('handles mixed Arabic RTL text with bold metrics and English codes', () => {
    const arabic = 'للفصل الحالي (**TERM-26-27**)، رصيدك هو **14.50 نقطة** في المركز **3 من 79**.';
    const blocks = parseMarkdownBlocks(arabic);
    expect(blocks).toHaveLength(1);
    const para = blocks[0];
    if (para?.type !== 'paragraph') throw new Error('Expected paragraph');
    const bolds = para.children.filter((n) => n.type === 'bold');
    expect(bolds).toHaveLength(3);
  });

  it('parses GFM table column alignments (start, center, end)', () => {
    const md = [
      '| Modifier | Type | Effect |',
      '| :--- | :---: | ---: |',
      '| `CI_VIOLATION_MINUS_50` | Penalty | -50% |',
    ].join('\n');

    const blocks = parseMarkdownBlocks(md);
    expect(blocks).toHaveLength(1);
    const table = blocks[0];
    expect(table?.type).toBe('table');
    if (table?.type === 'table') {
      expect(table.alignments).toEqual(['start', 'center', 'end']);
    }
  });
});
