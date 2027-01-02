import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg, { type Client } from 'pg';
import {
  loadBrainMap,
  listLibraryFiles,
  loadBrainExamples,
  loadTopicLinks,
  loadFileNotes,
} from '../../packages/core/src/index.ts';
import { runDemoDream } from '../demo/nightly-dream.mts';
import { seedDemo } from '../demo/seed.mts';
import { applyMigrations } from './migrations.mts';

export async function verifyDemoFixture(
  admin: Client,
  bootstrap: string,
  port: number,
  password: string,
) {
  const connection = (user: string, database = 'engram_demo') => {
    const url = new URL(`postgresql://127.0.0.1:${port}/${database}`);
    url.username = user;
    url.password = password;
    return url.href;
  };
  const ownerUrl = connection('engram_demo_owner');
  const env = {
    ...process.env,
    ENGRAM_DEMO_EXPECT_HOST: '127.0.0.1',
    ENGRAM_DEMO_MANAGED_HOST: '',
    ENGRAM_DEMO_OWNER_DATABASE_URL: ownerUrl,
    ENGRAM_DEMO_SEED_DATABASE_URL: connection('engram_app'),
    PGOPTIONS: '',
  };
  const provision = (override: NodeJS.ProcessEnv = {}) => {
    const result = spawnSync(
      process.execPath,
      [
        '--experimental-strip-types',
        '--disable-warning=ExperimentalWarning',
        fileURLToPath(new URL('../demo/owner.mts', import.meta.url)),
        'provision',
      ],
      {
        env: { ...env, ...override },
        encoding: 'utf8',
        timeout: 20_000,
        windowsHide: true,
      },
    );
    assert.ifError(result.error);
    const output = result.stdout + result.stderr;
    assert.ok(
      !output.includes(password) && !output.includes('postgresql://'),
      'Provisioning disclosed credentials.',
    );
    return { status: result.status, output };
  };
  const managed = { ENGRAM_DEMO_MANAGED_HOST: '1' };
  const provisionManaged = (override: NodeJS.ProcessEnv = {}) =>
    provision({ ...managed, ...override });

  await admin.query(
    `CREATE ROLE engram_demo_owner LOGIN CREATEROLE PASSWORD '${password}'`,
  );
  await admin.query('CREATE DATABASE engram_demo OWNER engram_demo_owner');
  for (const role of ['engram_app', 'engram_search', 'engram_dream']) {
    await admin.query(
      `GRANT ${role} TO engram_demo_owner WITH ADMIN TRUE, INHERIT FALSE, SET FALSE`,
    );
  }
  const extensionAdmin = new pg.Client({
    connectionString: connection('postgres'),
  });
  const owner = new pg.Client({ connectionString: ownerUrl });
  const reader = new pg.Client({
    connectionString: connection('engram_demo_web'),
  });
  const readerPool = new pg.Pool({
    connectionString: connection('engram_demo_web'),
  });
  try {
    await extensionAdmin.connect();
    await extensionAdmin.query('CREATE EXTENSION vector WITH SCHEMA public');
    await owner.connect();
    await owner.query(bootstrap);
    await applyMigrations(owner);

    const rejected = {
      ...env,
      ENGRAM_DEMO_SEED_DATABASE_URL: connection('engram_app', 'engram_fixture'),
    };
    await assert.rejects(seedDemo(rejected), /dedicated demo database/);
    const restrictLargeObjects = await readFile(
      new URL('../../db/demo-large-objects.sql', import.meta.url),
      'utf8',
    );
    await assert.rejects(
      admin.query(restrictLargeObjects),
      /dedicated demo database/,
    );
    await assert.rejects(
      owner.query(restrictLargeObjects),
      /Expected a superuser/,
    );
    const largeObjectFailure = {
      status: 1,
      output:
        'Demo provisioning requires the administrator to revoke large-object write privileges. See the demo runbook.\n',
    };
    assert.deepEqual(provision(), largeObjectFailure);
    assert.deepEqual(
      provision({ ENGRAM_DEMO_MANAGED_HOST: '0' }),
      largeObjectFailure,
    );
    const {
      rows: [{ absent }],
    } = await admin.query<{ absent: boolean }>(
      "SELECT to_regrole('engram_demo_web') IS NULL AS absent",
    );
    assert.ok(absent, 'Failed provisioning left a demo login behind.');

    const managedResult = provisionManaged();
    assert.equal(managedResult.status, 0, managedResult.output);
    assert.match(managedResult.output, /Demo reader provisioned\./);
    assert.equal(
      managedResult.output
        .split('\n')
        .filter((line) => line.startsWith('Warning:')).length,
      1,
    );
    assert.match(managedResult.output, /large-object.*not revoked/);
    const {
      rows: [managedGrants],
    } = await owner.query(`SELECT
      has_function_privilege('engram_demo_web', 'pg_catalog.lo_create(oid)', 'EXECUTE') AS large_objects,
      has_table_privilege('engram_search', 'engram.retrieval_logs', 'INSERT') AS log_writes`);
    assert.deepEqual(managedGrants, { large_objects: true, log_writes: false });
    assert.deepEqual(provision(), largeObjectFailure);
    await extensionAdmin.query(
      "ALTER DATABASE engram_demo SET engram.demo_managed_host = 'on'",
    );
    try {
      assert.deepEqual(provision(), largeObjectFailure);
    } finally {
      await extensionAdmin.query(
        'ALTER DATABASE engram_demo RESET engram.demo_managed_host',
      );
    }

    const badConnections = [
      { ENGRAM_DEMO_EXPECT_HOST: 'wrong.invalid' },
      {
        ENGRAM_DEMO_OWNER_DATABASE_URL: connection(
          'engram_demo_owner',
          'engram_fixture',
        ),
      },
      { ENGRAM_DEMO_OWNER_DATABASE_URL: connection('engram_app') },
      { ENGRAM_DEMO_OWNER_DATABASE_URL: ownerUrl + '?host=wrong.invalid' },
      {
        ENGRAM_DEMO_OWNER_DATABASE_URL:
          ownerUrl + '?options=-c%20role%3Dpostgres',
      },
      { ENGRAM_DEMO_OWNER_DATABASE_URL: '', DATABASE_URL: ownerUrl },
      { PGOPTIONS: '-c role=postgres' },
    ];
    for (const override of badConnections) {
      const result = provisionManaged(override);
      assert.equal(result.status, 1);
      assert.match(result.output, /Set the dedicated demo database URL/);
    }

    const rejectedChanges = [
      [
        'ALTER DATABASE engram_demo OWNER TO postgres',
        'ALTER DATABASE engram_demo OWNER TO engram_demo_owner',
      ],
      [
        'ALTER ROLE engram_demo_web CREATEROLE',
        'ALTER ROLE engram_demo_web NOCREATEROLE',
      ],
      [
        'ALTER ROLE engram_demo_web NOLOGIN',
        'ALTER ROLE engram_demo_web LOGIN',
      ],
      [
        'GRANT engram_dream TO engram_demo_web',
        'REVOKE engram_dream FROM engram_demo_web',
      ],
      [
        'CREATE TABLE public.managed_owner_check (id int); ALTER TABLE public.managed_owner_check OWNER TO engram_demo_web',
        'DROP TABLE public.managed_owner_check',
      ],
      [
        'GRANT UPDATE (text) ON engram.memory_notes TO engram_demo_web',
        'REVOKE UPDATE (text) ON engram.memory_notes FROM engram_demo_web',
      ],
      [
        'GRANT DELETE ON engram.memory_notes TO engram_search',
        'REVOKE DELETE ON engram.memory_notes FROM engram_search',
      ],
      [
        'GRANT TEMP ON DATABASE engram_demo TO engram_demo_web',
        'REVOKE TEMP ON DATABASE engram_demo FROM engram_demo_web',
      ],
      [
        'GRANT CREATE ON SCHEMA public TO engram_search',
        'REVOKE CREATE ON SCHEMA public FROM engram_search',
      ],
    ];
    for (const [change, undo] of rejectedChanges) {
      await extensionAdmin.query(change);
      try {
        assert.equal(provisionManaged().status, 1, change);
      } finally {
        await extensionAdmin.query(undo);
      }
    }
    await extensionAdmin.query(
      'ALTER ROLE engram_demo_web IN DATABASE engram_demo SET default_transaction_read_only = off',
    );
    try {
      const overridden = provisionManaged();
      assert.equal(overridden.status, 1);
      assert.match(
        overridden.output,
        /could not verify the demo reader read-only default/,
      );
    } finally {
      await extensionAdmin.query(
        'ALTER ROLE engram_demo_web IN DATABASE engram_demo RESET default_transaction_read_only',
      );
    }
    await admin.query(`ALTER ROLE engram_demo_web PASSWORD '${password}'`);
    assert.deepEqual(provisionManaged(), managedResult);
    const managedReader = new pg.Client({
      connectionString: connection('engram_demo_web'),
    });
    try {
      await managedReader.connect();
      assert.deepEqual(
        (await managedReader.query('SHOW default_transaction_read_only')).rows,
        [{ default_transaction_read_only: 'on' }],
      );
      await managedReader.query('BEGIN');
      await managedReader.query('SET LOCAL ROLE engram_search');
      assert.deepEqual(
        (await managedReader.query('SHOW transaction_read_only')).rows,
        [{ transaction_read_only: 'on' }],
      );
      await managedReader.query('ROLLBACK');
    } finally {
      await managedReader.end();
    }
    // Restore the fresh strict-mode defaults for the checks below.
    await admin.query(
      'ALTER ROLE engram_demo_web RESET default_transaction_read_only',
    );
    await extensionAdmin.query(restrictLargeObjects);
    assert.deepEqual(provision(), {
      status: 0,
      output: 'Demo reader provisioned.\n',
    });
    await admin.query(`ALTER ROLE engram_demo_web PASSWORD '${password}'`);
    const verifier = async () =>
      (
        await admin.query(
          'SELECT rolpassword FROM pg_authid WHERE rolname = $1',
          ['engram_demo_web'],
        )
      ).rows[0].rolpassword;
    const before = await verifier();
    await extensionAdmin.query(
      'GRANT EXECUTE ON FUNCTION pg_catalog.lo_create(oid) TO engram_demo_web, engram_search',
    );
    assert.deepEqual(provision(), largeObjectFailure);
    await extensionAdmin.query(restrictLargeObjects);
    await extensionAdmin.query(restrictLargeObjects);
    assert.equal(provision().status, 0);
    assert.ok(
      before && before === (await verifier()),
      'Provisioning changed the login password.',
    );

    await owner.query(
      'GRANT UPDATE (text) ON engram.memory_notes TO engram_demo_web',
    );
    try {
      assert.equal(provision().status, 1);
    } finally {
      await owner.query(
        'REVOKE UPDATE (text) ON engram.memory_notes FROM engram_demo_web',
      );
    }

    await reader.connect();
    const {
      rows: [{ oid }],
    } = await extensionAdmin.query<{ oid: number }>(
      "SELECT pg_catalog.lo_from_bytea(0, '\\x01'::bytea) AS oid",
    );
    try {
      await extensionAdmin.query(
        `GRANT SELECT, UPDATE ON LARGE OBJECT ${oid} TO engram_demo_web, engram_search`,
      );
      for (const role of ['engram_demo_web', 'engram_search']) {
        for (const [sql, parameters, operation] of [
          ['SELECT pg_catalog.lo_create(0)', [], /function lo_create/],
          [
            "SELECT pg_catalog.lo_put($1, 0, '\\x02'::bytea)",
            [oid],
            /function lo_put/,
          ],
        ] as const) {
          await reader.query('BEGIN');
          try {
            if (role === 'engram_search')
              await reader.query('SET LOCAL ROLE engram_search');
            await assert.rejects(reader.query(sql, [...parameters]), {
              code: '42501',
              message: operation,
            });
          } finally {
            await reader.query('ROLLBACK');
          }
        }
      }
    } finally {
      await extensionAdmin.query('SELECT pg_catalog.lo_unlink($1)', [oid]);
    }
    await assert.rejects(
      reader.query('DELETE FROM engram.memory_notes WHERE false'),
      { code: '42501' },
    );
    await reader.query('BEGIN');
    try {
      await reader.query('SET LOCAL ROLE engram_search');
      await assert.rejects(
        reader.query('INSERT INTO engram.retrieval_logs DEFAULT VALUES'),
        { code: '42501' },
      );
    } finally {
      await reader.query('ROLLBACK');
    }

    const first = await seedDemo(env);
    assert.deepEqual(await seedDemo(env), first);
    assert.equal(first.brains, 12);
    assert.equal(first.sources, 24);

    const nightlyEnv = {
      ...env,
      ENGRAM_DEMO_DREAM_DATABASE_URL: connection('engram_app'),
      MODEL_CACHE_DIR: '',
      LLM_PROVIDERS: 'unused',
    };
    const dream = () => runDemoDream(nightlyEnv, { verifyTls: false });
    const publishedRun = async () =>
      (
        await owner.query<{ published_dream_run_id: string }>(
          'SELECT published_dream_run_id FROM engram.library_state',
        )
      ).rows[0].published_dream_run_id;
    const seededRun = await publishedRun();
    // One run checks at most 40 new pairs, so the others wait for the next.
    let result = await dream();
    for (let runs = 1; runs < 5 && / deferred [1-9]/.test(result.line); runs++)
      result = await dream();
    assert.equal(result.code, 0, result.line);
    assert.match(
      result.line,
      /^Dream succeeded \| read \d+ \| staged \d+ \| published \d+ \| deferred 0 \| attempts \d+$/,
    );
    const nightlyRun = await publishedRun();
    assert.ok(nightlyRun && nightlyRun !== seededRun);

    await owner.query('BEGIN');
    try {
      await owner.query('SELECT pg_advisory_xact_lock(1162757970, 22)');
      await assert.rejects(
        dream(),
        /Demo setup or another dream is in progress/,
      );
    } finally {
      await owner.query('ROLLBACK');
    }
    const {
      rows: [{ id: sourceId, content_sha256: sourceHash }],
    } = await owner.query<{ id: string; content_sha256: Buffer }>(
      'SELECT id, content_sha256 FROM engram.sources LIMIT 1',
    );
    await owner.query(
      'UPDATE engram.sources SET content_sha256 = $1 WHERE id = $2',
      [Buffer.alloc(32), sourceId],
    );
    try {
      await assert.rejects(dream(), /source outside the fixture manifest/);
      assert.equal(await publishedRun(), nightlyRun);
    } finally {
      await owner.query(
        'UPDATE engram.sources SET content_sha256 = $1 WHERE id = $2',
        [sourceHash, sourceId],
      );
    }
    const { rows } = await owner.query<{ id: string; source_key: string }>(
      'SELECT id, source_key FROM engram.sources',
    );
    const points = await loadBrainMap({ pool: readerPool });
    assert.equal(points.length, first.notes);
    const topics = await loadTopicLinks({ pool: readerPool });
    assert.ok(
      topics.length <= 12 && topics.every((t) => t.from_id !== t.to_id),
    );
    const firstBrain = points[0].brain_id;
    const examples = await loadBrainExamples(firstBrain, { pool: readerPool });
    assert.equal(
      examples.length,
      Math.min(3, points.filter((p) => p.brain_id === firstBrain).length),
    );
    assert.ok(
      examples.every((note) =>
        points.some((p) => p.brain_id === firstBrain && p.note_id === note.id),
      ),
    );
    const libraryFiles = await listLibraryFiles({ pool: readerPool });
    assert.equal(libraryFiles.length, rows.length);
    for (const file of libraryFiles) {
      assert.match(file.imported, /^\d{4}-\d{2}-\d{2}$/);
      const notes = await loadFileNotes(file.id, { pool: readerPool });
      assert.equal(file.count, notes.length);
      assert.equal(new Set(notes.map((n) => n.id)).size, file.count);
      assert.ok(
        notes.length > 0 &&
          notes.every((note) =>
            note.source_references.some((ref) => ref.source_id === file.id),
          ),
      );
    }

    const ids = new Set(rows.map(({ id }) => id));
    assert.deepEqual(
      new Set(points.flatMap(({ sources }) => sources.map(({ id }) => id))),
      ids,
    );
    const presets: { query: string; vector: number[] }[] = JSON.parse(
      await readFile(
        new URL(
          '../../apps/web/app/_server/demo-presets.json',
          import.meta.url,
        ),
        'utf8',
      ),
    );
    const { verifyPublicDemo } =
      await import('../../apps/web/checks/public-demo.mts');
    await verifyPublicDemo(connection('engram_demo_web'), points, ids, presets);
    const {
      rows: [history],
    } = await owner.query(
      'SELECT count(*)::int AS count FROM engram.retrieval_logs',
    );
    assert.equal(history.count, 0);
    console.log(
      `Public demo passed with ${first.brains} named brains, ${first.notes} searchable notes and ${first.sources} synthetic sources.`,
    );
  } finally {
    await Promise.all([
      readerPool.end(),
      reader.end(),
      owner.end(),
      extensionAdmin.end(),
    ]);
  }
}
