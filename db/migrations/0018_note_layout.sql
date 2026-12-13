-- An in-flight run made by an older worker lacks a layout plan.
SELECT singleton FROM engram.library_state WHERE singleton FOR UPDATE;
UPDATE engram.dream_runs SET status='stale',completed_at=clock_timestamp()
WHERE status='running';

ALTER TABLE engram.dream_runs ADD COLUMN pending_layout jsonb;

CREATE TABLE engram.note_layout (
    run_id uuid NOT NULL,
    note_id uuid NOT NULL,
    representative_id uuid NOT NULL REFERENCES engram.memory_notes(id),
    layout_version integer NOT NULL CHECK (layout_version > 0),
    vector_digest bytea NOT NULL CHECK (octet_length(vector_digest)=32),
    x double precision NOT NULL CHECK (abs(x) < 'Infinity'::double precision),
    y double precision NOT NULL CHECK (abs(y) < 'Infinity'::double precision),
    z double precision NOT NULL CHECK (abs(z) < 'Infinity'::double precision),
    PRIMARY KEY (run_id,note_id),
    UNIQUE (run_id,representative_id),
    FOREIGN KEY (run_id,note_id) REFERENCES engram.dream_memberships(run_id,note_id)
);

-- Align against the run's captured predecessor, which is checked again at publication.
CREATE FUNCTION engram.read_previous_dream_layout(target uuid, version integer)
RETURNS TABLE(representative_id uuid,vector_digest bytea,x double precision,y double precision,z double precision)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT p.representative_id,p.vector_digest,p.x,p.y,p.z
    FROM engram.dream_runs d
    JOIN engram.dream_runs previous ON previous.id=d.previous_run_id
        AND (previous.model_id,previous.model_revision,previous.pooling)=(d.model_id,d.model_revision,d.pooling)
    JOIN engram.note_layout p ON p.run_id=previous.id AND p.layout_version=version
    WHERE d.id=target AND d.status='running' AND d.read_at IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION engram.read_previous_dream_layout(uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION engram.read_previous_dream_layout(uuid,integer) TO engram_dream;

-- Reuse the existing staging capability for the combined brain and layout plan.
CREATE OR REPLACE FUNCTION engram.stage_dream_brains(target uuid, assignments jsonb, labels jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    names jsonb := labels->'names';
BEGIN
    IF jsonb_typeof(assignments) IS DISTINCT FROM 'object'
       OR jsonb_typeof(names) IS DISTINCT FROM 'array'
       OR jsonb_typeof(labels->'points') IS DISTINCT FROM 'array'
       OR jsonb_typeof(labels->'layout_version') IS DISTINCT FROM 'number'
       OR (labels->>'layout_version')::integer <= 0 THEN
        RAISE EXCEPTION 'Invalid brain or layout plan';
    END IF;
    UPDATE engram.dream_runs SET pending_brains=names, pending_layout=labels-'names'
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
        SELECT FROM proposed p FULL JOIN jsonb_to_recordset(names)
            AS x(id uuid,name text,label_key text) USING(id)
        WHERE p.id IS NULL OR x.id IS NULL OR x.name IS NULL OR length(btrim(x.name)) NOT BETWEEN 1 AND 80
           OR lower(btrim(x.name))='inbox' OR x.name ~ '[[:cntrl:]]'
    ) OR EXISTS (
        SELECT FROM engram.dream_staged_inputs s JOIN engram.brains b ON b.id=s.target_brain_id
        WHERE s.run_id=target AND NOT b.automatic AND b.name<>'Inbox' AND b.id<>s.brain_id
    ) THEN RAISE EXCEPTION 'Invalid dream labels or destination'; END IF;

    IF jsonb_array_length(labels->'points') <>
       (SELECT count(DISTINCT representative_id) FROM engram.dream_staged_inputs WHERE run_id=target)
       OR EXISTS (
           SELECT FROM (SELECT DISTINCT representative_id FROM engram.dream_staged_inputs WHERE run_id=target) r
           FULL JOIN jsonb_to_recordset(labels->'points') AS p(
               representative_id uuid,digest text,x double precision,y double precision,z double precision
           ) USING(representative_id)
           WHERE r.representative_id IS NULL OR p.representative_id IS NULL
              OR p.digest IS NULL OR p.digest !~ '^[0-9a-f]{64}$'
              OR (abs(p.x) < 'Infinity'::double precision
                  AND abs(p.y) < 'Infinity'::double precision
                  AND abs(p.z) < 'Infinity'::double precision) IS NOT TRUE
       ) THEN RAISE EXCEPTION 'Incomplete or invalid dream layout'; END IF;
END
$$;

-- Keep the coordinate inserts inside the publication and expiry boundary.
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
    positioned integer;
BEGIN
    SELECT * INTO STRICT library FROM engram.library_state WHERE singleton FOR UPDATE;
    SELECT * INTO STRICT d FROM engram.dream_runs WHERE id=target FOR UPDATE;
    IF d.status <> 'running' THEN
        RETURN d;
    END IF;
    IF d.staged_at IS NULL OR d.pending_brains IS NULL OR d.pending_layout IS NULL
       OR d.pair_policy_version IS DISTINCT FROM 6 THEN
        RAISE EXCEPTION 'Missing dream snapshot, layout or claim policy';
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
        -- Canonical IDs are known only after creating or reusing the merge results.
        INSERT INTO engram.note_layout(run_id,note_id,representative_id,layout_version,vector_digest,x,y,z)
        SELECT target,h.note_id,p.representative_id,(d.pending_layout->>'layout_version')::integer,
               decode(p.digest,'hex'),p.x,p.y,p.z
        FROM engram.dream_memberships h
        LEFT JOIN engram.merges m ON m.result_note_id=h.note_id
        JOIN jsonb_to_recordset(d.pending_layout->'points') AS p(
            representative_id uuid,digest text,x double precision,y double precision,z double precision
        ) ON p.representative_id=coalesce(m.representative_note_id,h.note_id)
        WHERE h.run_id=target;
        GET DIAGNOSTICS positioned = ROW_COUNT;
        IF positioned <> published THEN RAISE EXCEPTION 'Incomplete published dream layout'; END IF;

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
            completed_at=finished,published_at=finished,pending_pair_verdicts=NULL,pending_brains=NULL,
            pending_layout=NULL WHERE id=target RETURNING * INTO d;
    EXCEPTION WHEN SQLSTATE 'PT014' THEN
        UPDATE engram.dream_runs SET status='failed',failure_code='expired',completed_at=clock_timestamp()
        WHERE id=target RETURNING * INTO d;
    END;
    RETURN d;
END
$$;

-- When a merge is withdrawn, its independently eligible inputs inherit its point
-- until a new publication. The live membership join filters all candidates.
CREATE VIEW engram.current_note_layout AS
WITH published AS (
    SELECT p.run_id,p.note_id,p.x,p.y,p.z
    FROM engram.library_state l
    JOIN engram.note_layout p ON p.run_id=l.published_dream_run_id
), candidates AS (
    SELECT * FROM published
    UNION ALL
    SELECT p.run_id,i.input_note_id,p.x,p.y,p.z
    FROM published p
    JOIN engram.merges m ON m.result_note_id=p.note_id
    JOIN engram.merge_inputs i ON i.merge_id=m.id
)
SELECT c.run_id,c.note_id,h.brain_id,c.x,c.y,c.z
FROM candidates c JOIN engram.current_dream_memberships h USING(run_id,note_id);
GRANT SELECT ON engram.current_note_layout TO engram_search;
