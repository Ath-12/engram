import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test, vi } from 'vitest';
import type { GenerateRequest, LlmProvider } from './provider.ts';
import {
  formatDreamError,
  formatDreamSummary,
  handleProviderRequest,
  runDreamCli,
  workerEnvironment,
} from '../../../scripts/dream.mts';

const marker =
  'postgresql://private:password@localhost/private E:/sensitive/path';
const env = {
  DATABASE_URL: marker,
  DATABASE_URL_DIRECT: marker,
  LLM_PROVIDERS: marker,
  PRIVATE_API_KEY: marker,
};
const id = '00000000-0000-4000-8000-000000000001';

test('worker has no provider configuration or credentials in its environment', () => {
  expect(workerEnvironment(env)).toEqual({ PYTHONUTF8: '1' });
});
test('CLI refuses missing app configuration and arguments, hides exceptions', async () => {
  const run = vi.fn().mockRejectedValue(new Error(marker));
  expect((await runDreamCli([marker], env, run)).line).toBe(
    'Usage: pnpm dream',
  );
  expect(
    (await runDreamCli([], { DATABASE_URL_DIRECT: marker }, run)).code,
  ).toBe(1);
  expect(run).not.toHaveBeenCalled();
  expect(await runDreamCli([], env, run)).toEqual({
    line: formatDreamError(),
    code: 1,
  });
  expect(formatDreamError()).not.toContain('password');
});
test.each([
  ['succeeded', 0],
  ['failed', 1],
  ['stale', 2],
] as const)('allowlisted summary for %s', (status, code) => {
  const result = formatDreamSummary({
    id,
    status,
    read: 1,
    staged: 1,
    published: 0,
    error: marker,
  });
  expect(result).toEqual({
    line: `Dream ${status} | run ${id} | read 1 | staged 1 | published 0`,
    code,
  });
  for (const field of ['id', 'status', 'read', 'staged', 'published']) {
    expect(() =>
      formatDreamSummary({
        id,
        status,
        read: 1,
        staged: 1,
        published: 0,
        [field]: marker,
      }),
    ).toThrow();
  }
});
test.each([
  ['label', { label: 'Outreach' }],
  ['claim_check', { verdict: 'equivalent' }],
] as const)('validates %s inside generate', async (operation, value) => {
  const fake = (data: unknown): LlmProvider => ({
    async generate<T>({ validate, messages }: GenerateRequest<T>) {
      expect(messages[1].content).toBe('synthetic');
      return { provider: 'fake', model: 'fake', value: validate(data) };
    },
  });
  const request = { operation, prompt: 'synthetic' };
  expect(await handleProviderRequest(request, () => fake(value))).toEqual({
    value,
  });
  expect(
    await handleProviderRequest(request, () => fake({ bad: marker })),
  ).toEqual({ error: 'provider_failed' });
});
test('malformed request never initializes a provider', async () => {
  const provider = vi.fn();
  expect(await handleProviderRequest({ operation: marker }, provider)).toEqual({
    error: 'provider_failed',
  });
  expect(provider).not.toHaveBeenCalled();
});
test('real CLI and Python worker redact configuration failures on both streams', () => {
  const result = spawnSync(
    process.execPath,
    ['--experimental-transform-types', '--no-warnings', 'scripts/dream.mts'],
    {
      cwd: fileURLToPath(new URL('../../../', import.meta.url)),
      encoding: 'utf8',
      timeout: 12000,
      env: {
        ...workerEnvironment(process.env),
        ...env,
        DATABASE_URL: 'invalid-dsn-' + marker,
      },
    },
  );
  expect(result.status).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr.trim()).toBe(formatDreamError());
}, 15000);
