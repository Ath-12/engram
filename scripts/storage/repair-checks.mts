import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg, { type Client, type Pool } from 'pg';
import {
  correctSource,
  ingestSource,
  LlmProviderError,
  retireSource,
  type GenerateRequest,
  type ImportProvider,
} from '../../packages/core/src/index.ts';
import { countLostNotes } from '../../packages/core/src/lost-notes.ts';
import {
  checkRepairs,
  repairNotes,
  RepairMigrationMissingError,
  RepairSourceError,
} from '../../packages/core/src/repair.ts';
import { applyMigrations } from './migrations.mts';

const migration = '0020_chunk_repairs.sql';
const denied = { code: '42501' };
const kept = (name: string) => `Synthetic ${name} rule: call the depot first.`;
const lost = (name: string) => `Synthetic ${name} rule: label every crate ✓.`;
const extra = (name: string) => `Synthetic ${name} rule: weigh the pallet.`;
const note = (text: string, supportingQuote = text) => ({
  text,
  supportingQuote,
});

// Every text gets its own direction. A "Reworded" text sits close to the kept note.
const axes = new Map<string, number>();
async function embed(text: string) {
  const name = /Synthetic (\S+) rule/u.exec(text)?.[1] ?? '';
  const close = text.startsWith('Reworded');
  const key = close ? kept(name) : text;
  if (!axes.has(key)) axes.set(key, axes.size);
  const vector = Array.from({ length: 384 }, () => 0);
  vector[axes.get(key)!] = close ? 0.95 : 1;
  if (close) vector[383] = Math.sqrt(1 - 0.95 ** 2);
  return vector;
}

type Reply = (name: string) => unknown;
function answering(reply: Reply, retryLimited = false) {
  const asked: string[] = [];
  let attempts = 0;
  const provider: ImportProvider = {
    destinations: ['fixture'],
    get attempts() {
      return attempts;
    },
    async warmLocalProviders() {},
    async generate<T>(request: GenerateRequest<T>) {
      attempts++;
      const { content } = request.messages[1];
      const name = /Synthetic (\S+) rule/u.exec(content)![1];
      const isRetry = content.includes('<dropped-notes-json>');
      if (isRetry && retryLimited) throw limited();
      if (!isRetry) asked.push(name);
      const value = isRetry ? [] : await reply(name);
      try {
        return {
          value: request.validate(value),
          provider: 'fixture',
          model: 'fake',
        };
      } catch {
        throw new LlmProviderError('providers_exhausted', 'Invalid.', true, [
          { provider: 'fixture', status: 'invalid_response' },
        ]);
      }
    },
  };
  return { provider, asked };
}

function limited(alsoInvalid = false): LlmProviderError {
  return new LlmProviderError('providers_exhausted', 'Limit.', alsoInvalid, [
    { provider: 'groq', status: 429 },
    ...(alsoInvalid
      ? [{ provider: 'local', status: 'invalid_response' as const }]
      : []),
  ]);
}

function runCommand(script: string, env: Record<string, string>) {
  const result = spawnSync(
    process.execPath,
    [
      '--experimental-transform-types',
      '--disable-warning=ExperimentalWarning',
      fileURLToPath(new URL(`../${script}.mts`, import.meta.url)),
    ],
    {
      env: { ...process.env, ...env },
      encoding: 'utf8',
      timeout: 60_000,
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

// Every table a repair could touch, including the ones it must leave alone.
async function snapshot(owner: Client) {
  const tables = [
    'sources',
    'chunks',
    'chunk_reviews',
    'memory_notes',
    'note_provenance',
    'embeddings',
    'note_brain_memberships',
    'library_state',
    'merges',
    'merge_inputs',
    'contradictions',
    'source_retirements',
    'chunk_repairs',
    'main_brain_choices',
  ];
  const contents = new Map<string, string[]>();
  for (const table of tables) {
    const { rows } = await owner.query<{ row: string }>(
      `SELECT to_jsonb(t)::text AS row FROM engram.${table} t ORDER BY 1`,
    );
    contents.set(
      table,
      rows.map(({ row }) => row),
    );
  }
  return contents;
}

function assertOnlyAdded(
  before: Map<string, string[]>,
  after: Map<string, string[]>,
  added: number,
) {
  for (const [table, rows] of before) {
    const now = new Set(after.get(table));
    if (['library_state', 'chunk_repairs'].includes(table)) continue;
    assert.ok(
      rows.every((row) => now.has(row)),
      `${table} rows changed`,
    );
    const grows = /^(?:memory_notes|note_provenance|embeddings|note_brain)/u;
    assert.equal(
      now.size - rows.length,
      grows.test(table) ? added : 0,
      `${table} growth`,
    );
  }
}

async function verifyRepairRoles(
  pool: Pool,
  owner: Client,
  databaseUrl: string,
) {
  await assert.rejects(pool.query('TABLE engram.chunk_reviews'), denied);
  await assert.rejects(pool.query('DELETE FROM engram.chunk_repairs'), denied);
  await assert.rejects(
    pool.query('UPDATE engram.chunk_repairs SET chunk_id=chunk_id'),
    denied,
  );
  await assert.rejects(
    pool.query(
      'INSERT INTO engram.chunk_repairs(chunk_id,completed_at) SELECT id,now() FROM engram.chunks',
    ),
    denied,
  );
  const { rows: columns } = await owner.query<{ name: string }>(
    `SELECT attname AS name FROM pg_attribute
    WHERE attrelid='engram.repairable_chunks'::regclass AND attnum>0`,
  );
  assert.deepEqual(columns, [{ name: 'chunk_id' }]);
  const { rows: grants } = await owner.query<{ grant: string }>(
    `SELECT DISTINCT c.relname||' '||COALESCE(r.rolname,'PUBLIC')||' '||a.privilege_type AS grant
    FROM pg_class c LEFT JOIN pg_attribute t ON t.attrelid=c.oid
    CROSS JOIN LATERAL aclexplode(c.relacl||t.attacl) a
    LEFT JOIN pg_roles r ON r.oid=a.grantee
    WHERE c.oid IN ('engram.chunk_repairs'::regclass,'engram.repairable_chunks'::regclass)
      AND a.grantee<>c.relowner ORDER BY 1`,
  );
  assert.deepEqual(
    grants.map((row) => row.grant),
    [
      'chunk_repairs engram_app INSERT',
      'chunk_repairs engram_app SELECT',
      'chunk_repairs engram_app UPDATE',
      'repairable_chunks engram_app SELECT',
    ],
  );

  const url = new URL(databaseUrl);
  url.username = 'postgres';
  const admin = new pg.Client({ connectionString: url.href });
  await admin.connect();
  try {
    for (const role of ['engram_search', 'engram_dream', 'engram_demo_web'])
      for (const relation of ['chunk_repairs', 'repairable_chunks']) {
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
            admin.query(`TABLE engram.${relation}`),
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

export async function verifyNoteRepair(
  pool: Pool,
  owner: Client,
  databaseUrl: string,
) {
  const root = await mkdtemp(
    fileURLToPath(new URL('../../.cache/note-repair-', import.meta.url)),
  );
  const file = (name: string) => join(root, 'nested', `${name}.txt`);
  const ids = new Map<string, string>();
  const content = (name: string) =>
    `${kept(name)}\n${lost(name)}\n${extra(name)}`;

  // Creates the state left by an old import: one saved note and one dropped note.
  const addDamaged = async (name: string) => {
    await writeFile(file(name), content(name));
    const { provider } = answering(() => [
      note(kept(name)),
      note(lost(name), 'Invented.'),
    ]);
    const outcome = await ingestSource(
      { sourceKey: name, relativePath: `nested/${name}.txt`, importRoot: root },
      { pool, embed, createProvider: () => provider },
    );
    assert.deepEqual(outcome.droppedNotes, { quote_not_found: 1 });
    ids.set(name, outcome.sourceId);
  };
  const repair = async (
    reply: Reply,
    maxChunks = 20,
    embedText = embed,
    {
      sourcePrefix,
      retryLimited,
    }: { sourcePrefix?: string; retryLimited?: boolean } = {},
  ) => {
    const { provider, asked } = answering(reply, retryLimited);
    const outcome = await repairNotes(
      { importRoot: root, maxChunks, sourcePrefix },
      { pool, embed: embedText, createProvider: () => provider },
    );
    return { ...outcome, asked };
  };
  const notes = async (name: string) =>
    (
      await owner.query<{
        text: string;
        start: number;
        end: number;
        brain: string;
        prompt: string;
      }>(
        `SELECT n.text,p.span_start_byte::int AS start,p.span_end_byte::int AS "end",
          b.name AS brain,n.prompt_revision AS prompt
        FROM engram.note_provenance p JOIN engram.memory_notes n ON n.id=p.note_id
        JOIN engram.embeddings e ON e.note_id=n.id AND e.is_active
        JOIN engram.note_brain_memberships m ON m.note_id=n.id JOIN engram.brains b ON b.id=m.brain_id
        WHERE p.source_id=$1 ORDER BY 2,1`,
        [ids.get(name)],
      )
    ).rows;
  const texts = async (name: string) =>
    (await notes(name)).map(({ text }) => text);
  const check = () => checkRepairs({ importRoot: root }, { pool });

  try {
    await mkdir(join(root, 'nested'));

    // Imports and counts keep working on a library that stops at 0019.
    await owner.query('DROP VIEW engram.repairable_chunks');
    await owner.query('DROP TABLE engram.chunk_repairs');
    await owner.query(
      'DELETE FROM engram.schema_migrations WHERE filename=$1',
      [migration],
    );
    await addDamaged('alpha');
    const env = { DATABASE_URL: databaseUrl, ENGRAM_IMPORT_ROOT: root };
    assert.deepEqual(runCommand('notes-repair', env), {
      status: 1,
      stdout: '',
      stderr: 'run pnpm db:migrate first\n',
    });
    await assert.rejects(check(), RepairMigrationMissingError);
    await assert.rejects(
      repair(() => []),
      RepairMigrationMissingError,
    );
    assert.equal((await countLostNotes({ pool })).repairs, undefined);
    assert.equal(runCommand('notes-lost', env).status, 0);
    assert.deepEqual(await applyMigrations(owner), [migration]);

    // Check mode only counts, and prints nothing private.
    await addDamaged('beta');
    const untouched = await snapshot(owner);
    assert.deepEqual(await check(), {
      files: 2,
      chunks: 2,
      missingFiles: 0,
      missingChunks: 0,
      sources: ['alpha', 'beta'].map((name) => ({
        id: ids.get(name)!,
        label: `${name}.txt`,
        chunks: 1,
        missing: false,
      })),
    });
    const printed = runCommand('notes-repair', env);
    assert.equal(printed.status, 0);
    assert.equal(printed.stderr, '');
    assert.match(printed.stdout, /\nFiles to repair 2 \| chunks 2\n/u);
    // Labels and short IDs are for the owner's terminal. Text and paths are not.
    for (const name of ['alpha', 'beta'])
      assert.ok(
        printed.stdout.includes(
          `\n  ${ids.get(name)!.slice(0, 8)} | 1 | ${name}.txt\n`,
        ),
      );
    for (const secret of ['Synthetic', 'nested', root, ids.get('alpha')!])
      assert.ok(!printed.stdout.includes(secret));
    assert.deepEqual(await snapshot(owner), untouched);

    // Only the missing claim is added, with its exact source bytes.
    const first = await repair(
      (name) => [
        note(lost(name)),
        note(kept(name)),
        note(`Reworded Synthetic ${name} rule: ring the depot.`, kept(name)),
        note(extra(name), 'Invented.'),
      ],
      1,
    );
    assert.equal(first.finishedChunks, 1);
    assert.equal(first.chunksLeft, 1);
    assert.equal(first.addedNotes, 1);
    assert.equal(first.repeatedNotes, 2);
    assert.deepEqual(first.droppedNotes, { quote_not_found: 1 });
    assert.deepEqual(first.asked, ['alpha']);
    const start = Buffer.byteLength(`${kept('alpha')}\n`);
    assert.deepEqual((await notes('alpha'))[1], {
      text: lost('alpha'),
      start,
      end: start + Buffer.byteLength(lost('alpha')),
      brain: 'Inbox',
      prompt: 'distillation-repair-v2',
    });
    const repaired = await snapshot(owner);
    assertOnlyAdded(untouched, repaired, 1);
    assert.equal(await readFile(file('alpha'), 'utf8'), content('alpha'));

    // An empty answer finishes a chunk. A finished chunk is never asked again.
    const empty = await repair(() => []);
    assert.deepEqual(empty.asked, ['beta']);
    assert.equal(empty.finishedChunks, 1);
    assert.equal(empty.addedNotes, 0);
    assertOnlyAdded(repaired, await snapshot(owner), 0);
    assert.deepEqual((await repair(() => [])).asked, []);

    // A provider limit keeps finished work. The next run continues after it.
    for (const name of ['gamma', 'delta', 'epsilon']) await addDamaged(name);
    const stopped = await repair((name) => {
      if (name === 'delta') throw limited(true);
      return [note(lost(name))];
    });
    assert.deepEqual(stopped.asked, ['gamma', 'delta']);
    assert.equal(stopped.finishedChunks, 1);
    assert.equal(stopped.chunksLeft, 2);
    assert.ok(stopped.stopped?.resumable);
    assert.deepEqual(await texts('delta'), [kept('delta')]);
    const continued = await repair((name) => [note(lost(name))]);
    // A chunk that stopped a run goes last, so it cannot block the others.
    assert.deepEqual(continued.asked, ['epsilon', 'delta']);
    assert.equal(continued.chunksLeft, 0);
    assert.equal(continued.stopped, undefined);
    assert.deepEqual(await texts('delta'), [kept('delta'), lost('delta')]);

    // A failure during the save leaves no partial note. The chunk stays open.
    await addDamaged('zeta');
    const beforeCrash = await snapshot(owner);
    await assert.rejects(
      repair(
        (name) => [note(lost(name)), note(extra(name))],
        20,
        async (text) =>
          text === extra('zeta')
            ? Array.from({ length: 384 }, () => 0)
            : embed(text),
      ),
    );
    assertOnlyAdded(beforeCrash, await snapshot(owner), 0);
    // A killed process leaves its claim behind until the claim expires.
    await owner.query(
      `UPDATE engram.chunk_repairs SET claim_token=gen_random_uuid(),
        claim_expires_at=clock_timestamp()+interval '1 minute' WHERE completed_at IS NULL`,
    );
    const waiting = await repair(() => []);
    assert.deepEqual(waiting.asked, []);
    assert.equal(waiting.skippedChunks, 1);
    assert.equal(waiting.chunksLeft, 1);
    await owner.query(
      `UPDATE engram.chunk_repairs SET claim_expires_at=clock_timestamp()
      WHERE completed_at IS NULL`,
    );
    assert.equal((await repair((name) => [note(lost(name))])).addedNotes, 1);

    // A limit on the quote retry leaves the whole chunk open. The next run asks
    // again and saves each note once.
    await addDamaged('omega');
    const beforeLimit = await snapshot(owner);
    const reply: Reply = (name) => [
      note(lost(name)),
      note(extra(name), 'Invented.'),
    ];
    const cut = await repair(reply, 20, embed, { retryLimited: true });
    assert.deepEqual(cut.asked, ['omega']);
    assert.ok(cut.stopped?.resumable);
    assert.equal(cut.finishedChunks, 0);
    assert.equal(cut.addedNotes, 0);
    assert.equal(cut.chunksLeft, 1);
    const afterLimit = await snapshot(owner);
    assertOnlyAdded(beforeLimit, afterLimit, 0);
    assert.deepEqual(
      afterLimit.get('library_state'),
      beforeLimit.get('library_state'),
    );
    const resumed = await repair((name) => [
      note(lost(name)),
      note(lost(name)),
      note(kept(name)),
      note(extra(name)),
    ]);
    assert.deepEqual(resumed.asked, ['omega']);
    assert.equal(resumed.addedNotes, 2);
    assert.equal(resumed.repeatedNotes, 2);
    assert.deepEqual((await repair(reply)).asked, []);
    assert.deepEqual(await texts('omega'), [
      kept('omega'),
      lost('omega'),
      extra('omega'),
    ]);
    assertOnlyAdded(beforeLimit, await snapshot(owner), 2);

    // One file can be repaired alone. A wrong or shared prefix changes nothing.
    for (const name of ['sigma', 'tau']) await addDamaged(name);
    const beforeChoice = await snapshot(owner);
    const choose = (sourcePrefix: string) =>
      repair((name) => [note(lost(name))], 20, embed, { sourcePrefix });
    for (const [prefix, matches] of [
      ['', 2],
      ['ffffffff-ffff-ffff-ffff-ffffffffffff', 0],
      // A finished file is no longer waiting.
      [ids.get('omega')!, 0],
    ] as const)
      await assert.rejects(
        choose(prefix),
        (error) =>
          error instanceof RepairSourceError && error.matches === matches,
      );
    assert.deepEqual(await snapshot(owner), beforeChoice);
    let length = 1;
    while (ids.get('sigma')!.startsWith(ids.get('tau')!.slice(0, length)))
      length++;
    const chosen = await choose(ids.get('tau')!.slice(0, length));
    assert.deepEqual(chosen.asked, ['tau']);
    assert.equal(chosen.chunksLeft, 0);
    assert.deepEqual(await texts('sigma'), [kept('sigma')]);
    assert.deepEqual((await repair((name) => [note(lost(name))])).asked, [
      'sigma',
    ]);

    // Two runs share the work without asking or saving twice.
    const pair = ['eta', 'theta'];
    for (const name of pair) await addDamaged(name);
    let arrived = 0;
    let open = () => {};
    const bothBusy = new Promise<void>((resolve) => {
      open = resolve;
    });
    const together: Reply = async (name) => {
      if (++arrived === 2) open();
      await bothBusy;
      return [note(lost(name))];
    };
    const runs = await Promise.all([repair(together), repair(together)]);
    assert.deepEqual(runs.flatMap(({ asked }) => asked).sort(), pair);
    assert.equal(
      runs.reduce((sum, { addedNotes }) => sum + addedNotes, 0),
      2,
    );
    for (const name of pair)
      assert.deepEqual(await texts(name), [kept(name), lost(name)]);

    // A correction or retirement that lands first wins. Nothing is saved.
    for (const name of ['iota', 'kappa']) await addDamaged(name);
    const beforeRetirement = await notes('kappa');
    const withdrawn = await repair(async (name) => {
      if (name === 'iota') {
        await writeFile(join(root, 'iota-new.txt'), `${content(name)}\n`);
        await correctSource(
          {
            previousSourceId: ids.get(name)!,
            reason: 'Synthetic correction',
            sourceKey: name,
            relativePath: 'iota-new.txt',
            importRoot: root,
          },
          {
            pool,
            embed,
            createProvider: () =>
              answering(() => [note(kept(name)), note(lost(name))]).provider,
          },
        );
      } else
        await retireSource(
          { sourceId: ids.get(name)!, reason: 'Synthetic retirement' },
          { pool },
        );
      return [note(lost(name))];
    });
    assert.deepEqual(withdrawn.asked, ['iota', 'kappa']);
    assert.equal(withdrawn.finishedChunks, 0);
    assert.equal(withdrawn.skippedChunks, 2);
    assert.equal(withdrawn.chunksLeft, 0);
    assert.deepEqual(await texts('iota'), [kept('iota')]);
    assert.deepEqual(await notes('kappa'), beforeRetirement);

    // An unusable answer is recorded separately and does not repeat.
    await addDamaged('lambda');
    const unusable = await repair(() => 'not an array');
    assert.equal(unusable.finishedChunks, 1);
    assert.equal(unusable.unusableAnswers, 1);
    assert.deepEqual((await repair(() => [])).asked, []);

    // Changed and missing files are counted and skipped.
    for (const name of ['mu', 'nu', 'xi']) await addDamaged(name);
    await writeFile(file('mu'), `${content('mu')} changed`);
    await rm(file('nu'));
    const counted = {
      files: 1,
      chunks: 1,
      missingFiles: 2,
      missingChunks: 2,
    };
    const { sources, ...counts } = await check();
    assert.deepEqual(counts, counted);
    assert.deepEqual(
      sources.map(({ label, missing }) => [label, missing]),
      [
        ['mu.txt', true],
        ['nu.txt', true],
        ['xi.txt', false],
      ],
    );
    const partial = await repair((name) => [note(lost(name))]);
    assert.deepEqual(partial.asked, ['xi']);
    assert.equal(partial.missingFiles, 2);
    assert.equal(partial.missingChunks, 2);
    assert.equal(partial.chunksLeft, 0);

    const { rows, repairs } = await countLostNotes({ pool });
    // Repaired: alpha, beta, gamma, delta, epsilon, zeta, omega, sigma, tau,
    // eta, theta and xi.
    assert.deepEqual(repairs, {
      repairedChunks: 12,
      addedNotes: 12,
      droppedNotes: 1,
      unusableChunks: 1,
      remainingChunks: 2,
    });
    const total = rows.find(({ reason }) => reason === 'total')!;
    assert.equal(total.droppedNotes, 15);
    assert.match(
      runCommand('notes-lost', env).stdout,
      /^Dropped notes 15 [\s\S]*\nRepaired chunks 12 \| notes added 12 \| dropped again 1\n/u,
    );
    await verifyRepairRoles(pool, owner, databaseUrl);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  console.log(
    'Repair checks passed: check mode, added notes, repeats, limits, one chosen file, crashes, two runs, retired and missing files, roles and a library without 0020.',
  );
}
