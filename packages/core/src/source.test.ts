import { createHash } from 'node:crypto';
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Tiktoken } from 'js-tiktoken/lite';
import ranks from 'js-tiktoken/ranks/o200k_base';
import { expect, test } from 'vitest';
import { prepareSource, readSourceFile, type PreparedSource } from './index.ts';

const encoder = new Tiktoken(ranks);
const bom = Buffer.from([0xef, 0xbb, 0xbf]);
const sourceKey = 'synthetic/source';

function expectExactChunks(
  source: PreparedSource,
  bytes: Buffer,
  firstByte = 0,
): void {
  let previousEnd = firstByte;
  for (const [ordinal, chunk] of source.chunks.entries()) {
    const { startByte, endByte } = chunk.locator;
    expect(chunk.ordinal).toBe(ordinal);
    expect(startByte).toBeGreaterThanOrEqual(firstByte);
    expect(startByte).toBeLessThanOrEqual(previousEnd);
    expect(endByte).toBeGreaterThan(previousEnd);

    const passage = bytes.subarray(startByte, endByte);
    expect(Buffer.from(chunk.text)).toEqual(passage);
    expect(chunk.fingerprintSha256).toBe(
      createHash('sha256').update(passage).digest('hex'),
    );
    expect(chunk.tokenCount).toBe(encoder.encode(chunk.text, [], []).length);
    expect(chunk.tokenCount).toBeLessThanOrEqual(800);

    const overlap = bytes.subarray(startByte, previousEnd).toString('utf8');
    expect(chunk.overlapTokens).toBe(encoder.encode(overlap, [], []).length);
    expect(chunk.overlapTokens).toBeLessThanOrEqual(80);
    previousEnd = endByte;
  }
  expect(previousEnd).toBe(bytes.length);
}

test.each([
  { extension: 'MD', format: 'markdown' },
  { extension: 'txt', format: 'text' },
])(
  'reads a synthetic .$extension file as $format',
  async ({ extension, format }) => {
    const directory = await mkdtemp(join(tmpdir(), 'engram-t04-'));
    const path = join(directory, 'fixture.' + extension);
    const bytes = Buffer.concat([bom, Buffer.from('café 😀\r\nनमस्ते\r\n')]);
    try {
      await writeFile(path, bytes);
      const source = await readSourceFile(sourceKey, path);
      expect(source.format).toBe(format);
      expect(source.chunks[0].text).toBe('café 😀\r\nनमस्ते\r\n');
      expectExactChunks(source, bytes, bom.length);
    } finally {
      await unlink(path);
      await rmdir(directory);
    }
  },
);

test('rejects unsupported file extensions before reading', async () => {
  await expect(readSourceFile(sourceKey, 'synthetic.pdf')).rejects.toThrow(
    'Unsupported source format',
  );
});

test.each([
  { name: 'isolated continuation byte', bytes: [0x80] },
  {
    name: 'truncated sequence after a BOM',
    bytes: [0xef, 0xbb, 0xbf, 0xf0, 0x9f],
  },
  { name: 'UTF-8 encoding of a surrogate', bytes: [0xed, 0xa0, 0x80] },
])('rejects invalid UTF-8: $name', ({ bytes }) => {
  expect(() =>
    prepareSource(sourceKey, 'text', Uint8Array.from(bytes)),
  ).toThrow('Source is not valid UTF-8');
});

test('counts the original text once and identifies the version by key and raw byte hash', () => {
  const bytes = Buffer.from('Hello, world!');
  const withBom = Buffer.concat([bom, bytes]);
  const plain = prepareSource(sourceKey, 'text', bytes);
  const marked = prepareSource(sourceKey, 'text', withBom);
  const renamed = prepareSource('synthetic/other', 'text', bytes);

  // Hello, comma, space-prefixed world, and exclamation mark.
  expect(plain.originalTokenCount).toBe(4);
  expect(marked.originalTokenCount).toBe(4);
  expect(plain.tokenizer).toBe('o200k_base');
  expect(marked.contentSha256).toBe(
    createHash('sha256').update(withBom).digest('hex'),
  );
  expect(marked.contentSha256).not.toBe(plain.contentSha256);
  expect(plain.contentSha256).not.toBe(
    prepareSource(sourceKey, 'text', Buffer.from('Hello, world?'))
      .contentSha256,
  );
  expect(renamed.sourceKey).not.toBe(plain.sourceKey);
  expect(renamed.contentSha256).toBe(plain.contentSha256);
  expect(marked.chunks[0].fingerprintSha256).toBe(
    plain.chunks[0].fingerprintSha256,
  );
  expectExactChunks(marked, withBom, bom.length);
});

test('preserves ATX heading sections and ignores headings and clocks inside a fence', () => {
  const text = [
    '# First ##',
    'Opening.',
    '',
    '~~~txt',
    '# A code example',
    '0:01 — Code line',
    '~~~',
    '',
    '## Second',
    'Closing.',
  ].join('\n');
  const bytes = Buffer.from(text);
  const source = prepareSource(sourceKey, 'markdown', bytes);
  expect(source.chunks.map((chunk) => chunk.locator.heading)).toEqual([
    'First',
    'Second',
  ]);
  expect(source.chunks[0].text).toContain('# A code example');
  expect(source.chunks[0].locator.timestamp).toBeUndefined();
  expectExactChunks(source, bytes);
});

test('treats a standalone horizontal rule and a Setext underline differently', () => {
  const bytes = Buffer.from(
    'Introduction.\n\n---\n\nSection title\n---\nContent.\n',
  );
  const source = prepareSource(sourceKey, 'markdown', bytes);
  expect(source.chunks.map((chunk) => chunk.locator.heading)).toEqual([
    undefined,
    'Section title',
  ]);
  expect(source.chunks[0].text).toContain('\n\n---\n\n');
  expect(source.chunks[1].text).toBe('Section title\n---\nContent.\n');
  expectExactChunks(source, bytes);
});

test.each([
  { marker: '1:02', body: '\nSpeaker: Example.', startMs: 62_000 },
  { marker: '1:02 — ', body: 'Speaker: Example.', startMs: 62_000 },
  { marker: '01:02', body: '\nSpeaker: Example.', startMs: 62_000 },
  { marker: '01:02 — ', body: 'Speaker: Example.', startMs: 62_000 },
  { marker: '1:01:02', body: '\nSpeaker: Example.', startMs: 3_662_000 },
  { marker: '1:01:02 — ', body: 'Speaker: Example.', startMs: 3_662_000 },
  {
    marker: '[01:02](https://example.invalid/#t=62)',
    body: ' Speaker: Example.',
    startMs: 62_000,
  },
])(
  'preserves the transcript marker $marker and its offset',
  ({ marker, body, startMs }) => {
    const text = marker + body;
    const bytes = Buffer.from(text);
    const source = prepareSource(sourceKey, 'text', bytes);
    expect(source.chunks[0].text).toBe(text);
    expect(source.chunks[0].locator.timestamp).toEqual({
      startMs,
      endMs: startMs,
    });
    expectExactChunks(source, bytes);
  },
);

test.each([
  { text: 'See 1:02 for the example.', description: 'bare inline time' },
  { text: 'The office opens at 9:30 am.', description: 'clock time' },
  {
    text: 'See the example [01:02] in the notes.',
    description: 'bracketed inline time',
  },
  { text: '0:60 — Invalid seconds.', description: 'invalid seconds' },
  { text: '1:02:03:04 — Too many fields.', description: 'extra fields' },
])('keeps $description as ordinary text', ({ text }) => {
  const source = prepareSource(sourceKey, 'text', Buffer.from(text));
  expect(source.chunks[0].locator.timestamp).toBeUndefined();
  expect(source.chunks[0].text).toBe(text);
});

test('preserves an explicit range and combines adjacent short turns', () => {
  const text = '[00:02.250] --> [00:03.125]\nFirst line.\n0:04 — Second line.';
  const source = prepareSource(sourceKey, 'text', Buffer.from(text));
  expect(source.chunks).toHaveLength(1);
  expect(source.chunks[0].locator.timestamp).toEqual({
    startMs: 2250,
    endMs: 4000,
  });
  const firstTurn = text.slice(0, text.lastIndexOf('\n'));
  expect(
    prepareSource(sourceKey, 'text', Buffer.from(firstTurn)).chunks[0].locator
      .timestamp,
  ).toEqual({
    startMs: 2250,
    endMs: 3125,
  });
});

test.each([599, 600, 800, 801])(
  'handles an unbroken passage of %i tokens',
  (length) => {
    const bytes = Buffer.from(' hello'.repeat(length));
    const source = prepareSource(sourceKey, 'text', bytes);
    expect(source.originalTokenCount).toBe(length);
    expect(source.chunks).toHaveLength(length <= 800 ? 1 : 2);
    if (length > 800) {
      expect(source.chunks[0].tokenCount).toBeGreaterThanOrEqual(590);
      expect(source.chunks[1].overlapTokens).toBeGreaterThan(0);
      expect(
        source.chunks.reduce((sum, chunk) => sum + chunk.tokenCount, 0),
      ).toBeGreaterThan(length);
    }
    expectExactChunks(source, bytes);
  },
);

test.each([
  {
    name: 'paragraphs',
    first: ' hello'.repeat(400) + '\n\n',
    second: ' hello'.repeat(400),
  },
  {
    name: 'turns',
    first: '0:01 —' + ' hello'.repeat(400) + '\n',
    second: '0:02 —' + ' hello'.repeat(400),
  },
  {
    name: 'complete sentences in an oversized paragraph',
    first: 'Hello' + ' hello'.repeat(430) + '. ',
    second: 'Next' + ' hello'.repeat(430) + '.',
  },
])('splits at $name without overlap', ({ first, second }) => {
  const bytes = Buffer.from(first + second);
  const source = prepareSource(sourceKey, 'text', bytes);
  expect(source.chunks.map((chunk) => chunk.text)).toEqual([first, second]);
  expect(source.chunks.map((chunk) => chunk.overlapTokens)).toEqual([0, 0]);
  expectExactChunks(source, bytes);
});

test.each(['😀 ', '界 ', ' hello', '字😀'])(
  'keeps repeated forced splits deterministic for %s',
  (unit) => {
    const bytes = Buffer.concat([
      bom,
      Buffer.from('0:10 — ' + unit.repeat(1700)),
    ]);
    const source = prepareSource(sourceKey, 'text', bytes);
    expect(source.chunks.length).toBeGreaterThan(2);
    for (const chunk of source.chunks.slice(1)) {
      expect(chunk.overlapTokens).toBeGreaterThan(0);
      expect(chunk.locator.timestamp).toEqual({
        startMs: 10_000,
        endMs: 10_000,
      });
    }
    expectExactChunks(source, bytes, bom.length);
    expect(prepareSource(sourceKey, 'text', bytes)).toEqual(source);
  },
);

test.each(['', ' \r\n\t', '\uFEFF'])(
  'keeps the original count for an empty or blank source (%j)',
  (text) => {
    const bytes = Buffer.from(text);
    const source = prepareSource(sourceKey, 'text', bytes);
    expect(source.originalTokenCount).toBe(
      encoder.encode(text.replace(/^\uFEFF/u, ''), [], []).length,
    );
    expect(source.chunks).toEqual([]);
  },
);

test('counts tokenizer control spellings as literal source text', () => {
  const source = prepareSource(sourceKey, 'text', Buffer.from('<|endoftext|>'));
  expect(source.originalTokenCount).toBe(7);
  expect(source.chunks[0].text).toBe('<|endoftext|>');
});

test('rejects a version without a stable source key', () => {
  expect(() => prepareSource(' \n ', 'text', Buffer.from('Example.'))).toThrow(
    'Source key must not be blank',
  );
});

test.each(['markdown', 'text'] as const)(
  'counts a long %s passage once across overlap and respects the next boundary',
  (format) => {
    const first = format === 'markdown' ? '# First\n' : '0:01 — ';
    const last = format === 'markdown' ? '# Second\nDone.' : '0:07 — Done.';
    const text =
      first +
      ' hello'.repeat(540) +
      ' Store sealed jars below 12 degrees' +
      ' hello'.repeat(370) +
      '\n' +
      last;
    const bytes = Buffer.from(text);
    const result = prepareSource(sourceKey, format, bytes);
    expectExactChunks(result, bytes);
    expect(result.originalTokenCount).toBe(encoder.encode(text, [], []).length);
    const overlapping = result.chunks.filter((c) =>
      c.text.includes('Store sealed jars below 12 degrees'),
    );
    expect(overlapping).toHaveLength(2);
    expect(overlapping[1].overlapTokens).toBeGreaterThan(0);
    expect(result.chunks.at(-1)?.text).toBe(last);
  },
);
