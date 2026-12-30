import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { expect, test } from 'vitest';
import { EmbeddingError } from './embed.node.ts';
import { describeFailure } from './failure.ts';
import { createIngestPool } from './ingest-store.ts';
import { ImportInputError, IngestError } from './ingest.ts';
import { LlmProviderError } from './provider.ts';
import { SourceInputError } from './source.ts';

const marker = 'synthetic-secret';
const database =
  'Database error. Check DATABASE_URL, the connection and that migrations are applied.';
const file = 'File error. Check the files under ENGRAM_IMPORT_ROOT.';

async function failure(work: () => Promise<unknown>): Promise<unknown> {
  return work().then(
    () => expect.unreachable(),
    (error: unknown) => error,
  );
}

test.each([
  ['a refused connection', `postgres://app:${marker}@127.0.0.1:1/${marker}`],
  ['an unknown host', `postgres://app:${marker}@${marker}.invalid/x`],
  ['an invalid URL', `postgres://app:${marker}@:x/${marker}`],
])('names the database for %s', async (_name, DATABASE_URL) => {
  const error = await failure(async () => {
    const pool = createIngestPool({ DATABASE_URL });
    try {
      await pool.query('SELECT 1');
    } finally {
      await pool.end();
    }
  });
  expect(describeFailure(error)).toBe(database);
});

test.each([
  new pg.DatabaseError(marker, 1, 'error'),
  new Error('Connection terminated unexpectedly'),
  new Error('timeout exceeded when trying to connect'),
  new Error('SASL: SCRAM-SERVER-FIRST-MESSAGE: client password'),
  Object.assign(new Error(marker), { code: 'ECONNRESET', syscall: 'read' }),
  new AggregateError([
    Object.assign(new Error(marker), { code: 'ECONNREFUSED' }),
  ]),
])('names the database for driver error %#', (error) => {
  expect(describeFailure(error)).toBe(database);
});

test('names file errors without their path', async () => {
  const missing = await failure(() => readFile(`${marker}.md`));
  expect(describeFailure(missing)).toBe(file);
  expect(describeFailure(new SourceInputError(marker))).toBe(file);
  expect(describeFailure(new ImportInputError('missing'))).toBe(file);
});

test('looks through wrapped errors', async () => {
  const cause = await failure(() => readFile(marker));
  expect(describeFailure(new IngestError('id', true, marker, { cause }))).toBe(
    file,
  );
  const embedding = new EmbeddingError('Fixed text.', {
    cause: Object.assign(new Error(marker), { code: 'ECONNREFUSED' }),
  });
  expect(describeFailure(embedding)).toBe('Embedding error: Fixed text.');
});

test('keeps provider settings and limits specific', () => {
  expect(
    describeFailure(
      new LlmProviderError('configuration', 'X_MODEL is required.'),
    ),
  ).toBe('X_MODEL is required.');
  expect(
    describeFailure(
      new LlmProviderError('providers_exhausted', marker, false, [
        { provider: 'groq', status: 429 },
      ]),
    ),
  ).toBe('Provider error: Groq limit (429).');
});

test.each([new Error(marker), marker, undefined, null, { cause: 5 }])(
  'calls anything else unexpected (%#)',
  (error) => {
    expect(describeFailure(error)).toBe('Unexpected error.');
  },
);

test('survives an error that is its own cause', () => {
  const error = new Error(marker);
  error.cause = error;
  expect(describeFailure(error)).toBe('Unexpected error.');
});

test('a dropped idle connection does not crash a command', async () => {
  const pool = createIngestPool({ DATABASE_URL: 'postgres://127.0.0.1:1/x' });
  expect(() =>
    pool.emit('error', new Error(marker), {} as never),
  ).not.toThrow();
  await pool.end();
});
