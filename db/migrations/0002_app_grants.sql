REVOKE ALL ON SCHEMA engram FROM PUBLIC, engram_app;
REVOKE ALL ON engram.schema_migrations FROM PUBLIC, engram_app;
GRANT USAGE ON SCHEMA engram TO engram_app;

GRANT SELECT, INSERT ON
    engram.sources, engram.chunks, engram.memory_notes, engram.note_provenance, engram.embeddings
TO engram_app;

GRANT UPDATE (ingest_state, published_at) ON engram.sources TO engram_app;
GRANT UPDATE (processing_state, provider, model) ON engram.chunks TO engram_app;
GRANT UPDATE (is_active) ON engram.embeddings TO engram_app;
