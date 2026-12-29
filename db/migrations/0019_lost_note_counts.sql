-- The app role can write chunk reviews but not read them. This owner-run view
-- exposes totals only: no text, quotes, IDs, file names or raw details.
CREATE VIEW engram.lost_note_counts AS
WITH reviews AS (
    SELECT r.chunk_id,
        CASE WHEN r.reason IN (
            'invalid_shape', 'sentence_count', 'quote_not_found', 'ambiguous_quote',
            'clutter', 'duplicate', 'embedding_too_long', 'invalid_rewrite', 'invalid_output'
        ) THEN r.reason ELSE 'other' END AS reason,
        r.reason IN ('quote_not_found', 'ambiguous_quote')
            AND COALESCE(jsonb_typeof(r.details->'text') = 'string'
                AND r.details->>'text' ~ '\S'
                AND jsonb_typeof(r.details->'supportingQuote') = 'string'
                AND r.details->>'supportingQuote' ~ '\S', false) AS retryable
    FROM engram.chunk_reviews AS r
    JOIN engram.chunks AS c ON c.id = r.chunk_id
    WHERE c.processing_state = 'complete' AND NOT EXISTS (
        SELECT FROM engram.source_retirements AS s WHERE s.source_id = c.source_id
    )
)
-- invalid_output marks a whole answer, so it counts chunks and no notes.
SELECT CASE WHEN GROUPING(reason) = 1 THEN 'total' ELSE reason END AS reason,
    count(*) FILTER (WHERE reason <> 'invalid_output') AS dropped_notes,
    count(DISTINCT chunk_id) AS affected_chunks,
    count(*) FILTER (WHERE retryable) AS retryable_notes
FROM reviews
GROUP BY GROUPING SETS ((reason), ());

REVOKE ALL ON engram.lost_note_counts FROM PUBLIC, engram_search, engram_dream;
GRANT SELECT ON engram.lost_note_counts TO engram_app;
