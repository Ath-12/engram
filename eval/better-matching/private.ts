// A private check that only Atharva runs. It compares today's index with the
// candidate on the real library. It only reads, embeds in memory on this
// computer, calls no AI provider and shows only counts.
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import type { Pool } from 'pg';
import { withBrainRead } from '../../packages/core/src/brains.ts';
import { embeddingModel } from '../../packages/core/src/embed.node.ts';
import { describeFailure } from '../../packages/core/src/failure.ts';
import { createIngestPool } from '../../packages/core/src/ingest-store.ts';
import { loadGoldenSet, loadSnapshotSources } from '../run.ts';
import {
  indexes,
  lost,
  noteTexts,
  rankNotes,
  type Candidate,
  type IndexName,
} from './methods.ts';
import {
  loadEmbedder,
  missingBytes,
  type ModelName,
  type TestEmbedder,
} from './models.ts';

class SettingsError extends Error {}

interface Reference {
  label: string;
  heading: string | null;
  hash: string;
  manual: boolean;
}
export interface LibraryNote {
  id: string;
  text: string;
  // In the order that search shows them.
  refs: Reference[];
}
interface Input {
  entries: Awaited<ReturnType<typeof loadGoldenSet>>;
  // SHA-256 of each frozen file, with its public name such as file-01.
  hashes: Map<string, string>;
  candidate: Candidate;
}
interface Runtime {
  load: (model: ModelName) => Promise<TestEmbedder>;
  missing: (model: ModelName) => Promise<number>;
  print: (line: string) => void;
}

/** Reads every note that search could return, in a read-only transaction. */
export function readLibrary(pool: Pool) {
  return withBrainRead(pool, async (db) => {
    const { rows } = await db.query<LibraryNote>(
      `SELECT n.id,n.text,jsonb_agg(jsonb_build_object(
         'label',r.display_label,'heading',r.heading,
         'hash',encode(s.content_sha256,'hex'),
         'manual',EXISTS(SELECT FROM engram.manual_requests m WHERE m.source_id=r.source_id)
       ) ORDER BY r.source_id,r.ordinal,r.span_start_byte,r.span_end_byte) AS refs
       FROM engram.memory_notes n
       JOIN engram.note_refs_with_state r ON r.note_id=n.id AND r.searchable
       JOIN engram.sources s ON s.id=r.source_id
       WHERE n.id IN (SELECT note_id FROM engram.eligible_note_vectors
         WHERE model_id=$1 AND model_revision=$2 AND pooling=$3)
       GROUP BY n.id,n.text ORDER BY n.id`,
      [embeddingModel.id, embeddingModel.revision, embeddingModel.pooling],
    );
    return rows;
  });
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export async function compareIndexes(
  notes: LibraryNote[],
  { entries, hashes, candidate }: Input,
  { load, missing, print }: Runtime,
) {
  const names: IndexName[] = ['A', candidate];
  const neededModels = new Set(names.map((name) => indexes[name].model));
  let download = 0;
  for (const model of neededModels) download += await missing(model);
  print(
    download
      ? `Model download: about ${Math.ceil(download / 1e6)} MB into MODEL_CACHE_DIR.`
      : 'Model download: none, every model is already on this computer.',
  );

  // The title and heading of the first file. A note typed by hand has none.
  const fileOf = ({ refs }: LibraryNote) => refs.find(({ manual }) => !manual);
  const filed = notes.filter(fileOf);
  const present = new Set(
    notes.flatMap(({ refs }) =>
      refs.flatMap(({ hash }) => hashes.get(hash) ?? []),
    ),
  );
  const questions = entries.filter(
    ({ expected }) =>
      expected.length &&
      expected.every(({ sources }) =>
        sources.some((name) => present.has(name)),
      ),
  );
  print(
    `Notes: ${notes.length}. From files: ${filed.length}. By hand: ${notes.length - filed.length}.`,
  );
  print(
    `Notes with a section heading: ${filed.filter((note) => fileOf(note)!.heading).length}.`,
  );
  print(`Questions whose files are in the library: ${questions.length}.`);
  if (!notes.length || !questions.length) {
    print('Nothing to compare.');
    return;
  }

  const results = new Map<IndexName, Record<string, string[]>>();
  const times: string[] = [];
  for (const name of names) {
    const { model, context } = indexes[name];
    print(`\n${name}: loading the model.`);
    const embedder = await load(model);
    const started = performance.now();
    const items = [];
    let shortened = 0;
    for (const note of notes) {
      const { vector, used } = await embedder.note(
        noteTexts(note.text, context, fileOf(note)),
      );
      if (used) shortened++;
      items.push({ ...note, vector });
      if (items.length % 250 === 0 && items.length < notes.length) {
        const spent = performance.now() - started;
        const left = (spent / items.length) * (notes.length - items.length);
        print(
          `${name}: ${items.length} of ${notes.length} notes, about ${seconds(left)} left.`,
        );
      }
    }
    const notesMs = performance.now() - started;
    if (shortened)
      print(
        `${name}: ${shortened} notes were too long for their full context.`,
      );

    const reached = { one5: [], one10: [], all5: [], all10: [] } as Record<
      string,
      string[]
    >;
    let slowest = 0;
    await embedder.question('warm up');
    for (const [position, { query, expected }] of questions.entries()) {
      const asked = performance.now();
      const vector = await embedder.question(query);
      slowest = Math.max(slowest, performance.now() - asked);
      const ranked = rankNotes(query, vector, items);
      for (const k of [5, 10]) {
        const found = new Set(
          ranked
            .slice(0, k)
            .flatMap(({ refs }) => refs.map(({ hash }) => hashes.get(hash))),
        );
        const hits = expected.map(({ sources }) =>
          sources.some((source) => found.has(source)),
        );
        if (hits.some(Boolean)) reached[`one${k}`].push(String(position));
        if (hits.every(Boolean)) reached[`all${k}`].push(String(position));
      }
    }
    results.set(name, reached);
    times.push(
      `${name}: all notes ${seconds(notesMs)}, slowest question ${Math.ceil(slowest)} ms.`,
    );
  }

  const a = results.get('A')!;
  const other = results.get(candidate)!;
  print(`\nOut of ${questions.length} questions`);
  print(`Measure | A | ${candidate} | Gained | Lost`);
  for (const [key, label] of [
    ['one5', 'A right file in the top 5'],
    ['one10', 'A right file in the top 10'],
    ['all5', 'Every needed file in the top 5'],
    ['all10', 'Every needed file in the top 10'],
  ])
    print(
      [
        label,
        a[key].length,
        other[key].length,
        lost(other[key], a[key]),
        lost(a[key], other[key]),
      ].join(' | '),
    );
  print(`\nTime\n${times.join('\n')}`);
  print('A right file does not prove a right answer.');
}

export async function runPrivateCheck(
  pool: Pool,
  input: Input,
  runtime: Runtime,
) {
  runtime.print(
    'This check reads the questions in eval/golden.yaml, and your notes, file titles and headings from DATABASE_URL.',
  );
  runtime.print(
    'It embeds them in memory on this computer, saves nothing, calls no AI provider and prints only counts.',
  );
  await compareIndexes(await readLibrary(pool), input, runtime);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  let pool: Pool | undefined;
  try {
    if (!process.env.DATABASE_URL?.trim() || !process.env.MODEL_CACHE_DIR)
      throw new SettingsError();
    // This setting hides titles from AI providers. None is called here, and
    // with it on, the check would compare A with itself.
    delete process.env.ENGRAM_DREAM_NEUTRAL_SOURCE_LABELS;
    const { candidate } = JSON.parse(
      readFileSync(new URL('candidate.json', import.meta.url), 'utf8'),
    ) as { candidate: Candidate };
    const input = {
      entries: await loadGoldenSet(),
      hashes: await loadSnapshotSources(),
      candidate,
    };
    pool = createIngestPool();
    await runPrivateCheck(pool, input, {
      load: loadEmbedder,
      missing: missingBytes,
      print: (line) => console.log(line),
    });
  } catch (error) {
    // Raw errors could show private text or a connection string.
    console.error(
      error instanceof SettingsError
        ? 'Set DATABASE_URL and MODEL_CACHE_DIR first.'
        : `The check stopped. ${describeFailure(error)}`,
    );
    process.exitCode = 1;
  } finally {
    await pool?.end();
  }
}
