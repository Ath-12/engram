-- Input brain_id remains the observed assignment for policy 6 and stale checks.
SELECT singleton FROM engram.library_state WHERE singleton FOR UPDATE;
UPDATE engram.dream_runs SET status='stale',completed_at=clock_timestamp()
WHERE status='running';

ALTER TABLE engram.brains ADD COLUMN automatic boolean NOT NULL DEFAULT false;
ALTER TABLE engram.dream_staged_inputs ADD COLUMN target_brain_id uuid;
ALTER TABLE engram.dream_runs ADD COLUMN pending_brains jsonb;

-- Only committed rows count as cache hits. Null keys include temporary names.
CREATE TABLE engram.dream_brains (
    run_id uuid NOT NULL REFERENCES engram.dream_runs(id),
    brain_id uuid NOT NULL REFERENCES engram.brains(id),
    name text NOT NULL,
    centroid vector(384),
    label_key text CHECK (label_key ~ '^[0-9a-f]{64}$'),
    PRIMARY KEY (run_id,brain_id)
);
CREATE INDEX dream_brain_label_idx ON engram.dream_brains(label_key) WHERE label_key IS NOT NULL;
GRANT SELECT ON engram.brains, engram.dream_brains TO engram_dream;

-- Bind pgvector functions at migration time, even for non-public extension schemas.
CREATE VIEW engram.published_brain_centroids AS
SELECT h.run_id,h.brain_id,
       CASE WHEN vector_norm(avg(e.embedding))>0 THEN l2_normalize(avg(e.embedding)) END AS centroid
FROM engram.dream_memberships h
JOIN engram.dream_runs d ON d.id=h.run_id
JOIN engram.embeddings e ON e.note_id=h.note_id AND e.is_active
    AND (e.model_id,e.model_revision,e.pooling)=(d.model_id,d.model_revision,d.pooling)
GROUP BY h.run_id,h.brain_id;

CREATE FUNCTION engram.stage_dream_brains(target uuid, assignments jsonb, labels jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF jsonb_typeof(assignments) IS DISTINCT FROM 'object'
       OR jsonb_typeof(labels) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Invalid brain plan';
    END IF;
    UPDATE engram.dream_runs SET pending_brains=labels
    WHERE id=target AND status='running' AND staged_at IS NOT NULL
      AND pair_policy_version=6 AND pending_brains IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Dream run cannot stage brains'; END IF;

    -- One target per representative keeps every merge and its originals together.
    UPDATE engram.dream_staged_inputs
    SET target_brain_id=(assignments->>representative_id::text)::uuid
    WHERE run_id=target;
    IF (SELECT count(*) FROM jsonb_object_keys(assignments)) <>
       (SELECT count(DISTINCT representative_id) FROM engram.dream_staged_inputs WHERE run_id=target)
       OR EXISTS (
           SELECT FROM engram.dream_staged_inputs s JOIN engram.brains b ON b.id=s.brain_id
           WHERE s.run_id=target AND (s.target_brain_id IS NULL
              OR (NOT b.automatic AND b.name<>'Inbox' AND s.target_brain_id<>s.brain_id))
       ) THEN RAISE EXCEPTION 'Incomplete or invalid brain assignments'; END IF;

    -- Generated labels must cover exactly the automatic destinations. Names
    -- belonging to Inbox or independently managed brains cannot be overwritten.
    IF EXISTS (
        WITH proposed AS (
            SELECT DISTINCT s.target_brain_id AS id FROM engram.dream_staged_inputs s
            LEFT JOIN engram.brains b ON b.id=s.target_brain_id
            WHERE s.run_id=target AND (b.id IS NULL OR b.automatic)
        )
        SELECT FROM proposed p FULL JOIN jsonb_to_recordset(labels)
            AS x(id uuid,name text,label_key text) USING(id)
        WHERE p.id IS NULL OR x.id IS NULL OR x.name IS NULL OR length(btrim(x.name)) NOT BETWEEN 1 AND 80
           OR lower(btrim(x.name))='inbox' OR x.name ~ '[[:cntrl:]]'
    ) OR EXISTS (
        SELECT FROM engram.dream_staged_inputs s JOIN engram.brains b ON b.id=s.target_brain_id
        WHERE s.run_id=target AND NOT b.automatic AND b.name<>'Inbox' AND b.id<>s.brain_id
    ) THEN RAISE EXCEPTION 'Invalid dream labels or destination'; END IF;
END
$$;
REVOKE ALL ON FUNCTION engram.stage_dream_brains(uuid,jsonb,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION engram.stage_dream_brains(uuid,jsonb,jsonb) TO engram_dream;

-- Stay inside the existing publication lock, stale checks and expiry rollback.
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
    IF d.staged_at IS NULL OR d.pending_brains IS NULL OR d.pair_policy_version IS DISTINCT FROM 6 THEN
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
        INSERT INTO engram.brains(id,name,automatic)
        SELECT x.id,x.name,true FROM jsonb_to_recordset(d.pending_brains) AS x(id uuid,name text)
        ON CONFLICT (id) DO UPDATE SET name=excluded.name WHERE engram.brains.automatic;

        UPDATE engram.note_brain_memberships m SET brain_id=s.target_brain_id
        FROM engram.dream_staged_inputs s
        WHERE s.run_id=target AND s.note_id=m.note_id AND m.brain_id<>s.target_brain_id;

        INSERT INTO engram.dream_memberships(run_id,note_id,brain_id)
        SELECT target,representative_id,target_brain_id FROM engram.dream_staged_inputs
        WHERE run_id=target GROUP BY representative_id,target_brain_id HAVING count(*)=1;

        FOR batch IN
            SELECT representative_id,target_brain_id AS brain_id,array_agg(note_id ORDER BY note_id) AS inputs
            FROM engram.dream_staged_inputs WHERE run_id=target
            GROUP BY representative_id,target_brain_id HAVING count(*)>1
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
                UPDATE engram.note_brain_memberships SET brain_id=batch.brain_id
                WHERE note_id=result_id AND brain_id<>batch.brain_id;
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
        INSERT INTO engram.dream_brains(run_id,brain_id,name,centroid,label_key)
        SELECT c.run_id,c.brain_id,b.name,c.centroid,x.label_key
        FROM engram.published_brain_centroids c JOIN engram.brains b ON b.id=c.brain_id
        LEFT JOIN jsonb_to_recordset(d.pending_brains) AS x(id uuid,label_key text) ON x.id=c.brain_id
        WHERE c.run_id=target;

        INSERT INTO engram.claim_pair_verdicts
            (policy_version,left_note_id,right_note_id,input_digest,equivalent,verdict,rationale)
        SELECT d.pair_policy_version,v.left_note_id,v.right_note_id,decode(v.input_digest,'hex'),
               v.verdict='equivalent',v.verdict,v.rationale
        FROM jsonb_to_recordset(d.pending_pair_verdicts)
            AS v(left_note_id uuid,right_note_id uuid,input_digest text,verdict text,rationale text);

        -- Keep the original endpoints even when either belongs to a merge.
        -- Existing open and resolved records retain their identity and history.
        INSERT INTO engram.contradictions(left_note_id,right_note_id,rationale,detection_run_id)
        SELECT v.left_note_id,v.right_note_id,v.rationale,target
        FROM jsonb_to_recordset(d.pending_pair_verdicts)
            AS v(left_note_id uuid,right_note_id uuid,verdict text,rationale text)
        WHERE v.verdict='incompatible'
        ON CONFLICT (left_note_id,right_note_id) DO NOTHING;
        finished := clock_timestamp();
        IF d.expires_at <= finished THEN RAISE SQLSTATE 'PT014'; END IF;
        UPDATE engram.dream_runs SET status='succeeded',published_count=published,
            completed_at=finished,published_at=finished,pending_pair_verdicts=NULL,pending_brains=NULL WHERE id=target RETURNING * INTO d;
    EXCEPTION WHEN SQLSTATE 'PT014' THEN
        UPDATE engram.dream_runs SET status='failed',failure_code='expired',completed_at=clock_timestamp()
        WHERE id=target RETURNING * INTO d;
    END;
    RETURN d;
END
$$;
