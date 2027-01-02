import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg, { type Client } from 'pg';
import { verifyMcpStdio } from '../../packages/mcp/test/stdio-checks.ts';
import { applyMigrations, migrationDirectory } from './migrations.mts';
import {
  verifyIngestPipeline,
  verifyLeaseExpiryWhileBlocked,
  verifyManualNotes,
  verifyVectorOutsideSearchPath,
} from './ingest-checks.mts';

import { benchmarkLibrary } from './library-benchmark.mts';
import { seedGalaxyLibrary } from './galaxy-fixture.mts';
import { verifyLibraryCounts } from './library-counts-checks.mts';
import { verifyLostNotes } from './lost-notes-checks.mts';
import { verifyMainBrains } from './main-brains-checks.mts';
import { verifyNeeds } from './needs-checks.mts';
import { verifySourcePassages } from './passage-checks.mts';
import { verifyNoteRepair } from './repair-checks.mts';
import { verifySearchScopes } from './search-checks.mts';
import { verifySourceLifecycle } from './retirement-checks.mts';
import { seedDreamFixture, verifyDreamRunner } from './dream-checks.mts';
import { embeddingModel } from '../../packages/core/src/embed.node.ts';
import { verifySearchParity, verifyWebFixture } from './search-parity.mts';

const image = 'pgvector/pgvector:0.8.7-pg17-bookworm';
const name = `engram-storage-${randomUUID()}`;
const database = 'engram_fixture';
// These credentials exist only inside the isolated, short-lived fixture.
const password = randomUUID();
let port: number;

function docker(...args: string[]) {
  return execFileSync('docker', args, {
    encoding: 'utf8',
    timeout: 180_000,
    env: { ...process.env, POSTGRES_PASSWORD: password },
  }).trim();
}

function databaseClient(user: string, target = database) {
  return new pg.Client({
    host: '127.0.0.1',
    port,
    user,
    password,
    database: target,
    ssl: false,
    connectionTimeoutMillis: 1_000,
  });
}

async function runIsolatedStorageChecks(
  admin: Client,
  bootstrap: string,
  target:
    | 'engram_library_fixture'
    | 'engram_lost_fixture'
    | 'engram_repair_fixture'
    | 'engram_passage_fixture'
    | 'engram_needs_fixture'
    | 'engram_counts_fixture'
    | 'engram_main_brains_fixture'
    | 'engram_mcp_fixture'
    | 'engram_retirement_fixture'
    | 'engram_parity_fixture'
    | 'engram_demo'
    | 'engram_dream_fixture',
  verify: (pool: pg.Pool, owner: Client, url: string) => Promise<void>,
) {
  await admin.query(`CREATE DATABASE ${target} OWNER engram_migrator`);
  const bootstrapClient = databaseClient('postgres', target);
  const owner = databaseClient('engram_migrator', target);
  const url = new URL(`postgresql://127.0.0.1:${port}/${target}`);
  url.username = 'engram_app';
  url.password = password;
  const pool = new pg.Pool({ connectionString: url.href, ssl: false });
  try {
    await bootstrapClient.connect();
    await bootstrapClient.query(bootstrap);
    await owner.connect();
    if (target === 'engram_dream_fixture') {
      const previous = await mkdtemp(
        fileURLToPath(new URL('../../.cache/dream-upgrade-', import.meta.url)),
      );
      try {
        await cp(migrationDirectory, previous, {
          recursive: true,
          filter: (source) =>
            !source.endsWith('.sql') || /000[1-7]_.*\.sql$/.test(source),
        });
        const applied = await applyMigrations(
          owner,
          pathToFileURL(previous + '/'),
        );
        assert.equal(applied.at(-1), '0007_source_retirements.sql');
        await bootstrapClient.query(bootstrap);
        const t13 = '0008_dream_runs.sql';
        await cp(new URL(t13, migrationDirectory), previous + '/' + t13);
        assert.deepEqual(
          await applyMigrations(owner, pathToFileURL(previous + '/')),
          [t13],
        );
        const note = await seedDreamFixture(pool);
        const {
          rows: [run],
        } = await owner.query(
          'SELECT id FROM engram.start_dream_run($1,$2,$3)',
          [embeddingModel.id, embeddingModel.revision, embeddingModel.pooling],
        );
        const { rows: inputs } = await owner.query(
          'SELECT note_id,brain_id FROM engram.read_dream_input($1)',
          [run.id],
        );
        assert.deepEqual(inputs, [
          { note_id: note.noteId, brain_id: note.brainId },
        ]);
        await owner.query('SELECT engram.stage_dream_memberships($1,$2)', [
          run.id,
          JSON.stringify(inputs),
        ]);
        await owner.query('SELECT engram.publish_dream_run($1)', [run.id]);
        const t14 = '0009_duplicate_merges.sql';
        await cp(new URL(t14, migrationDirectory), previous + '/' + t14);
        assert.deepEqual(
          await applyMigrations(owner, pathToFileURL(previous + '/')),
          [t14],
        );
        assert.deepEqual(
          (await owner.query('SELECT * FROM engram.current_dream_memberships'))
            .rows,
          [{ run_id: run.id, ...inputs[0] }],
        );
        await seedDreamFixture(pool);
        const {
          rows: [legacy],
        } = await owner.query(
          'SELECT id FROM engram.start_dream_run($1,$2,$3)',
          [embeddingModel.id, embeddingModel.revision, embeddingModel.pooling],
        );
        const { rows: legacyInputs } = await owner.query(
          'SELECT note_id,brain_id,merge_id FROM engram.read_dream_input($1)',
          [legacy.id],
        );
        assert.equal(legacyInputs.length, 2);
        await owner.query('SELECT engram.stage_dream_memberships($1,$2)', [
          legacy.id,
          JSON.stringify(
            legacyInputs.map((input) => ({
              ...input,
              representative_id: legacyInputs[0].note_id,
            })),
          ),
        ]);
        await owner.query('SELECT engram.publish_dream_run($1)', [legacy.id]);
        const updates = [
          '0010_merge_identity_and_lineage.sql',
          '0011_entity_aware_merges.sql',
          '0012_claim_pair_verdicts.sql',
        ];
        for (const file of updates)
          await cp(new URL(file, migrationDirectory), previous + '/' + file);
        assert.deepEqual(
          await applyMigrations(owner, pathToFileURL(previous + '/')),
          updates,
        );
        const pending = (
          await owner.query(
            "SELECT id FROM engram.start_dream_run('old','old','mean')",
          )
        ).rows[0];
        const groundedContradictions = [
          '0013_contradictions.sql',
          '0014_grounded_conditions.sql',
        ];
        for (const file of groundedContradictions)
          await cp(new URL(file, migrationDirectory), previous + '/' + file);
        assert.deepEqual(
          await applyMigrations(owner, pathToFileURL(previous + '/')),
          groundedContradictions,
        );
        assert.equal(
          (
            await owner.query(
              'SELECT status FROM engram.dream_runs WHERE id=$1',
              [pending.id],
            )
          ).rows[0].status,
          'stale',
        );

        const {
          rows: [policy4],
        } = await owner.query(
          'SELECT id FROM engram.start_dream_run($1,$2,$3)',
          [embeddingModel.id, embeddingModel.revision, embeddingModel.pooling],
        );
        const { rows: policy4Inputs } = await owner.query(
          'SELECT note_id,brain_id,merge_id FROM engram.read_dream_input($1)',
          [policy4.id],
        );
        assert.equal(policy4Inputs.length, 2);
        await owner.query('SELECT engram.stage_dream_memberships($1,$2)', [
          policy4.id,
          JSON.stringify(
            policy4Inputs.map((input) => ({
              ...input,
              representative_id: policy4Inputs[0].note_id,
            })),
          ),
        ]);
        await owner.query(
          "SELECT engram.stage_dream_pair_verdicts($1,4,'[]'::jsonb,0)",
          [policy4.id],
        );
        await owner.query('SELECT engram.publish_dream_run($1)', [policy4.id]);
        const { rows: priorPublication } = await owner.query(
          'SELECT * FROM engram.current_dream_memberships',
        );
        assert.equal(priorPublication.length, 1);
        assert.equal(priorPublication[0].run_id, policy4.id);
        const {
          rows: [oldWorker],
        } = await owner.query(
          "SELECT id FROM engram.start_dream_run('old','old','mean')",
        );
        const policy6 = '0015_grounded_merge_pairs.sql';
        await cp(
          new URL(policy6, migrationDirectory),
          previous + '/' + policy6,
        );
        assert.deepEqual(
          await applyMigrations(owner, pathToFileURL(previous + '/')),
          [policy6],
        );
        assert.deepEqual(
          (await owner.query('SELECT * FROM engram.current_dream_memberships'))
            .rows,
          priorPublication,
        );
        assert.equal(
          (
            await owner.query(
              'SELECT status FROM engram.dream_runs WHERE id=$1',
              [oldWorker.id],
            )
          ).rows[0].status,
          'stale',
        );
        await assert.rejects(
          owner.query(
            "SELECT engram.stage_dream_pair_verdicts($1,4,'[]'::jsonb,0)",
            [oldWorker.id],
          ),
          /Invalid claim policy/,
        );
        const inFlight = (
          await owner.query(
            "SELECT id FROM engram.start_dream_run('old','old','mean')",
          )
        ).rows[0];
        const lineage = (await owner.query('TABLE engram.merges')).rows;
        const verdicts = (await owner.query('TABLE engram.claim_pair_verdicts'))
          .rows;
        const named = '0016_named_brains.sql';
        await cp(new URL(named, migrationDirectory), previous + '/' + named);
        assert.deepEqual(
          await applyMigrations(owner, pathToFileURL(previous + '/')),
          [named],
        );
        const privacy = '0017_brain_naming_privacy.sql';
        await cp(
          new URL(privacy, migrationDirectory),
          previous + '/' + privacy,
        );
        assert.deepEqual(
          await applyMigrations(owner, pathToFileURL(previous + '/')),
          [privacy],
        );
        const beforeLayout = (
          await owner.query(
            "SELECT id FROM engram.start_dream_run('old','old','mean')",
          )
        ).rows[0];
        assert.deepEqual(await applyMigrations(owner), [
          '0018_note_layout.sql',
          '0019_lost_note_counts.sql',
          '0020_chunk_repairs.sql',
          '0021_main_brains.sql',
        ]);
        assert.deepEqual(await applyMigrations(owner), []);
        assert.equal(
          (
            await owner.query(
              'SELECT status FROM engram.dream_runs WHERE id=$1',
              [beforeLayout.id],
            )
          ).rows[0].status,
          'stale',
        );
        assert.deepEqual(
          (await owner.query('TABLE engram.note_layout')).rows,
          [],
        );
        assert.equal(
          (
            await owner.query(
              'SELECT status FROM engram.dream_runs WHERE id=$1',
              [inFlight.id],
            )
          ).rows[0].status,
          'stale',
        );
        assert.deepEqual(
          (await owner.query('TABLE engram.current_dream_memberships')).rows,
          priorPublication,
        );
        assert.deepEqual(
          (await owner.query('TABLE engram.merges')).rows,
          lineage,
        );
        assert.deepEqual(
          (await owner.query('TABLE engram.claim_pair_verdicts')).rows,
          verdicts,
        );
      } finally {
        await rm(previous, { recursive: true, force: true });
      }
    } else await applyMigrations(owner);
    await verify(pool, owner, url.href);
  } finally {
    await Promise.all([pool.end(), owner.end(), bootstrapClient.end()]);
  }
}

async function connectWhenReady() {
  for (let attempt = 0; attempt < 60; attempt++) {
    const admin = databaseClient('postgres');
    try {
      await admin.connect();
      return admin;
    } catch {
      await admin.end();
      await setTimeout(500);
    }
  }
  throw new Error('The disposable PostgreSQL fixture did not become ready.');
}

async function verifyMigrations(owner: Client) {
  const secondOwner = databaseClient('engram_migrator');
  await secondOwner.connect();
  const expected = [
    '0001_storage.sql',
    '0002_app_grants.sql',
    '0003_ingest.sql',
    '0004_contradictions.sql',
    '0005_retrieval_logs.sql',
    '0006_search_role.sql',
    '0007_source_retirements.sql',
    '0008_dream_runs.sql',
    '0009_duplicate_merges.sql',
    '0010_merge_identity_and_lineage.sql',
    '0011_entity_aware_merges.sql',
    '0012_claim_pair_verdicts.sql',
    '0013_contradictions.sql',
    '0014_grounded_conditions.sql',
    '0015_grounded_merge_pairs.sql',
    '0016_named_brains.sql',
    '0017_brain_naming_privacy.sql',
    '0018_note_layout.sql',
    '0019_lost_note_counts.sql',
    '0020_chunk_repairs.sql',
    '0021_main_brains.sql',
  ];
  try {
    const result = await Promise.all([
      applyMigrations(owner),
      applyMigrations(secondOwner),
    ]);
    assert.deepEqual(result.flat(), expected);
    assert.equal(result.filter((files) => files.length === 0).length, 1);
  } finally {
    await secondOwner.end();
  }
  const original = await owner.query(
    'TABLE engram.schema_migrations ORDER BY filename',
  );
  assert.deepEqual(
    original.rows.map(({ filename }) => filename),
    expected,
  );
  assert.deepEqual(await applyMigrations(owner), []);

  const cache = new URL('../../.cache/', import.meta.url);
  await mkdir(cache, { recursive: true });
  const temporary = await mkdtemp(
    fileURLToPath(new URL('storage-migrations-', cache)),
  );
  const directory = new URL('./', pathToFileURL(temporary + '/'));
  try {
    await cp(migrationDirectory, directory, { recursive: true });
    const changed = new URL(expected[0], directory);
    const originalSql = await readFile(changed, 'utf8');
    await writeFile(changed, originalSql + '\n-- Changed after application\n');
    await assert.rejects(
      applyMigrations(owner, directory),
      /applied migration file has changed/,
    );
    await rm(changed);
    await assert.rejects(
      applyMigrations(owner, directory),
      /applied migration file is missing/,
    );
    await writeFile(changed, originalSql);

    await writeFile(
      new URL('0021_rollback_probe.sql', directory),
      'CREATE TABLE engram.rollback_probe (id int);',
    );
    await writeFile(
      new URL('0022_fail.sql', directory),
      'SELECT no_such_function();',
    );
    await assert.rejects(applyMigrations(owner, directory), { code: '42883' });
    const probe = await owner.query(
      "SELECT to_regclass('engram.rollback_probe') AS table_name",
    );
    assert.equal(probe.rows[0].table_name, null);
    assert.deepEqual(
      (await owner.query('TABLE engram.schema_migrations ORDER BY filename'))
        .rows,
      original.rows,
    );
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
  console.log(
    'Migration checks passed: concurrent apply, repeat apply, hash drift, missing file, rollback.',
  );
}

async function addSource(app: Client, key: string) {
  const { rows } = await app.query<{ id: string }>(
    `
    INSERT INTO engram.sources (source_key, display_label, content_sha256, original_token_count, tokenizer)
    VALUES ($1, 'Synthetic source', decode(repeat('a0', 32), 'hex'), 40, 'o200k_base')
    RETURNING id
  `,
    [key],
  );
  return rows[0].id;
}

function unitVector(axis: number) {
  return JSON.stringify(
    Array.from({ length: 384 }, (_, i) => Number(i === axis)),
  );
}

async function addNote(app: Client, sourceId: string, axis: number) {
  const chunk = await app.query<{ id: string }>(
    `
    INSERT INTO engram.chunks (source_id, ordinal, start_byte, end_byte, token_count, fingerprint_sha256)
    VALUES ($1, 0, 0, 42, 10, decode(repeat('b0', 32), 'hex')) RETURNING id
  `,
    [sourceId],
  );
  const chunkId = chunk.rows[0].id;
  const note = await app.query<{ id: string }>(`
    INSERT INTO engram.memory_notes (text, creation_method)
    VALUES ('Synthetic test note', 'distilled') RETURNING id
  `);
  const noteId = note.rows[0].id;
  await app.query(
    'INSERT INTO engram.note_provenance VALUES ($1, $2, $3, 2, 13)',
    [noteId, sourceId, chunkId],
  );
  await app.query(
    `
    INSERT INTO engram.embeddings (note_id, model_id, model_revision, pooling, embedding)
    VALUES ($1, 'fixture-model', 'v1', 'mean', $2)
  `,
    [noteId, unitVector(axis)],
  );
  await app.query(
    `
    UPDATE engram.chunks SET processing_state = 'complete', provider = 'fixture', model = 'fixture'
    WHERE id = $1
  `,
    [chunkId],
  );
  return { noteId, chunkId };
}

async function verifyRuntime(app: Client) {
  const firstSource = await addSource(app, 'first');
  const secondSource = await addSource(app, 'second');
  const pendingSource = await addSource(app, 'pending');
  const first = await addNote(app, firstSource, 0);
  const second = await addNote(app, secondSource, 1);
  await addNote(app, pendingSource, 0);
  await app.query(
    `
    UPDATE engram.sources SET ingest_state = 'published', published_at = now()
    WHERE id IN ($1, $2)
  `,
    [firstSource, secondSource],
  );

  const ranked = await app.query<{ note_id: string; distance: number }>(
    `
    SELECT e.note_id, e.embedding OPERATOR(public.<=>) $1::public.vector(384) AS distance
    FROM engram.embeddings AS e
    WHERE e.is_active AND e.model_id = 'fixture-model' AND e.model_revision = 'v1' AND e.pooling = 'mean'
      AND EXISTS (
        SELECT FROM engram.note_provenance AS p JOIN engram.sources AS s ON s.id = p.source_id
        WHERE p.note_id = e.note_id AND s.ingest_state = 'published'
      )
    ORDER BY distance, e.note_id
  `,
    [unitVector(0)],
  );
  assert.deepEqual(ranked.rows, [
    { note_id: first.noteId, distance: 0 },
    { note_id: second.noteId, distance: 1 },
  ]);

  await assert.rejects(addSource(app, 'first'), { code: '23505' });
  await assert.rejects(
    app.query('INSERT INTO engram.note_provenance VALUES ($1, $2, $3, 3, 14)', [
      first.noteId,
      secondSource,
      first.chunkId,
    ]),
    { code: '23503' },
  );
  await assert.rejects(
    app.query('INSERT INTO engram.note_provenance VALUES ($1, $2, $3, 2, 13)', [
      first.noteId,
      firstSource,
      first.chunkId,
    ]),
    { code: '23505' },
  );

  const addRevision = (embedding: string, active: boolean) =>
    app.query(
      `
    INSERT INTO engram.embeddings (note_id, model_id, model_revision, pooling, embedding, is_active)
    VALUES ($1, 'fixture-model', 'v2', 'mean', $2, $3)
  `,
      [first.noteId, embedding, active],
    );
  await assert.rejects(addRevision('[1,0]', false), { code: '22000' });
  await assert.rejects(addRevision(unitVector(-1), false), { code: '23514' });
  await assert.rejects(addRevision(unitVector(1), true), { code: '23505' });
  await addRevision(unitVector(1), false);

  const activeRevisions = async () =>
    (
      await app.query<{ model_revision: string }>(
        `
    SELECT model_revision FROM engram.embeddings WHERE note_id = $1 AND is_active
  `,
        [first.noteId],
      )
    ).rows.map(({ model_revision }) => model_revision);
  const setActive = (revision: string, active: boolean | null) =>
    app.query(
      `
    UPDATE engram.embeddings SET is_active = $1 WHERE note_id = $2 AND model_revision = $3
  `,
      [active, first.noteId, revision],
    );
  await app.query('BEGIN');
  await setActive('v1', false);
  await assert.rejects(setActive('v2', null), { code: '23502' });
  await app.query('ROLLBACK');
  assert.deepEqual(await activeRevisions(), ['v1']);
  await app.query('BEGIN');
  await setActive('v1', false);
  await setActive('v2', true);
  await app.query('COMMIT');
  assert.deepEqual(await activeRevisions(), ['v2']);

  for (const sql of [
    "UPDATE engram.memory_notes SET text = 'Changed'",
    'UPDATE engram.embeddings SET embedding = embedding',
    "UPDATE engram.embeddings SET model_id = 'changed'",
    "UPDATE engram.embeddings SET model_revision = 'changed'",
    "UPDATE engram.embeddings SET pooling = 'changed'",
    'DELETE FROM engram.contradictions',
    'UPDATE engram.contradictions SET rationale=rationale',
    'INSERT INTO engram.contradictions DEFAULT VALUES',
    'DELETE FROM engram.note_provenance',
    'TRUNCATE engram.note_provenance',
    'SELECT * FROM engram.chunk_reviews',
    "UPDATE engram.chunk_reviews SET reason = 'Changed'",
    'DELETE FROM engram.chunk_reviews',
    "UPDATE engram.brains SET name = 'Changed'",
    'UPDATE engram.note_brain_memberships SET brain_id = NULL',
    'DELETE FROM engram.note_brain_memberships',
    'UPDATE engram.library_state SET singleton = false',
    'DELETE FROM engram.library_state',
    'UPDATE engram.manual_requests SET locator = NULL',
    'DELETE FROM engram.manual_requests',
    'CREATE SCHEMA forbidden',
    'CREATE TABLE engram.forbidden (id int)',
    'CREATE TABLE public.forbidden (id int)',
    'CREATE TEMP TABLE forbidden (id int)',
    'ALTER TABLE engram.memory_notes ADD COLUMN forbidden int',
    'SELECT * FROM engram.schema_migrations',
    'SELECT * FROM engram.retrieval_logs',
    'SELECT * FROM engram.retrieval_log_items',
    "UPDATE engram.retrieval_logs SET route_reason='changed'",
    'UPDATE engram.retrieval_log_items SET rank=20',
    'DELETE FROM engram.retrieval_logs',
    'DELETE FROM engram.retrieval_log_items',
    'INSERT INTO engram.retrieval_logs DEFAULT VALUES',
    'SET ROLE engram_migrator',
  ]) {
    await assert.rejects(app.query(sql), { code: '42501' }, sql);
  }
  console.log(
    'Runtime checks passed: ingest, cosine ordering, provenance, dimensions, active-vector switch, and restricted grants.',
  );
}

/** Runs a browser check on a library that the public dashboard role can read. */
async function verifyWeb(
  admin: Client,
  bootstrap: string,
  verify: (
    pool: pg.Pool,
    owner: Client,
    url: string,
    demoUrl: string,
  ) => Promise<void>,
) {
  try {
    await runIsolatedStorageChecks(
      admin,
      bootstrap,
      'engram_demo',
      async (pool, fixtureOwner, url) => {
        const reader = new URL(url);
        reader.username = 'engram_demo_web';
        await admin.query(
          `CREATE ROLE engram_demo_web LOGIN NOINHERIT PASSWORD '${password}'`,
        );
        try {
          await admin.query(
            'GRANT engram_search TO engram_demo_web WITH INHERIT FALSE, SET TRUE',
          );
          await admin.query(
            'GRANT CONNECT ON DATABASE engram_demo TO engram_demo_web',
          );
          await verify(pool, fixtureOwner, url, reader.href);
        } finally {
          await admin.query(
            'REVOKE CONNECT ON DATABASE engram_demo FROM engram_demo_web',
          );
          await admin.query('DROP ROLE engram_demo_web');
        }
      },
    );
  } finally {
    await admin.query('DROP DATABASE IF EXISTS engram_demo');
  }
}

let started = false;
let admin: Client | undefined;
let owner: Client | undefined;
let app: Client | undefined;
try {
  docker(
    'run',
    '--detach',
    '--rm',
    '--name',
    name,
    '--publish',
    '127.0.0.1::5432',
    '--tmpfs',
    '/var/lib/postgresql/data',
    '--env',
    `POSTGRES_DB=${database}`,
    '--env',
    'POSTGRES_PASSWORD',
    image,
  );
  started = true;
  const portText = docker('port', name, '5432/tcp');
  const match = /^127\.0\.0\.1:(\d+)$/.exec(portText);
  assert.ok(match, 'Fixture port must bind only to IPv4 loopback.');
  port = Number(match[1]);
  admin = await connectWhenReady();
  await admin.query(`CREATE ROLE engram_migrator LOGIN PASSWORD '${password}'`);
  await admin.query('ALTER DATABASE engram_fixture OWNER TO engram_migrator');
  const bootstrap = await readFile(
    new URL('../../db/bootstrap.sql', import.meta.url),
    'utf8',
  );
  await admin.query(bootstrap);
  await admin.query(bootstrap);
  await admin.query('CREATE ROLE engram_unrelated NOLOGIN');
  const unexpectedRecipients = [];
  for (const role of ['engram_app', 'engram_search', 'engram_dream']) {
    await admin.query(`GRANT ${role} TO engram_unrelated`);
    try {
      await admin.query(bootstrap);
      unexpectedRecipients.push(role);
    } catch (error) {
      assert.deepEqual(
        {
          code: (error as { code?: string }).code,
          message: (error as Error).message,
        },
        {
          code: 'P0001',
          message: 'Engram runtime roles have unexpected recipients',
        },
      );
    } finally {
      await admin.query(`REVOKE ${role} FROM engram_unrelated`);
    }
  }
  assert.deepEqual(
    unexpectedRecipients,
    [],
    'bootstrap accepted unexpected role recipients',
  );
  await admin.query(bootstrap);
  await admin.query(`ALTER ROLE engram_app PASSWORD '${password}'`);
  owner = databaseClient('engram_migrator');
  await owner.connect();
  await verifyMigrations(owner);
  await runIsolatedStorageChecks(
    admin,
    bootstrap,
    'engram_library_fixture',
    benchmarkLibrary,
  );
  await runIsolatedStorageChecks(
    admin,
    bootstrap,
    'engram_lost_fixture',
    verifyLostNotes,
  );
  await runIsolatedStorageChecks(
    admin,
    bootstrap,
    'engram_repair_fixture',
    verifyNoteRepair,
  );
  await runIsolatedStorageChecks(
    admin,
    bootstrap,
    'engram_passage_fixture',
    verifySourcePassages,
  );
  await runIsolatedStorageChecks(
    admin,
    bootstrap,
    'engram_needs_fixture',
    verifyNeeds,
  );
  await runIsolatedStorageChecks(
    admin,
    bootstrap,
    'engram_counts_fixture',
    verifyLibraryCounts,
  );
  await runIsolatedStorageChecks(
    admin,
    bootstrap,
    'engram_main_brains_fixture',
    verifyMainBrains,
  );
  await runIsolatedStorageChecks(
    admin,
    bootstrap,
    'engram_dream_fixture',
    verifyDreamRunner,
  );
  await runIsolatedStorageChecks(
    admin,
    bootstrap,
    'engram_parity_fixture',
    verifySearchParity,
  );
  if (process.env.ENGRAM_WEB_E2E === '1') {
    const { verifyMainBrainDashboard } =
      await import('../../apps/web/checks/dashboard.mts');
    await verifyWeb(admin, bootstrap, verifyWebFixture);
    await verifyWeb(admin, bootstrap, async (_, owner, url, demoUrl) =>
      verifyMainBrainDashboard(await seedGalaxyLibrary(owner), url, demoUrl),
    );
  }
  app = databaseClient('engram_app');
  await app.connect();
  await verifyRuntime(app);
  const pool = new pg.Pool({
    host: '127.0.0.1',
    port,
    user: 'engram_app',
    password,
    database,
    ssl: false,
  });
  try {
    await verifySearchScopes(pool, owner);
    await verifyIngestPipeline(pool, owner);
    await verifyManualNotes(pool);
    await verifyVectorOutsideSearchPath(pool, admin);
    await verifyLeaseExpiryWhileBlocked(pool, owner);
    console.log('T08 file, lease, publication and manual-note checks passed.');
  } finally {
    await pool.end();
  }
  await owner.query('CREATE TABLE engram.owner_ddl_probe (id int)');
  await owner.query('DROP TABLE engram.owner_ddl_probe');
  await runIsolatedStorageChecks(
    admin,
    bootstrap,
    'engram_retirement_fixture',
    verifySourceLifecycle,
  );
  await runIsolatedStorageChecks(
    admin,
    bootstrap,
    'engram_mcp_fixture',
    verifyMcpStdio,
  );
  if (process.env.ENGRAM_DEMO_E2E === '1') {
    const { verifyDemoFixture } = await import('./demo-checks.mts');
    await verifyDemoFixture(admin, bootstrap, port, password);
  }
  console.log('Storage fixture passed.');
} finally {
  try {
    await Promise.all([app?.end(), owner?.end(), admin?.end()]);
  } finally {
    if (started) docker('rm', '--force', name);
  }
}
