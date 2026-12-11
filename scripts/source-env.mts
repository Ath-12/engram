import { loadEnvFile } from 'node:process';

try {
  loadEnvFile('.env.local');
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
    process.stderr.write(
      'Could not read .env.local. Check local file access.\n',
    );
    process.exit(1);
  }
}
