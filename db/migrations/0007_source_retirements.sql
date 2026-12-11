CREATE TABLE engram.source_retirements (
    source_id uuid PRIMARY KEY REFERENCES engram.sources(id),
    reason text NOT NULL CHECK (reason ~ '[^[:space:]]'),
    retired_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE engram.sources ADD COLUMN correction_reason text
    CHECK (correction_reason IS NULL OR
        (previous_source_id IS NOT NULL AND correction_reason ~ '[^[:space:]]'));

GRANT SELECT, INSERT (source_id, reason) ON engram.source_retirements TO engram_app;
GRANT SELECT (source_id) ON engram.source_retirements TO engram_search;
