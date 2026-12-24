import assert from 'node:assert/strict';
import type { Client, Pool } from 'pg';
import { embeddingModel } from '../../packages/core/src/embed.node.ts';
import { searchMemory } from '../../packages/core/src/search.ts';
import { fetchCandidates } from '../../packages/core/src/search-store.ts';
const id = (n: number) =>
  '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const vector = (x: number, y: number) => [x, y, ...Array<number>(382).fill(0)];

export async function benchmarkLibrary(pool: Pool, owner: Client) {
  // Brain 1 has 100 high-cosine distractors. Brain 2 has the keyword winner
  // and 99 lower-similarity notes. All IDs and tie breaks are deterministic.
  const rows = Array.from({ length: 2000 }, (_, index) => {
    const i = index + 1;
    const cosine =
      i <= 100 ? 0.97 : i === 101 ? 0.96 : i % 10 === 0 ? 0.88 : 0.2;
    return {
      source_id: id(10000 + i),
      chunk_id: id(20000 + i),
      note_id: id(30000 + i),
      brain_id: id(Math.ceil(i / 100)),
      content: i === 101 ? 'Orchid pump inspection.' : 'Service record.',
      embedding: JSON.stringify(vector(cosine, Math.sqrt(1 - cosine ** 2))),
    };
  });
  await owner.query('BEGIN');
  try {
    await owner.query(
      `CREATE TEMP TABLE fixture ON COMMIT DROP AS
SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(source_id uuid,chunk_id uuid,note_id uuid,brain_id uuid,content text,embedding text)`,
      [JSON.stringify(rows)],
    );
    await owner.query(`
INSERT INTO engram.brains(id,name) SELECT DISTINCT brain_id,'Workshop '||brain_id FROM fixture;
INSERT INTO engram.sources(id,source_key,display_label,content_sha256,original_token_count,tokenizer,ingest_state,published_at)
SELECT source_id,'fixture-'||source_id,'Synthetic reference',decode(repeat('a0',32),'hex'),2000,'o200k_base','published',now() FROM fixture;
INSERT INTO engram.chunks(id,source_id,ordinal,start_byte,end_byte,token_count,fingerprint_sha256,processing_state)
SELECT chunk_id,source_id,0,0,24,10,decode(repeat('b0',32),'hex'),'complete' FROM fixture;
INSERT INTO engram.memory_notes(id,text,creation_method) SELECT note_id,content,'distilled' FROM fixture;
INSERT INTO engram.note_provenance SELECT note_id,source_id,chunk_id,0,19 FROM fixture;
INSERT INTO engram.note_brain_memberships SELECT note_id,brain_id FROM fixture;`);
    await owner.query(
      'INSERT INTO engram.embeddings(note_id,model_id,model_revision,pooling,embedding) SELECT note_id,$1,$2,$3,embedding::vector FROM fixture',
      [embeddingModel.id, embeddingModel.revision, embeddingModel.pooling],
    );
    await owner.query('COMMIT');
  } catch (error) {
    await owner.query('ROLLBACK');
    throw error;
  }
  const input = vector(1, 0);
  const samples: number[] = [];
  const run = () =>
    searchMemory(
      { query: 'Orchid pump inspection', k: 5 },
      { pool, readOnly: true, embed: async () => input },
    );
  for (let i = 0; i < 24; i++) {
    const start = performance.now();
    await run();
    if (i >= 3) samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  const hit = await run();
  const db = await pool.connect();
  try {
    await db.query('BEGIN READ ONLY');
    await db.query('SET LOCAL ROLE engram_search');
    const candidates = await fetchCandidates(
      db,
      JSON.stringify(input),
      null,
      5,
    );
    console.log('Library benchmark', {
      candidates: candidates.length,
      medianMs: samples[10],
      p95Ms: samples[19],
      targetRank: hit.notes.find((n) => n.id === id(30101))?.rank ?? 'miss',
    });
    assert.equal(candidates.length, 291);
    assert.equal(hit.notes[0].id, id(30101));
    assert.equal(new Set(hit.notes.map((n) => n.brain_id)).size, 2);
  } finally {
    await db.query('ROLLBACK');
    db.release();
  }
  const empty = await searchMemory(
    { query: 'Meteor showers' },
    { pool, readOnly: true, embed: async () => vector(-1, 0) },
  );
  assert.deepEqual(empty.notes, []);
  assert.equal(empty.proof.contributing_brains_baseline?.tokens, 0);
  assert.ok(empty.proof.whole_library_baseline.tokens > 0);
  assert.match(empty.empty_reason!, /library/);
}
