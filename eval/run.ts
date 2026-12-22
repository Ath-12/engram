import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import type { Pool } from 'pg';
import { parse } from 'yaml';
import { createIngestPool } from '../packages/core/src/ingest-store.ts';
import { searchMemory } from '../packages/core/src/search.ts';
import {
  scoreExpectedSourceHits,
  scoreRetrieval,
  type RetrievalCase,
} from './score.ts';

type GoldenEntry = {
  id?: string;
  query: string;
  expected: { fact: string; sources: string[] }[];
};
type EvalNote = { text: string; source_references: { source_id: string }[] };
const root = new URL('../', import.meta.url);

export async function loadGoldenSet(): Promise<GoldenEntry[]> {
  const entries = parse(
    await readFile(new URL('eval/golden.yaml', root), 'utf8'),
  );
  if (!Array.isArray(entries) || entries.length !== 30)
    throw new Error('Expected 30 golden cases.');
  return entries;
}

export async function loadSnapshotSources() {
  const data = await readFile(new URL('docs/DATA.md', root), 'utf8');
  const hashes = new Map(
    Array.from(
      data.matchAll(/^\| (file-\d{2}) \|.*`([a-f0-9]{64})` \|\r?$/gm),
      (m) => [m[2], m[1]],
    ),
  );
  if (hashes.size !== 16)
    throw new Error('Expected 16 distinct P4 source hashes.');
  return hashes;
}
function phraseTokens(text: string) {
  return (
    text
      .toLowerCase()
      .match(
        /\p{N}+(?:[.,]\p{N}+)+|[\p{L}\p{N}]+(?:['’]\p{L}+)*|[+−-](?=\p{N})|[%\p{Sc}]/gu,
      ) ?? []
  );
}

const negation =
  /^(?:no|not|never|neither|nor|without|cannot|false|untrue|incorrect)$|n['’]t$/u;

function matchesCitedPhrase(phrase: string[], sentences: string[][]) {
  if (!phrase.length) return false;
  const expectedNegation = phrase
    .filter((token) => negation.test(token))
    .join(' ');
  const expected = ` ${phrase.join(' ')} `;
  return sentences.some(
    (tokens) =>
      tokens.filter((token) => negation.test(token)).join(' ') ===
        expectedNegation && ` ${tokens.join(' ')} `.includes(expected),
  );
}

export async function evaluateQueries(
  entries: GoldenEntry[],
  sources: Map<string, string>,
  search: (query: string) => Promise<{ notes: EvalNote[] }>,
  record?: (entry: GoldenEntry, notes: EvalNote[]) => Promise<void>,
) {
  const ingested = new Set(sources.values());
  const cases: RetrievalCase[] = [];
  const covered: RetrievalCase[] = [];
  for (const entry of entries) {
    const { query, expected } = entry;
    const { notes } = await search(query);
    await record?.(entry, notes);
    const phrases = expected.map(({ fact }) =>
      phraseTokens(fact.normalize('NFKC')),
    );
    const results = notes.map((note) => {
      const sentences = note.text
        .normalize('NFKC')
        .split(/[!?;\r\n]+|(?<!\p{N})\.|\.(?!\p{N})/u)
        .map(phraseTokens);
      const sourceIds = note.source_references.flatMap(
        (ref) => sources.get(ref.source_id) ?? [],
      );
      const supportedClaimIndexes = phrases.flatMap((phrase, i) =>
        matchesCitedPhrase(phrase, sentences) ? [i] : [],
      );
      return { sourceIds, supportedClaimIndexes };
    });
    const item = { expected, results };
    cases.push(item);
    if (
      expected.some((claim) =>
        claim.sources.some((source) => ingested.has(source)),
      )
    )
      covered.push(item);
  }
  const { recallAt5, emptyPassed, emptyTotal } = scoreRetrieval(cases);
  const all =
    ((recallAt5 ?? 0) * (cases.length - emptyTotal) + emptyPassed) /
    cases.length;
  return {
    files: ingested.size,
    total: cases.length,
    covered: covered.length,
    all,
    citedPhraseRecallAt5: recallAt5,
    emptyPassed,
    emptyTotal,
    coveredCitedPhraseRecallAt5: scoreRetrieval(covered).recallAt5,
    expectedSourceHitAt5: scoreExpectedSourceHits(cases),
    coveredExpectedSourceHitAt5: scoreExpectedSourceHits(covered),
  };
}
export function formatResultsRow(
  date: string,
  commit: string,
  m: Awaited<ReturnType<typeof evaluateQueries>>,
  files: number,
) {
  const percent = (n: number | null) =>
    n === null ? 'N/A' : (100 * n).toFixed(2) + '%';
  return `| ${date} | \`${commit}\` | v2 | ${m.files}/${files} | ${m.covered}/${m.total} | ${percent(m.citedPhraseRecallAt5)} | ${m.emptyPassed}/${m.emptyTotal} | ${percent(m.all)} | ${percent(m.coveredCitedPhraseRecallAt5)} | ${percent(m.expectedSourceHitAt5)} | ${percent(m.coveredExpectedSourceHitAt5)} |`;
}

export async function loadEvalCoverageSources(
  pool: Pool,
  hashes: Map<string, string>,
) {
  const { rows } = await pool.query<{ id: string; hash: string }>(
    `SELECT s.id, encode(s.content_sha256,'hex') AS hash
      FROM engram.sources s
      WHERE s.ingest_state='published' AND encode(s.content_sha256,'hex')=ANY($1::text[])
        AND NOT EXISTS (SELECT FROM engram.source_retirements r WHERE r.source_id=s.id)`,
    [[...hashes.keys()]],
  );
  return new Map(rows.map(({ id, hash }) => [id, hashes.get(hash)!]));
}

export async function createPrivateWorksheet(
  directory = new URL('.cache/eval/', root),
) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = new URL('worksheet-' + randomUUID() + '.md', directory);
  await writeFile(file, '# Private evaluation worksheet\n\n', {
    flag: 'wx',
    mode: 0o600,
  });
  return {
    file,
    async record(entry: GoldenEntry, notes: EvalNote[]) {
      if (!entry.id) throw new Error('Missing golden query ID.');
      const content = [
        '## ' + entry.id,
        '',
        'Query: ' + entry.query,
        '',
        'Expected facts:',
        ...entry.expected.map(({ fact }) => '- ' + fact),
        ...(entry.expected.length ? [] : ['(none)']),
        '',
        'Returned notes:',
        ...notes.map(({ text }, i) => `${i + 1}. ${text}`),
        ...(notes.length ? [] : ['(none)']),
        '',
        'Answered? yes/no:',
        '',
        '',
      ].join('\n');
      await appendFile(file, content);
    },
  };
}

export async function runEvalCli() {
  if (process.env.CI) throw new Error('Private evaluation is disabled in CI.');
  const entries = await loadGoldenSet();
  const hashes = await loadSnapshotSources();
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
  const worksheet = await createPrivateWorksheet();
  const pool = createIngestPool();
  try {
    const sources = await loadEvalCoverageSources(pool, hashes);
    const metrics = await evaluateQueries(
      entries,
      sources,
      (query) => searchMemory({ query, k: 5 }, { pool }),
      worksheet.record,
    );
    const row = formatResultsRow(
      new Date().toISOString().slice(0, 10),
      commit,
      metrics,
      hashes.size,
    );
    await appendFile(new URL('eval/RESULTS.md', root), row + '\n');
    console.log(
      'UTC date | commit | scorer | active frozen files | covered queries | cited phrase recall@5 | empty passes | all-query average | covered cited phrase recall@5 | expected-source hit@5 | covered expected-source hit@5',
    );
    console.log(row);
    if (metrics.files === 1)
      console.log(
        'Only one of 16 frozen corpus files has an active published version. The overall score is expected to be low.',
      );
  } finally {
    await pool.end();
  }
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  runEvalCli().catch(() => {
    console.error(
      process.env.CI
        ? 'Private evaluation is disabled in CI.'
        : 'Evaluation failed. Check the local model cache, app connection, current schema and frozen snapshot.',
    );
    process.exitCode = 1;
  });
}
