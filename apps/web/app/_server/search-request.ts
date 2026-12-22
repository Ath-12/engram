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

export function createSearchLimiter(now = Date.now, allowance = 30) {
  let expiresAt = 0;
  let used = 0;
  return () => {
    const time = now();
    if (time >= expiresAt) {
      expiresAt = time + windowMs;
      used = 0;
    }
    if (used >= allowance) return Math.ceil((expiresAt - time) / 1000);
    used++;
    return 0;
  };
}

export const chargeDemoNote = createSearchLimiter(Date.now, 120);

export function isMapUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length === 36 &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
  );
}

export function rejectCrossOrigin(
  request: Request,
  action: 'search' | 'note request' | 'note label request',
) {
  const host = request.headers.get('host');
  const origin = request.headers.get('origin');
  if (origin && origin !== `http://${host}` && origin !== `https://${host}`) {
    throw new SearchRequestError(
      403,
      `Submit the ${action} from the Engram dashboard.`,
    );
  }
}

export function dashboardResponse(body: unknown, status = 200, retryAfter = 0) {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      ...(retryAfter ? { 'Retry-After': String(retryAfter) } : {}),
    },
  });
}

export async function readDashboardJson(
  request: Request,
  action: 'search' | 'note' | 'note label',
  emptyMessage: string,
): Promise<unknown> {
  if (
    request.headers.get('content-type')?.split(';')[0].trim() !==
    'application/json'
  ) {
    throw new SearchRequestError(415, `Send a JSON ${action} request.`);
  }
  const tooLarge = new SearchRequestError(
    413,
    `The ${action} request is too large.`,
  );
  if (Number(request.headers.get('content-length')) > maxBodyBytes)
    throw tooLarge;
  if (!request.body) throw new SearchRequestError(400, emptyMessage);

  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const timedOutError = new SearchRequestError(
    408,
    `The ${action} request took too long to read.`,
  );
  let timedOut = false;
  const deadline = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, bodyReadDeadlineMs);
  let body = '';
  let bytes = 0;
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
    return JSON.parse(body + decoder.decode()) as unknown;
  } catch (error) {
    if (timedOut) throw timedOutError;
    if (error === tooLarge) throw error;
    throw new SearchRequestError(
      400,
      `The ${action} request could not be read.`,
    );
  } finally {
    clearTimeout(deadline);
    reader.releaseLock();
  }
}

export async function readSearchQuery(request: Request) {
  const payload = await readDashboardJson(
    request,
    'search',
    'Enter a search query.',
  );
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
