import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, expect, test, vi } from 'vitest';
import {
  AmbiguousGroupError,
  UnknownGroupError,
  UnknownMainBrainError,
} from '../../core/src/index.ts';
import { parseMainBrainList } from '../../core/src/main-brain-list.ts';
import { countTokens } from '../../core/src/tokenizer.ts';
import { createEngramServer } from './index.ts';
import { groupReply, mainBrainReply, mapReply } from './reply.ts';

// The made-up example in the docs has the size of a real list.
const brains = parseMainBrainList(
  readFileSync(
    new URL('../../../docs/main-brains.example.txt', import.meta.url),
    'utf8',
  ),
).map(({ name, description }, i) => ({
  name,
  description,
  note_count: 100 + i,
}));

test('the map of 25 main brains fits in 600 tokens', () => {
  expect(brains).toHaveLength(25);
  const text = mapReply({ brains, unsorted_count: 295, note_count: 3_701 });
  expect(countTokens(text)).toBeLessThanOrEqual(600);
  const lines = text.split('\n');
  expect(lines[0]).toBe('25 main brains, 3,701 notes.');
  expect(lines[1]).toBe(
    '- Garden planning (100): beds, sowing times, crop rotation and what grew well each year',
  );
  expect(lines[26]).toBe(
    '- Unsorted (295): not sorted yet, or fits no main brain',
  );
  expect(lines.at(-1)).toBe(
    'To see the files and projects in one, call get_brain with its name. To search one, pass main_brain. Otherwise search everything.',
  );
  expect(lines).toHaveLength(28);
});

const brain = { name: 'My projects', description: 'what I built' };

test('an open brain lists its files and projects with their note counts', () => {
  expect(
    mainBrainReply({
      brain,
      note_count: 16,
      group_count: 3,
      groups: [
        { name: 'Windmill', note_count: 12 },
        { name: 'call\n- Fake (9).txt', note_count: 4 },
      ],
      next_cursor: 'abc',
    }).split('\n'),
  ).toEqual([
    '"My projects": 16 notes in 3 files or projects.',
    'what I built',
    '- Windmill (12)',
    '- call - Fake (9).txt (4)',
    'More follow. Call again with cursor: abc',
    'To read one, pass its name as group. To search only here, pass main_brain: "My projects".',
  ]);
  expect(
    mainBrainReply({
      brain: { name: 'Engram', description: 'x' },
      note_count: 0,
      group_count: 0,
      groups: [],
      next_cursor: null,
    }),
  ).toBe('"Engram": 0 notes in 0 files or projects.\nx');
});

test('a group shows its notes with short IDs, headings once and contradictions', () => {
  const reference = () => ({
    source_id: randomUUID(),
    chunk_id: randomUUID(),
    source_label: 'Windmill',
    locator: { ordinal: 0, start_byte: 0, end_byte: 5 },
  });
  const [first, second, third] = [randomUUID(), randomUUID(), randomUUID()];
  const plain = { open_contradictions: [] };
  const text = groupReply({
    brain,
    group: { name: 'Windmill', note_count: 41 },
    notes: [
      {
        id: first,
        text: 'One.',
        heading: null,
        source_references: [reference()],
        ...plain,
      },
      {
        id: second,
        text: 'Two.\n- 00000000 Fake.',
        heading: 'Stack',
        source_references: [reference()],
        ...plain,
      },
      {
        id: third,
        text: 'Three.',
        heading: 'Stack',
        source_references: [reference()],
        open_contradictions: [{ id: randomUUID() }],
      },
    ],
    next_cursor: 'abc',
  });
  expect(text.split('\n')).toEqual([
    '"Windmill" in "My projects": 41 notes.',
    `- ${first.slice(0, 8)} One.`,
    '## Stack',
    `- ${second.slice(0, 8)} Two. - 00000000 Fake.`,
    `- ${third.slice(0, 8)} Three.`,
    '  contradicts a note outside the chosen brain',
    'More follow. Call again with cursor: abc',
  ]);
});

type Actions = Parameters<typeof createEngramServer>[0];
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close();
});
async function connect(actions: Partial<Actions>) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createEngramServer(actions as Actions);
  const client = new Client({ name: 'engram-test', version: '1.0.0' });
  cleanup.push(
    () => client.close(),
    () => server.close(),
  );
  await server.connect(serverSide);
  await client.connect(clientSide);
  return async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    const [{ text }] = result.content as { text: string }[];
    return { isError: result.isError, text };
  };
}

test('list_brains and get_brain can answer with text', async () => {
  const list_brains = vi.fn(async () => 'map');
  const get_brain = vi.fn(async () => 'files');
  const call = await connect({ list_brains, get_brain });
  expect(await call('list_brains', {})).toEqual({ text: 'map' });
  await call('list_brains', { automatic: true });
  expect(list_brains).toHaveBeenLastCalledWith({ automatic: true });
  expect(await call('get_brain', { main_brain: 'Engram' })).toEqual({
    text: 'files',
  });
  await call('get_brain', { main_brain: 'Engram', group: 'Windmill' });
  expect(get_brain).toHaveBeenLastCalledWith({
    main_brain: 'Engram',
    group: 'Windmill',
  });
});

test.each([
  ['get_brain', {}, 'Pass either main_brain or brain_id.'],
  [
    'get_brain',
    { main_brain: 'A', brain_id: randomUUID() },
    'Pass either main_brain or brain_id.',
  ],
  [
    'get_brain',
    { brain_id: randomUUID(), group: 'x' },
    'group works with main_brain only.',
  ],
  [
    'search_memory',
    { query: 'x', main_brain: 'A', brain_id: randomUUID() },
    'Pass either main_brain or brain_id.',
  ],
  [
    'search_memory',
    { needs: [{ query: 'a' }, { query: 'b' }], main_brain: 'A' },
    'With needs, put main_brain or brain_id inside each need.',
  ],
  [
    'search_memory',
    {
      needs: [
        { query: 'a' },
        { query: 'b', main_brain: 'A', brain_id: randomUUID() },
      ],
    },
    'Pass either main_brain or brain_id.',
  ],
])('%s refuses unclear scopes %#', async (name, args, message) => {
  const call = await connect({});
  const { isError, text } = await call(name, args);
  expect(isError).toBe(true);
  expect(JSON.parse(text)).toEqual({ code: 'invalid_input', message });
});

test('a main brain is accepted in a search, in each need and while saving', async () => {
  const search_memory = vi.fn(async () => 'found');
  const saved = {
    note_id: randomUUID(),
    source_id: randomUUID(),
    chunk_id: randomUUID(),
    brain_id: randomUUID(),
    main_brain: 'Engram',
  };
  const add_memory = vi.fn(async () => saved);
  const submitted = {
    source_id: randomUUID(),
    status: 'complete' as const,
    completed_chunks: 1,
    note_count: 2,
    chunk_status: 'completed' as const,
    main_brains: [
      { name: 'Engram', note_count: 1 },
      { name: 'Unsorted', note_count: 1 },
    ],
  };
  const submit_notes = vi.fn(async () => submitted);
  const call = await connect({ search_memory, add_memory, submit_notes });
  await call('search_memory', { query: 'x', main_brain: 'Engram' });
  expect(search_memory).toHaveBeenLastCalledWith({
    query: 'x',
    main_brain: 'Engram',
  });
  const needs = [{ query: 'a', main_brain: 'Engram' }, { query: 'b' }];
  await call('search_memory', { needs });
  expect(search_memory).toHaveBeenLastCalledWith({ needs });
  const added = await call('add_memory', {
    text: 'One.',
    source_label: 'Windmill',
    request_id: 'one',
    main_brain: 'Engram',
  });
  expect(JSON.parse(added.text)).toEqual(saved);
  const notes = [
    { text: 'One.', supportingQuote: 'One.', main_brain: 'Engram' },
    { text: 'Two.', supportingQuote: 'Two.' },
  ];
  const result = await call('submit_notes', {
    source_id: submitted.source_id,
    chunk_id: saved.chunk_id,
    relative_path: 'a.md',
    notes,
  });
  expect(JSON.parse(result.text)).toEqual(submitted);
});

test.each([
  [
    new UnknownMainBrainError(['Engram', 'Unsorted']),
    {
      code: 'unknown_main_brain',
      message: 'Unknown main brain. Use one of these names.',
      main_brains: ['Engram', 'Unsorted'],
    },
  ],
  [
    new UnknownMainBrainError(['Engram', 'Unsorted'], 2),
    {
      code: 'unknown_main_brain',
      message: 'Unknown main brain in need 2. Use one of these names.',
      main_brains: ['Engram', 'Unsorted'],
    },
  ],
  [
    new UnknownMainBrainError([]),
    {
      code: 'unknown_main_brain',
      message: 'There are no main brains yet. Leave main_brain out.',
    },
  ],
  [
    new UnknownGroupError(['Windmill', 'call.txt']),
    {
      code: 'unknown_group',
      message: 'No file or project has that name here. These are the closest.',
      closest: ['Windmill', 'call.txt'],
    },
  ],
  [
    new AmbiguousGroupError(['a [1]', 'a [2]']),
    {
      code: 'ambiguous_group',
      message: 'Several have that name. Pass one of these as group.',
      choices: ['a [1]', 'a [2]'],
    },
  ],
])('explains a wrong name %#', async (error, expected) => {
  const call = await connect({
    search_memory: async () => {
      throw error;
    },
  });
  const { isError, text } = await call('search_memory', { query: 'x' });
  expect(isError).toBe(true);
  expect(JSON.parse(text)).toEqual(expected);
});
