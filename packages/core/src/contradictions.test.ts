import type { Pool } from 'pg';
import { expect, test, vi } from 'vitest';
import { ContradictionError, resolveContradiction } from './contradictions.ts';

const flagId = '00000000-0000-4000-8000-000000000001';

test.each([
  { flagId: 'bad', reason: 'reason' },
  { flagId, reason: ' \n ' },
])('invalid resolution is rejected before querying', async (input) => {
  const query = vi.fn();
  await expect(
    resolveContradiction(input, { pool: { query } as unknown as Pool }),
  ).rejects.toThrow(ContradictionError);
  expect(query).not.toHaveBeenCalled();
});

test('resolution supplies the reason once and rejects a second write', async () => {
  const result = { id: flagId, resolvedAt: new Date() };
  const query = vi
    .fn()
    .mockResolvedValueOnce({ rows: [result] })
    .mockResolvedValue({ rows: [] });
  const pool = { query } as unknown as Pool;
  const input = { flagId, reason: "Reviewed A's evidence" };
  expect(await resolveContradiction(input, { pool })).toEqual(result);
  expect(query).toHaveBeenCalledWith(
    expect.stringContaining('engram.resolve_contradiction($1,$2)'),
    [flagId, input.reason],
  );
  await expect(resolveContradiction(input, { pool })).rejects.toThrow(
    ContradictionError,
  );
});
