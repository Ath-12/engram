import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, test, vi } from 'vitest';
import { redactLocalPaths } from './_server/redact-local-paths';
import { BrainMap, MapList } from './brain-map';
import { groupPoints } from './map-model';

const noteId = '00000000-0000-4000-8000-000000000032';
const brainId = '00000000-0000-4000-8000-000000000001';
const points = [
  {
    note_id: noteId,
    brain_id: brainId,
    brain_name: 'Workshop',
    x: 1,
    y: -2,
    z: 3,
  },
];
const mocks = vi.hoisted(() => ({
  inspectMapNote: vi.fn(),
  searchDashboard: vi.fn(),
}));
vi.mock('./_server/library', () => mocks);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
  mocks.inspectMapNote.mockReset();
  mocks.searchDashboard.mockReset();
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
  expect(markup).not.toContain('/api/map/note');
  const list = renderToStaticMarkup(
    <MapList
      brains={groupPoints(points)}
      focus={brainId}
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
    'See [local path], [local path], [local path] and [local path] https://example.com/reference',
  );
  expect(redactLocalPaths('Marketing / Cold Email')).toBe(
    'Marketing / Cold Email',
  );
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

test('note route uses a separate 30-per-minute demo budget and fixed public failures', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-14T00:00:00Z'));
  vi.stubEnv('ENGRAM_WEB_MODE', 'demo');
  const { POST } = await import('./api/map/note/route');
  const { POST: search } = await import('./api/search/route');
  const valid = () =>
    request(JSON.stringify({ noteId }), { Origin: 'http://127.0.0.1' });
  for (let index = 0; index < 30; index++) {
    expect((await POST(request('{}'))).status).toBe(400);
  }
  const limited = await POST(valid());
  expect(limited.status).toBe(429);
  expect(limited.headers.get('Retry-After')).toBe('60');
  expect(await limited.json()).toEqual({
    message: 'The demo is busy. Try again in a minute.',
  });
  expect((await search(request('{}'))).status).toBe(400);
  expect(mocks.inspectMapNote).not.toHaveBeenCalled();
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
