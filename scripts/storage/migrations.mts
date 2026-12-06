import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import type { Client } from 'pg';

export const migrationDirectory = new URL(
  '../../db/migrations/',
  import.meta.url,
);

export class MigrationHistoryError extends Error {}

export async function applyMigrations(
  client: Client,
  directory = migrationDirectory,
) {
  const filenames = (await readdir(directory))
    .filter((filename) => /^\d+_[a-z0-9_]+\.sql$/.test(filename))
    .sort();
  const files = await Promise.all(
    filenames.map(async (filename) => {
      const bytes = await readFile(new URL(filename, directory));
      return {
        filename,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        sql: bytes.toString('utf8'),
      };
    }),
  );

  await client.query('BEGIN');
  try {
    await client.query('SET LOCAL search_path = pg_catalog, pg_temp');
    // All Engram migration runners use the same lock in this database.
    await client.query('SELECT pg_advisory_xact_lock(1162757970, 1)');
    await client.query('CREATE SCHEMA IF NOT EXISTS engram');
    await client.query(`
      CREATE TABLE IF NOT EXISTS engram.schema_migrations (
        filename text PRIMARY KEY,
        sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    const { rows } = await client.query<{ filename: string; sha256: string }>(
      'SELECT filename, sha256 FROM engram.schema_migrations',
    );
    const applied = new Map(
      rows.map(({ filename, sha256 }) => [filename, sha256]),
    );
    const available = new Map(
      files.map(({ filename, sha256 }) => [filename, sha256]),
    );
    for (const [filename, sha256] of applied) {
      // Ledger content is not part of the CLI error text.
      if (!available.has(filename))
        throw new MigrationHistoryError(
          'An applied migration file is missing.',
        );
      if (available.get(filename) !== sha256) {
        throw new MigrationHistoryError(
          `An applied migration file has changed: ${filename}`,
        );
      }
    }

    const extension = await client.query(`
      SELECT set_config('search_path', format('pg_catalog, %I, pg_temp', n.nspname), true)
      FROM pg_extension AS e
      JOIN pg_namespace AS n ON n.oid = e.extnamespace
      WHERE e.extname = 'vector'
    `);
    if (extension.rowCount !== 1)
      throw new MigrationHistoryError('Run the pgvector bootstrap first.');

    const pending = files.filter(({ filename }) => !applied.has(filename));
    for (const file of pending) {
      await client.query(file.sql);
      await client.query(
        'INSERT INTO engram.schema_migrations (filename, sha256) VALUES ($1, $2)',
        [file.filename, file.sha256],
      );
    }
    await client.query('COMMIT');
    return pending.map(({ filename }) => filename);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
