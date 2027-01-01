// Compares N10, M1 and M2. README.md holds the rules. Run from the repository
// root with MODEL_CACHE_DIR set, after source-reading/build.ts:
//   node --experimental-transform-types eval/original-text/run.ts <step>
// Steps: data (tests the data, scores nothing), tuning, check (runs once).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createLocalEmbedder } from '../../packages/core/src/embed.node.ts';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import {
  chunksOfQuote,
  type NewQuestion,
} from '../better-matching/questions.ts';
import { loadLibrary } from '../source-reading/library.ts';
import type { SavedNote } from '../source-reading/notes.ts';
import type { Question } from '../source-reading/run.ts';
import {
  chooseCandidate,
  lost,
  methodNames,
  methods,
  passageHolds,
  passMarks,
  pickPassages,
  scoreReply,
  type Candidate,
  type Method,
  type Place,
  type Totals,
} from './methods.ts';
import {
  makePassages,
  rank,
  uuid,
  writeReply,
  type Passage,
  type ReplyNote,
} from './passages.ts';

const sets = ['tuning', 'holdout'] as const;
const here = (name: string) => new URL(name, import.meta.url);
const read = <T>(name: string) =>
  JSON.parse(readFileSync(here(name), 'utf8')) as T;
const save = (name: string, value: unknown) =>
  writeFileSync(here(name), `${JSON.stringify(value, null, 1)}\n`);

// The names of the sets are those of the earlier test. Both are used data.
const files = new Map(
  sets.flatMap(loadLibrary).map((file) => [file.id, file] as const),
);
const textOf = (file: string) => files.get(file)!.text;
const libraryTokens = [...files.values()].reduce(
  (sum, { source }) => sum + source.originalTokenCount,
  0,
);

interface Case {
  id: string;
  group: string;
  question: string;
  everyPlace: boolean;
  quotes: (Place & { text: string })[];
}
const locate = (file: string, text: string) => {
  const start = textOf(file).indexOf(text);
  return { file, text, start, end: start + text.length };
};
const tuningCases = () =>
  sets.flatMap((set) =>
    read<Question[]>(`../source-reading/${set}/questions.json`)
      .filter(({ group }) => group !== 'none')
      .map((entry): Case => ({
        id: `${set} ${entry.id}`,
        group: entry.group,
        question: entry.question,
        everyPlace: entry.two_places,
        quotes: entry.quotes.map(({ file, text }) => locate(file, text)),
      })),
  );
const checkCases = () =>
  read<NewQuestion[]>('../better-matching/questions.json').map(
    ({ id, group, question, file, quote }): Case => ({
      id,
      group,
      question,
      everyPlace: false,
      quotes: [locate(file, quote)],
    }),
  );

type Note = SavedNote & { place: Place; reply: ReplyNote };
const notes = sets.flatMap((set) =>
  read<{ notes: SavedNote[] }>(`../source-reading/${set}/notes.json`).notes.map(
    (note): Note => {
      const file = files.get(note.file)!;
      const bytes = Buffer.from(file.text);
      const offset = (byte: number) =>
        bytes.subarray(0, byte).toString().length;
      const chunk = file.source.chunks.find(
        ({ ordinal }) =>
          note.chunk === `${file.id}-${String(ordinal).padStart(2, '0')}`,
      )!;
      const { heading, timestamp } = chunk.locator;
      return {
        ...note,
        place: {
          file: file.id,
          start: offset(note.startByte),
          end: offset(note.endByte),
        },
        reply: {
          id: uuid(`note ${note.id}`),
          text: note.text,
          open_contradictions: [],
          source_references: [
            {
              source_id: uuid(`source ${file.id}`),
              source_label: file.label,
              chunk_id: uuid(`chunk ${file.id} ${chunk.ordinal}`),
              locator: {
                ordinal: chunk.ordinal,
                start_byte: note.startByte,
                end_byte: note.endByte,
                ...(heading && { heading }),
                ...(timestamp && {
                  start_ms: timestamp.startMs,
                  end_ms: timestamp.endMs,
                }),
              },
            },
          ],
        },
      };
    },
  ),
);

interface Row {
  question: string;
  group: string;
  method: Method;
  found: boolean;
  splitQuotes: number;
  lostToSplit: boolean;
  tokens: number;
  // Whether a returned note comes from a chunk with the key quote.
  chunk: boolean;
  // What was returned, to look at differences later.
  notes: string[];
  passages: string[];
}

async function compare(cases: Case[]) {
  const embed = createLocalEmbedder();
  const noteItems = [];
  for (const note of notes)
    noteItems.push({ ...note, vector: await embed(note.text) });
  const passages: Passage[] = [];
  for (const file of files.values())
    passages.push(...(await makePassages(file, embed)));
  const sizes = passages.map(({ text }) => countTokens(text));
  console.log(
    `${files.size} files, ${notes.length} notes, ${passages.length} passages of ${Math.round(mean(sizes))} tokens on average, ${Math.max(...sizes)} at most.`,
  );
  const quotes = cases.flatMap(({ quotes }) => quotes);
  const whole = quotes.filter((quote) =>
    passages.some((passage) => passageHolds(passage, quote)),
  ).length;
  console.log(
    `${whole} of ${quotes.length} key quotes are whole in some passage.`,
  );

  const rows: Row[] = [];
  for (const { id, group, question, everyPlace, quotes } of cases) {
    const vector = await embed(question);
    const rankedNotes = rank(question, vector, noteItems);
    const rankedPassages = rank(question, vector, passages);
    for (const method of methodNames) {
      const limits = methods[method];
      const sent = rankedNotes.slice(0, limits.notes);
      const opened = pickPassages(rankedPassages, limits.passages);
      const hits = quotes.map(({ file, text }) => {
        const holders = chunksOfQuote(files.get(file)!, text);
        return sent.some(({ chunk }) => holders.includes(chunk));
      });
      rows.push({
        question: id,
        group,
        method,
        ...scoreReply(
          quotes,
          everyPlace,
          { notes: sent.map(({ place }) => place), passages: opened },
          textOf,
        ),
        tokens: countTokens(
          writeReply(
            sent.map(({ reply }) => reply),
            opened,
            libraryTokens,
          ),
        ),
        chunk: everyPlace ? hits.every(Boolean) : hits.some(Boolean),
        notes: sent.map(({ id }) => id),
        passages: opened.map(({ id }) => id),
      });
    }
  }
  return { passages: passages.length, quotes: quotes.length, whole, rows };
}

const mean = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
const totals = (rows: Row[], method: Method): Totals => {
  const own = rows.filter((row) => row.method === method);
  return {
    found: own.filter(({ found }) => found).map(({ question }) => question),
    meanTokens: mean(own.map(({ tokens }) => tokens)),
  };
};

function printTable(title: string, rows: Row[], names: readonly Method[]) {
  const n10 = totals(rows, 'N10');
  console.log(
    `\n${title} (${new Set(rows.map(({ question }) => question)).size} questions)`,
  );
  console.log(
    'Method | Found | Gained | Lost | Mean tokens | Most tokens | Split quotes | Missed only by a split',
  );
  for (const method of names) {
    const own = rows.filter((row) => row.method === method);
    const { found, meanTokens } = totals(rows, method);
    console.log(
      [
        method,
        found.length,
        lost(found, n10.found),
        lost(n10.found, found),
        Math.round(meanTokens),
        Math.max(...own.map(({ tokens }) => tokens)),
        own.reduce((sum, { splitQuotes }) => sum + splitQuotes, 0),
        own.filter(({ lostToSplit }) => lostToSplit).length,
      ].join(' | '),
    );
  }
}
function printAll(title: string, rows: Row[], names: readonly Method[]) {
  printTable(title, rows, names);
  for (const group of new Set(rows.map(({ group }) => group)))
    printTable(
      group,
      rows.filter((row) => row.group === group),
      names,
    );
}

function data() {
  const problems = [
    ...[...tuningCases(), ...checkCases()].flatMap(({ id, quotes }) =>
      quotes.some(
        ({ file, text }) =>
          textOf(file).split(text).length !== 2 || text !== text.trim(),
      )
        ? [`${id}: a key quote is not unique or has outer spaces`]
        : [],
    ),
    ...notes
      .filter(({ place }) => place.end <= place.start)
      .map(({ id }) => `${id}: no saved quote`),
  ];
  console.log(
    `${files.size} files, ${notes.length} notes, ${tuningCases().length} and ${checkCases().length} questions.`,
  );
  console.log(problems.join('\n') || 'Every quote has its place.');
  if (problems.length) process.exitCode = 1;
}

async function tuning() {
  const result = await compare(tuningCases());
  const { rows } = result;
  const chunks = rows.filter(({ method, chunk }) => method === 'N10' && chunk);
  console.log(
    `Scorer check: N10 reaches ${chunks.length} of 96 key chunks. The better matching test had 76.`,
  );
  printAll('Tuning', rows, methodNames);
  const candidate = chooseCandidate(totals(rows, 'N10'), {
    M1: totals(rows, 'M1'),
    M2: totals(rows, 'M2'),
  });
  console.log(`\nChoice: ${candidate}`);
  save('tuning-results.json', { candidate, ...result });
  save('candidate.json', { candidate });
}

async function check() {
  if (existsSync(here('check-results.json')))
    throw new Error('The check has already run. It runs once.');
  const { candidate } = read<{ candidate: Candidate }>('candidate.json');
  const result = await compare(checkCases());
  // Only the choice is compared. The other method is not reported.
  const names: Method[] = ['N10', candidate];
  const rows = result.rows.filter(({ method }) => names.includes(method));
  const marks = passMarks(totals(rows, 'N10'), totals(rows, candidate));
  const passed = Object.values(marks).every(Boolean);
  save('check-results.json', { candidate, marks, passed, ...result, rows });
  printAll('Check', rows, names);
  console.log(JSON.stringify({ candidate, marks, passed }, null, 1));
}

const step = process.argv[2];
if (step === 'data') data();
else if (step === 'tuning') await tuning();
else if (step === 'check') await check();
else throw new Error('Choose data, tuning or check.');
