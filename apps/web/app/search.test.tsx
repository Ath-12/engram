import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';
import { chooseExample } from './demo-guide';
import { BrainBrowser } from './brain-browser';
import { SearchPanel } from './search-panel';
import { SearchResults } from './search-results';
import { createSearchLimiter, readSearchQuery } from './_server/search-request';
import type { DashboardResult } from './search-model';

const citation = {
  source_id: 'synthetic-source',
  chunk_id: 'synthetic-chunk',
  source_label: 'Sample sales call',
  locator: {
    ordinal: 0,
    start_byte: 0,
    end_byte: 22,
    start_ms: 2000,
    end_ms: 9000,
  },
};
const response = {
  brain: null,
  route: {
    mode: 'automatic',
    reason: 'Searched all brains.',
  },
  proof: {
    tokenizer: 'o200k_base',
    tokens_returned: 400,
    whole_library_baseline: {
      tokens: 20000,
      tokens_saved: 19600,
      percent_saved: 98,
    },
    contributing_brains_baseline: {
      tokens: 4000,
      tokens_saved: 3600,
      percent_saved: 90,
    },
  },
  notes: [
    {
      id: 'test-note',
      text: 'Use a short subject line.',
      similarity: 0.9,
      rerank_score: 0.9,
      rank: 1,
      brain_id: 'example',
      brain_name: 'Cold email',
      route_reason: 'Searched all brains.',
      source_references: [citation],
      open_contradictions: [
        {
          id: 'synthetic-flag',
          rationale: 'Opposing advice in the same situation.',
          other_claim: {
            id: 'other',
            text: 'Use a detailed subject line.',
            source_references: [citation],
          },
        },
        { id: 'outside-brain' },
      ],
    },
  ],
} satisfies DashboardResult;

test('renders an accessible search form and a sample without starting a search', () => {
  const markup = renderToStaticMarkup(
    <SearchPanel demo samples={['cold email']} />,
  );
  expect(markup).toContain('for="search-query"');
  expect(markup).toContain('aria-describedby="demo-search-hint"');
  expect(markup).toContain('role="status"');
  expect(markup).toContain('cold email');
  expect(markup).not.toContain('Token proof');
});

test('renders routing, proof, timestamp citations and both disagreement shapes', () => {
  const markup = renderToStaticMarkup(<SearchResults result={response} />);
  for (const content of [
    'Searched all brains.',
    'Contributing brains',
    'Cold email',
    '20,000',
    '4,000',
    'These notes use 19,600 fewer tokens than the full library.',
    'Token details',
    '19,600 saved (98%)',
    '3,600 saved (90%)',
    'Use a detailed subject line.',
    'Sample sales call',
    '0:02–0:09',
    'Flag outside-brain',
  ]) {
    expect(markup).toContain(content);
  }
});

test('renders an explained empty state, a zero denominator and a signed increase', () => {
  const empty = renderToStaticMarkup(
    <SearchResults
      result={{
        ...response,
        notes: [],
        empty_reason: 'No nearby notes.',
        proof: {
          ...response.proof,
          tokens_returned: 0,
          contributing_brains_baseline: {
            tokens: 0,
            tokens_saved: 0,
            percent_saved: null,
          },
        },
      }}
    />,
  );
  expect(empty).toContain('No nearby notes.');
  expect(empty).toContain('Percentage unavailable');
  const increase = renderToStaticMarkup(
    <SearchResults
      result={{
        ...response,
        proof: {
          ...response.proof,
          contributing_brains_baseline: {
            tokens: 200,
            tokens_saved: -200,
            percent_saved: -100,
          },
        },
      }}
    />,
  );
  expect(increase).toContain('200 more (100%)');
});

test('limits queries and the actual streamed body', async () => {
  const request = (body: string) =>
    new Request('http://127.0.0.1/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
  await expect(
    readSearchQuery(request(JSON.stringify({ query: ' a ' }))),
  ).resolves.toBe('a');
  await expect(
    readSearchQuery(request(JSON.stringify({ query: 'a'.repeat(501) }))),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    readSearchQuery(request(JSON.stringify({ query: 'a'.repeat(4100) }))),
  ).rejects.toMatchObject({ status: 413 });
  await expect(readSearchQuery(request(' '))).rejects.toMatchObject({
    status: 400,
  });
});

test('rejects a stalled chunked body after five seconds and cancels the stream', async () => {
  vi.useFakeTimers();
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      stream = controller;
      controller.enqueue(new TextEncoder().encode('{"query":"'));
    },
    cancel,
  });
  try {
    const request = new Request('http://127.0.0.1/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      duplex: 'half',
    } as RequestInit & { duplex: 'half' });
    const outcome = readSearchQuery(request).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(4999);
    expect(cancel).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    if (!cancel.mock.calls.length) stream.close();
    await expect(outcome).resolves.toMatchObject({
      status: 408,
      message: 'The search request took too long to read.',
    });
    expect(cancel).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

test('admits thirty demo requests per minute across callers', () => {
  let now = 10;
  const charge = createSearchLimiter(() => now);
  expect(Array.from({ length: 30 }, charge)).toEqual(Array(30).fill(0));
  expect(charge()).toBe(60);
  now += 59_001;
  expect(charge()).toBe(1);
  now += 999;
  expect(charge()).toBe(0);
});

test('the tour follows a real result back to its imported source', () => {
  const file = {
    id: citation.source_id,
    label: citation.source_label,
    imported: '2026-12-27',
    count: 1,
  };
  expect(chooseExample(response, [])).toBeNull();
  expect(chooseExample({ ...response, notes: [] }, [file])).toBeNull();
  expect(chooseExample(response, [file])).toEqual({
    file,
    answer: response.notes[0],
  });
});

test('browse by size with a fixed scale and a separate Inbox', () => {
  const brains = Array.from({ length: 13 }, (_, i) => ({
    id: 'id' + i,
    name: 'Group ' + i,
    searchable_note_count: i,
  }));
  brains.push({ id: 'inbox', name: 'Inbox', searchable_note_count: 123 });
  const html = renderToStaticMarkup(<BrainBrowser brains={brains} />);
  expect(html.match(/<li>/g)).toHaveLength(12);
  expect(html).toContain('Show all');
  expect(html).not.toContain('Group 0<');
  expect(html.indexOf('Group 12')).toBeLessThan(html.indexOf('Group 1<'));
  expect(html).toContain('width:50%');
  expect(html).toContain('/?brain=id12');
  expect(html.indexOf('Unsorted notes')).toBeGreaterThan(
    html.indexOf('Show all'),
  );
});
