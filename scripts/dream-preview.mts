import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { embeddingModel } from '../packages/core/src/embed.node.ts';

// No source-env preload, provider bridge, or forwarding of child diagnostics.
function preview() {
  const url = process.env.DATABASE_URL;
  if (!url) return;
  const cwd = new URL('../workers/dream/', import.meta.url);
  const python = fileURLToPath(
    new URL(
      process.platform === 'win32'
        ? '.venv/Scripts/python.exe'
        : '.venv/bin/python',
      cwd,
    ),
  );
  const { status, stdout } = spawnSync(python, ['-B', '-m', 'dream.preview'], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    env: {
      SystemRoot: process.env.SystemRoot,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      TMPDIR: process.env.TMPDIR,
      PYTHONUTF8: '1',
      OMP_NUM_THREADS: '1',
      OPENBLAS_NUM_THREADS: '1',
    },
    input: JSON.stringify({ url, model: embeddingModel }),
  });
  if (status === 0 && /^\d+(?: \d+){5}$/.test(stdout.trim()))
    return stdout.trim();
}
try {
  const result = preview();
  if (result) console.log(result);
  else process.exitCode = 1;
} catch {
  process.exitCode = 1;
}
