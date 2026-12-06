import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import pg from 'pg';
import { applyMigrations, MigrationHistoryError } from './migrations.mts';

try {
  const file = await readFile(
    new URL('../../.env.local', import.meta.url),
    'utf8',
  );
  const connectionString = parseEnv(file).DATABASE_URL_DIRECT;
  if (!connectionString) {
    throw new MigrationHistoryError(
      'Set DATABASE_URL_DIRECT in the root .env.local.',
    );
  }

  const url = new URL(connectionString);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    url.pathname.length < 2
  ) {
    throw new MigrationHistoryError(
      'DATABASE_URL_DIRECT must identify the migration owner, host, and database.',
    );
  }
  const client = new pg.Client({
    connectionString,
    connectionTimeoutMillis: 10_000,
  });
  try {
    await client.connect();
    const applied = await applyMigrations(client);
    console.log(
      applied.length
        ? `Applied ${applied.join(', ')}`
        : 'No pending migrations.',
    );
  } finally {
    await client.end();
  }
} catch (error) {
  // Client and URL parser errors may include connection parameters.
  console.error(
    error instanceof MigrationHistoryError
      ? error.message
      : 'Migration failed. Check owner configuration and database availability.',
  );
  process.exitCode = 1;
}
