import { randomBytes } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import pg from 'pg';
import { applyMigrations } from '../../../scripts/storage/migrations.mts';
import { validateModelCachePath } from '../../core/src/embed.node.ts';
import { prepareDirectory, saveConfig } from './config.ts';

export function directDatabase(input: string) {
  const url = new URL(input);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    !url.password ||
    url.pathname.length < 2 ||
    url.hostname.includes('-pooler.') ||
    url.hash
  )
    throw new Error('Direct database required');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(
    url.hostname.toLowerCase(),
  );
  const mode = url.searchParams.get('sslmode');
  for (const key of url.searchParams.keys()) {
    if (!['sslmode', 'channel_binding'].includes(key))
      throw new Error('Unsupported connection option');
  }
  if (
    mode &&
    ![
      'require',
      'verify-ca',
      'verify-full',
      ...(local ? ['disable', 'prefer'] : []),
    ].includes(mode)
  )
    throw new Error('TLS required');
  url.search = '';
  url.searchParams.set(
    'sslmode',
    local && (!mode || mode === 'disable' || mode === 'prefer')
      ? 'disable'
      : 'verify-full',
  );
  return url;
}

type Ask = (prompt: string, secret?: boolean) => Promise<string>;

export async function setup(dir: string, ask: Ask) {
  const url = directDatabase(
    await ask('Direct non-pooled administrator URL (hidden): ', true),
  );
  const MODEL_CACHE_DIR = validateModelCachePath(
    await ask('Absolute local model cache directory: '),
  );
  const ENGRAM_IMPORT_ROOT = await ask('Absolute import directory: ');
  if (
    !isAbsolute(ENGRAM_IMPORT_ROOT) ||
    !(await stat(ENGRAM_IMPORT_ROOT)).isDirectory()
  )
    throw new Error('Invalid import directory');
  await prepareDirectory(dir);
  const admin = new pg.Client({
    connectionString: url.href,
    enableChannelBinding: true,
    connectionTimeoutMillis: 10000,
  });
  admin.on('error', () => {});
  try {
    await admin.connect();
    await admin.query('BEGIN');
    await admin.query('SELECT pg_advisory_xact_lock(1162757970, 2)');
    const role = await admin.query(
      "SELECT 1 FROM pg_roles WHERE rolname='engram_app'",
    );
    if (
      role.rowCount &&
      (await ask(
        'engram_app exists. Other apps using this login will need the new password, which is saved in your private config. Type RESET engram_app to continue: ',
      )) !== 'RESET engram_app'
    )
      throw new Error('Cancelled');
    await admin.query(
      await readFile(new URL('./bootstrap.sql', import.meta.url), 'utf8'),
    );
    await admin.query('COMMIT');
    await applyMigrations(admin, new URL('./migrations/', import.meta.url));
    // ALTER ROLE cannot bind a password parameter. Only interpolate generated hex.
    const password = randomBytes(32).toString('hex');
    await admin.query("ALTER ROLE engram_app PASSWORD '" + password + "'");
    url.username = 'engram_app';
    url.password = password;
  } finally {
    await admin.end();
  }
  const app = new pg.Client({
    connectionString: url.href,
    enableChannelBinding: true,
    connectionTimeoutMillis: 10000,
  });
  app.on('error', () => {});
  try {
    await app.connect();
    await app.query('SELECT 1');
  } finally {
    await app.end();
  }
  await saveConfig(dir, {
    DATABASE_URL: url.href,
    MODEL_CACHE_DIR,
    ENGRAM_IMPORT_ROOT,
  });
}
