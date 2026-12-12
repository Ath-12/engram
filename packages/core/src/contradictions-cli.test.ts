import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { expect, test, vi } from 'vitest';
import {
  formatListError,
  runContradictionsListCli,
  formatContradictionSummary,
} from '../../../scripts/contradictions-list.mts';
import {
  formatResolveError,
  runContradictionsResolveCli,
} from '../../../scripts/contradictions-resolve.mts';

const id = '00000000-0000-4000-8000-000000000001';
const env = {
  DATABASE_URL: 'postgresql://engram_app:password-marker@127.0.0.1:1/fixture',
};
const marker = 'E:/private/marker full note text ' + env.DATABASE_URL;
const args = ['--flag-id', id, '--reason', marker];
const row = {
  id,
  leftId: '11111111' + id.slice(8),
  rightId: '22222222' + id.slice(8),
  leftSources: 2,
  rightSources: 1,
  rationale: marker,
  text: marker,
};

test('only allowlisted metadata reaches stdout and pools close', async () => {
  const write = vi.fn(),
    end = vi.fn().mockResolvedValue(undefined);
  await runContradictionsListCli([], env, write, async ({ pool }) => {
    pool.end = end;
    return [row];
  });
  await runContradictionsResolveCli(
    args,
    env,
    write,
    async (input, { pool }) => {
      expect(input).toEqual({ flagId: id, reason: marker });
      pool.end = end;
      return { id, resolvedAt: new Date(0) };
    },
  );
  expect(write.mock.calls).toEqual([
    [`Open ${id} | notes 11111111 vs 22222222 | sources 2 vs 1`],
    [`Resolved ${id} | resolved at 1970-01-01T00:00:00.000Z`],
  ]);
  expect(end).toHaveBeenCalledTimes(2);
  expect(() =>
    formatContradictionSummary({ ...row, leftId: marker }),
  ).toThrow();
  await runContradictionsListCli([], env, write, async () => []);
  expect(write).toHaveBeenLastCalledWith('No open contradictions.');
});

test('arguments, missing config and failed queries have fixed errors', async () => {
  const write = vi.fn(),
    fail = vi.fn().mockRejectedValue(new Error(marker));
  for (const invalid of [
    [],
    args.slice(0, 3),
    [...args, marker],
    ['--flag-id', marker, '--reason', 'why'],
    [...args.slice(0, 3), '  '],
  ]) {
    expect(
      await runContradictionsResolveCli(invalid, env, write, fail).catch(
        formatResolveError,
      ),
    ).toMatch(/^Usage: pnpm contradictions:resolve/);
  }
  expect(
    await runContradictionsListCli([marker], env, write, fail).catch(
      formatListError,
    ),
  ).toBe('Usage: pnpm contradictions:list');
  expect(
    await runContradictionsResolveCli(args, {}, write, fail).catch(
      formatResolveError,
    ),
  ).toMatch(/^Set DATABASE_URL/);
  expect(
    await runContradictionsListCli([], {}, write, fail).catch(formatListError),
  ).toMatch(/^Set DATABASE_URL/);
  expect(fail).not.toHaveBeenCalled();
  expect(
    await runContradictionsResolveCli(args, env, write, fail).catch(
      formatResolveError,
    ),
  ).toBe('Resolution failed. Check the runtime configuration.');
  expect(
    await runContradictionsListCli([], env, write, fail).catch(formatListError),
  ).toBe('Could not list contradictions. Check the runtime configuration.');
  expect(write).not.toHaveBeenCalled();
});

test.each(['list', 'resolve'])(
  'real %s command emits only its fixed error',
  (operation) => {
    const pg = pathToFileURL(createRequire(import.meta.url).resolve('pg')).href;
    const preload = `import pg from ${JSON.stringify(pg)};
      pg.Pool.prototype.query=async function(){throw new Error(${JSON.stringify(marker)})};`;
    const result = spawnSync(
      process.execPath,
      [
        '--experimental-transform-types',
        '--no-warnings',
        '--import=data:text/javascript;base64,' +
          Buffer.from(preload).toString('base64'),
        `scripts/contradictions-${operation}.mts`,
        ...(operation === 'list' ? [] : args),
      ],
      {
        cwd: fileURLToPath(new URL('../../../', import.meta.url)),
        encoding: 'utf8',
        timeout: 10000,
        env: {
          SystemRoot: process.env.SystemRoot,
          TEMP: process.env.TEMP,
          TMP: process.env.TMP,
          DATABASE_URL: env.DATABASE_URL,
        },
      },
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr.trim()).toBe(
      operation === 'list' ? formatListError(null) : formatResolveError(null),
    );
  },
  15000,
);
