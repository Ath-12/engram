CREATE TABLE engram.sources (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source_key text NOT NULL CHECK (btrim(source_key) <> ''),
    display_label text NOT NULL CHECK (btrim(display_label) <> ''),
    content_sha256 bytea NOT NULL CHECK (octet_length(content_sha256) = 32),
    ingest_state text NOT NULL DEFAULT 'pending'
        CHECK (ingest_state IN ('pending', 'processing', 'published', 'failed')),
    original_token_count integer NOT NULL CHECK (original_token_count >= 0),
    tokenizer text NOT NULL CHECK (btrim(tokenizer) <> ''),
    previous_source_id uuid CHECK (previous_source_id <> id),
    created_at timestamptz NOT NULL DEFAULT now(),
    published_at timestamptz,
    UNIQUE (source_key, content_sha256),
    UNIQUE (source_key, id),
    FOREIGN KEY (source_key, previous_source_id)
        REFERENCES engram.sources (source_key, id),
    CHECK ((ingest_state = 'published') = (published_at IS NOT NULL))
);

CREATE INDEX sources_ingest_state_idx ON engram.sources (ingest_state, created_at, id);
CREATE INDEX sources_predecessor_idx ON engram.sources (source_key, previous_source_id)
    WHERE previous_source_id IS NOT NULL;

CREATE TABLE engram.chunks (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id uuid NOT NULL REFERENCES engram.sources (id),
    ordinal integer NOT NULL CHECK (ordinal >= 0),
    start_byte bigint NOT NULL CHECK (start_byte >= 0),
    end_byte bigint NOT NULL CHECK (end_byte > start_byte),
    heading text,
    start_ms bigint,
    end_ms bigint,
    token_count integer NOT NULL CHECK (token_count >= 0),
    fingerprint_sha256 bytea NOT NULL CHECK (octet_length(fingerprint_sha256) = 32),
    processing_state text NOT NULL DEFAULT 'pending'
        CHECK (processing_state IN ('pending', 'processing', 'complete', 'failed')),
    provider text,
    model text,
    UNIQUE (source_id, ordinal),
    UNIQUE (source_id, id),
    CHECK (
        (start_ms IS NULL AND end_ms IS NULL)
        OR (start_ms IS NOT NULL AND end_ms IS NOT NULL AND start_ms >= 0 AND end_ms >= start_ms)
    ),
    CHECK ((provider IS NULL) = (model IS NULL)),
    CHECK (provider IS NULL OR processing_state = 'complete')
);

CREATE TABLE engram.memory_notes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    text text NOT NULL CHECK (btrim(text) <> ''),
    creation_method text NOT NULL CHECK (creation_method IN ('distilled', 'manual', 'merged')),
    prompt_revision text,
    model_revision text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE engram.note_provenance (
    note_id uuid NOT NULL REFERENCES engram.memory_notes (id),
    source_id uuid NOT NULL,
    chunk_id uuid NOT NULL,
    span_start_byte bigint NOT NULL CHECK (span_start_byte >= 0),
    span_end_byte bigint NOT NULL CHECK (span_end_byte > span_start_byte),
    PRIMARY KEY (note_id, chunk_id, span_start_byte, span_end_byte),
    FOREIGN KEY (source_id, chunk_id) REFERENCES engram.chunks (source_id, id)
);

CREATE INDEX note_provenance_source_chunk_idx
    ON engram.note_provenance (source_id, chunk_id, note_id);

CREATE TABLE engram.embeddings (
    note_id uuid NOT NULL REFERENCES engram.memory_notes (id),
    model_id text NOT NULL CHECK (btrim(model_id) <> ''),
    model_revision text NOT NULL CHECK (btrim(model_revision) <> ''),
    pooling text NOT NULL CHECK (btrim(pooling) <> ''),
    embedding vector(384) NOT NULL CHECK (abs(vector_norm(embedding) - 1) < 0.0001),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (note_id, model_id, model_revision, pooling)
);

CREATE UNIQUE INDEX embeddings_active_note_idx ON engram.embeddings (note_id) WHERE is_active;
