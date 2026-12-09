import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import {
  createLlmProvider,
  distilChunk,
  LlmProviderError,
  readSourceFile,
} from '../packages/core/src/index.ts';

const fixture = new URL(
  '../eval/fixtures/synthetic-sales-call.txt',
  import.meta.url,
);

async function readSmokeEnvironment(
  env: NodeJS.ProcessEnv,
): Promise<NodeJS.ProcessEnv> {
  try {
    const local = await readFile(
      new URL('../.env.local', import.meta.url),
      'utf8',
    );
    return { ...parseEnv(local), ...env };
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return env;
    }
    throw error;
  }
}

export async function runDistillationSmoke(env = process.env): Promise<number> {
  if (env.CI || env.GITHUB_ACTIONS) {
    console.error(
      'The distillation smoke command runs locally and is disabled in CI.',
    );
    return 1;
  }

  try {
    let timeoutHintShown = false;
    const provider = createLlmProvider(await readSmokeEnvironment(env), {
      onAttempt({ provider, status }) {
        if (status === 'timeout' && !timeoutHintShown) {
          timeoutHintShown = true;
          console.error(
            `An attempt for ${provider} reached the 60 s deadline. If you use Ollama, warm the configured model with a short local prompt before retrying. Cold starts can exceed the deadline.`,
          );
        }
      },
    });
    const source = await readSourceFile(
      'synthetic-sales-call',
      fileURLToPath(fixture),
    );
    let noteCount = 0;
    let failed = false;
    for (const chunk of source.chunks) {
      const chunkId = `${source.sourceKey}:${chunk.ordinal}`;
      const result = await distilChunk(
        {
          ...chunk,
          sourceId: source.sourceKey,
          sourceLabel: 'Synthetic sales call',
          chunkId,
        },
        provider,
      );

      if (result.review) {
        const droppedNotes = result.review.droppedNotes.map(
          ({ index, reason }) => ({ index, reason }),
        );
        console.error(
          JSON.stringify({
            chunkId,
            review: result.review.reason,
            droppedNotes,
          }),
        );
      }
      if (result.status === 'needs_review') {
        failed = true;
        continue;
      }
      for (const note of result.notes) {
        console.log(
          JSON.stringify({
            ...note,
            provider: result.provider,
            model: result.model,
          }),
        );
      }
      noteCount += result.notes.length;
    }
    if (!failed && noteCount === 0)
      console.log('No reusable notes in the synthetic fixture.');
    return failed ? 1 : 0;
  } catch (error) {
    const message =
      error instanceof LlmProviderError
        ? `${error.message} (${error.code})`
        : 'Check that the synthetic fixture and local provider configuration are readable.';
    console.error(`Distillation smoke failed. ${message}`);
    return 1;
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = await runDistillationSmoke();
}
