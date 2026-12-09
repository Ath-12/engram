import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { createLocalEmbedder, embeddingModel } from './embed.node.ts';
import { EmbeddingLengthError } from './embed.ts';

test(
  'pinned MiniLM tokenizer boundaries and quantized CPU vectors',
  { timeout: 180_000 },
  async () => {
    const embed = createLocalEmbedder();
    const atLimit = 'the '.repeat(254).trimEnd();
    const pastLimit = `${'the '.repeat(254)}only`;
    const beyondRawSlice = `${'the '.repeat(255)}only`;

    await assert.rejects(embed(pastLimit), {
      name: 'EmbeddingLengthError',
      wordPieces: 257,
      limit: 256,
    });
    await assert.rejects(
      embed(beyondRawSlice),
      (error: unknown) =>
        error instanceof EmbeddingLengthError && error.wordPieces === 258,
    );

    const { AutoTokenizer, env } = await import('@huggingface/transformers');
    assert.ok(process.env.HF_HOME);
    assert.equal(env.cacheDir, process.env.HF_HOME);
    const tokenizer = await AutoTokenizer.from_pretrained(embeddingModel.id, {
      cache_dir: env.cacheDir,
      revision: embeddingModel.revision,
    });

    assert.equal(tokenizer.encode(atLimit).length, 256);
    const tokens = tokenizer.tokenize(pastLimit, { add_special_tokens: true });
    assert.equal(tokens.length, 257);
    assert.equal(tokens[0], '[CLS]');
    assert.equal(tokens[256], '[SEP]');
    assert.equal(tokens.indexOf('only'), 255);
    // Reserve the final slot for the separator in a well-formed 256-piece input.
    const truncatedWithSeparator = [...tokens.slice(0, 255), tokens[256]];
    assert.equal(truncatedWithSeparator.length, 256);
    assert.ok(!truncatedWithSeparator.includes('only'));

    const rawSliceTokens = tokenizer.tokenize(beyondRawSlice, {
      add_special_tokens: true,
    });
    assert.equal(rawSliceTokens.length, 258);
    assert.equal(rawSliceTokens.indexOf('only'), 256);
    assert.ok(!rawSliceTokens.slice(0, 256).includes('only'));

    const vector = await embed(atLimit);
    assert.equal(vector.length, 384);
    assert.ok(vector.every(Number.isFinite));
    assert.ok(Math.abs(Math.hypot(...vector) - 1) < 0.0001);
    assert.deepEqual(await embed(atLimit), vector);

    const modelFile = join(
      env.cacheDir,
      embeddingModel.id,
      embeddingModel.revision,
      'onnx',
      'model_quantized.onnx',
    );
    assert.ok((await stat(modelFile)).isFile());
  },
);
