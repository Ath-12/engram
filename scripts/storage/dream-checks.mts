import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import type { Client, Pool } from 'pg';
import { embeddingModel } from '../../packages/core/src/embed.node.ts';
import {
  addManualNote,
  resolveContradiction,
  listOpenContradictions,
  ContradictionError,
  correctSource,
  ingestSource,
  searchMemory,
  getBrain,
  listBrains,
} from '../../packages/core/src/index.ts';
import { readImportResult } from '../../packages/core/src/ingest-store.ts';
import { verifyContradictionVisibility } from '../../packages/mcp/test/stdio-checks.ts';
import { fixtureProvider } from '../../packages/mcp/test/stdio-server.ts';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import { retireSource } from '../../packages/core/src/source-lifecycle.ts';
import {
  handleProviderRequest,
  DREAM_PROVIDER_ATTEMPT_LIMIT,
  runDreamCli,
  workerEnvironment,
} from '../dream.mts';

const functions = [
  "start_dream_run('fixture','fixture','mean')",
  'read_dream_input(NULL::uuid)',
  "stage_dream_memberships(NULL::uuid,'[]'::jsonb)",
  "stage_dream_pair_verdicts(NULL::uuid,4,'[]'::jsonb,0)",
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
      /(?<!engram\.)\b(dream_runs|library_state|dream_memberships|eligible_note_vectors|dream_staged_inputs|merges|merge_inputs|original_dream_vectors|memory_notes|embeddings|note_provenance|note_brain_memberships|claim_pair_verdicts|contradictions)\b/i,
    );
    assert.deepEqual(
      [row.allowed, row.inherited, row.searchable],
      [true, false, false],
    );
  }
}

async function verifyDreamGrants(pool: Pool, owner: Client) {
  await verifyDreamFunctionDefinitions(owner);
  const { rows: tables } = await owner.query<{
    table_name: string;
    relation: string;
    columns: string[];
  }>(`SELECT table_name, format('%I.%I', table_schema, table_name) AS relation,
       array_agg(quote_ident(column_name) ORDER BY ordinal_position) AS columns
     FROM information_schema.columns JOIN information_schema.tables USING (table_schema, table_name)
     WHERE table_schema='engram' AND table_type='BASE TABLE'
     GROUP BY table_schema, table_name ORDER BY table_name`);
  const appUpdates = new Map([
    ['sources', ['ingest_state', 'published_at']],
    [
      'chunks',
      [
        'processing_state',
        'provider',
        'model',
        'claim_token',
        'claim_expires_at',
      ],
    ],
    ['embeddings', ['is_active']],
    ['library_state', ['revision']],
  ]);
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    async function denied(sql: string) {
      await db.query('SAVEPOINT denied');
      await assert.rejects(db.query(sql), { code: '42501' }, sql);
      await db.query('ROLLBACK TO SAVEPOINT denied');
      await db.query('RELEASE SAVEPOINT denied');
    }
    for (const role of ['engram_dream', 'engram_search', 'engram_app']) {
      await db.query(`SET LOCAL ROLE ${role}`);
      for (const table of ['merges', 'merge_inputs', 'dream_staged_inputs']) {
        await denied('INSERT INTO engram.' + table + ' DEFAULT VALUES');
        if (role !== 'engram_dream' || table === 'dream_staged_inputs')
          await denied('SELECT * FROM engram.' + table);
        else await db.query('SELECT * FROM engram.' + table);
      }
      await denied('INSERT INTO engram.contradictions DEFAULT VALUES');
      if (role !== 'engram_app')
        await denied("SELECT * FROM engram.resolve_contradiction(NULL,'test')");
      else {
        assert.equal(
          (
            await db.query(
              "SELECT * FROM engram.resolve_contradiction(NULL,'test')",
            )
          ).rowCount,
          0,
        );
      }
      await denied('INSERT INTO engram.claim_pair_verdicts DEFAULT VALUES');
      if (role === 'engram_dream')
        await db.query('SELECT * FROM engram.claim_pair_verdicts');
      else await denied('SELECT * FROM engram.claim_pair_verdicts');
      for (const { table_name, relation, columns } of tables) {
        await denied(`TRUNCATE ${relation}`);
        await denied(`DELETE FROM ${relation} WHERE false`);
        const writable =
          role === 'engram_app' ? (appUpdates.get(table_name) ?? []) : [];
        for (const column of columns) {
          if (!writable.includes(column)) {
            await denied(
              `UPDATE ${relation} SET ${column}=DEFAULT WHERE false`,
            );
          }
        }
      }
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
    }
    for (const statement of [
      "INSERT INTO engram.source_retirements(source_id,reason) VALUES(gen_random_uuid(),'fixture')",
      'SELECT id FROM engram.sources FOR NO KEY UPDATE',
      'SELECT * FROM engram.schema_migrations',
      'CREATE TABLE engram.forbidden(id int)',
    ])
      await denied(statement);
  } finally {
    await db.query('ROLLBACK');
    db.release();
  }
}

export async function seedDreamFixture(pool: Pool) {
  const note = await addManualNote(
    {
      requestId: randomUUID(),
      text: 'Acorn stores private notes.',
      sourceLabel: 'Fixture',
    },
    {
      pool,
      embed: async () => [0.6, 0.8, ...Array<number>(382).fill(0)],
    },
  );
  return note;
}

const vector = (x: number, y: number) => [x, y, ...Array<number>(382).fill(0)];
const advice = 'For Acorn, name the specific problem in the subject line.';
const variants: Record<string, string> = {
  a: advice,
  b: 'In the subject line for Acorn, name the specific problem.',
  c: 'Name the specific problem in your subject line for Acorn.',
  qualified:
    'For first-time outreach about Acorn, name the specific problem in the subject line.',
  other: 'Other brain note.',
  opposite: 'Avoid naming the problem.',
  conflict: 'For Acorn, avoid naming the specific problem in the subject line.',
  'video-a': 'The video uses automatic captions.',
  'video-b': 'The video uses automatic captions.',
  'curriculum-a': 'The curriculum covers more than ten AI tools.',
  'curriculum-b': 'The curriculum covers more than ten AI tools.',
  'named-a': 'The Acorn curriculum covers more than ten AI tools.',
  'named-b': 'The Acorn curriculum covers more than ten AI tools.',
};

async function seedMergeFixture(pool: Pool, owner: Client, kind: string) {
  const text = variants[kind];
  const note = await addManualNote(
    {
      requestId: randomUUID(),
      text,
      sourceLabel: kind,
      locator: 'locator-' + kind,
    },
    {
      pool,
      embed: async () =>
        kind === 'conflict'
          ? vector(0.8, 0.6)
          : kind === 'b'
            ? vector(0.96, 0.28)
            : kind === 'opposite'
              ? vector(0.6, 0.8)
              : vector(1, 0),
    },
  );
  if (kind === 'other') {
    const brain = await owner.query(
      "INSERT INTO engram.brains(name) VALUES('Other') ON CONFLICT(name) DO UPDATE SET name=EXCLUDED.name RETURNING id",
    );
    note.brainId = brain.rows[0].id;
    await owner.query(
      'UPDATE engram.note_brain_memberships SET brain_id=$1 WHERE note_id=$2',
      [note.brainId, note.noteId],
    );
  }
  return {
    ...note,
    text,
    tokens: countTokens(text),
    locator: 'locator-' + kind,
  };
}

async function importFixture(pool: Pool, previousSourceId?: string) {
  const importRoot = await mkdtemp(
    fileURLToPath(new URL('../../.cache/merge-', import.meta.url)),
  );
  try {
    const input = {
      importRoot,
      relativePath: 'note.md',
      sourceKey: 'merge-fixture',
    };
    await writeFile(
      join(importRoot, input.relativePath),
      previousSourceId ? 'New advice.' : advice,
    );
    const runtime = {
      pool,
      embed: async () => vector(1, 0),
      createProvider: () => fixtureProvider(),
    };
    return previousSourceId
      ? await correctSource(
          { ...input, previousSourceId, reason: 'Synthetic correction' },
          runtime,
        )
      : await ingestSource(input, runtime);
  } finally {
    await rm(importRoot, { recursive: true, force: true });
  }
}

async function captureMergeSearch(pool: Pool, brain_id?: string) {
  const { search_id, ...result } = await searchMemory(
    { query: 'subject line', brain_id, k: 20 },
    { pool, embed: async () => vector(1, 0) },
  );
  assert.ok(search_id);
  const brains = await listBrains({}, { pool });
  const details = result.brain
    ? await getBrain({ brain_id: result.brain.id }, { pool })
    : null;
  return { ...result, brains: brains.brains, details };
}

async function inspectMergeHistory(owner: Client) {
  return (
    await owner.query(`SELECT m.id,m.run_id,m.result_note_id,m.representative_note_id,
    n.text, e.embedding::text AS vector, e.model_id,e.model_revision,e.pooling,
    ARRAY(SELECT input_note_id FROM engram.merge_inputs i WHERE i.merge_id=m.id ORDER BY 1) AS inputs,
    ARRAY(SELECT source_id FROM engram.note_provenance WHERE note_id=m.result_note_id ORDER BY 1) AS sources
    FROM engram.merges m JOIN engram.memory_notes n ON n.id=m.result_note_id
    JOIN engram.embeddings e ON e.note_id=n.id AND e.is_active ORDER BY m.id`)
  ).rows;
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
    case 'seed':
      return seedMergeFixture(pool, owner, id);
    case 'import':
      return importFixture(pool);
    case 'correct':
      return importFixture(pool, id);
    case 'importCount':
      return (await readImportResult(pool, id)).noteCount;
    case 'search':
      return captureMergeSearch(pool, id === 'None' ? undefined : id);
    case 'countTokens':
      return countTokens(id);
    case 'history':
      return inspectMergeHistory(owner);
    case 'clearVerdicts':
      await owner.query('TRUNCATE engram.claim_pair_verdicts');
      return true;
    case 'verdictCounts':
      return (
        await owner.query(`SELECT
        count(*) FILTER (WHERE equivalent)::int AS accepted,
        count(*) FILTER (WHERE NOT equivalent)::int AS rejected
        FROM engram.claim_pair_verdicts`)
      ).rows[0];
    case 'renameSource':
      await owner.query(
        "UPDATE engram.sources SET display_label='Renamed source' WHERE id=$1",
        [id],
      );
      return true;
    case 'log':
      return (
        await owner.query(
          `SELECT l.id,l.tokens_returned,l.whole_library_tokens::int,
        l.searched_brain_tokens::int,i.rank,i.note_id
        FROM engram.retrieval_logs l JOIN engram.retrieval_log_items i ON i.retrieval_id=l.id
        WHERE i.note_id=$1 ORDER BY l.id`,
          [id],
        )
      ).rows;
    case 'originals':
      return (
        await owner.query(`SELECT n.*,e.embedding::text AS vector,e.model_id,e.model_revision,e.pooling,
        p.source_id,p.chunk_id,p.span_start_byte,p.span_end_byte,b.brain_id
        FROM engram.memory_notes n JOIN engram.embeddings e ON e.note_id=n.id
        JOIN engram.note_provenance p USING(note_id) JOIN engram.note_brain_memberships b USING(note_id)
        WHERE n.creation_method<>'merged' ORDER BY n.id,p.chunk_id`)
      ).rows;
    case 'list': {
      const rows = await listOpenContradictions({ pool });
      for (const row of rows) {
        assert.ok(row.leftSources > 0 && row.rightSources > 0);
        assert.ok(row.leftId < row.rightId);
      }
      return rows.map((row) => row.id);
    }
    case 'flags':
      return (
        await owner.query('SELECT * FROM engram.contradictions ORDER BY id')
      ).rows;
    case 'resolve': {
      const input = { flagId: id, reason: 'Reviewed fixture' };
      await assert.rejects(
        resolveContradiction({ ...input, reason: '  ' }, { pool }),
        ContradictionError,
      );
      assert.equal((await resolveContradiction(input, { pool })).id, id);
      await assert.rejects(
        resolveContradiction({ ...input, reason: 'Overwrite' }, { pool }),
        ContradictionError,
      );
      return true;
    }
    case 'restore':
      await owner.query(
        'DELETE FROM engram.source_retirements WHERE source_id=$1',
        [id],
      );
      await owner.query(
        'UPDATE engram.library_state SET revision=revision+1 WHERE singleton',
      );
      return true;
    case 'flag':
      await owner.query(
        "INSERT INTO engram.contradictions(left_note_id,right_note_id,rationale) VALUES ($1,$2,'Fixture')",
        id.split(',').sort(),
      );
      return true;
    case 'share': {
      const [a, b] = id.split(',');
      await owner.query(
        'INSERT INTO engram.note_provenance SELECT $1,source_id,chunk_id,span_start_byte,span_end_byte FROM engram.note_provenance WHERE note_id=$2',
        [a, b],
      );
      return true;
    }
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
    case 'reembed':
      await owner.query(
        `WITH previous AS (
          UPDATE engram.embeddings e SET is_active=false
          FROM engram.memory_notes n
          WHERE e.note_id=n.id AND n.creation_method<>'merged' AND e.is_active
          RETURNING e.*
        )
        INSERT INTO engram.embeddings(note_id,model_id,model_revision,pooling,embedding)
        SELECT note_id,model_id,$1,pooling,$2 FROM previous
        ON CONFLICT (note_id,model_id,model_revision,pooling) DO UPDATE SET is_active=true`,
        [id, JSON.stringify(vector(0.96, -0.28))],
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

function fakeClaimVerdict(prompt: string, instructions: string, mode: string) {
  if (mode === 'timeout')
    throw new DOMException('Synthetic timeout', 'TimeoutError');
  if (mode === 'invalid') return { verdict: 'maybe' };
  if (mode === 'reject') return { verdict: 'unrelated' };
  if (mode === 'always-equivalent') return { verdict: 'equivalent' };
  if (prompt === 'synthetic') return { verdict: 'equivalent' };
  const payload = JSON.parse(prompt);
  const claims: string[] = Array.isArray(payload)
    ? payload
    : payload.claims.map((claim: { text: string }) => claim.text);
  assert.equal(claims.length, 2);
  if (claims.includes(variants.conflict) || mode === 'force-conflict') {
    const unnamed = mode === 'force-conflict';
    assert.match(instructions, /right_condition/);
    return {
      verdict: 'incompatible',
      left: unnamed ? 'The video' : 'Acorn',
      right: unnamed ? 'The video' : 'Acorn',
      left_condition:
        claims[0] === variants.qualified
          ? 'first-time outreach'
          : 'none stated',
      right_condition:
        claims[1] === variants.qualified
          ? 'first-time outreach'
          : 'none stated',
      rationale: 'Opposite advice for Acorn.',
    };
  }
  if (
    mode !== 'legacy' &&
    instructions.includes('unresolved references') &&
    !Array.isArray(payload)
  ) {
    const [left, right] = payload.claims;
    if (left.source_labels[0] !== right.source_labels[0]) {
      assert.equal(payload.same_sources, false);
      if (claims.some((claim) => /^The (?:video|curriculum)\b/.test(claim)))
        return { verdict: 'unrelated' };
    }
  }
  return {
    verdict: claims.includes(variants.qualified) ? 'unrelated' : 'equivalent',
  };
}

function fakeGrounding(prompt: string) {
  const { claims } = JSON.parse(prompt) as { claims: { text: string }[] };
  const [left, right] = claims.map(
    ({ text }) =>
      text.match(/\bAcorn\b/i)?.[0] ??
      text.match(/^The (?:video|curriculum)\b/i)?.[0] ??
      'none',
  );
  return { left, right };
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
  let mode = 'normal';
  let calls = 0;
  try {
    reply({ url, model: embeddingModel });
    for await (const line of lines) {
      if (line.startsWith('{"type": "generate"')) {
        const request = JSON.parse(line);
        if (request.operation === 'claim_check') calls++;
        reply(
          await handleProviderRequest(request, () => ({
            async generate({ messages, temperature, validate }) {
              if (request.operation !== 'label') assert.equal(temperature, 0);
              const value =
                request.operation === 'label'
                  ? { label: 'Outreach' }
                  : request.operation === 'entity_grounding'
                    ? fakeGrounding(request.prompt)
                    : mode === 'flip-conflict' && calls > 1
                      ? { verdict: 'unrelated' }
                      : mode === 'flipping'
                        ? { verdict: calls === 1 ? 'unrelated' : 'equivalent' }
                        : fakeClaimVerdict(
                            request.prompt,
                            messages[0].content,
                            mode,
                          );
              return {
                provider: 'fixture',
                model: 'fixture',
                value: validate(value),
              };
            },
          })),
        );
      } else if (line.startsWith('@@fixture ')) {
        const request: Request = JSON.parse(line.slice(10));
        if (request.action === 'reset' || request.action === 'mode') {
          mode = request.action === 'reset' ? 'normal' : request.id;
          calls = 0;
        }
        if (request.action === 'mode' || request.action === 'calls')
          reply(calls);
        else if (request.action === 'mcp')
          reply(await verifyContradictionVisibility(url, request.id, pool));
        else reply(await handleFixtureRequest(request, pool, owner));
      } else if (line) console.log(line.replaceAll(url, '[fixture]'));
    }
    assert.equal(await finished, 0, 'Dream storage pytest failed');
  } finally {
    child.stdin.end();
    if (child.exitCode === null) child.kill();
  }
}

async function verifyDreamAttemptBudget(
  pool: Pool,
  owner: Client,
  url: string,
) {
  await handleFixtureRequest({ action: 'reset', id: '' }, pool, owner);
  for (let i = 0; i < 10; i++) await seedMergeFixture(pool, owner, 'a');

  let attempts = 0;
  let retry = true;
  const server = createServer(async (req, res) => {
    attempts++;
    const message = JSON.parse(await text(req)).messages[0].content;
    if (retry && attempts % 3 !== 0) {
      res.writeHead(503, { 'Retry-After': '0' }).end();
      return;
    }
    const value = message.includes('Return JSON with keys left and right')
      ? { left: 'Acorn', right: 'Acorn' }
      : { verdict: retry ? 'equivalent' : 'unrelated' };
    res.end(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify(value) } }],
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const env = {
      ...workerEnvironment(process.env),
      DATABASE_URL: url,
      LLM_PROVIDERS: 'fixture',
      FIXTURE_BASE_URL: 'http://127.0.0.1:' + address.port,
      FIXTURE_MODEL: 'fixture',
    };
    const first = await runDreamCli([], env);
    assert.equal(first.code, 0, first.line);
    const completed = Math.floor(DREAM_PROVIDER_ATTEMPT_LIMIT / 9);
    const deferred = 45 - completed;
    assert.equal(attempts, DREAM_PROVIDER_ATTEMPT_LIMIT);
    assert.ok(
      first.line.endsWith(
        `deferred ${deferred} | attempts ${DREAM_PROVIDER_ATTEMPT_LIMIT}`,
      ),
      first.line,
    );
    assert.deepEqual(
      await handleFixtureRequest(
        { action: 'verdictCounts', id: '' },
        pool,
        owner,
      ),
      { accepted: completed, rejected: 0 },
    );

    retry = false;
    attempts = 0;
    const second = await runDreamCli([], env);
    assert.equal(second.code, 0, second.line);
    assert.equal(attempts, deferred);
    assert.ok(
      second.line.endsWith(`deferred 0 | attempts ${deferred}`),
      second.line,
    );
    assert.deepEqual(
      await handleFixtureRequest(
        { action: 'verdictCounts', id: '' },
        pool,
        owner,
      ),
      { accepted: completed, rejected: deferred },
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

export async function verifyDreamRunner(
  pool: Pool,
  owner: Client,
  url: string,
) {
  await verifyDreamGrants(pool, owner);
  await runDreamPytest(pool, owner, url);
  await handleFixtureRequest({ action: 'reset', id: '' }, pool, owner);
  await seedDreamFixture(pool);
  const result = await runDreamCli([], {
    ...workerEnvironment(process.env),
    DATABASE_URL: url,
  });
  assert.equal(result.code, 0, result.line);
  assert.match(
    result.line,
    /^Dream succeeded \| run [a-f0-9-]+ \| read 1 \| staged 1 \| published 1 \| deferred 0 \| attempts 0$/,
  );
  await verifyDreamAttemptBudget(pool, owner, url);
  console.log(
    'Dream grants, CLI, attempt budget and PostgreSQL checks passed.',
  );
}
