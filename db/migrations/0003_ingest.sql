ALTER TABLE engram.chunks
    ADD COLUMN claim_token uuid,
    ADD COLUMN claim_expires_at timestamptz,
    ADD CHECK ((claim_token IS NULL) = (claim_expires_at IS NULL)),
    ADD CHECK (claim_token IS NULL OR processing_state = 'processing');
CREATE INDEX chunks_unfinished_idx ON engram.chunks(source_id, ordinal)
    WHERE processing_state <> 'complete';

CREATE TABLE engram.chunk_reviews (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    chunk_id uuid NOT NULL REFERENCES engram.chunks(id),
    reason text NOT NULL,
    details jsonb NOT NULL
);
CREATE INDEX chunk_reviews_chunk_idx ON engram.chunk_reviews(chunk_id);

CREATE TABLE engram.brains (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text UNIQUE NOT NULL
);
INSERT INTO engram.brains(name) VALUES ('Inbox');
CREATE TABLE engram.note_brain_memberships (
    note_id uuid PRIMARY KEY REFERENCES engram.memory_notes(id),
    brain_id uuid NOT NULL REFERENCES engram.brains(id)
);
CREATE INDEX memberships_brain_idx ON engram.note_brain_memberships(brain_id, note_id);
CREATE TABLE engram.library_state (
    singleton boolean PRIMARY KEY CHECK (singleton),
    revision bigint NOT NULL DEFAULT 0
);
INSERT INTO engram.library_state(singleton) VALUES (true);
CREATE TABLE engram.manual_requests (
    request_id text PRIMARY KEY,
    payload_hash bytea NOT NULL CHECK (octet_length(payload_hash) = 32),
    note_id uuid UNIQUE NOT NULL REFERENCES engram.memory_notes(id),
    source_id uuid UNIQUE NOT NULL,
    chunk_id uuid NOT NULL,
    locator text,
    FOREIGN KEY (source_id, chunk_id) REFERENCES engram.chunks(source_id, id)
);

GRANT UPDATE (claim_token, claim_expires_at) ON engram.chunks TO engram_app;
GRANT SELECT ON engram.brains, engram.library_state TO engram_app;
GRANT UPDATE (revision) ON engram.library_state TO engram_app;
GRANT INSERT ON engram.chunk_reviews TO engram_app;
GRANT SELECT, INSERT ON engram.note_brain_memberships,
    engram.manual_requests TO engram_app;
