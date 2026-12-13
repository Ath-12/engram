import { EmbeddingLengthError } from '@engram/core';
import { searchDashboard } from '../../_server/library';
import {
  createSearchLimiter,
  readSearchQuery,
  SearchRequestError,
} from '../../_server/search-request';

export const runtime = 'nodejs';
const chargeDemoSearch = createSearchLimiter();

function response(body: unknown, status = 200, retryAfter = 0) {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      ...(retryAfter ? { 'Retry-After': String(retryAfter) } : {}),
    },
  });
}

export async function POST(request: Request) {
  const host = request.headers.get('host');
  const origin = request.headers.get('origin');
  if (origin && origin !== `http://${host}` && origin !== `https://${host}`) {
    return response(
      { message: 'Submit the search from the Engram dashboard.' },
      403,
    );
  }
  if (process.env.ENGRAM_WEB_MODE !== 'private') {
    const wait = chargeDemoSearch();
    if (wait)
      return response(
        { message: 'The demo is busy. Try again in a minute.' },
        429,
        wait,
      );
  }
  try {
    const query = await readSearchQuery(request);
    return response(await searchDashboard(query, host));
  } catch (error) {
    if (error instanceof SearchRequestError)
      return response({ message: error.message }, error.status);
    if (error instanceof EmbeddingLengthError) {
      return response(
        { message: 'The query is too long for search. Try a shorter version.' },
        400,
      );
    }
    console.error('Engram web search failed.');
    return response(
      { message: 'Search is temporarily unavailable. Try again.' },
      503,
    );
  }
}
