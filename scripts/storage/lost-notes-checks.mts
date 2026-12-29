import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg, { type Client, type Pool } from 'pg';
import {
  correctSource,
  ingestSource,
  type GenerateRequest,
  type ImportProvider,
} from '../../packages/core/src/index.ts';
import { countLostNotes } from '../../packages/core/src/lost-notes.ts';
import { applyMigrations } from './migrations.mts';

const migrations = ['0019_lost_note_counts.sql', '0020_chunk_repairs.sql'];
const claim = 'Synthetic marker: call the depot first.';
const other = 'Synthetic marker: label every crate.';
const embed = async () =>
  Array.from({ length: 384 }, (_, i) => Number(i === 0));

function answering(first: unknown, retry: unknown = []): ImportProvider {
  let attempts = 0;
  return {
    destinations: ['fixture'],
    get attempts() {
      return attempts;
    },
    async warmLocalProviders() {},
    async generate<T>(request: GenerateRequest<T>) {
      attempts++;
      const isRetry = request.messages[1].content.includes(
        '<dropped-notes-json>',
      );
      return {
        value: request.validate(isRetry ? retry : first),
        provider: 'fixture',
        model: 'fake',
      };
    },
  };
}

function runCommand(databaseUrl: string) {
  const result = spawnSync(
    process.execPath,
    [
      '--experimental-transform-types',
      '--disable-warning=ExperimentalWarning',
      fileURLToPath(new URL('../notes-lost.mts', import.meta.url)),
    ],
    {
      env: { ...process.env, DATABASE_URL: databaseUrl },
      encoding: 'utf8',
      timeout: 30_000,
      windowsHide: true,
    },
  );
  assert.ifError(result.error);
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

async function verifyRoles(pool: Pool, owner: Client, databaseUrl: string) {
  const denied = { code: '42501' };
  await assert.rejects(
    pool.query('SELECT count(*) FROM engram.chunk_reviews'),
    denied,
  );
  await assert.rejects(
    pool.query('DELETE FROM engram.lost_note_counts'),
    (error: { code?: string }) => ['42501', '55000'].includes(error.code ?? ''),
  );
  const { rows: grants } = await owner.query(
    `SELECT COALESCE(r.rolname,'PUBLIC') AS role, a.privilege_type AS privilege
    FROM pg_class AS c CROSS JOIN LATERAL aclexplode(c.relacl) AS a
    LEFT JOIN pg_roles AS r ON r.oid=a.grantee
    WHERE c.oid='engram.lost_note_counts'::regclass AND a.grantee<>c.relowner`,
  );
  assert.deepEqual(grants, [{ role: 'engram_app', privilege: 'SELECT' }]);

  const url = new URL(databaseUrl);
  url.username = 'postgres';
  const admin = new pg.Client({ connectionString: url.href });
  await admin.connect();
  try {
    for (const role of ['engram_search', 'engram_dream', 'engram_demo_web']) {
      await admin.query('BEGIN');
      try {
        if (role === 'engram_demo_web') {
          // Match the demo login. The rollback removes it again.
          await admin.query('CREATE ROLE engram_demo_web NOINHERIT');
          await admin.query(
            'GRANT engram_search TO engram_demo_web WITH INHERIT FALSE, SET TRUE',
          );
        }
        await admin.query(`SET LOCAL ROLE ${role}`);
        await assert.rejects(
          admin.query('SELECT * FROM engram.lost_note_counts'),
          denied,
          role,
        );
      } finally {
        await admin.query('ROLLBACK');
      }
    }
  } finally {
    await admin.end();
  }
}

export async function verifyLostNotes(
  pool: Pool,
  owner: Client,
  databaseUrl: string,
) {
  const root = await mkdtemp(
    fileURLToPath(new URL('../../.cache/lost-notes-', import.meta.url)),
  );
  const importFile = (sourceKey: string, provider: ImportProvider) =>
    ingestSource(
      { sourceKey, relativePath: 'claims.txt', importRoot: root },
      { pool, embed, createProvider: () => provider },
    );
  const good = { text: claim, supportingQuote: claim };
  const lost = { text: other, supportingQuote: 'Synthetic invented quote.' };
  const counts = async () =>
    Object.fromEntries(
      (await countLostNotes({ pool })).rows.map(({ reason, ...count }) => [
        reason,
        Object.values(count),
      ]),
    );
  try {
    await writeFile(join(root, 'claims.txt'), `${claim}\n${other}`);

    // Reproduce a library whose newest migration is 0018.
    await owner.query(
      'DROP VIEW engram.lost_note_counts, engram.repairable_chunks',
    );
    await owner.query('DROP TABLE engram.chunk_repairs');
    await owner.query(
      'DELETE FROM engram.schema_migrations WHERE filename=ANY($1)',
      [migrations],
    );
    const recovered = await importFile(
      'before-migration',
      answering([good, lost], [{ index: 0, supportingQuote: other }]),
    );
    assert.equal(recovered.status, 'complete');
    assert.equal(recovered.noteCount, 2);
    const missing = runCommand(databaseUrl);
    assert.deepEqual(missing, {
      status: 1,
      stdout: '',
      stderr: 'run pnpm db:migrate first\n',
    });

    assert.deepEqual(await applyMigrations(owner), migrations);
    assert.deepEqual(await counts(), { total: [0, 0, 0] });
    assert.equal(
      runCommand(databaseUrl).stdout,
      'No dropped notes recorded.\n',
    );

    const damaged = await importFile(
      'damaged',
      answering([good, lost, null, null]),
    );
    assert.deepEqual(damaged.droppedNotes, {
      quote_not_found: 1,
      invalid_shape: 2,
    });
    assert.deepEqual(await counts(), {
      total: [3, 1, 0],
      quote_not_found: [1, 1, 0],
      invalid_shape: [2, 1, 0],
    });

    // Unknown reasons are grouped. Only complete saved quote data is retryable.
    const chunk = async (sourceId: string) =>
      (
        await pool.query<{ id: string }>(
          'SELECT id FROM engram.chunks WHERE source_id=$1',
          [sourceId],
        )
      ).rows[0].id;
    const secondChunk = await chunk(recovered.sourceId);
    for (const [reason, details] of [
      ['ambiguous_quote', { index: 0, text: claim, supportingQuote: other }],
      ['ambiguous_quote', { index: 1, text: claim, supportingQuote: ' ' }],
      ['ambiguous_quote', { index: 2, text: 7, supportingQuote: 7 }],
      ['clutter', { index: 3, text: claim, supportingQuote: other }],
      [claim, { index: 4 }],
      ['unexpected', []],
      ['invalid_output', {}],
    ] as const)
      await pool.query(
        'INSERT INTO engram.chunk_reviews(chunk_id,reason,details) VALUES ($1,$2,$3)',
        [secondChunk, reason, JSON.stringify(details)],
      );
    assert.deepEqual(await counts(), {
      total: [9, 2, 1],
      quote_not_found: [1, 1, 0],
      invalid_shape: [2, 1, 0],
      ambiguous_quote: [3, 1, 1],
      clutter: [1, 1, 0],
      other: [2, 1, 0],
      invalid_output: [0, 1, 0],
    });
    const printed = runCommand(databaseUrl);
    assert.equal(printed.status, 0);
    assert.equal(printed.stderr, '');
    assert.match(
      printed.stdout,
      /^Dropped notes 9 \| chunks affected 2\n[\s\S]*\nQuote problems 4 \| enough saved data to retry 1\n/u,
    );
    for (const secret of [
      'Synthetic',
      'claims.txt',
      'damaged',
      'unexpected',
      damaged.sourceId,
      secondChunk,
    ])
      assert.ok(!printed.stdout.includes(secret));
    await verifyRoles(pool, owner, databaseUrl);

    // The documented re-import: a changed copy replaces the old version at once.
    await writeFile(join(root, 'claims.txt'), `${claim}\n${other}\n`);
    const replaced = await correctSource(
      {
        previousSourceId: damaged.sourceId,
        reason: 'Recover dropped notes',
        sourceKey: 'damaged',
        relativePath: 'claims.txt',
        importRoot: root,
      },
      {
        pool,
        embed,
        createProvider: () =>
          answering([good, { text: other, supportingQuote: other }]),
      },
    );
    assert.equal(replaced.status, 'complete');
    const active = await pool.query<{ text: string }>(
      `SELECT n.text FROM engram.memory_notes n
      JOIN engram.note_provenance p ON p.note_id=n.id JOIN engram.sources s ON s.id=p.source_id
      WHERE s.source_key='damaged' AND NOT EXISTS (
        SELECT FROM engram.source_retirements r WHERE r.source_id=s.id
      ) ORDER BY n.text`,
    );
    assert.deepEqual(
      active.rows.map(({ text }) => text),
      [claim, other],
    );
    assert.deepEqual((await counts()).total, [6, 1, 1]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  console.log(
    'Lost-note checks passed: imports without 0019, counts, output, role limits and re-import.',
  );
}
