// A private check that only Atharva runs. It compares four searches on the real
// library. It shows counts on screen and writes the texts to ignored files.
import { randomInt, randomUUID } from 'node:crypto';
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
import { prepareSource } from '../../packages/core/src/source.ts';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import { loadGoldenSet, loadSnapshotSources } from '../run.ts';
import type { LibraryFile } from './library.ts';
import type { SavedNote } from './notes.ts';
import { prepareSearch, type NoteItem } from './search.ts';

const methods = ['A5', 'A20', 'B', 'C'] as const;
type Method = (typeof methods)[number];
type Golden = Awaited<ReturnType<typeof loadGoldenSet>>;

class SettingsError extends Error {}

interface PrivateInput {
  entries: Golden;
  // SHA-256 of each frozen file, with its public name such as file-01.
  hashes: Map<string, string>;
  importRoot: string;
  output: URL;
}
interface PrivateRuntime {
  pool: Pool;
  embed: Embedder;
  print: (line: string) => void;
}

interface NoteRow {
  id: string;
  text: string;
  chunk_id: string;
  label: string;
  hash: string;
  start_byte: number;
  end_byte: number;
}

// Reads the notes that search could return, in a read-only transaction.
function readNotes(pool: Pool, hashes: string[]) {
  return withBrainRead(pool, async (db) => {
    const { rows } = await db.query<NoteRow>(
      `SELECT n.id,n.text,r.chunk_id,r.display_label AS label,
         encode(s.content_sha256,'hex') AS hash,
         r.span_start_byte::float8 AS start_byte,r.span_end_byte::float8 AS end_byte
       FROM engram.note_refs_with_state r
       JOIN engram.eligible_note_vectors v ON v.note_id=r.note_id
         AND v.model_id=$1 AND v.model_revision=$2 AND v.pooling=$3
       JOIN engram.memory_notes n ON n.id=r.note_id
       JOIN engram.sources s ON s.id=r.source_id
       WHERE r.searchable AND encode(s.content_sha256,'hex')=ANY($4::text[])
       ORDER BY n.id,r.source_id,r.ordinal,r.span_start_byte`,
      [
        embeddingModel.id,
        embeddingModel.revision,
        embeddingModel.pooling,
        hashes,
      ],
    );
    return rows;
  });
}

export async function runPrivateCheck(
  { entries, hashes, importRoot, output }: PrivateInput,
  { pool, embed, print }: PrivateRuntime,
) {
  const questions = entries.filter(({ expected }) => expected.length);
  print('This check reads:');
  print(`- ${questions.length} questions in eval/golden.yaml`);
  print(`- notes of up to ${hashes.size} frozen files, from DATABASE_URL`);
  print('- the originals of those files, under ENGRAM_IMPORT_ROOT');
  print(`It writes two new private files in ${fileURLToPath(output)}`);
  print('It changes nothing in the library and calls no AI provider.');
  print('The embedding model runs on this computer.\n');

  const rows = await readNotes(pool, [...hashes.keys()]);
  const inLibrary = new Map(rows.map(({ hash, label }) => [hash, label]));
  const originals = await findOriginals(
    await resolveImportRoot(importRoot),
    new Set(inLibrary.keys()),
  );
  const files = [...originals].map(([hash, copies]): LibraryFile => {
    const [[format, bytes]] = copies;
    return {
      id: hashes.get(hash)!,
      kind: format === 'markdown' ? 'structured' : 'transcript',
      label: inLibrary.get(hash)!,
      text: bytes.toString('utf8'),
      source: prepareSource('private', format, bytes),
    };
  });
  print(
    `Files used: ${files.length} of ${hashes.size} (${inLibrary.size} are in the library).`,
  );
  if (!files.length) {
    print('Nothing to compare. No file was written.');
    return;
  }

  const notes = new Map<string, SavedNote>();
  const filesOfNote = new Map<string, Set<string>>();
  for (const row of rows) {
    if (!originals.has(row.hash)) continue;
    const file = hashes.get(row.hash)!;
    filesOfNote.set(
      row.id,
      (filesOfNote.get(row.id) ?? new Set<string>()).add(file),
    );
    if (!notes.has(row.id))
      notes.set(row.id, {
        id: row.id,
        file,
        chunk: row.chunk_id,
        text: row.text,
        quote: '',
        startByte: row.start_byte,
        endByte: row.end_byte,
      });
  }
  const index = await prepareSearch(files, [...notes.values()], embed);
  const labels = new Map(files.map(({ id, label }) => [id, label]));
  const renderNote = ({ note, text }: NoteItem) =>
    `- ${text} (source: ${labels.get(note.file)!})`;
  const renderSource = ({ file, text }: { file: string; text: string }) =>
    `[original text from: ${labels.get(file)!}]\n${text}`;

  const used = new Set(files.map(({ id }) => id));
  const covered = questions.filter(({ expected }) =>
    expected.every(({ sources }) => sources.some((id) => used.has(id))),
  );
  const totals = methods.map((method) => ({
    method,
    'one right file': 0,
    'all right files': 0,
    tokens: [] as number[],
  }));
  const worksheet = [
    '# Private worksheet',
    '',
    'Grade each text: found, partly, not found or contradicts. The key file names the methods, so open it last.',
  ];
  const key: Record<string, Method[]> = {};
  for (const [position, { id, query, expected }] of questions.entries()) {
    const vector = await index.embed(query);
    const five = index.rankNotes(query, vector, 5);
    const twenty = index.rankNotes(query, vector, 20);
    const three = index.rankNotes(query, vector, 3);
    const passages = index.rankPassages(query, vector, 3);
    const opened = index.open(five);
    const noteFiles = (items: NoteItem[]) =>
      items.flatMap((item) => [...filesOfNote.get(item.id)!]);
    const returned: Record<Method, { lines: string[]; files: string[] }> = {
      A5: { lines: five.map(renderNote), files: noteFiles(five) },
      A20: { lines: twenty.map(renderNote), files: noteFiles(twenty) },
      B: {
        lines: [...five.map(renderNote), ...opened.map(renderSource)],
        files: noteFiles(five),
      },
      C: {
        lines: [...three.map(renderNote), ...passages.map(renderSource)],
        files: [...noteFiles(three), ...passages.map(({ file }) => file)],
      },
    };
    for (const total of totals) {
      const { lines, files: found } = returned[total.method];
      const hits = expected.map(({ sources }) =>
        sources.some((source) => found.includes(source)),
      );
      if (hits.some(Boolean)) total['one right file']++;
      if (hits.every(Boolean)) total['all right files']++;
      total.tokens.push(countTokens(lines.join('\n')));
    }
    const order: Method[] = [...methods];
    for (let i = order.length - 1; i > 0; i--) {
      const other = randomInt(i + 1);
      [order[i], order[other]] = [order[other], order[i]];
    }
    const name = id ?? `Question ${position + 1}`;
    key[name] = order;
    worksheet.push(
      '',
      `## ${name}`,
      '',
      `Question: ${query}`,
      '',
      'Expected:',
      ...expected.map(({ fact }) => `- ${fact}`),
      ...order.flatMap((method, i) => [
        '',
        `### Text ${i + 1}`,
        '',
        returned[method].lines.join('\n\n') || '(nothing returned)',
        '',
        'Grade:',
      ]),
    );
  }

  await mkdir(output, { recursive: true, mode: 0o700 });
  const run = randomUUID();
  const save = (name: string, content: string) =>
    writeFile(new URL(name, output), content, {
      flag: 'wx',
      mode: 0o600,
    });
  await save(`worksheet-${run}.md`, worksheet.join('\n') + '\n');
  await save(`worksheet-${run}-key.json`, JSON.stringify(key, null, 2) + '\n');

  print(`Questions: ${questions.length}. Files present for ${covered.length}.`);
  print(
    'Method | One right file | All right files | Mean tokens | Most tokens',
  );
  for (const { method, tokens, ...hits } of totals)
    print(
      [
        method,
        hits['one right file'],
        hits['all right files'],
        Math.round(tokens.reduce((sum, n) => sum + n, 0) / tokens.length),
        Math.max(...tokens),
      ].join(' | '),
    );
  print(
    'A right file does not prove a right answer. The worksheet shows that.',
  );
  print(`Saved with run ID ${run}.`);
  return run;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  let pool: Pool | undefined;
  try {
    const importRoot = process.env.ENGRAM_IMPORT_ROOT ?? '';
    const input = {
      entries: await loadGoldenSet(),
      hashes: await loadSnapshotSources(),
      importRoot,
      output: new URL('../../.cache/eval/', import.meta.url),
    };
    if (!process.env.DATABASE_URL?.trim() || !importRoot.trim())
      throw new SettingsError();
    pool = createIngestPool();
    await runPrivateCheck(input, {
      pool,
      embed: createLocalEmbedder(),
      print: (line) => console.log(line),
    });
  } catch (error) {
    // Raw errors could show private text or a connection string.
    console.error(
      error instanceof SettingsError
        ? 'Set DATABASE_URL and ENGRAM_IMPORT_ROOT first.'
        : `The check stopped. ${describeFailure(error)}`,
    );
    process.exitCode = 1;
  } finally {
    await pool?.end();
  }
}
