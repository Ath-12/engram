import type { NextConfig } from 'next';
import { join } from 'node:path';

const embeddingRuntime = [
  './.next/node_modules/@huggingface/transformers-*',
  '../../node_modules/.pnpm/@huggingface+transformers@*/**',
  '../../node_modules/.pnpm/onnxruntime-*/**',
];

const config: NextConfig = {
  transpilePackages: ['@engram/core'],
  outputFileTracingRoot: join(__dirname, '../..'),
  serverExternalPackages: ['@huggingface/transformers'],
  ...(process.env.ENGRAM_WEB_MODE === 'demo' && {
    outputFileTracingExcludes: {
      '/*': embeddingRuntime,
      'next-server': embeddingRuntime,
    },
  }),
};

export default config;
