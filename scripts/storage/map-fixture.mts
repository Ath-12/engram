import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { Client } from 'pg';
import { embeddingModel } from '../../packages/core/src/embed.node.ts';

export const fixtureId = (value: number) =>
  '00000000-0000-4000-8000-' + String(value).padStart(12, '0');
const names = ['Product Research', 'Design Systems', 'Field Notes', 'Planning'];
const centers = [
  [-4.8, 2.1, -0.9],
  [3.6, 2.4, 0],
  [-4.0, -1.8, 1.9],
  [1.4, 0.65, 1.8],
  [4.7, -1.5, 0.3],
  [-0.1, -1.5, -1.7],
];
export const scaleNote = fixtureId(1002);
export const scaleSource = fixtureId(2006);
export const alternateSource = fixtureId(1999);
export const pathCanary = 'synthetic-local-path-canary';
export const scaleNoteText =
  'Review the interview sample before the second research session.';
const model = [
  embeddingModel.id,
  embeddingModel.revision,
  embeddingModel.pooling,
];

export async function seedMapScale(owner: Client) {
  await owner.query(
    `INSERT INTO engram.brains(id,name,automatic)
     SELECT id,name,true FROM jsonb_to_recordset($1) AS b(id uuid,name text)`,
    [
      JSON.stringify(
        names.map((name, index) => ({ id: fixtureId(5 + index), name })),
      ),
    ],
  );
  const items = Array.from({ length: 209 }, (_, index) => {
    const group = index % centers.length;
    const document = Math.floor(index / centers.length) % 3;
    const sourceIndex = group * 3 + document;
    return {
      id: fixtureId(1000 + index),
      brain: fixtureId(group < 2 ? 2 + group : 3 + group),
      source: fixtureId(2000 + sourceIndex),
      chunk: fixtureId(2100 + sourceIndex),
      label: [
        'Synthetic field guide',
        'Interview notebook',
        'Research outline',
      ][document],
      ordinal: 0,
      text:
        index === 2
          ? scaleNoteText + ' Reference: C:\\fixture\\' + pathCanary + '.md'
          : 'Synthetic memory ' + (index + 1) + ' from the workshop.',
      vector: JSON.stringify(
        Array.from({ length: 384 }, (_, axis) => (axis === group + 2 ? 1 : 0)),
      ),
    };
  });
  const docs = [
    ...items.slice(0, 18),
    {
      source: alternateSource,
      chunk: fixtureId(2150),
      label: 'Follow-up observations',
      ordinal: 1,
    },
    {
      source: fixtureId(2051),
      chunk: fixtureId(2151),
      label: 'Workshop appendix',
      ordinal: 0,
    },
  ];
  await owner.query(
    `INSERT INTO engram.sources(id,source_key,display_label,content_sha256,original_token_count,tokenizer,ingest_state,published_at)
     SELECT source,'map-'||source::text,label,decode(repeat('c1',32),'hex'),420,
       'o200k_base','published',now() FROM jsonb_to_recordset($1) AS d(source uuid,label text)`,
    [JSON.stringify(docs)],
  );
  await owner.query(
    `INSERT INTO engram.chunks(id,source_id,ordinal,start_byte,end_byte,token_count,fingerprint_sha256,processing_state,heading)
     SELECT chunk,source,ordinal,0,120,30,decode(repeat('c2',32),'hex'),'complete','Interview planning'
     FROM jsonb_to_recordset($1) AS d(source uuid,chunk uuid,ordinal int)`,
    [JSON.stringify(docs)],
  );
  const rows = JSON.stringify(items);
  await owner.query(
    `INSERT INTO engram.memory_notes(id,text,creation_method)
     SELECT id,text,'distilled' FROM jsonb_to_recordset($1) AS n(id uuid,text text)`,
    [rows],
  );
  await owner.query(
    `INSERT INTO engram.note_provenance
     SELECT id,source,chunk,0,80 FROM jsonb_to_recordset($1) AS n(id uuid,source uuid,chunk uuid)`,
    [rows],
  );
  await owner.query(
    'INSERT INTO engram.note_provenance VALUES ($1,$2,$3,0,80),($1,$4,$5,0,42),($1,$6,$7,8,31)',
    [
      scaleNote,
      alternateSource,
      fixtureId(2150),
      fixtureId(2051),
      fixtureId(2151),
      scaleSource,
      fixtureId(2106),
    ],
  );
  await owner.query(
    `INSERT INTO engram.embeddings(note_id,model_id,model_revision,pooling,embedding)
     SELECT id,$2,$3,$4,vector::vector FROM jsonb_to_recordset($1) AS n(id uuid,vector text)`,
    [rows, ...model],
  );
  await owner.query(
    `INSERT INTO engram.note_brain_memberships
     SELECT id,brain FROM jsonb_to_recordset($1) AS n(id uuid,brain uuid)`,
    [rows],
  );
  await owner.query(
    `INSERT INTO engram.contradictions(left_note_id,right_note_id,rationale)
     VALUES ($1,$2,'The two synthetic guides disagree about the review order.')`,
    [scaleNote, fixtureId(1003)],
  );
}

export async function publishDenseMapFixture(owner: Client) {
  const brains = Array.from({ length: 40 }, (_, index) => ({
    id: fixtureId(3000 + index),
    name: 'Dense topic ' + (index + 1),
  }));
  await owner.query(
    'INSERT INTO engram.brains(id,name) SELECT id,name FROM jsonb_to_recordset($1) AS b(id uuid,name text)',
    [JSON.stringify(brains)],
  );
  const { rows } = await owner.query<{ note_id: string }>(
    'SELECT note_id FROM engram.note_brain_memberships ORDER BY note_id',
  );
  assert.ok(rows.length >= brains.length);
  await owner.query(
    `UPDATE engram.note_brain_memberships m SET brain_id=a.brain_id
       FROM jsonb_to_recordset($1) AS a(note_id uuid,brain_id uuid) WHERE a.note_id=m.note_id`,
    [
      JSON.stringify(
        rows.map(({ note_id }, index) => ({
          note_id,
          brain_id: brains[index % brains.length].id,
        })),
      ),
    ],
  );
  await owner.query(
    'UPDATE engram.library_state SET revision=revision+1 WHERE singleton',
  );
  await publishMapFixture(owner, false, true);
}

export async function publishMapFixture(
  owner: Client,
  moveNote = false,
  dense = false,
) {
  const {
    rows: [run],
  } = await owner.query<{ id: string }>(
    'SELECT id FROM engram.start_dream_run($1,$2,$3)',
    model,
  );
  const { rows: inputs } = await owner.query<{
    note_id: string;
    brain_id: string;
  }>('SELECT note_id,brain_id FROM engram.read_dream_input($1)', [run.id]);
  const memberships = inputs.map((row) => ({
    ...row,
    representative_id: row.note_id,
  }));
  const assignments = Object.fromEntries(
    inputs.map(({ note_id, brain_id }) => [
      note_id,
      moveNote && note_id === scaleNote ? fixtureId(6) : brain_id,
    ]),
  );
  const points = inputs.map(({ note_id }, index) => {
    const brain = Number(assignments[note_id].slice(-2));
    // A dense central group with two outlying centers exposes additive glow
    // that can saturate even when the full overview is correctly framed.
    const [x, y, z] = dense
      ? brain === 0
        ? [-10, 0, 0]
        : brain === 39
          ? [10, 0, 0]
          : [
              (((brain - 1) % 6) - 2.5) * 0.18,
              (Math.floor((brain - 1) / 6) - 2.5) * 0.18,
              ((brain % 3) - 1) * 0.1,
            ]
      : centers[brain < 4 ? brain - 2 : brain - 3];
    const angle = (index + 1) * 2.39996;
    const radius = dense ? 0.08 : 0.2 + (index % 17) / 24;
    const number = Number(note_id.slice(-4));
    const local =
      number >= 1000 ? Math.floor((number - 1000) / centers.length) % 3 : 0;
    const [shiftX, shiftY] = dense
      ? [0, 0]
      : [
          [-0.57, 0.3],
          [0.85, 0.32],
          [0.2, -0.64],
        ][local];
    return {
      representative_id: note_id,
      digest: createHash('sha256').update(note_id).digest('hex'),
      x: x + shiftX + Math.cos(angle) * radius * 0.66,
      y: y + shiftY + Math.sin(angle) * radius * 0.66,
      z: z + Math.cos(angle * 0.65) * (dense ? 0.05 : 0.55),
    };
  });
  const active = new Set(Object.values(assignments));
  const labels = names
    .map((name, index) => ({ id: fixtureId(5 + index), name }))
    .filter(({ id }) => active.has(id));
  await owner.query('BEGIN');
  try {
    await owner.query('SELECT engram.stage_dream_memberships($1,$2)', [
      run.id,
      JSON.stringify(memberships),
    ]);
    await owner.query(
      "SELECT engram.stage_dream_pair_verdicts($1,6,'[]'::jsonb,0)",
      [run.id],
    );
    await owner.query('SELECT engram.stage_dream_brains($1,$2,$3)', [
      run.id,
      JSON.stringify(assignments),
      JSON.stringify({ names: labels, layout_version: 1, points }),
    ]);
    const {
      rows: [published],
    } = await owner.query(
      'SELECT status,published_count FROM engram.publish_dream_run($1)',
      [run.id],
    );
    assert.deepEqual(published, {
      status: 'succeeded',
      published_count: inputs.length,
    });
    await owner.query('COMMIT');
  } catch (error) {
    await owner.query('ROLLBACK');
    throw error;
  }
}
