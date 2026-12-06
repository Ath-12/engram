import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

const goldenFile = new URL('./golden.yaml', import.meta.url);
const entries: unknown = parse(readFileSync(goldenFile, 'utf8'));
if (!Array.isArray(entries)) {
  throw new Error('Expected a list of queries in golden.yaml');
}

console.log('not implemented');
