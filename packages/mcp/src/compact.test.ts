import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import type { ReadOnlySearchResult } from '../../core/src/index.ts';
import { countTokens } from '../../core/src/tokenizer.ts';
import { compactSearch } from './compact.ts';
import { compactSearchOutput } from './schemas.ts';

type Note = ReadOnlySearchResult['notes'][number];
type Reference = Note['source_references'][number];

const reference = (
  label: string,
  locator: Partial<Reference['locator']> = {},
): Reference => ({
  source_id: randomUUID(),
  chunk_id: randomUUID(),
  source_label: label,
  locator: { ordinal: 3, start_byte: 100, end_byte: 250, ...locator },
});
const note = (text: string, overrides: Partial<Note> = {}): Note => ({
  id: randomUUID(),
  text,
  similarity: 0.71234,
  rerank_score: 0.65432,
  rank: 1,
  brain_id: randomUUID(),
  brain_name: 'Inbox',
  route_reason: 'Searched all brains.',
  source_references: [reference('prices.md')],
  open_contradictions: [],
  ...overrides,
});
const baseline = (tokens: number) => ({
  tokens,
  tokens_saved: tokens - 50,
  percent_saved: 90,
});
const automatic = (notes: Note[]): ReadOnlySearchResult => ({
  search_id: null,
  brain: null,
  route: { mode: 'automatic', reason: 'Searched all brains.' },
  notes,
  proof: {
    tokenizer: 'o200k_base',
    tokens_returned: 50,
    whole_library_baseline: baseline(90_000),
    contributing_brains_baseline: baseline(20_000),
  },
});

test('keeps the ID, text, label, heading and time of each note', () => {
  const plain = note('The hall costs 40 per hour.');
  const spoken = note('Doors open at nine.', {
    source_references: [
      reference('call.txt', { start_ms: 62_500, end_ms: 3_725_000 }),
    ],
  });
  const headed = note('Parking is free.', {
    source_references: [reference('venue.md', { heading: 'Arrival' })],
  });
  const reply = compactSearch(automatic([plain, spoken, headed]));
  expect(reply.notes).toEqual([
    { id: plain.id, text: plain.text, sources: [{ label: 'prices.md' }] },
    {
      id: spoken.id,
      text: spoken.text,
      sources: [{ label: 'call.txt', time: '1:02-1:02:05' }],
    },
    {
      id: headed.id,
      text: headed.text,
      sources: [{ label: 'venue.md', heading: 'Arrival' }],
    },
  ]);
  expect(compactSearchOutput.safeParse(reply).success).toBe(true);
});

test('gives a chunk ID for each of several sources and drops repeats', () => {
  const first = reference('a.md');
  const second = reference('b.md', { heading: 'Terms' });
  const repeat = {
    ...first,
    locator: { ...first.locator, start_byte: 300, end_byte: 320 },
  };
  const [merged] = compactSearch(
    automatic([
      note('Refunds take 5 days.', {
        source_references: [first, repeat, second],
      }),
    ]),
  ).notes;
  expect(merged.sources).toEqual([
    { label: 'a.md', chunk_id: first.chunk_id },
    { label: 'b.md', heading: 'Terms', chunk_id: second.chunk_id },
  ]);
  const [single] = compactSearch(
    automatic([note('Same chunk.', { source_references: [first, repeat] })]),
  ).notes;
  expect(single.sources).toEqual([{ label: 'a.md' }]);
});

test('shows the other claim of a contradiction, or that one exists', () => {
  const other = {
    id: randomUUID(),
    text: 'The hall costs 55 per hour.',
    source_references: [reference('new-prices.md')],
  };
  const reply = compactSearch(
    automatic([
      note('The hall costs 40 per hour.', {
        open_contradictions: [
          { id: randomUUID(), other_claim: other, rationale: 'Prices differ.' },
          { id: randomUUID() },
        ],
      }),
    ]),
  );
  expect(reply.notes[0].open_contradictions).toEqual([
    { id: other.id, text: other.text, sources: [{ label: 'new-prices.md' }] },
    { outside_search: true },
  ]);
  expect(compactSearchOutput.safeParse(reply).success).toBe(true);
});

test('keeps the locator of a hand-written note', () => {
  const [manual] = compactSearch(
    automatic([
      note('Windmill handoff goal is the calendar.', {
        source_references: [
          reference('Windmill handoff', { manual_locator: '1 January' }),
        ],
      }),
    ]),
  ).notes;
  expect(manual.sources).toEqual([
    { label: 'Windmill handoff', locator: '1 January' },
  ]);
});

test('names a chosen brain once and uses its baseline', () => {
  const result: ReadOnlySearchResult = {
    ...automatic([note('One.'), note('Two.')]),
    brain: {
      id: randomUUID(),
      name: 'Venues',
      summary: null,
      searchable_note_count: 2,
    },
    route: { mode: 'explicit', reason: 'You selected this brain explicitly.' },
    proof: {
      tokenizer: 'o200k_base',
      tokens_returned: 50,
      whole_library_baseline: baseline(90_000),
      searched_brain_baseline: baseline(7_000),
    },
  };
  const reply = compactSearch(result);
  expect(reply.brain).toBe('Venues');
  expect(JSON.stringify(reply).match(/Venues/gu)).toHaveLength(1);
  expect(JSON.stringify(reply)).not.toMatch(/Inbox|explicitly/u);
  expect(reply.proof).toEqual({
    tokens_returned: expect.any(Number),
    whole_library_tokens: 90_000,
    searched_brain_tokens: 7_000,
  });
});

test('keeps the reason for an empty result', () => {
  const reply = compactSearch({
    ...automatic([]),
    empty_reason: 'No note scored above the cutoff.',
  });
  expect(reply).toEqual({
    notes: [],
    empty_reason: 'No note scored above the cutoff.',
    proof: {
      tokens_returned: countTokens(JSON.stringify(reply)),
      whole_library_tokens: 90_000,
      contributing_brains_tokens: 20_000,
    },
  });
  expect(compactSearchOutput.safeParse(reply).success).toBe(true);
});

// The count contains itself, so check both sides of 999, where the number
// starts to need a second token.
test.each([0, 1, 5, 20, 24, 25, 26, 27, 28, 29, 30, 60])(
  'counts the whole reply with %i notes',
  (count) => {
    const reply = compactSearch(
      automatic(
        Array.from({ length: count }, (_, i) => note(`Fact number ${i}.`)),
      ),
    );
    expect(reply.proof.tokens_returned).toBe(
      countTokens(JSON.stringify(reply)),
    );
  },
);
