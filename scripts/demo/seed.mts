import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg, { type Pool } from 'pg';
import {
  createLocalEmbedder,
  ingestSource,
  listBrains,
  loadBrainMap,
  readSourceFile,
  searchMemory,
} from '../../packages/core/src/index.ts';
import { createImportProvider } from '../../packages/core/src/provider.ts';
import { runDreamCli, workerEnvironment } from '../dream.mts';
import { DemoError, demoConnection, verifyDemoTarget } from './config.mts';

type Topic = {
  key: string;
  label: string;
  query: string;
  subject: string;
  duplicate?: string;
  disagreement?: [string, string];
};
type Preset = { query: string; vector: number[] };

const fixtureRoot = new URL('./fixtures/', import.meta.url);
const presetFile = new URL(
  '../../apps/web/app/_server/demo-presets.json',
  import.meta.url,
);
const topics = JSON.parse(
  await readFile(new URL('manifest.json', fixtureRoot), 'utf8'),
) as Topic[];
const files = topics.flatMap((topic) =>
  ['field-notes.md', 'discussion.txt'].map((suffix) => ({
    name: `${topic.key}-${suffix}`,
    key: `demo-${topic.key}-${suffix}`,
  })),
);

async function generatePresets() {
  const embed = createLocalEmbedder();
  const presets: Preset[] = [];
  for (const { query } of topics) {
    presets.push({ query, vector: await embed(query) });
  }
  return presets;
}

function fixtureReply(prompt: string) {
  if (prompt === 'Reply with the JSON number 1.') return 1;
  const sourceJson = /^<source-json>\n(.*)\n<\/source-json>$/u.exec(prompt);
  if (sourceJson) {
    const source: string = JSON.parse(sourceJson[1]);
    return source.split(/\r?\n/u).flatMap((line) => {
      const text = line.replace(/^\[\d\d:\d\d\] Guide: /u, '');
      return topics.some(({ subject }) => text.startsWith(subject + ' ')) &&
        text.endsWith('.')
        ? [{ text, supportingQuote: text }]
        : [];
    });
  }

  const { excerpts, claims } = JSON.parse(prompt) as {
    excerpts?: string[];
    claims?: [{ text: string }, { text: string }];
  };
  if (excerpts) {
    const ranked = topics
      .map((topic) => ({
        topic,
        votes: excerpts.filter((excerpt) => excerpt.includes(topic.subject))
          .length,
      }))
      .sort((left, right) => right.votes - left.votes);
    if (!ranked[0].votes) throw new Error('Unrecognized synthetic cluster.');
    return { label: ranked[0].topic.label };
  }
  if (!claims) throw new Error('Unrecognized fixture request.');
  const [left, right] = claims.map(({ text }) => text);
  const topic = topics.find(
    ({ duplicate, disagreement }) =>
      (duplicate === left && duplicate === right) ||
      (left !== right &&
        disagreement?.includes(left) &&
        disagreement.includes(right)),
  );
  if (!topic) return { verdict: 'unrelated' };
  return {
    verdict: left === right ? 'equivalent' : 'incompatible',
    left: topic.subject,
    right: topic.subject,
    left_claim: left,
    right_claim: right,
    left_qualifiers: [],
    right_qualifiers: [],
    rationale:
      'The two fictional observations disagree about the same glaze ingredient.',
  };
}

async function withFixtureProvider<T>(work: (url: string) => Promise<T>) {
  const server = createServer(async (request, response) => {
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const { messages } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const value = fixtureReply(messages.at(-1).content);
      response.setHeader('Content-Type', 'application/json');
      response.end(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(value) } }],
        }),
      );
    } catch {
      response.writeHead(400).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (typeof address !== 'object' || !address)
      throw new Error('Fixture provider unavailable.');
    return await work(`http://127.0.0.1:${address.port}`);
  } finally {
    const closed = once(server, 'close');
    server.close();
    await closed;
  }
}

async function verifySeed(
  pool: Pool,
  presets: Preset[],
  sourceIds: Set<string>,
) {
  const [{ brains }, points] = await Promise.all([
    listBrains({}, { pool }),
    loadBrainMap({ pool }),
  ]);
  const labels = brains
    .filter(
      (brain) => brain.name !== 'Inbox' && brain.searchable_note_count > 0,
    )
    .map(({ name }) => name);
  if (
    labels.length !== topics.length ||
    topics.some(({ label }) => !labels.includes(label))
  )
    throw new DemoError(
      `Expected the six named fixture brains. Found ${labels.length} named brains.`,
    );
  const mappedSources = new Set(
    points.flatMap(({ sources }) => sources.map(({ id }) => id)),
  );
  if (
    sourceIds.size !== files.length ||
    mappedSources.size !== sourceIds.size ||
    [...mappedSources].some((id) => !sourceIds.has(id)) ||
    points.length < 100 ||
    points.length > 150 ||
    points.length !==
      brains.reduce((total, brain) => total + brain.searchable_note_count, 0) ||
    points.some(
      (point) =>
        ![point.x, point.y, point.z].every(Number.isFinite) ||
        !point.sources.length,
    )
  )
    throw new DemoError(
      'Demo coordinates or source provenance did not match the fixture.',
    );

  const db = await pool.connect();
  try {
    await db.query('BEGIN READ ONLY');
    await db.query('SET LOCAL ROLE engram_search');
    const {
      rows: [facts],
    } = await db.query<{ merges: number; disagreements: number }>(
      `SELECT (SELECT count(DISTINCT result_note_id)::int FROM engram.active_merge_inputs) AS merges,
              (SELECT count(*)::int FROM engram.visible_contradictions) AS disagreements`,
    );
    if (
      facts.merges !== 1 ||
      facts.disagreements !== 1 ||
      points.filter((point) => point.sources.length === 2).length !== 1
    )
      throw new DemoError(
        `Expected one grounded merge and one open disagreement. Found ${facts.merges} and ${facts.disagreements}.`,
      );
  } finally {
    try {
      await db.query('ROLLBACK');
    } finally {
      db.release();
    }
  }

  for (const { query, vector } of presets) {
    const result = await searchMemory(
      { query },
      { pool, readOnly: true, embed: async () => vector },
    );
    if (
      !result.notes.length ||
      result.brain?.name !==
        topics.find((topic) => topic.query === query)?.label
    )
      throw new DemoError(
        'A preset did not retrieve notes in its expected synthetic brain.',
      );
  }
  return {
    brains: labels.length,
    notes: points.length,
    sources: sourceIds.size,
  };
}

export async function seedDemo(env: NodeJS.ProcessEnv) {
  const url = demoConnection(
    env,
    'ENGRAM_DEMO_SEED_DATABASE_URL',
    'engram_app',
  );
  const pool = new pg.Pool({
    connectionString: url,
    connectionTimeoutMillis: 10_000,
  });
  pool.on('error', () => {});
  const guard = await pool.connect();
  try {
    await verifyDemoTarget(guard, 'engram_app');
    await guard.query('BEGIN');
    await guard.query('SELECT pg_advisory_xact_lock(1162757970, 22)');
    const expected = new Map(
      await Promise.all(
        files.map(async (file) => {
          const prepared = await readSourceFile(
            file.key,
            fileURLToPath(new URL(file.name, fixtureRoot)),
          );
          return [file.key, prepared.contentSha256] as const;
        }),
      ),
    );
    const { rows: existing } = await guard.query<{
      id: string;
      source_key: string;
      hash: string;
      ingest_state: string;
    }>(
      "SELECT id,source_key,encode(content_sha256,'hex') AS hash,ingest_state FROM engram.sources",
    );
    if (
      existing.some(({ source_key, hash }) => expected.get(source_key) !== hash)
    )
      throw new DemoError(
        'The demo database contains a source outside the fixture manifest.',
      );
    const {
      rows: [manual],
    } = await guard.query<{ present: boolean }>(
      'SELECT EXISTS (SELECT FROM engram.manual_requests) AS present',
    );
    if (manual.present)
      throw new DemoError('The demo database contains manually added notes.');

    const presets = JSON.parse(await readFile(presetFile, 'utf8')) as Preset[];
    if (
      presets.length !== topics.length ||
      topics.some(({ query }, i) => presets[i].query !== query)
    )
      throw new DemoError(
        'Regenerate the preset vectors from the fixture manifest.',
      );
    const sourceIds = new Set(existing.map(({ id }) => id));
    if (
      existing.length === expected.size &&
      existing.every(({ ingest_state }) => ingest_state === 'published')
    ) {
      try {
        return await verifySeed(pool, presets, sourceIds);
      } catch (error) {
        if (!(error instanceof DemoError)) throw error;
      }
    }

    await withFixtureProvider(async (baseUrl) => {
      const providerEnv = {
        LLM_PROVIDERS: 'fixture',
        FIXTURE_BASE_URL: baseUrl,
        FIXTURE_MODEL: 'fixture',
      };
      const embed = createLocalEmbedder();
      for (const file of files) {
        const result = await ingestSource(
          {
            sourceKey: file.key,
            relativePath: file.name,
            importRoot: fileURLToPath(fixtureRoot),
          },
          {
            pool,
            embed,
            createProvider: () =>
              createImportProvider(providerEnv, { onAttempt: () => {} }),
          },
        );
        sourceIds.add(result.sourceId);
      }
      const dream = await runDreamCli([], {
        ...workerEnvironment(env),
        ...providerEnv,
        DATABASE_URL: url,
        ENGRAM_DREAM_NEUTRAL_SOURCE_LABELS: '1',
      });
      if (dream.code !== 0)
        throw new DemoError('The synthetic dream cycle did not publish.');
    });
    return await verifySeed(pool, presets, sourceIds);
  } finally {
    try {
      await guard.query('ROLLBACK');
    } finally {
      guard.release(true);
      await pool.end();
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    if (process.argv[2] === '--write-presets') {
      await writeFile(
        presetFile,
        JSON.stringify(await generatePresets(), null, 2) + '\n',
      );
      console.log('Generated six synthetic preset vectors.');
    } else {
      const { brains, notes, sources } = await seedDemo(process.env);
      console.log(
        `Demo verified with ${brains} named brains, ${notes} searchable notes and ${sources} sources.`,
      );
    }
  } catch (error) {
    console.error(
      error instanceof DemoError
        ? error.message
        : 'Demo seed failed. Check the fixture, demo connection and local model.',
    );
    process.exitCode = 1;
  }
}
