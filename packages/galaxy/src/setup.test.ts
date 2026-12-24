import { test, expect } from 'vitest';
import { directDatabase, requireVector } from './setup.ts';
import { mkdir, mkdtemp, rm, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareDirectory, saveConfig } from './config.ts';

test('direct Neon and remote Postgres require verified TLS', () => {
  for (const host of ['ep-test.us-east-2.aws.neon.tech', 'db.example.org']) {
    const url = directDatabase(
      'postgres://admin:example@' +
        host +
        '/library?sslmode=require&channel_binding=require',
    );
    expect(url.search).toBe('?sslmode=verify-full');
  }
  expect(
    directDatabase('postgresql://admin:example@127.0.0.1/library').search,
  ).toBe('?sslmode=disable');
});
test.each([
  'ep-test-pooler.us-east-2.aws.neon.tech',
  'db.example.org?sslmode=disable',
  'db.example.org?sslmode=no-verify',
  'db.example.org?host=localhost',
  'db.example.org?ssl=false',
])('rejects unsafe endpoint %s', (input) => {
  const [host, options] = input.split('?');
  expect(() =>
    directDatabase(
      'postgres://admin:example@' + host + '/library?' + (options ?? ''),
    ),
  ).toThrow();
});

test('settings survive a failed replacement and are private', async () => {
  await mkdir(new URL('../../../.cache/', import.meta.url), {
    recursive: true,
  });
  const dir = await mkdtemp(
    fileURLToPath(new URL('../../../.cache/galaxy-', import.meta.url)),
  );
  try {
    await prepareDirectory(dir);
    const settings = {
      DATABASE_URL: 'synthetic',
      MODEL_CACHE_DIR: dir,
      ENGRAM_IMPORT_ROOT: dir,
    };
    await saveConfig(dir, settings);
    const file = join(dir, 'config.json');
    if (process.platform !== 'win32')
      expect((await stat(file)).mode & 0o777).toBe(0o600);
    await expect(
      saveConfig(dir, {
        ...settings,
        DATABASE_URL: BigInt(1) as unknown as string,
      }),
    ).rejects.toThrow();
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(settings);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('requires pgvector 0.7.0 before migration', () => {
  for (const value of [undefined, '0.6.9', 'invalid'])
    expect(() => requireVector(value)).toThrow(/0.7.0/);
  for (const value of ['0.7.0', '0.10.0', '1.0.0']) requireVector(value);
});
