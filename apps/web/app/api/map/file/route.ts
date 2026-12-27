import { inspectLibraryFile } from '../../../_server/library';
import {
  chargeDemoNote,
  dashboardResponse as response,
  isMapUuid,
  readDashboardJson,
  rejectCrossOrigin,
  SearchRequestError,
} from '../../../_server/search-request';

export const runtime = 'nodejs';
const invalidNote = 'Provide one valid file ID.';

export async function POST(request: Request) {
  try {
    rejectCrossOrigin(request, 'note request');
    const payload = await readDashboardJson(request, 'note', invalidNote);
    if (
      !payload ||
      typeof payload !== 'object' ||
      Object.keys(payload).length !== 1 ||
      !('fileId' in payload) ||
      !isMapUuid(payload.fileId)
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
    const notes = await inspectLibraryFile(
      payload.fileId,
      request.headers.get('host'),
    );
    return response({ notes });
  } catch (error) {
    if (error instanceof SearchRequestError)
      return response({ message: error.message }, error.status);
    console.error('Engram web file lookup failed.');
    return response(
      { message: 'The file is temporarily unavailable. Try again.' },
      503,
    );
  }
}
