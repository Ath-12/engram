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

describe('treats a complete timestamp as a word boundary', () => {
  const keep = 'keep going with it';
  test.each([
    [
      'timestamps on both sides',
      '0:07Keep going with it0:15Next one',
      'Keep going with it',
    ],
    [
      'spoken labels',
      '0:077 secondsKeep going with it\n0:1515 secondsNext',
      'Keep going with it',
    ],
    ['a two-part label', '1:021 minute, 2 secondskeep going with it', keep],
    ['a two-digit minute after the quote', 'keep going with it12:15next', keep],
    ['labels glued on both sides', `0:011 second${keep}1:001 minutenext`, keep],
    [
      'an hour label',
      `1:02:031 hour, 2 minutes, 3 seconds${keep}1:02:04next`,
      keep,
    ],
    ['a label after a line break', `0:07\n7 seconds${keep}\n0:15`, keep],
    ['text after another passage', 'Intro line0:15keep going with it', keep],
    ['a word after a singular label', '0:011 secondso it goes', 'so it goes'],
    ['a sentence starting with A', 'it0:15A good plan', 'A good plan'],
    ['a sentence starting with Second', '0:15Second, we met', 'Second, we met'],
    ['a sentence starting with Am', '0:15Am I right?', 'Am I right?'],
    ['a line starting with am', '0:15\nam I right', 'am I right'],
    ['an ordinary unit word', '0:15days later we met', 'days later we met'],
    ['money', '0:15$7 was paid', '$7 was paid'],
    ['the word I', 'and so did I0:15next', 'and so did I'],
    ['a superscript', 'an area of m²0:15next', 'an area of m²'],
    [
      'Hindi text on both sides',
      '0:07ग्राहक को फोन करें0:15धन्यवाद',
      'ग्राहक को फोन करें',
    ],
    [
      'a number before a labelled timestamp',
      'It began in 20240:1515 secondsNext',
      'It began in 2024',
    ],
    [
      'a number after a label',
      '0:077 seconds30 people agreed',
      '30 people agreed',
    ],
    [
      'a timestamp inside the quote',
      'it0:07keep going with it0:15next',
      '0:07keep going with it0:15',
    ],
    [
      'a unit word after a spaced timestamp',
      '0:15 days later we met',
      'days later we met',
    ],
  ])('%s', async (_name, source, quote) => {
    await expect(matchQuote(source, quote)).resolves.toEqual({ quote });
  });

  test.each([
    ['hour of a time', 'We meet at 12:15 today.', 'We meet at 12'],
    ['minutes of a time', 'We meet at 12:15 today.', '15 today.'],
    ['time before pm', 'We meet at 12:15pm today.', 'We meet at 12:15'],
    [
      'time before a spaced pm',
      'We meet at 12:15 pm today.',
      'We meet at 12:15',
    ],
    ['pm after a time', 'We meet at 12:15pm today.', 'pm today.'],
    [
      'part of a glued timestamp',
      'keep going with it12:15next',
      'keep going with it12',
    ],
    [
      'timestamp without its label',
      '0:077 secondskeep going',
      '7 secondskeep going',
    ],
    [
      'half a label',
      '1:021 minute, 2 secondskeep going',
      '2 secondskeep going',
    ],
    [
      'label that disagrees with the time',
      '0:079 secondskeep going',
      'keep going',
    ],
    ['seconds without their number', 'Wait 5 seconds first.', 'Wait 5'],
    ['a number without its seconds', 'Wait 5 seconds first.', 'seconds first.'],
    ['a duration', 'It lasts 1:30 minutes.', 'It lasts 1:30'],
    ['a spaced unit', 'The dose is 5 mg daily.', 'The dose is 5'],
    ['a magnitude', 'It costs 5 million now.', 'It costs 5'],
    ['ratio start', 'Mix it 3:10 first.', 'Mix it 3'],
    ['ratio end', 'Mix it 3:10 first.', '10 first.'],
    ['decimal ratio', 'Mix it 1.5:10 first.', 'Mix it 1.'],
    ['fraction', 'Use 3/4 of it.', 'Use 3'],
    ['wrapped unit', 'Wait 5\nseconds first.', 'Wait 5'],
    [
      'number before a wrapped unit',
      'Wait 5\nseconds first.',
      'seconds first.',
    ],
    ['ampere value', 'Use a 5 A fuse.', 'Use a 5'],
    ['glued minutes', 'It lasts 1:30min today.', 'It lasts 1:30'],
    ['number glued to a timestamp', 'We hired 50:15next', 'We hired 5'],
    ['timestamp glued to a number', '0:157 people came', '7 people came'],
    ['negative number', 'It read -7 today.', '7 today.'],
    ['double-hyphen range', 'Take 5--7 today.', '7 today.'],
    ['name with a number', 'Take vitamin B12:15 mg daily.', 'Take vitamin B'],
    ['date and time', 'Logged 2026-01-02T12:15 today.', 'Logged 2026-01-02T'],
    ['invalid timestamp', 'keep going with it0:75next', 'keep going with it'],
  ])('still rejects a cut through a %s', async (_name, source, quote) => {
    await expect(matchQuote(source, quote)).resolves.toBe('quote_not_found');
  });
});

describe('does not mistake ordinary text for a unit or sign', () => {
  test.each([
    ['a line after a number', 'We hired 5\nA new plan', 'We hired 5'],
    ['a sentence after a number', 'We hired 5\nSecond, we met', 'We hired 5'],
    ['a typed dash', 'We agreed--7 people came', '7 people came'],
  ])('%s', async (_name, source, quote) => {
    await expect(matchQuote(source, quote)).resolves.toEqual({ quote });
  });
});
