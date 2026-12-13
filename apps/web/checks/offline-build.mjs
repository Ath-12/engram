import { spawnSync } from 'node:child_process';
import { Socket } from 'node:net';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const next = fileURLToPath(import.meta.resolve('next/dist/bin/next'));
  const run = spawnSync(process.execPath, [next, 'build'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_OPTIONS: `--import=${import.meta.url}`,
      NEXT_TELEMETRY_DISABLED: '1',
      DATABASE_URL: '',
      DATABASE_URL_DIRECT: '',
      ENGRAM_DEMO_DATABASE_URL: '',
      ENGRAM_DEMO_PRESETS_FILE: '',
      LLM_PROVIDERS: '',
      MODEL_CACHE_DIR: '',
    },
  });
  if (run.error) throw run.error;
  process.exitCode = run.status ?? 1;
} else {
  // Worker pipes are local IPC. Block TCP, including database calls to loopback.
  const connect = Socket.prototype.connect;
  Socket.prototype.connect = function (...args) {
    const options = Array.isArray(args[0]) ? args[0][0] : args[0];
    const pipe =
      typeof options === 'string' ? !/^\d+$/.test(options) : options?.path;
    if (!pipe)
      throw new Error('Production builds must work without network access.');
    return connect.apply(this, args);
  };
}
