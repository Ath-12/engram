import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { runDreamCli, workerEnvironment } from '../dream.mts';
import { readFile } from 'node:fs/promises';
import type { Client, Pool, PoolClient } from 'pg';
import { searchMemory } from '../../packages/core/src/search.ts';
import {
  getBrain,
  listBrains,
  listNoteCoordinates,
  loadBrainMap,
  loadMapLabelTexts,
} from '../../packages/core/src/brains.ts';
import { embeddingModel } from '../../packages/core/src/embed.node.ts';
import {
  fetchCandidates,
  selectSearchBrain,
} from '../../packages/core/src/search-store.ts';
import { retireSource } from '../../packages/core/src/source-lifecycle.ts';
import { publishMapFixture } from './map-fixture.mts';

const id = (n: number) =>
  '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const vector = (x: number, y: number) => [x, y, ...Array<number>(382).fill(0)];
const query = 'cold email';
async function seedParityFixture(owner: Client) {
  // Fix every ID used by routing, tie-breaking, and the tokenizer.
  await owner.query("UPDATE engram.brains SET id=$1 WHERE name='Inbox'", [
    id(1),
  ]);
  await owner.query(
    "INSERT INTO engram.brains(id,name) VALUES ($1,'Marketing / Cold Email'),($2,'Tie'),($3,'Empty')",
    [id(2), id(3), id(4)],
  );
  for (const i of [1, 2, 3, 4, 5, 6]) {
    await owner.query(
      `INSERT INTO engram.sources(id,source_key,display_label,content_sha256,original_token_count,tokenizer,ingest_state,published_at)
      VALUES($1,$2,'Synthetic reference',decode(repeat('a0',32),'hex'),2000,'o200k_base','published',now())`,
      [id(10 + i), 'fixture-' + i],
    );
    await owner.query(
      `INSERT INTO engram.chunks(id,source_id,ordinal,start_byte,end_byte,token_count,fingerprint_sha256,processing_state)
      VALUES ($1,$2,0,0,24,10,decode(repeat('b0',32),'hex'),'complete')`,
      [id(20 + i), id(10 + i)],
    );
    await owner.query(
      "INSERT INTO engram.memory_notes(id,text,creation_method) VALUES ($1,$2,'distilled')",
      [id(30 + i), i % 3 ? 'Cold email subject.' : 'Try a shorter subject.'],
    );
    await owner.query(
      'INSERT INTO engram.note_provenance VALUES ($1,$2,$3,0,19)',
      [id(30 + i), id(10 + i), id(20 + i)],
    );
    await owner.query(
      'INSERT INTO engram.embeddings(note_id,model_id,model_revision,pooling,embedding) VALUES($1,$2,$3,$4,$5)',
      [
        id(30 + i),
        embeddingModel.id,
        embeddingModel.revision,
        embeddingModel.pooling,
        JSON.stringify(i % 3 ? vector(1, 0) : vector(0.8, 0.6)),
      ],
    );
    await owner.query(
      'INSERT INTO engram.note_brain_memberships VALUES ($1,$2)',
      [id(30 + i), i <= 3 ? id(2) : id(3)],
    );
  }
  await owner.query(
    "INSERT INTO engram.contradictions(id,left_note_id,right_note_id,rationale) VALUES ($1,$2,$3,'Synthetic disagreement')",
    [id(50), id(31), id(32)],
  );
  await owner.query(
    'INSERT INTO engram.note_provenance VALUES ($1,$2,$3,0,19)',
    [id(33), id(12), id(22)],
  );
}

async function captureSearchResults(pool: Pool) {
  async function run(brain_id?: string) {
    const { search_id, ...result } = await searchMemory(
      { query, brain_id },
      { pool, embed: async () => vector(1, 0) },
    );
    assert.ok(search_id);
    return result;
  }
  return {
    automatic: await run(),
    explicit: await run(id(2)),
    empty: await run(id(4)),
    brains: await listBrains({}, { pool }),
    details: await getBrain({ brain_id: id(2) }, { pool }),
  };
}

async function inspectSearchPlans(pool: Pool) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SET LOCAL ROLE engram_search');
    const input = JSON.stringify(vector(1, 0));
    const statements: { sql: string; params: unknown[] }[] = [];
    const recorder = {
      query: (sql: string, params: unknown[]) => {
        if (sql.includes('WITH ')) statements.push({ sql, params });
        return db.query(sql, params);
      },
    } as PoolClient;
    await selectSearchBrain(recorder, input);
    await fetchCandidates(recorder, input, id(2), 5);
    assert.equal(statements.length, 2);
    for (const { sql, params } of statements) {
      const samples = [];
      for (let i = 0; i < 15; i++) {
        const plan = (
          await db.query(
            'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + sql,
            params,
          )
        ).rows[0]['QUERY PLAN'][0];
        if (i === 0)
          console.log(
            'Search plan',
            JSON.stringify(plan)
              .match(/"Node Type":"[^"]+"/g)
              ?.join(','),
          );
        if (i >= 4) samples.push(plan['Execution Time']);
      }
      console.log('Median execution ms', samples.sort((a, b) => a - b)[5]);
    }
  } finally {
    await db.query('ROLLBACK');
    db.release();
  }
}

export async function verifySearchParity(
  pool: Pool,
  owner: Client,
  url: string,
) {
  await seedParityFixture(owner);
  const before = await captureSearchResults(pool);
  // Preserve the hand-assigned tie and empty brain while exercising real publication.
  const fake = createServer((req, res) => {
    req.resume();
    res.end(
      JSON.stringify({
        choices: [
          { message: { content: JSON.stringify({ verdict: 'unrelated' }) } },
        ],
      }),
    );
  });
  await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve));
  try {
    const address = fake.address();
    assert.ok(address && typeof address !== 'string');
    const env = {
      ...workerEnvironment(process.env),
      DATABASE_URL: url,
      LLM_PROVIDERS: 'fixture',
      FIXTURE_BASE_URL: 'http://127.0.0.1:' + address.port,
      FIXTURE_MODEL: 'fixture',
    };
    const run = await runDreamCli([], env);
    assert.equal(run.code, 0, run.line);
    assert.deepEqual(await captureSearchResults(pool), before);
  } finally {
    await new Promise<void>((resolve) => fake.close(() => resolve()));
  }
  const points = await listNoteCoordinates({ pool });
  assert.ok(points.some(({ note_id }) => note_id === id(32)));
  for (const point of points) {
    assert.deepEqual(Object.keys(point).sort(), [
      'brain_id',
      'note_id',
      'run_id',
      'x',
      'y',
      'z',
    ]);
    assert.ok([point.x, point.y, point.z].every(Number.isFinite));
  }
  if (process.env.ENGRAM_EXPLAIN_SEARCH === '1') await inspectSearchPlans(pool);
  await retireSource(
    { sourceId: id(12), reason: 'Synthetic retirement' },
    { pool },
  );
  const after = await captureSearchResults(pool);
  const remainingPoints = await listNoteCoordinates({ pool });
  assert.ok(remainingPoints.length < points.length);
  assert.ok(
    remainingPoints.every(
      ({ note_id }) => note_id !== id(32) && note_id !== id(33),
    ),
  );
  const remainingMap = await loadBrainMap({ pool });
  assert.ok(
    remainingMap.every((point) =>
      point.sources.every(({ id: sourceId }) => sourceId !== id(12)),
    ),
  );
  assert.deepEqual(
    await loadMapLabelTexts(id(2), id(12), [id(32)], { pool }),
    [],
  );
  const expected = new URL(
    './fixtures/search-before-dream.json',
    import.meta.url,
  );
  const frozen = JSON.parse(await readFile(expected, 'utf8'));
  // T15's only intentional difference from T13: retirement hides the whole flag.
  for (const key of ['automatic', 'explicit', 'details'] as const) {
    const note = after[key].notes[0];
    assert.deepEqual(
      note.open_contradictions,
      [],
      'T15: retired opponent hides the entire flag',
    );
    const prior = frozen.after[key].notes[0];
    assert.equal(prior.id, id(31));
    assert.deepEqual(prior.open_contradictions, [{ id: id(50) }]);
    prior.open_contradictions = [];
  }
  assert.deepEqual(
    { before, after },
    frozen,
    'All other frozen search fields must match',
  );
  console.log('Search parity passed.');
}

export async function verifyWebFixture(
  pool: Pool,
  owner: Client,
  url: string,
  demoUrl: string,
) {
  await seedParityFixture(owner);
  await publishMapFixture(owner);
  const points = await listNoteCoordinates({ pool });
  const { verifyDashboard } =
    await import('../../apps/web/checks/dashboard.mts');
  await verifyDashboard(
    owner,
    url,
    query,
    vector(1, 0),
    points.length,
    demoUrl,
  );
}
