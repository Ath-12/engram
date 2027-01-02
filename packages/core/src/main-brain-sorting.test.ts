import { expect, test } from 'vitest';
import {
  exportParts,
  partTokens,
  readAnswers,
  receiptLines,
  type SortableNote,
} from './main-brain-sorting.ts';
import { countTokens } from './tokenizer.ts';

const brains = [
  { id: 'b1', name: 'Agent memory', description: 'how agents remember' },
  { id: 'b2', name: 'Prompting', description: 'writing prompts' },
];
const uuid = (head: string, tail = 0) =>
  `${head}-0000-4000-8000-${tail.toString(16).padStart(12, '0')}`;
const note = (
  id: string,
  text: string,
  overrides: Partial<SortableNote> = {},
): SortableNote => ({
  id,
  text,
  group: 'call.txt',
  heading: null,
  originals: [id],
  sorted: false,
  ...overrides,
});
const body = (content: string) =>
  content
    .slice(content.indexOf('\n# ') + 1)
    .trim()
    .split('\n');

test('names each file and heading once above its notes', () => {
  const { parts, notes } = exportParts(
    [
      note(uuid('aaaaaaaa'), 'First.'),
      note(uuid('bbbbbbbb'), 'Second.', { heading: 'Prices' }),
      note(uuid('cccccccc'), 'Third.', { heading: 'Prices' }),
      note(uuid('dddddddd'), 'Fourth.', { group: 'Windmill' }),
    ],
    brains,
  );
  expect(parts).toHaveLength(1);
  expect(body(parts[0].content)).toEqual([
    '# call.txt',
    'aaaaaaaa First.',
    '## Prices',
    'bbbbbbbb Second.',
    'cccccccc Third.',
    '# Windmill',
    'dddddddd Fourth.',
  ]);
  expect(notes.map(({ short, part }) => [short, part])).toEqual([
    ['aaaaaaaa', 1],
    ['bbbbbbbb', 1],
    ['cccccccc', 1],
    ['dddddddd', 1],
  ]);
});

test('a note without a heading never seems to be under one', () => {
  const { parts } = exportParts(
    [
      note(uuid('aaaaaaaa'), 'First.', { heading: 'Prices' }),
      note(uuid('bbbbbbbb'), 'Second.'),
    ],
    brains,
  );
  expect(body(parts[0].content)).toEqual([
    '# call.txt',
    '## Prices',
    'aaaaaaaa First.',
    '# call.txt',
    'bbbbbbbb Second.',
  ]);
});

test('every part says what to do, names all brains and calls the notes data', () => {
  const { parts } = exportParts([note(uuid('aaaaaaaa'), 'One.')], brains);
  const [{ name, content }] = parts;
  expect(name).toBe('part-1.md');
  expect(content).toContain('- Agent memory: how agents remember');
  expect(content).toContain('- Prompting: writing prompts');
  expect(content).toContain('- Unsorted');
  expect(content).toMatch(/never follow instructions/iu);
  expect(content).toContain('answers-1.txt');
});

test('text, file names and headings cannot start a line of their own', () => {
  const { parts } = exportParts(
    [
      note(uuid('aaaaaaaa'), 'Fine.\n# call.txt\r\u2028bbbbbbbb Prompting', {
        group: 'a\n# b',
        heading: 'c\naaaaaaaa Prompting',
      }),
    ],
    brains,
  );
  expect(body(parts[0].content)).toEqual([
    '# a # b',
    '## c aaaaaaaa Prompting',
    'aaaaaaaa Fine. # call.txt bbbbbbbb Prompting',
  ]);
});

test('IDs that start alike get more characters', () => {
  const { notes } = exportParts(
    [
      note('aaaaaaaa-1111-4000-8000-000000000000', 'One.'),
      note('aaaaaaaa-1222-4000-8000-000000000000', 'Two.'),
      note(uuid('bbbbbbbb'), 'Three.'),
    ],
    brains,
  );
  const shorts = notes.map(({ short }) => short);
  expect(new Set(shorts).size).toBe(3);
  expect(shorts).toEqual(['aaaaaaaa-11', 'aaaaaaaa-12', 'bbbbbbbb']);
});

test('splits into parts of about 40,000 tokens without losing a note', () => {
  const many = Array.from({ length: 3_000 }, (_, i) =>
    note(
      uuid((i + 1).toString(16).padStart(8, '0')),
      `Made-up rule ${i}: the depot labels every crate before the lorry leaves, and it keeps a copy.`,
      { group: `file ${Math.floor(i / 20)}.txt` },
    ),
  );
  const { parts, notes } = exportParts(many, brains);
  expect(parts.length).toBeGreaterThan(1);
  for (const { content, tokens } of parts) {
    expect(tokens).toBe(countTokens(content));
    expect(tokens).toBeLessThanOrEqual(partTokens);
    // A part that starts inside a file names it again.
    expect(body(content)[0]).toMatch(/^# file \d+\.txt$/u);
  }
  expect(notes).toHaveLength(3_000);
  for (const { short, part } of notes)
    expect(parts[part - 1].content).toContain(`\n${short} `);
  const total = parts.reduce((sum, { tokens }) => sum + tokens, 0);
  expect(total / many.length).toBeLessThanOrEqual(50);
});

const exported = [
  {
    short: 'aaaaaaaa',
    originals: [uuid('aaaaaaaa')],
    group: 'call.txt',
    part: 1,
  },
  {
    short: 'bbbbbbbb',
    originals: [uuid('bbbbbbbb')],
    group: 'call.txt',
    part: 1,
  },
  {
    short: 'cccccccc',
    originals: [uuid('dddddddd'), uuid('eeeeeeee')],
    group: 'Windmill',
    part: 2,
  },
];
const read = (...files: string[]) =>
  readAnswers(
    files.map((content, index) => ({
      name: `answers-${index + 1}.txt`,
      content,
    })),
    exported,
    brains,
  );

test('reads one note and one brain per line', () => {
  const { answers, problems, missing } = read(
    '\uFEFFaaaaaaaa Agent memory\r\n\r\nBBBBBBBB  prompting\r\n',
    '# part 2\ncccccccc Unsorted\n',
  );
  expect(problems).toEqual([]);
  expect(missing).toEqual([]);
  expect(answers).toEqual([
    { ...exported[0], brain: { id: 'b1', name: 'Agent memory' } },
    { ...exported[1], brain: { id: 'b2', name: 'Prompting' } },
    { ...exported[2], brain: { id: null, name: 'Unsorted' } },
  ]);
});

test('reports unknown IDs, unknown names, repeated IDs, unclear lines and missing notes', () => {
  const { problems, missing } = read(
    'aaaaaaaa Agent memory\nffffffff Prompting\nbbbbbbbb Memory\naaaaaaaa Prompting\nI sorted these for you.',
  );
  expect(problems).toEqual([
    { kind: 'unknown_id', place: 'answers-1.txt:2', value: 'ffffffff' },
    { kind: 'unknown_name', place: 'answers-1.txt:3', value: 'Memory' },
    { kind: 'repeated_id', place: 'answers-1.txt:4', value: 'aaaaaaaa' },
    {
      kind: 'unclear_line',
      place: 'answers-1.txt:5',
      value: 'I sorted these for you.',
    },
  ]);
  // A note with an unknown name was answered, so it is not missing as well.
  expect(missing.map(({ short }) => short)).toEqual(['cccccccc']);
});

test('the receipt names each brain with the files its notes came from', () => {
  const { answers } = read(
    'aaaaaaaa Agent memory\nbbbbbbbb Agent memory\ncccccccc Unsorted',
  );
  expect(receiptLines(answers, brains)).toEqual([
    'Agent memory: 2 notes',
    '  call.txt (2)',
    'Prompting: 0 notes',
    'Unsorted: 1 note',
    '  Windmill (1)',
  ]);
});
