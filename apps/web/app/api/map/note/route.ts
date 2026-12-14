import { inspectMapNote } from '../../../_server/library';
import {
  createSearchLimiter,
  dashboardResponse as response,
  readDashboardJson,
  rejectCrossOrigin,
  SearchRequestError,
} from '../../../_server/search-request';

export const runtime = 'nodejs';
const chargeDemoNote = createSearchLimiter();
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const invalidNote = 'Provide one valid note ID.';

export async function POST(request: Request) {
  try {
    rejectCrossOrigin(request, 'note request');
    if (process.env.ENGRAM_WEB_MODE !== 'private') {
      const wait = chargeDemoNote();
      if (wait)
        return response(
          { message: 'The demo is busy. Try again in a minute.' },
          429,
          wait,
        );
    }
    const payload = await readDashboardJson(request, 'note', invalidNote);
    if (
      !payload ||
      typeof payload !== 'object' ||
      Object.keys(payload).length !== 1 ||
      !('noteId' in payload) ||
      typeof payload.noteId !== 'string' ||
      payload.noteId.length !== 36 ||
      !uuid.test(payload.noteId)
    ) {
      return response({ message: invalidNote }, 400);
    }
    const note = await inspectMapNote(
      payload.noteId,
      request.headers.get('host'),
    );
    return note
      ? response(note)
      : response({ message: 'This note is unavailable.' }, 404);
  } catch (error) {
    if (error instanceof SearchRequestError)
      return response({ message: error.message }, error.status);
    console.error('Engram web note detail failed.');
    return response(
      { message: 'The note is temporarily unavailable. Try again.' },
      503,
    );
  }
}
