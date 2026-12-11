import { execFileSync } from 'node:child_process';
import { appendFile, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import type { Pool } from 'pg';
import { parse } from 'yaml';
import { createIngestPool } from '../packages/core/src/ingest-store.ts';
import { searchMemory } from '../packages/core/src/search.ts';
import { scoreRetrieval, type RetrievalCase } from './score.ts';

type GoldenEntry = {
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
function normalizeFactText(text: string) {
  return (
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).join(' ');
}

export async function evaluateQueries(
  entries: GoldenEntry[],
  sources: Map<string, string>,
  search: (query: string) => Promise<{ notes: EvalNote[] }>,
) {
  const ingested = new Set(sources.values());
  const cases: RetrievalCase[] = [];
  const covered: RetrievalCase[] = [];
  for (const { query, expected } of entries) {
    const { notes } = await search(query);
    const results = notes.map((note) => {
      const text = ' ' + normalizeFactText(note.text) + ' ';
      const sourceIds = note.source_references.flatMap(
        (ref) => sources.get(ref.source_id) ?? [],
      );
      const supportedClaimIndexes = expected.flatMap(({ fact }, i) => {
        const normalized = normalizeFactText(fact);
        return normalized && text.includes(' ' + normalized + ' ') ? [i] : [];
      });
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
    recallAt5,
    emptyPassed,
    emptyTotal,
    coveredRecall: scoreRetrieval(covered).recallAt5,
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
  return `| ${date} | \`${commit}\` | ${m.files}/${files} | ${m.covered}/${m.total} | ${percent(m.recallAt5)} | ${m.emptyPassed}/${m.emptyTotal} | ${percent(m.all)} | ${percent(m.coveredRecall)} |`;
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

export async function runEvalCli() {
  if (process.env.CI) throw new Error('Private evaluation is disabled in CI.');
  const entries = await loadGoldenSet();
  const hashes = await loadSnapshotSources();
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
  const pool = createIngestPool();
  try {
    const sources = await loadEvalCoverageSources(pool, hashes);
    const metrics = await evaluateQueries(entries, sources, (query) =>
      searchMemory({ query, k: 5 }, { pool }),
    );
    const row = formatResultsRow(
      new Date().toISOString().slice(0, 10),
      commit,
      metrics,
      hashes.size,
    );
    await appendFile(new URL('eval/RESULTS.md', root), row + '\n');
    console.log(
      'UTC date | commit | active frozen files | covered queries | P4 recall@5 | empty passes | all-query average | covered recall@5',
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
        : 'Evaluation failed. Check the local model cache, app connection, migration 0007 and frozen snapshot.',
    );
    process.exitCode = 1;
  });
}
