// A made-up library of 3,701 notes in 25 main brains and 225 dream brains.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Client } from 'pg';
import { embeddingModel } from '../../packages/core/src/embed.node.ts';

export const galaxyQuery = 'Synthetic sowing plan';
/** What the browser check looks for. */
export const galaxyFacts = {
  notes: 3701,
  unsorted: 290,
  empty: 'About me',
  smallest: { name: 'Money and taxes', notes: 16 },
  largest: { name: 'Garden planning', notes: 280 },
  projects: 'My projects',
  /** Part of a project label that holds a local path. */
  pathCanary: 'synthetic-local-path-canary',
  /** Saved after the last dream, so these have no stored position. */
  unplaced: 30,
};
const dreamBrains = 225;

const id = (name: string) => {
  const hex = createHash('sha256').update(name).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};
const wave = (i: number, step: number) => Math.sin((i + 1) * step);

/** Uneven counts that add up to the total. */
function shares(total: number, count: number, curve: number) {
  const weights = Array.from(
    { length: count },
    (_, i) => 1 / (i + 1) ** curve + 0.15 * Math.abs(wave(i, 7.3)),
  );
  const sum = weights.reduce((a, b) => a + b, 0);
  const sizes = weights.map((w) => Math.max(1, Math.floor((total * w) / sum)));
  sizes[0] += total - sizes.reduce((a, b) => a + b, 0);
  return sizes;
}

/** Topics on a wide spiral: near ones are alike, far ones are not. */
function vector(topic: number, note: number) {
  const values = Array<number>(384).fill(0);
  for (let axis = 0; axis < 40; axis++)
    values[axis] = Math.exp(-((axis - topic) ** 2) / 2.2);
  for (let axis = 40; axis < 60; axis++)
    values[axis] = 0.12 * wave(note, axis * 0.917);
  const length = Math.hypot(...values);
  return values.map((value) => value / length);
}
export const galaxyQueryVector = () => vector(0, -1);

async function makeLibrary() {
  const list = await readFile(
    new URL('../../docs/main-brains.example.txt', import.meta.url),
    'utf8',
  );
  const names = list
    .split('\n')
    .filter((line) => line.trim() && !line.startsWith('#'))
    .map((line) => line.split(': '));
  const { notes, unsorted, empty, smallest, largest, projects } = galaxyFacts;
  const fixed = new Map([
    [empty, 0],
    [smallest.name, smallest.notes],
    [largest.name, largest.notes],
  ]);
  const others = names.length - fixed.size;
  let rest = notes - unsorted - smallest.notes - largest.notes;
  let left = others;
  const brains = names.map(([name, description], i) => {
    let size = fixed.get(name);
    if (size === undefined) {
      const mean = rest / left;
      size =
        left === 1
          ? rest
          : Math.round(Math.min(262, Math.max(24, mean + 95 * wave(i, 1.9))));
      rest -= size;
      left--;
    }
    return { id: id(name), name, description, position: i + 1, size };
  });

  const sources = new Map<
    string,
    { id: string; chunk: string; label: string; manual: boolean }
  >();
  const addSource = (key: string, label: string, manual = false) => {
    const source = { id: id(key), chunk: id(key + '/chunk'), label, manual };
    sources.set(source.id, source);
    return source;
  };
  const rows = [...brains, { id: null, name: 'Loose', size: unsorted }].flatMap(
    (brain, topic) => {
      if (!brain.size) return [];
      const groups = shares(
        brain.size,
        Math.max(2, Math.round(brain.size / 9)),
        0.8,
      );
      const files = groups.map((_, i) =>
        brain.name === projects
          ? null
          : addSource(
              `${brain.name}/${i}`,
              `${brain.name.toLowerCase().replaceAll(' ', '-')}-${i + 1}.md`,
            ),
      );
      return groups.flatMap((size, group) =>
        Array.from({ length: size }, (_, i) => {
          const key = `${brain.name}/${group}/${i}`;
          // Each project note is saved on its own, as add_memory does.
          const label =
            group === 1
              ? `C:\\fixture\\${galaxyFacts.pathCanary}\\plan.md`
              : `Project ${group + 1}`;
          const source =
            files[group] ??
            addSource(key, i % 2 ? label.toUpperCase() : label, true);
          const number = group * 31 + i;
          return {
            id: id(key + '/note'),
            brain: brain.id,
            topic,
            source: source.id,
            chunk: source.chunk,
            // Every tenth note also cites the next file of its brain.
            second: i % 10 === 9 ? files[(group + 1) % files.length] : null,
            text: `Synthetic memory ${number + 1} about ${brain.name.toLowerCase()}.`,
            vector: JSON.stringify(
              brain.id ? vector(topic * 1.25, number) : vector(38, number),
            ),
          };
        }),
      );
    },
  );
  return { brains, sources: [...sources.values()], rows };
}

const model = [
  embeddingModel.id,
  embeddingModel.revision,
  embeddingModel.pooling,
];

/** Adds the whole library and publishes one dream without a dream worker. */
export async function seedGalaxyLibrary(owner: Client) {
  const { brains, sources, rows } = await makeLibrary();
  const dreams = Array.from({ length: dreamBrains }, (_, i) => ({
    id: id('dream/' + i),
    name: i === dreamBrains - 1 ? 'Inbox' : `Dream topic ${i + 1}`,
  }));
  const sorted = galaxyFacts.notes - galaxyFacts.unsorted;
  // Each main brain holds the notes of about nine dream brains.
  const dreamOf = (index: number) =>
    rows[index].brain
      ? Math.floor((index / sorted) * (dreamBrains - 1))
      : dreamBrains - 1;
  const late = new Set(
    rows
      .filter(
        (_, i) => i % Math.floor(rows.length / galaxyFacts.unplaced) === 7,
      )
      .slice(0, galaxyFacts.unplaced)
      .map(({ id }) => id),
  );
  const addNotes = async (notes: typeof rows) => {
    const json = JSON.stringify(
      notes.map((note) => ({
        ...note,
        dream: dreams[dreamOf(rows.indexOf(note))].id,
        source2: note.second?.id,
        chunk2: note.second?.chunk,
      })),
    );
    await owner.query(
      `INSERT INTO engram.memory_notes(id,text,creation_method,created_at)
       SELECT id,text,'distilled',now()-interval '30 days' FROM jsonb_to_recordset($1) AS n(id uuid,text text)`,
      [json],
    );
    await owner.query(
      `WITH n AS (SELECT * FROM jsonb_to_recordset($1)
         AS n(id uuid,source uuid,chunk uuid,source2 uuid,chunk2 uuid))
       INSERT INTO engram.note_provenance
       SELECT id,source,chunk,0,40 FROM n
       UNION ALL SELECT id,source2,chunk2,40,80 FROM n WHERE source2 IS NOT NULL`,
      [json],
    );
    await owner.query(
      `INSERT INTO engram.embeddings(note_id,model_id,model_revision,pooling,embedding)
       SELECT id,$2,$3,$4,vector::vector FROM jsonb_to_recordset($1) AS n(id uuid,vector text)`,
      [json, ...model],
    );
    await owner.query(
      `INSERT INTO engram.note_brain_memberships
       SELECT id,dream FROM jsonb_to_recordset($1) AS n(id uuid,dream uuid)`,
      [json],
    );
  };

  await owner.query('BEGIN');
  await owner.query(
    `INSERT INTO engram.brains(id,name,automatic)
     SELECT id,name,true FROM jsonb_to_recordset($1) AS b(id uuid,name text)
     WHERE name<>'Inbox'`,
    [JSON.stringify(dreams)],
  );
  const { rows: inbox } = await owner.query<{ id: string }>(
    "SELECT id FROM engram.brains WHERE name='Inbox'",
  );
  if (inbox[0]) dreams[dreamBrains - 1].id = inbox[0].id;
  else
    await owner.query("INSERT INTO engram.brains(id,name) VALUES($1,'Inbox')", [
      dreams[dreamBrains - 1].id,
    ]);
  const files = JSON.stringify(sources);
  await owner.query(
    `INSERT INTO engram.sources(id,source_key,display_label,content_sha256,original_token_count,tokenizer,ingest_state,published_at)
     SELECT id,'galaxy-'||id,label,decode(md5(id::text)||md5(id::text),'hex'),420,'o200k_base','published',now()
     FROM jsonb_to_recordset($1) AS s(id uuid,label text)`,
    [files],
  );
  await owner.query(
    `INSERT INTO engram.chunks(id,source_id,ordinal,start_byte,end_byte,token_count,fingerprint_sha256,processing_state,heading)
     SELECT chunk,id,0,0,120,30,decode(repeat('c2',32),'hex'),'complete','Synthetic heading'
     FROM jsonb_to_recordset($1) AS s(id uuid,chunk uuid)`,
    [files],
  );
  const early = rows.filter((note) => !late.has(note.id));
  await addNotes(early);
  await owner.query(
    `INSERT INTO engram.main_brains(id,name,description,position)
     SELECT id,name,description,position FROM jsonb_to_recordset($1)
       AS b(id uuid,name text,description text,position int)`,
    [JSON.stringify(brains)],
  );
  await owner.query('COMMIT');

  const names = dreams.slice(0, -1);
  await publishDream(owner, early, names, (note) => {
    const index = rows.indexOf(note);
    const dream = dreamOf(index);
    return {
      brain: dreams[dream].id,
      at: [
        Math.cos(dream * 2.4) * (4 + dream / 20) + wave(index, 1.91) * 0.6,
        Math.sin(dream * 2.4) * (4 + dream / 20) + wave(index, 2.37) * 0.6,
        wave(dream, 1.3) * 5 + wave(index, 3.13) * 0.6,
      ],
    };
  });

  await owner.query('BEGIN');
  await addNotes(rows.filter((note) => late.has(note.id)));
  await owner.query(
    `INSERT INTO engram.manual_requests(request_id,payload_hash,note_id,source_id,chunk_id)
     SELECT 'galaxy-'||s.id,decode(repeat('d0',32),'hex'),p.note_id,s.id,s.chunk
     FROM jsonb_to_recordset($1) AS s(id uuid,chunk uuid,manual boolean)
     JOIN engram.note_provenance p ON p.source_id=s.id WHERE s.manual`,
    [files],
  );
  await owner.query(
    `INSERT INTO engram.main_brain_choices(note_id,main_brain_id,chosen_by)
     SELECT id,brain,'agent' FROM jsonb_to_recordset($1) AS n(id uuid,brain uuid)
     WHERE brain IS NOT NULL`,
    [JSON.stringify(rows)],
  );
  await owner.query('COMMIT');
  await owner.query('ANALYZE');
  return { brains };
}

async function publishDream<T extends { id: string }>(
  owner: Client,
  notes: readonly T[],
  names: readonly { id: string; name: string }[],
  place: (note: T) => { brain: string; at: number[] },
) {
  await owner.query('BEGIN');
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
  const byId = new Map(notes.map((note) => [note.id, place(note)]));
  await owner.query('SELECT engram.stage_dream_memberships($1,$2)', [
    run.id,
    JSON.stringify(
      inputs.map((row) => ({ ...row, representative_id: row.note_id })),
    ),
  ]);
  await owner.query(
    "SELECT engram.stage_dream_pair_verdicts($1,6,'[]'::jsonb,0)",
    [run.id],
  );
  await owner.query('SELECT engram.stage_dream_brains($1,$2,$3)', [
    run.id,
    JSON.stringify(
      Object.fromEntries(
        inputs.map(({ note_id }) => [note_id, byId.get(note_id)!.brain]),
      ),
    ),
    JSON.stringify({
      names,
      layout_version: 1,
      points: inputs.map(({ note_id }) => {
        const [x, y, z] = byId.get(note_id)!.at;
        return {
          representative_id: note_id,
          digest: createHash('sha256').update(note_id).digest('hex'),
          x,
          y,
          z,
        };
      }),
    }),
  ]);
  await owner.query('SELECT engram.publish_dream_run($1)', [run.id]);
  await owner.query('COMMIT');
}
