GRANT USAGE ON SCHEMA engram TO engram_search;

GRANT SELECT ON
    engram.brains, engram.chunks, engram.contradictions, engram.embeddings,
    engram.manual_requests, engram.memory_notes, engram.note_brain_memberships,
    engram.note_provenance, engram.sources
TO engram_search;

GRANT INSERT ON engram.retrieval_logs, engram.retrieval_log_items TO engram_search;
REVOKE INSERT ON engram.retrieval_logs, engram.retrieval_log_items FROM engram_app;
