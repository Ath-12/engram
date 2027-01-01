import { expect, test } from 'vitest';
import {
  EmbeddingLengthError,
  type Embedder,
} from '../../packages/core/src/embed.ts';
import { prepareSource } from '../../packages/core/src/source.ts';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import { makePassages, rank, writeReply } from './passages.ts';

const file = (text: string, format: 'markdown' | 'text' = 'text') => ({
  id: 'f',
  label: 'Kiln call.txt',
  text,
  source: prepareSource('f', format, Buffer.from(text)),
});
const embed: Embedder = async () => [1, 0];
const words = (word: string, count: number) =>
  Array.from({ length: count }, () => word).join(' ');

test('cuts at sentence ends and keeps exact places', async () => {
  const text = Array.from(
    { length: 120 },
    (_, i) => `Fact ${i} says ${words('ärlig', 12)}.`,
  ).join(' ');
  const passages = await makePassages(file(text), embed);
  expect(passages.length).toBeGreaterThan(5);
  for (const { start, end, text: body } of passages) {
    expect(text.slice(start, end)).toBe(body);
    expect(body).toMatch(/^Fact \d+ [^]*\.$/u);
    expect(countTokens(body)).toBeLessThanOrEqual(180);
  }
  // Nothing is left out.
  for (let i = 0; i < 120; i++)
    expect(passages.some(({ text }) => text.includes(`Fact ${i} `))).toBe(true);
});

test('cuts a sentence that is too long at a space', async () => {
  const text = words('pear', 1000);
  const passages = await makePassages(file(text), embed);
  for (const { text: body } of passages) {
    expect(countTokens(body)).toBeLessThanOrEqual(180);
    expect(body).toMatch(/^pear(?: pear)*$/u);
  }
});

test('halves a text that the model cannot read, at a sentence end', async () => {
  const text = 'One two three four. Five six. Seven eight nine ten.';
  const short: Embedder = async (body) => {
    if (body.length > 30) throw new EmbeddingLengthError(300);
    return [1, 0];
  };
  const passages = await makePassages(file(text), short);
  expect(passages.map(({ text }) => text)).toEqual([
    'One two three four. Five six.',
    'Seven eight nine ten.',
  ]);
});

test('ranks with the 0.30 cutoff', () => {
  const item = (id: string, similarity: number) => ({
    id,
    text: 'nothing shared',
    vector: [similarity, 0],
  });
  const ranked = rank(
    'kiln',
    [1, 0],
    [item('a', 0.3), item('b', 0.5), item('c', 0.9)],
  );
  expect(ranked.map(({ id }) => id)).toEqual(['c', 'b']);
});

test('writes passages in the format of today’s reply', async () => {
  const text = '[00:10] The kiln broke.\n[01:30] It was mended\nin May.\n';
  const passages = await makePassages(file(text), embed);
  expect(passages).toHaveLength(1);
  const lines = writeReply([], passages, 500).split('\n');
  expect(lines[0]).toMatch(/^1 closest note, \d+ tokens\. Whole library: 500/u);
  expect(lines[1]).toBe('# Kiln call.txt');
  expect(lines[2]).toMatch(/^## 0:10-/u);
  expect(lines[3]).toMatch(
    /^- [0-9a-f]{8} Original text: \[00:10\] The kiln broke\. \[01:30\] It was mended in May\.$/u,
  );
});
