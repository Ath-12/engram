-- A staged run from an earlier policy cannot publish on the new schema.
SELECT singleton FROM engram.library_state WHERE singleton FOR UPDATE;
UPDATE engram.dream_runs SET status='stale',completed_at=clock_timestamp()
WHERE status='running';

CREATE TABLE engram.claim_pair_verdicts (
    policy_version integer NOT NULL CHECK (policy_version>0),
    left_note_id uuid NOT NULL REFERENCES engram.memory_notes(id),
    right_note_id uuid NOT NULL REFERENCES engram.memory_notes(id),
    input_digest bytea NOT NULL CHECK (octet_length(input_digest)=32),
    equivalent boolean NOT NULL,
    CHECK (left_note_id<right_note_id),
    PRIMARY KEY(policy_version,left_note_id,right_note_id,input_digest)
);
GRANT SELECT ON engram.claim_pair_verdicts TO engram_dream;

ALTER TABLE engram.dream_runs
    ADD COLUMN pair_policy_version integer CHECK (pair_policy_version>0),
    ADD COLUMN pending_pair_verdicts jsonb;

CREATE FUNCTION engram.stage_dream_pair_verdicts(target uuid, version integer, items jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    UPDATE engram.dream_runs SET pair_policy_version=version,pending_pair_verdicts=items
    WHERE id=target AND status='running' AND staged_at IS NOT NULL AND pair_policy_version IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Dream run cannot stage pair verdicts'; END IF;

    IF EXISTS (
        SELECT FROM jsonb_to_recordset(items) AS v(left_note_id uuid,right_note_id uuid)
        LEFT JOIN engram.dream_staged_inputs l ON l.run_id=target AND l.note_id=v.left_note_id
        LEFT JOIN engram.dream_staged_inputs r ON r.run_id=target AND r.note_id=v.right_note_id
        WHERE l.note_id IS NULL OR r.note_id IS NULL OR l.brain_id<>r.brain_id
    ) THEN RAISE EXCEPTION 'Pair verdict outside dream inputs'; END IF;
END
$$;

REVOKE ALL ON FUNCTION engram.stage_dream_pair_verdicts(uuid,integer,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION engram.stage_dream_pair_verdicts(uuid,integer,jsonb) TO engram_dream;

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

    -- The least UUID must be a member of its same-brain group.
    IF EXISTS (
        SELECT FROM engram.dream_staged_inputs WHERE run_id=target
        GROUP BY representative_id
        HAVING count(DISTINCT brain_id)>1 OR representative_id<>(array_agg(note_id ORDER BY note_id))[1]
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
    IF d.staged_at IS NULL OR d.pair_policy_version IS NULL THEN
        RAISE EXCEPTION 'Missing dream snapshot or claim policy';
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
        INSERT INTO engram.claim_pair_verdicts
            (policy_version,left_note_id,right_note_id,input_digest,equivalent)
        SELECT d.pair_policy_version,v.left_note_id,v.right_note_id,decode(v.input_digest,'hex'),v.equivalent
        FROM jsonb_to_recordset(d.pending_pair_verdicts)
            AS v(left_note_id uuid,right_note_id uuid,input_digest text,equivalent boolean)
        ON CONFLICT DO NOTHING;
        finished := clock_timestamp();
        IF d.expires_at <= finished THEN RAISE SQLSTATE 'PT014'; END IF;
        UPDATE engram.dream_runs SET status='succeeded',published_count=published,
            completed_at=finished,published_at=finished,pending_pair_verdicts=NULL WHERE id=target RETURNING * INTO d;
    EXCEPTION WHEN SQLSTATE 'PT014' THEN
        UPDATE engram.dream_runs SET status='failed',failure_code='expired',completed_at=clock_timestamp()
        WHERE id=target RETURNING * INTO d;
    END;
    RETURN d;
END
$$;
