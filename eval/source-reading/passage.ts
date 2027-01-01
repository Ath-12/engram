import { countTokens } from '../../packages/core/src/tokenizer.ts';

const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });
const timestampBlock = /^\[\d{1,3}:\d\d(?::\d\d)?\] /u;

export interface Span {
  start: number;
  end: number;
}

// Whole paragraphs, or whole timestamp blocks in a transcript.
export function textBlocks(text: string): Span[] {
  const blocks: Span[] = [];
  let open: Span | undefined;
  let fence = false;
  for (const match of text.matchAll(/[^\n]*(?:\n|$)/gu)) {
    const line = match[0];
    if (!line) continue;
    const end = match.index + line.length;
    const marker = /^ {0,3}(?:```|~~~)/u.test(line);
    const starts =
      !fence && (timestampBlock.test(line) || /^ {0,3}#{1,6}\s/u.test(line));
    if (!fence && !line.trim()) open = undefined;
    else if (open && !starts) open.end = end;
    else {
      open = { start: match.index, end };
      blocks.push(open);
    }
    if (marker) fence = !fence;
    if (!fence && /^ {0,3}#{1,6}\s/u.test(line)) open = undefined;
  }
  return blocks;
}

function splitSentences(text: string, { start, end }: Span): Span[] {
  return [...sentences.segment(text.slice(start, end))].map((part) => ({
    start: start + part.index,
    end: start + part.index + part.segment.length,
  }));
}

/** Returns the original text around a span, in whole blocks where they fit. */
export function passageAround(text: string, quote: Span, limit: number): Span {
  const size = (span: Span) =>
    countTokens(text.slice(span.start, span.end).trim());
  const grow = (units: Span[]): Span | undefined => {
    const touched = units.filter(
      (unit) => unit.start < quote.end && unit.end > quote.start,
    );
    if (!touched.length) return undefined;
    let first = units.indexOf(touched[0]);
    let last = units.indexOf(touched.at(-1)!);
    let span = { start: units[first].start, end: units[last].end };
    if (size(span) > limit) return undefined;
    // Take turns after and before, so the quote stays near the middle.
    let after = true;
    let before = true;
    while (after || before) {
      if (after) {
        const wider = { ...span, end: units[last + 1]?.end ?? -1 };
        if (wider.end > 0 && size(wider) <= limit) {
          span = wider;
          last++;
        } else after = false;
      }
      if (before) {
        const wider = { ...span, start: units[first - 1]?.start ?? -1 };
        if (wider.start >= 0 && size(wider) <= limit) {
          span = wider;
          first--;
        } else before = false;
      }
    }
    return span;
  };
  const blocks = textBlocks(text);
  const whole = grow(blocks);
  if (whole) return whole;
  const inside = grow(
    blocks
      .filter(({ start, end }) => start < quote.end && end > quote.start)
      .flatMap((block) => splitSentences(text, block)),
  );
  return inside ?? quote;
}
