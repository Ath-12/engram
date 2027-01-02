import { expect, test } from 'vitest';
import {
  MainBrainListError,
  parseMainBrainList,
  planMainBrainList,
  type StoredMainBrain,
} from './main-brain-list.ts';

const stored = (
  name: string,
  overrides: Partial<StoredMainBrain> = {},
): StoredMainBrain => ({
  id: `id of ${name}`,
  name,
  description: `about ${name}`,
  removed: false,
  notes: 0,
  ...overrides,
});
const plan = (current: StoredMainBrain[], text: string) =>
  planMainBrainList(current, parseMainBrainList(text));

test('reads one brain per line in order, and skips blank lines and remarks', () => {
  expect(
    parseMainBrainList(
      '\uFEFF# My list\r\n\r\nAgent memory: how agents store: and find\r\n  Engram :  how it was built  \r\n',
    ),
  ).toEqual([
    { name: 'Agent memory', description: 'how agents store: and find' },
    { name: 'Engram', description: 'how it was built' },
  ]);
  expect(parseMainBrainList('Solar (was Sarvoday): the site')).toEqual([
    { name: 'Solar', previousName: 'Sarvoday', description: 'the site' },
  ]);
});

test.each([
  ['', /no main brain/iu],
  ['Agent memory', /line 1/iu],
  ['Agent memory:', /line 1/iu],
  [': something', /line 1/iu],
  ['A: x\nunsorted: y', /line 2.*reserved/iu],
  ['inbox: y', /reserved/iu],
  ['A: x\n a : y', /line 2.*twice/iu],
  [`${'n'.repeat(61)}: x`, /line 1.*60/iu],
  [`A: ${'d'.repeat(201)}`, /line 1.*200/iu],
])('refuses a list it cannot read exactly (%j)', (text, message) => {
  expect(() => parseMainBrainList(text)).toThrow(MainBrainListError);
  expect(() => parseMainBrainList(text)).toThrow(message);
});

test('finds added, described, moved and deleted brains', () => {
  const changes = plan(
    [stored('A'), stored('B'), stored('C', { notes: 12 })],
    'B: about B\nA: new words\nD: about D',
  );
  expect(changes.brains).toEqual([
    { id: 'id of B', name: 'B', description: 'about B' },
    { id: 'id of A', name: 'A', description: 'new words' },
    { id: null, name: 'D', description: 'about D' },
  ]);
  expect(changes).toMatchObject({
    added: ['D'],
    restored: [],
    renamed: [],
    described: ['A'],
    reordered: true,
    deleted: [{ id: 'id of C', name: 'C', notes: 12 }],
  });
});

test('applying the same list again changes nothing, also after a rename', () => {
  const list = 'Solar (was Sarvoday): about Sarvoday\nB: about B';
  const first = plan([stored('Sarvoday'), stored('B')], list);
  expect(first.renamed).toEqual([{ from: 'Sarvoday', to: 'Solar' }]);
  expect(first.brains[0].id).toBe('id of Sarvoday');
  expect(first.changed).toBe(true);
  const after = [
    stored('Solar', { id: 'id of Sarvoday', description: 'about Sarvoday' }),
    stored('B'),
  ];
  expect(plan(after, list)).toMatchObject({
    changed: false,
    renamed: [],
    deleted: [],
    reordered: false,
  });
});

test('two brains cannot swap names, because applying it twice would undo it', () => {
  expect(() =>
    plan([stored('A'), stored('B')], 'B (was A): about A\nA (was B): about B'),
  ).toThrow(MainBrainListError);
});

test('new capitals keep the brain and its notes', () => {
  const changes = plan([stored('agent Memory')], 'Agent memory: about it');
  expect(changes.renamed).toEqual([
    { from: 'agent Memory', to: 'Agent memory' },
  ]);
  expect(changes.deleted).toEqual([]);
});

test('a deleted brain comes back with its notes when it is listed again', () => {
  const changes = plan(
    [stored('A'), stored('Old', { removed: true, notes: 7 })],
    'A: about A\nold: about it',
  );
  expect(changes.restored).toEqual([{ name: 'old', notes: 7 }]);
  expect(changes.brains[1].id).toBe('id of Old');
  expect(changes.added).toEqual([]);
});

test('a rename of a brain that does not exist is refused', () => {
  expect(() => plan([stored('A')], 'A: x\nB (was Z): y')).toThrow(
    /"Z".*rename/iu,
  );
  // Both exist, so which one holds the notes is not clear.
  expect(() => plan([stored('A'), stored('B')], 'B (was A): y')).toThrow(
    /already.*"B"/iu,
  );
});
