import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mock } from 'node:test';
import pg, { type Client, type Pool } from 'pg';
import { addManualNote, ingestSource } from '../../packages/core/src/ingest.ts';
import { withTransaction } from '../../packages/core/src/ingest-store.ts';
import { listBrains, getBrain } from '../../packages/core/src/brains.ts';
import { fetchCandidates } from '../../packages/core/src/search-store.ts';
import { fixtureProvider } from '../../packages/mcp/test/stdio-server.ts';
import {
  rerankCandidates,
  searchMemory,
  type SearchResult,
} from '../../packages/core/src/search.ts';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import { evaluateQueries } from '../../eval/run.ts';

function vector(x: number, y: number) {
  return [x, y, ...Array<number>(382).fill(0)];
}
async function addBrain(owner: Client, name: string) {
  const { rows } = await owner.query<{ id: string }>(
    'INSERT INTO engram.brains(name) VALUES ($1) RETURNING id',
    [name],
  );
  return rows[0].id;
}
async function addFixtureNote(
  pool: Pool,
  owner: Client,
  brain: string,
  text: string,
  x: number,
  y: number,
) {
  const row = await addManualNote(
    {
      requestId: randomUUID(),
      text,
      sourceLabel: 'Synthetic reference',
      locator: 'Example section',
    },
    { pool, embed: async () => vector(x, y) },
  );
  await owner.query(
    'UPDATE engram.note_brain_memberships SET brain_id=$1 WHERE note_id=$2',
    [brain, row.noteId],
  );
  return row;
}
async function verifySearchEvidence(
  pool: Pool,
  owner: Client,
  brain: string,
  left: string,
  right: string,
  outside: Awaited<ReturnType<typeof addFixtureNote>>,
) {
  async function flag(a: string, b: string) {
    const [first, second] = [a, b].sort();
    const { rows } = await owner.query<{ id: string }>(
      `INSERT INTO engram.contradictions(left_note_id,right_note_id,rationale)
      VALUES ($1,$2,'Synthetic disagreement') RETURNING id`,
      [first, second],
    );
    return rows[0].id;
  }
  const insideFlag = await flag(left, right);
  const outsideFlag = await flag(left, outside.noteId);
  const library = await searchMemory(
    { query: 'cold email', k: 20 },
    { pool, embed: async () => vector(1, 0) },
  );
  assert.ok(library.notes.every((n) => n.id !== outside.noteId));
  const cross = library.notes
    .find((n) => n.id === left)
    ?.open_contradictions.find((f) => f.id === outsideFlag);
  assert.equal(cross?.other_claim?.id, outside.noteId);
  assert.ok(cross.other_claim.source_references.length);
  const resolved = await flag(right, outside.noteId);
  await owner.query(
    "UPDATE engram.contradictions SET status='resolved',resolution='Reviewed',resolved_at=now() WHERE id=$1",
    [resolved],
  );
  const search = () =>
    searchMemory(
      { query: 'cold email', brain_id: brain },
      { pool, embed: async () => vector(1, 0) },
    );
  await owner.query(
    'INSERT INTO engram.note_provenance(note_id,source_id,chunk_id,span_start_byte,span_end_byte) VALUES ($1,$2,$3,0,1)',
    [right, outside.sourceId, outside.chunkId],
  );
  const result = await search();
  assert.equal(
    result.notes.find((n) => n.id === right)?.source_references.length,
    2,
  );
  for (const [id, other] of [
    [left, right],
    [right, left],
  ]) {
    const note = result.notes.find((n) => n.id === id)!;
    const inline = note.open_contradictions.find((f) => f.id === insideFlag)!;
    assert.equal(inline.other_claim?.id, other);
    assert.ok(inline.other_claim?.source_references.length);
    assert.equal(inline.rationale, 'Synthetic disagreement');
    assert.equal(
      note.open_contradictions.some((f) => f.id === resolved),
      false,
    );
    assert.equal(note.source_references[0].locator.start_byte, 0);
    assert.equal(
      note.source_references.find((ref) => ref.locator.manual_locator)?.locator
        .end_byte,
      Buffer.byteLength(note.text),
    );
    assert.equal(
      note.source_references.find((ref) => ref.locator.manual_locator)?.locator
        .manual_locator,
      'Example section',
    );
  }
  const leftNote = result.notes.find((n) => n.id === left)!;
  assert.deepEqual(
    leftNote.open_contradictions.find((f) => f.id === outsideFlag),
    { id: outsideFlag },
  );
  const projected = result.notes.map((note) => {
    const opposingNote = result.notes.find(
      ({ id }) => id === (note.id === left ? right : left),
    )!;
    return {
      text: note.text,
      source_references: note.source_references,
      open_contradictions: [
        {
          other_claim: {
            text: opposingNote.text,
            source_references: opposingNote.source_references,
          },
          rationale: 'Synthetic disagreement',
        },
      ],
    };
  });
  assert.equal(
    result.proof.tokens_returned,
    countTokens(JSON.stringify(projected)),
    'search proof counts both inline claims and their citations',
  );
  const assertHidden = async (reason: string) => {
    const result = await search();
    assert.deepEqual(
      {
        ids: result.notes.map((note) => note.id),
        flag: result.notes
          .find((note) => note.id === left)
          ?.open_contradictions.find((f) => f.id === insideFlag),
        searchable: result.brain?.searchable_note_count,
      },
      { ids: [left], flag: undefined, searchable: 1 },
      reason,
    );
  };
  await owner.query(
    "UPDATE engram.sources SET ingest_state='processing',published_at=NULL WHERE id=$1",
    [outside.sourceId],
  );
  await assertHidden(
    'unpublished citation must exclude the entire note and inline claim',
  );
  await owner.query(
    "UPDATE engram.sources SET ingest_state='published',published_at=now() WHERE id=$1",
    [outside.sourceId],
  );
  const {
    rows: [chunk],
  } = await owner.query<{ provider: string | null; model: string | null }>(
    'SELECT provider, model FROM engram.chunks WHERE id=$1',
    [outside.chunkId],
  );
  await owner.query(
    "UPDATE engram.chunks SET processing_state='processing',provider=NULL,model=NULL WHERE id=$1",
    [outside.chunkId],
  );
  await assertHidden(
    'incomplete citation must exclude the entire note and inline claim',
  );
  await owner.query(
    "UPDATE engram.chunks SET processing_state='complete',provider=$2,model=$3 WHERE id=$1",
    [outside.chunkId, chunk.provider, chunk.model],
  );
  assert.equal((await search()).notes.length, 2);
  await owner.query(
    'DELETE FROM engram.note_provenance WHERE note_id=$1 AND chunk_id=$2',
    [right, outside.chunkId],
  );
}
async function verifySearchSnapshot(
  pool: Pool,
  owner: Client,
  brain: string,
  source: string,
) {
  const search = () =>
    searchMemory(
      { query: 'cold email', brain_id: brain },
      { pool, embed: async () => vector(1, 0) },
    );
  const before = await search();
  let observed = false;
  pool.once('acquire', (client: Client) => {
    const ownQuery = Object.getOwnPropertyDescriptor(client, 'query');
    const originalQuery = client.query;
    client.query = new Proxy(originalQuery, {
      apply(target, _, args) {
        if (
          typeof args[0] === 'string' &&
          args[0].includes('FROM engram.brains b LEFT JOIN eligible')
        ) {
          return client
            .query<{ read_only: string; isolation: string }>(
              "SELECT current_setting('transaction_read_only') AS read_only, current_setting('transaction_isolation') AS isolation",
            )
            .then(async ({ rows }) => {
              assert.deepEqual(rows[0], {
                read_only: 'off',
                isolation: 'repeatable read',
              });
              const selected = await Reflect.apply(target, client, args);
              await owner.query(
                "UPDATE engram.sources SET ingest_state='processing',published_at=NULL WHERE id=$1",
                [source],
              );
              observed = true;
              return selected;
            });
        }
        return Reflect.apply(target, client, args);
      },
    });
    pool.once('release', () => {
      if (ownQuery) Object.defineProperty(client, 'query', ownQuery);
      else Reflect.deleteProperty(client, 'query');
    });
  });
  try {
    const queries = mock.method(pg.Client.prototype, 'query');
    const inFlight = await search().finally(() => queries.mock.restore());
    const calls = queries.mock.calls;
    const boundaries = calls.filter(({ arguments: [sql] }) => {
      return sql === 'BEGIN' || sql === 'COMMIT';
    });
    assert.deepEqual(
      boundaries.map(({ arguments: [sql] }) => sql),
      ['BEGIN', 'COMMIT'],
      'search must open and commit exactly one transaction',
    );
    const searchClient = boundaries[0].this;
    assert.ok(
      boundaries[1].this === searchClient,
      'commit uses the search connection',
    );
    for (const fragment of [
      'FROM engram.brains b LEFT JOIN eligible',
      'SELECT n.id,n.text,s.similarity',
      'AS open_contradictions FROM refs',
      'FROM source_scope',
      'INSERT INTO engram.retrieval_logs',
      'INSERT INTO engram.retrieval_log_items',
    ]) {
      const found = calls.find(
        ({ arguments: [sql] }) =>
          typeof sql === 'string' && sql.includes(fragment),
      );
      assert.ok(found, `search issued SQL containing ${fragment}`);
      assert.ok(
        found.this === searchClient,
        `${fragment} uses the search connection`,
      );
      assert.ok(
        calls.indexOf(boundaries[0]) < calls.indexOf(found) &&
          calls.indexOf(found) < calls.indexOf(boundaries[1]),
        `${fragment} runs inside the search transaction`,
      );
    }
    assert.ok(
      observed,
      'source changed after the explicit scope was read and before candidate ranking',
    );
    assert.deepEqual(inFlight.notes, before.notes);
    assert.deepEqual(inFlight.proof, before.proof);
    const fresh = await search();
    assert.deepEqual(fresh.notes, []);
    assert.equal(fresh.proof.searched_brain_baseline?.tokens, 2_000);
    assert.equal(
      fresh.proof.whole_library_baseline.tokens,
      before.proof.whole_library_baseline.tokens - 2_000,
    );
    await verifyRetrievalHistory(owner, inFlight);
  } finally {
    await owner.query(
      "UPDATE engram.sources SET ingest_state='published',published_at=now() WHERE id=$1",
      [source],
    );
  }
}

async function verifyRetrievalHistory(owner: Client, result: SearchResult) {
  const {
    rows: [header],
  } = await owner.query(
    `SELECT brain_id, brain_name, route_mode, route_reason, tokenizer, tokens_returned,
      whole_library_tokens::text, searched_brain_tokens::text
    FROM engram.retrieval_logs WHERE id=$1`,
    [result.search_id],
  );
  assert.deepEqual(header, {
    brain_id: result.brain?.id ?? null,
    brain_name: result.brain?.name ?? null,
    route_mode: result.route.mode,
    route_reason: result.route.reason,
    tokenizer: result.proof.tokenizer,
    tokens_returned: result.proof.tokens_returned,
    whole_library_tokens: String(result.proof.whole_library_baseline.tokens),
    searched_brain_tokens: String(
      (
        result.proof.searched_brain_baseline ??
        result.proof.contributing_brains_baseline
      ).tokens,
    ),
  });
  const { rows } = await owner.query(
    'SELECT note_id, rank, similarity, rerank_score FROM engram.retrieval_log_items WHERE retrieval_id=$1 ORDER BY rank',
    [result.search_id],
  );
  assert.deepEqual(
    rows,
    result.notes.map(({ id: note_id, rank, similarity, rerank_score }) => ({
      note_id,
      rank,
      similarity,
      rerank_score,
    })),
  );
}

async function verifyRetrievalPrivacy(
  pool: Pool,
  owner: Client,
  brain: string,
) {
  const marker = randomUUID();
  const query = 'Synthetic private query ' + marker;
  const search = () =>
    searchMemory(
      { query, brain_id: brain },
      { pool, embed: async () => vector(1, 0) },
    );
  const stdout = mock.method(process.stdout, 'write');
  const stderr = mock.method(process.stderr, 'write');
  const sql = mock.method(pg.Client.prototype, 'query');
  try {
    const result = await search();
    assert.ok(!JSON.stringify(result.route).includes(query));
    const { rows } = await owner.query(
      `SELECT to_jsonb(l) AS header,
        (SELECT jsonb_agg(to_jsonb(i)) FROM engram.retrieval_log_items i WHERE i.retrieval_id=l.id) AS items
      FROM engram.retrieval_logs l WHERE l.id=$1`,
      [result.search_id],
    );
    assert.equal(rows.length, 1);
    assert.ok(rows[0].items?.length);
    assert.ok(!JSON.stringify(rows).includes(query));

    const countLogs = async () =>
      (await owner.query('SELECT count(*) AS total FROM engram.retrieval_logs'))
        .rows[0].total;
    const beforeFailure = await countLogs();
    await owner.query(
      'ALTER TABLE engram.retrieval_log_items ADD CONSTRAINT fixture_reject_item CHECK (rank < 0) NOT VALID',
    );
    try {
      await assert.rejects(search(), { code: '23514' });
      assert.equal(
        await countLogs(),
        beforeFailure,
        'failed item insert rolls back the header',
      );
    } finally {
      await owner.query(
        'ALTER TABLE engram.retrieval_log_items DROP CONSTRAINT fixture_reject_item',
      );
    }
    assert.ok(
      !stdout.mock.calls
        .map((call) => String(call.arguments[0]))
        .join('')
        .includes(query),
    );
    assert.ok(
      !stderr.mock.calls
        .map((call) => String(call.arguments[0]))
        .join('')
        .includes(query),
    );
    assert.ok(sql.mock.calls.length > 0, 'SQL boundary was observed');
    assert.ok(
      sql.mock.calls.every(
        (call) => !JSON.stringify(call.arguments).includes(marker),
      ),
      'raw query marker must stay out of SQL statements and bound values',
    );
  } finally {
    sql.mock.restore();
    stdout.mock.restore();
    stderr.mock.restore();
  }
}

async function verifySearchWriteBoundary(pool: Pool, brain: string) {
  const statements = [
    'UPDATE engram.sources SET ingest_state=ingest_state WHERE false',
    'UPDATE engram.chunks SET processing_state=processing_state WHERE false',
    'UPDATE engram.embeddings SET is_active=is_active WHERE false',
  ];
  const outcomes: string[] = [];
  const query = pg.Client.prototype.query;
  const probe = mock.method(
    pg.Client.prototype,
    'query',
    new Proxy(query, {
      apply(target, client, args) {
        if (
          typeof args[0] !== 'string' ||
          !args[0].includes('FROM engram.brains b LEFT JOIN eligible')
        ) {
          return Reflect.apply(target, client, args);
        }
        return (async () => {
          for (const statement of statements) {
            await Reflect.apply(target, client, [
              'SAVEPOINT search_write_probe',
            ]);
            try {
              await Reflect.apply(target, client, [statement]);
              outcomes.push('allowed');
            } catch (error) {
              outcomes.push((error as { code: string }).code);
            } finally {
              await Reflect.apply(target, client, [
                'ROLLBACK TO SAVEPOINT search_write_probe',
              ]);
              await Reflect.apply(target, client, [
                'RELEASE SAVEPOINT search_write_probe',
              ]);
            }
          }
          return Reflect.apply(target, client, args);
        })();
      },
    }),
  );
  try {
    await searchMemory(
      { query: 'cold email', brain_id: brain },
      { pool, embed: async () => vector(1, 0) },
    );
    assert.deepEqual(
      outcomes,
      ['42501', '42501', '42501'],
      'search must deny writes to source publication, chunk state, and active embeddings',
    );
  } finally {
    probe.mock.restore();
  }
  assert.equal(
    (await pool.query('SELECT current_user')).rows[0].current_user,
    'engram_app',
  );
}

async function verifyTokenBaselines(pool: Pool, owner: Client) {
  const target = await addBrain(owner, 'Proof fixture');
  const other = await addBrain(owner, 'Another proof brain');
  const empty = await addBrain(owner, 'Empty proof brain');
  const run = (brain_id: string) =>
    searchMemory(
      { query: 'cold email', brain_id },
      { pool, embed: async () => vector(1, 0) },
    );
  const initial = await run(empty);
  const hit = await addFixtureNote(
    pool,
    owner,
    target,
    'Cold email example.',
    1,
    0,
  );
  const miss = await addFixtureNote(
    pool,
    owner,
    target,
    'Orthogonal example.',
    0,
    1,
  );
  const outside = await addFixtureNote(
    pool,
    owner,
    other,
    'Cold email example outside.',
    1,
    0,
  );
  const unpublished = await addFixtureNote(
    pool,
    owner,
    target,
    'Unpublished example.',
    1,
    0,
  );
  await owner.query(
    'UPDATE engram.sources SET original_token_count=2000 WHERE id=ANY($1::uuid[])',
    [[hit.sourceId, miss.sourceId, outside.sourceId, unpublished.sourceId]],
  );
  await owner.query(
    "UPDATE engram.sources SET ingest_state='processing',published_at=NULL WHERE id=$1",
    [unpublished.sourceId],
  );
  await owner.query(
    `WITH overlap AS (
      INSERT INTO engram.chunks
        (source_id, ordinal, start_byte, end_byte, token_count, fingerprint_sha256, processing_state)
      SELECT source_id, ordinal+1, start_byte+1, end_byte+1, token_count, fingerprint_sha256, 'complete'
      FROM engram.chunks WHERE id=$1 RETURNING id, source_id, start_byte, end_byte
    )
    INSERT INTO engram.note_provenance (note_id, chunk_id, source_id, span_start_byte, span_end_byte)
    SELECT $2, id, source_id, start_byte, end_byte FROM overlap`,
    [hit.chunkId, hit.noteId],
  );
  await owner.query(
    `INSERT INTO engram.note_provenance (note_id, chunk_id, source_id, span_start_byte, span_end_byte)
     SELECT shared.note_id, p.chunk_id, p.source_id, p.span_start_byte, p.span_end_byte
     FROM engram.note_provenance p CROSS JOIN unnest($2::uuid[]) AS shared(note_id)
     WHERE p.note_id=$1`,
    [miss.noteId, [hit.noteId, outside.noteId]],
  );
  const library = (k: number) =>
    searchMemory(
      { query: 'cold email example outside', k },
      { pool, embed: async () => vector(1, 0) },
    );
  const automatic = await library(2);
  assert.deepEqual(
    automatic.notes.map((n) => n.id),
    [outside.noteId, hit.noteId],
  );
  assert.equal(automatic.proof.contributing_brains_baseline?.tokens, 6000);
  assert.equal(
    automatic.proof.whole_library_baseline.tokens,
    initial.proof.whole_library_baseline.tokens + 6000,
  );
  const one = await library(1);
  assert.equal(one.proof.contributing_brains_baseline?.tokens, 4000);
  await verifyRetrievalHistory(owner, one);
  const result = await run(target);
  assert.deepEqual(
    result.notes.map((note) => note.id),
    [hit.noteId],
  );
  assert.equal(result.notes[0].source_references.length, 3);
  assert.equal(
    result.proof.tokens_returned,
    countTokens(
      JSON.stringify([
        {
          text: 'Cold email example.',
          source_references: result.notes[0].source_references,
          open_contradictions: [],
        },
      ]),
    ),
    'search proof counts the citations present in its response',
  );
  assert.equal(result.proof.searched_brain_baseline?.tokens, 4_000);
  assert.equal(
    result.proof.whole_library_baseline.tokens,
    initial.proof.whole_library_baseline.tokens + 6_000,
  );
  await verifyRetrievalHistory(owner, result);
  const emptyResult = await run(empty);
  assert.equal(emptyResult.proof.tokens_returned, 0);
  assert.equal(emptyResult.proof.searched_brain_baseline?.tokens, 0);
  assert.equal(
    emptyResult.proof.whole_library_baseline.tokens,
    result.proof.whole_library_baseline.tokens,
  );
  await verifyRetrievalHistory(owner, emptyResult);
  await verifySearchSnapshot(pool, owner, target, hit.sourceId);
  await verifyRetrievalPrivacy(pool, owner, target);
  await verifySearchWriteBoundary(pool, target);
}
async function verifySyntheticEval(pool: Pool, source: string) {
  const metrics = await evaluateQueries(
    [
      {
        query: 'cold email',
        expected: [{ fact: 'Cold email', sources: ['fixture-A'] }],
      },
      {
        query: 'cold email alternative',
        expected: [{ fact: 'A missing claim', sources: ['fixture-B'] }],
      },
      { query: 'empty', expected: [] },
    ],
    new Map([[source, 'fixture-A']]),
    (query) =>
      searchMemory(
        { query },
        {
          pool,
          embed: async (text) =>
            text === 'empty' ? vector(-1, 0) : vector(1, 0),
        },
      ),
  );
  assert.deepEqual(metrics, {
    files: 1,
    total: 3,
    covered: 1,
    citedPhraseRecallAt5: 0.5,
    emptyPassed: 1,
    emptyTotal: 1,
    all: 2 / 3,
    coveredCitedPhraseRecallAt5: 1,
    expectedSourceHitAt5: 0.5,
    coveredExpectedSourceHitAt5: 1,
  });
}

async function verifySyntheticMiss(pool: Pool, owner: Client) {
  const brainName = 'Synthetic eval trace';
  const brain = await addBrain(owner, brainName);
  const fact = 'Acorn covers defects.';
  const source = `# Warranty\n\n${fact}\n`;
  const importRoot = await mkdtemp(
    fileURLToPath(new URL('../../.cache/eval-trace-', import.meta.url)),
  );
  const sourceId = await (async () => {
    try {
      await writeFile(join(importRoot, 'warranty.md'), source);
      const imported = await ingestSource(
        { importRoot, relativePath: 'warranty.md', sourceKey: 'eval-trace-a' },
        {
          pool,
          embed: async () => vector(0.6, -0.8),
          createProvider: () => fixtureProvider(),
        },
      );
      assert.equal(imported.noteCount, 1);
      return imported.sourceId;
    } finally {
      await rm(importRoot, { recursive: true, force: true });
    }
  })();
  const {
    rows: [distilled],
  } = await owner.query(
    `SELECT n.id,n.text,n.creation_method FROM engram.note_provenance p
     JOIN engram.memory_notes n ON n.id=p.note_id WHERE p.source_id=$1`,
    [sourceId],
  );
  assert.equal(distilled.creation_method, 'distilled');
  assert.equal(distilled.text, fact);
  await owner.query(
    'UPDATE engram.note_brain_memberships SET brain_id=$1 WHERE note_id=$2',
    [brain, distilled.id],
  );
  const opposite = 'Acorn excludes defects.';
  const distractors = [];
  for (const text of [
    opposite,
    'Log inbound calls.',
    'Rotate service keys.',
    'Check queue latency.',
    'Archive invoices.',
  ]) {
    distractors.push(await addFixtureNote(pool, owner, brain, text, 0, -1));
  }
  const [left, right] = [distilled.id, distractors[0].noteId].sort();
  await owner.query(
    `INSERT INTO engram.contradictions(left_note_id,right_note_id,rationale)
     VALUES ($1,$2,'Synthetic opposing coverage terms')`,
    [left, right],
  );
  const automatic = { layer: 'automatic', id: brain } as const;
  const miss = 'warranty details';
  const noAnswer = 'volcanic activity';
  const run = (query: string, k = 5) =>
    searchMemory(
      { query, k, ...(query === noAnswer ? { brain_id: brain } : {}) },
      { pool, embed: async () => vector(0, query === noAnswer ? 1 : -1) },
    );
  const top = await run(miss);
  assert.equal(top.brain, null);
  assert.equal(top.route.mode, 'automatic');
  assert.ok(top.notes.every(({ id }) => id !== distilled.id));
  const candidates = await withTransaction(pool, async (db) => {
    await db.query('SET LOCAL ROLE engram_search');
    const input = JSON.stringify(vector(0, -1));
    // Even perfect term coverage would score 0.83, below the top five's 0.85.
    assert.equal((await fetchCandidates(db, input, automatic, 5)).length, 5);
    return fetchCandidates(db, input, automatic, 6);
  });
  assert.equal(candidates.length, 6);
  assert.equal(candidates.findIndex(({ id }) => id === distilled.id) + 1, 6);
  const expanded = await run(miss, 6);
  const hit = expanded.notes.find(({ id }) => id === distilled.id)!;
  assert.equal(hit.rank, 6);
  assert.deepEqual(
    expanded.notes.slice(0, 5).map(({ id }) => id),
    top.notes.map(({ id }) => id),
  );
  const [citation] = hit.source_references;
  assert.equal(citation.source_id, sourceId);
  const { start_byte, end_byte } = citation.locator;
  assert.deepEqual([start_byte, end_byte], [12, 33]);
  assert.equal(
    Buffer.from(source).subarray(start_byte, end_byte).toString(),
    hit.text,
  );
  assert.equal(
    hit.open_contradictions[0].other_claim?.id,
    distractors[0].noteId,
  );
  const metrics = await evaluateQueries(
    [
      { query: miss, expected: [{ fact, sources: ['trace-A'] }] },
      { query: opposite, expected: [{ fact: opposite, sources: ['trace-B'] }] },
      { query: noAnswer, expected: [] },
    ],
    new Map([
      [sourceId, 'trace-A'],
      ...distractors.map(
        ({ sourceId: id }, i) =>
          [id, `trace-${String.fromCharCode(66 + i)}`] as const,
      ),
    ]),
    run,
  );
  assert.deepEqual(metrics, {
    files: 6,
    total: 3,
    covered: 2,
    all: 2 / 3,
    citedPhraseRecallAt5: 0.5,
    coveredCitedPhraseRecallAt5: 0.5,
    expectedSourceHitAt5: 0.5,
    coveredExpectedSourceHitAt5: 0.5,
    emptyPassed: 1,
    emptyTotal: 1,
  });
  assert.equal((await run(opposite)).notes[0].id, distractors[0].noteId);
  console.log(
    `Synthetic eval miss traced: source trace-A bytes ${start_byte}–${end_byte}, note brain ${brainName}, rank 6 at k=6, pruned at k=5.`,
  );
}

async function verifyHybridSelection(pool: Pool, owner: Client) {
  const brain = await addBrain(owner, 'Synthetic maintenance');
  const target = 'Orchid pump maintenance requires a weekly inspection.';
  const control = 'Replace hydraulic filters monthly.';
  const empty = 'Meteor sightings';
  const seed = (text: string, cosine: number) =>
    addFixtureNote(
      pool,
      owner,
      brain,
      text,
      -cosine,
      Math.sqrt(1 - cosine ** 2),
    );
  const first = await seed(control, 1);
  for (let i = 1; i < 20; i++) await seed('Unrelated job ' + i, 1);
  const winner = await seed(target, 0.95);
  await seed('Orchid pump maintenance for a different model.', 0.7);
  await seed('Orchid pump maintenance below cutoff.', 0.29);

  const query = 'Orchid pump maintenance';
  const run = (text: string, k = 5) =>
    searchMemory(
      { query: text, k, ...(text === empty ? { brain_id: brain } : {}) },
      {
        pool,
        readOnly: true,
        embed: async () => vector(text === empty ? 1 : -1, 0),
      },
    );
  const metrics = await evaluateQueries(
    [
      { query, expected: [{ fact: target, sources: ['pump'] }] },
      {
        query: 'hydraulic filters',
        expected: [{ fact: control, sources: ['filters'] }],
      },
      { query: empty, expected: [] },
    ],
    new Map([
      [winner.sourceId, 'pump'],
      [first.sourceId, 'filters'],
    ]),
    run,
  );
  const samples = [];
  for (let i = 0; i < 24; i++) {
    const start = performance.now();
    const result = await run(query);
    assert.equal(result.brain, null);
    if (i >= 3) samples.push(performance.now() - start);
  }
  const candidates = await withTransaction(pool, async (db) => {
    await db.query('SET LOCAL ROLE engram_search');
    return fetchCandidates(
      db,
      JSON.stringify(vector(-1, 0)),
      { layer: 'automatic', id: brain },
      5,
    );
  });
  const hit = await run(query);
  const stable = await run('hydraulic filters');
  assert.equal(stable.brain, null);
  assert.equal(stable.notes[0].id, first.noteId);
  console.log('Synthetic hybrid selection', metrics, {
    candidates: candidates.length,
    medianMs: samples.sort((a, b) => a - b)[10],
    targetRank: hit.notes.find((n) => n.id === winner.noteId)?.rank ?? 'miss',
  });
  assert.equal(
    hit.notes[0].id,
    winner.noteId,
    'k=5: cosine rank 21 should win',
  );
  assert.equal(metrics.citedPhraseRecallAt5, 1);
  assert.equal(metrics.coveredCitedPhraseRecallAt5, 1);
  assert.equal(metrics.emptyPassed, 1);
  assert.equal(candidates.length, 21, 'prune the weak keyword distractor');

  // Independent exhaustive candidate list, including the weak keyword match.
  const { rows: all } = await owner.query<{
    id: string;
    text: string;
    similarity: number;
  }>(
    `SELECT n.id,n.text,1-(e.embedding <=> $1::vector) AS similarity
     FROM engram.eligible_note_vectors e JOIN engram.memory_notes n ON n.id=e.note_id
     WHERE e.brain_id=$2 AND 1-(e.embedding <=> $1::vector)>0.30`,
    [JSON.stringify(vector(-1, 0)), brain],
  );
  assert.equal(all.length, 22);
  for (const k of [1, 2, 5, 20]) {
    for (const text of [query, 'unrelated job', 'of the']) {
      const actual = await run(text, k);
      assert.deepEqual(
        actual.notes.map((n) => n.id),
        rerankCandidates(text, all, k).map((n) => n.id),
      );
    }
  }
  // The decoy has the highest centroid similarity but only one matching term.
  const decoy = await addBrain(owner, 'Other maintenance');
  await addFixtureNote(
    pool,
    owner,
    decoy,
    query.split(' ')[0] + ' fixture.',
    -1,
    0,
  );
  const libraryHit = await run(query);
  assert.equal(libraryHit.notes[0].id, winner.noteId);
  assert.deepEqual(
    new Set(libraryHit.notes.map((n) => n.brain_id)),
    new Set([brain, decoy]),
  );
  const allBrains = await owner.query<{
    id: string;
    text: string;
    similarity: number;
  }>(
    `SELECT n.id,n.text,1-(e.embedding <=> $1::vector) AS similarity
    FROM engram.eligible_note_vectors e JOIN engram.memory_notes n ON n.id=e.note_id
    WHERE 1-(e.embedding <=> $1::vector)>0.30`,
    [JSON.stringify(vector(-1, 0))],
  );
  assert.deepEqual(
    libraryHit.notes.map((n) => n.id),
    rerankCandidates(query, allBrains.rows, 5).map((n) => n.id),
  );

  const explicit = await searchMemory(
    { query, brain_id: brain },
    { pool, readOnly: true, embed: async () => vector(-1, 0) },
  );
  assert.equal(explicit.notes[0].id, winner.noteId);
  assert.ok(explicit.notes.every((n) => n.brain_id === brain));
}

export async function verifySearchScopes(pool: Pool, owner: Client) {
  const run = (query: string, brain_id?: string, k?: number) =>
    searchMemory(
      { query, brain_id, k },
      {
        pool,
        embed: async (text) => {
          assert.equal(text, query, 'embedder receives the exact query');
          return text === '  operations workflow  '
            ? vector(0, 1)
            : vector(1, 0);
        },
      },
    );
  const cold = await addBrain(owner, 'Marketing / Cold Email');
  const ops = await addBrain(owner, 'Operations');
  const empty = await addBrain(owner, 'Empty');
  const hidden = await addBrain(owner, 'Retired grouping');
  await owner.query('UPDATE engram.brains SET automatic=true WHERE id=$1', [
    hidden,
  ]);
  const listed = [];
  let cursor: string | undefined;
  do {
    const page = await listBrains({ limit: 1, cursor }, { pool });
    listed.push(...page.brains);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  assert.ok(listed.some((b) => b.id === empty));
  assert.ok(listed.some((b) => b.name === 'Inbox'));
  assert.ok(
    !listed.some((b) => b.id === hidden),
    'Empty automatic brains should not occupy a page',
  );
  assert.equal(
    (await getBrain({ brain_id: hidden }, { pool })).brain
      .searchable_note_count,
    0,
  );
  const noBrain = await run('cold email');
  assert.equal(noBrain.brain, null);
  assert.equal(noBrain.proof.tokens_returned, 0);
  assert.deepEqual(noBrain.proof.contributing_brains_baseline, {
    tokens: 0,
    tokens_saved: 0,
    percent_saved: null,
  });
  assert.equal(noBrain.proof.whole_library_baseline.percent_saved, null);
  await verifyRetrievalHistory(owner, noBrain);
  const cancels = await addBrain(owner, 'Opposing directions');
  await addFixtureNote(pool, owner, cancels, 'Positive axis.', 1, 0);
  await addFixtureNote(pool, owner, cancels, 'Negative axis.', -1, 0);
  const opposed = await run('cold email');
  assert.equal(
    opposed.notes.length,
    1,
    'zero-centroid brain remains searchable',
  );
  assert.equal((await run('cold email', cancels)).notes.length, 1);
  await owner.query(
    'UPDATE engram.embeddings SET is_active=false WHERE note_id IN (SELECT note_id FROM engram.note_brain_memberships WHERE brain_id=$1)',
    [cancels],
  );
  const explicitEmpty = await run('cold email', empty);
  assert.equal(explicitEmpty.brain?.id, empty);
  assert.deepEqual(explicitEmpty.notes, []);
  assert.match(explicitEmpty.empty_reason!, /no searchable notes/);
  await assert.rejects(run('q', randomUUID()), /Unknown brain/);
  const a = await addFixtureNote(
    pool,
    owner,
    cold,
    'Cold email subject.',
    1,
    0,
  );
  const b = await addFixtureNote(
    pool,
    owner,
    cold,
    'Try a shorter subject.',
    0.8,
    0.6,
  );
  const other = await addFixtureNote(
    pool,
    owner,
    ops,
    'Cold email operations.',
    0,
    1,
  );
  await owner.query(
    'UPDATE engram.chunks SET start_ms=1000,end_ms=2500 WHERE id=$1',
    [a.chunkId],
  );
  const result = await run('cold email', undefined, 2);
  assert.equal(result.brain, null);
  assert.ok(!('centroid_similarity' in result.route));
  assert.deepEqual(
    result.notes.map((n) => n.id),
    [a.noteId, b.noteId],
  );
  assert.equal(result.notes[0].source_references[0].locator.start_ms, 1000);
  assert.equal(result.notes[0].source_references[0].locator.end_ms, 2500);
  assert.equal((await run('  operations workflow  ')).notes[0].brain_id, ops);
  assert.equal(result.route.reason, 'Searched all brains.');
  await verifyRetrievalHistory(owner, result);
  for (const [i, n] of result.notes.entries()) {
    assert.equal(n.rank, i + 1);
    assert.equal(n.brain_id, cold);
    assert.equal(n.route_reason, result.route.reason);
    assert.ok(Math.abs(n.similarity - [1, 0.8][i]) < 0.00001);
    assert.ok(Math.abs(n.rerank_score - [1, 0.68][i]) < 0.00001);
  }
  const forced = await run('cold email', ops);
  assert.deepEqual(forced.notes, []);
  assert.match(forced.empty_reason!, /cutoff/);
  assert.equal(forced.brain?.id, ops);
  assert.ok(!('centroid_similarity' in forced.route));
  await verifySyntheticEval(pool, a.sourceId);

  const tie = await addBrain(owner, 'Tie');
  await addFixtureNote(pool, owner, tie, 'First direction.', 1, 0);
  await addFixtureNote(pool, owner, tie, 'Second direction.', 0.8, 0.6);
  const tied = await run('cold email');
  assert.ok(tied.notes.some((n) => n.brain_id === tie));
  assert.equal(new Set(tied.notes.map((n) => n.id)).size, tied.notes.length);

  const window = await addBrain(owner, 'Candidate window');
  for (let i = 0; i < 7; i++)
    await addFixtureNote(pool, owner, window, 'Unrelated ' + i, 1, 0);
  const boosted = await addFixtureNote(
    pool,
    owner,
    window,
    'Cold subject.',
    0.96,
    0.28,
  );
  const ninth = await addFixtureNote(
    pool,
    owner,
    window,
    'Cold email beyond the window.',
    0.95,
    Math.sqrt(1 - 0.95 ** 2),
  );
  const best = await run('cold email', window, 1);
  const pair = await run('cold email', window, 2);
  assert.deepEqual(
    pair.notes.map((n) => n.id),
    [ninth.noteId, boosted.noteId],
    'k=2: cosine rank 9 should win',
  );
  assert.equal(best.notes[0].id, ninth.noteId);
  assert.equal((await run('cold email', window)).notes.length, 5);
  const below = await addFixtureNote(
    pool,
    owner,
    window,
    'Below cutoff.',
    0.29,
    Math.sqrt(1 - 0.29 ** 2),
  );
  const above = await addFixtureNote(
    pool,
    owner,
    window,
    'Above cutoff.',
    0.31,
    Math.sqrt(1 - 0.31 ** 2),
  );
  const boundary = await run('cold email', window, 20);
  assert.equal(boundary.notes.length, 10);
  assert.deepEqual((await run('cold email', window, 10)).notes, boundary.notes);
  assert.ok(
    boundary.notes.every(
      (n) => n.brain_id === window && n.route_reason === boundary.route.reason,
    ),
  );
  assert.ok(!boundary.notes.some((n) => n.id === a.noteId));
  assert.ok(boundary.notes.some((n) => n.id === above.noteId));
  assert.ok(!boundary.notes.some((n) => n.id === below.noteId));

  await verifySearchEvidence(pool, owner, cold, a.noteId, b.noteId, other);
  await owner.query(
    "UPDATE engram.sources SET ingest_state='processing',published_at=NULL WHERE id=$1",
    [a.sourceId],
  );
  const remaining = await run('cold email', cold);
  assert.deepEqual(
    remaining.notes.map((n) => n.id),
    [b.noteId],
  );
  assert.deepEqual(
    remaining.notes[0].source_references.map((r) => r.source_id),
    [b.sourceId],
  );
  assert.deepEqual(remaining.notes[0].open_contradictions, []);
  await owner.query(
    'UPDATE engram.embeddings SET is_active=false WHERE note_id=$1',
    [b.noteId],
  );
  assert.equal((await run('cold email', cold)).brain?.searchable_note_count, 0);
  await owner.query(
    "UPDATE engram.embeddings SET model_revision='incompatible' WHERE note_id=$1",
    [other.noteId],
  );
  assert.equal((await run('cold email', ops)).brain?.searchable_note_count, 0);
  await verifyTokenBaselines(pool, owner);
  await verifySyntheticMiss(pool, owner);
  await verifyHybridSelection(pool, owner);
  console.log(
    'Library-wide and explicit retrieval, contradiction visibility and synthetic evaluation passed.',
  );
}
