import { maxQueryLength } from '../search-model';

const maxBodyBytes = 4096;
const bodyReadDeadlineMs = 5000;
const windowMs = 60_000;

export class SearchRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function createSearchLimiter(now = Date.now) {
  let expiresAt = 0;
  let used = 0;
  return () => {
    const time = now();
    if (time >= expiresAt) {
      expiresAt = time + windowMs;
      used = 0;
    }
    if (used >= 30) return Math.ceil((expiresAt - time) / 1000);
    used++;
    return 0;
  };
}

export async function readSearchQuery(request: Request) {
  if (
    request.headers.get('content-type')?.split(';')[0].trim() !==
    'application/json'
  ) {
    throw new SearchRequestError(415, 'Send a JSON search request.');
  }
  const tooLarge = new SearchRequestError(
    413,
    'The search request is too large.',
  );
  if (Number(request.headers.get('content-length')) > maxBodyBytes)
    throw tooLarge;
  if (!request.body) throw new SearchRequestError(400, 'Enter a search query.');

  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const timedOutError = new SearchRequestError(
    408,
    'The search request took too long to read.',
  );
  let timedOut = false;
  const deadline = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, bodyReadDeadlineMs);
  let body = '';
  let bytes = 0;
  let payload: unknown;
  try {
    while (true) {
      const chunk = await reader.read();
      if (timedOut) throw timedOutError;
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > maxBodyBytes) {
        void reader.cancel().catch(() => {});
        throw tooLarge;
      }
      body += decoder.decode(chunk.value, { stream: true });
    }
    payload = JSON.parse(body + decoder.decode());
  } catch (error) {
    if (timedOut) throw timedOutError;
    if (error === tooLarge) throw error;
    throw new SearchRequestError(400, 'The search request could not be read.');
  } finally {
    clearTimeout(deadline);
    reader.releaseLock();
  }
  const query = (payload as { query?: unknown } | null)?.query;
  if (typeof query !== 'string' || !query.trim()) {
    throw new SearchRequestError(400, 'Enter a search query.');
  }
  if (query.length > maxQueryLength) {
    throw new SearchRequestError(
      400,
      `Use ${maxQueryLength} characters or fewer.`,
    );
  }
  return query.trim();
}
