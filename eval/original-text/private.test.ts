import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import type { SourceFormat } from '../../packages/core/src/chunk.ts';
import type { ReadOnlySearchResult } from '../../packages/core/src/search.ts';
import { compareOnLibrary, type StoredFile } from './private.ts';

const texts = {
  kiln: 'The secret kiln broke. Mending it took 3 days.\n',
  shop: 'The secret shop opens at nine.\n',
};
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const kiln: StoredFile = {
  id: 'kiln',
  label: 'Secret kiln call.txt',
  hash: hash(texts.kiln),
  searchable: true,
};
const shop: StoredFile = {
  id: 'shop',
  label: 'Secret shop.txt',
  hash: hash(texts.shop),
  searchable: true,
};
const entries = [
  {
    id: 'G01',
    query: 'how long was the kiln broken?',
    expected: [{ fact: 'Secret: three days.', sources: ['file-01'] }],
  },
  {
    id: 'G02',
    query: 'when does the shop open?',
    expected: [{ fact: 'Secret: at nine.', sources: ['file-02'] }],
  },
  {
    id: 'G03',
    query: 'what about a file that was never imported?',
    expected: [{ fact: 'Gone.', sources: ['file-09'] }],
  },
  { id: 'G04', query: 'nothing?', expected: [] },
];
// Only the parts that the reply needs.
const result = {
  notes: Array.from({ length: 10 }, (_, i) => ({
    id: `0000000${i}-0000-4000-a000-000000000000`,
    text: `Secret note ${i}.`,
    source_references: [
      {
        source_id: 'shop',
        source_label: shop.label,
        chunk_id: 'chunk',
        locator: { ordinal: 0, start_byte: 0, end_byte: 5 },
      },
    ],
    open_contradictions: [],
  })),
  proof: { whole_library_baseline: { tokens: 900 } },
} as unknown as ReadOnlySearchResult;

async function run(stored: string[]) {
  const screen: string[] = [];
  const saved = new Map<string, string>();
  await compareOnLibrary(
    {
      entries,
      hashes: new Map([
        [kiln.hash, 'file-01'],
        [shop.hash, 'file-02'],
      ]),
      candidate: 'M1',
      files: [kiln, shop],
    },
    {
      originals: async (wanted) =>
        new Map(
          stored
            .filter((text) => wanted.has(hash(text)))
            .map((text) => [
              hash(text),
              new Map<SourceFormat, Buffer>([['text', Buffer.from(text)]]),
            ]),
        ),
      search: async () => result,
      embed: async (text) => (/kiln/u.test(text) ? [1, 0] : [0, 1]),
      print: (line) => screen.push(line),
      save: async (name, content) => void saved.set(name, content),
    },
  );
  const [worksheet, key] = [...saved.values()];
  return {
    screen: screen.join('\n'),
    names: [...saved.keys()],
    worksheet,
    key,
  };
}

test('shows only counts and keeps the methods out of the worksheet', async () => {
  const { screen, names, worksheet, key } = await run([texts.kiln, texts.shop]);
  expect(screen).toContain('Original files found: 2. Missing: 0.');
  expect(screen).toContain(
    'Covered questions: 2. With their original file: 2. Without it: 0.',
  );
  expect(screen).toContain('Passages: 2.');
  expect(screen).toMatch(/N10: \d+ tokens[^]*M1: \d+ tokens/u);
  expect(screen).not.toMatch(/secret|kiln|shop/iu);

  expect(names[0]).toMatch(/^original-text-[0-9a-f]{8}\.md$/u);
  expect(names[1]).toBe(names[0].replace('.md', '-key.json'));
  expect(worksheet).not.toMatch(/N10|M1|MISSING/u);
  const order = JSON.parse(key) as Record<string, { X: string; Y: string }>;
  expect(Object.keys(order)).toEqual(['G01', 'G02']);
  const [first, second] = worksheet.split('## G02');
  const replies = first.split(/### Reply [XY]/u);
  const [notes, mixed] =
    order.G01.X === 'N10' ? [replies[1], replies[2]] : [replies[2], replies[1]];
  expect(notes).toContain('10 closest notes');
  expect(notes).not.toContain('Original text:');
  expect(mixed).toContain('Secret note 4.');
  expect(mixed).not.toContain('Secret note 5.');
  expect(mixed).toContain('# Secret kiln call.txt');
  expect(mixed).toContain('Original text: The secret kiln broke. Mending it');
  // A file with notes and a passage is named once in each of the two replies.
  expect(second).toContain('Original text: The secret shop opens');
  expect(second.split('# Secret shop.txt')).toHaveLength(3);
});

test('keeps and marks a question whose original is missing', async () => {
  const { screen, worksheet } = await run([texts.kiln]);
  expect(screen).toContain('Original files found: 1. Missing: 1.');
  expect(screen).toContain(
    'Covered questions: 2. With their original file: 1. Without it: 1.',
  );
  const [first, second] = worksheet.split('## G02');
  expect(first).toContain('Original file: available');
  expect(second).toContain('Original file: **MISSING**');
});
