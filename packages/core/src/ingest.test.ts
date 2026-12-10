import { expect, test, vi } from 'vitest';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createIngestPool } from './ingest-store.ts';
import { readImportSource, resolveImportPath } from './ingest.ts';
import {
  ImportFileVerificationError,
  windowsOpenedFilePath,
} from './open-file-path.ts';
import { runIngestCli } from '../../../scripts/ingest.mts';

test('runtime requires the app connection even when a migration URL exists', () => {
  expect(() =>
    createIngestPool({ DATABASE_URL_DIRECT: 'postgres://unused' }),
  ).toThrow('DATABASE_URL is required');
});
test('uses PowerShell 7 when it verifies the file handle', async () => {
  const readPath = vi.fn().mockResolvedValue('\\\\?\\E:\\imports\\note.txt');
  await expect(windowsOpenedFilePath(4, readPath)).resolves.toBe(
    'E:\\imports\\note.txt',
  );
  expect(readPath.mock.calls).toEqual([['pwsh.exe', 4]]);
});

test('uses Windows PowerShell when PowerShell 7 is unavailable', async () => {
  const readPath = vi
    .fn()
    .mockRejectedValueOnce(
      Object.assign(new Error('not found'), { code: 'ENOENT' }),
    )
    .mockResolvedValueOnce('\\\\?\\UNC\\server\\imports\\note.txt');
  await expect(windowsOpenedFilePath(4, readPath)).resolves.toBe(
    '\\\\server\\imports\\note.txt',
  );
  expect(readPath.mock.calls).toEqual([
    ['pwsh.exe', 4],
    ['powershell.exe', 4],
  ]);
});

test('fails clearly when neither shell verifies the handle', async () => {
  const readPath = vi
    .fn()
    .mockResolvedValueOnce('')
    .mockRejectedValueOnce(new Error('blocked'));
  const result = windowsOpenedFilePath(4, readPath);
  await expect(result).rejects.toBeInstanceOf(ImportFileVerificationError);
  await expect(result).rejects.toThrow(
    'PowerShell 7 (pwsh.exe) or Windows PowerShell 5.1 (powershell.exe)',
  );
  expect(readPath.mock.calls).toEqual([
    ['pwsh.exe', 4],
    ['powershell.exe', 4],
  ]);
});
test('resolves an in-root file and rejects absolute, traversal and symlink escapes', async () => {
  const cache = fileURLToPath(new URL('../../../.cache/', import.meta.url));
  await mkdir(cache, { recursive: true });
  const dir = await mkdtemp(join(cache, 'containment-'));
  try {
    const root = join(dir, 'import'),
      outside = join(dir, 'outside');
    await mkdir(root);
    await mkdir(outside);
    await writeFile(join(root, 'ok.md'), 'Safe');
    await writeFile(join(outside, 'private.md'), 'Fixture');
    await mkdir(join(root, 'directory.md'));
    await symlink(outside, join(root, 'link'), 'junction');
    expect(await resolveImportPath(root, 'ok.md')).toBe(join(root, 'ok.md'));
    const input = {
      importRoot: root,
      sourceKey: 'fixture',
      relativePath: 'ok.md',
    };
    expect((await readImportSource(input)).chunks[0].text).toBe('Safe');
    await expect(
      readImportSource({ ...input, relativePath: 'directory.md' }),
    ).rejects.toThrow('regular import file');
    for (const path of [
      join(outside, 'private.md'),
      '../outside/private.md',
      'link/private.md',
    ]) {
      await expect(resolveImportPath(root, path)).rejects.toThrow();
      await expect(
        readImportSource({ ...input, relativePath: path }),
      ).rejects.toThrow();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test.each([false, true])(
  'prints effective destinations before import and safe counts after it (local-only %s)',
  async (local) => {
    const events: string[] = [];
    await runIngestCli(
      ['--source-key', 'fixture', 'safe.md'],
      {
        ENGRAM_IMPORT_ROOT: 'unused',
        LLM_PROVIDERS: 'groq,ollama',
        GROQ_BASE_URL: 'https://example.invalid',
        GROQ_MODEL: 'test',
        OLLAMA_BASE_URL: 'http://127.0.0.1',
        OLLAMA_MODEL: 'test',
        LLM_LOCAL_ONLY: String(local),
        DATABASE_URL: local
          ? 'postgres://localhost/test'
          : 'postgres://user:fixture-secret@db.neon.tech/test',
      },
      (line) => events.push(line),
      async () => {
        events.push('import');
        return {
          sourceId: 'id',
          status: 'complete',
          completedChunks: 4,
          noteCount: 3,
          originalTokens: 500,
          providerCalls: 7,
          reused: false,
        };
      },
    );
    expect(events[0]).toContain('ollama');
    expect(events[0].includes('groq')).toBe(!local);
    expect(events[0].includes('Neon')).toBe(!local);
    expect(events.join(' ')).not.toContain('fixture-secret');
    expect(events[1]).toBe('import');
    expect(events[2]).toContain(
      'chunks 4 | notes 3 | original tokens 500 | provider calls this run 7',
    );
  },
);
