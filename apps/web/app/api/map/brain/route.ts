import { inspectBrain } from '../../../_server/library';
import {
  chargeDemoNote,
  dashboardResponse as response,
  isMapUuid,
  readDashboardJson,
  rejectCrossOrigin,
  SearchRequestError,
} from '../../../_server/search-request';

export const runtime = 'nodejs';
const invalidNote = 'Provide one valid brain ID.';

export async function POST(request: Request) {
  try {
    rejectCrossOrigin(request, 'note request');
    const payload = await readDashboardJson(request, 'note', invalidNote);
    if (
      !payload ||
      typeof payload !== 'object' ||
      Object.keys(payload).length !== 1 ||
      !('brainId' in payload) ||
      !isMapUuid(payload.brainId)
    ) {
      return response({ message: invalidNote }, 400);
    }
    if (process.env.ENGRAM_WEB_MODE !== 'private') {
      const wait = chargeDemoNote();
      if (wait)
        return response(
          { message: 'The demo is busy. Try again in a minute.' },
          429,
          wait,
        );
    }
    const notes = await inspectBrain(
      payload.brainId,
      request.headers.get('host'),
    );
    return response({ notes });
  } catch (error) {
    if (error instanceof SearchRequestError)
      return response({ message: error.message }, error.status);
    console.error('Engram web brain lookup failed.');
    return response(
      { message: 'The brain is temporarily unavailable. Try again.' },
      503,
    );
  }
}
