import { expect, test } from 'vitest';
import {
  AmbiguousGroupError,
  chooseMainBrain,
  findGroup,
  groupNotes,
  UnknownGroupError,
  UnknownMainBrainError,
  unsortedBrain,
  type CitedNote,
} from './main-brains.ts';
import { mapMainBrains, type PlacedNote } from './main-brain-galaxy.ts';

let next = 0;
const id = () =>
  `${(++next).toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
const typed = (label: string, note_id = id()): CitedNote => ({
  note_id,
  source_id: id(),
  label,
  manual: true,
});
const cited = (source_id: string, label: string, note_id = id()) => ({
  note_id,
  source_id,
  label,
  manual: false,
});
const shown = (rows: CitedNote[]) =>
  groupNotes(rows).map(({ name, note_ids }) => [name, note_ids.length]);

test('a project typed by hand is one group, whatever its capitals and spaces', () => {
  const rows = [
    typed('Windmill'),
    typed('windmill '),
    typed('  WINDMILL'),
    typed('Windmill'),
    typed('Solar\n  site'),
    typed('solar site'),
  ];
  // The most used spelling is the one shown.
  expect(shown(rows)).toEqual([
    ['Windmill', 4],
    ['Solar site', 2],
  ]);
});

test('a file is one group, and a note counts once however often it cites it', () => {
  const file = id();
  const twice = id();
  const rows = [
    cited(file, 'call.txt', twice),
    cited(file, 'call.txt', twice),
    cited(file, 'call.txt'),
    typed('Windmill', twice),
  ];
  expect(shown(rows)).toEqual([
    ['call.txt', 2],
    ['Windmill', 1],
  ]);
});

test('groups are sorted by size, then by name', () => {
  const rows = [typed('b'), typed('a'), typed('c'), typed('c')];
  expect(shown(rows).map(([name]) => name)).toEqual(['c', 'a', 'b']);
});

test('names that two groups share can still be told apart', () => {
  const [first, second] = [id(), id()];
  const rows = [
    cited(first, 'Notes.md'),
    cited(first, 'Notes.md'),
    cited(second, 'notes.md'),
    typed('NOTES.md'),
  ];
  const names = [
    `Notes.md [${first.slice(0, 8)}]`,
    `notes.md [${second.slice(0, 8)}]`,
    'NOTES.md [saved notes]',
  ];
  const groups = groupNotes(rows);
  expect(groups.map(({ name }) => name).sort()).toEqual([...names].sort());
  // Every listed name finds its own group.
  for (const group of groups)
    expect(findGroup(groups, group.name.toUpperCase())).toBe(group);
  try {
    findGroup(groups, 'notes.MD');
    expect.unreachable();
  } catch (error) {
    expect(error).toBeInstanceOf(AmbiguousGroupError);
    expect((error as AmbiguousGroupError).choices.sort()).toEqual(names.sort());
  }
});

test('an unknown group lists the closest names and never guesses', () => {
  const groups = groupNotes(
    [
      'Windmill',
      'Windmill website.md',
      'Solar site',
      'OrbitAI',
      'TubeText',
      'Portfolio',
      'Weekly notes',
    ].map((label) => typed(label)),
  );
  const closest = (name: string) => {
    try {
      findGroup(groups, name);
      return expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(UnknownGroupError);
      return (error as UnknownGroupError).closest;
    }
  };
  expect(closest('Windmil').slice(0, 2)).toEqual([
    'Windmill',
    'Windmill website.md',
  ]);
  expect(closest('tube text')[0]).toBe('TubeText');
  expect(closest('zzz')).toHaveLength(5);
  expect(findGroup(groups, ' solar  SITE ').name).toBe('Solar site');
});

test('main brains are found by name, also Unsorted', () => {
  const brains = [
    { id: id(), name: 'Agent memory', description: 'how agents remember' },
    { id: id(), name: 'Jobs and AI’s impact', description: 'careers' },
  ];
  expect(chooseMainBrain(brains, ' agent  MEMORY')).toMatchObject(brains[0]);
  expect(chooseMainBrain(brains, 'unsorted')).toMatchObject(unsortedBrain);
  // A plain apostrophe is what a keyboard types.
  expect(chooseMainBrain(brains, "Jobs and AI's impact")).toMatchObject(
    brains[1],
  );
  try {
    chooseMainBrain(brains, 'Memory', 2);
    expect.unreachable();
  } catch (error) {
    expect(error).toBeInstanceOf(UnknownMainBrainError);
    expect(error).toMatchObject({
      names: ['Agent memory', 'Jobs and AI’s impact', 'Unsorted'],
      need: 2,
    });
  }
  // Before the first list is applied there is nothing to choose from.
  expect(() => chooseMainBrain([], 'Unsorted')).toThrow(UnknownMainBrainError);
});

const memory = { id: id(), name: 'Memory', description: 'how agents remember' };
const aboutMe = { id: id(), name: 'About me', description: 'who I am' };
const place = (
  row: CitedNote,
  main_brain_id = memory.id,
  more: Partial<PlacedNote> = {},
): PlacedNote => ({
  ...row,
  main_brain_id,
  home: true,
  recent: false,
  x: 1,
  y: 2,
  z: 3,
  ...more,
});

test('the galaxy keeps the order of the main brains, also of an empty one', () => {
  const note = typed('Windmill');
  const loose = typed('Loose');
  const map = mapMainBrains(
    [aboutMe, memory],
    [place(note), place(loose, unsortedBrain.id)],
  );
  expect(
    map.map(({ name, note_count, groups, unsorted }) => [
      name,
      note_count,
      groups.length,
      unsorted,
    ]),
  ).toEqual([
    ['About me', 0, 0, false],
    ['Memory', 1, 1, false],
    ['Unsorted', 1, 1, true],
  ]);
  // Nothing is left to sort, so there is no Unsorted.
  expect(
    mapMainBrains([memory], [place(note)]).map(({ name }) => name),
  ).toEqual(['Memory']);
});

test('a note from two files is placed once and counted in both, as get_brain does', () => {
  const [a, b, both] = [id(), id(), id()];
  const rows = [
    place(cited(a, 'a.md', both)),
    place(cited(a, 'a.md')),
    place(cited(b, 'b.md', both), memory.id, { home: false }),
    place(cited(b, 'b.md')),
    place(cited(b, 'b.md')),
  ];
  const [brain] = mapMainBrains([memory], rows);
  expect(brain.note_count).toBe(4);
  expect(
    brain.groups.map(({ name, notes, also }) => [name, notes.length, also]),
  ).toEqual([
    ['b.md', 2, [both]],
    ['a.md', 2, []],
  ]);
  expect(
    brain.groups.map(({ name, notes, also }) => [
      name,
      notes.length + also.length,
    ]),
  ).toEqual(shown(rows));
  const drawn = brain.groups.flatMap(({ notes }) => notes.map((n) => n.id));
  expect(new Set(drawn).size).toBe(drawn.length);
  expect(drawn).toContain(both);
});

test('labels that differ only in capitals or spaces are one group of the galaxy', () => {
  const [brain] = mapMainBrains(
    [memory],
    [
      place(typed('Windmill')),
      place(typed(' windmill ')),
      place(typed('Windmill')),
    ],
  );
  expect(brain.groups.map(({ name, notes }) => [name, notes.length])).toEqual([
    ['Windmill', 3],
  ]);
});

test('a note that no dream has placed yet has no stored position', () => {
  const [brain] = mapMainBrains(
    [memory],
    [
      place(typed('Windmill'), memory.id, { x: null, y: null, z: null }),
      place(typed('Windmill'), memory.id, { recent: true }),
    ],
  );
  const [fresh, old] = brain.groups[0].notes;
  expect(fresh).toEqual({ id: fresh.id });
  expect(old).toEqual({ id: old.id, at: [1, 2, 3], recent: true });
});
