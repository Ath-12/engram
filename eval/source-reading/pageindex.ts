// Grades the saved PageIndex runs: `packets` writes blind packets, `score` counts.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import type { Question } from './run.ts';

const work = new URL('../../.cache/pageindex/work/', import.meta.url);
const local = (name: string) => new URL(`holdout/${name}`, import.meta.url);
const json = <T>(url: URL) => JSON.parse(readFileSync(url, 'utf8')) as T;

interface Usage {
  input_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
  output_tokens: number;
}
interface Call {
  usage: Usage;
}
interface Run {
  id: string;
  answer: string;
  seconds: number;
  steps: { type: string; name: string; output?: { text?: string }[] }[];
  calls: Call[];
}

const questions = json<Question[]>(local('questions.json')).filter(
  ({ group }) => group === 'structured',
);
const context = readFileSync(new URL('context.txt', work), 'utf8');
const runs = questions.map(({ id }) =>
  json<Run>(new URL(`ask-${id}.json`, work)),
);

// What PageIndex gave its model, without JSON escapes.
function textRead(run: Run) {
  const strings = (value: unknown): string[] =>
    typeof value === 'string'
      ? [value]
      : value && typeof value === 'object'
        ? Object.values(value).flatMap(strings)
        : [];
  return run.steps
    .flatMap(({ output }) => output ?? [])
    .flatMap(({ text }) => strings(JSON.parse(text ?? '""')))
    .join('\n');
}
const rawRead = (run: Run) =>
  [
    context,
    ...run.steps.flatMap(({ output }) => (output ?? []).map((o) => o.text)),
  ].join('\n');

const sum = (calls: Call[]) =>
  calls.reduce(
    (total, { usage }) => ({
      read:
        total.read +
        usage.input_tokens +
        usage.cache_creation_input_tokens +
        usage.cache_read_input_tokens,
      written: total.written + usage.output_tokens,
    }),
    { read: 0, written: 0 },
  );
const mean = (values: number[]) =>
  Math.round(values.reduce((a, b) => a + b, 0) / values.length);

const packet = (rows: number[], text: (run: Run) => string, kind: string) =>
  rows
    .map((i) =>
      [
        `## ${questions[i].id}`,
        `QUESTION: ${questions[i].question}`,
        `KEY FACT: ${questions[i].key_fact}`,
        `${kind}:`,
        text(runs[i]),
        `END OF ${questions[i].id}`,
      ].join('\n'),
    )
    .join('\n\n');

if (process.argv[2] === 'packets') {
  const folder = process.env.BLIND_DIR!;
  const save = (name: string, text: string) => {
    mkdirSync(`${folder}/${name}`, { recursive: true });
    writeFileSync(`${folder}/${name}/packet.md`, text);
    console.log(name, countTokens(text), 'tokens');
  };
  const all = questions.map((_, i) => i);
  for (let part = 0; part < 3; part++)
    save(
      `pageindex-pages-${part + 1}`,
      packet(
        all.filter((i) => i % 3 === part),
        textRead,
        'TEXT',
      ),
    );
  save(
    'pageindex-answers',
    packet(all, ({ answer }) => answer, 'ANSWER'),
  );
} else {
  const pages = json<Record<string, string>>(local('pageindex-grades.json'));
  const answers = json<Record<string, string>>(local('pageindex-answers.json'));
  const allowed = ['found', 'partly', 'not found', 'contradicts'];
  // A PDF breaks lines anywhere, so compare without any spaces.
  const bare = (text: string) => text.replace(/\s+/gu, '');
  const rows = questions.map((question, i) => {
    if (!allowed.includes(pages[question.id]))
      throw new Error(`Missing grade for ${question.id}.`);
    const text = bare(textRead(runs[i]));
    return {
      id: question.id,
      pages: pages[question.id],
      answer: answers[question.id],
      quotes: question.quotes.length,
      quotesInside: question.quotes.filter((q) => text.includes(bare(q.text)))
        .length,
      tokensRead: countTokens(rawRead(runs[i])),
      reported: sum(runs[i].calls),
      seconds: runs[i].seconds,
    };
  });
  const index = ['H1', 'H2', 'H3'].map((id) =>
    json<{ seconds: number; calls: Call[] }>(new URL(`index-${id}.json`, work)),
  );
  const count = (key: 'pages' | 'answer', value: string) =>
    rows.filter((row) => row[key] === value).length;
  const summary = {
    found: count('pages', 'found'),
    partly: count('pages', 'partly'),
    contradicts: count('pages', 'contradicts'),
    answersRight: count('answer', 'right'),
    answersWrong: count('answer', 'wrong'),
    answersMissed: count('answer', 'missed'),
    meanTokensRead: mean(rows.map(({ tokensRead }) => tokensRead)),
    mostTokensRead: Math.max(...rows.map(({ tokensRead }) => tokensRead)),
    meanReportedRead: mean(rows.map(({ reported }) => reported.read)),
    meanReportedWritten: mean(rows.map(({ reported }) => reported.written)),
    meanSeconds: mean(rows.map(({ seconds }) => seconds * 10)) / 10,
    preparation: {
      ...sum(index.flatMap(({ calls }) => calls)),
      calls: index.flatMap(({ calls }) => calls).length,
      seconds: Math.round(index.reduce((a, { seconds }) => a + seconds, 0)),
    },
  };
  writeFileSync(
    local('pageindex-results.json'),
    JSON.stringify({ summary, rows }, null, 1) + '\n',
  );
  console.log(summary);
  console.log(
    'disagreements',
    rows.filter(
      (row) => (row.pages === 'found') !== (row.quotes === row.quotesInside),
    ),
  );
}
