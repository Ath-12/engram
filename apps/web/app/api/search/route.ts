import { EmbeddingLengthError } from '@engram/core';
import { searchDashboard } from '../../_server/library';
import {
  createSearchLimiter,
  dashboardResponse as response,
  rejectCrossOrigin,
  readSearchQuery,
  SearchRequestError,
} from '../../_server/search-request';

export const runtime = 'nodejs';
const chargeDemoSearch = createSearchLimiter();

export async function POST(request: Request) {
  try {
    rejectCrossOrigin(request, 'search');
    if (process.env.ENGRAM_WEB_MODE !== 'private') {
      const wait = chargeDemoSearch();
      if (wait)
        return response(
          { message: 'The demo is busy. Try again in a minute.' },
          429,
          wait,
        );
    }
    const query = await readSearchQuery(request);
    const result = await searchDashboard(query, request.headers.get('host'));
    if (new URL(request.url).searchParams.get('view') !== 'map')
      return response(result);
    const { brain, route, proof, empty_reason, notes } = result;
    return response({
      brain,
      route,
      proof,
      empty_reason,
      noteIds: notes.map(({ id }) => id),
    });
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
