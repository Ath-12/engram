import { randomBytes } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import pg from 'pg';
import { applyMigrations } from '../../../scripts/storage/migrations.mts';
import { validateModelCachePath } from '../../core/src/embed.node.ts';
import { prepareDirectory, saveConfig } from './config.ts';

export class SetupError extends Error {}

export function requireVector(version?: string) {
  const parts = version?.match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!parts || (+parts[1] === 0 && +parts[2] < 7))
    throw new SetupError(
      'Enable or upgrade pgvector to 0.7.0 or newer before migrations.',
    );
}

export function directDatabase(input: string) {
  if (!URL.canParse(input))
    throw new SetupError(
      'Invalid URL. Enter a PostgreSQL URL with username, password, host and database.',
    );
  const url = new URL(input);
  if (url.hostname.includes('-pooler.'))
    throw new SetupError('Pooled URL. Choose the direct endpoint in Neon.');
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    !url.password ||
    url.pathname.length < 2 ||
    url.hash
  )
    throw new SetupError(
      'Invalid URL. Include the PostgreSQL user, password, host and database.',
    );
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(
    url.hostname.toLowerCase(),
  );
  const mode = url.searchParams.get('sslmode');
  for (const key of url.searchParams.keys()) {
    if (!['sslmode', 'channel_binding'].includes(key))
      throw new SetupError(
        'Invalid URL option. Use only sslmode and channel_binding.',
      );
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
    throw new SetupError(
      'Invalid URL. TLS required. Use sslmode=verify-full for remote connections.',
    );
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
  process.stderr.write(
    'Use a new database or Neon project. Never use one already running Engram.\n',
  );
  const connection =
    'Connection failed. Check host, credentials, network and TLS certificate.';
  const vector =
    'Cannot enable pgvector. Install pgvector 0.7.0 or newer and allow extension creation.';
  let step =
    'Directory check failed. Choose absolute local paths, an existing import folder and writable config directory.';
  try {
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
      throw new SetupError('Invalid import directory');
    await prepareDirectory(dir);
    step = connection;
    const admin = new pg.Client({
      connectionString: url.href,
      enableChannelBinding: true,
      connectionTimeoutMillis: 10000,
    });
    admin.on('error', () => {});
    try {
      await admin.connect();
      step =
        'Bootstrap failed. Use a new database and an owner with role and grant privileges.';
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
        throw new SetupError(
          'Setup cancelled. Use a new database or rerun setup to confirm the reset.',
        );
      step = vector;
      await admin.query(
        'CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public',
      );
      const installed = await admin.query(
        "SELECT extversion FROM pg_extension WHERE extname='vector'",
      );
      requireVector(installed.rows[0]?.extversion);
      step = 'Bootstrap failed. Check database ownership and role privileges.';
      await admin.query(
        await readFile(new URL('./bootstrap.sql', import.meta.url), 'utf8'),
      );
      await admin.query('COMMIT');
      step =
        'Migration failed. Check schema ownership and migration history before retrying.';
      await applyMigrations(admin, new URL('./migrations/', import.meta.url));
      // ALTER ROLE cannot bind a password parameter. Only interpolate generated hex.
      step =
        'Password change failed. Use an administrator allowed to manage engram_app.';
      const password = randomBytes(32).toString('hex');
      await admin.query("ALTER ROLE engram_app PASSWORD '" + password + "'");
      url.username = 'engram_app';
      url.password = password;
    } finally {
      await admin.end();
    }
    step =
      'App connection failed. Check login access and retry setup to reset the password.';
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
    step =
      'Config directory write failed. Check folder permissions and retry setup.';
    await saveConfig(dir, {
      DATABASE_URL: url.href,
      MODEL_CACHE_DIR,
      ENGRAM_IMPORT_ROOT,
    });
  } catch (error) {
    if (error instanceof SetupError) throw error;
    const code = (error as { code?: string })?.code;
    if (code === '42501')
      throw new SetupError(
        'Permission denied. Use the database owner with role, extension and schema privileges.',
      );
    if (code === '0A000' || code === '58P01') throw new SetupError(vector);
    throw new SetupError(step);
  }
}
