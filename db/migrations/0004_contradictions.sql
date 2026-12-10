CREATE TABLE engram.contradictions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    left_note_id uuid NOT NULL REFERENCES engram.memory_notes(id),
    right_note_id uuid NOT NULL REFERENCES engram.memory_notes(id),
    rationale text NOT NULL CHECK (btrim(rationale) <> ''),
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
    detection_run_id uuid,
    resolved_at timestamptz,
    resolution text,
    CHECK (left_note_id < right_note_id),
    UNIQUE (left_note_id, right_note_id),
    CHECK ((status = 'open' AND resolved_at IS NULL AND resolution IS NULL)
        OR (status = 'resolved' AND resolved_at IS NOT NULL AND resolution IS NOT NULL AND btrim(resolution) <> ''))
);
CREATE INDEX contradictions_open_left ON engram.contradictions(left_note_id) WHERE status = 'open';
CREATE INDEX contradictions_open_right ON engram.contradictions(right_note_id) WHERE status = 'open';
GRANT SELECT ON engram.contradictions TO engram_app;
