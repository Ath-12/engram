#!/usr/bin/env node
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { configDirectory, loadConfig } from './config.ts';
import { setup, SetupError } from './setup.ts';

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
    try {
      await loadConfig();
    } catch {
      throw new SetupError(
        'Config missing or invalid. Run engram-galaxy setup.',
      );
    }
    const server: typeof import('../../mcp/src/index.ts') = await import(
      new URL('./server.js', import.meta.url).href
    );
    try {
      await server.runStdioServer();
    } catch (error) {
      if (error instanceof server.StartupError)
        throw new SetupError(error.message);
      throw new SetupError(
        'Server startup failed. Check the installed package and database connection.',
      );
    }
  } else if (process.argv.length === 3 && process.argv[2] === 'setup')
    await configure();
  else {
    process.stderr.write('Usage: engram-galaxy [setup]\n');
    process.exitCode = 1;
  }
} catch (error) {
  process.stderr.write(
    (error instanceof SetupError
      ? error.message
      : 'Startup failed. Check installation and rerun setup.') + '\n',
  );
  process.exitCode = 1;
}
