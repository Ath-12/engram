import { expect, test } from 'vitest';
import { projectName } from './index.ts';

test('exports the Engram project name', () => {
  expect(projectName).toBe('Engram');
});
