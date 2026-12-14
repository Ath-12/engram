-- Retain only verified import-relative paths for naming redaction.
CREATE TABLE engram.source_import_paths (
    source_id uuid PRIMARY KEY REFERENCES engram.sources(id),
    paths text[] NOT NULL CHECK (cardinality(paths) BETWEEN 1 AND 2)
);
GRANT INSERT ON engram.source_import_paths TO engram_app;

CREATE OR REPLACE FUNCTION engram.read_dream_input(target uuid)
RETURNS TABLE(note_id uuid,brain_id uuid,embedding text,note_text text,merge_id uuid,sources jsonb,entity_checked boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    d engram.dream_runs;
    n integer;
BEGIN
    SELECT * INTO STRICT d FROM engram.dream_runs
    WHERE id=target AND status='running' AND read_at IS NULL FOR UPDATE;
    RETURN QUERY
        SELECT v.note_id,v.brain_id,v.embedding::text,v.text,v.merge_id,
            (SELECT jsonb_agg(jsonb_build_object(
                        'id',s.id,'label',s.display_label,'paths',coalesce(p.paths,ARRAY[]::text[])) ORDER BY s.id)
             FROM (SELECT DISTINCT np.source_id
                   FROM engram.note_provenance np WHERE np.note_id=v.note_id) cited
             JOIN engram.sources s ON s.id=cited.source_id
             LEFT JOIN engram.source_import_paths p ON p.source_id=s.id),
            coalesce(m.entity_checked,false)
        FROM engram.original_dream_vectors v LEFT JOIN engram.merges m ON m.id=v.merge_id
        WHERE (v.model_id,v.model_revision,v.pooling)=(d.model_id,d.model_revision,d.pooling)
        ORDER BY v.note_id;
    GET DIAGNOSTICS n = ROW_COUNT;
    UPDATE engram.dream_runs SET input_count=n,read_at=clock_timestamp() WHERE id=target;
END
$$;
