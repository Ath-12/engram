import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg, { type Pool } from 'pg';
import {
  createLocalEmbedder,
  ingestSource,
  listBrains,
  loadBrainMap,
  searchMemory,
} from '../../packages/core/src/index.ts';
import { createImportProvider } from '../../packages/core/src/provider.ts';
import { runDreamCli, workerEnvironment } from '../dream.mts';
import { DemoError, demoConnection, verifyDemoTarget } from './config.mts';
import {
  demoFixtureLock,
  files,
  fixtureProviderEnvironment,
  fixtureRoot,
  readDemoSources,
  topics,
  withFixtureProvider,
} from './fixtures.mts';

type Preset = { query: string; vector: number[] };

const presetFile = new URL(
  '../../apps/web/app/_server/demo-presets.json',
  import.meta.url,
);

async function generatePresets() {
  const embed = createLocalEmbedder();
  const presets: Preset[] = [];
  for (const { query } of topics) {
    presets.push({ query, vector: await embed(query) });
  }
  return presets;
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
      `Expected ${topics.length} named fixture brains. Found ${labels.length} named brains.`,
    );
  const mappedSources = new Set(
    points.flatMap(({ sources }) => sources.map(({ id }) => id)),
  );
  if (
    sourceIds.size !== files.length ||
    mappedSources.size !== sourceIds.size ||
    [...mappedSources].some((id) => !sourceIds.has(id)) ||
    points.length < 180 ||
    points.length > 210 ||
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
    const expected = topics.find((topic) => topic.query === query)?.label;
    if (
      result.brain !== null ||
      !result.notes.some((note) => note.brain_name === expected)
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
    await guard.query(`SELECT pg_advisory_xact_lock(${demoFixtureLock})`);
    const existing = await readDemoSources(guard);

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
      existing.length === files.length &&
      existing.every(({ ingest_state }) => ingest_state === 'published')
    ) {
      try {
        return await verifySeed(pool, presets, sourceIds);
      } catch (error) {
        if (!(error instanceof DemoError)) throw error;
      }
    }

    await withFixtureProvider(async (baseUrl) => {
      const providerEnv = fixtureProviderEnvironment(baseUrl);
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
      console.log(`Generated ${topics.length} synthetic preset vectors.`);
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
