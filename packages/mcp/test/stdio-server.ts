import { pathToFileURL } from 'node:url';
import type { GenerateRequest, ImportProvider } from '../../core/src/index.ts';
import { runStdioServer } from '../src/index.ts';

const vectors = [0, 1, 2].map((axis) =>
  Array.from({ length: 384 }, (_, index) => Number(index === axis)),
);

export async function fixtureEmbed(text: string) {
  return vectors[
    text.startsWith('Windmill handoff')
      ? 2
      : Number(text.startsWith('Unrelated'))
  ];
}

export function fixtureProvider(emitDiagnostic = false): ImportProvider {
  let attempts = 0;
  return {
    destinations: ['synthetic'],
    get attempts() {
      return attempts;
    },
    async warmLocalProviders() {},
    async generate<T>(request: GenerateRequest<T>) {
      attempts++;
      const source = JSON.parse(
        request.messages[1].content.split('\n')[1],
      ) as string;
      const text = source.trim().split('\n').at(-1)!;
      if (
        process.env.ENGRAM_FIXTURE_MODE === 'interrupt' &&
        text === 'Checkpoint two.'
      ) {
        // Keep the process and claim alive until the test disconnects it.
        await new Promise<void>(() => {
          setInterval(() => {}, 1000);
        });
      }
      if (
        process.env.ENGRAM_FIXTURE_MODE === 'resume' &&
        text === 'Checkpoint one.'
      )
        throw new Error(
          'The committed chunk must not reach the provider again.',
        );
      // Exercise the production console boundary without emitting a synthetic path.
      if (emitDiagnostic)
        console.info('Synthetic diagnostic /private/fixture-path-marker');
      return {
        value: request.validate([{ text, supportingQuote: text }]),
        provider: 'synthetic',
        model: 'fixture',
      };
    },
  };
}

async function startFixtureServer() {
  globalThis.fetch = async () => {
    throw new Error('External requests are disabled in the MCP fixture.');
  };
  await runStdioServer({
    async embed(text) {
      if (process.env.ENGRAM_FIXTURE_MODE === 'agent-hold') {
        await new Promise<void>(() => {
          setInterval(() => {}, 1000);
        });
      }
      return fixtureEmbed(text);
    },
    createProvider: () => {
      if (process.env.ENGRAM_FIXTURE_MODE?.startsWith('agent-'))
        throw new Error('Agent tools must not create a provider.');
      return fixtureProvider(true);
    },
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  startFixtureServer().catch(() => {
    process.stderr.write('Engram fixture startup failed.\n');
    process.exitCode = 1;
  });
}
