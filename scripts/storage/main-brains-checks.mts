import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Client, Pool } from 'pg';
import { embeddingModel } from '../../packages/core/src/embed.node.ts';
import {
  addMemory,
  AmbiguousGroupError,
  BrainInputError,
  correctSource,
  getGalaxyNote,
  getMapNote,
  ingestSource,
  listBrains,
  loadGalaxyLabelTexts,
  loadMainBrainExamples,
  loadMainBrainGalaxy,
  loadMainBrainLinks,
  loadMainBrainMap,
  locateNotes,
  openMainBrain,
  prepareAgentSource,
  retireSource,
  searchMemory,
  searchNeeds,
  submitAgentNotes,
  UnknownGroupError,
  UnknownMainBrainError,
  unsortedBrain,
  type ImportProvider,
} from '../../packages/core/src/index.ts';
import { formatBrainsError, runBrainsCli } from '../brains.mts';
import { runDreamCli, workerEnvironment } from '../dream.mts';
import { applyMigrations } from './migrations.mts';

const migration = '0021_main_brains.sql';
const denied = { code: '42501' };
const reason = 'Synthetic reason.';

// Every text gets its own direction, so search finds exactly what it names.
const axes = new Map<string, number>();
async function embed(text: string) {
  if (!axes.has(text)) axes.set(text, axes.size);
  return Array.from({ length: 384 }, (_, i) => Number(i === axes.get(text)));
}

// Each line of a made-up file is one note.
const provider: ImportProvider = {
  destinations: ['fixture'],
  attempts: 0,
  async warmLocalProviders() {},
  async generate(request) {
    const text = JSON.parse(
      request.messages[1].content.split('\n')[1],
    ) as string;
    const lines = text.trim().split('\n').filter(Boolean);
    return {
      value: request.validate(
        lines.map((line) => ({ text: line, supportingQuote: line })),
      ),
      provider: 'fixture',
      model: 'fake',
    };
  },
};

async function verifyRoles(pool: Pool, owner: Client) {
  const db = await pool.connect();
  const refuse = async (sql: string) => {
    await db.query('SAVEPOINT refuse');
    await assert.rejects(db.query(sql), denied, sql);
    await db.query('ROLLBACK TO SAVEPOINT refuse');
  };
  try {
    await db.query('BEGIN');
    for (const sql of [
      'DELETE FROM engram.main_brains',
      'DELETE FROM engram.main_brain_choices',
      'DELETE FROM engram.main_brain_runs',
      "UPDATE engram.main_brain_choices SET chosen_by='hand'",
      'UPDATE engram.main_brain_runs SET created_at=now()',
      'UPDATE engram.main_brains SET id=gen_random_uuid()',
    ])
      await refuse(sql);
    await db.query('SET LOCAL ROLE engram_search');
    await db.query('TABLE engram.main_brains');
    await db.query('TABLE engram.note_main_brains');
    for (const sql of [
      'TABLE engram.main_brain_choices',
      'TABLE engram.main_brain_runs',
      "INSERT INTO engram.main_brains(name,description,position) VALUES('x','x',1)",
      "UPDATE engram.main_brains SET name='x'",
    ])
      await refuse(sql);
    // The dream cannot even see main brains, so it can never change one.
    await db.query('SET LOCAL ROLE engram_dream');
    for (const table of [
      'main_brains',
      'main_brain_choices',
      'main_brain_runs',
      'note_main_brains',
    ])
      await refuse(`TABLE engram.${table}`);
  } finally {
    await db.query('ROLLBACK');
    db.release();
  }
  const { rows } = await owner.query(
    `SELECT grantee FROM information_schema.role_table_grants
     WHERE table_schema='engram' AND table_name LIKE '%main_brain%'
       AND grantee IN ('PUBLIC','engram_dream')`,
  );
  assert.deepEqual(rows, []);
}

/** Checks main brains, sorting, the map and scoped search on a real library. */
export async function verifyMainBrains(pool: Pool, owner: Client, url: string) {
  const root = await mkdtemp(
    fileURLToPath(new URL('../../.cache/main-brains-', import.meta.url)),
  );
  const importRoot = join(root, 'import');
  const folder = join(root, 'private');
  await mkdir(importRoot);
  const env = { DATABASE_URL: url };
  const runtime = { pool, embed, createProvider: () => provider };

  const cli = async (...args: string[]) => {
    const lines: string[] = [];
    try {
      const code = await runBrainsCli(args, {
        env,
        folder,
        write: (line) => lines.push(line),
      });
      return { code, text: lines.join('\n') };
    } catch (error) {
      return { code: 1, text: [...lines, formatBrainsError(error)].join('\n') };
    }
  };
  const ok = async (...args: string[]) => {
    const { code, text } = await cli(...args);
    assert.equal(code, 0, text);
    return text;
  };
  const refused = async (...args: string[]) => {
    const before = await state();
    const { code, text } = await cli(...args);
    assert.equal(code, 1, text);
    assert.deepEqual(
      await state(),
      before,
      'A refused command changes nothing',
    );
    return text;
  };
  const list = async (name: string, lines: string[]) => {
    const path = join(root, `${name}.txt`);
    await writeFile(path, `${lines.join('\n')}\n`);
    return path;
  };
  // Everything a main brain command could touch, and what it must not.
  const state = async () => {
    const tables = [
      'main_brains',
      'main_brain_choices',
      'main_brain_runs',
      'memory_notes',
      'note_provenance',
      'note_brain_memberships',
      'library_state',
      'brains',
    ];
    const rows = [];
    for (const table of tables)
      rows.push(
        (
          await owner.query<{ row: string }>(
            `SELECT to_jsonb(t)::text AS row FROM engram.${table} t ORDER BY 1`,
          )
        ).rows,
      );
    return rows;
  };
  const noteCount = async () =>
    Number(
      (await owner.query('SELECT count(*) AS n FROM engram.memory_notes'))
        .rows[0].n,
    );
  const save = (text: string, sourceLabel: string, mainBrain?: string) =>
    addMemory(
      { text, sourceLabel, requestId: randomUUID(), mainBrain },
      runtime,
    );
  const importFile = async (name: string, lines: string[], key = name) => {
    await writeFile(join(importRoot, name), lines.join('\n\n'));
    return ingestSource(
      { sourceKey: key, relativePath: name, importRoot },
      runtime,
    );
  };
  const idOf = async (text: string) =>
    (
      await owner.query<{ id: string }>(
        "SELECT id FROM engram.memory_notes WHERE text=$1 AND creation_method<>'merged'",
        [text],
      )
    ).rows[0].id;
  /** The main brain that a reader sees for each searchable note. */
  const brainOf = async (text: string) => {
    const { rows } = await owner.query<{ name: string | null }>(
      `SELECT b.name FROM engram.eligible_note_vectors v
       JOIN engram.memory_notes n ON n.id=v.note_id
       LEFT JOIN engram.note_main_brains m ON m.note_id=v.note_id
       LEFT JOIN engram.main_brains b ON b.id=m.main_brain_id WHERE n.text=$1`,
      [text],
    );
    assert.equal(rows.length, 1, `${text} is shown once`);
    return rows[0].name ?? 'Unsorted';
  };
  const counts = async () => {
    const map = (await loadMainBrainMap({ pool }))!;
    assert.equal(
      map.note_count,
      map.unsorted_count +
        map.brains.reduce((sum, { note_count }) => sum + note_count, 0),
    );
    return Object.fromEntries([
      ...map.brains.map(({ name, note_count }) => [name, note_count]),
      ['Unsorted', map.unsorted_count],
    ]) as Record<string, number>;
  };
  const groupsOf = async (main_brain: string) => {
    const page = await openMainBrain({ main_brain }, { pool });
    assert.ok('groups' in page);
    return Object.fromEntries(
      page.groups.map(({ name, note_count }) => [name, note_count]),
    );
  };
  /** The galaxy must say the same as list_brains and get_brain. */
  const galaxyMatches = async () => {
    const before = await state();
    const galaxy = (await loadMainBrainGalaxy({ pool }))!;
    const map = (await loadMainBrainMap({ pool }))!;
    assert.deepEqual(
      galaxy.map(({ name, note_count }) => [name, note_count]),
      [
        ...map.brains.map(({ name, note_count }) => [name, note_count]),
        ...(map.unsorted_count ? [['Unsorted', map.unsorted_count]] : []),
      ],
    );
    for (const brain of galaxy) {
      assert.deepEqual(
        Object.fromEntries(
          brain.groups.map(({ name, notes, also }) => [
            name,
            notes.length + also.length,
          ]),
        ),
        await groupsOf(brain.name),
        brain.name,
      );
      const drawn = brain.groups.flatMap(({ notes }) => notes);
      assert.equal(drawn.length, brain.note_count, 'One star for each note');
      assert.equal(new Set(drawn.map(({ id }) => id)).size, drawn.length);
    }
    assert.deepEqual(await state(), before, 'The galaxy only reads');
    return galaxy;
  };
  /** Publishes a dream that merges exactly the given groups of texts. */
  const publishMerges = async (groups: string[][]) => {
    await owner.query('BEGIN');
    try {
      const {
        rows: [run],
      } = await owner.query('SELECT id FROM engram.start_dream_run($1,$2,$3)', [
        embeddingModel.id,
        embeddingModel.revision,
        embeddingModel.pooling,
      ]);
      const { rows: inputs } = await owner.query<{
        note_id: string;
        brain_id: string;
        note_text: string;
        merge_id: string | null;
      }>('SELECT * FROM engram.read_dream_input($1)', [run.id]);
      const first = (text: string) => {
        const group = groups.find((texts) => texts.includes(text));
        const ids = inputs
          .filter(({ note_text }) => (group ?? [text]).includes(note_text))
          .map(({ note_id }) => note_id)
          .sort();
        return ids[0];
      };
      await owner.query('SELECT engram.stage_dream_memberships($1,$2)', [
        run.id,
        JSON.stringify(
          inputs.map(({ note_id, brain_id, note_text, merge_id }) => ({
            note_id,
            brain_id,
            merge_id,
            representative_id: first(note_text),
          })),
        ),
      ]);
      await owner.query(
        "SELECT engram.stage_dream_pair_verdicts($1,6,'[]'::jsonb,0)",
        [run.id],
      );
      const representatives = [
        ...new Set(inputs.map(({ note_text }) => first(note_text))),
      ];
      const brains = new Map(
        inputs.map(({ note_id, brain_id }) => [note_id, brain_id]),
      );
      await owner.query('SELECT engram.stage_dream_brains($1,$2,$3)', [
        run.id,
        JSON.stringify(
          Object.fromEntries(
            representatives.map((id) => [id, brains.get(id)!]),
          ),
        ),
        JSON.stringify({
          names: [],
          layout_version: 1,
          points: representatives.map((representative_id, x) => ({
            representative_id,
            digest: '0'.repeat(64),
            x,
            y: 0,
            z: 0,
          })),
        }),
      ]);
      const {
        rows: [published],
      } = await owner.query('SELECT status FROM engram.publish_dream_run($1)', [
        run.id,
      ]);
      assert.equal(published.status, 'succeeded');
      await owner.query('COMMIT');
    } catch (error) {
      await owner.query('ROLLBACK');
      throw error;
    }
  };
  const newestExport = async () => {
    const names = (await readdir(folder)).filter((name) =>
      name.startsWith('export-'),
    );
    const times = await Promise.all(
      names.map(async (name) => ({
        name,
        made: JSON.parse(
          await readFile(join(folder, name, 'notes.json'), 'utf8'),
        ).created as string,
      })),
    );
    times.sort((a, b) => a.made.localeCompare(b.made));
    return join(folder, times.at(-1)!.name);
  };
  /** Exports, answers every note through the given choice, and returns the folder. */
  const answer = async (
    choose: (text: string) => string | undefined,
    ...flags: string[]
  ) => {
    await ok('export', ...flags);
    const made = await newestExport();
    const lines: string[] = [];
    for (const name of await readdir(made)) {
      if (!name.startsWith('part-')) continue;
      const content = await readFile(join(made, name), 'utf8');
      for (const line of content.split('\n')) {
        const match = /^([0-9a-f][0-9a-f-]{7,}) (.+)$/u.exec(line);
        const brain = match && choose(match[2]);
        if (brain) lines.push(`${match[1]} ${brain}`);
      }
    }
    await writeFile(join(made, 'answers-1.txt'), lines.join('\n'));
    return made;
  };

  try {
    // --- A library that stops at 0020 works as before.
    await save('Before the upgrade.', 'Old notes');
    await owner.query('DROP VIEW engram.note_main_brains');
    await owner.query(
      'DROP TABLE engram.main_brain_choices,engram.main_brain_runs,engram.main_brains',
    );
    await owner.query(
      'DELETE FROM engram.schema_migrations WHERE filename=$1',
      [migration],
    );
    assert.equal(await loadMainBrainMap({ pool }), null);
    const noGalaxy = async () => {
      const note = [await idOf('Before the upgrade.')];
      assert.equal(await loadMainBrainGalaxy({ pool }), null);
      assert.deepEqual(await loadMainBrainLinks({ pool }), []);
      assert.equal(await locateNotes(note, { pool }), null);
      assert.equal(await getGalaxyNote(note[0], { pool }), null);
      assert.deepEqual(await loadGalaxyLabelTexts(note, { pool }), []);
      assert.equal(
        await loadMainBrainExamples(unsortedBrain.id, { pool }),
        null,
      );
    };
    await noGalaxy();
    assert.equal(
      'main_brain' in (await save('Still at 0020.', 'Old notes')),
      false,
    );
    const empty = (error: unknown) =>
      error instanceof UnknownMainBrainError && !error.names.length;
    await assert.rejects(save('Never saved.', 'Old notes', 'Memory'), empty);
    await assert.rejects(
      searchMemory({ query: 'x', main_brain: 'Unsorted' }, { pool, embed }),
      empty,
    );
    await assert.rejects(openMainBrain({ main_brain: 'A' }, { pool }), empty);
    assert.equal((await cli('undo')).text, 'Run pnpm db:migrate first.');
    assert.deepEqual(await applyMigrations(owner), [migration]);
    await verifyRoles(pool, owner);

    // --- Without main brains, nothing changes after the upgrade either.
    assert.equal(await loadMainBrainMap({ pool }), null);
    await noGalaxy();
    assert.equal(
      'main_brain' in (await save('Still without a list.', 'Old notes')),
      false,
    );
    await assert.rejects(save('Never saved.', 'Old notes', 'Memory'), empty);

    // --- The list: check first, then apply, then again without a change.
    const start = await list('start', [
      '# Made-up list',
      'Memory: how agents remember',
      'Prompts: how to ask',
      'Projects: what was built',
    ]);
    const untouched = await state();
    assert.match(
      await ok('list', start),
      /^Check only\. Nothing was changed\.\nAdd: Memory, Prompts, Projects\n/u,
    );
    assert.deepEqual(await state(), untouched);
    assert.match(await ok('list', start, '--run'), /\nApplied\./u);
    assert.deepEqual(await counts(), {
      Memory: 0,
      Prompts: 0,
      Projects: 0,
      Unsorted: 3,
    });
    // Three empty brains, and notes that no dream has placed yet.
    const unplaced = await galaxyMatches();
    assert.ok(
      unplaced
        .flatMap(({ groups }) => groups.flatMap(({ notes }) => notes))
        .every(({ at }) => at === undefined),
    );
    const applied = await state();
    assert.match(await ok('list', start, '--run'), /^Nothing to change\./u);
    assert.deepEqual(await state(), applied);
    await refused('list', await list('bad', ['Memory']), '--run');
    await refused('list', join(root, 'no-such-file.txt'), '--run');

    // --- New notes: a brain is optional, and a wrong name saves nothing.
    assert.equal(
      (await save('Loose note.', 'Windmill')).main_brain,
      'Unsorted',
    );
    const request = {
      text: 'Windmill uses Postgres.',
      sourceLabel: 'Windmill',
      requestId: 'windmill-1',
      mainBrain: 'projects',
    };
    const first = await addMemory(request, runtime);
    assert.equal(first.main_brain, 'Projects');
    // A repeated request never moves a saved note, and says where it really is.
    assert.deepEqual(
      await addMemory({ ...request, mainBrain: 'Memory' }, runtime),
      first,
    );
    const saved = await noteCount();
    await assert.rejects(
      save('Never saved.', 'Windmill', 'Project'),
      (error: unknown) => {
        assert.ok(error instanceof UnknownMainBrainError);
        assert.deepEqual(error.names, [
          'Memory',
          'Prompts',
          'Projects',
          'Unsorted',
        ]);
        return true;
      },
    );
    assert.equal(await noteCount(), saved);

    // --- One submitted chunk can hold notes of several main brains.
    await writeFile(
      join(importRoot, 'agent.md'),
      'Agents forget old facts.\n\nAsk for one thing.\n\nThe office is blue.\n',
    );
    const prepared = await prepareAgentSource(
      { sourceKey: 'agent', relativePath: 'agent.md', importRoot },
      { pool },
    );
    const submit = (names: (string | undefined)[]) =>
      submitAgentNotes(
        {
          sourceId: prepared.source_id,
          chunkId: prepared.chunks[0].chunk_id,
          relativePath: 'agent.md',
          importRoot,
          notes: [
            'Agents forget old facts.',
            'Ask for one thing.',
            'The office is blue.',
          ].map((text, index) => ({
            text,
            supportingQuote: text,
            mainBrain: names[index],
          })),
        },
        runtime,
      );
    await assert.rejects(submit(['Memory', 'Nowhere']), UnknownMainBrainError);
    assert.equal(await noteCount(), saved);
    const places = [
      { name: 'Memory', note_count: 1 },
      { name: 'Prompts', note_count: 1 },
      { name: 'Unsorted', note_count: 1 },
    ];
    const submitted = await submit(['Memory', 'PROMPTS']);
    assert.equal(submitted.chunk_status, 'completed');
    assert.deepEqual(submitted.main_brains, places);
    const again = await submit(['Prompts', 'Prompts', 'Prompts']);
    assert.equal(again.chunk_status, 'already_complete');
    assert.deepEqual(again.main_brains, places);

    // --- Sorting through a file.
    await importFile('call.txt', [
      'Store facts with their source.',
      'Show one example.',
      'Our advert ends on Friday.',
    ]);
    const choices: Record<string, string> = {
      'Store facts with their source.': 'Memory',
      'Show one example.': 'Prompts',
      'Our advert ends on Friday.': 'Unsorted',
      'The office is blue.': 'Unsorted',
      'Loose note.': 'Projects',
      'Before the upgrade.': 'Memory',
      'Still at 0020.': 'Memory',
      'Still without a list.': 'Memory',
    };
    const beforeExport = await state();
    const made = await answer((text) => choices[text]);
    assert.deepEqual(await state(), beforeExport, 'An export only reads');
    const part = await readFile(join(made, 'part-1.md'), 'utf8');
    // Each file or label is named once, above its notes. Sorted notes are left out.
    for (const name of ['call.txt', 'Old notes', 'Windmill', 'agent.md'])
      assert.equal(part.split(`\n# ${name}\n`).length, 2, name);
    assert.ok(!part.includes('Agents forget old facts.'));
    assert.ok(!part.includes('Windmill uses Postgres.'));

    const good = await readFile(join(made, 'answers-1.txt'), 'utf8');
    const lines = good.split('\n');
    await writeFile(
      join(made, 'answers-1.txt'),
      [...lines.slice(1), lines[1], 'ffffffff Memory', '# remark'].join('\n') +
        `\n${lines[0].split(' ')[0]} Nowhere`,
    );
    for (const flags of [[], ['--run']]) {
      const text = await refused('sort', made, ...flags);
      for (const problem of [
        /Unknown IDs: 1/u,
        /Unknown main brains: 1/u,
        /Repeated IDs: 1/u,
      ])
        assert.match(text, problem);
    }
    await writeFile(join(made, 'answers-1.txt'), lines.slice(1).join('\n'));
    assert.match(await ok('sort', made), /Missing notes: 1/u);
    await writeFile(join(made, 'answers-1.txt'), good);
    const checked = await state();
    assert.match(
      await ok('sort', made),
      /^Check only\. Nothing was changed\.[\s\S]*Memory: 4[\s\S]*Unsorted: 2/u,
    );
    assert.deepEqual(await state(), checked);

    // A failure halfway leaves nothing behind.
    const blocked = await idOf('Loose note.');
    await owner.query(
      `CREATE FUNCTION engram.fixture_block() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN IF NEW.note_id='${blocked}' THEN RAISE 'blocked'; END IF; RETURN NEW; END $$`,
    );
    await owner.query(
      `CREATE TRIGGER fixture_block BEFORE INSERT ON engram.main_brain_choices
       FOR EACH ROW EXECUTE FUNCTION engram.fixture_block()`,
    );
    await refused('sort', made, '--run');
    await owner.query(
      'DROP TRIGGER fixture_block ON engram.main_brain_choices',
    );
    await owner.query('DROP FUNCTION engram.fixture_block()');

    const { revision } = (
      await owner.query('SELECT revision FROM engram.library_state')
    ).rows[0];
    assert.match(
      await ok('sort', made, '--run'),
      /\nApplied\. Sorted notes: 8\./u,
    );
    const sorted = { Memory: 5, Prompts: 2, Projects: 2, Unsorted: 2 };
    assert.deepEqual(await counts(), sorted);
    await galaxyMatches();
    assert.equal(
      (await owner.query('SELECT revision FROM engram.library_state')).rows[0]
        .revision,
      revision,
      'Sorting never makes a running dream start again',
    );
    const receipt = (await readdir(made)).find((name) =>
      name.startsWith('receipt-'),
    )!;
    assert.match(
      await readFile(join(made, receipt), 'utf8'),
      /Memory: 4 notes\n {2}Old notes \(3\)\n {2}call\.txt \(1\)\n/u,
    );
    const done = await state();
    assert.match(await ok('sort', made, '--run'), /Nothing to change\./u);
    assert.deepEqual(await state(), done);
    // A note that was looked at stays out of the next export, also as Unsorted.
    assert.match(await ok('export'), /^Every note is sorted\./u);

    // --- Undo, and a choice by hand.
    assert.match(await ok('undo'), /^Check only\./u);
    assert.deepEqual(await state(), done);
    await ok('undo', '--run');
    assert.deepEqual(await counts(), {
      Memory: 1,
      Prompts: 1,
      Projects: 1,
      Unsorted: 8,
    });
    await ok('sort', made, '--run');
    assert.deepEqual(await counts(), sorted);

    const byHand = await idOf('Show one example.');
    await ok('set', '--note', byHand.slice(0, 8), '--brain', 'memory');
    assert.equal(await brainOf('Show one example.'), 'Memory');
    await refused('set', '--note', byHand, '--brain', 'Nowhere');
    await refused('set', '--note', 'ffffffff', '--brain', 'Memory');
    const all = await answer(() => 'Projects', '--all');
    assert.match(await ok('sort', all), /Chosen by hand, left alone: 1/u);
    await ok('sort', all, '--run');
    assert.deepEqual(await counts(), {
      Memory: 1,
      Prompts: 0,
      Projects: 10,
      Unsorted: 0,
    });
    await ok('sort', all, '--run', '--replace-hand');
    assert.equal(await brainOf('Show one example.'), 'Projects');
    // Undo goes back one run at a time, and the hand choice returns.
    await ok('undo', '--run');
    assert.equal(await brainOf('Show one example.'), 'Memory');
    await ok('undo', '--run');
    assert.deepEqual(await counts(), {
      Memory: 6,
      Prompts: 1,
      Projects: 2,
      Unsorted: 2,
    });

    // --- Rename, delete and bring back a main brain.
    const renamed = await list('renamed', [
      'Projects: what was built',
      'Recall (was Memory): how agents remember',
      'Prompts: how to ask',
    ]);
    await ok('list', renamed, '--run');
    assert.deepEqual(Object.keys(await counts()), [
      'Projects',
      'Recall',
      'Prompts',
      'Unsorted',
    ]);
    assert.equal((await counts()).Recall, 6);
    const smaller = await list('smaller', [
      'Projects: what was built',
      'Prompts: how to ask',
    ]);
    assert.match(await ok('list', smaller), /Delete: Recall \(6 notes/u);
    assert.match(await refused('list', smaller, '--run'), /--delete/u);
    const notes = await noteCount();
    await ok('list', smaller, '--run', '--delete');
    assert.equal(await noteCount(), notes, 'Deleting a brain keeps its notes');
    assert.deepEqual(await counts(), {
      Projects: 2,
      Prompts: 1,
      Unsorted: 8,
    });
    // Its notes are open again, while the two adverts stay looked at.
    assert.match(await ok('export'), /^Notes: 6 /u);
    await ok('list', renamed.replace('renamed', 'start'), '--run', '--delete');
    assert.equal((await counts()).Memory, 0);
    await ok(
      'list',
      await list('back', [
        'Recall: how agents remember',
        'Prompts: how to ask',
        'Projects: what was built',
      ]),
      '--run',
    );
    assert.equal((await counts()).Recall, 6);

    // --- A project is one group, and a group can be read page by page.
    for (let i = 0; i < 45; i++)
      await save(
        `Windmill step ${i}.`,
        ['Windmill', 'windmill', ' WINDMILL  '][i % 3],
        'Projects',
      );
    assert.deepEqual(await groupsOf('Projects'), { Windmill: 47 });
    await galaxyMatches();
    const pages: string[][] = [];
    let cursor: string | undefined;
    do {
      const page = await openMainBrain(
        { main_brain: 'Projects', group: 'windmill', cursor, limit: 100 },
        { pool },
      );
      assert.ok('notes' in page);
      assert.deepEqual(page.group, { name: 'Windmill', note_count: 47 });
      pages.push(page.notes.map(({ text }) => text));
      cursor = page.next_cursor ?? undefined;
    } while (cursor);
    assert.deepEqual(
      pages.map(({ length }) => length),
      [40, 7],
    );
    assert.equal(new Set(pages.flat()).size, 47);
    assert.equal(pages[1].at(-1), 'Windmill step 44.', 'Oldest first');
    await assert.rejects(
      openMainBrain({ main_brain: 'Projects', group: 'Windmil' }, { pool }),
      (error: unknown) =>
        error instanceof UnknownGroupError && error.closest[0] === 'Windmill',
    );
    await assert.rejects(
      openMainBrain({ main_brain: 'Recall', cursor: 'abc' }, { pool }),
      BrainInputError,
    );
    for (const key of ['twin-1', 'twin-2']) {
      const { sourceId } = await importFile('twin.txt', [`Only ${key}.`], key);
      assert.ok(sourceId);
      await ok(
        'set',
        '--note',
        await idOf(`Only ${key}.`),
        '--brain',
        'Prompts',
      );
    }
    await assert.rejects(
      openMainBrain({ main_brain: 'Prompts', group: 'twin.txt' }, { pool }),
      (error: unknown) => {
        assert.ok(error instanceof AmbiguousGroupError);
        assert.equal(error.choices.length, 2);
        assert.ok(
          error.choices.every((name) =>
            /^twin\.txt \[[0-9a-f]{8}\]$/u.test(name),
          ),
        );
        return true;
      },
    );
    const [twin] = Object.keys(await groupsOf('Prompts')).filter((name) =>
      name.startsWith('twin'),
    );
    const one = await openMainBrain(
      { main_brain: 'Prompts', group: twin },
      { pool },
    );
    assert.ok('notes' in one && one.notes.length === 1);
    await galaxyMatches();

    // --- A search result says where its star is, before any dream placed it.
    const windmill = await idOf('Windmill step 7.');
    const twinNote = one.notes[0].id;
    const found = (await locateNotes([windmill, twinNote], { pool }))!;
    assert.deepEqual(
      [windmill, twinNote].map((note) => {
        const { brain, group } = found.get(note)!;
        return [brain.name, group];
      }),
      [
        ['Projects', 'Windmill'],
        ['Prompts', twin],
      ],
    );
    assert.equal(await getMapNote(windmill, { pool }), null);
    const opened = (await getGalaxyNote(windmill, { pool }))!;
    assert.equal(opened.text, 'Windmill step 7.');
    assert.equal(opened.source_references.length, 1);
    assert.deepEqual(await loadGalaxyLabelTexts([windmill], { pool }), [
      { id: windmill, text: 'Windmill step 7.' },
    ]);
    const projects = found.get(windmill)!.brain.id;
    assert.equal((await loadMainBrainExamples(projects, { pool }))!.length, 3);
    assert.equal(await loadMainBrainExamples(randomUUID(), { pool }), null);
    // These made-up notes have nothing in common.
    assert.deepEqual(await loadMainBrainLinks({ pool }), []);

    // --- Search: everything by default, one main brain when asked.
    const ask = 'Store facts with their source.';
    const find = async (main_brain?: string) =>
      (
        await searchMemory({ query: ask, main_brain, k: 20 }, { pool, embed })
      ).notes.map(({ text }) => text);
    assert.deepEqual(await find(), [ask]);
    assert.deepEqual(await find('recall'), [ask]);
    assert.deepEqual(await find('Prompts'), []);
    assert.deepEqual(await find('Unsorted'), []);
    const scoped = await searchMemory(
      { query: 'Our advert ends on Friday.', main_brain: 'unsorted' },
      { pool, embed },
    );
    assert.equal(scoped.notes.length, 1);
    assert.deepEqual(
      [scoped.brain!.id, scoped.brain!.name],
      [unsortedBrain.id, 'Unsorted'],
    );
    assert.ok(
      scoped.proof.searched_brain_baseline!.tokens <
        scoped.proof.whole_library_baseline.tokens,
    );
    const { rows: logged } = await owner.query(
      'SELECT brain_name FROM engram.retrieval_logs WHERE id=$1',
      [scoped.search_id],
    );
    assert.deepEqual(logged, [{ brain_name: 'Unsorted' }]);
    const needs = await searchNeeds(
      {
        needs: [
          { query: ask, main_brain: 'Recall' },
          { query: ask, main_brain: 'Prompts' },
          { query: 'Windmill step 7.' },
        ],
        k: 10,
      },
      { pool, embed },
    );
    assert.deepEqual(
      needs.notes.map(({ text, needs }) => [text, needs]),
      [
        [ask, [1]],
        ['Windmill step 7.', [3]],
      ],
    );
    assert.deepEqual(
      needs.needs.map(({ brain }) => brain?.name),
      ['Recall', 'Prompts', undefined],
    );
    await assert.rejects(
      searchNeeds(
        { needs: [{ query: ask }, { query: ask, main_brain: 'No' }], k: 5 },
        { pool, embed },
      ),
      (error: unknown) =>
        error instanceof UnknownMainBrainError && error.need === 2,
    );
    // A claim outside the chosen main brain is only announced.
    const [left, right] = [
      await idOf(ask),
      await idOf('Windmill step 7.'),
    ].sort();
    await owner.query(
      `INSERT INTO engram.contradictions(left_note_id,right_note_id,rationale)
       VALUES($1,$2,'Synthetic')`,
      [left, right],
    );
    const other = async (main_brain?: string) =>
      (await searchMemory({ query: ask, main_brain }, { pool, embed })).notes[0]
        .open_contradictions[0].other_claim?.text;
    assert.equal(await other(), 'Windmill step 7.');
    assert.equal(await other('Recall'), undefined);

    // --- Merged notes whose originals have different main brains.
    const pair = ['Merge one.', 'Merge two.', 'Merge three.'];
    await save(pair[0], 'Merge', 'Recall');
    await save(pair[1], 'Merge', 'Prompts');
    await save(pair[2], 'Merge');
    await publishMerges([pair.slice(0, 2)]);
    const ids = [await idOf(pair[0]), await idOf(pair[1])];
    // The dream gave every note a stored position. A merged note that cites
    // two sources with one label is one star in one group.
    const placed = (await galaxyMatches()).flatMap(({ groups }) =>
      groups.flatMap(({ notes }) => notes),
    );
    assert.ok(placed.every(({ at }) => at?.every(Number.isFinite)));
    const shown = ids[0] < ids[1] ? 0 : 1;
    // Without a hand choice, the note whose wording is shown decides.
    assert.equal(await brainOf(pair[shown]), ['Recall', 'Prompts'][shown]);
    await ok('set', '--note', ids[0], '--brain', 'Projects');
    assert.equal(await brainOf(pair[shown]), 'Projects');
    await ok('undo'); // Only a check, so nothing moves.
    // A choice for the merged note is saved on both originals.
    const mergedId = (
      await owner.query<{ id: string }>(
        'SELECT result_note_id AS id FROM engram.active_merge_inputs LIMIT 1',
      )
    ).rows[0].id;
    await ok('set', '--note', mergedId, '--brain', 'Recall');
    assert.equal(await brainOf(pair[shown]), 'Recall');
    await ok('set', '--note', ids[1 - shown], '--brain', 'Prompts');
    assert.equal(
      await brainOf(pair[shown]),
      'Prompts',
      'The newest hand choice wins',
    );
    assert.match(
      await ok('export', '--all'),
      /Merged notes whose originals differ: 1/u,
    );
    // Retiring one source splits the merge, and each original keeps its own.
    const { rows: sources } = await owner.query<{ source_id: string }>(
      'SELECT source_id FROM engram.note_provenance WHERE note_id=$1',
      [ids[1 - shown]],
    );
    await retireSource({ sourceId: sources[0].source_id, reason }, { pool });
    assert.equal(await brainOf(pair[shown]), 'Recall');
    assert.equal(
      (
        await owner.query(
          'SELECT count(*)::int AS n FROM engram.main_brain_choices WHERE note_id=$1',
          [ids[1 - shown]],
        )
      ).rows[0].n > 0,
      true,
      'A retired note keeps its choices',
    );

    // --- A file that is imported again, corrected and retired.
    const before = await counts();
    await importFile('call.txt', [
      'Store facts with their source.',
      'Show one example.',
      'Our advert ends on Friday.',
    ]);
    assert.deepEqual(await counts(), before, 'The same file changes nothing');
    const {
      rows: [old],
    } = await owner.query<{ id: string }>(
      "SELECT id FROM engram.sources WHERE source_key='call.txt'",
    );
    await writeFile(
      join(importRoot, 'call.txt'),
      'Store facts with a date.\n\nShow two examples.',
    );
    await correctSource(
      {
        sourceKey: 'call.txt',
        relativePath: 'call.txt',
        importRoot,
        previousSourceId: old.id,
        reason,
      },
      runtime,
    );
    assert.equal(await brainOf('Store facts with a date.'), 'Unsorted');
    assert.equal((await counts()).Recall, before.Recall - 2);
    const corrected = (await galaxyMatches()).flatMap(({ groups }) =>
      groups.flatMap(({ notes }) => notes),
    );
    assert.ok(corrected.some(({ at }) => at));
    assert.ok(corrected.some(({ at }) => !at));
    // A retired note is gone from the map and cannot be opened.
    assert.equal(await getGalaxyNote(ids[1 - shown], { pool }), null);
    assert.match(await ok('export'), /^Notes: 3 /u);

    // --- The dream gives the same result with and without main brains.
    const dream = async () => {
      await owner.query('UPDATE engram.library_state SET revision=revision+1');
      const result = await runDreamCli([], {
        ...workerEnvironment(process.env),
        DATABASE_URL: url,
      });
      assert.equal(result.code, 0, result.line);
      return (
        await owner.query(
          `SELECT n.text,b.name FROM engram.current_dream_memberships m
           JOIN engram.memory_notes n ON n.id=m.note_id
           JOIN engram.brains b ON b.id=m.brain_id ORDER BY 1,2`,
        )
      ).rows;
    };
    await dream();
    const sortedDream = await dream();
    const mainBrains = (await owner.query('TABLE engram.main_brains')).rows;
    await owner.query('TRUNCATE engram.main_brain_choices');
    assert.deepEqual(await dream(), sortedDream);
    assert.deepEqual(
      (await owner.query('TABLE engram.main_brains')).rows,
      mainBrains,
    );
    // The automatic brains are still there for clients that ask for them.
    assert.ok((await listBrains({}, { pool })).brains.length);

    // --- The private worksheet.
    assert.match(await ok('sample'), /Notes: 50\./u);
    const sheet = (await readdir(folder)).find((name) =>
      name.startsWith('sample-'),
    )!;
    const worksheet = await readFile(join(folder, sheet), 'utf8');
    assert.equal(worksheet.match(/^Right \(yes or no\):$/gmu)!.length, 50);
    assert.match(worksheet, /45 of 50/u);
    console.log(
      'Main brain checks passed: upgrade, roles, list, saving, sorting, undo, hand choices, groups, search, merges, corrections, dream, worksheet.',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
