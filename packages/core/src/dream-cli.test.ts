import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, vi } from 'vitest';
import {
  LlmProviderError,
  type GenerateRequest,
  type LlmProvider,
} from './provider.ts';
import {
  dreamProviderBudget,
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
    deferred: 5,
    attempts: 42,
    error: marker,
  });
  expect(result).toEqual({
    line: `Dream ${status} | run ${id} | read 1 | staged 1 | published 0 | deferred 5 | attempts 42${status === 'failed' ? ' | reason run_failed' : ''}`,
    code,
  });
  for (const field of [
    'id',
    'status',
    'read',
    'staged',
    'published',
    'deferred',
    'attempts',
  ]) {
    expect(() =>
      formatDreamSummary({
        id,
        status,
        read: 1,
        staged: 1,
        published: 0,
        deferred: 5,
        attempts: 42,
        [field]: marker,
      }),
    ).toThrow();
  }
});
test.each([
  ['label', { label: 'Outreach' }],
  [
    'claim_check',
    {
      verdict: 'equivalent',
      left: 'Acorn',
      right: 'Acorn',
      left_claim: 'Acorn permits returns for new orders only.',
      right_claim: 'For new orders only, Acorn permits returns.',
      left_qualifiers: ['new orders only'],
      right_qualifiers: ['new orders only'],
    },
  ],
] as const)('validates %s inside generate', async (operation, value) => {
  const fake = (data: unknown): LlmProvider => ({
    async generate<T>({ validate, messages, temperature }: GenerateRequest<T>) {
      expect(messages[1].content).toBe('synthetic');
      expect(temperature).toBe(0);
      if (operation === 'claim_check') {
        expect(messages[0].content).toMatch(/scope, conditions and advice/);
        expect(messages[0].content).toContain('first-time outreach');
      }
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
test.each([
  'Inbox',
  'inbox',
  'two\nlines',
  'x'.repeat(81),
  'secret.md',
  '/private/archive',
  'Draft\u0000name',
  'C:\\private\\file.txt',
])('rejects unsafe brain name %s inside provider validation', async (label) => {
  expect(
    await handleProviderRequest(
      { operation: 'label', prompt: 'synthetic' },
      () => ({
        async generate({ validate }) {
          return {
            provider: 'fake',
            model: 'fake',
            value: validate({ label }),
          };
        },
      }),
    ),
  ).toEqual({ error: 'provider_failed' });
});
test.each(['invalid', 'timeout'])(
  'claim check fails safely on %s',
  async (mode) => {
    const request = { operation: 'claim_check', prompt: 'synthetic' };
    expect(
      await handleProviderRequest(request, () => ({
        async generate({ validate }) {
          if (mode === 'timeout')
            throw new DOMException(marker, 'TimeoutError');
          return {
            provider: 'fake',
            model: 'fake',
            value: validate({ verdict: marker }),
          };
        },
      })),
    ).toEqual({ error: 'provider_failed' });
  },
);
test('malformed request never initializes a provider', async () => {
  const provider = vi.fn();
  expect(await handleProviderRequest({ operation: marker }, provider)).toEqual({
    error: 'provider_failed',
  });
  expect(provider).not.toHaveBeenCalled();
});

test('equivalent without evidence reaches the worker as an abstention candidate', async () => {
  const result = await handleProviderRequest(
    { operation: 'claim_check', prompt: 'synthetic' },
    () => ({
      async generate({ validate }) {
        return {
          provider: 'fake',
          model: 'fake',
          value: validate({ verdict: 'equivalent', left: 7 }),
        };
      },
    }),
  );
  expect(result).toEqual({
    value: {
      verdict: 'equivalent',
      left: null,
      right: null,
      left_claim: null,
      right_claim: null,
      left_qualifiers: null,
      right_qualifiers: null,
    },
  });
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

test('real Python crash under child-process debugging exposes no paths', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  mkdirSync(join(root, '.cache'), { recursive: true });
  const fixture = mkdtempSync(join(root, '.cache', 'dream-crash-'));
  const receipt = join(fixture, 'exited');
  const preload = [
    "import cp from 'node:child_process';",
    "import { writeFileSync } from 'node:fs';",
    "import { syncBuiltinESMExports } from 'node:module';",
    'const spawn = cp.spawn;',
    'cp.spawn = (file, args, options) => {',
    "  if (args[0] !== '-m' || args[1] !== 'dream') return spawn(file, args, options);",
    "  const child = spawn(file, ['-c', 'import sys; exec(sys.stdin.readline())'], options);",
    '  child.stdin.write("import os; print(sys.executable, file=sys.stderr, flush=True); os._exit(97)\\n");',
    `  child.on('exit', (code) => { if (code === 97) writeFileSync(${JSON.stringify(receipt)}, 'crashed'); });`,
    '  return child;',
    '};',
    'syncBuiltinESMExports();',
  ].join('\n');

  try {
    const result = spawnSync(
      process.execPath,
      [
        '--experimental-transform-types',
        '--no-warnings',
        '--import=data:text/javascript;base64,' +
          Buffer.from(preload).toString('base64'),
        'scripts/dream.mts',
      ],
      {
        cwd: root,
        encoding: 'utf8',
        timeout: 12000,
        env: {
          ...workerEnvironment(process.env),
          DATABASE_URL: 'synthetic-dsn',
          NODE_DEBUG: 'child_process',
        },
      },
    );
    expect(readFileSync(receipt, 'utf8')).toBe('crashed');
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr.trim()).toBe(formatDreamError());
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
}, 15000);

test('incompatible responses require entity fields and a bounded rationale', async () => {
  const valid = {
    verdict: 'incompatible',
    left: 'Acorn',
    right: 'Acorn',
    left_claim: 'Acorn permits returns.',
    right_claim: 'Acorn forbids returns.',
    left_qualifiers: [],
    right_qualifiers: [],
    rationale: 'Opposite advice.',
  };
  const request = {
    operation: 'claim_check',
    prompt: 'quoted synthetic claims',
  };
  const check = (data: unknown) =>
    handleProviderRequest(request, () => ({
      async generate({ messages, temperature, validate }) {
        expect(temperature).toBe(0);
        expect(messages[0].content).toContain('left_qualifiers');
        expect(messages[0].content).toContain('source labels');
        return { provider: 'fake', model: 'fake', value: validate(data) };
      },
    }));
  expect(await check(valid)).toEqual({ value: valid });
  for (const invalid of [
    { left: null },
    { right: 1 },
    { left_claim: null },
    { right_qualifiers: 'none stated' },
    { right_qualifiers: [1] },
    { rationale: ' ' },
    { rationale: 'x'.repeat(401) },
  ]) {
    expect(await check({ ...valid, ...invalid })).toEqual({
      error: 'provider_failed',
    });
  }
});

test('bridge distinguishes exhausted invalid output from provider failures', async () => {
  for (const invalidResponse of [true, false]) {
    const result = await handleProviderRequest(
      { operation: 'claim_check', prompt: 'synthetic' },
      () => ({
        async generate() {
          throw new LlmProviderError(
            'providers_exhausted',
            marker,
            invalidResponse,
          );
        },
      }),
    );
    expect(result).toEqual({
      error: invalidResponse ? 'invalid_output' : 'provider_failed',
    });
  }
});

test('summary only prints an allowlisted early-stop reason', () => {
  const frame = {
    id,
    status: 'succeeded',
    read: 7,
    staged: 7,
    published: 7,
    deferred: 1,
    attempts: 23,
  };
  expect(
    formatDreamSummary({ ...frame, reason: 'provider_failed' }).line,
  ).toMatch(/reason provider_failed$/);
  expect(formatDreamSummary({ ...frame, reason: marker }).line).not.toContain(
    marker,
  );
});

test('brain names match short source labels at whole-word boundaries', async () => {
  const check = (blocked: string) =>
    handleProviderRequest(
      {
        operation: 'label',
        prompt: 'synthetic',
        blocked_identifiers: [blocked],
      },
      () => ({
        async generate({ validate }) {
          return {
            provider: 'fake',
            model: 'fake',
            value: validate({ label: 'Email Outreach' }),
          };
        },
      }),
    );
  expect(await check('AI')).toEqual({ value: { label: 'Email Outreach' } });
  expect(await check('Email')).toEqual({ error: 'provider_failed' });
});

test('pair retries leave 24 of 120 attempts for labeling when clustering is possible', () => {
  const budget = dreamProviderBudget();
  for (let i = 0; i < 96; i++) budget.beforeAttempt(24);
  expect(() => budget.beforeAttempt(24)).toThrow();
  expect(budget.attempts).toBe(96);
  for (let i = 0; i < 24; i++) budget.beforeAttempt(0);
  expect(() => budget.beforeAttempt(0)).toThrow();
  expect(budget.attempts).toBe(120);
});

test.each([65, 90, 115])(
  'protects the requested naming share for %i pending groups',
  (missing) => {
    const budget = dreamProviderBudget();
    const reserve = Math.min(90, missing);
    for (let i = 0; i < 120 - reserve; i++) budget.beforeAttempt(missing);
    expect(() => budget.beforeAttempt(missing)).toThrow();
    for (let i = 0; i < reserve; i++) budget.beforeAttempt();
    expect(budget.attempts).toBe(120);
    expect(() => budget.beforeAttempt()).toThrow();
  },
);
