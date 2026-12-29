import assert from 'node:assert/strict';
import { searchMemory } from '../../packages/core/src/search.ts';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import pg, { type Client, type Pool } from 'pg';
import { once } from 'node:events';
import { mock } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from 'node:worker_threads';
import {
  addManualNote,
  ingestSource,
  IngestError,
} from '../../packages/core/src/ingest.ts';
import { EmbeddingLengthError } from '../../packages/core/src/embed.ts';
import {
  claimNextChunk,
  checkpointChunk,
  renewChunkClaim,
  releaseChunkClaim,
} from '../../packages/core/src/ingest-store.ts';
import {
  LlmProviderError,
  type GenerateRequest,
  type ImportProvider,
} from '../../packages/core/src/provider.ts';

const vector = Array.from({ length: 384 }, (_, i) => Number(i === 0));
const embed = async () => vector;
function fakeProvider(
  answer: (passage: string) => Promise<unknown>,
): ImportProvider {
  let attempts = 0;
  return {
    destinations: ['fixture'],
    get attempts() {
      return attempts;
    },
    async warmLocalProviders() {
      attempts++;
    },
    async generate<T>(request: GenerateRequest<T>) {
      attempts++;
      const source = JSON.parse(
        request.messages[1].content.split('\n')[1],
      ) as string;
      const output = await answer(source);
      try {
        return {
          value: request.validate(output),
          provider: 'fixture',
          model: 'fake',
        };
      } catch {
        throw new LlmProviderError(
          'providers_exhausted',
          'Invalid fixture response',
          true,
        );
      }
    },
  };
}
function note(passage: string) {
  const text = passage.trim().split('\n').at(-1)!;
  return [{ text, supportingQuote: text }];
}
async function snapshot(pool: Pool, id: string) {
  return (
    await pool.query(
      `SELECT c.ordinal,c.id AS chunk,p.note_id,e.embedding::text,m.brain_id,c.processing_state,c.provider
    FROM engram.chunks c LEFT JOIN engram.note_provenance p ON c.id=p.chunk_id
    LEFT JOIN engram.embeddings e USING(note_id) LEFT JOIN engram.note_brain_memberships m USING(note_id)
    WHERE c.source_id=$1 ORDER BY c.ordinal`,
      [id],
    )
  ).rows;
}
export async function verifyIngestPipeline(pool: Pool, owner: Client) {
  const root = await mkdtemp(
    fileURLToPath(new URL('../../.cache/ingest-', import.meta.url)),
  );
  try {
    const phrase = 'Store sealed jars below 12 degrees';
    const long =
      '0:01 —' + ' hello'.repeat(540) + ' ' + phrase + ' hello'.repeat(370);
    await writeFile(join(root, 'overlap.txt'), long);
    const repeated = await ingestSource(
      { sourceKey: 'overlap', relativePath: 'overlap.txt', importRoot: root },
      {
        pool,
        embed,
        createProvider: () =>
          fakeProvider(async (passage) => {
            assert.ok(passage.includes(phrase));
            return [...note(phrase), ...note(phrase)];
          }),
      },
    );
    assert.equal(repeated.completedChunks, 2);
    assert.equal(
      repeated.noteCount,
      1,
      'One claim from one byte span repeated in overlapping chunks',
    );
    const refs = await snapshot(pool, repeated.sourceId);
    assert.equal(refs.length, 2);
    assert.equal(refs[0].note_id, refs[1].note_id);
    assert.notEqual(refs[0].chunk, refs[1].chunk);
    const sourceKey = 'four';
    const input = { sourceKey, relativePath: 'four.md', importRoot: root };
    const parts = [1, 2, 3, 4].map(
      (i) => '# Section ' + i + '\nAdvice ' + i + '.',
    );
    await writeFile(join(root, 'four.md'), parts.join('\n\n'));
    await verifyProcessLoss(pool, root, parts);
    const seen: string[] = [];
    const interrupt = fakeProvider(async (passage) => {
      seen.push(passage.trim());
      if (seen.length === 3)
        throw new LlmProviderError('providers_exhausted', 'Injected outage');
      return note(passage);
    });
    let id = '';
    await assert.rejects(
      ingestSource(input, { pool, embed, createProvider: () => interrupt }),
      (error) => {
        assert.ok(error instanceof IngestError && error.retryable);
        id = error.sourceId;
        return true;
      },
    );
    const partial = await snapshot(pool, id);
    assert.deepEqual(
      partial.map((r) => r.processing_state),
      ['complete', 'complete', 'pending', 'pending'],
    );
    assert.ok(partial.every((r) => r.brain_id === null));
    const resumed: string[] = [];
    const revision = async () =>
      BigInt(
        (
          await pool.query<{ revision: string }>(
            'SELECT revision FROM engram.library_state',
          )
        ).rows[0].revision,
      );
    const originalRevision = await revision();
    const runtime = {
      pool,
      embed,
      createProvider: () =>
        fakeProvider(async (p) => {
          resumed.push(p.trim());
          return note(p);
        }),
    };
    // Abort the last publication statement after the membership and source writes.
    await owner.query(
      'ALTER TABLE engram.library_state ADD CONSTRAINT fixture_publication_failure CHECK (revision < 0) NOT VALID',
    );
    await assert.rejects(ingestSource(input, runtime), IngestError);
    assert.equal(await revision(), originalRevision);
    assert.deepEqual(resumed, parts.slice(2));
    const unpublished = await snapshot(pool, id);
    assert.ok(
      unpublished.every(
        (r) =>
          r.processing_state === 'complete' &&
          r.note_id &&
          r.embedding &&
          !r.brain_id,
      ),
    );
    await owner.query(
      'ALTER TABLE engram.library_state DROP CONSTRAINT fixture_publication_failure',
    );
    const noWork = {
      pool,
      embed: async () => assert.fail('unexpected embedding'),
      createProvider: () => assert.fail('unexpected provider'),
    };
    const complete = await ingestSource(input, noWork);
    assert.equal(complete.status, 'complete');
    assert.equal(complete.completedChunks, 4);
    assert.equal(complete.noteCount, 4);
    assert.equal(complete.providerCalls, 0);
    const publishedRevision = await revision();
    assert.equal(publishedRevision, originalRevision + 1n);
    const published = await snapshot(pool, id);
    assert.ok(published.every((r) => r.brain_id && r.provider === 'fixture'));
    assert.deepEqual(
      published.slice(0, 2).map((r) => r.note_id),
      partial.slice(0, 2).map((r) => r.note_id),
    );
    assert.deepEqual(await ingestSource(input, noWork), {
      ...complete,
      reused: true,
    });
    assert.equal(await revision(), publishedRevision);
    await writeFile(join(root, 'second.txt'), 'Independent advice.');
    const second = await ingestSource(
      { ...input, sourceKey: 'second-file', relativePath: 'second.txt' },
      runtime,
    );
    assert.notEqual(second.sourceId, id);
    assert.equal(second.providerCalls, 2);
    assert.equal(second.noteCount, 1);
    assert.deepEqual(resumed, [...parts.slice(2), 'Independent advice.']);
    assert.deepEqual(await snapshot(pool, id), published);
    await writeFile(join(root, 'four.md'), 'Changed advice.');
    assert.notEqual((await ingestSource(input, runtime)).sourceId, id);
    await verifyConcurrentClaims(pool, root);
    await verifyReviewFlags(pool, owner, root);
    await verifyQuoteRetry(pool, owner, root);
    await verifyClaimFailure(pool, owner, root);
    // Fail a vector insert after the note and provenance insertions.
    const before = await pool.query('SELECT count(*) FROM engram.memory_notes');
    await assert.rejects(
      ingestSource(
        { ...input, sourceKey: 'rollback' },
        { ...runtime, embed: async () => [1, 0] },
      ),
      IngestError,
    );
    assert.deepEqual(
      (await pool.query('SELECT count(*) FROM engram.memory_notes')).rows,
      before.rows,
    );
    const recovered = await ingestSource(
      { ...input, sourceKey: 'rollback' },
      runtime,
    );
    assert.equal(recovered.noteCount, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function verifyClaimFailure(pool: Pool, owner: Client, root: string) {
  const input = {
    importRoot: root,
    relativePath: 'second.txt',
    sourceKey: 'failed-release',
  };
  const runtime = {
    pool,
    embed,
    createProvider: () =>
      fakeProvider(async () => {
        throw new LlmProviderError('auth', 'Fixture authentication rejected.');
      }),
  };
  await owner.query(`
    CREATE FUNCTION engram.fixture_reject_release() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'Fixture release failed'; END; $$;
    CREATE TRIGGER fixture_reject_release BEFORE UPDATE ON engram.chunks FOR EACH ROW
    WHEN (OLD.claim_token IS NOT NULL AND NEW.processing_state = 'pending')
    EXECUTE FUNCTION engram.fixture_reject_release();
  `);
  let sourceId = '';
  try {
    await assert.rejects(ingestSource(input, runtime), (error: unknown) => {
      assert.ok(error instanceof IngestError);
      assert.equal(error.retryable, false);
      assert.equal(error.message, 'Fixture authentication rejected.');
      sourceId = error.sourceId;
      return true;
    });
  } finally {
    await owner.query(
      'DROP TRIGGER fixture_reject_release ON engram.chunks; DROP FUNCTION engram.fixture_reject_release()',
    );
  }
  await owner.query(
    `UPDATE engram.chunks SET claim_expires_at = clock_timestamp() - interval '1 second',
      fingerprint_sha256 = decode(repeat('ab', 32), 'hex') WHERE source_id=$1`,
    [sourceId],
  );
  await assert.rejects(
    ingestSource(input, {
      ...runtime,
      createProvider: () => assert.fail('unexpected provider'),
    }),
    (error: unknown) => {
      assert.ok(error instanceof IngestError);
      assert.equal(error.retryable, false);
      assert.match(
        error.message,
        /Restore the original file and chunking version/,
      );
      return true;
    },
  );
}
// Terminate the worker at the third provider call, bypassing ingest's catch/finally.
// Only disposable loopback fixture credentials cross this thread boundary.
if (!isMainThread && workerData?.kind === 'crash-import') {
  const db = new pg.Pool(workerData.connection);
  let calls = 0;
  try {
    await ingestSource(workerData.input, {
      pool: db,
      embed,
      createProvider: () =>
        fakeProvider(async (passage) => {
          if (++calls === 3) {
            parentPort!.postMessage('third chunk claimed');
            await new Promise<void>(() => {});
          }
          return note(passage);
        }),
    });
  } finally {
    await db.end();
  }
}

async function verifyProcessLoss(pool: Pool, root: string, parts: string[]) {
  const input = {
    sourceKey: 'crash',
    relativePath: 'four.md',
    importRoot: root,
  };
  const { host, port, user, password, database } = pool.options;
  const worker = new Worker(new URL(import.meta.url), {
    workerData: {
      kind: 'crash-import',
      input,
      connection: { host, port, user, password, database, ssl: false },
    },
  });
  try {
    assert.deepEqual(await once(worker, 'message'), ['third chunk claimed']);
  } finally {
    await worker.terminate();
  }
  const {
    rows: [{ id }],
  } = await pool.query(
    "SELECT id FROM engram.sources WHERE source_key='crash'",
  );
  const interrupted = await snapshot(pool, id);
  assert.deepEqual(
    interrupted.map((row) => row.processing_state),
    ['complete', 'complete', 'processing', 'pending'],
  );
  assert.ok(interrupted.every((row) => !row.brain_id));
  const calls: string[] = [];
  const runtime = {
    pool,
    embed,
    createProvider: () =>
      fakeProvider(async (p) => {
        calls.push(p.trim());
        return note(p);
      }),
  };
  assert.equal((await ingestSource(input, runtime)).status, 'processing');
  // Move only the abandoned fixture lease past its deadline instead of sleeping five minutes.
  await pool.query(
    "UPDATE engram.chunks SET claim_expires_at=now()-interval '1 second' WHERE source_id=$1 AND claim_token IS NOT NULL",
    [id],
  );
  const result = await ingestSource(input, runtime);
  assert.equal(result.status, 'complete');
  assert.equal(result.noteCount, 4);
  assert.deepEqual(calls, parts.slice(2));
  const published = await snapshot(pool, id);
  assert.ok(published.every((row) => row.brain_id && row.embedding));
  assert.deepEqual(
    published.slice(0, 2).map((row) => row.note_id),
    interrupted.slice(0, 2).map((row) => row.note_id),
  );
}

async function verifyConcurrentClaims(pool: Pool, root: string) {
  const input = {
    sourceKey: 'race',
    relativePath: 'second.txt',
    importRoot: root,
  };
  let entered!: () => void, unblock!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const pause = new Promise<void>((resolve) => {
    unblock = resolve;
  });
  let tick: (() => void) | undefined;
  const actualSetInterval = globalThis.setInterval;
  const interval = mock.method(
    globalThis,
    'setInterval',
    (callback: () => void, milliseconds: number) => {
      if (milliseconds === 30_000) tick = callback;
      return actualSetInterval(callback, milliseconds);
    },
  );
  const first = ingestSource(input, {
    pool,
    embed,
    createProvider: () =>
      fakeProvider(async (p) => {
        entered();
        await pause;
        return note(p);
      }),
  });
  try {
    await Promise.race([
      started,
      first.then(() => assert.fail('missing provider call')),
    ]);
  } finally {
    interval.mock.restore();
  }
  let sourceId = '';
  const competitor = new pg.Pool(pool.options);
  try {
    const idle = await competitor.query(
      "SELECT pid FROM pg_stat_activity WHERE usename=current_user AND state='idle in transaction'",
    );
    assert.equal(
      idle.rowCount,
      0,
      'A provider call must not keep a transaction open.',
    );
    const {
      rows: [row],
    } = await competitor.query(
      `SELECT c.source_id,c.id,c.ordinal,c.claim_token AS token FROM engram.chunks c JOIN engram.sources s ON s.id=c.source_id WHERE s.source_key='race' FOR UPDATE OF c,s NOWAIT`,
    );
    sourceId = row.source_id;
    const busy = await ingestSource(input, {
      pool: competitor,
      embed,
      createProvider: () => assert.fail('duplicate generated concurrently'),
    });
    assert.equal(busy.status, 'processing');
    assert.equal(busy.providerCalls, 0);
    await competitor.query(
      "UPDATE engram.chunks SET claim_expires_at=clock_timestamp()+interval '20 seconds' WHERE id=$1",
      [row.id],
    );
    assert.ok(tick, 'The active import should schedule a heartbeat.');
    tick();
    let renewed = false;
    const deadline = performance.now() + 2000;
    while (!renewed && performance.now() < deadline) {
      const {
        rows: [lease],
      } = await competitor.query<{ renewed: boolean }>(
        "SELECT claim_expires_at > clock_timestamp()+interval '4 minutes' AS renewed FROM engram.chunks WHERE id=$1",
        [row.id],
      );
      renewed = lease.renewed;
      if (!renewed) await delay(20);
    }
    assert.ok(
      renewed,
      'The scheduled heartbeat should extend the lease during inference.',
    );
  } finally {
    unblock();
    await competitor.end();
  }
  assert.equal((await first).noteCount, 1);
  assert.equal((await snapshot(pool, sourceId)).length, 1);

  // Simulate a dead owner, reclaim its chunk, then attempt a late checkpoint.
  const abandoned = { ...input, sourceKey: 'abandoned' };
  let id = '';
  await assert.rejects(
    ingestSource(abandoned, {
      pool,
      embed,
      createProvider: () =>
        fakeProvider(async () => {
          throw Error('offline');
        }),
    }),
    (e) => {
      assert.ok(e instanceof IngestError);
      id = e.sourceId;
      return true;
    },
  );
  const old = await claimNextChunk(pool, id);
  assert.ok(old);
  await pool.query(
    "UPDATE engram.chunks SET claim_expires_at=now()-interval '1 second' WHERE id=$1",
    [old.id],
  );
  assert.equal(await renewChunkClaim(pool, old), false);
  const replacement = await claimNextChunk(pool, id);
  assert.ok(replacement);
  assert.notEqual(old.token, replacement.token);
  await assert.rejects(
    checkpointChunk(pool, id, old, { notes: [], flags: [] }),
    /expired/,
  );
  await releaseChunkClaim(pool, old);
  assert.ok(await renewChunkClaim(pool, replacement));
  await releaseChunkClaim(pool, replacement);
}
async function verifyReviewFlags(pool: Pool, owner: Client, root: string) {
  const cases = [
    {
      key: 'mixed',
      answer: [...note('Independent advice.'), {}],
      notes: 1,
      flags: 1,
    },
    {
      key: 'multiple-drops',
      answer: [...note('Independent advice.'), {}, {}],
      notes: 1,
      flags: 2,
    },
    { key: 'empty', answer: [], notes: 0, flags: 0 },
    { key: 'invalid', answer: [{}], notes: 0, flags: 1 },
    { key: 'rewrite', answer: note('Independent advice.'), notes: 0, flags: 1 },
  ];
  for (const c of cases) {
    const result = await ingestSource(
      { sourceKey: c.key, relativePath: 'second.txt', importRoot: root },
      {
        pool,
        embed:
          c.key === 'rewrite'
            ? async () => {
                throw new EmbeddingLengthError(257);
              }
            : embed,
        createProvider: () => fakeProvider(async () => c.answer),
      },
    );
    assert.equal(result.status, 'complete');
    assert.equal(result.noteCount, c.notes);
    assert.equal(result.flaggedChunks, c.flags ? 1 : 0);
    const replay = await ingestSource(
      { sourceKey: c.key, relativePath: 'second.txt', importRoot: root },
      {
        pool,
        embed: async () => assert.fail('Unexpected replay embedding'),
        createProvider: () => assert.fail('Unexpected replay provider'),
      },
    );
    assert.equal(replay.flaggedChunks, 0);
    if (c.key === 'rewrite') assert.equal(result.providerCalls, 3);
    const flags = await owner.query(
      'SELECT reason FROM engram.chunk_reviews r JOIN engram.chunks c ON r.chunk_id=c.id WHERE source_id=$1',
      [result.sourceId],
    );
    assert.equal(flags.rowCount, c.flags);
  }
}

async function verifyQuoteRetry(pool: Pool, owner: Client, root: string) {
  const kept = 'Don’t ship 🚀 on Friday.';
  const missed = 'ग्राहक को ‘कल’ फ़ोन करें।';
  await writeFile(join(root, 'quotes.txt'), `${kept} ${missed}`);
  const firstAnswer = [
    {
      text: 'Never ship on Friday.',
      supportingQuote: "don't ship 🚀 on friday.",
    },
    { text: 'Call the customer tomorrow.', supportingQuote: 'Invented.' },
  ];
  const cases = [
    {
      key: 'quote-recovered',
      retry: async () => [
        { index: 0, supportingQuote: missed.replace(/[‘’]/gu, "'") },
      ],
      quotes: [kept, missed],
      dropped: {},
    },
    {
      key: 'quote-still-wrong',
      retry: async () => [{ index: 0, supportingQuote: 'Invented again.' }],
      quotes: [kept],
      dropped: { quote_not_found: 1 },
    },
    {
      key: 'quote-retry-outage',
      retry: async () => {
        throw new LlmProviderError('providers_exhausted', 'Injected outage');
      },
      quotes: [kept],
      dropped: { quote_not_found: 1 },
    },
  ];
  for (const c of cases) {
    let answers = 0;
    const input = {
      sourceKey: c.key,
      relativePath: 'quotes.txt',
      importRoot: root,
    };
    const result = await ingestSource(input, {
      pool,
      embed,
      createProvider: () =>
        fakeProvider(async () => (answers++ ? c.retry() : firstAnswer)),
    });
    assert.equal(answers, 2);
    assert.equal(result.status, 'complete');
    assert.equal(result.noteCount, c.quotes.length);
    assert.equal(result.keptNotes, c.quotes.length);
    assert.deepEqual(result.droppedNotes, c.dropped);
    const stored = await pool.query<{ start: string; end: string }>(
      `SELECT span_start_byte::text AS start,span_end_byte::text AS "end"
      FROM engram.note_provenance WHERE source_id=$1 ORDER BY span_start_byte`,
      [result.sourceId],
    );
    const bytes = await readFile(join(root, 'quotes.txt'));
    assert.deepEqual(
      stored.rows.map(({ start, end }) =>
        bytes.subarray(Number(start), Number(end)).toString('utf8'),
      ),
      c.quotes,
    );
    const flags = await owner.query<{ details: object }>(
      'SELECT details FROM engram.chunk_reviews r JOIN engram.chunks c ON r.chunk_id=c.id WHERE source_id=$1',
      [result.sourceId],
    );
    assert.deepEqual(
      flags.rows.map(({ details }) => details),
      c.quotes.length === 1 ? [{ index: 1 }] : [],
    );
    const replay = await ingestSource(input, {
      pool,
      embed: async () => assert.fail('Unexpected replay embedding'),
      createProvider: () => assert.fail('Unexpected replay provider'),
    });
    assert.equal(replay.reused, true);
    assert.equal(replay.noteCount, c.quotes.length);
  }
}

export async function verifyManualNotes(pool: Pool) {
  let calls = 0;
  const runtime = {
    pool,
    embed: async (text: string) => {
      calls++;
      const pieces = text.split(' ').length + 2;
      if (pieces > 256) throw new EmbeddingLengthError(pieces);
      return vector;
    },
  };
  const input = {
    requestId: 'manual-fixture',
    text: Array(254).fill('café').join(' '),
    sourceLabel: 'Author',
    locator: 'Journal',
  };
  const added = await addManualNote(input, runtime);
  const {
    rows: [stored],
  } = await pool.query(
    `SELECT s.display_label,n.creation_method,p.span_end_byte,m.brain_id,r.locator,b.name FROM engram.note_provenance p
    JOIN engram.sources s ON s.id=p.source_id JOIN engram.memory_notes n ON n.id=p.note_id JOIN engram.note_brain_memberships m USING(note_id)
    JOIN engram.brains b ON b.id=m.brain_id JOIN engram.manual_requests r USING(note_id) JOIN engram.embeddings e USING(note_id)
    WHERE p.note_id=$1 AND e.is_active AND s.ingest_state='published'`,
    [added.noteId],
  );
  assert.deepEqual(stored, {
    display_label: 'Author',
    creation_method: 'manual',
    span_end_byte: String(Buffer.byteLength(input.text)),
    brain_id: added.brainId,
    locator: 'Journal',
    name: 'Inbox',
  });
  assert.deepEqual(await addManualNote(input, runtime), added);
  await assert.rejects(
    addManualNote({ ...input, sourceLabel: 'Different' }, runtime),
    /different payload/,
  );
  assert.equal(calls, 1);
  const counts = async () =>
    (
      await pool.query(
        'SELECT (SELECT count(*) FROM engram.sources) AS sources,(SELECT count(*) FROM engram.memory_notes) AS notes,revision FROM engram.library_state',
      )
    ).rows;
  const before = await counts();
  await assert.rejects(
    addManualNote(
      { ...input, requestId: 'long', text: input.text + ' word' },
      runtime,
    ),
    EmbeddingLengthError,
  );
  assert.deepEqual(await counts(), before);
  const race = { ...input, requestId: 'race' };
  const [a, b] = await Promise.all([
    addManualNote(race, runtime),
    addManualNote(race, runtime),
  ]);
  assert.deepEqual(a, b);
}

export async function verifyLeaseExpiryWhileBlocked(pool: Pool, owner: Client) {
  const outcomes = [];
  for (const operation of ['checkpoint', 'renewal']) {
    const {
      rows: [source],
    } = await pool.query<{ id: string }>(
      `INSERT INTO engram.sources(source_key, display_label, content_sha256, original_token_count, tokenizer)
      VALUES ($1, 'Lock fixture', decode(repeat('ab', 32), 'hex'), 1, 'o200k_base') RETURNING id`,
      [operation],
    );
    await pool.query(
      `INSERT INTO engram.chunks(source_id, ordinal, start_byte, end_byte, token_count, fingerprint_sha256)
      VALUES ($1, 0, 0, 1, 1, decode(repeat('cd', 32), 'hex'))`,
      [source.id],
    );
    const claim = await claimNextChunk(pool, source.id);
    assert.ok(claim);
    await pool.query(
      `UPDATE engram.chunks SET claim_expires_at = clock_timestamp() + interval '2 seconds' WHERE id = $1`,
      [claim.id],
    );
    await owner.query('BEGIN');
    const {
      rows: [locker],
    } = await owner.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    let result: Promise<boolean> | undefined;
    try {
      await owner.query(
        'SELECT id FROM engram.chunks WHERE id = $1 FOR UPDATE',
        [claim.id],
      );
      result =
        operation === 'renewal'
          ? renewChunkClaim(pool, claim)
          : checkpointChunk(pool, source.id, claim, {
              notes: [],
              flags: [],
            }).then(
              () => true,
              (error: unknown) => {
                assert.match(String(error), /claim expired/i);
                return false;
              },
            );
      void result.catch(() => {});
      const deadline = performance.now() + 1500;
      let blocked = false;
      while (!blocked && performance.now() < deadline) {
        const {
          rows: [state],
        } = await pool.query<{ blocked: boolean }>(
          `SELECT EXISTS (SELECT FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))) AS blocked`,
          [locker.pid],
        );
        blocked = state.blocked;
        if (!blocked) await delay(20);
      }
      assert.ok(blocked, `${operation} should wait before its lease expires`);
      await owner.query('SELECT pg_sleep(2)');
    } finally {
      await owner.query('ROLLBACK');
    }
    outcomes.push(await result);
  }
  assert.deepEqual(
    outcomes,
    [false, false],
    'expired checkpoint and renewal must both fail',
  );
  console.log(
    'Lease regression passed: blocked checkpoint and renewal expired.',
  );
}

export async function verifyVectorOutsideSearchPath(pool: Pool, owner: Client) {
  await owner.query('CREATE SCHEMA fixture_extensions');
  await owner.query(
    'GRANT USAGE ON SCHEMA fixture_extensions TO engram_app, engram_search',
  );
  await owner.query('ALTER EXTENSION vector SET SCHEMA fixture_extensions');
  try {
    const {
      rows: [types],
    } = await pool.query<{ visible: boolean }>(
      "SELECT to_regtype('vector') IS NOT NULL AS visible",
    );
    assert.equal(types.visible, false);
    const added = await addManualNote(
      {
        requestId: 'private-vector-schema',
        text: 'Synthetic note.',
        sourceLabel: 'Fixture author',
      },
      { pool, embed },
    );
    const stored = await pool.query(
      'SELECT 1 FROM engram.embeddings WHERE note_id=$1 AND is_active',
      [added.noteId],
    );
    assert.equal(stored.rowCount, 1);
    const result = await searchMemory(
      { query: 'Synthetic note.', brain_id: added.brainId, k: 20 },
      { pool, embed },
    );
    assert.ok(result.notes.some((n) => n.id === added.noteId));
  } finally {
    await owner.query('ALTER EXTENSION vector SET SCHEMA public');
  }
  console.log(
    'Vector regression passed: notes can be published with pgvector outside the search path.',
  );
}
