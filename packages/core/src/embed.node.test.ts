import { expect, test } from 'vitest';
import { validateModelCachePath } from './embed.node.ts';

test.each(['E:/model-cache', 'E:\\model-cache', 'e:/model-cache'])(
  'accepts and normalizes a Windows E: path written as %s',
  (path) => {
    expect(validateModelCachePath(path, 'win32')).toMatch(/^e:\\model-cache$/i);
  },
);

test.each([
  'C:/model-cache',
  'D:\\model-cache',
  '/model-cache',
  'E:model-cache',
])(
  'rejects a Windows path outside an explicit absolute E: root: %s',
  (path) => {
    expect(() => validateModelCachePath(path, 'win32')).toThrow(
      'MODEL_CACHE_DIR',
    );
  },
);

test('accepts an absolute Linux cache path', () => {
  expect(validateModelCachePath('/mnt/cache/models', 'linux')).toBe(
    '/mnt/cache/models',
  );
});
