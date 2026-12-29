import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import { library } from './fixture.ts';
import { prepare } from './current.ts';
import {
  bm25,
  candidates,
  checkPicks,
  compare,
  index,
  mix,
  outcome,
  select,
  summarize,
  type Candidate,
  type Row,
} from './score.ts';

const split = process.argv[2];
assert(split === 'tune' || split === 'holdout');
const local = (name: string) => new URL(name, import.meta.url);
const { files, notes, questions, contents, packet } = library(split);
const listCost = countTokens(contents);
console.log({
  files: files.length,
  long: files.filter((f) => f.notes.length >= 40).length,
  notes: notes.length,
  listCost,
});
if (process.argv[3] === 'packet') {
  writeFileSync(local(split + '-packet.txt'), packet, { flag: 'wx' });
  process.exit(0);
}
assert.equal(
  readFileSync(local(split + '-packet.txt'), 'utf8').replaceAll('\r\n', '\n'),
  packet,
);
const picks = checkPicks(
  JSON.parse(readFileSync(local(split + '-picks.json'), 'utf8')),
);
const locked =
  split === 'holdout'
    ? (readFileSync(local('candidate.txt'), 'utf8').trim() as Candidate)
    : null;
if (locked !== null) assert(candidates.includes(locked));
type Method = 'A' | Candidate | 'oracle';
const methods: Method[] = locked
  ? ['A', locked]
  : ['A', ...candidates, 'oracle'];
const rows: Record<Method, Row[]> = {
  A: [],
  B: [],
  C: [],
  D: [],
  E: [],
  oracle: [],
};
const output = local(split + '-results.json');
writeFileSync(output, 'Run started\n', { flag: 'wx' });
const docs = index(notes);
const current = await prepare(notes);
for (const question of questions) {
  const { q, query, target } = question;
  for (const method of methods) {
    const routed = ['C', 'D', 'E'].includes(method);
    const start = performance.now();
    const ids = method === 'oracle' ? (target ? [target.file] : []) : picks[q];
    const scope =
      routed || method === 'oracle'
        ? ids.flatMap((id) => files[id - 1].notes)
        : notes;
    const results =
      method === 'B' || method === 'C'
        ? bm25(query, scope, docs)
        : method === 'E'
          ? mix(await current(query, notes), await current(query, scope))
          : await current(query, scope);
    const ms = performance.now() - start;
    const tokens =
      (routed ? listCost : 0) +
      results.reduce((sum, r) => sum + countTokens(r.text), 0);
    rows[method].push(outcome(question, results, tokens, ms));
  }
}
const summary = Object.fromEntries(
  methods.map((m) => [
    m,
    {
      all: summarize(rows[m]),
      hint: summarize(rows[m].filter((r) => r.hint)),
      plain: summarize(rows[m].filter((r) => r.target && !r.hint)),
      comparison: compare(rows.A, rows[m]),
    },
  ]),
);
const selected = locked ?? select(rows.A, rows);
console.log(JSON.stringify({ summary, selected }, null, 2));
writeFileSync(
  output,
  JSON.stringify(
    {
      summary,
      selected,
      rows: Object.fromEntries(methods.map((m) => [m, rows[m]])),
    },
    null,
    2,
  ) + '\n',
);
