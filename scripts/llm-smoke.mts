import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import {
  createLlmProvider,
  LlmProviderError,
  type LlmProviderAttempt,
} from '../packages/core/src/provider.ts';

function validateSmokeValue(value: unknown): { ok: true } {
  if (
    !value ||
    typeof value !== 'object' ||
    !('ok' in value) ||
    value.ok !== true ||
    Object.keys(value).length !== 1
  ) {
    throw new Error('Unexpected smoke test response.');
  }
  return { ok: true };
}

const startedAt = performance.now();
const observation: { last?: LlmProviderAttempt } = {};
let status: number | string = 'ci_disabled';
let validationPassed = false;

if (!process.env.CI && !process.env.GITHUB_ACTIONS) {
  status = 'env_file_error';
  try {
    const contents = await readFile(
      new URL('../.env.local', import.meta.url),
      'utf8',
    );
    const env = { ...parseEnv(contents), ...process.env };
    status = 'smoke_error';
    const client = createLlmProvider(env, {
      onAttempt(event) {
        observation.last = event;
      },
    });
    await client.generate({
      messages: [
        {
          role: 'user',
          content:
            'Reply with exactly this JSON and no other text: {"ok": true}',
        },
      ],
      validate: validateSmokeValue,
    });
    validationPassed = true;
    status = observation.last?.status ?? 'ok';
  } catch (error) {
    if (error instanceof LlmProviderError) status = error.code;
  }
}

process.stdout.write(
  `${JSON.stringify({
    provider: observation.last?.provider ?? null,
    model: observation.last?.model ?? null,
    status,
    elapsedMs: Math.round(performance.now() - startedAt),
    validationPassed,
  })}\n`,
);
process.exitCode = validationPassed ? 0 : 1;
