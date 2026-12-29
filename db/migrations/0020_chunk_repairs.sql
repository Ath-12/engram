-- One row per chunk that pnpm notes:repair has tried. Repair only adds notes,
-- so drop history in chunk_reviews stays as it was.
CREATE TABLE engram.chunk_repairs (
    chunk_id uuid PRIMARY KEY REFERENCES engram.chunks(id),
    claim_token uuid,
    claim_expires_at timestamptz,
    completed_at timestamptz,
    added_notes integer CHECK (added_notes >= 0),
    dropped_notes integer CHECK (dropped_notes >= 0),
    usable_answer boolean,
    provider text,
    model text,
    CHECK ((claim_token IS NULL) = (claim_expires_at IS NULL)),
    CHECK (completed_at IS NULL OR claim_token IS NULL),
    CHECK (num_nulls(completed_at, added_notes, dropped_notes, usable_answer) IN (0, 4)),
    CHECK ((provider IS NULL) = (model IS NULL)),
    CHECK (provider IS NULL OR completed_at IS NOT NULL)
);

-- The app role cannot read chunk_reviews. This owner-run view gives it only the
-- IDs of chunks that lost notes to quote matching or had no usable answer.
CREATE VIEW engram.repairable_chunks AS
SELECT c.id AS chunk_id
FROM engram.chunks AS c JOIN engram.sources AS s ON s.id = c.source_id
WHERE c.processing_state = 'complete' AND s.ingest_state = 'published'
    AND EXISTS (
        SELECT FROM engram.chunk_reviews AS r WHERE r.chunk_id = c.id
            AND r.reason IN ('quote_not_found', 'ambiguous_quote', 'invalid_output')
    )
    AND NOT EXISTS (SELECT FROM engram.source_retirements AS r WHERE r.source_id = s.id)
    AND NOT EXISTS (
        SELECT FROM engram.chunk_repairs AS r
        WHERE r.chunk_id = c.id AND r.completed_at IS NOT NULL
    );

REVOKE ALL ON engram.chunk_repairs, engram.repairable_chunks
    FROM PUBLIC, engram_search, engram_dream;
GRANT SELECT, INSERT (chunk_id, claim_token, claim_expires_at),
    UPDATE (claim_token, claim_expires_at, completed_at, added_notes,
        dropped_notes, usable_answer, provider, model)
    ON engram.chunk_repairs TO engram_app;
GRANT SELECT ON engram.repairable_chunks TO engram_app;
