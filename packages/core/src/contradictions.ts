import type { Pool } from 'pg';
import { embeddingModel } from './embed.node.ts';
import { sourceIdPattern } from './source-lifecycle.ts';

export type ResolveContradictionInput = { flagId: string; reason: string };
export type ContradictionSummary = {
  id: string;
  leftId: string;
  rightId: string;
  leftSources: number;
  rightSources: number;
};

export class ContradictionError extends Error {}

export function validateResolution({
  flagId,
  reason,
}: ResolveContradictionInput) {
  if (
    typeof flagId !== 'string' ||
    !sourceIdPattern.test(flagId) ||
    typeof reason !== 'string' ||
    !reason.trim()
  )
    throw new ContradictionError('A flag ID and reason are required.');
}

export async function resolveContradiction(
  input: ResolveContradictionInput,
  { pool }: { pool: Pool },
) {
  validateResolution(input);
  const { rows } = await pool.query<{ id: string; resolvedAt: Date }>(
    'SELECT id,resolved_at AS "resolvedAt" FROM engram.resolve_contradiction($1,$2)',
    [input.flagId, input.reason],
  );
  if (!rows.length) throw new ContradictionError('Select an open flag.');
  return rows[0];
}

export async function listOpenContradictions({ pool }: { pool: Pool }) {
  const { rows } = await pool.query<ContradictionSummary>(
    `SELECT id, left_note_id AS "leftId", right_note_id AS "rightId",
       (SELECT count(DISTINCT source_id)::int FROM engram.note_provenance
          WHERE note_id=f.left_note_id) AS "leftSources",
       (SELECT count(DISTINCT source_id)::int FROM engram.note_provenance
          WHERE note_id=f.right_note_id) AS "rightSources"
     FROM engram.visible_contradictions f
     WHERE model_id=$1 AND model_revision=$2 AND pooling=$3 ORDER BY id`,
    [embeddingModel.id, embeddingModel.revision, embeddingModel.pooling],
  );
  return rows;
}
