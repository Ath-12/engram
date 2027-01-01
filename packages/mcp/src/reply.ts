import type {
  ReadOnlySearchResult,
  SearchResult,
} from '../../core/src/index.ts';
import { countTokens } from '../../core/src/tokenizer.ts';

type Found = (SearchResult | ReadOnlySearchResult)['notes'][number];
type Reference = Found['source_references'][number];
type Brain = { name: string } | null;

export interface ReplyInput {
  brain: Brain;
  notes: (Pick<
    Found,
    'id' | 'text' | 'source_references' | 'open_contradictions'
  > & { needs?: number[] })[];
  needs?: { brain: Brain }[];
  empty_reason?: string;
  proof: { whole_library_baseline: { tokens: number } };
}

// Notes and names are data. Without line breaks they cannot start a line, and
// only the reply itself starts lines.
const oneLine = (text: string) => text.replace(/[\s\p{Cc}]+/gu, ' ').trim();
// For a name inside a line. It cannot close its own quotes.
const quoted = (text: string) => `"${oneLine(text).replaceAll('"', "'")}"`;
const short = (id: string) => id.slice(0, 8);
const inBrain = (brain: Brain) => (brain ? ` in ${quoted(brain.name)}` : '');
const closest = (count: number) =>
  `${count} closest ${count === 1 ? 'note' : 'notes'}`;

function clock(ms: number) {
  const seconds = Math.floor(ms / 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return hours
    ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}`
    : `${minutes}:${pad(seconds % 60)}`;
}

function placesOf({ locator }: Reference) {
  const { heading, start_ms, end_ms, manual_locator } = locator;
  const time =
    start_ms === undefined
      ? undefined
      : end_ms === undefined
        ? clock(start_ms)
        : `${clock(start_ms)}-${clock(end_ms)}`;
  return { names: [heading, manual_locator].filter((name) => !!name), time };
}

// The sources of a note on one line. A chunk is the smallest part that
// read_source_passage can choose, so only several chunks need an ID.
function sourcesInLine(chunks: Reference[]) {
  return chunks
    .map((chunk) => {
      const { names, time } = placesOf(chunk);
      return [
        quoted(chunk.source_label),
        ...names.map((name) => quoted(name!)),
        ...(time ? [time] : []),
        ...(chunks.length > 1 ? [`chunk ${short(chunk.chunk_id)}`] : []),
      ].join(', ');
    })
    .join('; ');
}

const chunksOf = (references: Reference[]) => [
  ...new Map(references.map((ref) => [ref.chunk_id, ref])).values(),
];

function noteLines({
  id,
  text,
  source_references,
  open_contradictions,
  needs,
}: ReplyInput['notes'][number]) {
  const chunks = chunksOf(source_references);
  return [
    `- ${short(id)} ${needs ? `(${needs.join()}) ` : ''}${oneLine(text)}`,
    ...(chunks.length > 1 ? [`  sources: ${sourcesInLine(chunks)}`] : []),
    ...open_contradictions.map(({ other_claim: other }) =>
      other
        ? `  contradicts ${short(other.id)} in ${sourcesInLine(chunksOf(other.source_references))}: ${oneLine(other.text)}`
        : '  contradicts a note outside the chosen brain',
    ),
  ];
}

// Each file is named once, with its notes under it. A note with several
// sources stands under its first one.
function fileLines(notes: ReplyInput['notes']) {
  const files = new Map<
    string,
    { label: string; places: Map<string, string[]> }
  >();
  for (const note of notes) {
    const [first] = note.source_references;
    const { names, time } = placesOf(first);
    const place = [
      ...names.map((name) => oneLine(name!)),
      ...(time ? [time] : []),
    ]
      .filter(Boolean)
      .join(', ');
    const file = files.get(first.source_id) ?? {
      label: first.source_label,
      // Notes without a place come first, so none seems to be under a heading.
      places: new Map([['', []]]),
    };
    files.set(first.source_id, file);
    file.places.set(place, [
      ...(file.places.get(place) ?? []),
      ...noteLines(note),
    ]);
  }
  return [...files.values()].flatMap(({ label, places }) => [
    `# ${oneLine(label)}`,
    ...[...places].flatMap(([place, lines]) => [
      ...(place ? [`## ${place}`] : []),
      ...lines,
    ]),
  ]);
}

/** Writes a search result as one short text and counts its own tokens. */
export function searchReply({
  brain,
  notes,
  needs,
  empty_reason,
  proof,
}: ReplyInput) {
  const library = proof.whole_library_baseline.tokens;
  const rest = [
    ...(needs
      ? [
          needs
            .map(({ brain }, index) => {
              const count = notes.filter(({ needs }) =>
                needs?.includes(index + 1),
              ).length;
              return `Need ${index + 1}: ${count ? closest(count) : 'nothing found'}${inBrain(brain)}.`;
            })
            .join(' '),
        ]
      : notes.length
        ? []
        : [`Nothing found. ${oneLine(empty_reason ?? '')}`.trim()]),
    ...fileLines(notes),
    notes.length
      ? 'These are the closest notes and may not contain the answer. If they do not, say so.'
      : 'There is no note to answer from. Say so.',
  ].join('\n');
  const build = (tokens: number) =>
    `${closest(notes.length)}${inBrain(brain)}, ${tokens} tokens. Whole library: ${library} tokens.\n${rest}`;
  // The reply contains its own count. A longer number only ever adds tokens,
  // so counting again settles after a few rounds.
  for (let tokens = 0; ;) {
    const text = build(tokens);
    const counted = countTokens(text);
    if (counted === tokens) return text;
    tokens = counted;
  }
}
