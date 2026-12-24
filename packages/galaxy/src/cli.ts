#!/usr/bin/env node
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { configDirectory, loadConfig } from './config.ts';
import { setup } from './setup.ts';

async function configure() {
  let hidden = true;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!hidden) process.stderr.write(chunk);
      done();
    },
  });
  const input = createInterface({
    input: process.stdin,
    output,
    terminal: !!process.stdin.isTTY,
    historySize: 0,
  });
  const lines = input[Symbol.asyncIterator]();
  try {
    await setup(configDirectory(), async (prompt, secret = false) => {
      hidden = secret;
      process.stderr.write(prompt);
      const line = await lines.next();
      if (line.done) throw new Error('Input closed');
      if (secret) process.stderr.write('\n');
      return line.value.trim();
    });
    process.stderr.write('Setup complete. Start engram-galaxy.\n');
  } finally {
    input.close();
  }
}

process.once('uncaughtException', () => {
  process.stderr.write('Engram runtime failed.\n');
  process.exit(1);
});
try {
  if (process.argv.length === 2) {
    await loadConfig();
    const server = await import(new URL('./server.js', import.meta.url).href);
    await server.runStdioServer();
  } else if (process.argv.length === 3 && process.argv[2] === 'setup')
    await configure();
  else {
    process.stderr.write('Usage: engram-galaxy [setup]\n');
    process.exitCode = 1;
  }
} catch {
  process.stderr.write(
    'Check the direct database connection, privileges and directories. Run engram-galaxy setup to retry.\n',
  );
  process.exitCode = 1;
}
