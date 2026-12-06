import { expect, test } from 'vitest';
import { transport } from './index.ts';

test('uses stdio as the initial MCP transport', () => {
  expect(transport).toBe('stdio');
});
