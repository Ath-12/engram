import { expect, test } from 'vitest';
import type { TestEmbedder } from './models.ts';
import { compareIndexes, type LibraryNote } from './private.ts';

// Meaning is faked: a text that names the kiln points one way, and everything
// else points the other way.
const vector = (text: string) => (text.includes('kiln') ? [1, 0] : [0, 1]);
const embedder: TestEmbedder = {
  question: async (text) => vector(text),
  note: async ([first]) => ({ vector: vector(first), used: 0 }),
};
const note = (
  id: string,
  text: string,
  label: string,
  hash: string,
  manual = false,
): LibraryNote => ({
  id,
  text,
  refs: [{ label, heading: null, hash, manual }],
});

// Only the title says that note z is about the kiln.
const notes = [
  ...Array.from({ length: 12 }, (_, i) =>
    note(`a${String(i).padStart(2, '0')}`, 'Secret filler.', 'other.txt', 'h2'),
  ),
  note('z', 'Secret repair took 3 days.', 'The kiln.txt', 'h1'),
  note('hand', 'Secret spare key.', 'kiln by hand', 'h3', true),
];
const entries = [
  {
    id: 'G01',
    query: 'how long was the kiln broken?',
    expected: [{ fact: 'Three days.', sources: ['file-01'] }],
  },
  {
    id: 'G02',
    query: 'what about the missing one?',
    expected: [{ fact: 'Gone.', sources: ['file-09'] }],
  },
  { id: 'G03', query: 'nothing?', expected: [] },
];

async function run(missing: number, library = notes) {
  const lines: string[] = [];
  await compareIndexes(
    library,
    {
      entries,
      hashes: new Map([
        ['h1', 'file-01'],
        ['h2', 'file-02'],
      ]),
      candidate: 'B',
    },
    {
      load: async () => embedder,
      missing: async () => missing,
      print: (line) => lines.push(line),
    },
  );
  return lines.join('\n');
}

test('counts what the title gains and prints no private text', async () => {
  const screen = await run(0);
  expect(screen).toContain('Model download: none');
  expect(screen).toContain('Notes: 14. From files: 13. By hand: 1.');
  expect(screen).toContain('Questions whose files are in the library: 1.');
  expect(screen).toContain('A right file in the top 5 | 0 | 1 | 1 | 0');
  expect(screen).toContain('A right file in the top 10 | 0 | 1 | 1 | 0');
  expect(screen).not.toMatch(/secret|kiln|\.txt|file-0|G0|broken/iu);
});

test('names the download size and shows progress on a large library', async () => {
  const many = Array.from({ length: 600 }, (_, i) => ({
    ...notes[0],
    id: String(i),
  }));
  const screen = await run(34_726_871, [...many, notes[12]]);
  expect(screen).toContain('Model download: about 35 MB');
  expect(screen).toMatch(/A: 250 of 601 notes, about \d+\.\d s left\./u);
  expect(screen).toMatch(/B: 500 of 601 notes/u);
});

test('stops when no expected file is in the library', async () => {
  expect(await run(0, notes.slice(0, 3))).toContain('Nothing to compare.');
});
