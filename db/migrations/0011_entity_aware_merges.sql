-- Older workers must not publish a plan staged under the old claim policy.
SELECT singleton FROM engram.library_state WHERE singleton FOR UPDATE;
UPDATE engram.dream_runs SET status='stale',completed_at=clock_timestamp()
WHERE status='running';

ALTER TABLE engram.merges ADD COLUMN entity_checked boolean NOT NULL DEFAULT false;
ALTER TABLE engram.merges ALTER COLUMN entity_checked SET DEFAULT true;

DROP FUNCTION engram.read_dream_input(uuid);
CREATE FUNCTION engram.read_dream_input(target uuid)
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
            (SELECT jsonb_agg(jsonb_build_object('id', s.id, 'label', s.display_label) ORDER BY s.id)
             FROM (
                 SELECT DISTINCT p.source_id
                 FROM engram.note_provenance p WHERE p.note_id=v.note_id
             ) cited JOIN engram.sources s ON s.id=cited.source_id),
            coalesce(m.entity_checked,false)
        FROM engram.original_dream_vectors v LEFT JOIN engram.merges m ON m.id=v.merge_id
        WHERE (v.model_id,v.model_revision,v.pooling)=(d.model_id,d.model_revision,d.pooling)
        ORDER BY v.note_id;
    GET DIAGNOSTICS n = ROW_COUNT;
    UPDATE engram.dream_runs SET input_count=n,read_at=clock_timestamp() WHERE id=target;
END
$$;

CREATE OR REPLACE FUNCTION engram.stage_dream_memberships(target uuid, items jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    expected integer;
BEGIN
    SELECT input_count INTO STRICT expected FROM engram.dream_runs
    WHERE id=target AND status='running' AND read_at IS NOT NULL AND staged_at IS NULL FOR UPDATE;
    IF jsonb_array_length(items) IS DISTINCT FROM expected THEN
        RAISE EXCEPTION 'Incomplete dream snapshot';
    END IF;
    INSERT INTO engram.dream_staged_inputs(run_id,note_id,brain_id,merge_id,representative_id)
    SELECT target,x.note_id,x.brain_id,x.merge_id,x.representative_id
    FROM jsonb_to_recordset(items) AS x(note_id uuid,brain_id uuid,merge_id uuid,representative_id uuid);

    -- The least UUID must be a member of its own group, and a previously
    -- entity-checked group can only be extended intact.
    IF EXISTS (
        SELECT FROM engram.dream_staged_inputs WHERE run_id=target
        GROUP BY representative_id
        HAVING count(DISTINCT brain_id)>1 OR representative_id<>(array_agg(note_id ORDER BY note_id))[1]
    ) OR EXISTS (
        SELECT FROM engram.dream_staged_inputs s JOIN engram.merges m ON m.id=s.merge_id
        WHERE s.run_id=target AND m.entity_checked
        GROUP BY merge_id HAVING count(DISTINCT representative_id)>1
    ) THEN
        RAISE EXCEPTION 'Invalid merge group';
    END IF;
    UPDATE engram.dream_runs SET staged_count=expected,staged_at=clock_timestamp() WHERE id=target;
END
$$;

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
            ELSE
                UPDATE engram.merges SET entity_checked=true
                WHERE result_note_id=result_id AND NOT entity_checked;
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

REVOKE ALL ON FUNCTION engram.read_dream_input(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION engram.read_dream_input(uuid) TO engram_dream;
