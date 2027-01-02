import { galaxyNoteLabels, mapSourceLabels } from '../../../_server/library';
import {
  chargeDemoNote,
  dashboardResponse as response,
  isMapUuid,
  readDashboardJson,
  rejectCrossOrigin,
  SearchRequestError,
} from '../../../_server/search-request';

export const runtime = 'nodejs';
const invalid = 'Provide a brain, a source, and up to 32 unique note IDs.';

type Selection = { brainId?: string; sourceId?: string; noteIds: string[] };
/** The groups of main brains have no ID, so their notes stand alone. */
function isSelection(payload: unknown): payload is Selection {
  if (!payload || typeof payload !== 'object') return false;
  const candidate = payload as Record<string, unknown>;
  const { brainId, sourceId, noteIds } = candidate;
  const scoped = 'brainId' in candidate || 'sourceId' in candidate;
  return (
    Object.keys(candidate).length === (scoped ? 3 : 1) &&
    (!scoped || (isMapUuid(brainId) && isMapUuid(sourceId))) &&
    Array.isArray(noteIds) &&
    noteIds.length > 0 &&
    noteIds.length <= 32 &&
    noteIds.every(isMapUuid) &&
    new Set(noteIds.map((id) => id.toLowerCase())).size === noteIds.length
  );
}

export async function POST(request: Request) {
  try {
    rejectCrossOrigin(request, 'note label request');
    const payload = await readDashboardJson(request, 'note label', invalid);
    if (!isSelection(payload)) return response({ message: invalid }, 400);
    if (process.env.ENGRAM_WEB_MODE !== 'private') {
      const wait = chargeDemoNote();
      if (wait)
        return response(
          { message: 'The demo is busy. Try again in a minute.' },
          429,
          wait,
        );
    }
    const { brainId, sourceId, noteIds } = payload;
    const host = request.headers.get('host');
    const labels =
      brainId && sourceId
        ? await mapSourceLabels(brainId, sourceId, noteIds, host)
        : await galaxyNoteLabels(noteIds, host);
    return response({ labels });
  } catch (error) {
    if (error instanceof SearchRequestError)
      return response({ message: error.message }, error.status);
    console.error('Engram web note labels failed.');
    return response(
      { message: 'Note labels are temporarily unavailable. Try again.' },
      503,
    );
  }
}
