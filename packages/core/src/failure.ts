import pg from 'pg';
import { EmbeddingError } from './embed.node.ts';
import { ImportInputError } from './ingest.ts';
import { ImportFileVerificationError } from './open-file-path.ts';
import { describeProviderFailure, LlmProviderError } from './provider.ts';
import { SourceInputError } from './source.ts';

// Provider and model downloads wrap their own network errors, so a bare one
// comes from Postgres. The URL check covers an unreadable DATABASE_URL.
const databaseCodes =
  /^(?:ECONN\w+|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|EPIPE|ERR_INVALID_URL|ERR_TLS_\w+|\w*CERT\w*)$/u;
// The driver reports some failures without a code. The text is never printed.
const databaseMessages =
  /^(?:Connection terminated|timeout exceeded when trying to connect|Query read timeout|Client (?:has encountered|was closed)|The server does not support SSL|SASL)/u;

function isDatabaseError(error: Error): boolean {
  return (
    error instanceof pg.DatabaseError ||
    ('code' in error && databaseCodes.test(String(error.code))) ||
    databaseMessages.test(error.message)
  );
}

function isFileError(error: Error): boolean {
  return (
    error instanceof ImportInputError ||
    error instanceof SourceInputError ||
    error instanceof ImportFileVerificationError ||
    ('code' in error && 'syscall' in error)
  );
}

// Says what kind of problem stopped a command, using fixed text only.
export function describeFailure(error: unknown): string {
  const seen = new Set<unknown>();
  let current = error;
  while (current instanceof Error && !seen.has(current)) {
    seen.add(current);
    if (current instanceof LlmProviderError) {
      // These messages are fixed text, or name only a setting.
      if (['configuration', 'local_only'].includes(current.code))
        return current.message;
      const failure = describeProviderFailure(current);
      return failure ? `Provider error: ${failure}.` : 'Provider error.';
    }
    if (current instanceof EmbeddingError)
      return `Embedding error: ${current.message}`;
    if (isDatabaseError(current))
      return 'Database error. Check DATABASE_URL, the connection and that migrations are applied.';
    if (isFileError(current))
      return 'File error. Check the files under ENGRAM_IMPORT_ROOT.';
    current =
      current instanceof AggregateError
        ? (current.errors as unknown[])[0]
        : current.cause;
  }
  return 'Unexpected error.';
}
