import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client, Pool } from 'pg';
import { addManualNote } from '../../packages/core/src/ingest.ts';
import { searchMemory } from '../../packages/core/src/search.ts';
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
  outside: string,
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
  const outsideFlag = await flag(left, outside);
  const resolved = await flag(right, outside);
  await owner.query(
    "UPDATE engram.contradictions SET status='resolved',resolution='Reviewed',resolved_at=now() WHERE id=$1",
    [resolved],
  );
  const result = await searchMemory(
    { query: 'cold email', brain_id: brain },
    { pool, embed: async () => vector(1, 0) },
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
      note.source_references[0].locator.end_byte,
      Buffer.byteLength(note.text),
    );
    assert.equal(
      note.source_references[0].locator.manual_locator,
      'Example section',
    );
  }
  const leftNote = result.notes.find((n) => n.id === left)!;
  assert.deepEqual(
    leftNote.open_contradictions.find((f) => f.id === outsideFlag),
    { id: outsideFlag },
  );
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
          embed: async () => (query === 'empty' ? vector(-1, 0) : vector(1, 0)),
        },
      ),
  );
  assert.deepEqual(metrics, {
    files: 1,
    total: 3,
    covered: 1,
    recallAt5: 0.5,
    emptyPassed: 1,
    emptyTotal: 1,
    all: 2 / 3,
    coveredRecall: 1,
  });
}

export async function verifyBrainScopedSearch(pool: Pool, owner: Client) {
  const run = (query: string, brain_id?: string, k?: number) =>
    searchMemory(
      { query, brain_id, k },
      { pool, embed: async () => vector(1, 0) },
    );
  const cold = await addBrain(owner, 'Marketing / Cold Email');
  const ops = await addBrain(owner, 'Operations');
  const empty = await addBrain(owner, 'Empty');
  assert.equal((await run('cold email')).brain, null);
  const cancels = await addBrain(owner, 'Opposing directions');
  await addFixtureNote(pool, owner, cancels, 'Positive axis.', 1, 0);
  await addFixtureNote(pool, owner, cancels, 'Negative axis.', -1, 0);
  assert.equal((await run('cold email')).brain, null);
  assert.equal((await run('cold email', cancels)).notes.length, 1);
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
  const result = await run('cold email');
  assert.equal(result.notes[0].source_references[0].locator.start_ms, 1000);
  assert.equal(result.notes[0].source_references[0].locator.end_ms, 2500);
  assert.equal(result.brain?.id, cold);
  assert.ok(
    Math.abs(result.route.centroid_similarity! - 0.9 / Math.hypot(0.9, 0.3)) <
      0.00001,
  );
  assert.deepEqual(
    result.notes.map((n) => n.id),
    [a.noteId, b.noteId],
  );
  assert.match(result.route.reason, /cold email.*Marketing \/ Cold Email/);
  for (const [i, n] of result.notes.entries()) {
    assert.equal(n.rank, i + 1);
    assert.equal(n.brain_id, cold);
    assert.equal(n.route_reason, result.route.reason);
    assert.ok(Math.abs(n.similarity - [1, 0.8][i]) < 0.00001);
    assert.ok(Math.abs(n.rerank_score - [1, 0.68][i]) < 0.00001);
    assert.notEqual(n.similarity, result.route.centroid_similarity);
  }
  const forced = await run('cold email', ops);
  assert.deepEqual(forced.notes, []);
  assert.match(forced.empty_reason!, /cutoff/);
  assert.equal(forced.brain?.id, ops);
  assert.ok(!('centroid_similarity' in forced.route));
  await verifySearchEvidence(
    pool,
    owner,
    cold,
    a.noteId,
    b.noteId,
    other.noteId,
  );
  await verifySyntheticEval(pool, a.sourceId);

  const tie = await addBrain(owner, 'Tie');
  await addFixtureNote(pool, owner, tie, 'First direction.', 1, 0);
  await addFixtureNote(pool, owner, tie, 'Second direction.', 0.8, 0.6);
  assert.equal((await run('cold email')).brain?.id, [cold, tie].sort()[0]);

  const window = await addBrain(owner, 'Candidate window');
  const top: string[] = [];
  for (let i = 0; i < 4; i++)
    top.push(
      (await addFixtureNote(pool, owner, window, 'Unrelated ' + i, 1, 0))
        .noteId,
    );
  const boosted = await addFixtureNote(
    pool,
    owner,
    window,
    'Cold email.',
    0.96,
    0.28,
  );
  assert.equal((await run('cold email', window, 1)).notes[0].id, top.sort()[0]);
  assert.equal(
    (await run('cold email', window, 2)).notes[0].id,
    boosted.noteId,
  );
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
  assert.equal(boundary.notes.length, 6);
  assert.ok(
    boundary.notes.every(
      (n) => n.brain_id === window && n.route_reason === boundary.route.reason,
    ),
  );
  assert.ok(!boundary.notes.some((n) => n.id === a.noteId));
  assert.ok(boundary.notes.some((n) => n.id === above.noteId));
  assert.ok(!boundary.notes.some((n) => n.id === below.noteId));

  await owner.query(
    "UPDATE engram.sources SET ingest_state='processing',published_at=NULL WHERE id=$1",
    [a.sourceId],
  );
  await owner.query(
    'INSERT INTO engram.note_provenance(note_id,source_id,chunk_id,span_start_byte,span_end_byte) VALUES ($1,$2,$3,0,1)',
    [b.noteId, a.sourceId, a.chunkId],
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
  assert.ok(
    remaining.notes[0].open_contradictions.every(
      (f) => !f.other_claim && !f.rationale,
    ),
  );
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
  console.log(
    'Brain-scoped retrieval, contradiction visibility and synthetic evaluation passed.',
  );
}
