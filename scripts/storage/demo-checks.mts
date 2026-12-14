import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg, { type Client } from 'pg';
import { loadBrainMap } from '../../packages/core/src/index.ts';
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
    ENGRAM_DEMO_OWNER_DATABASE_URL: ownerUrl,
    ENGRAM_DEMO_SEED_DATABASE_URL: connection('engram_app'),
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
  assert.equal(
    provision({ ENGRAM_DEMO_EXPECT_HOST: 'wrong.invalid' }).status,
    1,
  );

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
    const first = await seedDemo(env);
    assert.deepEqual(await seedDemo(env), first);
    assert.equal(first.brains, 6);
    assert.equal(first.sources, 12);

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
    const {
      rows: [{ absent }],
    } = await admin.query<{ absent: boolean }>(
      "SELECT to_regrole('engram_demo_web') IS NULL AS absent",
    );
    assert.ok(absent, 'Failed provisioning left a demo login behind.');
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

    const { rows } = await owner.query<{ id: string; source_key: string }>(
      'SELECT id, source_key FROM engram.sources',
    );
    const points = await loadBrainMap({ pool: readerPool });
    assert.equal(points.length, first.notes);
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
