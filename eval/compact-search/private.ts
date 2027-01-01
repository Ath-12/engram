// A private check that only Atharva runs. It compares S5, S10 and D10 on the
// real library with the real search. It only reads, shows only counts and calls
// no AI provider. The embedding model runs on this computer.
import { pathToFileURL } from 'node:url';
import type { Pool } from 'pg';
import { withBrainRead } from '../../packages/core/src/brains.ts';
import { createLocalEmbedder } from '../../packages/core/src/embed.node.ts';
import type { Embedder } from '../../packages/core/src/embed.ts';
import { describeFailure } from '../../packages/core/src/failure.ts';
import { createIngestPool } from '../../packages/core/src/ingest-store.ts';
import { searchMemory } from '../../packages/core/src/search.ts';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import { compactSearch } from '../../packages/mcp/src/compact.ts';
import { loadGoldenSet, loadSnapshotSources } from '../run.ts';
import { spreadOverFiles } from './methods.ts';

class SettingsError extends Error {}

interface Input {
  entries: Awaited<ReturnType<typeof loadGoldenSet>>;
  // SHA-256 of each frozen file, with its public name such as file-01.
  hashes: Map<string, string>;
}
interface Runtime {
  pool: Pool;
  embed: Embedder;
  print: (line: string) => void;
}

const columns = ['S5', 'S10', 'D10', 'S5, earlier format'] as const;

export async function compareOnLibrary(
  { entries, hashes }: Input,
  { pool, embed, print }: Runtime,
) {
  const questions = entries.filter(({ expected }) => expected.length);
  print(
    `This check reads ${questions.length} questions in eval/golden.yaml and searches the library in DATABASE_URL.`,
  );
  print('It changes nothing, calls no AI provider and prints only counts.\n');

  const { rows } = await withBrainRead(pool, (db) =>
    db.query<{ id: string; hash: string }>(
      `SELECT DISTINCT s.id, encode(s.content_sha256,'hex') AS hash
       FROM engram.note_refs_with_state r JOIN engram.sources s ON s.id=r.source_id
       WHERE r.searchable AND encode(s.content_sha256,'hex')=ANY($1::text[])`,
      [[...hashes.keys()]],
    ),
  );
  const nameOf = new Map(rows.map(({ id, hash }) => [id, hashes.get(hash)!]));
  const present = new Set(nameOf.values());
  const covered = questions.filter(({ expected }) =>
    expected.every(({ sources }) => sources.some((name) => present.has(name))),
  );

  const totals = columns.map((name) => ({
    name,
    one: 0,
    all: 0,
    tokens: [] as number[],
  }));
  for (const { query, expected } of questions) {
    const result = await searchMemory(
      { query, k: 20 },
      { pool, embed, readOnly: true },
    );
    // The best 5 and 10 are the start of the best 20. The baseline for the
    // contributing brains still covers 20 notes, which changes a token at most.
    const five = { ...result, notes: result.notes.slice(0, 5) };
    const replies = {
      S5: five,
      S10: { ...result, notes: result.notes.slice(0, 10) },
      D10: {
        ...result,
        notes: spreadOverFiles(
          result.notes,
          ({ source_references: [first] }) => first.source_id,
          10,
        ),
      },
      'S5, earlier format': five,
    };
    for (const total of totals) {
      const reply = replies[total.name];
      const found = new Set(
        reply.notes.flatMap(({ source_references }) =>
          source_references.map(({ source_id }) => nameOf.get(source_id)),
        ),
      );
      const hits = expected.map(({ sources }) =>
        sources.some((name) => found.has(name)),
      );
      if (hits.some(Boolean)) total.one++;
      if (hits.every(Boolean)) total.all++;
      total.tokens.push(
        total.name === 'S5, earlier format'
          ? countTokens(JSON.stringify(reply))
          : compactSearch(reply).proof.tokens_returned,
      );
    }
  }

  print(`Questions: ${questions.length}. Files present for ${covered.length}.`);
  print(
    'Method | One right file | All right files | Mean tokens | Most tokens',
  );
  for (const { name, one, all, tokens } of totals)
    print(
      [
        name,
        one,
        all,
        Math.round(tokens.reduce((sum, n) => sum + n, 0) / tokens.length),
        Math.max(...tokens),
      ].join(' | '),
    );
  print('A right file does not prove a right answer.');
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  let pool: Pool | undefined;
  try {
    const input = {
      entries: await loadGoldenSet(),
      hashes: await loadSnapshotSources(),
    };
    if (!process.env.DATABASE_URL?.trim() || !process.env.MODEL_CACHE_DIR)
      throw new SettingsError();
    pool = createIngestPool();
    await compareOnLibrary(input, {
      pool,
      embed: createLocalEmbedder(),
      print: (line) => console.log(line),
    });
  } catch (error) {
    // Raw errors could show private text or a connection string.
    console.error(
      error instanceof SettingsError
        ? 'Set DATABASE_URL and MODEL_CACHE_DIR first.'
        : `The check stopped. ${describeFailure(error)}`,
    );
    process.exitCode = 1;
  } finally {
    await pool?.end();
  }
}
