import { describe, expect, test } from 'vitest';
import {
  distilChunk,
  LlmProviderError,
  type DistillationInput,
  type GenerateRequest,
  type LlmProvider,
} from './index.ts';

const offset = 132;

function makeChunk(text: string): DistillationInput {
  return {
    text,
    sourceId: 'source-fixture',
    sourceLabel: 'Fixture',
    chunkId: 'chunk-fixture',
    ordinal: 0,
    locator: {
      startByte: offset,
      endByte: offset + Buffer.byteLength(text),
    },
  };
}

function answerOnce(answer: unknown): LlmProvider {
  return {
    async generate<T>(request: GenerateRequest<T>) {
      try {
        return {
          value: request.validate(answer),
          provider: 'fake',
          model: 'fixture',
        };
      } catch {
        throw new LlmProviderError('providers_exhausted', 'Rejected.', true);
      }
    },
  };
}

async function matchQuote(source: string, supportingQuote: string) {
  const result = await distilChunk(
    makeChunk(source),
    answerOnce([{ text: 'A synthetic claim.', supportingQuote }]),
  );
  const note = result.notes.at(0);
  if (!note) return result.review?.droppedNotes[0].reason;
  const { startByte, endByte } = note.citation.locator;
  // The byte range must select the saved quote from the original bytes.
  expect(
    Buffer.from(source)
      .subarray(startByte - offset, endByte - offset)
      .toString('utf8'),
  ).toBe(note.supportingQuote);
  return { quote: note.supportingQuote };
}

describe('saves the original source text when a quote differs only in form', () => {
  test.each([
    [
      'curly apostrophe in the source',
      'Note: Don’t send it twice. End.',
      "Don't send it twice.",
      'Don’t send it twice.',
    ],
    [
      'curly apostrophe in the quote',
      "Note: Don't send it twice. End.",
      'Don’t send it twice.',
      "Don't send it twice.",
    ],
    [
      'curly double quotes',
      'Ask “what changed?” before replying.',
      'Ask "what changed?" before replying.',
      'Ask “what changed?” before replying.',
    ],
    [
      'low and high quotes',
      'Write „draft‟ on it.',
      'Write "draft" on it.',
      'Write „draft‟ on it.',
    ],
    [
      'non-breaking hyphen',
      'Use a follow‑up email.',
      'Use a follow-up email.',
      'Use a follow‑up email.',
    ],
    [
      'Unicode hyphen',
      'Use a follow‐up email.',
      'Use a follow-up email.',
      'Use a follow‐up email.',
    ],
    [
      'en dash range',
      'Wait 5–10 days first.',
      'Wait 5-10 days first.',
      'Wait 5–10 days first.',
    ],
    [
      'em dash',
      'Call first — then write.',
      'Call first - then write.',
      'Call first — then write.',
    ],
    [
      'minus sign',
      'Store it at −5 °C overnight.',
      'Store it at -5 °C overnight.',
      'Store it at −5 °C overnight.',
    ],
    [
      'soft hyphen',
      'Check the docu\u00admentation first.',
      'Check the documentation first.',
      'Check the docu\u00admentation first.',
    ],
    [
      'non-breaking spaces',
      'Wait 5\u00a0days,\u202fthen call.',
      'Wait 5 days, then call.',
      'Wait 5\u00a0days,\u202fthen call.',
    ],
    [
      'decomposed source',
      'Visit the cafe\u0301 before noon.',
      'Visit the café before noon.',
      'Visit the cafe\u0301 before noon.',
    ],
    [
      'decomposed quote',
      'Visit the café before noon.',
      'Visit the cafe\u0301 before noon.',
      'Visit the café before noon.',
    ],
    [
      'decomposed Hangul',
      '먼저 ' + '한글'.normalize('NFD') + ' 확인.',
      '먼저 한글 확인.',
      '먼저 ' + '한글'.normalize('NFD') + ' 확인.',
    ],
    [
      'capital added to a mid-sentence quote',
      'In short, keep the subject line short.',
      'Keep the subject line short.',
      'keep the subject line short.',
    ],
    [
      'capital removed',
      'KEEP the Subject line short.',
      'keep the subject line short.',
      'KEEP the Subject line short.',
    ],
    [
      'several differences together',
      'Rule: Don’t\u00a0use a follow‑up\r\n at the cafe\u0301.',
      "don't use a follow-up at the CAFÉ.",
      'Don’t\u00a0use a follow‑up\r\n at the cafe\u0301.',
    ],
  ])('%s', async (_name, source, quote, original) => {
    await expect(matchQuote(source, quote)).resolves.toEqual({
      quote: original,
    });
  });
});

describe('keeps exact byte ranges around multi-byte text', () => {
  test.each([
    [
      'Hindi before and inside',
      'पहले पढ़ें। ग्राहक को ‘कल’ फ़ोन करें। धन्यवाद।',
      "ग्राहक को 'कल' फ़ोन करें।",
      'ग्राहक को ‘कल’ फ़ोन करें।',
    ],
    [
      'Hindi nukta in either form',
      '🎙️ ' + 'फ़ोन करें।'.normalize('NFD') + ' ठीक।',
      'फ\u093cोन करें।',
      'फ\u093cोन करें।',
    ],
    [
      'emoji sequences',
      '👩🏽‍💻🇮🇳 Intro. Don’t ship 👨‍👩‍👧 on Friday 🚀. End 🎉',
      "don't ship 👨‍👩‍👧 on friday 🚀.",
      'Don’t ship 👨‍👩‍👧 on Friday 🚀.',
    ],
    [
      'letters that grow when lowercased',
      'İİİ 🎉 Don’t wait. End.',
      "Don't wait.",
      'Don’t wait.',
    ],
  ])('%s', async (_name, source, quote, original) => {
    await expect(matchQuote(source, quote)).resolves.toEqual({
      quote: original,
    });
  });
});

describe('still rejects a quote with different content', () => {
  test.each([
    ['changed word', 'Send the recap today.', 'Send the report today.'],
    ['missing word', 'Send the short recap today.', 'Send the recap today.'],
    ['added word', 'Send the recap today.', 'Send the full recap today.'],
    ['changed number', 'Wait 5–10 days.', 'Wait 5-12 days.'],
    ['superscript number', 'Use 10² samples.', 'Use 102 samples.'],
    ['fraction', 'Add 1½ cups.', 'Add 11/2 cups.'],
    ['added negation', 'You can reply twice.', "You can't reply twice."],
    ['removed negation', 'You can’t reply twice.', 'You can reply twice.'],
    ['lost apostrophe', 'We’re ready today.', 'Were ready today.'],
    ['changed unit', 'Wait 5 days.', 'Wait 5 weeks.'],
    ['milli and mega', 'It draws 5 mW at rest.', 'It draws 5 MW at rest.'],
    ['attached unit', 'It draws 5mW at rest.', 'It draws 5MW at rest.'],
    ['unit without a number', 'Report it in mW only.', 'Report it in MW only.'],
    ['bits and bytes', 'The cap is 10 MB/s now.', 'The cap is 10 Mb/s now.'],
    ['bit rate', 'It sends 300 bps.', 'It sends 300 Bps.'],
    ['single-letter unit', 'The gap is 5 m wide.', 'The gap is 5 M wide.'],
    ['molar and metre', 'Use 5 nM of it.', 'Use 5 nm of it.'],
    ['changed punctuation', 'Send it today.', 'Send it today!'],
    ['feet and inches', 'Leave 5" of space.', "Leave 5' of space."],
    ['missing accent', 'Update your résumé now.', 'Update your resume now.'],
    ['Hindi vowel sign', 'यह कि सही है।', 'यह की सही है।'],
    ['joined words', 'Use every day plans.', 'Use everyday plans.'],
  ])('%s', async (_name, source, quote) => {
    await expect(matchQuote(source, quote)).resolves.toBe('quote_not_found');
  });

  test.each([
    ['number', 'The fee is 500 dollars.', 'The fee is 50'],
    ['decimal', 'The fee is 1.5 dollars.', 'The fee is 1'],
    ['leading digits', 'The fee is 1.5 dollars.', '5 dollars.'],
    ['attached unit', 'The dose is 5mg daily.', 'The dose is 5'],
    ['percentage', 'The fee is 5% today.', 'The fee is 5'],
    ['negative sign', 'Store it at −5 degrees.', '5 degrees.'],
    ['currency', 'It costs $5 per seat.', '5 per seat.'],
    ['range', 'Wait 5–10 days.', 'Wait 5'],
    ['negation prefix', 'It was unable to connect.', 'able to connect.'],
    ['hyphenated negation', 'Fees are non‑refundable.', 'refundable.'],
    ['contracted negation', 'You can’t reply.', 'You can'],
  ])('a quote that cuts through a %s', async (_name, source, quote) => {
    await expect(matchQuote(source, quote)).resolves.toBe('quote_not_found');
  });

  test('allows a quote that starts after a dash between words', async () => {
    await expect(
      matchQuote('Call first—then write.', 'then write.'),
    ).resolves.toEqual({ quote: 'then write.' });
  });

  test('allows a quote that starts right after a transcript timestamp', async () => {
    await expect(
      matchQuote('1:02:03Welcome in.\n0:07Keep it short.', 'Keep it short.'),
    ).resolves.toEqual({ quote: 'Keep it short.' });
  });

  test('allows a quote from text without spaces between words', async () => {
    await expect(
      matchQuote('請先確認日期然後回覆。', '確認日期'),
    ).resolves.toEqual({ quote: '確認日期' });
  });
});

describe('rejects a quote that matches two places', () => {
  test.each([
    ['apostrophes', "Don't wait. Don’t wait.", "Don't wait."],
    ['case', 'Follow up once. FOLLOW UP ONCE.', 'Follow up once.'],
    ['hyphens', 'A follow-up. A follow‑up.', 'A follow-up.'],
    ['Unicode forms', 'Le café. Le cafe\u0301.', 'Le café.'],
    ['overlaps', 'Go go GO', 'go go'],
  ])('%s', async (_name, source, quote) => {
    await expect(matchQuote(source, quote)).resolves.toBe('ambiguous_quote');
  });
});
