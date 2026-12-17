import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { runDreamCli, workerEnvironment } from '../dream.mts';
import {
  DemoError,
  demoConnection,
  nightlyDemoConnection,
  verifyDemoTarget,
} from './config.mts';
import {
  demoFixtureLock,
  files,
  fixtureProviderEnvironment,
  readDemoSources,
  withFixtureProvider,
} from './fixtures.mts';

export async function runDemoDream(
  env: NodeJS.ProcessEnv,
  { verifyTls = true } = {},
) {
  const connectionString = verifyTls
    ? nightlyDemoConnection(env)
    : demoConnection(env, 'ENGRAM_DEMO_DREAM_DATABASE_URL', 'engram_app');
  const workerUrl = new URL(connectionString);
  if (verifyTls)
    workerUrl.searchParams.set(
      'sslrootcert',
      '/etc/ssl/certs/ca-certificates.crt',
    );

  const guard = new pg.Client({
    connectionString,
    connectionTimeoutMillis: 10_000,
  });
  let guardLost = false;
  guard.on('error', () => {
    guardLost = true;
  });
  try {
    await guard.connect();
    await verifyDemoTarget(guard, 'engram_app');
    await guard.query('BEGIN READ ONLY');
    const {
      rows: [{ locked }],
    } = await guard.query<{ locked: boolean }>(
      `SELECT pg_try_advisory_xact_lock(${demoFixtureLock}) AS locked`,
    );
    if (!locked)
      throw new DemoError('Demo setup or another dream is in progress.');

    const sources = await readDemoSources(guard);
    if (
      sources.length !== files.length ||
      sources.some(({ ingest_state }) => ingest_state !== 'published')
    )
      throw new DemoError('The synthetic demo seed is incomplete.');

    await guard.query('SET LOCAL ROLE engram_dream');
    const result = await withFixtureProvider((baseUrl) =>
      runDreamCli([], {
        ...workerEnvironment(env),
        ...fixtureProviderEnvironment(baseUrl),
        DATABASE_URL: workerUrl.href,
        ENGRAM_DREAM_COUNTS_ONLY: '1',
        ENGRAM_DREAM_NEUTRAL_SOURCE_LABELS: '1',
      }),
    );
    if (guardLost) throw new DemoError('Demo dream guard connection was lost.');
    await guard.query('ROLLBACK');
    return result;
  } finally {
    // Ending the connection also releases the transaction lock on failure.
    await guard.end();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const { line, code } = await runDemoDream(process.env);
    (code === 0 ? process.stdout : process.stderr).write(line + '\n');
    process.exitCode = code;
  } catch (error) {
    console.error(
      error instanceof DemoError ? error.message : 'Demo dream failed.',
    );
    process.exitCode = 1;
  }
}
