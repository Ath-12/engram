// A private check that only Atharva runs. It compares today's 10 notes with the
// choice on the whole real library. It only reads from the database, embeds
// passages in memory, calls no AI provider and shows only counts on screen. The
// texts go to two ignored files.
import { randomInt, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Pool } from 'pg';
import { withBrainRead } from '../../packages/core/src/brains.ts';
import {
  createLocalEmbedder,
  embeddingModel,
} from '../../packages/core/src/embed.node.ts';
import type { Embedder } from '../../packages/core/src/embed.ts';
import { describeFailure } from '../../packages/core/src/failure.ts';
import { createIngestPool } from '../../packages/core/src/ingest-store.ts';
import { resolveImportRoot } from '../../packages/core/src/ingest.ts';
import { findOriginals } from '../../packages/core/src/repair.ts';
import {
  searchMemory,
  type ReadOnlySearchResult,
} from '../../packages/core/src/search.ts';
import { prepareSource } from '../../packages/core/src/source.ts';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import { loadGoldenSet, loadSnapshotSources } from '../run.ts';
import { methods, pickPassages, type Candidate } from './methods.ts';
import { makePassages, rank, writeReply, type Passage } from './passages.ts';

class SettingsError extends Error {}

export interface StoredFile {
  id: string;
  label: string;
  hash: string;
  // At least one of its notes can be found by search.
  searchable: boolean;
}
interface Input {
  entries: Awaited<ReturnType<typeof loadGoldenSet>>;
  // SHA-256 of each frozen file, with its public name such as file-01.
  hashes: Map<string, string>;
  candidate: Candidate;
  // Every current file of the library, without notes typed by hand.
  files: StoredFile[];
}
interface Runtime {
  originals: (hashes: ReadonlySet<string>) => ReturnType<typeof findOriginals>;
  // Today's search, read-only.
  search: (query: string) => Promise<ReadOnlySearchResult>;
  embed: Embedder;
  print: (line: string) => void;
  save: (name: string, content: string) => Promise<void>;
}

/** Reads the current files of the library, in a read-only transaction. */
export function readFiles(pool: Pool) {
  return withBrainRead(pool, async (db) => {
    const { rows } = await db.query<StoredFile>(
      `SELECT DISTINCT ON (s.content_sha256) s.id,s.display_label AS label,
         encode(s.content_sha256,'hex') AS hash,
         EXISTS(SELECT FROM engram.note_refs_with_state r
           JOIN engram.eligible_note_vectors v ON v.note_id=r.note_id
             AND v.model_id=$1 AND v.model_revision=$2 AND v.pooling=$3
           WHERE r.searchable AND r.source_id=s.id) AS searchable
       FROM engram.sources s
       WHERE s.ingest_state='published'
         AND NOT EXISTS(SELECT FROM engram.source_retirements t WHERE t.source_id=s.id)
         AND NOT EXISTS(SELECT FROM engram.manual_requests m WHERE m.source_id=s.id)
       ORDER BY s.content_sha256,searchable DESC,s.id`,
      [embeddingModel.id, embeddingModel.revision, embeddingModel.pooling],
    );
    return rows;
  });
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const mean = (values: number[]) =>
  Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);

export async function compareOnLibrary(
  { entries, hashes, candidate, files }: Input,
  { originals, search, embed, print, save }: Runtime,
) {
  const started = performance.now();
  const names = (list: StoredFile[]) =>
    new Set(list.flatMap(({ hash }) => hashes.get(hash) ?? []));
  const covers = (
    { expected }: Input['entries'][number],
    present: ReadonlySet<string>,
  ) =>
    expected.every(({ sources }) => sources.some((name) => present.has(name)));
  const searchable = names(files.filter(({ searchable }) => searchable));
  const questions = entries.filter(
    (entry) => entry.expected.length && covers(entry, searchable),
  );

  print('Looking for the original files.');
  const found = await originals(new Set(files.map(({ hash }) => hash)));
  const present = files.filter(({ hash }) => found.has(hash));
  const withOriginal = names(present);
  const bytes = present.reduce(
    (sum, { hash }) => sum + [...found.get(hash)!.values()][0].length,
    0,
  );
  const available = questions.filter((entry) => covers(entry, withOriginal));
  print(
    `Original files found: ${present.length}. Missing: ${files.length - present.length}.`,
  );
  print(`Their total size: ${(bytes / 1e6).toFixed(2)} MB.`);
  print(
    `Covered questions: ${questions.length}. With their original file: ${available.length}. Without it: ${questions.length - available.length}.`,
  );
  if (!questions.length) {
    print('Nothing to compare. No file was written.');
    return;
  }

  print('Cutting and embedding the passages.');
  const passages: Passage[] = [];
  const embedding = performance.now();
  let shown = embedding;
  for (const [index, { id, hash, label }] of present.entries()) {
    const [[format, content]] = found.get(hash)!;
    const own = await makePassages(
      {
        id: hash,
        label,
        text: content.toString('utf8'),
        source: prepareSource('private', format, content),
      },
      embed,
    );
    // With the real ID, notes and passages of one file share its name.
    for (const passage of own)
      passages.push({
        ...passage,
        reference: { ...passage.reference, source_id: id },
      });
    if (performance.now() - shown > 10_000) {
      shown = performance.now();
      print(
        `${index + 1} of ${present.length} files, ${passages.length} passages.`,
      );
    }
  }
  const embeddingMs = performance.now() - embedding;
  print(`Passages: ${passages.length}.`);

  const worksheet = [
    '# Private worksheet',
    '',
    'A reply counts only if it states the expected fact. Write yes or no under each reply.',
    'The key file says which reply is which, so open it last.',
  ];
  const key: Record<string, { X: string; Y: string }> = {};
  const tokens: Record<string, number[]> = { N10: [], [candidate]: [] };
  const limits = methods[candidate];
  for (const [position, entry] of questions.entries()) {
    const { id, query, expected } = entry;
    const { notes, proof } = await search(query);
    const library = proof.whole_library_baseline.tokens;
    const opened = pickPassages(
      rank(query, await embed(query), passages),
      limits.passages,
    );
    const replies: Record<string, string> = {
      N10: writeReply(notes, [], library),
      [candidate]: writeReply(notes.slice(0, limits.notes), opened, library),
    };
    for (const [method, reply] of Object.entries(replies))
      tokens[method].push(countTokens(reply));
    const [X, Y] = randomInt(2) ? ['N10', candidate] : [candidate, 'N10'];
    const name = id ?? `Question ${position + 1}`;
    key[name] = { X, Y };
    worksheet.push(
      '',
      `## ${name}`,
      '',
      `Question: ${query}`,
      '',
      covers(entry, withOriginal)
        ? 'Original file: available'
        : 'Original file: **MISSING**, so its text could not be searched',
      '',
      'Expected:',
      ...expected.map(({ fact }) => `- ${fact}`),
      ...Object.entries({ X, Y }).flatMap(([letter, method]) => [
        '',
        `### Reply ${letter}`,
        '',
        '~~~~text',
        replies[method],
        '~~~~',
        '',
        `${letter} states the expected fact (yes or no):`,
      ]),
    );
  }

  const run = randomUUID().slice(0, 8);
  await save(`original-text-${run}.md`, `${worksheet.join('\n')}\n`);
  await save(
    `original-text-${run}-key.json`,
    `${JSON.stringify(key, null, 2)}\n`,
  );
  for (const [method, counts] of Object.entries(tokens))
    print(`${method}: ${mean(counts)} tokens on average.`);
  print(
    `Time: ${seconds(embeddingMs)} for the passages, ${seconds(performance.now() - started)} in all.`,
  );
  print(`Worksheet: original-text-${run}.md`);
  print(`Key, to open last: original-text-${run}-key.json`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  let pool: Pool | undefined;
  try {
    const importRoot = process.env.ENGRAM_IMPORT_ROOT?.trim();
    if (
      !process.env.DATABASE_URL?.trim() ||
      !process.env.MODEL_CACHE_DIR ||
      !importRoot
    )
      throw new SettingsError();
    const output = new URL('../../.cache/eval/', import.meta.url);
    const print = (line: string) => console.log(line);
    print(
      'This check reads eval/golden.yaml, your notes and file titles from DATABASE_URL, and the original files under ENGRAM_IMPORT_ROOT.',
    );
    print(
      'It embeds on this computer, changes nothing in the library, calls no AI provider and prints only counts.',
    );
    print(`It writes two private files in ${fileURLToPath(output)}\n`);
    const { candidate } = JSON.parse(
      readFileSync(new URL('candidate.json', import.meta.url), 'utf8'),
    ) as { candidate: Candidate };
    const entries = await loadGoldenSet();
    const hashes = await loadSnapshotSources();
    const root = await resolveImportRoot(importRoot);
    await mkdir(output, { recursive: true, mode: 0o700 });
    const embed = createLocalEmbedder();
    // Loads the model before the database is opened.
    await embed('warm up');
    const db = (pool = createIngestPool());
    await compareOnLibrary(
      { entries, hashes, candidate, files: await readFiles(db) },
      {
        originals: (wanted) => findOriginals(root, wanted),
        search: (query) =>
          searchMemory(
            { query, k: methods.N10.notes },
            { pool: db, embed, readOnly: true },
          ),
        embed,
        print,
        save: (name, content) =>
          writeFile(new URL(name, output), content, {
            flag: 'wx',
            mode: 0o600,
          }),
      },
    );
  } catch (error) {
    // Raw errors could show private text or a connection string.
    console.error(
      error instanceof SettingsError
        ? 'Set DATABASE_URL, MODEL_CACHE_DIR and ENGRAM_IMPORT_ROOT first.'
        : `The check stopped. ${describeFailure(error)}`,
    );
    process.exitCode = 1;
  } finally {
    await pool?.end();
  }
}
