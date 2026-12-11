CREATE TABLE engram.retrieval_logs (
    id uuid PRIMARY KEY,
    searched_at timestamptz NOT NULL DEFAULT now(),
    brain_id uuid,
    brain_name text,
    route_mode text NOT NULL CHECK (route_mode IN ('explicit', 'automatic')),
    route_reason text NOT NULL,
    tokenizer text NOT NULL,
    tokens_returned integer NOT NULL CHECK (tokens_returned >= 0),
    whole_library_tokens bigint NOT NULL CHECK (whole_library_tokens >= 0),
    searched_brain_tokens bigint NOT NULL CHECK (searched_brain_tokens >= 0),
    CHECK ((brain_id IS NULL) = (brain_name IS NULL))
);

CREATE INDEX retrieval_logs_brain_time_idx ON engram.retrieval_logs (brain_id, searched_at);

CREATE TABLE engram.retrieval_log_items (
    retrieval_id uuid NOT NULL REFERENCES engram.retrieval_logs (id),
    rank integer NOT NULL CHECK (rank BETWEEN 1 AND 20),
    note_id uuid NOT NULL,
    similarity double precision NOT NULL,
    rerank_score double precision NOT NULL,
    PRIMARY KEY (retrieval_id, rank)
);

GRANT INSERT ON engram.retrieval_logs, engram.retrieval_log_items TO engram_app;
