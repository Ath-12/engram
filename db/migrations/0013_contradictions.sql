-- Pending boolean decisions do not distinguish unrelated and incompatible claims.
SELECT singleton FROM engram.library_state WHERE singleton FOR UPDATE;
UPDATE engram.dream_runs SET status='stale',completed_at=clock_timestamp()
WHERE status='running';

ALTER TABLE engram.dream_runs ADD COLUMN deferred_count integer NOT NULL DEFAULT 0
    CHECK (deferred_count >= 0);
ALTER TABLE engram.claim_pair_verdicts
    ADD COLUMN verdict text,
    ADD COLUMN rationale text,
    ADD CHECK (policy_version < 3 OR (
        verdict IS NOT NULL AND verdict IN ('equivalent','unrelated','incompatible')
        AND equivalent = (verdict='equivalent')
        AND CASE WHEN verdict='incompatible'
            THEN rationale IS NOT NULL AND rationale ~ '[^[:space:]]' AND length(rationale)<=400
            ELSE rationale IS NULL END
    ));

DROP FUNCTION engram.stage_dream_pair_verdicts(uuid,integer,jsonb);
CREATE FUNCTION engram.stage_dream_pair_verdicts(target uuid, version integer, items jsonb, deferred integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF version IS DISTINCT FROM 3 OR jsonb_typeof(items) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Invalid claim policy or decisions';
    END IF;
    UPDATE engram.dream_runs SET pair_policy_version=version,pending_pair_verdicts=items,deferred_count=deferred
    WHERE id=target AND status='running' AND staged_at IS NOT NULL AND pair_policy_version IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Dream run cannot stage pair verdicts'; END IF;

    IF EXISTS (
        SELECT FROM jsonb_to_recordset(items) AS v(left_note_id uuid,right_note_id uuid,verdict text)
        LEFT JOIN engram.dream_staged_inputs l ON l.run_id=target AND l.note_id=v.left_note_id
        LEFT JOIN engram.dream_staged_inputs r ON r.run_id=target AND r.note_id=v.right_note_id
        WHERE l.note_id IS NULL OR r.note_id IS NULL OR l.brain_id<>r.brain_id OR l.note_id>=r.note_id
           OR (v.verdict<>'equivalent' AND l.representative_id=r.representative_id)
    ) THEN RAISE EXCEPTION 'Pair verdict outside dream inputs or inconsistent with merge'; END IF;
END
$$;
REVOKE ALL ON FUNCTION engram.stage_dream_pair_verdicts(uuid,integer,jsonb,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION engram.stage_dream_pair_verdicts(uuid,integer,jsonb,integer) TO engram_dream;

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
    IF d.staged_at IS NULL OR d.pair_policy_version IS DISTINCT FROM 3 THEN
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
            completed_at=finished,published_at=finished,pending_pair_verdicts=NULL WHERE id=target RETURNING * INTO d;
    EXCEPTION WHEN SQLSTATE 'PT014' THEN
        UPDATE engram.dream_runs SET status='failed',failure_code='expired',completed_at=clock_timestamp()
        WHERE id=target RETURNING * INTO d;
    END;
    RETURN d;
END
$$;

-- Project flags through the same live lineage as search. Both sides must still
-- be searchable. A resolved disagreement takes precedence over redundant flags
-- between the same two displayed claims while their originals remain merged.
CREATE VIEW engram.visible_contradictions AS
WITH lineage AS (
    SELECT input_note_id,result_note_id FROM engram.active_merge_inputs
    UNION ALL
    SELECT previous_note_id,result_note_id FROM engram.superseded_merge_results
), mapped AS (
    SELECT f.id, f.status, f.rationale, d.started_at,
        coalesce(l.result_note_id,f.left_note_id) AS a,
        coalesce(r.result_note_id,f.right_note_id) AS b
    FROM engram.contradictions f
    LEFT JOIN lineage l ON l.input_note_id=f.left_note_id
    LEFT JOIN lineage r ON r.input_note_id=f.right_note_id
    LEFT JOIN engram.dream_runs d ON d.id=f.detection_run_id
), pairs AS (
    SELECT DISTINCT ON (least(a,b), greatest(a,b))
        id,status,rationale,least(a,b) AS left_note_id,greatest(a,b) AS right_note_id
    FROM mapped WHERE a<>b
    ORDER BY least(a,b), greatest(a,b), (status='resolved') DESC, started_at NULLS FIRST, id
)
SELECT p.id,p.rationale,p.left_note_id,p.right_note_id,l.model_id,l.model_revision,l.pooling
FROM pairs p
JOIN engram.eligible_note_vectors l ON l.note_id=p.left_note_id
JOIN engram.eligible_note_vectors r ON r.note_id=p.right_note_id
    AND (l.model_id,l.model_revision,l.pooling)=(r.model_id,r.model_revision,r.pooling)
WHERE p.status='open';
GRANT SELECT ON engram.visible_contradictions TO engram_search, engram_app;

CREATE FUNCTION engram.resolve_contradiction(target uuid, reason text)
RETURNS TABLE(id uuid,resolved_at timestamptz) LANGUAGE sql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
    UPDATE engram.contradictions f
    SET status='resolved',resolution=reason,resolved_at=clock_timestamp()
    WHERE f.id=target AND f.status='open' AND reason ~ '[^[:space:]]'
    RETURNING f.id,f.resolved_at
$$;
REVOKE ALL ON FUNCTION engram.resolve_contradiction(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION engram.resolve_contradiction(uuid,text) TO engram_app;
