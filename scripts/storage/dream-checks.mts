import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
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
  loadBrainMap,
  loadMapLabelTexts,
} from '../../packages/core/src/index.ts';
import { readImportResult } from '../../packages/core/src/ingest-store.ts';
import {
  readBrainMetadataNames,
  verifyContradictionVisibility,
  verifyNamedBrains,
} from '../../packages/mcp/test/stdio-checks.ts';
import { fixtureProvider } from '../../packages/mcp/test/stdio-server.ts';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import { LlmProviderError } from '../../packages/core/src/provider.ts';
import { retireSource } from '../../packages/core/src/source-lifecycle.ts';
import {
  handleProviderRequest,
  runDreamCli,
  workerEnvironment,
} from '../dream.mts';

const functions = [
  "start_dream_run('fixture','fixture','mean')",
  'read_dream_input(NULL::uuid)',
  'read_previous_dream_layout(NULL::uuid,1)',
  "stage_dream_memberships(NULL::uuid,'[]'::jsonb)",
  "stage_dream_pair_verdicts(NULL::uuid,6,'[]'::jsonb,0)",
  "stage_dream_brains(NULL::uuid,'{}'::jsonb,'[]'::jsonb)",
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
      /(?<!engram\.)\b(dream_runs|library_state|dream_memberships|eligible_note_vectors|dream_staged_inputs|merges|merge_inputs|original_dream_vectors|memory_notes|embeddings|note_provenance|note_brain_memberships|claim_pair_verdicts|contradictions|note_layout)\b/i,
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
    [
      'chunk_repairs',
      [
        'claim_token',
        'claim_expires_at',
        'completed_at',
        'added_notes',
        'dropped_notes',
        'usable_answer',
        'provider',
        'model',
      ],
    ],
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
    // Postgres quotes a column name that is also a keyword.
    ['main_brains', ['name', 'description', '"position"', 'removed_at']],
    ['main_brain_runs', ['undone_at']],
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
      await denied('SELECT paths FROM engram.source_import_paths');
      await denied('SELECT * FROM engram.note_layout');
      await denied('INSERT INTO engram.note_layout DEFAULT VALUES');
      if (role === 'engram_search')
        await db.query('TABLE engram.current_note_layout');
      else await denied('TABLE engram.current_note_layout');
      const { rows: grants } = await db.query(
        "SELECT has_table_privilege(current_user,'engram.current_note_layout','INSERT,UPDATE,DELETE') AS writable",
      );
      assert.equal(grants[0].writable, false);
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
      'dream_brains',
      'brains',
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
  'acorn-returns': 'Acorn permits returns.',
  'birch-returns': 'Birch permits returns.',
  'new-orders': 'Acorn permits returns for new orders only.',
  renewals: 'Acorn permits returns for renewals only.',
  'india-only': 'Cedar permits returns for online orders placed in India only.',
  'canada-only':
    'Cedar permits returns for online orders placed in Canada only.',
  'elm-relay': 'Elm uses Relay to send shipping updates.',
  'birch-relay': 'Birch uses Relay to send shipping updates.',
};

async function seedMergeFixture(
  pool: Pool,
  owner: Client,
  kind: string,
  pair?: { index: number; brainId: string },
) {
  const text = variants[kind];
  const note = await addManualNote(
    {
      requestId: randomUUID(),
      text,
      sourceLabel: pair ? `${kind}-${pair.index}` : kind,
      locator: 'locator-' + kind,
    },
    {
      pool,
      embed: async () =>
        pair
          ? vector(1, 0)
          : kind === 'conflict'
            ? vector(0.8, 0.6)
            : kind === 'b'
              ? vector(0.96, 0.28)
              : kind === 'opposite'
                ? vector(0.6, 0.8)
                : vector(1, 0),
    },
  );
  if (pair) note.brainId = pair.brainId;
  if (kind === 'other') {
    const brain = await owner.query(
      "INSERT INTO engram.brains(name) VALUES('Other') ON CONFLICT(name) DO UPDATE SET name=EXCLUDED.name RETURNING id",
    );
    note.brainId = brain.rows[0].id;
  }
  if (pair || kind === 'other') {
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

async function importFixture(
  pool: Pool,
  previousSourceId?: string,
  relativePath = 'note.md',
) {
  const importRoot = await mkdtemp(
    fileURLToPath(new URL('../../.cache/merge-', import.meta.url)),
  );
  try {
    const input = {
      importRoot,
      relativePath,
      sourceKey: 'merge-fixture',
    };
    const fixturePath = join(importRoot, relativePath);
    await mkdir(dirname(fixturePath), { recursive: true });
    await writeFile(fixturePath, previousSourceId ? 'New advice.' : advice);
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
  const detailId = result.brain?.id ?? result.notes[0]?.brain_id;
  const details = detailId
    ? await getBrain({ brain_id: detailId }, { pool })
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
      await owner.query('DELETE FROM engram.brains WHERE automatic');
      await owner.query(
        'INSERT INTO engram.library_state(singleton) VALUES(true)',
      );
      return true;
    case 'add':
      return seedDreamFixture(pool);
    case 'lecture-files': {
      // Each weak subtopic is invisible to global grouping. Six notes share a source.
      for (let file = 0; file < 12; file++) {
        let first = '';
        for (let i = 0; i < 6; i++) {
          const note = await addManualNote(
            {
              requestId: randomUUID(),
              text: `Lesson ${file} section ${i}.\n` + 'Synthetic '.repeat(19),
              sourceLabel: `internal/archive-${file}.md`,
            },
            {
              pool,
              embed: async () => {
                const v = Array<number>(384).fill(0);
                v[file] = Math.sqrt(0.18);
                v[12 + 6 * file + i] = Math.sqrt(0.82);
                return v;
              },
            },
          );
          if (!first) first = note.noteId;
          else
            await owner.query(
              `UPDATE engram.note_provenance AS target
              SET source_id=original.source_id,chunk_id=original.chunk_id,
                span_start_byte=original.span_start_byte,span_end_byte=original.span_end_byte
              FROM engram.note_provenance AS original WHERE target.note_id=$1 AND original.note_id=$2`,
              [note.noteId, first],
            );
        }
      }
      return true;
    }
    case 'identity-topics': {
      const groups: string[][] = [];
      for (let group = 0; group < 4; group++) {
        const ids = [];
        for (let i = 1; i <= 6; i++) {
          const angle = (group * 6 + i) / 1000;
          const note = await addManualNote(
            {
              text: `Synthetic identity topic ${group}, note ${i}.`,
              sourceLabel: 'Synthetic identity fixture',
              requestId: randomUUID(),
            },
            {
              pool,
              embed: async () =>
                group === 3
                  ? vector(0, 1)
                  : vector(Math.cos(angle), Math.sin(angle)),
            },
          );
          ids.push(note.noteId);
        }
        groups.push(ids);
      }
      return groups;
    }
    case 'identity-vectors': {
      const { groups, split } = JSON.parse(id) as {
        groups: string[][];
        split: boolean;
      };
      for (const group of [1, 2]) {
        for (const [i, noteId] of groups[group].entries()) {
          const angle = (group * 6 + i + 1) / 1000;
          const embedding = split
            ? Array.from({ length: 384 }, (_, axis) =>
                axis === group + 1
                  ? Math.cos(angle)
                  : axis === 0
                    ? Math.sin(angle)
                    : 0,
              )
            : vector(Math.cos(angle), Math.sin(angle));
          await owner.query(
            'UPDATE engram.embeddings SET embedding=$1 WHERE note_id=$2',
            [JSON.stringify(embedding), noteId],
          );
        }
      }
      await owner.query(
        'UPDATE engram.library_state SET revision=revision+1 WHERE singleton',
      );
      return true;
    }
    case 'topics': {
      const notes = [];
      for (const topic of ['Outreach', 'Gardening']) {
        for (let i = 1; i <= (id === 'budget' ? 7 : 5); i++) {
          const text = topic + ' lesson ' + i + '.';
          const angle = i / 100;
          const x = Math.cos(angle),
            y = Math.sin(angle);
          const note = await addManualNote(
            {
              text,
              sourceLabel: 'private-topic-' + topic + i + (i % 2 ? '.md' : ''),
              requestId: randomUUID(),
            },
            {
              pool,
              embed: async () =>
                topic === 'Outreach' ? vector(x, y) : vector(y, x),
            },
          );
          notes.push({ ...note, topic, tokens: countTokens(text) });
        }
      }
      return notes;
    }
    case 'seed':
      return seedMergeFixture(pool, owner, id);
    case 'shared-subjects': {
      const left = await seedMergeFixture(pool, owner, 'acorn-returns');
      const right = await seedMergeFixture(pool, owner, 'birch-returns');
      await owner.query(
        `UPDATE engram.note_provenance AS target
         SET source_id=original.source_id,chunk_id=original.chunk_id,
             span_start_byte=original.span_start_byte,span_end_byte=original.span_end_byte
         FROM engram.note_provenance AS original
         WHERE target.note_id=$1 AND original.note_id=$2`,
        [right.noteId, left.noteId],
      );
      return [left, { ...right, sourceId: left.sourceId }];
    }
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
    case 'layout-history-count':
      return (
        await owner.query(
          'SELECT count(*)::int AS count FROM engram.note_layout WHERE run_id=$1',
          [id],
        )
      ).rows[0].count;
    case 'clearVerdicts':
      await owner.query('TRUNCATE engram.claim_pair_verdicts');
      return true;
    case 'acceptUnderPriorPolicy': {
      const [policy, left, right, digest] = JSON.parse(id) as [
        number,
        string,
        string,
        string,
      ];
      await owner.query(
        `INSERT INTO engram.claim_pair_verdicts
           (policy_version,left_note_id,right_note_id,input_digest,equivalent,verdict)
         VALUES ($1,$2,$3,decode($4,'hex'),true,'equivalent')`,
        [policy, left, right, digest],
      );
      return true;
    }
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
  if (prompt === 'synthetic') return { verdict: 'unrelated' };
  const payload = JSON.parse(prompt) as {
    same_sources: boolean;
    claims: { text: string; source_labels: string[] }[];
  };
  const claims = payload.claims.map((claim) => claim.text);
  assert.equal(claims.length, 2);
  if (['omit-scope', 'partial-scope', 'shared-infrastructure'].includes(mode)) {
    const [subject, qualifier] =
      mode === 'omit-scope'
        ? ['Acorn', 'none stated']
        : mode === 'partial-scope'
          ? ['Cedar', 'online orders']
          : ['Relay', 'none stated'];
    const qualifiers = qualifier === 'none stated' ? [] : [qualifier];
    return {
      verdict: 'equivalent',
      left: subject,
      right: subject,
      left_claim: claims[0],
      right_claim: claims[1],
      left_qualifiers: qualifiers,
      right_qualifiers: qualifiers,
    };
  }
  const qualifiers = (claim: string) =>
    claim.match(
      /first-time outreach about Acorn|(?:new orders|renewals) only/g,
    ) ?? [];
  const subject = (claim: string) =>
    claim.match(/\b(?:Acorn|Birch)\b/)?.[0] ?? 'none';
  const evidence = {
    left: subject(claims[0]),
    right: subject(claims[1]),
    left_claim: claims[0],
    right_claim: claims[1],
    left_qualifiers: qualifiers(claims[0]),
    right_qualifiers: qualifiers(claims[1]),
  };
  if (mode === 'always-equivalent') {
    return { verdict: 'equivalent', ...evidence };
  }
  if (claims.includes(variants.conflict) || mode === 'force-conflict') {
    const unnamed = mode === 'force-conflict';
    assert.match(instructions, /right_qualifiers/);
    return {
      verdict: 'incompatible',
      ...evidence,
      left: unnamed ? 'The video' : evidence.left,
      right: unnamed ? 'The video' : evidence.right,
      rationale: 'Opposite advice for Acorn.',
    };
  }
  if (mode !== 'legacy' && instructions.includes('unresolved references')) {
    const [left, right] = payload.claims;
    if (left.source_labels[0] !== right.source_labels[0]) {
      assert.equal(payload.same_sources, false);
      if (claims.some((claim) => /^The (?:video|curriculum)\b/.test(claim)))
        return { verdict: 'unrelated' };
    }
  }
  return claims.includes(variants.qualified)
    ? { verdict: 'unrelated' }
    : { verdict: 'equivalent', ...evidence };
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
                  ? {
                      label: request.prompt.includes('Gardening')
                        ? 'Gardening'
                        : 'Outreach',
                    }
                  : (mode === 'flip-conflict' && calls > 1) ||
                      (mode === 'flipping' && calls === 1)
                    ? { verdict: 'unrelated' }
                    : fakeClaimVerdict(
                        request.prompt,
                        messages[0].content,
                        mode,
                      );
              return {
                provider: 'fixture',
                model: 'fixture',
                value: (() => {
                  try {
                    return validate(value);
                  } catch {
                    throw new LlmProviderError(
                      'providers_exhausted',
                      'Synthetic invalid output',
                      true,
                    );
                  }
                })(),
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
        else if (request.action === 'named-mcp') {
          await verifyNamedBrains(url);
          reply(true);
        } else if (request.action === 'mcp')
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
  // One pair per brain gives exactly 28 eligible pairs. Either verdict must
  // account for part of the first 20 completions, regardless of UUID order.
  const pairs: {
    notes: string[];
    verdict: 'equivalent' | 'incompatible';
  }[] = [];
  for (let index = 0; index < 28; index++) {
    const {
      rows: [brain],
    } = await owner.query<{ id: string }>(
      'INSERT INTO engram.brains(name) VALUES($1) RETURNING id',
      [`Budget fixture ${index}`],
    );
    const pair = { index, brainId: brain.id };
    const conflict = index % 2 === 1;
    const first = await seedMergeFixture(pool, owner, 'a', pair);
    const second = await seedMergeFixture(
      pool,
      owner,
      conflict ? 'conflict' : 'b',
      pair,
    );
    pairs.push({
      notes: [first.noteId, second.noteId].sort(),
      verdict: conflict ? 'incompatible' : 'equivalent',
    });
  }

  const attempts: number[] = [];
  const replies: number[] = [];
  let retry = true;
  const server = createServer(async (req, res) => {
    const [system, user] = JSON.parse(await text(req)).messages;
    const { claims } = JSON.parse(user.content) as {
      claims: { source_labels: string[] }[];
    };
    const index = Number(claims[0].source_labels[0].split('-').at(-1));
    attempts.push(index);
    // The first two calls succeed immediately. Retrying twice per subsequent
    // call leaves attempt 120 on the confirmation of pair 21.
    if (retry && attempts.length > 2 && (attempts.length - 2) % 3 !== 0) {
      res.writeHead(503, { 'Retry-After': '0' }).end();
      return;
    }
    replies.push(index);
    const value = fakeClaimVerdict(user.content, system.content, 'normal');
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
    assert.equal(attempts.length, 120);
    assert.equal(replies.length, 41);
    const interrupted = replies[40];
    const completed = [...new Set(replies.slice(0, 40))];
    assert.equal(completed.length, 20);
    assert.deepEqual(
      replies.slice(0, 40),
      completed.flatMap((i) => [i, i]),
    );
    assert.equal(attempts.at(-1), interrupted);
    assert.ok(!completed.includes(interrupted));
    const deferred = pairs.length - completed.length;
    const accepted = completed.filter((i) => pairs[i].verdict === 'equivalent');
    const flagged = completed.filter(
      (i) => pairs[i].verdict === 'incompatible',
    );
    assert.ok(accepted.length > 0 && flagged.length > 0);
    assert.ok(
      first.line.endsWith(
        `published ${pairs.length * 2 - accepted.length} | deferred ${deferred} | attempts 120 | reason attempt_budget_exhausted`,
      ),
      first.line,
    );
    const { rows: verdicts } = await owner.query(
      'SELECT left_note_id,right_note_id,verdict,policy_version FROM engram.claim_pair_verdicts ORDER BY 1,2',
    );
    assert.deepEqual(
      verdicts.map(
        ({ left_note_id, right_note_id, verdict, policy_version }) =>
          `${left_note_id},${right_note_id},${verdict},${policy_version}`,
      ),
      completed
        .map((i) => `${pairs[i].notes.join(',')},${pairs[i].verdict},6`)
        .sort(),
    );
    const { rows: flags } = await owner.query<{ pair: string }>(
      `SELECT concat(left_note_id,',',right_note_id) AS pair FROM engram.contradictions
       WHERE detection_run_id=(SELECT published_dream_run_id FROM engram.library_state) ORDER BY 1`,
    );
    assert.deepEqual(
      flags.map(({ pair }) => pair),
      flagged.map((i) => pairs[i].notes.join(',')).sort(),
    );
    const { rows: merges } = await owner.query<{
      pair: string;
      note_id: string;
    }>(
      `SELECT string_agg(i.input_note_id::text,',' ORDER BY i.input_note_id) AS pair,
              m.result_note_id AS note_id
       FROM engram.merge_inputs i JOIN engram.merges m ON m.id=i.merge_id
       JOIN engram.current_dream_memberships d ON d.note_id=m.result_note_id
       GROUP BY m.id ORDER BY 1`,
    );
    assert.deepEqual(
      merges.map(({ pair }) => pair),
      accepted.map((i) => pairs[i].notes.join(',')).sort(),
    );
    const map = await loadBrainMap({ pool });
    const merged = map.find(({ note_id }) => note_id === merges[0].note_id);
    assert.ok(merged);
    assert.equal(
      merged.sources.length,
      2,
      'A merged note keeps the sources of both originals.',
    );
    const primary = merged.sources.find(
      ({ id }) => id === merged.primary_source_id,
    );
    const alternate = merged.sources.find(
      ({ id }) => id !== merged.primary_source_id,
    );
    assert.ok(primary && alternate);
    assert.deepEqual(
      (
        await loadMapLabelTexts(merged.brain_id, primary.id, [merged.note_id], {
          pool,
        })
      ).map(({ id }) => id),
      [merged.note_id],
    );
    assert.deepEqual(
      await loadMapLabelTexts(merged.brain_id, alternate.id, [merged.note_id], {
        pool,
      }),
      [],
    );

    retry = false;
    attempts.length = 0;
    const second = await runDreamCli([], env);
    assert.equal(second.code, 0, second.line);
    const remaining = pairs.flatMap((_, i) =>
      completed.includes(i) ? [] : [i, i],
    );
    assert.deepEqual(
      attempts.sort((a, b) => a - b),
      remaining,
    );
    assert.ok(
      second.line.endsWith(
        `published 42 | deferred 0 | attempts ${remaining.length}`,
      ),
      second.line,
    );
    assert.deepEqual(
      await handleFixtureRequest(
        { action: 'verdictCounts', id: '' },
        pool,
        owner,
      ),
      { accepted: 14, rejected: 14 },
    );
    assert.equal(
      (await owner.query('TABLE engram.contradictions')).rowCount,
      14,
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function verifyPartialProviderFailures(
  pool: Pool,
  owner: Client,
  url: string,
) {
  let mode = 'invalid';
  let successes = 0;
  const requests: string[] = [];
  const server = createServer(async (req, res) => {
    const [system, user] = JSON.parse(await text(req)).messages;
    const { claims } = JSON.parse(user.content) as {
      claims: { source_labels: string[] }[];
    };
    const pair = claims
      .flatMap((claim) => claim.source_labels)
      .sort()
      .join(',');
    requests.push(pair);
    if (mode === 'outage' || (mode === 'rate-limit' && successes >= 20)) {
      res.writeHead(429, { 'Retry-After': '0' }).end();
      return;
    }
    const value =
      mode === 'invalid' && pair === 'a-0,a-1'
        ? {
            ...fakeClaimVerdict(user.content, system.content, 'force-conflict'),
            rationale: 'x'.repeat(450),
          }
        : { verdict: 'unrelated' };
    successes++;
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
    await handleFixtureRequest({ action: 'reset', id: '' }, pool, owner);
    const {
      rows: [inbox],
    } = await owner.query<{ id: string }>(
      "SELECT id FROM engram.brains WHERE name='Inbox'",
    );
    for (let index = 0; index < 7; index++) {
      await seedMergeFixture(pool, owner, 'a', { index, brainId: inbox.id });
    }
    const counts = () =>
      handleFixtureRequest({ action: 'verdictCounts', id: '' }, pool, owner);
    const first = await runDreamCli([], env);
    assert.equal(first.code, 0, first.line);
    assert.match(first.line, /published 7 \| deferred 1/);
    assert.deepEqual(await counts(), { accepted: 0, rejected: 20 });
    requests.length = 0;
    const second = await runDreamCli([], env);
    assert.equal(second.code, 0, second.line);
    assert.match(second.line, /published 7 \| deferred 1/);
    assert.deepEqual([...new Set(requests)], ['a-0,a-1']);

    await handleFixtureRequest(
      { action: 'clearVerdicts', id: '' },
      pool,
      owner,
    );
    mode = 'rate-limit';
    successes = 0;
    requests.length = 0;
    const partial = await runDreamCli([], env);
    assert.equal(partial.code, 0, partial.line);
    assert.match(
      partial.line,
      /published 7 \| deferred 1 .*reason provider_failed$/,
    );
    assert.deepEqual(await counts(), { accepted: 0, rejected: 20 });
    const remaining = requests[20];
    assert.equal(new Set(requests.slice(20)).size, 1);
    mode = 'healthy';
    requests.length = 0;
    const resumed = await runDreamCli([], env);
    assert.equal(resumed.code, 0, resumed.line);
    assert.match(resumed.line, /published 7 \| deferred 0/);
    assert.deepEqual(requests, [remaining]);
    assert.deepEqual(await counts(), { accepted: 0, rejected: 21 });

    const pointer = async () =>
      (
        await owner.query(
          'SELECT published_dream_run_id FROM engram.library_state',
        )
      ).rows[0];
    const previous = await pointer();
    await handleFixtureRequest(
      { action: 'clearVerdicts', id: '' },
      pool,
      owner,
    );
    mode = 'outage';
    const failed = await runDreamCli([], env);
    assert.equal(failed.code, 1, failed.line);
    assert.match(failed.line, /reason provider_failed$/);
    assert.deepEqual(await pointer(), previous);
    assert.deepEqual(await counts(), { accepted: 0, rejected: 0 });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function verifyShortSourceLabels(pool: Pool, owner: Client, url: string) {
  const server = createServer(async (req, res) => {
    const [, user] = JSON.parse(await text(req)).messages;
    const { excerpts } = JSON.parse(user.content);
    const value = excerpts
      ? {
          label: user.content.includes('Outreach')
            ? 'Email Outreach'
            : 'Plants',
        }
      : { verdict: 'unrelated' };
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
    for (const label of ['AI', 'Email']) {
      await handleFixtureRequest({ action: 'reset', id: '' }, pool, owner);
      for (const topic of ['Email Outreach', 'Gardening']) {
        for (let i = 1; i <= 8; i++) {
          const angle = i / 100;
          await addManualNote(
            {
              text: topic + ' lesson ' + i,
              sourceLabel: label,
              requestId: randomUUID(),
            },
            {
              pool,
              embed: async () =>
                topic === 'Email Outreach'
                  ? vector(Math.cos(angle), Math.sin(angle))
                  : vector(Math.sin(angle), Math.cos(angle)),
            },
          );
        }
      }
      const result = await runDreamCli([], env);
      assert.equal(result.code, 0, result.line);
      assert.match(result.line, /published 16/);
      const { rows } = await owner.query(
        'SELECT name,label_key FROM engram.dream_brains WHERE run_id=(SELECT published_dream_run_id FROM engram.library_state)',
      );
      assert.equal(rows.length, 2);
      assert.ok(rows.some((row) => row.name === 'Plants' && row.label_key));
      if (label === 'AI')
        assert.ok(
          rows.some((row) => row.name === 'Email Outreach' && row.label_key),
        );
      else
        assert.ok(
          rows.some(
            (row) =>
              row.name === 'Outreach, lesson · draft' && row.label_key === null,
          ),
        );
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function verifyMixedBudget(pool: Pool, owner: Client, url: string) {
  await handleFixtureRequest({ action: 'reset', id: '' }, pool, owner);
  await handleFixtureRequest({ action: 'topics', id: 'budget' }, pool, owner);
  let attempts = 0;
  let labels = 0;
  const prompts: string[] = [];
  // Two groups of seven yield 42 pairs. After 32 three-attempt checks,
  // the label reserve lets both labels retry twice before succeeding.
  const server = createServer(async (req, res) => {
    const [, user] = JSON.parse(await text(req)).messages;
    const prompt = JSON.parse(user.content);
    prompts.push(user.content);
    attempts++;
    if ((attempts <= 117 && attempts % 3 !== 0) || attempts === 118) {
      res.writeHead(503, { 'Retry-After': '0' }).end();
      return;
    }
    if (prompt.excerpts) labels++;
    const value = prompt.excerpts
      ? { label: user.content.includes('Gardening') ? 'Plants' : 'Mail' }
      : { verdict: 'unrelated' };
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
      ENGRAM_DREAM_NEUTRAL_SOURCE_LABELS: '1',
      LLM_PROVIDERS: 'fixture',
      FIXTURE_BASE_URL: 'http://127.0.0.1:' + address.port,
      FIXTURE_MODEL: 'fixture',
    };
    const first = await runDreamCli([], env);
    assert.match(
      first.line,
      /published 14 \| deferred 10 \| attempts 102 \| reason attempt_budget_exhausted$/,
    );
    assert.deepEqual([attempts, labels], [102, 2]);
    assert.ok(prompts.slice(0, 96).every((p) => JSON.parse(p).claims));
    assert.ok(prompts.slice(96).every((p) => JSON.parse(p).excerpts));
    const current = async () =>
      (
        await owner.query(`SELECT brain_id,name,label_key FROM engram.dream_brains
      WHERE run_id=(SELECT published_dream_run_id FROM engram.library_state) ORDER BY brain_id`)
      ).rows;
    const initial = await current();
    assert.equal(initial.length, 2);
    assert.equal(initial.filter((b) => b.label_key !== null).length, 2);
    const resumed = await runDreamCli([], env);
    assert.match(resumed.line, /deferred 0 \| attempts 21$/);
    const complete = await current();
    assert.deepEqual(complete, initial);
    assert.deepEqual(
      complete.map((b) => b.brain_id),
      initial.map((b) => b.brain_id),
    );
    assert.deepEqual(complete.map((b) => b.name).sort(), ['Mail', 'Plants']);
    const cached = await runDreamCli([], env);
    assert.match(cached.line, /deferred 0 \| attempts 0$/);
    assert.deepEqual(await current(), complete);
    assert.deepEqual([attempts, labels], [123, 2]);
    assert.doesNotMatch(prompts.join(''), /private-topic|\.md/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function verifyDreamSourceLabels(pool: Pool, owner: Client, url: string) {
  await handleFixtureRequest({ action: 'reset', id: '' }, pool, owner);
  await importFixture(pool);
  await seedMergeFixture(pool, owner, 'a');
  const prompts: {
    same_sources: boolean;
    claims: { text: string; source_labels: string[] }[];
  }[] = [];
  const server = createServer(async (req, res) => {
    const [, user] = JSON.parse(await text(req)).messages;
    prompts.push(JSON.parse(user.content));
    res.end(
      JSON.stringify({
        choices: [{ message: { content: '{"verdict":"unrelated"}' } }],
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
    const descriptive = await runDreamCli([], env);
    assert.equal(descriptive.code, 0, descriptive.line);
    const neutralEnv = { ...env, ENGRAM_DREAM_NEUTRAL_SOURCE_LABELS: '1' };
    const neutral = await runDreamCli([], neutralEnv);
    assert.equal(neutral.code, 0, neutral.line);
    const cached = await runDreamCli([], neutralEnv);
    assert.equal(cached.code, 0, cached.line);
    assert.match(cached.line, /attempts 0$/);
    assert.equal(prompts.length, 2);
    const [named, aliased] = prompts;
    assert.deepEqual(
      named.claims.flatMap((claim) => claim.source_labels).sort(),
      ['a', 'note.md'],
    );
    assert.deepEqual(
      aliased.claims.flatMap((claim) => claim.source_labels).sort(),
      ['Source 1', 'Source 2'],
    );
    assert.deepEqual(
      aliased.claims.map((claim) => claim.text),
      named.claims.map((claim) => claim.text),
    );
    assert.equal(aliased.same_sources, named.same_sources);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function verifyNamingPrivacy(pool: Pool, owner: Client, url: string) {
  const observations: {
    prompt: string;
    names: string[];
    forbidden: string[];
    calls: number;
  }[] = [];
  let echo = '';
  let requests: string[] = [];
  let byTopic = new Set<string>();
  const server = createServer(async (req, res) => {
    const body = await text(req);
    const [, user] = JSON.parse(body).messages;
    const { excerpts } = JSON.parse(user.content);
    let value: { verdict: string } | { label: string } = {
      verdict: 'unrelated',
    };
    if (excerpts) {
      const topic = user.content.includes('Outreach') ? 'Mail' : 'Plants';
      requests.push(body);
      value = { label: byTopic.has(topic) ? topic : echo };
      byTopic.add(topic);
    }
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
    for (const neutral of ['0', '1']) {
      await handleFixtureRequest({ action: 'reset', id: '' }, pool, owner);
      await handleFixtureRequest({ action: 'topics', id: '' }, pool, owner);
      const importPath = 'Private Archive/reports/note.md';
      const imported = await importFixture(pool, undefined, importPath);
      assert.deepEqual(
        (
          await owner.query(
            'SELECT paths FROM engram.source_import_paths WHERE source_id=$1',
            [imported.sourceId],
          )
        ).rows,
        [{ paths: [importPath] }],
      );
      const {
        rows: [source],
      } = await owner.query<{ id: string }>(
        "SELECT id FROM engram.sources WHERE display_label='private-topic-Outreach1.md'",
      );
      const forbidden = [
        'Synthetic Filing Department',
        'synthetic-contacts.csv',
        source.id,
        'archive/synthetic-contacts.csv',
        importPath,
      ];
      await owner.query(
        'UPDATE engram.sources SET display_label=$1 WHERE id=$2',
        [forbidden[0], source.id],
      );
      await owner.query(
        "UPDATE engram.sources SET display_label=$1 WHERE display_label='private-topic-Gardening1.md'",
        [forbidden[1]],
      );
      await owner.query('UPDATE engram.memory_notes SET text=text || $1', [
        ' See ' + forbidden.join(', ') + '.',
      ]);
      for (const identifier of forbidden) {
        echo = identifier;
        requests = [];
        byTopic = new Set();
        await owner.query(
          'UPDATE engram.dream_brains SET name=$1 WHERE label_key IS NOT NULL',
          [identifier],
        );
        const result = await runDreamCli([], {
          ...env,
          ENGRAM_DREAM_NEUTRAL_SOURCE_LABELS: neutral,
        });
        assert.equal(result.code, 0, result.line);
        observations.push({
          prompt: requests.join(''),
          names: await readBrainMetadataNames(url),
          forbidden,
          calls: requests.length,
        });
      }
    }
    for (const { prompt, names, calls, forbidden } of observations) {
      assert.equal(
        calls,
        4,
        'Both clusters must retry after the provider echoes a forbidden identifier',
      );
      for (const expected of ['Inbox', 'Mail', 'Plants'])
        assert.ok(names.includes(expected), 'Missing brain ' + expected);
      for (const identifier of forbidden) {
        assert.ok(
          !prompt.includes(identifier),
          'Naming request contains a known identifier',
        );
        assert.ok(
          names.every((name) => !name.includes(identifier)),
          'MCP brain name contains a known identifier',
        );
      }
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function verifyGroupingPreview(pool: Pool, owner: Client, url: string) {
  await handleFixtureRequest({ action: 'reset', id: '' }, pool, owner);
  await handleFixtureRequest({ action: 'topics', id: '' }, pool, owner);
  const before = async () =>
    (
      await owner.query(`SELECT revision, published_dream_run_id,
    (SELECT count(*) FROM engram.dream_runs) AS runs,
    (SELECT count(*) FROM engram.brains) AS brains,
    (SELECT jsonb_agg(m ORDER BY note_id) FROM engram.note_brain_memberships m) AS assignments
    FROM engram.library_state`)
    ).rows;
  const state = await before();
  for (const database of [url, 'invalid-private-url']) {
    const result = spawnSync(
      process.execPath,
      [
        '--experimental-transform-types',
        '--disable-warning=ExperimentalWarning',
        'scripts/dream-preview.mts',
      ],
      {
        env: { ...workerEnvironment(process.env), DATABASE_URL: database },
        encoding: 'utf8',
        timeout: 60000,
      },
    );
    assert.equal(result.status, database === url ? 0 : 1);
    assert.equal(
      result.stderr,
      database === url ? '' : 'Database connection failed.\n',
    );
    assert.equal(result.stdout, database === url ? '10 2 10 0 5 10\n' : '');
  }
  assert.deepEqual(await before(), state);
  await handleFixtureRequest({ action: 'reset', id: '' }, pool, owner);
  await handleFixtureRequest({ action: 'lecture-files', id: '' }, pool, owner);
  const beforeSample = await before();
  // Exercise the interactive formatter only on the disposable fixture.
  function sample(terminal: boolean) {
    const check = spawnSync(
      process.execPath,
      [
        '--experimental-transform-types',
        '--disable-warning=ExperimentalWarning',
        '--input-type=module',
        '-e',
        `Object.defineProperty(process.stdout,'isTTY',{value:${terminal}});
       process.argv.push('preview','--sample');
       await import('./scripts/dream-preview.mts');`,
      ],
      {
        env: { ...workerEnvironment(process.env), DATABASE_URL: url },
        encoding: 'utf8',
        timeout: 60000,
      },
    );
    assert.equal(check.status, terminal ? 0 : 1);
    assert.equal(
      check.stderr,
      terminal ? '' : 'Sampling requires an interactive terminal.\n',
    );
    return check.stdout;
  }
  assert.equal(sample(false), '');
  const first = sample(true);
  assert.equal(first, sample(true));
  assert.equal(first.match(/^Brain \d+/gm)?.length, 10);
  assert.ok((first.match(/\(recovered\)/g)?.length ?? 0) >= 5);
  assert.equal(first.match(/^ {2}- Lesson /gm)?.length, 50);
  assert.doesNotMatch(first, /archive|internal/u);
  assert.ok(!first.includes(String.fromCharCode(27)));
  assert.deepEqual(await before(), beforeSample);
}

export async function verifyDreamRunner(
  pool: Pool,
  owner: Client,
  url: string,
) {
  await verifyDreamGrants(pool, owner);
  await runDreamPytest(pool, owner, url);
  await verifyGroupingPreview(pool, owner, url);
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
  await verifyDreamSourceLabels(pool, owner, url);
  await verifyDreamAttemptBudget(pool, owner, url);
  await verifyMixedBudget(pool, owner, url);
  await verifyPartialProviderFailures(pool, owner, url);
  await verifyShortSourceLabels(pool, owner, url);
  await verifyNamingPrivacy(pool, owner, url);
  console.log(
    'Dream grants, CLI, attempt budget and PostgreSQL checks passed.',
  );
}
