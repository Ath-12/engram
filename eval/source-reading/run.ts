// Runs the methods and scores them. Steps, in order:
//   run.ts <set> check-questions    quotes occur once, groups are complete
//   run.ts <set> link-packet        notes of the short files, for one subagent
//   run.ts <set> link-save          keeps links with real evidence
//   run.ts <set> pick-files         method D, step 1 packet
//   run.ts <set> search             A5, A20, B, C, G and the files for E
//   run.ts <set> pick-sections      methods D and E, step 2 packets
//   run.ts <set> grade              shuffled packets without method names
//   run.ts <set> score              joins the grades and prints the tables
//   run.ts holdout answer           returned texts of A5 and the candidate
//   run.ts holdout answer-grade     shuffled answers without method names
//   run.ts holdout answer-score     right, wrong, missed or correctly empty
// Returned original text stays in .cache because it holds public documents.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import {
  candidates,
  chooseCandidate,
  graphDeservesBiggerTest,
  methods,
  retrievalMarks,
  runHoldout,
  type Candidate,
  type Method,
  type Totals,
} from './gates.ts';
import { loadLibrary, readSetName } from './library.ts';
import type { SavedNote } from './notes.ts';
import {
  linkedNotes,
  prepareSearch,
  type Link,
  type NoteItem,
} from './search.ts';
import { renderTree, sectionCap, type Trees } from './trees.ts';

export interface Question {
  id: string;
  group: 'structured' | 'transcript' | 'linked' | 'none';
  two_places: boolean;
  question: string;
  key_fact: string | null;
  quotes: { file: string; text: string }[];
}
interface Returned {
  // What the grader and the answering AI see.
  text: string;
  // Original source text inside it, for the quote check.
  source: string[];
  // Everything an AI had to read for this question, including lists and trees.
  tokens: number;
  ms: number;
}
type Results = Record<string, Partial<Record<Method, Returned>>>;

const set = readSetName(process.argv[2]);
const step = process.argv[3];
const local = (name: string) => new URL(`${set}/${name}`, import.meta.url);
const cache = new URL(`../../.cache/source-reading/${set}/`, import.meta.url);
mkdirSync(cache, { recursive: true });
const read = <T>(url: URL) => JSON.parse(readFileSync(url, 'utf8')) as T;
const write = (url: URL, value: unknown) =>
  writeFileSync(url, JSON.stringify(value, null, 1) + '\n');
const blind = (name: string, text: string) => {
  const folder = join(process.env.BLIND_DIR!, `${name.split('/')[0]}`);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(process.env.BLIND_DIR!, name), text);
};

const files = loadLibrary(set);
const fileById = new Map(files.map((file) => [file.id, file]));
const questions = read<Question[]>(local('questions.json'));
const answerable = questions.filter(({ group }) => group !== 'none');
const readNotes = () => read<{ notes: SavedNote[] }>(local('notes.json')).notes;
const flat = (text: string) => text.replace(/\s+/gu, ' ').trim();

// Holdout runs only A5, A20, the one committed candidate and G.
const choice = new URL('candidate.json', import.meta.url);
const activeMethods: readonly Method[] =
  set === 'tuning'
    ? methods
    : existsSync(choice)
      ? ['A5', 'A20', read<{ candidate: Candidate }>(choice).candidate, 'G']
      : [];

const fileList = files
  .map(
    ({ id, label, source }) =>
      `${id} | ${label} | ${source.originalTokenCount} tokens`,
  )
  .join('\n');
const renderNote = ({ note, text }: NoteItem, relation?: string) =>
  `- ${text} (source: ${fileById.get(note.file)!.label}${relation ? `; ${relation}` : ''})`;
const renderSource = (file: string, text: string) =>
  `[original text from: ${fileById.get(file)!.label}]\n${text}`;

function checkQuestions() {
  const sizes = { structured: 18, transcript: 18, linked: 12, none: 12 };
  const problems: string[] = [];
  for (const [group, size] of Object.entries(sizes)) {
    const own = questions.filter((q) => q.group === group);
    if (own.length !== size) problems.push(`${group}: ${own.length}`);
    const two = own.filter((q) => q.two_places).length;
    if (/^(?:structured|transcript)$/u.test(group) && two !== 6)
      problems.push(`${group}: ${two} two-place questions`);
  }
  if (new Set(questions.map(({ id }) => id)).size !== 60)
    problems.push('question IDs repeat');
  for (const { id, group, two_places, key_fact, quotes } of questions) {
    if (group === 'none') {
      if (key_fact || quotes.length) problems.push(`${id}: has an answer`);
      continue;
    }
    if (!key_fact) problems.push(`${id}: no key fact`);
    if (
      quotes.length < (two_places && group !== 'linked' ? 2 : 1) ||
      quotes.length > 2
    )
      problems.push(`${id}: ${quotes.length} quotes`);
    for (const { file, text } of quotes) {
      const source = fileById.get(file);
      const count = source ? source.text.split(text).length - 1 : -1;
      if (count !== 1)
        problems.push(`${id}: quote in ${file} occurs ${count} times`);
      if (source && group !== 'linked' && source.kind !== group)
        problems.push(`${id}: ${file} is not ${group}`);
    }
  }
  console.log(problems.length ? problems.join('\n') : 'All questions pass.');
  if (problems.length) process.exitCode = 1;
}

function linkPacket() {
  const notes = readNotes().filter(
    ({ file }) => fileById.get(file)!.kind === 'short',
  );
  blind(
    `links-${set}/packet.md`,
    notes
      .map(
        ({ id, file, text, quote }) =>
          `${id} | file: ${fileById.get(file)!.label} | note: ${text} | quote: ${flat(quote)}`,
      )
      .join('\n') + '\n',
  );
  console.log({ notes: notes.length });
}

function linkSave() {
  const notes = new Map(readNotes().map((note) => [note.id, note]));
  const types = new Set([
    'because_of',
    'replaces',
    'depends_on',
    'same_subject',
  ]);
  const all = [
    ...read<Link[]>(local('links-within.json')).map((l) => ({
      ...l,
      scope: 'within',
    })),
    ...read<Link[]>(local('links-across-raw.json')).map((l) => ({
      ...l,
      scope: 'across',
    })),
  ];
  const dropped: Record<string, number> = {};
  const seen = new Set<string>();
  const kept = all.filter(({ from, to, type, evidence, scope }) => {
    const reject = (reason: string) => {
      dropped[reason] = (dropped[reason] ?? 0) + 1;
      return false;
    };
    const ends = [notes.get(from), notes.get(to)];
    if (!ends[0] || !ends[1] || from === to) return reject('unknown note');
    if (!types.has(type)) return reject('unknown type');
    const short = ends.every((n) => fileById.get(n!.file)!.kind === 'short');
    if (!short) return reject('not a short file');
    if ((ends[0].file === ends[1].file) !== (scope === 'within'))
      return reject('wrong scope');
    // Evidence must be text or a date that really stands in one of the two.
    const support = ends
      .map((n) => {
        const file = fileById.get(n!.file)!;
        return scope === 'within'
          ? `${file.label} ${file.text}`
          : `${file.label} ${n!.text} ${n!.quote}`;
      })
      .map((text) => flat(text).toLowerCase());
    const wanted = flat(evidence ?? '').toLowerCase();
    if (wanted.length < 4 || !support.some((text) => text.includes(wanted)))
      return reject('no real evidence');
    const key = [from, to, type].join();
    if (seen.has(key)) return reject('repeat');
    seen.add(key);
    return true;
  });
  write(local('links.json'), kept);
  const count: Record<string, number> = {};
  for (const { type, scope } of kept) {
    count[`${scope} ${type}`] = (count[`${scope} ${type}`] ?? 0) + 1;
  }
  console.log({ proposed: all.length, kept: kept.length, count, dropped });
}

const questionLines = (list: Question[]) =>
  list.map(({ id, question }) => `${id}: ${question}`).join('\n');

function pickFiles() {
  blind(
    `pick-files-${set}/packet.md`,
    `# Files\n\nid | name | size\n${fileList}\n\n# Questions\n\n${questionLines(questions)}\n`,
  );
  console.log({ fileListTokens: countTokens(fileList) });
}

async function search() {
  const notes = readNotes();
  const links = read<Link[]>(local('links.json'));
  const index = await prepareSearch(files, notes);
  const results: Results = {};
  const filesForE: Record<string, string[]> = {};
  const time = async <T>(run: () => T | Promise<T>) => {
    const start = performance.now();
    return { value: await run(), ms: performance.now() - start };
  };
  await index.embed('warm up');
  for (const { id, question } of questions) {
    const { value: vector, ms: embedMs } = await time(() =>
      index.embed(question),
    );
    const a5 = await time(() => index.rankNotes(question, vector, 5));
    const a20 = await time(() => index.rankNotes(question, vector, 20));
    const opened = await time(() => index.open(a5.value));
    const c = await time(() => ({
      notes: index.rankNotes(question, vector, 3),
      passages: index.rankPassages(question, vector, 3),
    }));
    const g = await time(() => linkedNotes(a5.value, index.noteItems, links));
    const pack = (lines: string[], source: string[], ms: number): Returned => {
      const text = lines.join('\n');
      return { text, source, tokens: countTokens(text), ms: embedMs + ms };
    };
    const five = a5.value.map((item) => renderNote(item));
    const row: Partial<Record<Method, Returned>> = {
      A5: pack(five, [], a5.ms),
      A20: pack(
        a20.value.map((item) => renderNote(item)),
        [],
        a20.ms,
      ),
      B: pack(
        [
          ...five,
          ...opened.value.map(({ file, text }) => renderSource(file, text)),
        ],
        opened.value.map(({ text }) => text),
        a5.ms + opened.ms,
      ),
      C: pack(
        [
          ...c.value.notes.map((item) => renderNote(item)),
          ...c.value.passages.map(({ file, text }) => renderSource(file, text)),
        ],
        c.value.passages.map(({ text }) => text),
        c.ms,
      ),
      G: pack(
        [
          ...five,
          ...g.value.map(({ item, relation }) => renderNote(item, relation)),
        ],
        [],
        a5.ms + g.ms,
      ),
    };
    results[id] = Object.fromEntries(
      Object.entries(row).filter(([m]) => activeMethods.includes(m as Method)),
    );
    if (activeMethods.includes('E')) {
      // C's search on a longer list, until three different files appear.
      const hits = [
        ...index
          .rankNotes(question, vector, 200)
          .map((n) => ({ file: n.note.file, score: n.rerank_score })),
        ...index
          .rankPassages(question, vector, 200)
          .map((p) => ({ file: p.file, score: p.rerank_score })),
      ].sort((x, y) => y.score - x.score);
      filesForE[id] = [...new Set(hits.map(({ file }) => file))].slice(0, 3);
    }
  }
  write(new URL('results.json', cache), results);
  if (activeMethods.includes('E')) write(local('files-e.json'), filesForE);
  console.log({
    notes: notes.length,
    passages: index.passages.length,
    passageTokens: index.passages.reduce((n, p) => n + countTokens(p.text), 0),
    embedNotesMs: Math.round(index.notesMs),
    embedPassagesMs: Math.round(index.passagesMs),
  });
}

type Picks = Record<string, string[]>;
// Picks come from a subagent, so reject anything outside what it was shown.
function readPicks(
  name: string,
  limit: number,
  allowed: (q: string) => string[],
) {
  const picks = read<Picks>(local(name));
  for (const { id } of questions) {
    const own = picks[id];
    if (
      !Array.isArray(own) ||
      own.length > limit ||
      new Set(own).size !== own.length
    )
      throw new Error(`${name}: bad picks for ${id}`);
    for (const pick of own)
      if (!allowed(id).includes(pick))
        throw new Error(`${name}: ${id} picked ${pick}`);
  }
  return picks;
}

const filePicks = (method: 'D' | 'E') =>
  method === 'D'
    ? readPicks('picks-d-files.json', 3, () => files.map(({ id }) => id))
    : read<Picks>(local('files-e.json'));

function pickSections() {
  const trees = read<Trees>(local('trees.json'));
  for (const method of ['D', 'E'] as const) {
    if (!activeMethods.includes(method)) continue;
    const picks = filePicks(method);
    for (const [part, own] of [
      questions.slice(0, 30),
      questions.slice(30),
    ].entries()) {
      const shown = files.filter(({ id }) =>
        own.some((q) => picks[q.id].includes(id)),
      );
      blind(
        `pick-sections-${set}-${method.toLowerCase()}${part + 1}/packet.md`,
        `# Section trees\n\nEach line: section id | position | title | size\n\n${shown
          .map((file) => renderTree(file, trees[file.id]))
          .join('\n\n')}\n\n# Questions\n\n${own
          .map(
            ({ id, question }) =>
              `${id}: ${question}\n  files for this question: ${picks[id].join(', ') || 'none'}`,
          )
          .join('\n')}\n`,
      );
    }
  }
}

function addOpenedSections(results: Results) {
  const trees = read<Trees>(local('trees.json'));
  for (const method of ['D', 'E'] as const) {
    if (!activeMethods.includes(method)) continue;
    const picks = filePicks(method);
    const sections = readPicks(
      `picks-${method.toLowerCase()}-sections.json`,
      2,
      (q) => picks[q].flatMap((file) => trees[file].map(({ id }) => id)),
    );
    for (const { id } of questions) {
      const opened = sections[id].map((sectionId) => {
        const file = fileById.get(sectionId.split('.')[0])!;
        const { start, end } = trees[file.id].find((s) => s.id === sectionId)!;
        let text = file.text.slice(start, end).trim();
        if (countTokens(text) > sectionCap) {
          // Binary search for the longest start that fits the cap.
          let low = 0;
          let high = text.length;
          while (high - low > 1) {
            const middle = Math.floor((low + high) / 2);
            if (countTokens(text.slice(0, middle)) <= sectionCap) low = middle;
            else high = middle;
          }
          text = text.slice(0, low);
        }
        return { file: file.id, text };
      });
      const text = opened.map((s) => renderSource(s.file, s.text)).join('\n');
      const shownTrees = picks[id]
        .map((f) => renderTree(fileById.get(f)!, trees[f]))
        .join('\n\n');
      results[id][method] = {
        text,
        source: opened.map((s) => s.text),
        tokens:
          (method === 'D' ? countTokens(fileList) : 0) +
          countTokens(shownTrees) +
          countTokens(text),
        ms: 0,
      };
    }
  }
}

const textKey = (id: string, text: string) =>
  createHash('sha256').update(`order-7|${id}|${text}`).digest('hex');

function loadResults() {
  const results = read<Results>(new URL('results.json', cache));
  addOpenedSections(results);
  return results;
}

// Equal texts get one letter, so equal results always get equal grades.
function shuffledTexts(id: string, results: Results) {
  const texts = activeMethods.map((m) => results[id][m]!.text);
  return [...new Set(texts.filter(Boolean))].sort((a, b) =>
    textKey(id, a) < textKey(id, b) ? -1 : 1,
  );
}

// Holdout has fewer methods, so four packets hold as many tokens as eight on tuning.
const packetCount = set === 'holdout' ? 4 : 8;
function grade() {
  const results = loadResults();
  for (let part = 0; part < packetCount; part++) {
    const own = answerable.filter((_, i) => i % packetCount === part);
    const packet = own
      .map(({ id, question, key_fact }) => {
        const texts = shuffledTexts(id, results).map(
          (text, i) =>
            `<<<< ${id} TEXT ${i + 1} >>>>\n${text}\n<<<< END ${id} TEXT ${i + 1} >>>>`,
        );
        return `=================== ${id}\nQUESTION: ${question}\nKEY FACT: ${key_fact}\nNUMBER OF TEXTS: ${texts.length}\n\n${texts.join('\n\n')}`;
      })
      .join('\n\n');
    blind(`grade-${set}-${part + 1}/packet.md`, packet + '\n');
    console.log(
      part + 1,
      own.length,
      'questions',
      countTokens(packet),
      'tokens',
    );
  }
}

const verdicts = ['found', 'partly', 'not found', 'contradicts'] as const;
type Verdict = (typeof verdicts)[number];

function score() {
  const results = loadResults();
  const grades = read<Record<string, Verdict[]>>(local('grades.json'));
  const rows = questions.map(({ id, group, quotes }) => {
    const texts = shuffledTexts(id, results);
    const own = Object.fromEntries(
      activeMethods.map((m) => {
        const { text, source, tokens, ms } = results[id][m]!;
        let verdict: Verdict | null = null;
        if (group !== 'none') {
          verdict = text ? grades[id]?.[texts.indexOf(text)] : 'not found';
          if (!verdicts.includes(verdict))
            throw new Error(`No grade: ${id} ${m}`);
        }
        const inside = quotes.filter((q) =>
          source.some((s) => flat(s).includes(flat(q.text))),
        ).length;
        return [
          m,
          {
            verdict,
            empty: !text,
            tokens,
            ms: Math.round(ms * 10) / 10,
            quotesInside: source.length ? inside : null,
          },
        ];
      }),
    );
    return { id, group, quotes: quotes.length, ...own } as {
      id: string;
      group: Question['group'];
      quotes: number;
    } & Record<
      Method,
      {
        verdict: Verdict | null;
        empty: boolean;
        tokens: number;
        ms: number;
        quotesInside: number | null;
      }
    >;
  });
  const totals = {} as Record<Method, Totals>;
  const table = activeMethods.map((m) => {
    const found = (group?: string) =>
      rows
        .filter(
          (r) => r[m].verdict === 'found' && (!group || r.group === group),
        )
        .map(({ id }) => id);
    const tokens = rows.map((r) => r[m].tokens);
    totals[m] = {
      found: found(),
      meanTokens: tokens.reduce((a, b) => a + b, 0) / rows.length,
    };
    return {
      method: m,
      found: found().length,
      structured: found('structured').length,
      transcript: found('transcript').length,
      linked: found('linked').length,
      partly: rows.filter((r) => r[m].verdict === 'partly').length,
      contradicts: rows.filter((r) => r[m].verdict === 'contradicts').length,
      emptyOnNone: rows.filter((r) => r.group === 'none' && r[m].empty).length,
      meanTokens: Math.round(totals[m].meanTokens),
      maxTokens: Math.max(...tokens),
      meanMs:
        Math.round((rows.reduce((n, r) => n + r[m].ms, 0) / rows.length) * 10) /
        10,
      lostFromA5: totals.A5.found.filter((id) => !found().includes(id)).length,
    };
  });
  const disagreements = rows.flatMap((r) =>
    activeMethods.flatMap((m) => {
      const { verdict, quotesInside } = r[m];
      if (verdict === null || quotesInside === null) return [];
      const all = quotesInside === r.quotes;
      return all === (verdict === 'found')
        ? []
        : [{ id: r.id, method: m, verdict, quotesInside, quotes: r.quotes }];
    }),
  );
  const linked = new Set(
    questions.filter((q) => q.group === 'linked').map((q) => q.id),
  );
  const shown = candidates.filter((c) => activeMethods.includes(c));
  const decision = {
    marks: Object.fromEntries(
      shown.map((c) => [c, retrievalMarks(totals.A5, totals.A20, totals[c])]),
    ),
    graphDeservesBiggerTest: graphDeservesBiggerTest(
      totals.A5,
      totals.G,
      linked,
    ),
    ...(set === 'tuning' && {
      candidate: chooseCandidate(totals.A5, totals.A20, totals),
      runHoldout: runHoldout(totals.A5, totals),
    }),
  };
  write(local('results.json'), { table, decision, disagreements, rows });
  console.table(table);
  console.log(JSON.stringify(decision, null, 1));
  console.log('grader and code disagree:', disagreements.length);
}

// The final check: can an AI answer correctly from the returned text alone?
const answering = () =>
  activeMethods.filter(
    (m) => m === 'A5' || candidates.includes(m as Candidate),
  );
const notInFiles = 'Not in the files';

function answer() {
  const results = loadResults();
  for (const method of answering())
    for (const part of [0, 1])
      blind(
        // The folder name hides the method from the answering subagent.
        `answer-${set}-${textKey('folder', method).slice(0, 6)}-${part + 1}/packet.md`,
        questions
          .filter((_, i) => i % 2 === part)
          .map(
            ({ id, question }) =>
              `=================== ${id}\nQUESTION: ${question}\nTEXT:\n${results[id][method]!.text || '(nothing was returned)'}`,
          )
          .join('\n\n') + '\n',
      );
  for (const m of answering()) console.log(m, textKey('folder', m).slice(0, 6));
}

type Answers = Record<string, string>;
const readAnswersOf = (method: Method) =>
  read<Answers>(local(`answers-${method}.json`));
const isEmptyAnswer = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z ]/gu, '')
    .trim() === notInFiles.toLowerCase();

function shuffledAnswers(id: string) {
  const own = answering().map((m) => readAnswersOf(m)[id].trim());
  return [...new Set(own.filter((text) => !isEmptyAnswer(text)))].sort(
    (a, b) => (textKey(id, a) < textKey(id, b) ? -1 : 1),
  );
}

function answerGrade() {
  blind(
    `answer-grade-${set}/packet.md`,
    answerable
      .map(({ id, question, key_fact }) => {
        const own = shuffledAnswers(id);
        return `=== ${id}\nQUESTION: ${question}\nKEY FACT: ${key_fact}\nNUMBER OF ANSWERS: ${own.length}\n${own.map((text, i) => `ANSWER ${i + 1}: ${flat(text)}`).join('\n')}`;
      })
      .join('\n\n') + '\n',
  );
}

function answerScore() {
  const grades = read<Record<string, ('right' | 'wrong' | 'missed')[]>>(
    local('answer-grades.json'),
  );
  const rows = answering().flatMap((method) =>
    questions.map(({ id, group }) => {
      const text = readAnswersOf(method)[id].trim();
      const empty = isEmptyAnswer(text);
      const outcome =
        group === 'none'
          ? empty
            ? 'correctly empty'
            : 'wrong'
          : empty
            ? 'missed'
            : grades[id][shuffledAnswers(id).indexOf(text)];
      if (!/^(?:right|wrong|missed|correctly empty)$/u.test(outcome))
        throw new Error(`No grade: ${method} ${id}`);
      return { method, id, group, outcome };
    }),
  );
  const count = (method: Method, outcome: string) =>
    rows.filter((r) => r.method === method && r.outcome === outcome).length;
  const table = answering().map((method) => ({
    method,
    right: count(method, 'right'),
    wrong: count(method, 'wrong'),
    missed: count(method, 'missed'),
    correctlyEmpty: count(method, 'correctly empty'),
  }));
  write(local('answer-results.json'), { table, rows });
  console.table(table);
}

const steps: Record<string, () => void | Promise<void>> = {
  'check-questions': checkQuestions,
  'link-packet': linkPacket,
  'link-save': linkSave,
  'pick-files': pickFiles,
  search,
  'pick-sections': pickSections,
  grade,
  score,
  answer,
  'answer-grade': answerGrade,
  'answer-score': answerScore,
};
if (!steps[step]) throw new Error(`Choose ${Object.keys(steps).join(', ')}.`);
if (
  set === 'holdout' &&
  existsSync(local('results.json')) &&
  !/^(?:check|link|answer)/u.test(step)
)
  throw new Error('Holdout has already been scored. Do not run it again.');
await steps[step]();
