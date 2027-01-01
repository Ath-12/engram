// The searches that need no model except the local embedding model.
import { createLocalEmbedder } from '../../packages/core/src/embed.node.ts';
import {
  EmbeddingLengthError,
  type Embedder,
} from '../../packages/core/src/embed.ts';
import { rerankCandidates } from '../../packages/core/src/search.ts';
import { countTokens } from '../../packages/core/src/tokenizer.ts';
import type { LibraryFile } from './library.ts';
import type { SavedNote } from './notes.ts';
import { passageAround, type Span } from '../../packages/core/src/passage.ts';

export const cutoff = 0.3;
export const passageTokens = 180;
export const openTokens = 300;

interface Item {
  id: string;
  text: string;
  vector: number[];
}
export type NoteItem = Item & { note: SavedNote };
export type PassageItem = Item & { file: string; start: number; end: number };
export type Ranked<T> = T & { similarity: number; rerank_score: number };
export interface Link {
  from: string;
  to: string;
  type: string;
  evidence: string;
}

const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });

// Cuts the production chunks at line and sentence ends, so that the embedding
// model can read each passage completely.
export function cutPassages(file: LibraryFile): Span[] {
  const bytes = Buffer.from(file.text);
  const offset = (byte: number) => bytes.subarray(0, byte).toString().length;
  const size = (start: number, end: number) =>
    countTokens(file.text.slice(start, end));
  const spans: Span[] = [];
  let heading: Span | undefined;
  for (const { locator } of file.source.chunks) {
    let start = offset(locator.startByte);
    const end = offset(locator.endByte);
    const body = file.text.slice(start, end);
    // A heading without text joins the section below it.
    if (/^\s*(?:#{1,6} .*\s*)+$/u.test(body)) {
      heading = { start: heading?.start ?? start, end };
      continue;
    }
    if (heading && size(heading.start, heading.end) < 60) start = heading.start;
    heading = undefined;
    const units: Span[] = [];
    for (const line of file.text
      .slice(start, end)
      .matchAll(/[^\n]*\n|[^\n]+$/gu)) {
      const from = start + line.index;
      if (size(from, from + line[0].length) <= passageTokens)
        units.push({ start: from, end: from + line[0].length });
      else
        for (const part of sentences.segment(line[0]))
          units.push({
            start: from + part.index,
            end: from + part.index + part.segment.length,
          });
    }
    let open: Span | undefined;
    for (const unit of units) {
      if (open && size(open.start, unit.end) <= passageTokens)
        open.end = unit.end;
      else {
        open = { ...unit };
        spans.push(open);
      }
    }
  }
  return spans.filter(({ start, end }) =>
    /[\p{L}\p{N}]/u.test(file.text.slice(start, end)),
  );
}

export async function prepareSearch(
  files: LibraryFile[],
  notes: SavedNote[],
  embed: Embedder = createLocalEmbedder(),
) {
  const started = performance.now();
  const noteItems: NoteItem[] = [];
  for (const note of notes)
    noteItems.push({
      id: note.id,
      text: note.text,
      note,
      vector: await embed(note.text),
    });
  const notesMs = performance.now() - started;
  const passages: PassageItem[] = [];
  const addPassage = async (file: LibraryFile, { start, end }: Span) => {
    const text = file.text.slice(start, end).trim();
    if (!text) return;
    try {
      const vector = await embed(text);
      const id = `${file.id}@${String(start).padStart(6, '0')}`;
      passages.push({ id, text, vector, file: file.id, start, end });
    } catch (error) {
      if (!(error instanceof EmbeddingLengthError)) throw error;
      // Tables and links need more word pieces than tokens. Halve at a space.
      const middle = Math.floor((start + end) / 2);
      const space = file.text.slice(middle, end).search(/\s/u);
      const cut =
        space > 0 && middle + space < end - 1 ? middle + space : middle;
      await addPassage(file, { start, end: cut });
      await addPassage(file, { start: cut, end });
    }
  };
  for (const file of files)
    for (const span of cutPassages(file)) await addPassage(file, span);
  const passagesMs = performance.now() - started - notesMs;

  const rank = <T extends Item>(
    query: string,
    vector: number[],
    items: T[],
    k: number,
  ): Ranked<T>[] =>
    rerankCandidates(
      query,
      items.flatMap((item) => {
        const similarity = item.vector.reduce(
          (sum, value, i) => sum + value * vector[i],
          0,
        );
        return similarity > cutoff ? [{ ...item, similarity }] : [];
      }),
      k,
    );

  const labels = new Map(files.map((file) => [file.id, file]));
  return {
    noteItems,
    passages,
    notesMs,
    passagesMs,
    embed,
    rankNotes: (query: string, vector: number[], k: number) =>
      rank(query, vector, noteItems, k),
    rankPassages: (query: string, vector: number[], k: number) =>
      rank(query, vector, passages, k),
    // The original text around the quotes of the best two notes that come
    // from different places.
    open(notes: NoteItem[]) {
      const opened: (Span & { file: string; text: string })[] = [];
      for (const { note } of notes) {
        if (opened.length === 2) break;
        const file = labels.get(note.file)!;
        const bytes = Buffer.from(file.text);
        const quote = {
          start: bytes.subarray(0, note.startByte).toString().length,
          end: bytes.subarray(0, note.endByte).toString().length,
        };
        const inside = opened.some(
          ({ file: id, start, end }) =>
            id === file.id && quote.start < end && quote.end > start,
        );
        if (inside) continue;
        const span = passageAround(file.text, quote, openTokens);
        opened.push({
          ...span,
          file: file.id,
          text: file.text.slice(span.start, span.end).trim(),
        });
      }
      return opened;
    },
  };
}

// Follows links one step from the best notes, in rank order.
const linkOrder = ['replaces', 'because_of', 'depends_on', 'same_subject'];
export function linkedNotes(notes: NoteItem[], all: NoteItem[], links: Link[]) {
  const byId = new Map(all.map((item) => [item.id, item]));
  const seen = new Set(notes.map(({ id }) => id));
  const found: { item: NoteItem; relation: string }[] = [];
  for (const [index, { id }] of notes.entries())
    for (const type of linkOrder)
      for (const link of links) {
        if (link.type !== type || found.length === 5) continue;
        const other =
          link.from === id ? link.to : link.to === id ? link.from : undefined;
        if (!other || seen.has(other) || !byId.has(other)) continue;
        seen.add(other);
        const words = type.replace('_', ' ');
        found.push({
          item: byId.get(other)!,
          relation:
            type === 'same_subject'
              ? `same subject as note ${index + 1}`
              : link.from === id
                ? `note ${index + 1} ${words} this`
                : `this ${words} note ${index + 1}`,
        });
      }
  return found;
}
