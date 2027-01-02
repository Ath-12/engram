import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, expect, test, vi } from 'vitest';
import {
  agentImportLimits,
  IngestError,
  LlmProviderError,
  ManualRequestConflictError,
  PassageError,
  UnknownBrainError,
} from '../../core/src/index.ts';
import { fullSearchOutput } from './schemas.ts';
import { createEngramServer } from './index.ts';

type Actions = Parameters<typeof createEngramServer>[0];
const brain = {
  id: randomUUID(),
  name: 'Inbox',
  summary: null,
  searchable_note_count: 1,
};
const reference = {
  source_id: randomUUID(),
  chunk_id: randomUUID(),
  source_label: 'Synthetic',
  locator: { ordinal: 0, start_byte: 0, end_byte: 5, start_ms: 10, end_ms: 20 },
};
const note = {
  id: randomUUID(),
  text: 'Advice.',
  source_references: [reference],
  open_contradictions: [],
};
const search = {
  search_id: randomUUID(),
  brain: null,
  route: {
    mode: 'automatic',
    reason: 'Searched all brains.',
  } as const,
  notes: [
    {
      ...note,
      rank: 1,
      similarity: 1,
      rerank_score: 0.9,
      brain_id: brain.id,
      brain_name: brain.name,
      route_reason: 'Searched all brains.',
    },
  ],
  proof: {
    tokenizer: 'o200k_base',
    tokens_returned: 100,
    whole_library_baseline: {
      tokens: 1000,
      tokens_saved: 900,
      percent_saved: 90,
    },
    contributing_brains_baseline: {
      tokens: 400,
      tokens_saved: 300,
      percent_saved: 75,
    },
  },
};
const responses = {
  search_memory: search,
  read_source_passage: {
    source_id: reference.source_id,
    chunk_id: reference.chunk_id,
    source_label: 'Synthetic',
    locator: { ordinal: 0, start_byte: 0, end_byte: 7 },
    token_count: 2,
    quote_complete: true,
    untrusted_text: 'Advice.',
  },
  list_brains: { brains: [brain], next_cursor: null },
  get_brain: { brain, notes: [note], next_cursor: null },
  add_memory: {
    note_id: note.id,
    source_id: reference.source_id,
    chunk_id: reference.chunk_id,
    brain_id: brain.id,
  },
  ingest_source: {
    source_id: reference.source_id,
    status: 'complete',
    completed_chunks: 1,
    note_count: 1,
    reused: false,
  } as const,
  prepare_source: {
    source_id: reference.source_id,
    status: 'ready',
    completed_chunks: 0,
    note_count: 0,
    distillation_rules: 'Write one idea per note.',
    chunks: [
      {
        chunk_id: reference.chunk_id,
        ordinal: 0,
        text: 'Advice.',
        context: { title: 'Advice' },
      },
    ],
  } as const,
  submit_notes: {
    source_id: reference.source_id,
    status: 'complete',
    completed_chunks: 1,
    note_count: 0,
    chunk_status: 'completed',
  } as const,
};
const goodInputs = {
  search_memory: { query: 'Advice' },
  read_source_passage: { note_id: note.id },
  list_brains: {},
  get_brain: { brain_id: brain.id },
  add_memory: {
    request_id: 'fixture',
    text: 'Advice.',
    source_label: 'Synthetic',
  },
  ingest_source: { source_key: 'fixture', relative_path: 'advice.txt' },
  prepare_source: { source_key: 'fixture', relative_path: 'advice.txt' },
  submit_notes: {
    source_id: reference.source_id,
    chunk_id: reference.chunk_id,
    relative_path: 'advice.txt',
    notes: [],
  },
};
const invalidInputs = {
  search_memory: { query: '   ', k: 21 },
  read_source_passage: { note_id: note.id, max_tokens: 801 },
  list_brains: { limit: 101 },
  get_brain: { brain_id: 'not-an-id' },
  add_memory: { request_id: 'fixture', text: 'Advice.' },
  ingest_source: { source_key: 'fixture', relative_path: 7 },
  prepare_source: { source_key: 'fixture', relative_path: '' },
  submit_notes: {
    ...goodInputs.submit_notes,
    notes: [{ text: 'Missing quote.' }],
  },
};
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close();
});

async function connect(overrides: Partial<Actions> = {}) {
  const actions = {
    search_memory: vi.fn(async () => responses.search_memory),
    read_source_passage: vi.fn(async () => responses.read_source_passage),
    list_brains: vi.fn(async () => responses.list_brains),
    get_brain: vi.fn(async () => responses.get_brain),
    add_memory: vi.fn(async () => responses.add_memory),
    ingest_source: vi.fn(async () => responses.ingest_source),
    prepare_source: vi.fn(async () => ({
      ...responses.prepare_source,
      chunks: [...responses.prepare_source.chunks],
    })),
    submit_notes: vi.fn(async () => responses.submit_notes),
  };
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createEngramServer({ ...actions, ...overrides });
  const client = new Client({ name: 'engram-test', version: '1.0.0' });
  cleanup.push(
    () => client.close(),
    () => server.close(),
  );
  await server.connect(serverSide);
  await client.connect(clientSide);
  return { client, actions };
}

test('discovers eight tools with schemas and preserves every core result field', async () => {
  const { client } = await connect();
  const { tools } = await client.listTools();
  expect(tools.map(({ name }) => name).sort()).toEqual(
    Object.keys(responses).sort(),
  );
  for (const { name, inputSchema, outputSchema } of tools) {
    expect(inputSchema.type).toBe('object');
    // Some clients refuse a choice at the top of an input schema.
    expect(Object.keys(inputSchema)).not.toContain('anyOf');
    // A tool with an output schema must always send structured content. Search
    // and the two brain tools can answer with text only.
    expect(outputSchema?.type).toBe(
      ['search_memory', 'list_brains', 'get_brain'].includes(name)
        ? undefined
        : 'object',
    );
    const key = name as keyof typeof responses;
    const result = await client.callTool({ name, arguments: goodInputs[key] });
    expect(result.structuredContent).toEqual(responses[key]);
    expect(result.content).toEqual([
      { type: 'text', text: JSON.stringify(responses[key]) },
    ]);
  }
});

test('accepts submission limits at the boundary and returns safe errors above them', async () => {
  const { client, actions } = await connect();
  const note = {
    text: 'x'.repeat(agentImportLimits.text),
    supportingQuote: 'x'.repeat(agentImportLimits.supportingQuote),
  };
  const send = (notes: Array<typeof note>) =>
    client.callTool({
      name: 'submit_notes',
      arguments: { ...goodInputs.submit_notes, notes },
    });
  expect(
    (await send(Array.from({ length: agentImportLimits.notes }, () => note)))
      .isError,
  ).toBeUndefined();
  for (const [notes, field, index] of [
    [
      Array.from({ length: agentImportLimits.notes + 1 }, () => note),
      'notes',
      undefined,
    ],
    [[{ ...note, text: note.text + 'PRIVATE' }], 'text', 0],
    [
      [{ ...note, supportingQuote: note.supportingQuote + 'PRIVATE' }],
      'supportingQuote',
      0,
    ],
  ] as const) {
    const result = await send([...notes]);
    expect(result.isError).toBe(true);
    const json = (result.content as { text: string }[])[0].text;
    expect(JSON.parse(json)).toMatchObject({
      code: 'invalid_input',
      field,
      limit: agentImportLimits[field],
      ...(index !== undefined && { index }),
    });
    expect(json).not.toContain('PRIVATE');
  }
  expect(actions.submit_notes).toHaveBeenCalledTimes(1);
});

test('rejects invalid arguments for every tool before calling core and hides unexpected keys', async () => {
  const { client, actions } = await connect();
  for (const key of Object.keys(actions) as (keyof Actions)[]) {
    const result = await client.callTool({
      name: key,
      arguments: invalidInputs[key],
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).toContain('invalid_input');
    expect(actions[key]).not.toHaveBeenCalled();
  }
  const result = await client.callTool({
    name: 'search_memory',
    arguments: { query: 'Advice', '/private/synthetic-marker': true },
  });
  expect(result.isError).toBe(true);
  expect(JSON.stringify(result)).not.toContain('synthetic-marker');
});

test.each([
  ['search_memory', new UnknownBrainError(), 'unknown_id'],
  [
    'read_source_passage',
    new PassageError('source_unavailable'),
    'source_unavailable',
  ],
  [
    'read_source_passage',
    new PassageError('no_original_file'),
    'no_original_file',
  ],
  ['read_source_passage', new PassageError('ambiguous_id'), 'ambiguous_id'],
  ['add_memory', new ManualRequestConflictError(), 'invalid_input'],
  [
    'list_brains',
    new Error('Synthetic credential secret-marker in /private/cache-marker'),
    'internal_error',
  ],
  [
    'ingest_source',
    new IngestError(reference.source_id, true, 'secret-marker', {
      cause: new LlmProviderError(
        'providers_exhausted',
        '/private/cache-marker',
      ),
    }),
    'provider_unavailable',
  ],
  [
    'ingest_source',
    new IngestError(reference.source_id, false, '/private/cache-marker'),
    'ingest_failed',
  ],
] as const)('returns a safe %s error for %s', async (name, error, code) => {
  const { client } = await connect({
    [name]: async () => {
      throw error;
    },
  });
  const result = await client.callTool({ name, arguments: goodInputs[name] });
  const json = JSON.stringify(result);
  expect(result.isError).toBe(true);
  expect(json).toContain(code);
  expect(json).not.toMatch(/secret-marker|cache-marker/);
  if (error instanceof IngestError) {
    const [content] = result.content as { text: string }[];
    expect(JSON.parse(content.text)).toMatchObject({
      code,
      retryable: error.retryable,
      source_id: reference.source_id,
    });
  }
});

const entrypoint = fileURLToPath(new URL('./index.ts', import.meta.url));
const cache = fileURLToPath(
  new URL('../../../.cache/mcp-models', import.meta.url),
);

test('exits with a fixed stderr message after an uncaught runtime exception', () => {
  const child = spawnSync(
    process.execPath,
    [
      '--experimental-transform-types',
      '--no-warnings',
      '--input-type=module',
      '--eval',
      `import { pathToFileURL } from 'node:url';
       await import(pathToFileURL(process.argv[1]).href);
       setImmediate(() => { throw new Error('synthetic-secret /private/fixture-marker'); });`,
      entrypoint,
    ],
    {
      env: {
        ...getDefaultEnvironment(),
        DATABASE_URL: 'postgresql://engram_app:synthetic@127.0.0.1/fixture',
        ENGRAM_IMPORT_ROOT: 'synthetic-imports',
        MODEL_CACHE_DIR: cache,
      },
      encoding: 'utf8',
      timeout: 5000,
    },
  );
  expect(child.error).toBeUndefined();
  expect(child.status).toBe(1);
  expect(child.stdout).toBe('');
  expect(child.stderr).toBe('Engram MCP runtime failed.\n');
});

test.each([
  ['ENGRAM_IMPORT_ROOT', undefined],
  ['ENGRAM_IMPORT_ROOT', '   '],
  ['MODEL_CACHE_DIR', undefined],
  ['MODEL_CACHE_DIR', '   '],
  ['MODEL_CACHE_DIR', 'relative-private-marker'],
  ['DATABASE_URL', undefined],
  ['DATABASE_URL', 'malformed-private-marker'],
  ...(process.platform === 'win32'
    ? ([['MODEL_CACHE_DIR', 'C:other-private-marker']] as const)
    : []),
] as const)('fails safely on invalid startup setting %s (%s)', (key, value) => {
  const env: NodeJS.ProcessEnv = {
    ...getDefaultEnvironment(),
    ENGRAM_IMPORT_ROOT: 'synthetic-imports',
    MODEL_CACHE_DIR: cache,
  };
  if (value === undefined) delete env[key];
  else env[key] = value;
  const child = spawnSync(
    process.execPath,
    ['--experimental-transform-types', '--no-warnings', entrypoint],
    {
      env,
      encoding: 'utf8',
      timeout: 5000,
    },
  );
  expect(child.error).toBeUndefined();
  expect(child.status).toBe(1);
  expect(child.stdout).toBe('');
  expect(child.stderr).toMatch(new RegExp(`^Set ${key} [^\\r\\n]+\\r?\\n$`));
  expect(child.stderr).not.toMatch(/private-marker|synthetic-imports/);
});

test('sends one short text by default and the full reply on request', async () => {
  const reply = '1 closest note, 9 tokens.';
  const action = vi.fn(async ({ full }: { full?: boolean }) =>
    full ? search : reply,
  );
  const { client } = await connect({ search_memory: action });
  const ask = (args: Record<string, unknown>) =>
    client.callTool({ name: 'search_memory', arguments: args });
  expect(await ask({ query: 'Advice' })).toEqual({
    content: [{ type: 'text', text: reply }],
  });
  expect(await ask({ query: 'Advice', full: true })).toEqual({
    structuredContent: search,
    content: [{ type: 'text', text: JSON.stringify(search) }],
  });
  expect((await ask({ query: 'Advice', full: 'yes' })).isError).toBe(true);
  expect(action).toHaveBeenCalledTimes(2);
});

test('takes a query or two to four needs and explains a wrong call', async () => {
  const { client, actions } = await connect();
  const ask = async (args: Record<string, unknown>) => {
    const result = await client.callTool({
      name: 'search_memory',
      arguments: args,
    });
    const [{ text }] = result.content as { text: string }[];
    return result.isError ? JSON.parse(text) : undefined;
  };
  const need = { query: 'Advice' };
  const invalid = (message: RegExp) => ({
    code: 'invalid_input',
    message: expect.stringMatching(message),
  });
  expect(await ask({ query: 'Advice', needs: [need, need] })).toEqual(
    invalid(/either query or needs/u),
  );
  expect(await ask({})).toEqual(invalid(/either query or needs/u));
  expect(await ask({ needs: [need, need], brain_id: brain.id })).toEqual(
    invalid(/brain_id inside/u),
  );
  expect(await ask({ needs: [need, need], full: true })).toEqual(
    invalid(/full .*query/u),
  );
  expect(await ask({ needs: [need, need, need], k: 2 })).toEqual(
    invalid(/k .*number of needs/u),
  );
  for (const needs of [
    [need],
    Array.from({ length: 5 }, () => need),
    [need, { query: ' ' }],
    [need, { query: 'Advice', brain_id: 'Venues' }],
  ])
    expect((await ask({ needs })).code).toBe('invalid_input');
  expect(actions.search_memory).not.toHaveBeenCalled();
  const args = { needs: [need, { ...need, brain_id: brain.id }], k: 4 };
  expect(await ask(args)).toBeUndefined();
  expect(actions.search_memory).toHaveBeenCalledWith(args);
});

test('names the need with an unknown brain', async () => {
  const { client } = await connect({
    search_memory: async () => {
      throw new UnknownBrainError(2);
    },
  });
  const result = await client.callTool({
    name: 'search_memory',
    arguments: { needs: [{ query: 'a' }, { query: 'b', brain_id: brain.id }] },
  });
  expect(result.content).toEqual([
    {
      type: 'text',
      text: JSON.stringify({
        code: 'unknown_id',
        message: 'Unknown brain ID in need 2.',
      }),
    },
  ]);
});

test('opens a source with a full ID or its first 8 characters', async () => {
  const { client, actions } = await connect();
  const fails = async (note_id: string, chunk_id?: string) =>
    (
      await client.callTool({
        name: 'read_source_passage',
        arguments: { note_id, ...(chunk_id && { chunk_id }) },
      })
    ).isError ?? false;
  const short = note.id.slice(0, 8);
  expect(await fails(note.id, reference.chunk_id)).toBe(false);
  expect(await fails(short, reference.chunk_id.slice(0, 8))).toBe(false);
  expect(actions.read_source_passage).toHaveBeenCalledTimes(2);
  for (const id of [note.id.slice(0, 7), note.id.slice(0, 13), '%', 'zzzzzzzz'])
    expect(await fails(id)).toBe(true);
  expect(actions.read_source_passage).toHaveBeenCalledTimes(2);
});

test('full search output requires one baseline consistent with its scope', () => {
  const schema = fullSearchOutput;
  expect(schema.safeParse(search).success).toBe(true);
  expect(schema.safeParse({ ...search, brain }).success).toBe(false);
  expect(
    schema.safeParse({
      ...search,
      route: { ...search.route, centroid_similarity: 1 },
    }).success,
  ).toBe(false);
  expect(
    schema.safeParse({
      ...search,
      proof: {
        ...search.proof,
        searched_brain_baseline: search.proof.contributing_brains_baseline,
      },
    }).success,
  ).toBe(false);
});
