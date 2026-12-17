import pg, { type Client, type PoolClient } from 'pg';

export const demoDatabase = 'engram_demo';
export const demoOwner = 'engram_demo_owner';

export class DemoError extends Error {}

const demoTargetError =
  'Set the dedicated demo database URL, role and exact expected host.';
const demoConnectionParameters = new Set(['sslmode', 'channel_binding']);

export function demoConnection(
  env: NodeJS.ProcessEnv,
  key:
    | 'ENGRAM_DEMO_OWNER_DATABASE_URL'
    | 'ENGRAM_DEMO_SEED_DATABASE_URL'
    | 'ENGRAM_DEMO_DREAM_DATABASE_URL',
  user: string,
) {
  const url = URL.parse(env[key] ?? '');
  if (
    !url ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.pathname !== '/' + demoDatabase ||
    url.username !== user ||
    !env.ENGRAM_DEMO_EXPECT_HOST ||
    url.hostname !== env.ENGRAM_DEMO_EXPECT_HOST ||
    process.env.PGOPTIONS
  ) {
    throw new DemoError(demoTargetError);
  }

  const parameters = [...url.searchParams.keys()];
  const sslMode = url.searchParams.get('sslmode');
  if (
    parameters.some((name) => !demoConnectionParameters.has(name)) ||
    new Set(parameters).size !== parameters.length ||
    (sslMode !== null && sslMode !== 'require' && sslMode !== 'verify-full')
  ) {
    throw new DemoError(demoTargetError);
  }

  const connectionString = url.href;
  const expectedHost = env.ENGRAM_DEMO_EXPECT_HOST.replace(/^\[(.*)\]$/u, '$1');
  let client: Client;
  try {
    // Constructing a client uses pg's actual connection parser without opening a socket.
    client = new pg.Client({ connectionString });
  } catch {
    throw new DemoError(demoTargetError);
  }
  if (
    client.host !== expectedHost ||
    client.port !== Number(url.port || 5432) ||
    client.database !== demoDatabase ||
    client.user !== user
  ) {
    throw new DemoError(demoTargetError);
  }
  return connectionString;
}

export function nightlyDemoConnection(env: NodeJS.ProcessEnv) {
  const connection = demoConnection(
    env,
    'ENGRAM_DEMO_DREAM_DATABASE_URL',
    'engram_app',
  );
  const url = new URL(connection);
  if (
    !url.password ||
    !/^[a-z0-9.-]+$/u.test(url.hostname) ||
    url.searchParams.get('sslmode') !== 'verify-full'
  )
    throw new DemoError(demoTargetError);
  return connection;
}

export async function verifyDemoTarget(
  client: Client | PoolClient,
  user: string,
) {
  const {
    rows: [target],
  } = await client.query<{
    database: string;
    owner: string;
    login: string;
  }>(`SELECT datname AS database, pg_get_userbyid(datdba) AS owner,
      session_user AS login FROM pg_database WHERE datname = current_database()`);
  if (
    target.database !== demoDatabase ||
    target.owner !== demoOwner ||
    target.login !== user
  )
    throw new DemoError(
      'The connected database or login is not the dedicated demo target.',
    );
}

export async function withDemoOwner<T>(
  env: NodeJS.ProcessEnv,
  run: (client: Client) => Promise<T>,
) {
  const client = new pg.Client({
    connectionString: demoConnection(
      env,
      'ENGRAM_DEMO_OWNER_DATABASE_URL',
      demoOwner,
    ),
    connectionTimeoutMillis: 10_000,
  });
  try {
    await client.connect();
    await verifyDemoTarget(client, demoOwner);
    return await run(client);
  } finally {
    await client.end();
  }
}
