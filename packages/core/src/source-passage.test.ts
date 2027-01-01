import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { PassageReference } from './search-store.ts';
import { PassageError, readSourcePassage } from './source-passage.ts';
import { countTokens } from './tokenizer.ts';

const noteId = '00000000-0000-4000-8000-000000000001';
const quote = 'The café deposit is 40 € per bike.';
const filler = (name: string) =>
  Array.from({ length: 12 }, (_, i) => `Filler ${name} line ${i}.`).join(' ');
const original = `\ufeff# Deposits\n\n${filler('a')}\n\n${quote} It is 65 from May.\n\n${filler('b')}\n\n${filler('c')}\n`;

let base: string;
let root: string;
beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'engram-passage-'));
  root = join(base, 'library');
  await mkdir(join(root, 'nested'), { recursive: true });
});
afterEach(() => rm(base, { recursive: true, force: true }));

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
function reference(
  text: string,
  quoted: string,
  changes: Partial<PassageReference> = {},
): PassageReference {
  const start = Buffer.byteLength(text.slice(0, text.indexOf(quoted)));
  return {
    note_id: '00000000-0000-4000-8000-00000000000c',
    source_id: '00000000-0000-4000-8000-00000000000a',
    chunk_id: '00000000-0000-4000-8000-00000000000b',
    source_label: 'Deposits.md',
    content_sha256: sha(text),
    manual: false,
    ordinal: 0,
    heading: 'Deposits',
    start_ms: null,
    end_ms: null,
    start_byte: start,
    end_byte: start + Buffer.byteLength(quoted),
    ...changes,
  };
}
const open = (
  rows: PassageReference[],
  input: Partial<Parameters<typeof readSourcePassage>[0]> = {},
) =>
  readSourcePassage(
    { noteId, importRoot: root, ...input },
    {
      pool: {
        connect: async () => ({
          query: async () => ({ rows }),
          release() {},
        }),
      } as never,
    },
  );
const code = async (attempt: Promise<unknown>) => {
  const error = await attempt.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(PassageError);
  expect((error as Error).message).not.toContain(base);
  return (error as PassageError).code;
};

test('returns the original text around the quote, wherever the file now sits', async () => {
  await writeFile(join(root, 'nested', 'renamed.md'), original);
  const result = await open([reference(original, quote)]);
  expect(result.untrusted_text).toContain(`${quote} It is 65 from May.`);
  expect(result.untrusted_text).not.toContain('\ufeff');
  expect(result.source_label).toBe('Deposits.md');
  expect(result.token_count).toBe(countTokens(result.untrusted_text));
  expect(result.token_count).toBeLessThanOrEqual(300);
  expect(result.quote_complete).toBe(true);
  const { start_byte, end_byte } = result.locator;
  expect(Buffer.from(original).subarray(start_byte, end_byte).toString()).toBe(
    result.untrusted_text,
  );
  expect(JSON.stringify(result)).not.toContain('renamed');
});

test('keeps to the token limit, even for a quote that is longer', async () => {
  await writeFile(join(root, 'a.md'), original);
  const small = await open([reference(original, quote)], { maxTokens: 50 });
  expect(small.untrusted_text).toContain(quote);
  expect(small.token_count).toBeLessThanOrEqual(50);
  const wide = await open([reference(original, quote)], { maxTokens: 800 });
  expect(wide.token_count).toBeGreaterThan(small.token_count);
  const long = await open([reference(original, filler('a'))], {
    maxTokens: 50,
  });
  expect(long.token_count).toBeLessThanOrEqual(50);
  expect(long.quote_complete).toBe(false);
});

test('reports a changed, missing or unreachable original', async () => {
  const rows = [reference(original, quote)];
  expect(await code(open(rows))).toBe('source_unavailable');
  await writeFile(join(root, 'a.md'), original.replace('40', '45'));
  expect(await code(open(rows))).toBe('source_unavailable');
  expect(await code(open(rows, { importRoot: join(base, 'gone') }))).toBe(
    'source_unavailable',
  );
});

test('never leaves the import folder', async () => {
  const outside = join(base, 'outside');
  await mkdir(outside);
  await writeFile(join(outside, 'a.md'), original);
  await symlink(outside, join(root, 'link'), 'junction');
  expect(await code(open([reference(original, quote)]))).toBe(
    'source_unavailable',
  );
});

test('opens the first file reference and refuses notes without a file', async () => {
  await writeFile(join(root, 'a.md'), original);
  const manual = reference(original, quote, {
    manual: true,
    source_label: 'Typed by hand',
  });
  expect((await open([manual, reference(original, quote)])).source_label).toBe(
    'Deposits.md',
  );
  expect(await code(open([manual]))).toBe('no_original_file');
  expect(await code(open([]))).toBe('unknown_id');
  const row = reference(original, quote);
  const twin = { ...row, note_id: '00000000-0000-4000-8000-00000000000d' };
  expect(await code(open([row, twin]))).toBe('ambiguous_id');
  const chunk = { ...row, chunk_id: '00000000-0000-4000-8000-00000000000e' };
  expect(await code(open([row, chunk], { chunkId: '00000000' }))).toBe(
    'ambiguous_id',
  );
  // Without a chunk ID, several chunks are normal and the first one opens.
  expect((await open([row, chunk])).chunk_id).toBe(row.chunk_id);
});
