import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import type { Client, Pool } from 'pg';
import { embeddingModel } from '../../packages/core/src/embed.node.ts';
import { addManualNote } from '../../packages/core/src/ingest.ts';
import { retireSource } from '../../packages/core/src/source-lifecycle.ts';
import {
  handleProviderRequest,
  runDreamCli,
  workerEnvironment,
} from '../dream.mts';

const functions = [
  "start_dream_run('fixture','fixture','mean')",
  'read_dream_input(NULL::uuid)',
  "stage_dream_memberships(NULL::uuid,'[]'::jsonb)",
  'publish_dream_run(NULL::uuid)',
  "fail_dream_run(NULL::uuid,'worker_error')",
  'expire_dream_runs()',
];

async function verifyDreamFunctionDefinitions(owner: Client) {
  const { rows } = await owner.query(`SELECT proname,prosecdef,proconfig,prosrc,
   has_function_privilege('engram_dream',p.oid,'EXECUTE') AS allowed,
   has_function_privilege('engram_app',p.oid,'EXECUTE') AS inherited,
   has_function_privilege('engram_search',p.oid,'EXECUTE') AS searchable
   FROM pg_proc p WHERE pronamespace='engram'::regnamespace AND proname LIKE '%dream%'`);
  assert.deepEqual(
    rows.map((r) => r.proname).sort(),
    functions.map((f) => f.split('(')[0]).sort(),
  );
  for (const row of rows) {
    assert.equal(row.prosecdef, true);
    assert.deepEqual(row.proconfig, ['search_path=pg_catalog, pg_temp']);
    assert.doesNotMatch(row.prosrc, /\bEXECUTE\b/i);
    assert.doesNotMatch(
      row.prosrc,
      /(?<!engram\.)\b(dream_runs|library_state|dream_memberships|eligible_note_vectors)\b/i,
    );
    assert.deepEqual(
      [row.allowed, row.inherited, row.searchable],
      [true, false, false],
    );
  }
}

async function verifyDreamGrants(pool: Pool, owner: Client) {
  await verifyDreamFunctionDefinitions(owner);
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    async function denied(sql: string) {
      await db.query('SAVEPOINT denied');
      await assert.rejects(db.query(sql), { code: '42501' }, sql);
      await db.query('ROLLBACK TO SAVEPOINT denied');
    }
    await db.query('SET LOCAL ROLE engram_search');
    for (const fn of functions) await denied('SELECT * FROM engram.' + fn);
    await db.query('SET LOCAL ROLE engram_dream');
    // Ingest, manual additions, correction and retirement use table and column grants.
    const { rows } =
      await db.query(`SELECT table_name,column_name,privilege_type FROM information_schema.column_privileges
     WHERE table_schema='engram' AND grantee=current_user AND privilege_type IN ('INSERT','UPDATE','DELETE')`);
    assert.deepEqual(rows, []);
    for (const table of [
      'sources',
      'chunks',
      'memory_notes',
      'note_provenance',
      'embeddings',
      'manual_requests',
      'chunk_reviews',
      'source_retirements',
      'note_brain_memberships',
      'dream_runs',
      'dream_memberships',
    ]) {
      await denied('INSERT INTO engram.' + table + ' DEFAULT VALUES');
      await denied('DELETE FROM engram.' + table + ' WHERE false');
    }
    for (const statement of [
      "UPDATE engram.sources SET ingest_state='published',published_at=now()",
      "UPDATE engram.sources SET correction_reason='fixture'",
      "UPDATE engram.chunks SET processing_state='complete',provider=NULL,model=NULL",
      'UPDATE engram.chunks SET claim_token=NULL,claim_expires_at=NULL',
      'UPDATE engram.embeddings SET is_active=false',
      "UPDATE engram.memory_notes SET text='fixture'",
      'UPDATE engram.note_brain_memberships SET brain_id=NULL',
      "INSERT INTO engram.source_retirements(source_id,reason) VALUES(gen_random_uuid(),'fixture')",
      'SELECT id FROM engram.sources FOR NO KEY UPDATE',
      'UPDATE engram.library_state SET revision=0',
      'UPDATE engram.library_state SET published_dream_run_id=NULL',
      'SELECT * FROM engram.schema_migrations',
      'CREATE TABLE engram.forbidden(id int)',
    ])
      await denied(statement);
  } finally {
    await db.query('ROLLBACK');
    db.release();
  }
}

async function seedDreamFixture(pool: Pool) {
  const note = await addManualNote(
    {
      requestId: randomUUID(),
      text: 'Synthetic private note.',
      sourceLabel: 'Fixture',
    },
    {
      pool,
      embed: async () => [0.6, 0.8, ...Array<number>(382).fill(0)],
    },
  );
  return note;
}

type Request = { action: string; id: string };
async function handleFixtureRequest(
  { action, id }: Request,
  pool: Pool,
  owner: Client,
) {
  switch (action) {
    case 'reset':
      await owner.query(
        'TRUNCATE engram.sources, engram.memory_notes, engram.library_state, engram.dream_runs CASCADE',
      );
      await owner.query(
        'INSERT INTO engram.library_state(singleton) VALUES(true)',
      );
      return true;
    case 'add':
      return seedDreamFixture(pool);
    case 'retire':
      return retireSource(
        { sourceId: id, reason: 'Fixture retirement' },
        { pool },
      );
    case 'expire':
      await owner.query(
        "UPDATE engram.dream_runs SET expires_at=now()-interval '1 second' WHERE id=$1",
        [id],
      );
      return true;
    case 'incomplete':
      await owner.query(
        "UPDATE engram.chunks SET processing_state='processing' WHERE source_id=$1",
        [id],
      );
      return true;
    case 'wrong_model':
      await owner.query(
        "UPDATE engram.embeddings SET model_revision='different' WHERE note_id=$1",
        [id],
      );
      return true;
    case 'inactive':
      await owner.query(
        'UPDATE engram.embeddings SET is_active=false WHERE note_id=$1',
        [id],
      );
      return true;
    case 'mixed':
      await owner.query(
        `INSERT INTO engram.note_provenance(note_id,source_id,chunk_id,span_start_byte,span_end_byte)
     SELECT $1,r.source_id,c.id,0,1 FROM engram.source_retirements r JOIN engram.chunks c USING(source_id)`,
        [id],
      );
      return true;
    default:
      throw new Error('Unknown fixture operation');
  }
}

async function runDreamPytest(pool: Pool, owner: Client, url: string) {
  const cwd = new URL('../../workers/dream/', import.meta.url);
  const python = fileURLToPath(
    new URL(
      process.platform === 'win32'
        ? '.venv/Scripts/python.exe'
        : '.venv/bin/python',
      cwd,
    ),
  );
  const child = spawn(python, ['-m', 'pytest', '-q', '-s', 'storage_tests'], {
    cwd,
    env: workerEnvironment(process.env),
    stdio: ['pipe', 'pipe', 'inherit'],
    timeout: 120000,
  });
  const finished = new Promise<number | null>((resolve) => {
    child.once('error', () => resolve(null));
    child.once('close', resolve);
  });
  child.stdin.on('error', () => child.kill());
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const reply = (data: unknown) =>
    child.stdin.write(JSON.stringify(data) + '\n');
  try {
    reply({ url, model: embeddingModel });
    for await (const line of lines) {
      if (line.startsWith('{"type": "generate"')) {
        const request = JSON.parse(line);
        reply(
          await handleProviderRequest(request, () => ({
            async generate({ validate }) {
              const value =
                request.operation === 'label'
                  ? { label: 'Outreach' }
                  : { verdict: 'equivalent' };
              return {
                provider: 'fixture',
                model: 'fixture',
                value: validate(value),
              };
            },
          })),
        );
      } else if (line.startsWith('@@fixture ')) {
        reply(
          await handleFixtureRequest(JSON.parse(line.slice(10)), pool, owner),
        );
      } else if (line) console.log(line.replaceAll(url, '[fixture]'));
    }
    assert.equal(await finished, 0, 'Dream storage pytest failed');
  } finally {
    child.stdin.end();
    if (child.exitCode === null) child.kill();
  }
}

export async function verifyDreamRunner(
  pool: Pool,
  owner: Client,
  url: string,
) {
  await verifyDreamGrants(pool, owner);
  await seedDreamFixture(pool);
  const result = await runDreamCli([], {
    ...workerEnvironment(process.env),
    DATABASE_URL: url,
  });
  assert.equal(result.code, 0, result.line);
  assert.match(
    result.line,
    /^Dream succeeded \| run [a-f0-9-]+ \| read 1 \| staged 1 \| published 1$/,
  );
  await runDreamPytest(pool, owner, url);
  console.log('Dream grants, CLI and PostgreSQL checks passed.');
}
