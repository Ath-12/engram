-- Give existing merges the same key as future publications. Their producing
-- runs record the configuration used for the copied vector.
UPDATE engram.merges m
SET input_fingerprint=sha256(convert_to(configured.key::text,'UTF8'))
FROM (
    SELECT old.id, jsonb_build_array(d.model_id,d.model_revision,d.pooling,
        array_agg(i.input_note_id ORDER BY i.input_note_id)) AS key
    FROM engram.merges old
    JOIN engram.dream_runs d ON d.id=old.run_id
    JOIN engram.merge_inputs i ON i.merge_id=old.id
    GROUP BY old.id,d.id
) configured
WHERE configured.id=m.id;

CREATE OR REPLACE FUNCTION engram.publish_dream_run(target uuid)
RETURNS engram.dream_runs LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    d engram.dream_runs;
    library engram.library_state;
    batch record;
    result_id uuid;
    new_merge uuid;
    fingerprint bytea;
    finished timestamptz;
    published integer;
BEGIN
    SELECT * INTO STRICT library FROM engram.library_state WHERE singleton FOR UPDATE;
    SELECT * INTO STRICT d FROM engram.dream_runs WHERE id=target FOR UPDATE;
    IF d.status <> 'running' THEN
        RETURN d;
    END IF;
    IF d.staged_at IS NULL THEN
        RAISE EXCEPTION 'Missing dream snapshot';
    END IF;
    IF library.revision <> d.input_revision
       OR library.published_dream_run_id IS DISTINCT FROM d.previous_run_id
       OR EXISTS (
           SELECT FROM (SELECT note_id,brain_id,merge_id FROM engram.dream_staged_inputs WHERE run_id=target) staged
           FULL JOIN (SELECT note_id,brain_id,merge_id FROM engram.original_dream_vectors
               WHERE (model_id,model_revision,pooling)=(d.model_id,d.model_revision,d.pooling)) live
           USING(note_id,brain_id)
           WHERE staged.note_id IS NULL OR live.note_id IS NULL
              OR staged.merge_id IS DISTINCT FROM live.merge_id
       ) THEN
        UPDATE engram.dream_runs SET status='stale',completed_at=clock_timestamp()
        WHERE id=target RETURNING * INTO d;
        RETURN d;
    END IF;

    -- No derived data is written before the lock and stale check. Roll back
    -- the entire result set if the run expires while copying the groups.
    BEGIN
        IF d.expires_at <= clock_timestamp() THEN RAISE SQLSTATE 'PT014'; END IF;
        INSERT INTO engram.dream_memberships(run_id,note_id,brain_id)
        SELECT target,representative_id,brain_id FROM engram.dream_staged_inputs
        WHERE run_id=target GROUP BY representative_id,brain_id HAVING count(*)=1;

        FOR batch IN
            SELECT representative_id,brain_id,array_agg(note_id ORDER BY note_id) AS inputs
            FROM engram.dream_staged_inputs WHERE run_id=target
            GROUP BY representative_id,brain_id HAVING count(*)>1
        LOOP
            fingerprint := sha256(convert_to(
                jsonb_build_array(d.model_id,d.model_revision,d.pooling,batch.inputs)::text,'UTF8'));
            SELECT result_note_id INTO result_id FROM engram.merges WHERE input_fingerprint=fingerprint;
            IF NOT FOUND THEN
                INSERT INTO engram.memory_notes(text,creation_method)
                SELECT text,'merged' FROM engram.memory_notes WHERE id=batch.representative_id
                RETURNING id INTO STRICT result_id;

                INSERT INTO engram.embeddings(note_id,model_id,model_revision,pooling,embedding)
                SELECT result_id,model_id,model_revision,pooling,embedding FROM engram.embeddings
                WHERE note_id=batch.representative_id AND is_active
                  AND (model_id,model_revision,pooling)=(d.model_id,d.model_revision,d.pooling);
                IF NOT FOUND THEN RAISE EXCEPTION 'Missing representative vector'; END IF;

                INSERT INTO engram.note_provenance(note_id,source_id,chunk_id,span_start_byte,span_end_byte)
                SELECT DISTINCT result_id,source_id,chunk_id,span_start_byte,span_end_byte
                FROM engram.note_provenance WHERE note_id=ANY(batch.inputs);

                INSERT INTO engram.note_brain_memberships(note_id,brain_id) VALUES(result_id,batch.brain_id);
                INSERT INTO engram.merges(result_note_id,representative_note_id,run_id,input_fingerprint)
                VALUES(result_id,batch.representative_id,target,fingerprint) RETURNING id INTO new_merge;
                INSERT INTO engram.merge_inputs(merge_id,input_note_id)
                SELECT new_merge,unnest(batch.inputs);
            END IF;
            INSERT INTO engram.dream_memberships(run_id,note_id,brain_id) VALUES(target,result_id,batch.brain_id);
        END LOOP;

        -- Check the proposed pointer inside this transaction. A historical
        -- fingerprint alone does not guarantee a still-usable result vector.
        UPDATE engram.library_state SET published_dream_run_id=target WHERE singleton;
        IF EXISTS (
            SELECT note_id,brain_id FROM engram.dream_memberships WHERE run_id=target
            EXCEPT SELECT note_id,brain_id FROM engram.current_dream_memberships
        ) THEN
            RAISE EXCEPTION 'Dream result is no longer eligible';
        END IF;
        SELECT count(*) INTO published FROM engram.dream_memberships WHERE run_id=target;
        finished := clock_timestamp();
        IF d.expires_at <= finished THEN RAISE SQLSTATE 'PT014'; END IF;
        UPDATE engram.dream_runs SET status='succeeded',published_count=published,
            completed_at=finished,published_at=finished WHERE id=target RETURNING * INTO d;
    EXCEPTION WHEN SQLSTATE 'PT014' THEN
        UPDATE engram.dream_runs SET status='failed',failure_code='expired',completed_at=clock_timestamp()
        WHERE id=target RETURNING * INTO d;
    END;
    RETURN d;
END
$$;

-- A historical result can stand for the current result only if the current
-- group contains every original it represented.
CREATE VIEW engram.superseded_merge_results AS
SELECT historical.result_note_id AS previous_note_id, current_merge.result_note_id
FROM engram.merges historical
JOIN engram.active_merge_inputs current_merge
    ON current_merge.input_note_id=historical.representative_note_id
WHERE historical.result_note_id<>current_merge.result_note_id
AND NOT EXISTS (
    SELECT FROM engram.merge_inputs previous_input
    WHERE previous_input.merge_id=historical.id
    AND NOT EXISTS (
        SELECT FROM engram.merge_inputs current_input
        WHERE current_input.merge_id=current_merge.merge_id
          AND current_input.input_note_id=previous_input.input_note_id
    )
);

GRANT SELECT ON engram.superseded_merge_results TO engram_search;
