// Measures the text reply on the saved questions, and compares one search for
// a whole task with one call that lists its needs. No AI is called.
//   node --experimental-transform-types eval/task-search/run.ts tokens
//   node --experimental-transform-types eval/task-search/run.ts tasks
// Both need the files from source-reading/build.ts.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { shareNotes } from '../../packages/core/src/needs.ts';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import { searchReply, type ReplyInput } from '../../packages/mcp/src/reply.ts';
import { loadLibrary, type SetName } from '../source-reading/library.ts';
import type { SavedNote } from '../source-reading/notes.ts';
import type { Question } from '../source-reading/run.ts';
import { prepareSearch, type NoteItem } from '../source-reading/search.ts';
import { judge, type NeedResult } from './score.ts';

interface Task {
  id: string;
  task: string;
  needs: { query: string; expected: string[] }[];
}
const places = 10;
const mean = (values: number[]) =>
  Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
const here = (path: string) => new URL(path, import.meta.url);
const read = <T>(path: string) =>
  JSON.parse(readFileSync(here(path), 'utf8')) as T;

// Real IDs are random, which costs more tokens than a readable name.
function uuid(name: string) {
  const hex = createHash('sha256').update(name).digest('hex');
  return hex
    .slice(0, 32)
    .replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12})$/u, '$1-$2-4$3-a$4-$5');
}

// Note and file IDs repeat between the sets, so both get the set name.
function loadSet(set: SetName) {
  const files = loadLibrary(set);
  const chunks = new Map(
    files.flatMap((file) =>
      file.source.chunks.map(
        (chunk) =>
          [
            `${set} ${file.id}-${String(chunk.ordinal).padStart(2, '0')}` as string,
            { file: `${set}/${file.label}`, label: file.label, chunk },
          ] as const,
      ),
    ),
  );
  const { notes } = read<{ notes: SavedNote[] }>(
    `../source-reading/${set}/notes.json`,
  );
  return {
    chunks,
    notes: notes.map((note) => ({
      ...note,
      id: `${set} ${note.id}`,
      chunk: `${set} ${note.chunk}`,
    })),
    questions: read<Question[]>(`../source-reading/${set}/questions.json`),
    tokens: files.reduce(
      (sum, { source }) => sum + source.originalTokenCount,
      0,
    ),
  };
}
type Library = Pick<ReturnType<typeof loadSet>, 'chunks' | 'notes' | 'tokens'>;

async function open({ chunks, notes, tokens }: Library) {
  const index = await prepareSearch([], notes);
  const rank = async (query: string) =>
    index.rankNotes(query, await index.embed(query), places);
  const fileOf = ({ note }: NoteItem) => chunks.get(note.chunk)!.file;
  const reply = (
    found: { note: NoteItem; needs: number[] }[],
    needs?: number,
  ) =>
    searchReply({
      brain: null,
      proof: { whole_library_baseline: { tokens } },
      empty_reason:
        'No note in the library scored above the 0.30 similarity cutoff.',
      ...(needs && {
        needs: Array.from({ length: needs }, () => ({ brain: null })),
      }),
      notes: found.map(({ note: item, needs: serves }) => {
        const { file, label, chunk } = chunks.get(item.note.chunk)!;
        const { heading, timestamp } = chunk.locator;
        const reference: ReplyInput['notes'][number]['source_references'][number] =
          {
            source_id: uuid(file),
            chunk_id: uuid(item.note.chunk),
            source_label: label,
            locator: {
              ordinal: chunk.ordinal,
              start_byte: item.note.startByte,
              end_byte: item.note.endByte,
              ...(heading && { heading }),
              ...(timestamp && {
                start_ms: timestamp.startMs,
                end_ms: timestamp.endMs,
              }),
            },
          };
        return {
          id: uuid(item.id),
          text: item.text,
          source_references: [reference],
          open_contradictions: [],
          ...(needs && { needs: serves }),
        };
      }),
    });
  return { rank, fileOf, reply };
}

async function measureTokens() {
  const tokens: number[] = [];
  for (const set of ['tuning', 'holdout'] as const) {
    const data = loadSet(set);
    const library = await open(data);
    for (const { question } of data.questions)
      tokens.push(
        countTokens(
          library.reply(shareNotes([await library.rank(question)], places)),
        ),
      );
  }
  console.log(
    `Questions ${tokens.length} | mean ${mean(tokens)} | most ${Math.max(...tokens)} | at most 450: ${tokens.filter((count) => count <= 450).length}`,
  );
}

async function compareTasks() {
  const sets = (['tuning', 'holdout'] as const).map(loadSet);
  const library = await open({
    chunks: new Map(sets.flatMap(({ chunks }) => [...chunks])),
    notes: sets.flatMap(({ notes }) => notes),
    tokens: sets.reduce((sum, { tokens }) => sum + tokens, 0),
  });
  const results: NeedResult[] = [];
  const replies = [];
  for (const { id, task, needs } of read<Task[]>('tasks.json')) {
    const single = shareNotes([await library.rank(task)], places);
    const lists = [];
    for (const { query } of needs) lists.push(await library.rank(query));
    const shared = shareNotes(lists, places);
    const files = (found: typeof shared) => [
      ...new Set(found.map(({ note }) => library.fileOf(note))),
    ];
    const covers = (found: typeof shared, expected: string[]) =>
      files(found).some((file) => expected.includes(file));
    for (const [index, { expected }] of needs.entries())
      results.push({
        id: `${id}.${index + 1}`,
        single: covers(single, expected),
        needs: covers(shared, expected),
      });
    replies.push({
      id,
      single: {
        notes: single.length,
        tokens: countTokens(library.reply(single)),
        files: files(single),
      },
      needs: {
        notes: shared.length,
        tokens: countTokens(library.reply(shared, needs.length)),
        files: files(shared),
      },
    });
  }
  const verdict = judge(results);
  const tokens = {
    single: mean(replies.map(({ single }) => single.tokens)),
    needs: mean(replies.map(({ needs }) => needs.tokens)),
  };
  console.log(JSON.stringify({ verdict, tokens }, null, 1));
  for (const { id, single, needs } of results)
    console.log(`${id} | ${single ? 'yes' : 'no'} | ${needs ? 'yes' : 'no'}`);
  writeFileSync(
    here('results.json'),
    `${JSON.stringify({ verdict, tokens, results, replies }, null, 1)}\n`,
  );
}

if (process.argv[2] === 'tokens') await measureTokens();
else if (process.argv[2] === 'tasks') await compareTasks();
else console.log('Choose tokens or tasks.');
