import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Client, Pool } from 'pg';
import { evaluateQueries, loadEvalCoverageSources } from '../../eval/run.ts';
import {
  addManualNote,
  correctSource,
  getBrain,
  getSourceHistory,
  ingestSource,
  IngestError,
  listBrains,
  retireSource,
  searchMemory,
  type IngestRuntime,
} from '../../packages/core/src/index.ts';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import { LlmProviderError } from '../../packages/core/src/provider.ts';
import { fixtureProvider } from '../../packages/mcp/test/stdio-server.ts';
import { formatCorrectError } from '../source-correct.mts';

const vector = (x: number, y: number) => [x, y, ...Array<number>(382).fill(0)];

async function revision(pool: Pool) {
  const {
    rows: [row],
  } = await pool.query<{ revision: string }>(
    'SELECT revision FROM engram.library_state',
  );
  return BigInt(row.revision);
}

async function verifyRetirementSnapshot<T>(
  pool: Pool,
  search: () => Promise<T>,
  afterEvidence: () => Promise<unknown>,
) {
  let paused = false;
  pool.once('acquire', (client: Client) => {
    const original = Object.getOwnPropertyDescriptor(client, 'query');
    client.query = new Proxy(client.query, {
      apply(target, _, args) {
        const result = Reflect.apply(target, client, args);
        if (
          typeof args[0] !== 'string' ||
          !args[0].includes('AS open_contradictions FROM refs')
        )
          return result;
        return Promise.resolve(result).then(async (rows) => {
          paused = true;
          await afterEvidence();
          return rows;
        });
      },
    });
    const restore = (_error: Error | null, released: Client) => {
      if (released !== client) return;
      if (original) Object.defineProperty(client, 'query', original);
      else Reflect.deleteProperty(client, 'query');
      pool.off('release', restore);
    };
    pool.on('release', restore);
  });
  const result = await search();
  assert.ok(
    paused,
    'the lifecycle change committed after reading evidence and before token proof',
  );
  return result;
}

async function verifySourceRetirement(
  pool: Pool,
  owner: Client,
  root: string,
  runtime: IngestRuntime,
) {
  const {
    rows: [inbox],
  } = await owner.query<{ id: string }>(
    "SELECT id FROM engram.brains WHERE name='Inbox'",
  );
  const {
    rows: [other],
  } = await owner.query<{ id: string }>(
    "INSERT INTO engram.brains(name) VALUES ('Retirement comparison') RETURNING id",
  );
  const sourceText =
    '# First\nFirst original claim.\n\n# Second\nSecond original claim.';
  await writeFile(join(root, 'retire.md'), sourceText);
  const original = await ingestSource(
    { sourceKey: 'retirement', relativePath: 'retire.md', importRoot: root },
    runtime,
  );
  assert.equal(original.noteCount, 2);
  const kept = await addManualNote(
    {
      requestId: randomUUID(),
      text: 'Keep this independently supported claim.',
      sourceLabel: 'Fixture',
    },
    { ...runtime, embed: async () => vector(0.6, 0.8) },
  );
  const otherNote = await addManualNote(
    {
      requestId: randomUUID(),
      text: 'Compare another brain.',
      sourceLabel: 'Fixture',
    },
    { ...runtime, embed: async () => vector(0.8, 0.6) },
  );
  await owner.query(
    'UPDATE engram.note_brain_memberships SET brain_id=$1 WHERE note_id=$2',
    [other.id, otherNote.noteId],
  );
  const history = await getSourceHistory(
    { sourceId: original.sourceId },
    runtime,
  );
  const originalNoteIds = history.notes.map(({ noteId }) => noteId);
  await owner.query(
    "INSERT INTO engram.contradictions(left_note_id,right_note_id,rationale) VALUES ($1,$2,'Fixture disagreement')",
    [originalNoteIds[0], kept.noteId].sort(),
  );
  const stored = async () =>
    (
      await owner.query(
        `SELECT s.id, c.id AS chunk, p.note_id, e.created_at AS embedding, m.brain_id
     FROM engram.sources s JOIN engram.chunks c ON c.source_id=s.id
     JOIN engram.note_provenance p ON p.chunk_id=c.id
     JOIN engram.embeddings e USING(note_id) JOIN engram.note_brain_memberships m USING(note_id)
     WHERE s.id=$1 ORDER BY c.id,p.note_id`,
        [original.sourceId],
      )
    ).rows;
  const beforeRows = await stored();
  assert.equal(beforeRows.length, 2);
  const search = (brain_id?: string) =>
    searchMemory({ query: 'original claim', brain_id, k: 20 }, runtime);
  const automaticBefore = await search();
  assert.equal(automaticBefore.brain, null);
  assert.ok(automaticBefore.notes.some((n) => n.brain_id === other.id));
  const before = await search(inbox.id);
  assert.equal(before.notes.length, 3);
  assert.ok(
    before.notes.find((n) => n.id === kept.noteId)?.open_contradictions[0]
      .other_claim,
  );
  const input = {
    sourceId: original.sourceId,
    reason: 'Replaced outdated guidance',
  };
  const initialRevision = await revision(pool);
  const inFlight = await verifyRetirementSnapshot(
    pool,
    () => search(inbox.id),
    () => retireSource(input, runtime),
  );
  assert.deepEqual(inFlight.notes, before.notes);
  assert.deepEqual(inFlight.proof, before.proof);
  const after = await search(inbox.id);
  assert.deepEqual(
    after.notes.map((n) => n.id),
    [kept.noteId],
  );
  assert.deepEqual(
    after.notes[0].source_references.map((r) => r.source_id),
    [kept.sourceId],
  );
  assert.deepEqual(after.notes[0].open_contradictions, []);
  for (const key of [
    'whole_library_baseline',
    'searched_brain_baseline',
  ] as const)
    assert.equal(
      before.proof[key]!.tokens - after.proof[key]!.tokens,
      countTokens(sourceText),
    );
  const automaticAfter = await search();
  assert.equal(automaticAfter.brain, null);
  assert.ok(automaticAfter.notes.some((n) => n.brain_id === other.id));
  assert.deepEqual(
    (await getBrain({ brain_id: inbox.id }, runtime)).notes.map((n) => n.id),
    [kept.noteId],
  );
  const summaries = await listBrains({}, runtime);
  assert.equal(
    summaries.brains.find((b) => b.id === inbox.id)?.searchable_note_count,
    1,
  );
  const oldLog = await owner.query(
    'SELECT whole_library_tokens::text,searched_brain_tokens::text FROM engram.retrieval_logs WHERE id=$1',
    [inFlight.search_id],
  );
  assert.deepEqual(oldLog.rows, [
    {
      whole_library_tokens: String(before.proof.whole_library_baseline.tokens),
      searched_brain_tokens: String(
        before.proof.searched_brain_baseline!.tokens,
      ),
    },
  ]);
  const event = await retireSource(input, runtime);
  assert.deepEqual(await retireSource(input, runtime), event);
  assert.equal(await revision(pool), initialRevision + 1n);
  const retired = await getSourceHistory(
    { sourceId: original.sourceId },
    runtime,
  );
  assert.equal(retired.reason, input.reason);
  assert.deepEqual(retired.retiredAt, event.retiredAt);
  assert.ok(event.retiredAt.getTime() > 0);
  assert.deepEqual(retired.notes, history.notes);
  assert.deepEqual(await stored(), beforeRows);
  await assert.rejects(
    retireSource({ ...input, reason: 'Different reason' }, runtime),
    /different retirement reason/,
  );
  await retireSource(
    { sourceId: otherNote.sourceId, reason: 'Empty comparison brain' },
    runtime,
  );
  assert.ok((await search()).notes.every((n) => n.brain_id === inbox.id));
  await retireSource(
    { sourceId: kept.sourceId, reason: 'Finish fixture' },
    runtime,
  );
}

async function verifyCorrectionRollback(
  pool: Pool,
  owner: Client,
  runtime: IngestRuntime,
  input: Parameters<typeof correctSource>[0],
  search: () => ReturnType<typeof searchMemory>,
) {
  const initial = await revision(pool);
  let stagedId = '';
  await owner.query(
    'ALTER TABLE engram.library_state ADD CONSTRAINT correction_failure CHECK (revision < 0) NOT VALID',
  );
  try {
    await assert.rejects(correctSource(input, runtime), (error) => {
      assert.ok(error instanceof IngestError && error.retryable);
      stagedId = error.sourceId;
      return true;
    });
  } finally {
    await owner.query(
      'ALTER TABLE engram.library_state DROP CONSTRAINT correction_failure',
    );
  }
  assert.equal(await revision(pool), initial);
  assert.equal(
    (await getSourceHistory({ sourceId: input.previousSourceId }, runtime))
      .retiredAt,
    null,
  );
  const staged = await getSourceHistory({ sourceId: stagedId }, runtime);
  assert.equal(staged.status, 'processing');
  assert.equal(staged.notes.length, 1);
  assert.deepEqual(
    (await search()).notes.map((n) => n.source_references[0].source_id),
    [input.previousSourceId],
  );
  await assert.rejects(
    ingestSource(input, runtime),
    /different import operation/,
  );
  return stagedId;
}

async function verifyAtomicCorrection(
  pool: Pool,
  owner: Client,
  root: string,
  runtime: IngestRuntime,
) {
  const initial = {
    sourceKey: 'correction',
    relativePath: 'original.txt',
    importRoot: root,
  };
  const oldText = 'Use the first address.';
  const newText = 'Use the updated address with the full postal code.';
  await writeFile(join(root, initial.relativePath), oldText);
  await writeFile(join(root, 'updated.txt'), newText);
  const predecessor = await ingestSource(initial, runtime);
  const input = {
    ...initial,
    relativePath: 'updated.txt',
    previousSourceId: predecessor.sourceId,
    reason: 'Address changed',
  };
  const search = () => searchMemory({ query: 'address', k: 20 }, runtime);
  const before = await search();
  const stagedId = await verifyCorrectionRollback(
    pool,
    owner,
    runtime,
    input,
    search,
  );
  const noInference = {
    ...runtime,
    embed: async () => assert.fail('completed checkpoint must not embed again'),
    createProvider: () =>
      assert.fail('completed checkpoint must not distil again'),
  };
  const initialRevision = await revision(pool);
  let result: Awaited<ReturnType<typeof correctSource>> | undefined;
  const during = await verifyRetirementSnapshot(pool, search, async () => {
    result = await correctSource(input, noInference);
  });
  assert.deepEqual(during.notes, before.notes);
  assert.deepEqual(during.proof, before.proof);
  assert.ok(result, 'correction must finish within the in-flight search');
  assert.equal(result.sourceId, stagedId);
  assert.equal(result.providerCalls, 0);
  assert.equal(result.status, 'complete');
  assert.ok(result.retiredAt);
  assert.equal(await revision(pool), initialRevision + 1n);
  const after = await search();
  assert.deepEqual(
    after.notes.map((n) => n.text),
    [newText],
  );
  const [citation] = after.notes[0].source_references;
  assert.equal(citation.source_id, result.sourceId);
  assert.notEqual(
    citation.chunk_id,
    before.notes[0].source_references[0].chunk_id,
  );
  assert.equal(
    Buffer.from(newText)
      .subarray(citation.locator.start_byte, citation.locator.end_byte)
      .toString(),
    newText,
  );
  for (const key of [
    'whole_library_baseline',
    'contributing_brains_baseline',
  ] as const) {
    assert.equal(during.proof[key]!.tokens, countTokens(oldText));
    assert.equal(after.proof[key]!.tokens, countTokens(newText));
  }
  const oldHistory = await getSourceHistory(
    { sourceId: predecessor.sourceId },
    runtime,
  );
  assert.equal(oldHistory.reason, input.reason);
  assert.deepEqual(oldHistory.retiredAt, result.retiredAt);
  assert.deepEqual(oldHistory.successorIds, [result.sourceId]);
  assert.deepEqual(
    oldHistory.notes.map((n) => n.text),
    [oldText],
  );
  const newHistory = await getSourceHistory(
    { sourceId: result.sourceId },
    runtime,
  );
  assert.equal(newHistory.previousSourceId, predecessor.sourceId);
  assert.deepEqual(await correctSource(input, noInference), {
    ...result,
    reused: true,
  });
  assert.equal(await revision(pool), initialRevision + 1n);
}

async function verifyCorrectionEmbeddingRevision(
  pool: Pool,
  owner: Client,
  root: string,
  runtime: IngestRuntime,
) {
  const original = {
    sourceKey: 'revision-correction',
    relativePath: 'revision-original.txt',
    importRoot: root,
  };
  await writeFile(join(root, original.relativePath), 'Keep the original code.');
  await writeFile(
    join(root, 'revision-updated.txt'),
    'Use the corrected code.',
  );
  const predecessor = await ingestSource(original, runtime);
  const input = {
    ...original,
    relativePath: 'revision-updated.txt',
    previousSourceId: predecessor.sourceId,
    reason: 'Code changed',
  };
  const search = () => searchMemory({ query: 'code', k: 20 }, runtime);
  const before = await search();
  const stagedId = await verifyCorrectionRollback(
    pool,
    owner,
    runtime,
    input,
    search,
  );
  const previousVector = JSON.stringify(vector(0.6, 0.8));
  const oldRevision = 'synthetic-previous-revision';
  await owner.query(
    `UPDATE engram.embeddings SET is_active=false WHERE note_id IN
     (SELECT note_id FROM engram.note_provenance WHERE source_id=$1)`,
    [stagedId],
  );
  await owner.query(
    `INSERT INTO engram.embeddings(note_id,model_id,model_revision,pooling,embedding)
     SELECT e.note_id,e.model_id,$2,e.pooling,$3::vector FROM engram.embeddings e
     JOIN engram.note_provenance p USING (note_id) WHERE p.source_id=$1`,
    [stagedId, oldRevision, previousVector],
  );
  const initial = await revision(pool);
  const noInference = {
    ...runtime,
    embed: async () => assert.fail('completed checkpoint must not embed again'),
    createProvider: () =>
      assert.fail('completed checkpoint must not distil again'),
  };
  await assert.rejects(
    correctSource(input, noInference),
    (error) => {
      assert.ok(error instanceof IngestError && error.retryable);
      assert.equal(error.sourceId, stagedId);
      assert.match(error.message, /embedding configuration/i);
      assert.doesNotMatch(error.message, /0\.6|0\.8/);
      assert.equal(
        formatCorrectError(error),
        `Staged source ${stagedId}. The replacement needs an active embedding matching the search configuration before a retry can succeed.`,
      );
      return true;
    },
    'A resumed correction with an old active vector must reject publication',
  );
  assert.equal(await revision(pool), initial);
  assert.equal(
    (await getSourceHistory({ sourceId: stagedId }, runtime)).status,
    'processing',
  );
  assert.equal(
    (await getSourceHistory({ sourceId: predecessor.sourceId }, runtime))
      .retiredAt,
    null,
  );
  assert.deepEqual((await search()).notes, before.notes);
  const { proof } = await search();
  assert.deepEqual(
    proof.whole_library_baseline,
    before.proof.whole_library_baseline,
  );
  assert.deepEqual(
    proof.contributing_brains_baseline,
    before.proof.contributing_brains_baseline,
  );

  await owner.query(
    `UPDATE engram.embeddings SET is_active=false WHERE model_revision=$2 AND note_id IN
     (SELECT note_id FROM engram.note_provenance WHERE source_id=$1)`,
    [stagedId, oldRevision],
  );
  await owner.query(
    `UPDATE engram.embeddings SET is_active=true WHERE model_revision<>$2 AND note_id IN
     (SELECT note_id FROM engram.note_provenance WHERE source_id=$1)`,
    [stagedId, oldRevision],
  );
  const published = await correctSource(input, noInference);
  assert.equal(published.sourceId, stagedId);
  assert.equal(published.status, 'complete');
  assert.ok(published.retiredAt);
  assert.equal(await revision(pool), initial + 1n);
  assert.deepEqual(
    (await search()).notes.map((note) => note.text),
    ['Use the corrected code.'],
  );
  assert.equal((await correctSource(input, noInference)).reused, true);
  assert.equal(await revision(pool), initial + 1n);
  await retireSource({ sourceId: stagedId, reason: 'Finish fixture' }, runtime);
}

async function verifyCorrectionDistillation(
  root: string,
  runtime: IngestRuntime,
) {
  for (const empty of [false, true]) {
    const initial = {
      sourceKey: empty ? 'valid-empty-correction' : 'invalid-correction',
      relativePath: 'distillation-original.txt',
      importRoot: root,
    };
    await writeFile(
      join(root, initial.relativePath),
      'Searchable predecessor.',
    );
    await writeFile(
      join(root, 'distillation-replacement.md'),
      '# First\nFirst replacement claim.\n\n# Second\nSecond replacement claim.',
    );
    const old = await ingestSource(initial, runtime);
    const input = {
      ...initial,
      relativePath: 'distillation-replacement.md',
      previousSourceId: old.sourceId,
      reason: 'Replace fixture',
    };
    const search = () => searchMemory({ query: 'replacement', k: 20 }, runtime);
    const before = await search();
    const checkStaged = async (firstPass: boolean) => {
      let sourceId = '';
      await assert.rejects(
        correctSource(input, {
          ...runtime,
          createProvider: () => {
            const provider = fixtureProvider();
            return {
              ...provider,
              async generate(request) {
                if (empty)
                  return {
                    value: request.validate([]),
                    provider: 'synthetic',
                    model: 'fixture',
                  };
                if (
                  firstPass ||
                  request.messages[1].content.includes(
                    'Second replacement claim.',
                  )
                )
                  throw new LlmProviderError(
                    'providers_exhausted',
                    'Synthetic invalid response budget exhausted',
                    true,
                  );
                return provider.generate(request);
              },
            };
          },
        }),
        (error) => {
          assert.ok(error instanceof IngestError);
          assert.equal(error.retryable, !empty);
          sourceId = error.sourceId;
          return true;
        },
        empty
          ? 'a valid empty replacement cannot publish'
          : 'invalid correction distillation must fail before publication',
      );
      const history = await getSourceHistory({ sourceId }, runtime);
      assert.equal(history.status, 'processing');
      assert.equal(history.notes.length, !empty && !firstPass ? 1 : 0);
      assert.equal(
        (await getSourceHistory({ sourceId: old.sourceId }, runtime)).retiredAt,
        null,
      );
      const after = await search();
      assert.deepEqual(after.notes, before.notes);
      assert.deepEqual(after.proof, before.proof);
      return sourceId;
    };
    const stagedId = await checkStaged(true);
    if (!empty) {
      assert.equal(await checkStaged(false), stagedId);
      const corrected = await correctSource(input, runtime);
      assert.equal(corrected.sourceId, stagedId);
      assert.equal(corrected.noteCount, 2);
      assert.equal(corrected.providerCalls, 1);
      const notes = (await search()).notes;
      assert.ok(
        !notes.some((n) =>
          n.source_references.some((ref) => ref.source_id === old.sourceId),
        ),
      );
      assert.equal(
        notes.filter((n) =>
          n.source_references.some((ref) => ref.source_id === stagedId),
        ).length,
        2,
      );
    }
  }
}

async function verifyLifecycleConflicts(
  pool: Pool,
  root: string,
  runtime: IngestRuntime,
) {
  const initial = {
    sourceKey: 'race',
    relativePath: 'race.txt',
    importRoot: root,
  };
  await writeFile(join(root, initial.relativePath), 'Original race fixture.');
  const original = await ingestSource(initial, runtime);
  const input = {
    ...initial,
    previousSourceId: original.sourceId,
    reason: 'Replace fixture',
  };
  await assert.rejects(
    retireSource({ sourceId: randomUUID(), reason: 'Unknown' }, runtime),
    /published source/,
  );
  await assert.rejects(
    retireSource({ sourceId: original.sourceId, reason: '  ' }, runtime),
    /reason/,
  );
  await assert.rejects(correctSource(input, runtime), /different content/);
  await assert.rejects(
    correctSource({ ...input, sourceKey: 'different' }, runtime),
    /same key/,
  );
  await writeFile(join(root, 'race-a.txt'), 'First competing replacement.');
  await writeFile(join(root, 'race-b.txt'), 'Second competing replacement.');
  let releaseBoth!: () => void;
  const bothStaged = new Promise<void>((resolve) => {
    releaseBoth = resolve;
  });
  let arrived = 0;
  const racing = {
    ...runtime,
    embed: async () => {
      if (++arrived === 2) releaseBoth();
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          bothStaged,
          new Promise<never>((_, reject) => {
            timeout = setTimeout(
              () =>
                reject(
                  new Error(
                    'Both corrections must reach the embedding barrier.',
                  ),
                ),
              10_000,
            );
          }),
        ]);
      } finally {
        clearTimeout(timeout);
      }
      return vector(1, 0);
    },
  };
  const before = await revision(pool);
  const results = await Promise.allSettled(
    ['race-a.txt', 'race-b.txt'].map((relativePath) =>
      correctSource({ ...input, relativePath }, racing),
    ),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(
    results.some(
      (r) =>
        r.status === 'rejected' && /already retired/.test(String(r.reason)),
    ),
  );
  const history = await getSourceHistory(
    { sourceId: original.sourceId },
    runtime,
  );
  assert.equal(history.successorIds.length, 1);
  assert.equal(await revision(pool), before + 1n);
}

async function verifyEarlyRetiredPredecessorGuards(
  root: string,
  runtime: IngestRuntime,
) {
  const input = {
    sourceKey: 'retired-before-staging',
    relativePath: 'retired-original.txt',
    importRoot: root,
  };
  await writeFile(join(root, input.relativePath), 'Original guard fixture.');
  await writeFile(join(root, 'staged.txt'), 'Previously staged replacement.');
  await writeFile(join(root, 'unstaged.txt'), 'Fresh replacement.');
  const old = await ingestSource(input, runtime);
  const staged = {
    ...input,
    relativePath: 'staged.txt',
    previousSourceId: old.sourceId,
    reason: 'Synthetic retirement',
  };
  const fresh = { ...staged, relativePath: 'unstaged.txt' };
  await assert.rejects(
    correctSource(staged, {
      ...runtime,
      createProvider: () => {
        throw new Error('Interrupt staged correction');
      },
    }),
    (error) => error instanceof IngestError && error.retryable,
  );
  await retireSource(
    { sourceId: old.sourceId, reason: staged.reason },
    runtime,
  );

  const checks = await Promise.allSettled(
    [fresh, staged].map(async (correction) => {
      let inferenceStarted = false;
      await assert.rejects(
        correctSource(correction, {
          ...runtime,
          createProvider: () => {
            inferenceStarted = true;
            return fixtureProvider();
          },
        }),
        /already retired/,
      );
      assert.equal(
        inferenceStarted,
        false,
        `${correction.relativePath} must be rejected before inference`,
      );
    }),
  );
  const errors = checks.flatMap((result) =>
    result.status === 'rejected' ? [result.reason] : [],
  );
  if (errors.length)
    throw new AggregateError(
      errors,
      'Early retired-predecessor guard checks failed',
    );
  const persisted = await runtime.pool.query(
    'SELECT 1 FROM engram.sources WHERE previous_source_id=$1',
    [old.sourceId],
  );
  assert.equal(
    persisted.rowCount,
    1,
    'Only the previously staged correction has a source row',
  );
}

async function verifyEvalCoverageAfterRetirement(
  root: string,
  runtime: IngestRuntime,
) {
  const retiredText = 'Fixture with retired support.';
  const activeText = 'Fixture with active support.';
  const hashes = new Map<string, string>();
  for (const [fileId, text] of [
    ['file-01', retiredText],
    ['file-02', activeText],
  ]) {
    const relativePath = `${fileId}.txt`;
    await writeFile(join(root, relativePath), text);
    const source = await ingestSource(
      { sourceKey: `coverage-${fileId}`, relativePath, importRoot: root },
      runtime,
    );
    hashes.set(createHash('sha256').update(text).digest('hex'), fileId);
    if (fileId === 'file-01')
      await retireSource(
        { sourceId: source.sourceId, reason: 'Coverage fixture' },
        runtime,
      );
  }
  const sources = await loadEvalCoverageSources(runtime.pool, hashes);
  const metrics = await evaluateQueries(
    [
      {
        query: retiredText,
        expected: [{ fact: retiredText, sources: ['file-01'] }],
      },
      {
        query: activeText,
        expected: [{ fact: activeText, sources: ['file-02'] }],
      },
    ],
    sources,
    (query) => searchMemory({ query, k: 20 }, runtime),
  );
  assert.equal(
    metrics.covered,
    1,
    'A retired frozen file must not cover a query',
  );
  assert.equal(metrics.files, 1);
}

async function verifyRetirementPrivileges(pool: Pool) {
  for (const sql of [
    "UPDATE engram.source_retirements SET reason='changed'",
    'DELETE FROM engram.source_retirements',
    "INSERT INTO engram.source_retirements(source_id,reason,retired_at) VALUES (gen_random_uuid(),'fixture',now())",
    'UPDATE engram.sources SET previous_source_id=NULL',
  ])
    await assert.rejects(pool.query(sql), { code: '42501' }, sql);
  const db = await pool.connect();
  try {
    await db.query('SET ROLE engram_search');
    assert.ok(
      (await db.query('SELECT source_id FROM engram.source_retirements'))
        .rowCount,
    );
    for (const sql of [
      'SELECT retired_at,reason FROM engram.source_retirements',
      "INSERT INTO engram.source_retirements(source_id,reason) VALUES (gen_random_uuid(),'fixture')",
      'UPDATE engram.library_state SET revision=revision+1',
    ])
      await assert.rejects(db.query(sql), { code: '42501' }, sql);
  } finally {
    await db.query('RESET ROLE');
    db.release();
  }
}

export async function verifySourceLifecycle(pool: Pool, owner: Client) {
  const root = await mkdtemp(
    fileURLToPath(new URL('../../.cache/retirement-', import.meta.url)),
  );
  const runtime = {
    pool,
    embed: async () => vector(1, 0),
    createProvider: fixtureProvider,
  };
  try {
    await verifySourceRetirement(pool, owner, root, runtime);
    await verifyCorrectionEmbeddingRevision(pool, owner, root, runtime);
    await verifyAtomicCorrection(pool, owner, root, runtime);
    await verifyCorrectionDistillation(root, runtime);
    await verifyLifecycleConflicts(pool, root, runtime);
    await verifyEarlyRetiredPredecessorGuards(root, runtime);
    await verifyEvalCoverageAfterRetirement(root, runtime);
    await verifyRetirementPrivileges(pool);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  console.log(
    'Source lifecycle checks passed: retirement, history, global membership, token proof, snapshots, rollback, retry, races and grants.',
  );
}
