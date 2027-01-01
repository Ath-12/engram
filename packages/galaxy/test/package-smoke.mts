import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  cp,
  mkdir,
  mkdtemp,
  writeFile,
  readFile,
  readdir,
  rm,
  stat,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const windows = process.platform === 'win32';
const root = await mkdtemp(join(windows ? 'E:/' : tmpdir(), 'engram-pack-'));
const home = join(root, 'home');
const container = 'engram-pack-' + randomUUID();
const password = randomUUID();
const env: Record<string, string> = {
  HOME: home,
  USERPROFILE: home,
  TEMP: root,
  TMP: root,
  TMPDIR: root,
  APPDATA: join(home, 'roaming'),
  LOCALAPPDATA: join(home, 'local'),
  npm_config_cache: join(root, 'npm-cache'),
  npm_config_userconfig: join(home, '.npmrc'),
  ONNXRUNTIME_NODE_INSTALL: 'skip',
};
for (const key of [
  'PATH',
  'SystemRoot',
  'ComSpec',
  'PATHEXT',
  'WINDIR',
  'SYSTEMDRIVE',
  'NUMBER_OF_PROCESSORS',
])
  if (process.env[key]) env[key] = process.env[key]!;
function docker(...args: string[]) {
  return execFileSync('docker', args, {
    encoding: 'utf8',
    env: { ...env, POSTGRES_PASSWORD: password },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}
function npm(cwd: string, ...args: string[]) {
  return execFileSync(windows ? 'npm.cmd' : 'npm', args, {
    cwd,
    env,
    encoding: 'utf8',
    shell: windows,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 300000,
  }).trim();
}
let started = false;
try {
  await mkdir(home);
  const pkg = resolve('packages/galaxy');
  const [pack] = JSON.parse(
    npm(pkg, 'pack', '--json', '--pack-destination', root),
  );
  const files = pack.files.map((entry: { path: string }) => entry.path).sort();
  console.log(pack.size, 'bytes', files);
  assert.ok(pack.size < 500000);
  const sql = (await readdir('db/migrations')).filter((file) =>
    /^\d+_[a-z0-9_]+\.sql$/.test(file),
  );
  assert.deepEqual(
    files,
    [
      'LICENSE',
      'README.md',
      'package.json',
      'dist/server.js',
      'dist/cli.js',
      'dist/bootstrap.sql',
      ...sql.map((file) => 'dist/migrations/' + file),
    ].sort(),
  );
  const install = join(root, 'install');
  await mkdir(install);
  npm(
    install,
    'install',
    '--no-audit',
    '--no-fund',
    '../engram-galaxy-0.1.0.tgz',
  );
  const moduleDir = join(install, 'node_modules', 'engram-galaxy');
  for (const file of files) {
    const data = await readFile(join(moduleDir, file), 'utf8');
    assert.ok(
      !/([a-z]:[\\/]Projects[\\/]|[a-z]:[\\/]Users[\\/]|postgres(ql)?:\/\/|\.env\.local)/i.test(
        data,
      ),
      'Unexpected private path or database URL in ' + file,
    );
  }
  const cache = join(root, 'models');
  if (windows)
    await cp(
      'E:/model-cache/Xenova/all-MiniLM-L6-v2',
      join(cache, 'Xenova/all-MiniLM-L6-v2'),
      { recursive: true },
    );
  docker(
    'run',
    '--rm',
    '--detach',
    '--name',
    container,
    '--publish',
    '127.0.0.1::5432',
    '--tmpfs',
    '/var/lib/postgresql/data',
    '--env',
    'POSTGRES_PASSWORD',
    'pgvector/pgvector:0.8.7-pg17-bookworm',
  );
  started = true;
  const port = docker('port', container, '5432/tcp').match(
    /^127\.0\.0\.1:(\d+)$/,
  )?.[1];
  assert.ok(port);
  for (let i = 0; i < 60; i++) {
    try {
      docker(
        'exec',
        container,
        'pg_isready',
        '-h',
        '127.0.0.1',
        '-U',
        'postgres',
      );
      break;
    } catch {
      await delay(500);
    }
  }
  const admin =
    'postgresql://postgres:' + password + '@127.0.0.1:' + port + '/postgres';
  const entry = join(moduleDir, 'dist', 'cli.js');
  const file = join(home, '.engram-galaxy', 'config.json');
  function configure(answer = '', success = true, database = admin) {
    const result = spawnSync(process.execPath, [entry, 'setup'], {
      cwd: install,
      env,
      input: [database, cache, install, answer, ''].join('\n'),
      encoding: 'utf8',
      timeout: 60000,
    });
    const output = result.stdout + result.stderr;
    assert.ok(
      !output.includes(password) &&
        !output.includes('postgresql://') &&
        !output.includes('ALTER ROLE'),
    );
    assert.equal(result.status, success ? 0 : 1, 'Unexpected setup status');
    return output;
  }
  function startupError() {
    return spawnSync(process.execPath, [entry], {
      cwd: install,
      env,
      encoding: 'utf8',
      timeout: 15000,
    }).stderr;
  }
  assert.match(startupError(), /Config missing/);
  assert.match(configure('', false, 'invalid'), /Invalid URL/);
  assert.match(
    configure(
      '',
      false,
      admin.replace('127.0.0.1', 'ep-test-pooler.neon.tech'),
    ),
    /Pooled URL/,
  );
  assert.match(configure(), /Never use one already running Engram/);
  const first = await readFile(file, 'utf8');
  await writeFile(
    file,
    JSON.stringify({ ...JSON.parse(first), MODEL_CACHE_DIR: 'relative' }),
  );
  assert.match(startupError(), /Set MODEL_CACHE_DIR/);
  await writeFile(file, first);
  const old = new URL(JSON.parse(first).DATABASE_URL);
  assert.ok(!first.includes(password) && /^[a-z0-9]{64}$/i.test(old.password));
  assert.match(configure('no', false), /RESET engram_app/);
  assert.ok(first === (await readFile(file, 'utf8')));
  await rm(file);
  await mkdir(file);
  configure('RESET engram_app', false);
  await rm(file, { recursive: true });
  assert.match(configure('no', false), /RESET engram_app/);
  configure('RESET engram_app');
  const current = new URL(
    JSON.parse(await readFile(file, 'utf8')).DATABASE_URL,
  );
  assert.ok(current.password !== old.password);
  if (!windows) assert.equal((await stat(file)).mode & 0o777, 0o600);
  const bin = join(install, 'node_modules', '.bin', 'engram-galaxy');
  const text = 'The pottery studio stores cobalt glaze on shelf seventeen.';
  for (const phase of ['save', 'find']) {
    const client = new Client({ name: 'galaxy-smoke', version: '1' });
    const transport = new StdioClientTransport({
      command: windows ? 'cmd.exe' : bin,
      args: windows
        ? ['/d', '/c', 'node_modules\\.bin\\engram-galaxy.cmd']
        : [],
      env,
      cwd: install,
      stderr: 'pipe',
    });
    let diagnostic = '';
    transport.stderr?.on('data', (chunk) => {
      diagnostic += chunk;
    });
    try {
      await client.connect(transport);
      const tools = await client.listTools();
      assert.deepEqual(tools.tools.map((t) => t.name).sort(), [
        'add_memory',
        'get_brain',
        'ingest_source',
        'list_brains',
        'prepare_source',
        'read_source_passage',
        'search_memory',
        'submit_notes',
      ]);
      const result = await client.callTool(
        phase === 'save'
          ? {
              name: 'add_memory',
              arguments: {
                text,
                source_label: 'fixture',
                request_id: randomUUID(),
              },
            }
          : {
              name: 'search_memory',
              arguments: { query: 'Where is cobalt glaze stored?' },
            },
        undefined,
        { timeout: 180000 },
      );
      assert.ok(!result.isError, 'Tool failed during ' + phase);
      if (phase === 'find')
        assert.equal(
          (result.structuredContent?.notes as { text: string }[])[0]?.text,
          text,
        );
    } finally {
      await client.close();
    }
    assert.ok(
      !diagnostic.includes(current.password) &&
        !diagnostic.includes('postgresql://'),
    );
  }
  console.log(
    'Pack, install, setup, cancellation, recovery, seven tools, add and search after restart passed.',
  );
} finally {
  try {
    if (started) docker('rm', '--force', container);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
}
