import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, test, vi } from 'vitest';
import {
  mapTitleExcerpt,
  redactLocalPaths,
  safeMapSourceLabel,
} from './_server/redact-local-paths';
import { BrainMap, MapList } from './brain-map';
import { groupPoints, mapMatches, fileMatches } from './map-model';
import {
  createQualityController,
  galaxyGlowScale,
  galaxyQuality,
  placeLabel,
  sceneLabelWidth,
  nearestFree,
  overviewStar,
  zoomText,
} from './galaxy-quality';

const noteId = '00000000-0000-4000-8000-000000000032';
const brainId = '00000000-0000-4000-8000-000000000001';
const sourceId = '00000000-0000-4000-8000-000000000002';
const otherSource = '00000000-0000-4000-8000-000000000003';
const points = [
  {
    note_id: noteId,
    brain_id: brainId,
    brain_name: 'Workshop',
    x: 1,
    y: -2,
    z: 3,
    primary_source_id: sourceId,
    sources: [{ id: sourceId, label: 'Workbook' }],
  },
];
const mocks = vi.hoisted(() => ({
  inspectMapNote: vi.fn(),
  inspectLibraryFile: vi.fn(),
  inspectBrain: vi.fn(),
  searchDashboard: vi.fn(),
  mapSourceLabels: vi.fn(),
}));
vi.mock('./_server/library', () => mocks);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
  mocks.inspectMapNote.mockReset();
  mocks.searchDashboard.mockReset();
  mocks.mapSourceLabels.mockReset();
});

function request(body: BodyInit | null, headers: Record<string, string> = {}) {
  return new Request('http://127.0.0.1/api/map/note', {
    method: 'POST',
    body,
    headers: {
      Host: '127.0.0.1',
      'Content-Type': 'application/json',
      ...headers,
    },
    duplex: 'half',
  } as RequestInit & { duplex: 'half' });
}

test('map shell and expanded list expose hierarchy and search matches without note content', () => {
  const markup = renderToStaticMarkup(
    <BrainMap points={points} samples={[]} demo />,
  );
  expect(markup).toContain('Brain map');
  expect(markup).toContain('1 published note');
  expect(markup).toContain('List view');
  expect(markup).toContain('Hide names');
  expect(markup).toContain('Hide Library');
  expect(markup).toContain('Full view');
  expect(markup).toContain('Filter brains');
  expect(markup).toContain('Files');
  expect(markup).toContain('aria-label="Details"');
  expect(markup).not.toContain('/api/map/note');
  const list = renderToStaticMarkup(
    <MapList
      brains={groupPoints(points)}
      focus={brainId}
      source={sourceId}
      matches={new Set([noteId])}
      onFocus={vi.fn()}
      onNote={vi.fn()}
    />,
  );
  expect(list).toContain('aria-expanded="true"');
  expect(list).toContain('Workshop');
  expect(list).toContain('Search match');
  expect(list).not.toContain(noteId);
  expect(groupPoints(points)[0].points).toEqual(points);
});

test('redacts local path forms while retaining a source label and a web link', () => {
  const text = String.raw`See "C:\Private Notes\one.md", \\host\share\two.md, /home/user/three.md and file:///private/four.md https://example.com/reference`;
  expect(redactLocalPaths(text)).toBe(
    'See (local file), (local file), (local file) and (local file) https://example.com/reference',
  );
  expect(redactLocalPaths('Marketing / Cold Email')).toBe(
    'Marketing / Cold Email',
  );
  expect(safeMapSourceLabel(String.raw`C:\Some Folder\summary.md`)).toBe(
    '(local file)',
  );
  expect(
    mapTitleExcerpt(
      'Check ' +
        String.raw`"C:\Some Folder\summary.md"` +
        '   ' +
        '🌌'.repeat(70),
    ),
  ).toBe('Check (local file) ' + '🌌'.repeat(40) + '…');
});

test('preserves lone slash commands and units while redacting file paths', () => {
  const text = 'Use /compact, rate it 3 /5, pay $5 /month. Then use "/help".';
  expect(redactLocalPaths(text)).toBe(text);
  expect(
    redactLocalPaths(
      'See /note.md, /home/user, "/private notes" and "/home/user".',
    ),
  ).toBe('See (local file), (local file), (local file) and (local file).');
  expect(safeMapSourceLabel('/compact')).toBe('/compact');
  expect(safeMapSourceLabel('/private.txt')).toBe('(local file)');
});

test('keeps a single spatial placement and centers each source on all its citing notes', () => {
  const first = {
    ...points[0],
    sources: [...points[0].sources, { id: otherSource, label: 'Workbook' }],
  };
  const second = {
    ...first,
    note_id: brainId,
    primary_source_id: otherSource,
    x: 3,
    y: 4,
    z: 9,
  };
  const [brain] = groupPoints([first, second]);
  expect(brain.points).toHaveLength(2);
  expect(
    brain.sources.map(({ id, center, notes, additional }) => [
      id,
      center,
      notes[0].note_id,
      additional[0].note_id,
    ]),
  ).toEqual([
    [sourceId, [2, 1, 6], noteId, brainId],
    [otherSource, [2, 1, 6], brainId, noteId],
  ]);
});

test('places labels around panels and adapts effects without eliminating bloom or nebula detail', () => {
  const viewport = { left: 0, top: 0, right: 200, bottom: 200 };
  const panel = { left: 0, top: 0, right: 200, bottom: 108 };
  expect(placeLabel(100, 103, 40, 25, viewport, [panel])).toEqual({
    left: 80,
    top: 113,
    right: 120,
    bottom: 138,
  });
  expect(placeLabel(100, 103, 40, 25, viewport, [viewport])).toBeNull();
  const quality = createQualityController(3, 22);
  expect(galaxyQuality[quality.tier].dpr).toBe(2);
  for (let index = 0; index < 240; index++) quality.sample(40);
  expect(quality.tier).toBe(0);
  expect(galaxyQuality[quality.tier]).toMatchObject({
    dpr: 0.75,
    blurTaps: 1,
    cloudDetail: 1,
  });
  for (let index = 0; index < 120; index++) quality.sample(12);
  expect(quality.tier).toBe(0);
  for (let index = 0; index < 1000; index++) quality.sample(12);
  expect(quality.tier).toBe(1);
});

test('scales glow only in galaxies with more than twelve brains', () => {
  for (const count of [0, 6, 12]) expect(galaxyGlowScale(count, false)).toBe(1);
  expect(galaxyGlowScale(13, false)).toBeLessThan(1);
  expect(galaxyGlowScale(40, false)).toBeCloseTo(0.3);
  expect(galaxyGlowScale(80, false)).toBeLessThan(galaxyGlowScale(40, false));
  expect(galaxyGlowScale(40, true)).toBe(1);
});

test('reserves the excerpt width before a source note title arrives', () => {
  expect(sceneLabelWidth(6, true, true)).toBe(144);
  expect(sceneLabelWidth(38, true, false)).toBe(144);
  expect(sceneLabelWidth(6, false, true)).toBe(210);
  expect(sceneLabelWidth(38, false, false)).toBe(210);
  expect(sceneLabelWidth(6, false, false)).toBeLessThan(210);
});

test('close-up label route rejects cross-origin, oversize, and duplicate ID requests and shares the inspector quota', async () => {
  vi.stubEnv('ENGRAM_WEB_MODE', 'demo');
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-14T00:00:00Z'));
  const { POST } = await import('./api/map/source-labels/route');
  const { POST: detail } = await import('./api/map/note/route');
  const body = { brainId, sourceId, noteIds: [noteId] };
  expect(
    (
      await POST(
        request(JSON.stringify(body), { Origin: 'https://example.com' }),
      )
    ).status,
  ).toBe(403);
  expect((await POST(request(' '.repeat(4097)))).status).toBe(413);
  expect(
    (
      await POST(
        request(JSON.stringify({ ...body, noteIds: [noteId, noteId] })),
      )
    ).status,
  ).toBe(400);
  expect(mocks.mapSourceLabels).not.toHaveBeenCalled();
  mocks.mapSourceLabels.mockResolvedValueOnce([
    { noteId, label: 'Short note title' },
  ]);
  const response = await POST(request(JSON.stringify(body)));
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(await response.json()).toEqual({
    labels: [{ noteId, label: 'Short note title' }],
  });
  expect(mocks.mapSourceLabels).toHaveBeenCalledExactlyOnceWith(
    brainId,
    sourceId,
    [noteId],
    '127.0.0.1',
  );
  mocks.mapSourceLabels.mockResolvedValue([]);
  mocks.inspectMapNote.mockResolvedValue(null);
  for (let index = 0; index < 119; index++) {
    if (index % 2 === 0)
      expect((await detail(request(JSON.stringify({ noteId })))).status).toBe(
        404,
      );
    else expect((await POST(request(JSON.stringify(body)))).status).toBe(200);
  }
  const limited = await POST(request(JSON.stringify(body)));
  expect(limited.status).toBe(429);
  expect(limited.headers.get('Retry-After')).toBe('60');
  expect((await detail(request(JSON.stringify({ noteId })))).status).toBe(429);
  expect((await POST(request('{}'))).status).toBe(400);
  expect((await detail(request('{}'))).status).toBe(400);
});

test('note route rejects malformed, oversized, cross-origin and stalled requests before lookup', async () => {
  vi.stubEnv('ENGRAM_WEB_MODE', 'private');
  const { POST } = await import('./api/map/note/route');
  const body = JSON.stringify({ noteId });
  const cases = [
    [
      request(body, { 'Content-Type': 'text/plain' }),
      415,
      'Send a JSON note request.',
    ],
    [
      request(body, { Origin: 'https://example.com' }),
      403,
      'Submit the note request from the Engram dashboard.',
    ],
    [
      request(body, { 'Content-Length': '4097' }),
      413,
      'The note request is too large.',
    ],
    [
      request(' '.repeat(4097), { 'Content-Length': '10' }),
      413,
      'The note request is too large.',
    ],
    [
      request(new Uint8Array([0xff])),
      400,
      'The note request could not be read.',
    ],
    [request('{'), 400, 'The note request could not be read.'],
    [request(null), 400, 'Provide one valid note ID.'],
    [
      request(JSON.stringify({ noteId: 'bogus' })),
      400,
      'Provide one valid note ID.',
    ],
    [
      request(JSON.stringify({ noteId, extra: true })),
      400,
      'Provide one valid note ID.',
    ],
  ] as const;
  for (const [input, status, message] of cases) {
    const response = await POST(input);
    expect(response.status).toBe(status);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ message });
  }
  vi.useFakeTimers();
  const cancel = vi.fn();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"noteId":"'));
    },
    cancel,
  });
  const pending = POST(request(stream));
  await vi.advanceTimersByTimeAsync(4999);
  expect(cancel).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  const expired = await pending;
  expect(expired.status).toBe(408);
  expect(await expired.json()).toEqual({
    message: 'The note request took too long to read.',
  });
  expect(cancel).toHaveBeenCalledOnce();
  expect(mocks.inspectMapNote).not.toHaveBeenCalled();
});

test('note route uses a separate 120-per-minute valid-request demo budget and fixed public failures', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-14T00:00:00Z'));
  vi.stubEnv('ENGRAM_WEB_MODE', 'demo');
  const { POST } = await import('./api/map/note/route');
  const { POST: search } = await import('./api/search/route');
  const valid = () =>
    request(JSON.stringify({ noteId }), { Origin: 'http://127.0.0.1' });
  for (let index = 0; index < 125; index++) {
    expect((await POST(request('{}'))).status).toBe(400);
  }
  expect(mocks.inspectMapNote).not.toHaveBeenCalled();
  mocks.inspectMapNote.mockResolvedValue(null);
  for (let index = 0; index < 120; index++)
    expect((await POST(valid())).status).toBe(404);
  const limited = await POST(valid());
  expect(limited.status).toBe(429);
  expect(limited.headers.get('Retry-After')).toBe('60');
  expect(await limited.json()).toEqual({
    message: 'The demo is busy. Try again in a minute.',
  });
  for (let index = 0; index < 30; index++)
    expect((await search(request('{}'))).status).toBe(400);
  expect((await search(request('{}'))).status).toBe(429);
  expect(mocks.inspectMapNote).toHaveBeenCalledTimes(120);
  mocks.inspectMapNote.mockClear();
  vi.setSystemTime(new Date('2026-12-14T00:01:00Z'));
  mocks.inspectMapNote
    .mockResolvedValueOnce(null)
    .mockRejectedValueOnce(new Error('secret database error'));
  const missing = await POST(valid());
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({
    message: 'This note is unavailable.',
  });
  const logger = vi.spyOn(console, 'error').mockImplementation(() => {});
  const failed = await POST(valid());
  expect(failed.status).toBe(503);
  expect(await failed.json()).toEqual({
    message: 'The note is temporarily unavailable. Try again.',
  });
  expect(logger).toHaveBeenCalledExactlyOnceWith(
    'Engram web note detail failed.',
  );
  expect(mocks.inspectMapNote).toHaveBeenNthCalledWith(1, noteId, '127.0.0.1');
});

test('search highlights both brains by note ID and clears every match', () => {
  const second = {
    ...points[0],
    brain_id: otherSource,
    brain_name: 'Studio',
    note_id: otherSource,
  };
  const library = [...points, second, { ...points[0], note_id: sourceId }];
  const matches = mapMatches(library, [
    noteId,
    second.note_id,
    second.note_id,
    'unpublished',
  ]);
  expect(matches).toEqual(new Set([noteId, second.note_id]));
  const brains = groupPoints(library);
  for (const brain of brains) {
    const markup = renderToStaticMarkup(
      <MapList
        brains={brains}
        focus={brain.id}
        source={sourceId}
        matches={matches}
        onFocus={vi.fn()}
        onNote={vi.fn()}
      />,
    );
    expect(markup.match(/Search match/g)).toHaveLength(1);
  }
  expect(mapMatches(library, []).size).toBe(0);
});

test('file highlighting includes secondary citations across brains and excludes unrelated notes', () => {
  const extra = {
    ...points[0],
    note_id: otherSource,
    brain_id: otherSource,
    primary_source_id: otherSource,
    sources: [...points[0].sources, { id: otherSource, label: 'Second' }],
  };
  expect(fileMatches([...points, extra], sourceId)).toEqual(
    new Set([noteId, otherSource]),
  );
  expect(fileMatches([...points, extra], otherSource)).toEqual(
    new Set([otherSource]),
  );
  expect(fileMatches(points, 'empty')).toEqual(new Set());
});
test('file inspection rejects malformed and cross-origin selections and does not cache note text', async () => {
  const { POST } = await import('./api/map/file/route');
  const body = JSON.stringify({ fileId: sourceId });
  expect(
    (await POST(request(body, { Origin: 'https://example.org' }))).status,
  ).toBe(403);
  expect((await POST(request(JSON.stringify({ fileId: 'bad' })))).status).toBe(
    400,
  );
  expect(
    (await POST(request(JSON.stringify({ fileId: sourceId, extra: 0 }))))
      .status,
  ).toBe(400);
  expect(mocks.inspectLibraryFile).not.toHaveBeenCalled();
  mocks.inspectLibraryFile.mockResolvedValueOnce([]);
  const response = await POST(request(body));
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.json()).toEqual({ notes: [] });
  expect(mocks.inspectLibraryFile).toHaveBeenCalledExactlyOnceWith(
    sourceId,
    '127.0.0.1',
  );
});

test('brain previews validate selection and retrieve only on demand', async () => {
  const { POST } = await import('./api/map/brain/route');
  const body = JSON.stringify({ brainId });
  expect(
    (await POST(request(body, { Origin: 'https://example.org' }))).status,
  ).toBe(403);
  expect((await POST(request(JSON.stringify({ brainId: 42 })))).status).toBe(
    400,
  );
  expect(mocks.inspectBrain).not.toHaveBeenCalled();
  mocks.inspectBrain.mockResolvedValueOnce([{ id: noteId, text: 'Example' }]);
  const response = await POST(request(body));
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.json()).toEqual({
    notes: [{ id: noteId, text: 'Example' }],
  });
  expect(mocks.inspectBrain).toHaveBeenCalledExactlyOnceWith(
    brainId,
    '127.0.0.1',
  );
});

test('a main brain with many notes keeps visible stars', () => {
  expect(overviewStar(244, 25, true)).toBe(12);
  expect(overviewStar(280, 25, true)).toBeGreaterThan(11);
  expect(overviewStar(4000, 25, true)).toBe(3);
  // The galaxy of the dream keeps its own rule.
  expect(overviewStar(250, 25, false)).toBe(12);
  expect(overviewStar(251, 25, false)).toBe(4);
  expect(overviewStar(244, 88, true)).toBe(6);
});

test('a name that must be shown takes the nearest free place', () => {
  const room = { left: 8, top: 8, right: 392, bottom: 292 };
  const wall = { left: 120, top: 100, right: 280, bottom: 200 };
  const place = nearestFree(200, 150, 100, 20, room, [wall])!;
  expect(place.right - place.left).toBe(100);
  expect(place.bottom <= 96 || place.top >= 204).toBe(true);
  expect(Math.abs((place.left + place.right) / 2 - 200)).toBeLessThan(8);
  expect(nearestFree(200, 150, 100, 20, room, [room])).toBeNull();
});

test('the zoom label does not change when the zoom stays the same', () => {
  // One click zooms by exactly 1.35. These values come from a real resize.
  for (const zoom of [
    1.35, 1.3499999999999999, 1.3499999999999972, 1.3500000000000019,
  ])
    expect(zoomText(zoom)).toBe('1.4');
  expect(zoomText(1)).toBe('1.0');
  expect(zoomText(1.34)).toBe('1.3');
  expect(zoomText(1 / 1.35)).toBe('0.7');
});
