import { describe, expect, it } from 'vitest';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import { toTranscript } from './flatten.ts';
import { passageAround, textBlocks } from '../../packages/core/src/passage.ts';

const locate = (text: string, quote: string) => {
  const start = text.indexOf(quote);
  return { start, end: start + quote.length };
};
const words = (word: string, count: number) =>
  Array.from({ length: count }, () => word).join(' ');

describe('passageAround', () => {
  const paragraphs = Array.from(
    { length: 9 },
    (_, i) => `Paragraph ${i} ${words('apple', 50)}.`,
  );
  const text = paragraphs.join('\n\n');

  it('returns whole paragraphs around the quote within the limit', () => {
    const span = passageAround(text, locate(text, 'Paragraph 4'), 200);
    const passage = text.slice(span.start, span.end).trim();
    expect(passage).toContain('Paragraph 4');
    expect(countTokens(passage)).toBeLessThanOrEqual(200);
    for (const part of passage.split(/\n\n/u))
      expect(paragraphs).toContain(part);
  });
  it('cuts an oversized paragraph at sentences and keeps the quote', () => {
    const long = Array.from(
      { length: 60 },
      (_, i) => `Fact ${i} is ${words('pear', 10)}.`,
    ).join(' ');
    const span = passageAround(long, locate(long, 'Fact 30 is'), 100);
    const passage = long.slice(span.start, span.end);
    expect(passage).toContain('Fact 30 is');
    expect(countTokens(passage.trim())).toBeLessThanOrEqual(100);
    expect(passage.trim()).toMatch(/^Fact \d+ .*\.$/u);
  });
  it('treats timestamps and headings as block starts', () => {
    const blocks = textBlocks(
      '# Title\nBody one.\n\n[00:00] a b\n[01:00] c d\n',
    );
    expect(blocks).toHaveLength(4);
  });
});

it('builds a transcript without headings and with regular timestamps', () => {
  const body = Array.from(
    { length: 40 },
    (_, i) => `Sentence ${i} has exactly seven words here.`,
  ).join(' ');
  const result = toTranscript(
    `---\ntitle: x\n---\n# Secret heading\n\n${body}\n\n- a [link](http://x.test) item\n`,
  );
  expect(result).not.toContain('Secret heading');
  expect(result).not.toContain('http');
  expect(result.match(/^\[\d\d:\d\d\] /gmu)!.length).toBe(2);
  expect(result).toContain('a link item.');
});
