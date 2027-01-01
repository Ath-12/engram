import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client, Pool } from 'pg';
import {
  addMemory,
  searchMemory,
  searchNeeds,
  UnknownBrainError,
} from '../../packages/core/src/index.ts';
import { searchReply } from '../../packages/mcp/src/reply.ts';

const vector = (x: number, y: number, z = 0) => [
  x,
  y,
  z,
  ...Array<number>(381).fill(0),
];
// Each question points at its own subject. "nothing" points away from all.
const questions: Record<string, number[]> = {
  mail: vector(1, 0),
  projects: vector(0, 1),
  both: vector(Math.SQRT1_2, Math.SQRT1_2),
  nothing: vector(0, 0, 1),
};

/** Checks one call with several needs against a real library. */
export async function verifyNeeds(pool: Pool, owner: Client) {
  const addBrain = async (name: string) =>
    (
      await owner.query<{ id: string }>(
        'INSERT INTO engram.brains(name) VALUES ($1) RETURNING id',
        [name],
      )
    ).rows[0].id;
  const add = async (text: string, at: number[], brain: string) => {
    const { note_id } = await addMemory(
      { text, sourceLabel: 'Synthetic', requestId: randomUUID() },
      { pool, embed: async () => at },
    );
    await owner.query(
      'UPDATE engram.note_brain_memberships SET brain_id=$1 WHERE note_id=$2',
      [brain, note_id],
    );
    return note_id;
  };
  const mail = await addBrain('Mail');
  const projects = await addBrain('Projects');
  const empty = await addBrain('Empty');
  const mailNotes: string[] = [];
  for (let i = 0; i < 12; i++)
    mailNotes.push(await add(`Subject line rule ${i}.`, vector(1, 0), mail));
  const projectNotes: string[] = [];
  for (let i = 0; i < 3; i++)
    projectNotes.push(
      await add(`Finished site ${i}.`, vector(0.6, 0.8), projects),
    );

  const embed = async (query: string) => questions[query];
  const search = (needs: { query: string; brain_id?: string }[], k = 10) =>
    searchNeeds({ needs, k }, { pool, embed });
  const serving = (
    { notes }: Awaited<ReturnType<typeof search>>,
    need: number,
  ) => notes.filter(({ needs }) => needs.includes(need)).map(({ id }) => id);
  const logs = async () =>
    Number(
      (await owner.query('SELECT count(*) AS n FROM engram.retrieval_logs'))
        .rows[0].n,
    );

  // One search is filled by the strong subject. Needs keep room for the other.
  const single = await searchMemory({ query: 'mail', k: 10 }, { pool, embed });
  assert.ok(single.notes.every(({ id }) => mailNotes.includes(id)));
  const before = await logs();
  const result = await search([
    { query: 'mail' },
    { query: 'projects', brain_id: projects },
    { query: 'nothing' },
  ]);
  assert.equal(result.notes.length, 10);
  assert.deepEqual(serving(result, 2).sort(), [...projectNotes].sort());
  assert.equal(serving(result, 1).length, 7);
  assert.deepEqual(serving(result, 3), []);
  assert.deepEqual(
    result.notes.map(({ rank }) => rank),
    result.notes.map((_, index) => index + 1),
  );
  assert.match(
    searchReply(result),
    /^Need 1: 7 closest notes\. Need 2: 3 closest notes in "Projects"\. Need 3: nothing found\.$/mu,
  );

  // One call is one row, with each note once and the library counted once.
  assert.equal(await logs(), before + 1);
  const {
    rows: [log],
  } = await owner.query(
    `SELECT brain_id,route_mode,route_reason,tokens_returned,
       whole_library_tokens::int AS library,searched_brain_tokens::int AS scoped,
       (SELECT jsonb_agg(i.note_id ORDER BY i.rank) FROM engram.retrieval_log_items i
        WHERE i.retrieval_id=l.id) AS notes
     FROM engram.retrieval_logs l WHERE id=$1`,
    [result.search_id],
  );
  assert.deepEqual(log, {
    brain_id: null,
    route_mode: 'automatic',
    route_reason: 'Searched 3 needs in one call, 1 of them in a chosen brain.',
    tokens_returned: result.proof.tokens_returned,
    library: single.proof.whole_library_baseline.tokens,
    scoped: result.proof.contributing_brains_baseline!.tokens,
    notes: result.notes.map(({ id }) => id),
  });
  assert.equal(log.library, log.scoped, 'Both brains supplied notes');

  // A note that two needs found takes one place.
  const shared = await search([{ query: 'projects' }, { query: 'both' }], 4);
  assert.equal(new Set(shared.notes.map(({ id }) => id)).size, 4);
  assert.ok(shared.notes.some(({ needs }) => needs.join() === '1,2'));

  // Every need can be empty, also because its brain is.
  const none = await search([
    { query: 'nothing' },
    { query: 'mail', brain_id: empty },
  ]);
  assert.deepEqual(none.notes, []);
  assert.match(
    searchReply(none),
    /^Need 1: nothing found\. Need 2: nothing found in "Empty"\.$/mu,
  );

  // An unknown brain stops the whole call and records nothing.
  const rows = await logs();
  await assert.rejects(
    search([{ query: 'mail' }, { query: 'mail', brain_id: randomUUID() }]),
    (error: unknown) => error instanceof UnknownBrainError && error.need === 2,
  );
  assert.equal(await logs(), rows);

  // A need limited to one brain only says that an outside claim exists. A need
  // for the whole library shows it.
  const [left, right] = [mailNotes[0], projectNotes[0]].sort();
  await owner.query(
    `INSERT INTO engram.contradictions(left_note_id,right_note_id,rationale)
     VALUES ($1,$2,'Synthetic disagreement')`,
    [left, right],
  );
  const claims = async (query: string, brain_id?: string) => {
    const { notes } = await search([
      { query: 'projects', brain_id: projects },
      { query, brain_id },
    ]);
    const note = notes.find(({ id }) => id === projectNotes[0])!;
    return note.open_contradictions.map(({ other_claim }) => other_claim?.id);
  };
  assert.deepEqual(await claims('nothing'), [undefined]);
  assert.deepEqual(await claims('projects'), [mailNotes[0]]);
  console.log('Needs checks passed.');
}
