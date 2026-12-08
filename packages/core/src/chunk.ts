import { createHash } from 'node:crypto';
import { countTokens } from './tokenizer.ts';

const targetTokens = 600;
const maxTokens = 800;
const maxOverlapTokens = 80;
const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });
const clock = '(?:(?:\\d{1,2}):[0-5]\\d|\\d{1,2}):[0-5]\\d(?:[.,]\\d{1,3})?';
const timestampMarker = new RegExp(
  '^(?:\\[(' +
    clock +
    ')\\](?:\\([^)]*\\))?|(' +
    clock +
    ')(?=$|[ \\t–—-]|:(?!\\d)))',
  'u',
);

export type SourceFormat = 'markdown' | 'text';

interface TimestampRange {
  startMs: number;
  endMs: number;
}

export interface PassageLocator {
  startByte: number;
  endByte: number;
  heading?: string;
  timestamp?: TimestampRange;
}

export interface SourceChunk {
  text: string;
  ordinal: number;
  tokenCount: number;
  overlapTokens: number;
  fingerprintSha256: string;
  locator: PassageLocator;
}

interface PassageStart {
  start: number;
  section: number;
  heading?: string;
  timestamp?: TimestampRange;
}

interface Passage extends PassageStart {
  end: number;
}

interface ChunkSpan extends Passage {
  overlapTokens: number;
}

function timestampToMs(clockText: string): number {
  const [whole, fraction = ''] = clockText.split(/[.,]/u);
  const seconds = whole
    .split(':')
    .reduce((sum, part) => sum * 60 + Number(part), 0);
  return seconds * 1000 + Number(fraction.padEnd(3, '0'));
}

function parseTimestamp(line: string): TimestampRange | undefined {
  const trimmed = line.trimStart();
  const first = timestampMarker.exec(trimmed);
  if (!first) return undefined;

  const startMs = timestampToMs(first[1] ?? first[2]);
  const remainder = trimmed.slice(first[0].length);
  const rangeSeparator = /^[ \t]*(?:-->|[-–—])[ \t]*/u.exec(remainder);
  const second =
    rangeSeparator &&
    timestampMarker.exec(remainder.slice(rangeSeparator[0].length));
  const endMs = second ? timestampToMs(second[1] ?? second[2]) : startMs;
  return { startMs, endMs: Math.max(startMs, endMs) };
}

function findPassages(text: string, format: SourceFormat): Passage[] {
  let context: PassageStart = { start: 0, section: 0 };
  const starts = [context];
  let paragraphStart: number | undefined;
  let fence: string | undefined;

  for (const match of text.matchAll(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/gu)) {
    const start = match.index;
    const line = match[0].replace(/[\r\n]+$/u, '');
    if (format === 'markdown') {
      const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/u.exec(line);
      if (fence) {
        if (
          marker &&
          marker[1][0] === fence[0] &&
          marker[1].length >= fence.length &&
          marker[2].trim() === ''
        ) {
          fence = undefined;
          starts.push({ ...context, start: start + match[0].length });
        }
        continue;
      }
      if (marker && (marker[1][0] === '~' || !marker[2].includes('\x60'))) {
        starts.push({ ...context, start });
        fence = marker[1];
        paragraphStart = undefined;
        continue;
      }

      const atx = /^ {0,3}#{1,6}(?:[ \t]+(.*)|$)/u.exec(line);
      const setextStart = /^ {0,3}(?:=+|-+)[ \t]*$/u.test(line)
        ? paragraphStart
        : undefined;
      if (atx || setextStart !== undefined) {
        const headingStart = setextStart ?? start;
        const headingText = atx
          ? (atx[1] ?? '').replace(/(?:^|[ \t])#+[ \t]*$/u, '')
          : text.slice(headingStart, start).replace(/\s+/gu, ' ');
        context = {
          start: headingStart,
          section: headingStart,
          heading: headingText.trim(),
        };
        starts.push(context);
        paragraphStart = undefined;
        continue;
      }
      if (
        /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/u.test(
          line,
        )
      ) {
        paragraphStart = undefined;
        starts.push({ ...context, start: start + match[0].length });
        continue;
      }
    }

    const timestamp = parseTimestamp(line);
    if (timestamp) {
      context = { ...context, start, timestamp };
      starts.push(context);
      paragraphStart = undefined;
    } else if (line.trim() === '') {
      starts.push({ ...context, start: start + match[0].length });
      paragraphStart = undefined;
    } else if (
      !/^(?: {4}|\t| {0,3}(?:>|[-+*][ \t]|\d+[.)][ \t]))/u.test(line)
    ) {
      paragraphStart ??= start;
    } else {
      paragraphStart = undefined;
    }
  }

  return starts
    .map((passage, index) => ({
      ...passage,
      end: starts[index + 1]?.start ?? text.length,
    }))
    .filter(({ start, end }) => start < end);
}

function findTokenBoundary(
  text: string,
  start: number,
  end: number,
  budget: number,
  direction: 'forward' | 'backward',
): number {
  const forward = direction === 'forward';
  const width = end - start;
  const nearBudget = budget - Math.min(8, Math.floor(budget / 10));
  const boundary = (distance: number) => {
    const index = forward ? start + distance : end - distance;
    const codeUnit = text.charCodeAt(index);
    // Keep surrogate pairs and CRLF sequences together.
    const insidePair = codeUnit >= 0xdc00 && codeUnit <= 0xdfff;
    const insideCrLf = text[index - 1] === '\r' && text[index] === '\n';
    return insidePair || insideCrLf ? index + (forward ? 1 : -1) : index;
  };
  const countAt = (distance: number) => {
    const index = boundary(distance);
    return countTokens(
      forward ? text.slice(start, index) : text.slice(index, end),
    );
  };

  // Probe a bounded window first. A long unbroken sentence can require many chunks.
  let accepted = 0;
  let probe = Math.min(width, budget);
  let tokens = countAt(probe);
  while (tokens <= budget) {
    accepted = probe;
    if (probe === width || tokens >= nearBudget) return boundary(probe);
    const estimated = Math.floor((probe * budget) / Math.max(tokens, 1));
    probe = Math.min(width, probe * 4, Math.max(probe + 1, estimated));
    tokens = countAt(probe);
  }
  while (probe - accepted > 1) {
    const middle = Math.floor((accepted + probe) / 2);
    const middleTokens = countAt(middle);
    if (middleTokens >= nearBudget && middleTokens <= budget)
      return boundary(middle);
    if (middleTokens < budget) accepted = middle;
    else probe = middle;
  }
  // Token counts can change when a substring ends within a token. Always return a checked probe.
  return boundary(accepted);
}

function splitPassage(
  text: string,
  passage: Passage,
  passageTokenCount: number,
): ChunkSpan[] {
  const chunks: ChunkSpan[] = [];
  let pending: ChunkSpan | undefined;
  for (const sentence of sentences.segment(
    text.slice(passage.start, passage.end),
  )) {
    const start = passage.start + sentence.index;
    const end = start + sentence.segment.length;
    if (
      pending &&
      countTokens(text.slice(pending.start, end)) <= targetTokens
    ) {
      pending.end = end;
      continue;
    }
    if (pending) chunks.push(pending);
    pending = undefined;

    const sentenceTokenCount =
      sentence.segment.length === passage.end - passage.start
        ? passageTokenCount
        : countTokens(sentence.segment);
    if (sentenceTokenCount <= maxTokens) {
      pending = { ...passage, start, end, overlapTokens: 0 };
      continue;
    }

    let consumed = start;
    let contextStart = start;
    while (consumed < end) {
      let cut = findTokenBoundary(
        text,
        contextStart,
        end,
        targetTokens,
        'forward',
      );
      if (cut <= consumed) {
        contextStart = consumed;
        cut = findTokenBoundary(text, consumed, end, targetTokens, 'forward');
      }
      if (cut < end && !/\s/u.test(text[cut]) && !/\s/u.test(text[cut - 1])) {
        const nearCut = Math.max(consumed, cut - 80);
        const whitespace = /\s+\S*$/u.exec(text.slice(nearCut, cut));
        let wordBoundary = whitespace ? nearCut + whitespace.index : consumed;
        if (text[wordBoundary - 1] === '\r' && text[wordBoundary] === '\n') {
          wordBoundary--;
        }
        if (
          wordBoundary > consumed &&
          countTokens(text.slice(contextStart, wordBoundary)) <= targetTokens
        ) {
          cut = wordBoundary;
        }
      }

      const overlapTokens = countTokens(text.slice(contextStart, consumed));
      chunks.push({ ...passage, start: contextStart, end: cut, overlapTokens });
      if (cut < end) {
        contextStart = findTokenBoundary(
          text,
          consumed,
          cut,
          maxOverlapTokens,
          'backward',
        );
      }
      consumed = cut;
    }
  }
  if (pending) chunks.push(pending);
  return chunks;
}

function byteOffsets(
  text: string,
  span: ChunkSpan,
  previousEnd: number,
  previousEndByte: number,
): Pick<PassageLocator, 'startByte' | 'endByte'> {
  const endByte =
    previousEndByte + Buffer.byteLength(text.slice(previousEnd, span.end));
  return {
    startByte: endByte - Buffer.byteLength(text.slice(span.start, span.end)),
    endByte,
  };
}

export function chunkSourceText(
  text: string,
  format: SourceFormat,
  bomBytes: number,
  originalTokenCount: number,
): SourceChunk[] {
  if (text.trim() === '') return [];

  const spans: ChunkSpan[] = [];
  let pending: ChunkSpan | undefined;
  const countRange = (start: number, end: number) =>
    start === 0 && end === text.length
      ? originalTokenCount
      : countTokens(text.slice(start, end));
  for (const passage of findPassages(text, format)) {
    if (
      pending &&
      pending.section === passage.section &&
      countRange(pending.start, passage.end) <= targetTokens
    ) {
      pending.end = passage.end;
      if (passage.timestamp) {
        pending.timestamp = pending.timestamp
          ? {
              startMs: Math.min(
                pending.timestamp.startMs,
                passage.timestamp.startMs,
              ),
              endMs: Math.max(pending.timestamp.endMs, passage.timestamp.endMs),
            }
          : passage.timestamp;
      }
      continue;
    }
    if (pending) spans.push(pending);
    pending = undefined;

    const passageTokenCount = countRange(passage.start, passage.end);
    if (passageTokenCount <= maxTokens) {
      pending = { ...passage, overlapTokens: 0 };
    } else {
      for (const span of splitPassage(text, passage, passageTokenCount))
        spans.push(span);
    }
  }
  if (pending) spans.push(pending);

  let previousEnd = 0;
  let previousEndByte = bomBytes;
  return spans.map((span, ordinal) => {
    const chunkText = text.slice(span.start, span.end);
    const offsets = byteOffsets(text, span, previousEnd, previousEndByte);
    previousEnd = span.end;
    previousEndByte = offsets.endByte;
    return {
      text: chunkText,
      ordinal,
      tokenCount: countRange(span.start, span.end),
      overlapTokens: span.overlapTokens,
      fingerprintSha256: createHash('sha256').update(chunkText).digest('hex'),
      locator: { ...offsets, heading: span.heading, timestamp: span.timestamp },
    };
  });
}
