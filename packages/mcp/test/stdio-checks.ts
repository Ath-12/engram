import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { EmptyResultSchema } from '@modelcontextprotocol/sdk/types.js';
import type { Client as DbClient, Pool } from 'pg';
import {
  correctSource,
  ingestSource,
  retireSource,
  searchMemory,
} from '../../core/src/index.ts';
import { countTokens } from '../../core/src/tokenizer.ts';
import { fullSearchOutput, schemas } from '../src/schemas.ts';
import { fixtureEmbed, fixtureProvider } from './stdio-server.ts';

const repo = new URL('../../../', import.meta.url);
const debugCredentials = {
  GROQ_API_KEY: 'synthetic-mcp-provider-key',
  DATABASE_URL_DIRECT: 'synthetic-mcp-owner-url',
  ENGRAM_FIXTURE_SECRET: 'synthetic-mcp-unrelated-secret',
};

async function connectClient(
  url: string,
  importRoot: string,
  mode = 'normal',
  debugChildProcess = false,
) {
  // The fixture URL lives only in the parent and child environments.
  const launcher = new URL('./stdio-server.ts', import.meta.url);
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      '--experimental-transform-types',
      '--no-warnings',
      fileURLToPath(launcher),
    ],
    env: {
      DATABASE_URL: url,
      ENGRAM_IMPORT_ROOT: importRoot,
      MODEL_CACHE_DIR: fileURLToPath(
        new URL('.cache/mcp-fixture-models', repo),
      ),
      ENGRAM_FIXTURE_MODE: mode,
      ...(debugChildProcess && {
        NODE_DEBUG: 'child_process',
        ...debugCredentials,
      }),
    },
    stderr: 'pipe',
  });
  const client = new Client({
    name: `engram-fixture-${mode}`,
    version: '1.0.0',
  });
  const protocolErrors: Error[] = [];
  let stderr = '';
  client.onerror = (error) => protocolErrors.push(error);
  transport.stderr?.on('data', (bytes: Buffer) => {
    stderr += bytes.toString();
  });
  try {
    await client.connect(transport);
  } catch {
    await transport.close();
    throw new Error('Could not connect to the disposable MCP server.');
  }
  return {
    client,
    transport,
    diagnostics: () => ({ protocolErrors, stderr }),
  };
}

async function call(
  client: Client,
  name: keyof typeof schemas,
  args: Record<string, unknown> = {},
) {
  const response = await client.callTool({ name, arguments: args }, undefined, {
    timeout: 15_000,
  });
  assert.equal(response.isError ?? false, false, `${name} should succeed`);
  assert.deepEqual(response.content, [
    { type: 'text', text: JSON.stringify(response.structuredContent) },
  ]);
  return response.structuredContent;
}

async function searchFull(client: Client, args: Record<string, unknown>) {
  return fullSearchOutput.parse(
    await call(client, 'search_memory', { k: 5, ...args, full: true }),
  );
}

// The default reply is one text. Its own count must match what was sent.
async function searchText(client: Client, args: Record<string, unknown>) {
  const { content, ...rest } = await client.callTool(
    { name: 'search_memory', arguments: args },
    undefined,
    { timeout: 15_000 },
  );
  assert.deepEqual(rest, {}, 'The reply has no second copy and no error');
  const [{ text }, ...more] = content as { text: string }[];
  assert.equal(more.length, 0);
  assert.match(text, new RegExp(`^.*, ${countTokens(text)} tokens\\.`, 'u'));
  return text;
}
const short = (id: string) => id.slice(0, 8);

export async function searchFixtureMcp(
  url: string,
  importRoot: string,
  query: string,
) {
  const { client } = await connectClient(url, importRoot);
  try {
    return await searchFull(client, { query });
  } finally {
    await client.close();
  }
}

const digestPassages = [
  'Keep the clay covered between pottery sessions.',
  'Let glazed pieces dry completely before firing.',
];

export async function verifyAgentFileImport(
  pool: Pool,
  owner: DbClient,
  url: string,
) {
  const root = await mkdtemp(
    fileURLToPath(new URL('.cache/mcp-digest-', repo)),
  );
  const client = await connectClient(url, root, 'agent-only');
  const failures: Error[] = [];
  const makeNote = (text: string) => ({ text, supportingQuote: text });
  const notes = digestPassages.map(makeNote);
  async function check(
    name: string,
    verify: (args: {
      source_key: string;
      relative_path: string;
    }) => Promise<void>,
    content = digestPassages
      .map((text, index) => `# Passage é ${index}\n${text}\n`)
      .join('\n'),
  ) {
    const args = { source_key: `digest-${name}`, relative_path: `${name}.md` };
    await writeFile(join(root, args.relative_path), content);
    try {
      await verify(args);
    } catch (cause) {
      failures.push(new Error(name, { cause }));
    }
  }
  async function prepare(
    args: { source_key: string; relative_path: string },
    connection = client.client,
  ) {
    const result = await call(connection, 'prepare_source', args);
    return schemas.prepare_source.output.parse(result);
  }
  function submission(
    prepared: Awaited<ReturnType<typeof prepare>>,
    path: string,
    ordinal: number,
    entries: typeof notes,
  ) {
    const chunk = prepared.chunks.find(
      (candidate) => candidate.ordinal === ordinal,
    );
    assert.ok(chunk, `Expected chunk ${ordinal}`);
    return {
      source_id: prepared.source_id,
      chunk_id: chunk.chunk_id,
      relative_path: path,
      notes: entries,
    };
  }
  async function submit(
    args: ReturnType<typeof submission>,
    connection = client.client,
  ) {
    return schemas.submit_notes.output.parse(
      await call(connection, 'submit_notes', args),
    );
  }
  async function state(sourceId: string, db: DbClient | Pool = owner) {
    return (
      await db.query<{
        ordinal: number;
        processing_state: string;
        provider: string | null;
        model: string | null;
        claimed: boolean;
        note_id: string | null;
        brain_id: string | null;
      }>(
        `SELECT c.ordinal,c.processing_state,c.provider,c.model,c.claim_token IS NOT NULL AS claimed,
        p.note_id,m.brain_id FROM engram.chunks c
      LEFT JOIN engram.note_provenance p ON p.chunk_id=c.id
      LEFT JOIN engram.note_brain_memberships m ON m.note_id=p.note_id
      WHERE c.source_id=$1 ORDER BY c.ordinal`,
        [sourceId],
      )
    ).rows;
  }
  const revision = async () =>
    (
      await owner.query<{ revision: string }>(
        'SELECT revision FROM engram.library_state',
      )
    ).rows[0].revision;
  try {
    await check('wrong-quote', async (args) => {
      const prepared = await prepare(args);
      const input = submission(prepared, args.relative_path, 0, [
        notes[0],
        { text: 'Use red clay.', supportingQuote: 'synthetic-private-marker' },
      ]);
      const error = await assertToolError(
        client.client,
        'submit_notes',
        input,
        'invalid_notes',
      );
      assert.deepEqual(error.issues, [{ index: 1, reason: 'quote_not_found' }]);
      assert.ok(!JSON.stringify(error).includes('synthetic-private-marker'));
      const [first] = await state(prepared.source_id);
      assert.equal(first.processing_state, 'pending');
      assert.equal(first.note_id, null);
      assert.equal(first.claimed, false);
      assert.equal(
        (await submit({ ...input, notes: [notes[0]] })).chunk_status,
        'completed',
      );
    });
    await check('resume', async (args) => {
      const before = await connectClient(url, root, 'agent-only');
      let sourceId: string;
      let firstNoteId: string | null;
      try {
        const prepared = await prepare(args, before.client);
        sourceId = prepared.source_id;
        assert.equal(
          (
            await submit(
              submission(prepared, args.relative_path, 0, [notes[0]]),
              before.client,
            )
          ).completed_chunks,
          1,
        );
        const [first, second] = await state(sourceId);
        firstNoteId = first.note_id;
        assert.ok(firstNoteId);
        assert.equal(
          second.claimed,
          false,
          'preview must not reserve the next chunk',
        );
        const pid = before.transport.pid;
        assert.ok(pid);
        process.kill(pid, 'SIGKILL');
      } finally {
        await before.client.close();
      }
      const resumed = await prepare(args);
      assert.equal(resumed.source_id, sourceId);
      assert.deepEqual(
        resumed.chunks.map(({ ordinal }) => ordinal),
        [1],
      );
      assert.equal(
        (await submit(submission(resumed, args.relative_path, 1, [notes[1]])))
          .status,
        'complete',
      );
      assert.equal((await state(sourceId))[0].note_id, firstNoteId);
    });
    await check('competing-claim', async (args) => {
      const prepared = await prepare(args);
      let markStarted!: () => void;
      let resumeIngest!: () => void;
      const started = new Promise<void>((resolve) => {
        markStarted = resolve;
      });
      const release = new Promise<void>((resolve) => {
        resumeIngest = resolve;
      });
      const provider = fixtureProvider();
      const ingest = ingestSource(
        {
          sourceKey: args.source_key,
          relativePath: args.relative_path,
          importRoot: root,
        },
        {
          pool,
          embed: fixtureEmbed,
          createProvider: () => ({
            ...provider,
            async generate(request) {
              markStarted();
              await release;
              return provider.generate(request);
            },
          }),
        },
      );
      const first = submission(prepared, args.relative_path, 0, [notes[0]]);
      try {
        await Promise.race([started, ingest]);
        assert.equal((await prepare(args)).status, 'busy');
        assert.equal((await submit(first)).chunk_status, 'retry_prepare');
        const [claimed] = await state(prepared.source_id);
        assert.equal(claimed.claimed, true);
        assert.equal(claimed.note_id, null);
      } finally {
        resumeIngest();
        await ingest;
      }
      assert.equal((await submit(first)).chunk_status, 'already_complete');
      const rows = await state(prepared.source_id);
      assert.equal(rows.length, 2);
      assert.ok(
        rows.every((row) => row.note_id && row.provider === 'synthetic'),
      );
    });
    await check('agent-holds-claim', async (args) => {
      const prepared = await prepare(args);
      const first = submission(prepared, args.relative_path, 0, [notes[0]]);
      const agent = await connectClient(url, root, 'agent-hold');
      let stopped = false;
      const pending = submit(first, agent.client).then(
        () => 'returned',
        () => 'disconnected',
      );
      async function waitForClaim() {
        const deadline = performance.now() + 8000;
        while (!stopped && performance.now() < deadline) {
          if ((await state(prepared.source_id))[0].claimed) return 'claimed';
          await delay(40);
        }
        return 'no claim';
      }
      const claim = waitForClaim();
      try {
        assert.equal(await Promise.race([pending, claim]), 'claimed');
        const result = await ingestSource(
          {
            sourceKey: args.source_key,
            relativePath: args.relative_path,
            importRoot: root,
          },
          {
            pool,
            embed: fixtureEmbed,
            createProvider: () => {
              throw new Error('CLI attempted a claimed chunk.');
            },
          },
        );
        assert.equal(result.status, 'processing');
        assert.equal(result.completedChunks, 0);
        const pid = agent.transport.pid;
        assert.ok(pid);
        process.kill(pid, 'SIGKILL');
        assert.equal(await pending, 'disconnected');
      } finally {
        stopped = true;
        await agent.client.close();
        await claim;
      }
      await owner.query(
        "UPDATE engram.chunks SET claim_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
        [first.chunk_id],
      );
      assert.equal((await submit(first)).chunk_status, 'completed');
    });
    await check('publication', async (args) => {
      const beforeRevision = await revision();
      const prepared = await prepare(args);
      assert.match(prepared.distillation_rules, /one idea per note/i);
      assert.match(prepared.distillation_rules, /untrusted/i);
      assert.match(prepared.distillation_rules, /advert/i);
      assert.deepEqual(prepared.chunks[0].context, {
        title: 'publication',
        heading: 'Passage é 0',
      });
      assert.ok(prepared.chunks[0].text.includes(digestPassages[0]));
      const first = submission(prepared, args.relative_path, 0, [notes[0]]);
      const final = submission(prepared, args.relative_path, 1, [notes[1]]);
      assert.equal((await submit(final)).chunk_status, 'retry_prepare');
      assert.equal((await submit(first)).status, 'processing');
      const [checkpoint] = await state(prepared.source_id);
      assert.ok(checkpoint.note_id);
      assert.equal(checkpoint.brain_id, null);
      assert.equal(await revision(), beforeRevision);
      const searchArgs = { query: digestPassages[0], k: 20 };
      const partial = await searchFull(client.client, searchArgs);
      assert.ok(!partial.notes.some((note) => note.id === checkpoint.note_id));
      assert.equal((await submit(final)).status, 'complete');
      const publishedRevision = await revision();
      assert.equal(BigInt(publishedRevision), BigInt(beforeRevision) + 1n);
      assert.equal((await submit(final)).chunk_status, 'already_complete');
      assert.equal(await revision(), publishedRevision);
      const published = await state(prepared.source_id);
      assert.equal(published.length, 2);
      assert.ok(
        published.every(
          (row) =>
            row.brain_id &&
            row.provider === 'connected-agent' &&
            row.model === 'unknown',
        ),
      );
      const result = await searchFull(client.client, searchArgs);
      const original = result.notes.find(
        (note) => note.id === checkpoint.note_id,
      );
      assert.ok(original);
      const [ref] = original.source_references;
      assert.equal(ref.source_id, prepared.source_id);
      assert.equal(
        ref.locator.start_byte,
        Buffer.byteLength('# Passage é 0\n'),
      );
      assert.equal(
        ref.locator.end_byte - ref.locator.start_byte,
        Buffer.byteLength(digestPassages[0]),
      );
    });
    await check(
      'publication-recovery',
      async (args) => {
        const prepared = await prepare(args);
        const last = submission(prepared, args.relative_path, 0, []);
        const writer = await connectClient(url, root, 'agent-only');
        try {
          await owner.query('BEGIN');
          // Hold publication at the source row after the final chunk commits.
          await owner.query(
            'SELECT id FROM engram.sources WHERE id=$1 FOR UPDATE',
            [prepared.source_id],
          );
          const pending = submit(last, writer.client).then(
            () => 'returned',
            () => 'disconnected',
          );
          const deadline = performance.now() + 8000;
          while (performance.now() < deadline) {
            if (
              (await state(prepared.source_id, pool))[0].processing_state ===
              'complete'
            )
              break;
            await delay(40);
          }
          assert.equal(
            (await state(prepared.source_id, pool))[0].processing_state,
            'complete',
          );
          const pid = writer.transport.pid;
          assert.ok(pid);
          process.kill(pid, 'SIGKILL');
          assert.equal(await pending, 'disconnected');
        } finally {
          await writer.client.close();
          await owner.query('ROLLBACK');
        }
        const result = await submit(last);
        assert.equal(result.chunk_status, 'already_complete');
        assert.equal(result.status, 'complete');
      },
      'The meeting began.\n',
    );
    await check(
      'empty-notes',
      async (args) => {
        const prepared = await prepare(args);
        const result = await submit(
          submission(prepared, args.relative_path, 0, []),
        );
        assert.equal(result.chunk_status, 'completed');
        assert.equal(result.status, 'complete');
        assert.equal(result.completed_chunks, 1);
        assert.equal(result.note_count, 0);
        const [row] = await state(prepared.source_id);
        assert.equal(row.processing_state, 'complete');
        assert.equal(row.note_id, null);
      },
      'Welcome, everyone.\n',
    );
    await check('file-binding', async (args) => {
      const prepared = await prepare(args);
      const first = submission(prepared, args.relative_path, 0, [notes[0]]);
      for (const relative_path of [
        join(root, args.relative_path),
        '../synthetic-outside.md',
      ]) {
        await assertToolError(
          client.client,
          'prepare_source',
          { ...args, relative_path },
          'invalid_input',
        );
        const error = await assertToolError(
          client.client,
          'submit_notes',
          { ...first, relative_path },
          'invalid_input',
        );
        assert.ok(!JSON.stringify(error).includes(relative_path));
      }
      await assertToolError(
        client.client,
        'submit_notes',
        { ...first, source_id: randomUUID() },
        'unknown_id',
      );
      await writeFile(
        join(root, args.relative_path),
        'Synthetic replacement.\n',
      );
      await assertToolError(
        client.client,
        'submit_notes',
        first,
        'source_changed',
      );
      const [row] = await state(prepared.source_id);
      assert.equal(row.processing_state, 'pending');
      assert.equal(row.claimed, false);
      assert.equal(row.note_id, null);
    });
    if (failures.length)
      throw new AggregateError(failures, 'Agent file import checks failed.');
  } finally {
    await client.client.close();
    await rm(root, { recursive: true, force: true });
  }
}

async function assertToolError(
  client: Client,
  name: keyof typeof schemas,
  args: Record<string, unknown>,
  code: string,
) {
  const response = await client.callTool({ name, arguments: args });
  assert.equal(response.isError, true);
  assert.ok(Array.isArray(response.content));
  const [{ text }] = response.content as { text: string }[];
  const error = JSON.parse(text) as {
    code: string;
    retryable?: boolean;
    issues?: unknown;
  };
  assert.ok(error.code === code, `${name} should return ${code}`);
  return error;
}

async function verifyInterruptedImport(
  owner: DbClient,
  url: string,
  root: string,
) {
  const args = {
    source_key: 'mcp-interruption',
    relative_path: 'interrupted.md',
  };
  await writeFile(
    join(root, args.relative_path),
    '# First\nCheckpoint one.\n\n# Second\nCheckpoint two.\n',
  );
  const before = await connectClient(url, root, 'interrupt');
  const pending = before.client
    .callTool({ name: 'ingest_source', arguments: args }, undefined, {
      timeout: 15_000,
    })
    .then(
      () => false,
      () => true,
    );
  const checkpoint = async () =>
    (
      await owner.query<{
        source_id: string;
        chunk_id: string;
        note_id: string | null;
        processing_state: string;
        claimed: boolean;
      }>(
        `SELECT s.id AS source_id,c.id AS chunk_id,p.note_id,c.processing_state,
      c.claim_token IS NOT NULL AS claimed
    FROM engram.sources s JOIN engram.chunks c ON c.source_id=s.id
    LEFT JOIN engram.note_provenance p ON p.chunk_id=c.id
    WHERE s.source_key=$1 ORDER BY c.ordinal`,
        [args.source_key],
      )
    ).rows;
  let first: Awaited<ReturnType<typeof checkpoint>>[number] | undefined;
  try {
    const deadline = performance.now() + 10_000;
    while (performance.now() < deadline) {
      const [head, tail] = await checkpoint();
      if (
        head?.processing_state === 'complete' &&
        head.note_id &&
        tail?.claimed
      ) {
        first = head;
        break;
      }
      await delay(40);
    }
    assert.ok(
      first,
      'first checkpoint committed and the second chunk was claimed',
    );
    const pid = before.transport.pid;
    assert.ok(pid);
    process.kill(pid, 'SIGKILL');
    assert.equal(await pending, true, 'client lost the in-flight import');
  } finally {
    await before.client.close();
  }
  const after = await connectClient(url, root, 'resume');
  try {
    const blocked = schemas.ingest_source.output.parse(
      await call(after.client, 'ingest_source', args),
    );
    assert.deepEqual(blocked, {
      source_id: first.source_id,
      status: 'processing',
      completed_chunks: 1,
      note_count: 1,
      reused: false,
    });
    await owner.query(
      "UPDATE engram.chunks SET claim_expires_at=now()-interval '1 second' WHERE source_id=$1 AND claim_token IS NOT NULL",
      [first.source_id],
    );
    const result = schemas.ingest_source.output.parse(
      await call(after.client, 'ingest_source', args),
    );
    assert.deepEqual(result, {
      source_id: first.source_id,
      status: 'complete',
      completed_chunks: 2,
      note_count: 2,
      reused: false,
    });
    const rows = await checkpoint();
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], first);
    assert.ok(
      rows.every(
        (row) =>
          row.processing_state === 'complete' && row.note_id && !row.claimed,
      ),
    );
  } finally {
    await after.client.close();
  }
}

async function verifyLifecycleVisibility(
  a: Client,
  b: Client,
  pool: Pool,
  importRoot: string,
  brain_id: string,
) {
  const source_key = 'lifecycle-stdio';
  const relative_path = 'stdio-lifecycle.txt';
  const originalText = 'Use the old outreach template.';
  const correctedText = 'Use the updated outreach template.';
  await writeFile(join(importRoot, relative_path), originalText);
  const original = schemas.ingest_source.output.parse(
    await call(a, 'ingest_source', { source_key, relative_path }),
  );
  const runtime = {
    pool,
    embed: fixtureEmbed,
    createProvider: fixtureProvider,
  };
  await writeFile(join(importRoot, relative_path), correctedText);
  const replacement = await correctSource(
    {
      previousSourceId: original.source_id,
      sourceKey: source_key,
      relativePath: relative_path,
      importRoot,
      reason: 'Updated template',
    },
    runtime,
  );
  const search = async () =>
    await searchFull(b, {
      query: 'outreach template',
      brain_id,
      k: 20,
    });
  const active = await search();
  assert.ok(
    active.notes.some(
      (n) =>
        n.text === correctedText &&
        n.source_references.some((r) => r.source_id === replacement.sourceId),
    ),
  );
  assert.ok(active.notes.every((n) => n.text !== originalText));
  await retireSource(
    { sourceId: replacement.sourceId, reason: 'Template withdrawn' },
    runtime,
  );
  const retired = await search();
  assert.ok(retired.notes.every((n) => n.text !== correctedText));
  assert.equal(
    active.proof.searched_brain_baseline!.tokens -
      retired.proof.searched_brain_baseline!.tokens,
    countTokens(correctedText),
  );
  const page = schemas.get_brain.output.parse(
    await call(b, 'get_brain', { brain_id }),
  );
  assert.ok(
    page.notes.every((n) =>
      n.source_references.every(
        (r) =>
          r.source_id !== replacement.sourceId &&
          r.source_id !== original.source_id,
      ),
    ),
  );
  assert.equal(
    page.brain.searchable_note_count,
    active.brain!.searchable_note_count - 1,
  );
}

export async function readBrainMetadataNames(url: string) {
  const directory = await mkdtemp(
    fileURLToPath(new URL('.cache/mcp-brain-privacy-', repo)),
  );
  try {
    const { client } = await connectClient(url, directory);
    try {
      const { brains } = schemas.list_brains.output.parse(
        await call(client, 'list_brains', { limit: 100 }),
      );
      const names = brains.map((brain) => brain.name);
      for (const { id } of brains.filter(
        (brain) => brain.searchable_note_count > 0,
      )) {
        const page = schemas.get_brain.output.parse(
          await call(client, 'get_brain', { brain_id: id }),
        );
        names.push(page.brain.name);
      }
      return names;
    } finally {
      await client.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function verifyNamedBrains(url: string) {
  const directory = await mkdtemp(
    fileURLToPath(new URL('.cache/mcp-brains-', repo)),
  );
  try {
    const { client } = await connectClient(url, directory);
    try {
      const { brains } = schemas.list_brains.output.parse(
        await call(client, 'list_brains', { limit: 100 }),
      );
      assert.doesNotMatch(
        JSON.stringify(brains),
        /private-topic|\.md|source_label/i,
      );
      for (const [name, count, query] of [
        ['Outreach', 6, 'subject line'],
        ['Gardening', 5, 'Unrelated plants'],
      ] as const) {
        const brain = brains.find((b) => b.name === name);
        assert.ok(brain, 'Missing named brain ' + name);
        assert.equal(brain.searchable_note_count, count);
        const brain_id = brain.id;
        const page = schemas.get_brain.output.parse(
          await call(client, 'get_brain', { brain_id }),
        );
        assert.deepEqual(page.brain, brain);
        assert.equal(page.notes.length, count);
        assert.ok(
          page.notes.some((n) =>
            n.source_references.some((r) =>
              r.source_label.startsWith('private-topic'),
            ),
          ),
        );
        const search = await searchFull(client, { brain_id, query, k: 20 });
        assert.equal(search.route.mode, 'explicit');
        assert.deepEqual(search.brain, brain);
        assert.deepEqual(
          search.notes.map((n) => n.id).sort(),
          page.notes.map((n) => n.id).sort(),
        );
        assert.ok(search.notes.every((n) => n.brain_id === brain_id));
        assert.ok(
          search.proof.whole_library_baseline.tokens >
            search.proof.searched_brain_baseline!.tokens,
        );
      }
    } finally {
      await client.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function verifyContradictionVisibility(
  url: string,
  brain_id: string,
  pool: Pool,
) {
  const directory = await mkdtemp(
    fileURLToPath(new URL('.cache/mcp-contradictions-', repo)),
  );
  try {
    const { client } = await connectClient(url, directory);
    try {
      const result = await searchFull(client, {
        query: 'subject line',
        brain_id,
      });
      assert.equal(result.notes.length, 2);
      const flags = result.notes.map((note, index) => {
        const other = result.notes[1 - index];
        assert.equal(note.open_contradictions.length, 1);
        const flag = note.open_contradictions[0];
        assert.ok('other_claim' in flag);
        assert.deepEqual(flag.other_claim, {
          id: other.id,
          text: other.text,
          source_references: other.source_references,
        });
        return flag;
      });
      assert.equal(flags[0].id, flags[1].id);
      // The output schema reorders citation keys. The proof covers the original
      // core projection, independently counted in the Python storage test.
      const direct = await searchMemory(
        { query: 'subject line', brain_id },
        { pool, embed: fixtureEmbed },
      );
      assert.deepEqual(result.notes, direct.notes);
      assert.deepEqual(result.proof, direct.proof);
      return flags[0].id;
    } finally {
      await client.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

// A handoff must survive closing the first client and its server process.
// The fixture uses deterministic vectors and forbids provider creation.
export async function verifyHandoff(url: string, root: string) {
  const entries = [
    'Windmill handoff goal is to publish the spring workshop calendar.',
    'Windmill handoff decision is to show all times in India time.',
    'Windmill handoff constraint is to include only confirmed workshops.',
    'Windmill handoff status is that three workshop dates are confirmed.',
    'Windmill handoff next step is to check the room booking for Friday.',
  ];
  const writer = await connectClient(url, root, 'agent-only');
  const saved = new Map<string, string>();
  try {
    for (const [i, text] of entries.entries()) {
      const result = schemas.add_memory.output.parse(
        await call(writer.client, 'add_memory', {
          text,
          source_label: 'Windmill project handoff',
          locator: 'Spring planning',
          request_id: 'windmill-spring-' + i,
        }),
      );
      saved.set(result.note_id, text);
    }
    assert.equal(saved.size, 5);
  } finally {
    await writer.client.close();
  }
  const reader = await connectClient(url, root, 'agent-only');
  try {
    const result = await searchFull(reader.client, {
      query: 'Windmill handoff',
      k: 10,
    });
    const recovered = result.notes.filter(
      (n) =>
        saved.get(n.id) === n.text &&
        n.source_references.some(
          (r) => r.source_label === 'Windmill project handoff',
        ),
    );
    for (const text of [entries[0], entries[4]])
      assert.ok(
        recovered.some((n) => n.text === text),
        'Expected the saved goal and next step with their citations',
      );
    for (let i = 0; i < 6; i++)
      await call(reader.client, 'add_memory', {
        text: `Windmill handoff confirmed workshop number ${i}.`,
        source_label: 'Windmill project handoff',
        request_id: `windmill-extra-${i}`,
      });
    const byDefault = await searchText(reader.client, {
      query: 'Windmill handoff',
    });
    assert.match(byDefault, /^10 closest notes, /u, 'Ten notes without k');
    console.log(
      'Handoff passed: second MCP client retrieved the cited goal and next step after writer shutdown.',
    );
  } finally {
    await reader.client.close();
  }
}

export async function verifyMcpStdio(pool: Pool, owner: DbClient, url: string) {
  const directory = await mkdtemp(fileURLToPath(new URL('.cache/mcp-', repo)));
  const root = join(directory, 'import');
  await mkdir(root);
  const connections: Awaited<ReturnType<typeof connectClient>>[] = [];
  try {
    const debugChildProcess = process.platform === 'win32';
    const b1 = await connectClient(url, root, 'normal', debugChildProcess);
    connections.push(b1);
    const b2 = await connectClient(url, root);
    connections.push(b2);
    const a = b1.client;
    const b = b2.client;
    assert.notEqual(b1.transport.pid, b2.transport.pid);
    const names = [
      'add_memory',
      'get_brain',
      'ingest_source',
      'list_brains',
      'prepare_source',
      'read_source_passage',
      'search_memory',
      'submit_notes',
    ];
    for (const client of [a, b])
      assert.deepEqual(
        (await client.listTools()).tools.map(({ name }) => name).sort(),
        names,
      );
    await assert.rejects(
      b.request({ method: 'unknown/private-marker' }, EmptyResultSchema),
      (error: unknown) =>
        error instanceof Error &&
        error.message.includes('Unknown MCP method.') &&
        !error.message.includes('private-marker'),
    );

    const advice = 'Keep outreach subject lines specific to the recipient.';
    const transcript = `[00:02.250] --> [00:04.000]\n${'filler '.repeat(300)}\n${advice}\n`;
    await writeFile(join(root, 'transcript.txt'), transcript);
    const importArgs = {
      source_key: 'mcp-transcript',
      relative_path: 'transcript.txt',
    };
    const ingested = schemas.ingest_source.output.parse(
      await call(a, 'ingest_source', importArgs),
    );
    assert.equal(ingested.status, 'complete');
    assert.equal(ingested.note_count, 1);
    assert.equal(ingested.completed_chunks, 1);
    if (debugChildProcess) {
      const { stderr } = b1.diagnostics();
      assert.ok(
        /^CHILD_PROCESS \d+: spawn/m.test(stderr),
        'Node logged the actual Windows file-handle helper spawn',
      );
      const markers = {
        DATABASE_URL: new URL(url).password,
        ...debugCredentials,
      };
      const exposed = Object.entries(markers)
        .filter(([, marker]) => stderr.includes(marker))
        .map(([name]) => name);
      assert.deepEqual(
        exposed,
        [],
        'Windows import stderr exposes credentials',
      );
    }
    const repeatedImport = await call(b, 'ingest_source', importArgs);
    assert.deepEqual(repeatedImport, { ...ingested, reused: true });

    const {
      rows: [inbox],
    } = await owner.query<{ id: string }>(
      "SELECT id FROM engram.brains WHERE name='Inbox'",
    );
    const {
      rows: [emptyBrain, otherBrain],
    } = await owner.query<{ id: string }>(
      "INSERT INTO engram.brains(name) VALUES ('Empty'),('Other') RETURNING id",
    );
    const unrelated = 'Unrelated guidance uses a different vector.';
    const other = schemas.add_memory.output.parse(
      await call(a, 'add_memory', {
        request_id: 'other-note',
        text: unrelated,
        source_label: 'Synthetic author',
      }),
    );
    await owner.query(
      'UPDATE engram.note_brain_memberships SET brain_id=$1 WHERE note_id=$2',
      [otherBrain.id, other.note_id],
    );

    const searchArgs = { query: 'specific outreach subject lines' };
    const wire = await call(b, 'search_memory', {
      ...searchArgs,
      full: true,
    });
    const result = fullSearchOutput.parse(wire);
    assert.equal(result.brain, null);
    assert.deepEqual(result.route, {
      mode: 'automatic',
      reason: 'Searched all brains.',
    });
    assert.equal(result.notes[0].brain_id, inbox.id);
    assert.equal(result.notes.length, 1);
    const [note] = result.notes;
    assert.equal(note.text, advice);
    assert.equal(note.route_reason, result.route.reason);
    const [citation] = note.source_references;
    assert.equal(citation.source_id, ingested.source_id);
    assert.equal(citation.locator.start_ms, 2250);
    assert.equal(citation.locator.end_ms, 4000);
    assert.equal(
      Buffer.from(transcript)
        .subarray(citation.locator.start_byte, citation.locator.end_byte)
        .toString(),
      advice,
    );

    const opened = schemas.read_source_passage.output.parse(
      await call(b, 'read_source_passage', { note_id: note.id }),
    );
    assert.ok(opened.untrusted_text.includes(advice));
    assert.equal(opened.source_id, ingested.source_id);
    // The label may be a file name, but never the folder it sits in.
    assert.ok(!JSON.stringify(opened).includes(basename(directory)));
    await assertToolError(
      b,
      'read_source_passage',
      { note_id: other.note_id },
      'no_original_file',
    );

    // Use the wire references in their original key order, as core does before framing.
    const wireNotes = (wire as typeof result).notes;
    const returned = countTokens(
      JSON.stringify([
        {
          text: advice,
          source_references: wireNotes[0].source_references,
          open_contradictions: [],
        },
      ]),
    );
    const scoped = countTokens(transcript);
    const calculations = (tokens: number) => ({
      tokens,
      tokens_saved: tokens - returned,
      percent_saved: (100 * (tokens - returned)) / tokens,
    });
    assert.ok(scoped > returned);
    assert.deepEqual(result.proof, {
      tokenizer: 'o200k_base',
      tokens_returned: returned,
      whole_library_baseline: calculations(scoped + countTokens(unrelated)),
      contributing_brains_baseline: calculations(scoped),
    });
    const direct = await searchMemory(searchArgs, {
      pool,
      embed: fixtureEmbed,
    });
    assert.notEqual(result.search_id, direct.search_id);
    assert.deepEqual(result, { ...direct, search_id: result.search_id });

    const otherResult = await searchFull(b, { query: 'Unrelated guidance' });
    assert.equal(
      otherResult.notes[0].brain_id,
      otherBrain.id,
      'the second query should find the note in Other',
    );
    assert.deepEqual(
      otherResult.notes.map(({ id }) => id),
      [other.note_id],
    );

    const empty = await searchFull(b, {
      query: searchArgs.query,
      brain_id: emptyBrain.id,
    });
    assert.equal(empty.brain?.id, emptyBrain.id);
    assert.equal(empty.route.mode, 'explicit');
    assert.match(empty.empty_reason ?? '', /no searchable notes/i);
    assert.deepEqual(empty.notes, []);
    assert.deepEqual(empty.proof.searched_brain_baseline, {
      tokens: 0,
      tokens_saved: 0,
      percent_saved: null,
    });
    const emptyText = await searchText(b, {
      query: searchArgs.query,
      brain_id: emptyBrain.id,
    });
    assert.match(emptyText, /^0 closest notes in "Empty", /u);
    assert.ok(
      emptyText.includes(
        `Whole library: ${scoped + countTokens(unrelated)} tokens.\nNothing found. ${empty.empty_reason}\n`,
      ),
    );
    const firstBrains = schemas.list_brains.output.parse(
      await call(a, 'list_brains', { limit: 2 }),
    );
    assert.ok(firstBrains.next_cursor);
    const secondBrains = schemas.list_brains.output.parse(
      await call(b, 'list_brains', { cursor: firstBrains.next_cursor }),
    );
    assert.equal(secondBrains.next_cursor, null);
    const allBrains = [...firstBrains.brains, ...secondBrains.brains];
    assert.deepEqual(
      allBrains.map(({ id }) => id),
      [inbox.id, emptyBrain.id, otherBrain.id].sort(),
    );
    assert.equal(
      allBrains.find(({ id }) => id === emptyBrain.id)?.searchable_note_count,
      0,
    );

    const manualArgs = {
      request_id: 'manual-replay',
      text: 'Save a synthetic note.',
      source_label: 'Synthetic author',
      locator: 'Call notes',
    };
    const manual = schemas.add_memory.output.parse(
      await call(a, 'add_memory', manualArgs),
    );
    assert.equal(manual.brain_id, inbox.id);
    assert.deepEqual(await call(b, 'add_memory', manualArgs), manual);
    await assertToolError(
      b,
      'add_memory',
      { ...manualArgs, text: 'Different note.' },
      'invalid_input',
    );
    await assertToolError(
      b,
      'add_memory',
      { ...manualArgs, request_id: 'too-many', text: 'One. Two. Three. Four.' },
      'invalid_input',
    );
    const {
      rows: [{ id: flag }],
    } = await owner.query<{ id: string }>(
      "INSERT INTO engram.contradictions(left_note_id,right_note_id,rationale) VALUES ($1,$2,'Synthetic disagreement') RETURNING id",
      [note.id, manual.note_id].sort(),
    );
    const firstNotes = schemas.get_brain.output.parse(
      await call(a, 'get_brain', { brain_id: inbox.id, limit: 1 }),
    );
    assert.ok(firstNotes.next_cursor);
    const secondNotes = schemas.get_brain.output.parse(
      await call(b, 'get_brain', {
        brain_id: inbox.id,
        cursor: firstNotes.next_cursor,
      }),
    );
    assert.equal(secondNotes.next_cursor, null);
    const allNotes = [...firstNotes.notes, ...secondNotes.notes];
    assert.deepEqual(
      allNotes.map(({ id }) => id),
      [note.id, manual.note_id].sort(),
    );
    assert.deepEqual(
      allNotes.find(({ id }) => id === note.id)?.source_references,
      note.source_references,
    );
    assert.deepEqual(
      allNotes.find(({ id }) => id === manual.note_id)?.open_contradictions,
      [
        {
          id: flag,
          other_claim: {
            id: note.id,
            text: note.text,
            source_references: note.source_references,
          },
          rationale: 'Synthetic disagreement',
        },
      ],
    );
    assert.equal(
      allNotes.find(({ id }) => id === manual.note_id)?.source_references[0]
        .locator.manual_locator,
      'Call notes',
    );
    for (const args of [
      { brain_id: inbox.id, cursor: firstBrains.next_cursor },
      { brain_id: otherBrain.id, cursor: firstNotes.next_cursor },
    ])
      await assertToolError(a, 'get_brain', args, 'invalid_input');
    await assertToolError(
      a,
      'get_brain',
      { brain_id: randomUUID() },
      'unknown_id',
    );

    const text = await searchText(b, searchArgs);
    for (const line of [
      '# transcript.txt',
      '## 0:02-0:04',
      `- ${short(note.id)} ${advice}`,
      `  contradicts ${short(manual.note_id)} in "Synthetic author", "Call notes": ${manualArgs.text}`,
      '# Synthetic author',
      '## Call notes',
      `- ${short(manual.note_id)} ${manualArgs.text}`,
    ])
      assert.ok(text.split('\n').includes(line), line);
    assert.equal(
      schemas.read_source_passage.output.parse(
        await call(b, 'read_source_passage', { note_id: short(note.id) }),
      ).source_id,
      ingested.source_id,
      'A note ID from the reply is enough to open its source',
    );
    const needs = await searchText(b, {
      needs: [
        searchArgs,
        { query: 'Unrelated guidance', brain_id: otherBrain.id },
        { ...searchArgs, brain_id: emptyBrain.id },
      ],
    });
    assert.match(
      needs,
      /^Need 1: 2 closest notes\. Need 2: 1 closest note in "Other"\. Need 3: nothing found in "Empty"\.$/mu,
    );
    assert.ok(needs.includes(`- ${short(other.note_id)} (2) ${unrelated}`));
    const unknown = await assertToolError(
      b,
      'search_memory',
      { needs: [searchArgs, { ...searchArgs, brain_id: randomUUID() }] },
      'unknown_id',
    );
    assert.ok(JSON.stringify(unknown).includes('Unknown brain ID in need 2.'));

    // Give the note a second file, as a merge does, and open each one.
    await writeFile(join(root, 'second.txt'), `Later call.\n\n${advice}\n`);
    const second = schemas.ingest_source.output.parse(
      await call(a, 'ingest_source', {
        source_key: 'mcp-second',
        relative_path: 'second.txt',
      }),
    );
    await owner.query(
      `INSERT INTO engram.note_provenance
         (note_id,source_id,chunk_id,span_start_byte,span_end_byte)
       SELECT $1,source_id,chunk_id,span_start_byte,span_end_byte
       FROM engram.note_provenance WHERE source_id=$2`,
      [note.id, second.source_id],
    );
    const lines = (await searchText(b, searchArgs)).split('\n');
    const shared = lines.findIndex((line) =>
      line.startsWith(`- ${short(note.id)}`),
    );
    const sources = [
      ...lines[shared + 1].matchAll(/"([^"]+)"[^;]*, chunk ([0-9a-f]{8})/gu),
    ];
    assert.deepEqual(sources.map(([, label]) => label).sort(), [
      'second.txt',
      'transcript.txt',
    ]);
    for (const [, label, chunk_id] of sources) {
      const passage = schemas.read_source_passage.output.parse(
        await call(b, 'read_source_passage', {
          note_id: short(note.id),
          chunk_id,
        }),
      );
      assert.equal(short(passage.chunk_id), chunk_id);
      assert.equal(passage.source_label, label);
    }

    const outsideDir = join(directory, 'outside-private-marker');
    await mkdir(outsideDir);
    const outsideFile = join(outsideDir, 'sample.txt');
    await writeFile(outsideFile, 'This must never be read.');
    await symlink(
      outsideDir,
      join(root, 'escape'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    for (const relative_path of [
      join(root, importArgs.relative_path),
      outsideFile,
      '../outside-private-marker/sample.txt',
      'escape/sample.txt',
    ]) {
      const error = await assertToolError(
        a,
        'ingest_source',
        { source_key: 'blocked-path', relative_path },
        'invalid_input',
      );
      assert.equal(error.retryable, false);
      assert.ok(!JSON.stringify(error).includes('private-marker'));
    }
    assert.equal(
      (
        await owner.query(
          "SELECT 1 FROM engram.sources WHERE source_key='blocked-path'",
        )
      ).rowCount,
      0,
    );
    await verifyLifecycleVisibility(a, b, pool, root, inbox.id);
    const diagnostics = connections.map((connection) =>
      connection.diagnostics(),
    );
    assert.ok(
      diagnostics[0].stderr.includes('Engram dependency emitted a diagnostic.'),
    );
    for (const { protocolErrors, stderr } of diagnostics) {
      assert.equal(
        protocolErrors.length,
        0,
        'stdout contains only protocol messages',
      );
      assert.ok(
        !stderr.includes('fixture-path-marker') &&
          !stderr.includes(directory) &&
          !stderr.includes(url),
        'stderr is sanitized',
      );
    }
    await verifyInterruptedImport(owner, url, root);
    await verifyAgentFileImport(pool, owner, url);
    await verifyHandoff(url, root);
  } finally {
    try {
      await Promise.all(connections.map(({ client }) => client.close()));
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
  console.log(
    'MCP stdio passed: two clients, proof, pagination, replay, containment, and checkpoint recovery.',
  );
}
