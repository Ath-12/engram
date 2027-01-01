// Compares six ways to embed the saved notes. README.md holds the rules.
// Run from the repository root with MODEL_CACHE_DIR set, after
// source-reading/build.ts:
//   node --experimental-transform-types eval/better-matching/run.ts <step>
// Steps: check, tuning, packet <folder>, questions <folder>, holdout, extra.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createLocalEmbedder } from '../../packages/core/src/embed.node.ts';
import { loadLibrary } from '../source-reading/library.ts';
import type { SavedNote } from '../source-reading/notes.ts';
import type { Question } from '../source-reading/run.ts';
import {
  candidates,
  chooseCandidate,
  indexes,
  lost,
  noteTexts,
  passes,
  passMarks,
  rankNotes,
  winner,
  type Candidate,
  type IndexName,
  type Totals,
} from './methods.ts';
import { loadEmbedder, type ModelName, type TestEmbedder } from './models.ts';
import {
  chunksOfQuote,
  questionProblems,
  type NewQuestion,
} from './questions.ts';

const sets = ['tuning', 'holdout'] as const;
const here = (name: string) => new URL(name, import.meta.url);
const read = <T>(url: URL | string) =>
  JSON.parse(readFileSync(url, 'utf8')) as T;
const save = (name: string, value: unknown) =>
  writeFileSync(here(name), `${JSON.stringify(value, null, 1)}\n`);

// The names of the sets are those of the earlier test. Both are used data.
const files = new Map(
  sets.flatMap(loadLibrary).map((file) => [file.id, file] as const),
);
const notes = sets.flatMap(
  (set) =>
    read<{ notes: SavedNote[] }>(here(`../source-reading/${set}/notes.json`))
      .notes,
);
const headings = new Map(
  [...files.values()].flatMap((file) =>
    file.source.chunks.map(
      ({ ordinal, locator }) =>
        [
          `${file.id}-${String(ordinal).padStart(2, '0')}` as string,
          locator.heading,
        ] as const,
    ),
  ),
);

interface Case {
  id: string;
  group: string;
  question: string;
  // One entry per place. A question with two places needs both.
  everyPlace: boolean;
  places: { file: string; chunks: string[] }[];
}
const place = (file: string, quote: string) => ({
  file,
  chunks: chunksOfQuote(files.get(file)!, quote),
});
const usedCases = sets.flatMap((set) =>
  read<Question[]>(here(`../source-reading/${set}/questions.json`))
    .filter(({ group }) => group !== 'none')
    .map((entry): Case => ({
      id: `${set} ${entry.id}`,
      group: entry.group,
      question: entry.question,
      everyPlace: entry.two_places,
      places: entry.quotes.map(({ file, text }) => place(file, text)),
    })),
);

interface Row {
  question: string;
  group: string;
  index: IndexName;
  file5: boolean;
  file10: boolean;
  chunk5: boolean;
  chunk10: boolean;
  ms: number;
}

const loaded = new Map<ModelName, Promise<TestEmbedder>>();
function embedderFor(model: ModelName) {
  const found = loaded.get(model) ?? loadEmbedder(model);
  loaded.set(model, found);
  return found;
}

async function buildIndex(name: IndexName) {
  const { model, context } = indexes[name];
  const embedder = await embedderFor(model);
  const items = [];
  let shortened = 0;
  for (const { id, text, file, chunk } of notes) {
    const { vector, used } = await embedder.note(
      noteTexts(text, context, {
        label: files.get(file)!.label,
        heading: headings.get(chunk),
      }),
    );
    if (used) shortened++;
    items.push({ id, text, file, chunk, vector });
  }
  return { name, embedder, items, shortened };
}
type Index = Awaited<ReturnType<typeof buildIndex>>;

async function score(
  { name, embedder, items }: Index,
  cases: Case[],
  inScope: (item: Index['items'][number], id: string) => boolean = () => true,
) {
  // The model is loaded. One throwaway question warms it up.
  await embedder.question('warm up');
  const rows: Row[] = [];
  for (const { id, group, question, everyPlace, places } of cases) {
    const started = performance.now();
    const vector = await embedder.question(question);
    const ms = performance.now() - started;
    const ranked = rankNotes(
      question,
      vector,
      items.filter((item) => inScope(item, id)),
    );
    const reached = (
      k: number,
      hit: (
        item: Index['items'][number],
        at: Case['places'][number],
      ) => boolean,
    ) => {
      const hits = places.map((at) =>
        ranked.slice(0, k).some((item) => hit(item, at)),
      );
      return everyPlace ? hits.every(Boolean) : hits.some(Boolean);
    };
    const inFile = (item: { file: string }, at: { file: string }) =>
      item.file === at.file;
    const inChunk = (item: { chunk: string }, at: { chunks: string[] }) =>
      at.chunks.includes(item.chunk);
    rows.push({
      question: id,
      group,
      index: name,
      file5: reached(5, inFile),
      file10: reached(10, inFile),
      chunk5: reached(5, inChunk),
      chunk10: reached(10, inChunk),
      ms: Math.round(ms * 10) / 10,
    });
  }
  return rows;
}

function totals(rows: Row[]): Totals {
  const ids = (key: 'file5' | 'file10' | 'chunk5' | 'chunk10') =>
    rows.filter((row) => row[key]).map(({ question }) => question);
  return {
    files5: ids('file5'),
    files10: ids('file10'),
    chunks5: ids('chunk5'),
    chunks10: ids('chunk10'),
  };
}
const slowest = (rows: Row[]) => Math.max(...rows.map(({ ms }) => ms));

function printTable(title: string, rows: Row[], names: readonly IndexName[]) {
  const base = totals(rows.filter(({ index }) => index === 'A'));
  const of = new Set(rows.map(({ question }) => question)).size;
  console.log(`\n${title} (${of} questions)`);
  console.log(
    'Index | File top 5 | File top 10 | Chunk top 5 | Chunk top 10 | Chunks gained | Chunks lost | Slowest ms',
  );
  for (const name of names) {
    const own = rows.filter(({ index }) => index === name);
    const sums = totals(own);
    console.log(
      [
        name,
        sums.files5.length,
        sums.files10.length,
        sums.chunks5.length,
        sums.chunks10.length,
        lost(sums.chunks10, base.chunks10),
        lost(base.chunks10, sums.chunks10),
        slowest(own),
      ].join(' | '),
    );
  }
}
function printGroups(rows: Row[], names: readonly IndexName[]) {
  for (const group of new Set(rows.map((row) => row.group)))
    printTable(
      group,
      rows.filter((row) => row.group === group),
      names,
    );
}

// Neutral names, so that nobody can copy words from a title into a question.
const neutral = [...files.values()]
  .map((file) => ({
    file,
    order: createHash('sha256')
      .update(`better-matching ${file.id}`)
      .digest('hex'),
  }))
  .sort((x, y) => (x.order < y.order ? -1 : 1))
  .map(({ file }, index) => ({
    file,
    name: `doc-${String(index + 1).padStart(2, '0')}${file.kind === 'transcript' ? '.txt' : '.md'}`,
  }));

async function check() {
  const problems = [
    ...notes
      .filter(({ chunk }) => !headings.has(chunk))
      .map(({ id }) => `${id}: unknown chunk`),
    ...usedCases.flatMap(({ id, places }) =>
      places.some(({ chunks }) => !chunks.length) ? [`${id}: no chunk`] : [],
    ),
  ];
  const production = createLocalEmbedder();
  const own = await embedderFor('minilm');
  for (const { id, text } of notes.slice(0, 50)) {
    const expected = await production(text);
    const { vector } = await own.note([text]);
    // Production averages in 32-bit numbers, which moves the eighth decimal.
    if (vector.some((value, i) => Math.abs(value - expected[i]) > 1e-6))
      problems.push(`${id}: the vector differs from production`);
  }
  console.log(`${files.size} files, ${notes.length} notes.`);
  console.log(`${usedCases.length} used questions with an answer.`);
  console.log(
    problems.join('\n') || 'Notes, quotes and today’s vectors match.',
  );
  if (problems.length) process.exitCode = 1;
}

async function tuning() {
  const rows: Row[] = [];
  const names = Object.keys(indexes) as IndexName[];
  for (const name of names) {
    const index = await buildIndex(name);
    if (name === 'A') {
      // The earlier test searched each set on its own and found 77 of 96.
      const setOf = new Map(
        sets.flatMap((set) => loadLibrary(set).map(({ id }) => [id, set])),
      );
      const again = await score(index, usedCases, ({ file }, id) =>
        id.startsWith(setOf.get(file)!),
      );
      console.log(
        `Scorer check, each set on its own: A reaches ${totals(again).chunks10.length} of 96 key chunks. Expected 77.`,
      );
    }
    rows.push(...(await score(index, usedCases)));
    console.log(`${name} done, ${index.shortened} notes lost their heading.`);
  }
  printTable('Tuning, used questions', rows, names);
  printGroups(rows, names);
  const of = (name: IndexName) =>
    totals(rows.filter(({ index }) => index === name));
  const candidate = chooseCandidate(
    of('A'),
    Object.fromEntries(candidates.map((name) => [name, of(name)])) as Record<
      Candidate,
      Totals
    >,
  );
  console.log(`\nCandidate: ${candidate}`);
  save('tuning-results.json', { candidate, rows });
  save('candidate.json', { candidate });
}

function packet(folder: string) {
  mkdirSync(folder, { recursive: true });
  for (const { file, name } of neutral) {
    const path = join(folder, file.kind);
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, name), file.text);
  }
  console.log(`${neutral.length} files written.`);
}

function questions(folder: string) {
  const idOf = new Map(neutral.map(({ name, file }) => [name, file.id]));
  const written = read<NewQuestion[]>(join(folder, 'questions.json'));
  const mapped = written.map((entry) => ({
    ...entry,
    file: idOf.get(entry.file) ?? entry.file,
  }));
  const nameOf = new Map(neutral.map(({ name, file }) => [file.id, name]));
  const problems = questionProblems(mapped, files).map((line) => {
    const [id, ...rest] = line.split(':');
    return [nameOf.get(id) ?? id, ...rest].join(':');
  });
  console.log(problems.join('\n') || 'All 48 questions pass the code checks.');
  if (problems.length) process.exitCode = 1;
  else save('questions.json', mapped);
}

async function holdout() {
  if (existsSync(here('holdout-results.json')))
    throw new Error('The holdout has already run. It runs once.');
  const { candidate } = read<{ candidate: Candidate }>(here('candidate.json'));
  const fresh = read<NewQuestion[]>(here('questions.json'));
  const problems = questionProblems(fresh, files);
  if (problems.length) throw new Error(problems.join('\n'));
  const cases = fresh.map(({ id, group, question, file, quote }): Case => ({
    id,
    group,
    question,
    everyPlace: false,
    places: [place(file, quote)],
  }));
  const names = [...new Set<IndexName>(['A', 'B', candidate])];
  const rows: Row[] = [];
  for (const name of names)
    rows.push(...(await score(await buildIndex(name), cases)));
  printTable('Holdout, new questions', rows, names);
  printGroups(rows, names);

  const a = totals(rows.filter(({ index }) => index === 'A'));
  const judge = (name: Candidate) => {
    const own = rows.filter(({ index }) => index === name);
    const sums = totals(own);
    const marks = passMarks(a, sums, slowest(own));
    return { totals: sums, marks, passed: passes(marks) };
  };
  const results = { [candidate]: judge(candidate), B: judge('B') };
  const verdict = {
    candidate,
    marks: Object.fromEntries(
      Object.entries(results).map(([name, { marks }]) => [name, marks]),
    ),
    winner: winner(candidate, results[candidate], results.B) ?? null,
  };
  const withNotes = new Set(notes.map(({ chunk }) => chunk));
  const usedChunks = new Set(
    usedCases.flatMap(({ places }) => places.flatMap(({ chunks }) => chunks)),
  );
  const count = (chosen: Set<string>) =>
    cases.filter(({ places: [{ chunks }] }) =>
      chunks.some((chunk) => chosen.has(chunk)),
    ).length;
  console.log(
    `\nKey chunk has a saved note: ${count(withNotes)} of ${cases.length}.`,
  );
  console.log(
    `Key chunk also held an answer to a used question: ${count(usedChunks)}.`,
  );
  console.log(JSON.stringify(verdict, null, 1));
  save('holdout-results.json', { verdict, rows });
}

// Added after the holdout, to explain it. It changes no result.
async function extra() {
  const fresh = read<NewQuestion[]>(here('questions.json'));
  const { rows } = read<{ rows: Row[] }>(here('holdout-results.json'));
  const span = (file: string, quote: string) => {
    const { text } = files.get(file)!;
    const start = Buffer.byteLength(text.slice(0, text.indexOf(quote)));
    return { file, start, end: start + Buffer.byteLength(quote) };
  };
  type Span = ReturnType<typeof span>;
  const overlap = (x: Span, y: Span) =>
    x.file === y.file && x.start < y.end && y.start < x.end;

  const used = sets
    .flatMap((set) =>
      read<Question[]>(here(`../source-reading/${set}/questions.json`)),
    )
    .flatMap(({ quotes }) => quotes.map(({ file, text }) => span(file, text)));
  const repeated = new Set(
    fresh
      .filter(({ file, quote }) =>
        used.some((other) => overlap(other, span(file, quote))),
      )
      .map(({ id }) => id),
  );
  console.log(
    `${repeated.size} of ${fresh.length} quotes overlap the quote of a used question.`,
  );
  const spans = new Map(
    notes.map(({ id, file, startByte, endByte }) => [
      id,
      { file, start: startByte, end: endByte },
    ]),
  );
  const quoted = fresh.filter(({ file, quote }) =>
    [...spans.values()].some((note) => overlap(note, span(file, quote))),
  );
  for (const name of ['A', 'B'] as const) {
    const chunks = totals(rows.filter(({ index }) => index === name)).chunks10;
    const again = chunks.filter((id) => repeated.has(id)).length;
    const { embedder, items } = await buildIndex(name);
    let exact = 0;
    for (const { question, file, quote } of quoted) {
      const ranked = rankNotes(
        question,
        await embedder.question(question),
        items,
      );
      if (ranked.some(({ id }) => overlap(spans.get(id)!, span(file, quote))))
        exact++;
    }
    console.log(
      `${name}: key chunks ${again} on those, ${chunks.length - again} on the others. Notes that quote the answer's passage: ${exact} of ${quoted.length}.`,
    );
  }
}

const [step, folder] = process.argv.slice(2);
if (step === 'check') await check();
else if (step === 'tuning') await tuning();
else if (step === 'packet' && folder) packet(folder);
else if (step === 'questions' && folder) questions(folder);
else if (step === 'holdout') await holdout();
else if (step === 'extra') await extra();
else
  throw new Error('Choose check, tuning, packet, questions, holdout or extra.');
