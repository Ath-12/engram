// Compares S5, S10, D10 and H10 on the two used sets, by code only.
//   node --experimental-transform-types eval/compact-search/run.ts check
//   node --experimental-transform-types eval/compact-search/run.ts score
// "check" only tests the data. Both need the files from source-reading/build.ts.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import type { ReadOnlySearchResult } from '../../packages/core/src/index.ts';
import { buildTokenProof } from '../../packages/core/src/token-proof.ts';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import { compactSearch } from '../../packages/mcp/src/compact.ts';
import { loadLibrary, type SetName } from '../source-reading/library.ts';
import type { SavedNote } from '../source-reading/notes.ts';
import type { Question } from '../source-reading/run.ts';
import {
  prepareSearch,
  type NoteItem,
  type Ranked,
} from '../source-reading/search.ts';
import {
  bestCandidate,
  joinRankings,
  keywordRanking,
  lost,
  methods,
  s10IsDefault,
  spreadOverFiles,
  worthHoldout,
  type Method,
  type Totals,
} from './methods.ts';

// Real replies carry UUIDs, which cost many tokens.
function uuid(name: string) {
  const hex = createHash('sha256').update(name).digest('hex');
  return hex
    .slice(0, 32)
    .replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12})$/u, '$1-$2-4$3-a$4-$5');
}

function prepare(set: SetName) {
  const read = <T>(name: string) =>
    JSON.parse(
      readFileSync(
        new URL(`../source-reading/${set}/${name}`, import.meta.url),
        'utf8',
      ),
    ) as T;
  const files = loadLibrary(set);
  const questions = read<Question[]>('questions.json');
  const { notes } = read<{ notes: SavedNote[] }>('notes.json');
  const chunks = new Map(
    files.flatMap((file) =>
      file.source.chunks.map(
        (chunk) =>
          [
            `${file.id}-${String(chunk.ordinal).padStart(2, '0')}` as string,
            { file, chunk },
          ] as const,
      ),
    ),
  );
  // The chunks that hold the whole quote. Neighbouring chunks may overlap.
  const chunksOf = ({ file: id, text }: Question['quotes'][number]) => {
    const source = files.find((file) => file.id === id)!.text;
    const start = Buffer.byteLength(source.slice(0, source.indexOf(text)));
    const end = start + Buffer.byteLength(text);
    return [...chunks]
      .filter(
        ([, { file, chunk }]) =>
          file.id === id &&
          chunk.locator.startByte <= start &&
          chunk.locator.endByte >= end,
      )
      .map(([chunkId]) => chunkId);
  };
  const problems = [
    ...notes
      .filter(({ chunk }) => !chunks.has(chunk))
      .map(({ id }) => `${set} ${id}: unknown chunk`),
    ...questions.flatMap(({ id, quotes }) =>
      quotes
        .filter((quote) => !chunksOf(quote).length)
        .map(() => `${set} ${id}: no chunk holds the whole quote`),
    ),
  ];
  return { set, files, questions, notes, chunks, chunksOf, problems };
}
type Prepared = ReturnType<typeof prepare>;

function buildReply(
  sent: NoteItem[],
  { set, files, chunks }: Prepared,
): ReadOnlySearchResult {
  const reason = 'Searched all brains.';
  const library = files.reduce(
    (sum, { source }) => sum + source.originalTokenCount,
    0,
  );
  const notes = sent.map((item, index) => {
    const { file, chunk } = chunks.get(item.note.chunk)!;
    const { heading, timestamp } = chunk.locator;
    const { similarity = 0, rerank_score = 0 } = item as Partial<
      Ranked<NoteItem>
    >;
    return {
      id: uuid(`${set} note ${item.id}`),
      text: item.text,
      similarity,
      brain_id: uuid('brain'),
      brain_name: 'Inbox',
      rerank_score,
      source_references: [
        {
          chunk_id: uuid(`${set} chunk ${item.note.chunk}`),
          locator: {
            ordinal: chunk.ordinal,
            end_byte: item.note.endByte,
            start_byte: item.note.startByte,
            ...(heading && { heading }),
            ...(timestamp && {
              start_ms: timestamp.startMs,
              end_ms: timestamp.endMs,
            }),
          },
          source_id: uuid(`${set} source ${file.id}`),
          source_label: file.label,
        },
      ],
      open_contradictions: [],
      rank: index + 1,
      route_reason: reason,
    };
  });
  const scope = notes.length ? library : 0;
  return {
    search_id: null,
    brain: null,
    route: { mode: 'automatic', reason },
    notes,
    proof: buildTokenProof(notes, library, scope, 'automatic'),
    ...(!notes.length && {
      empty_reason:
        'No note in the library scored above the 0.30 similarity cutoff.',
    }),
  };
}

interface Row {
  question: string;
  group: string;
  method: Method;
  file: boolean;
  chunk: boolean;
  notes: number;
  compact: number;
  full: number;
}

async function runSet(data: Prepared) {
  const index = await prepareSearch([], data.notes);
  const rows: Row[] = [];
  for (const question of data.questions) {
    const text = question.question;
    const vector = await index.embed(text);
    const ranked = index.rankNotes(text, vector, index.noteItems.length);
    const sent: Record<Method, NoteItem[]> = {
      S5: ranked.slice(0, 5),
      S10: ranked.slice(0, 10),
      D10: spreadOverFiles(ranked.slice(0, 20), ({ note }) => note.file, 10),
      H10: joinRankings<NoteItem>(
        ranked,
        keywordRanking(text, index.noteItems),
      ).slice(0, 10),
    };
    for (const method of methods) {
      const notes = sent[method];
      const reached = (hits: boolean[]) =>
        question.two_places ? hits.every(Boolean) : hits.some(Boolean);
      const reply = buildReply(notes, data);
      rows.push({
        question: `${data.set} ${question.id}`,
        group: question.group,
        method,
        file:
          question.group !== 'none' &&
          reached(
            question.quotes.map(({ file }) =>
              notes.some(({ note }) => note.file === file),
            ),
          ),
        chunk:
          question.group !== 'none' &&
          reached(
            question.quotes.map((quote) => {
              const holders = data.chunksOf(quote);
              return notes.some(({ note }) => holders.includes(note.chunk));
            }),
          ),
        notes: notes.length,
        compact: compactSearch(reply).proof.tokens_returned,
        // A real reply has a search ID.
        full: countTokens(
          JSON.stringify({ ...reply, search_id: uuid(question.id) }),
        ),
      });
    }
  }
  return rows;
}

const mean = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

function summarise(rows: Row[], method: Method): Totals {
  const own = rows.filter((row) => row.method === method);
  const ids = (key: 'file' | 'chunk') =>
    own.filter((row) => row[key]).map(({ question }) => question);
  return {
    files: ids('file'),
    chunks: ids('chunk'),
    meanTokens: mean(own.map(({ compact }) => compact)),
  };
}

function printTable(title: string, rows: Row[]) {
  console.log(`\n${title}`);
  console.log(
    'Method | Right file | Key chunk | Structured | Transcript | Linked | Empty | Compact mean | Compact most | Full mean',
  );
  for (const method of methods) {
    const own = rows.filter((row) => row.method === method);
    const inGroup = (group: string) =>
      own.filter((row) => row.group === group && row.chunk).length;
    console.log(
      [
        method,
        own.filter(({ file }) => file).length,
        own.filter(({ chunk }) => chunk).length,
        inGroup('structured'),
        inGroup('transcript'),
        inGroup('linked'),
        own.filter(({ group, notes }) => group === 'none' && !notes).length,
        Math.round(mean(own.map(({ compact }) => compact))),
        Math.max(...own.map(({ compact }) => compact)),
        Math.round(mean(own.map(({ full }) => full))),
      ].join(' | '),
    );
  }
}

const sets = (['tuning', 'holdout'] as const).map(prepare);
const problems = sets.flatMap(({ problems }) => problems);
console.log(problems.join('\n') || 'Every note and quote has its chunk.');
if (problems.length) process.exitCode = 1;
else if (process.argv[2] === 'score') {
  const rows: Row[] = [];
  for (const data of sets) {
    const own = await runSet(data);
    printTable(`Used set "${data.set}"`, own);
    rows.push(...own);
  }
  printTable('Both sets', rows);
  const totals = Object.fromEntries(
    methods.map((method) => [method, summarise(rows, method)]),
  ) as Record<Method, Totals>;
  const { S5, S10, D10, H10 } = totals;
  const s5Full = mean(
    rows.filter(({ method }) => method === 'S5').map(({ full }) => full),
  );
  const rules = {
    s10IsDefault: s10IsDefault(S5, S10, s5Full),
    s10LostFiles: lost(S5.files, S10.files),
    s10LostChunks: lost(S5.chunks, S10.chunks),
    ...Object.fromEntries(
      Object.entries({ D10, H10 }).map(([method, result]) => [
        method,
        {
          moreChunks: result.chunks.length - S10.chunks.length,
          lostChunks: lost(S10.chunks, result.chunks),
          worthHoldout: worthHoldout(S10, result),
        },
      ]),
    ),
    holdoutCandidate: bestCandidate(S10, { D10, H10 }) ?? null,
  };
  console.log(`\n${JSON.stringify(rules, null, 1)}`);
  writeFileSync(
    new URL('results.json', import.meta.url),
    `${JSON.stringify({ rules, rows }, null, 1)}\n`,
  );
}
