import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@engram/core'],
  serverExternalPackages: ['@huggingface/transformers'],
};

export default config;
