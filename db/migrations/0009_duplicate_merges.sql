-- Immutable lineage. A successful snapshot selects the live results, including
-- results reused from earlier runs. The producing run never changes.
CREATE TABLE engram.merges (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    result_note_id uuid UNIQUE NOT NULL REFERENCES engram.memory_notes(id),
    representative_note_id uuid NOT NULL REFERENCES engram.memory_notes(id),
    run_id uuid NOT NULL REFERENCES engram.dream_runs(id),
    input_fingerprint bytea UNIQUE NOT NULL CHECK (octet_length(input_fingerprint)=32),
    CHECK (representative_note_id <> result_note_id)
);
CREATE INDEX merges_run_idx ON engram.merges(run_id);
CREATE INDEX merges_representative_idx ON engram.merges(representative_note_id);

CREATE TABLE engram.merge_inputs (
    merge_id uuid NOT NULL REFERENCES engram.merges(id),
    input_note_id uuid NOT NULL REFERENCES engram.memory_notes(id),
    PRIMARY KEY(merge_id,input_note_id)
);
CREATE INDEX merge_inputs_note_idx ON engram.merge_inputs(input_note_id,merge_id);

-- Keep the complete input set separate from the (possibly smaller) output.
CREATE TABLE engram.dream_staged_inputs (
    run_id uuid NOT NULL REFERENCES engram.dream_runs(id),
    note_id uuid NOT NULL REFERENCES engram.memory_notes(id),
    brain_id uuid NOT NULL REFERENCES engram.brains(id),
    merge_id uuid REFERENCES engram.merges(id),
    representative_id uuid NOT NULL REFERENCES engram.memory_notes(id),
    PRIMARY KEY(run_id,note_id)
);
CREATE INDEX staged_representative_idx ON engram.dream_staged_inputs(run_id,representative_id);

-- Retain 0008's all-citations rule, independently of canonical visibility.
CREATE VIEW engram.supported_note_vectors AS
SELECT m.brain_id, m.note_id, e.embedding, e.model_id, e.model_revision, e.pooling
FROM engram.note_brain_memberships m JOIN engram.embeddings e USING(note_id)
WHERE e.is_active
  AND EXISTS (SELECT FROM engram.note_refs_with_state r WHERE r.note_id=m.note_id AND r.searchable)
  AND NOT EXISTS (SELECT FROM engram.note_refs_with_state r WHERE r.note_id=m.note_id AND NOT r.searchable);

-- A single retired citation withdraws the entire result. Also release its
-- inputs if a stored vector or assignment no longer matches the publication.
CREATE VIEW engram.active_merge_inputs AS
WITH supported AS (
    SELECT note_id,brain_id,model_id,model_revision,pooling FROM engram.supported_note_vectors
), published AS (
    SELECT m.id,m.result_note_id,h.brain_id,d.model_id,d.model_revision,d.pooling
    FROM engram.library_state l
    JOIN engram.dream_runs d ON d.id=l.published_dream_run_id
    JOIN engram.dream_memberships h ON h.run_id=d.id
    JOIN engram.merges m ON m.result_note_id=h.note_id
    JOIN supported v ON v.note_id=h.note_id AND v.brain_id=h.brain_id
        AND (v.model_id,v.model_revision,v.pooling)=(d.model_id,d.model_revision,d.pooling)
)
SELECT p.id AS merge_id,p.result_note_id,i.input_note_id
FROM published p JOIN engram.merge_inputs i ON i.merge_id=p.id
WHERE NOT EXISTS (
    SELECT FROM engram.merge_inputs j LEFT JOIN supported v
      ON v.note_id=j.input_note_id AND v.brain_id=p.brain_id
      AND (v.model_id,v.model_revision,v.pooling)=(p.model_id,p.model_revision,p.pooling)
    WHERE j.merge_id=p.id AND v.note_id IS NULL
);

CREATE OR REPLACE VIEW engram.eligible_note_vectors AS
WITH active AS (SELECT result_note_id,input_note_id FROM engram.active_merge_inputs)
SELECT v.* FROM engram.supported_note_vectors v
JOIN engram.memory_notes n ON n.id=v.note_id
WHERE CASE WHEN n.creation_method='merged'
    THEN v.note_id IN (SELECT result_note_id FROM active)
    ELSE v.note_id NOT IN (SELECT input_note_id FROM active) END;

-- Expand only members of the published snapshot. Later imports are immediately
-- searchable but do not become part of an older snapshot.
CREATE OR REPLACE VIEW engram.current_dream_memberships AS
WITH published AS (
    SELECT h.* FROM engram.library_state l
    JOIN engram.dream_memberships h ON h.run_id=l.published_dream_run_id
), candidates AS (
    SELECT * FROM published
    UNION ALL
    SELECT p.run_id,i.input_note_id,p.brain_id FROM published p
    JOIN engram.merges m ON m.result_note_id=p.note_id
    JOIN engram.merge_inputs i ON i.merge_id=m.id
)
SELECT c.run_id,c.note_id,c.brain_id
FROM candidates c JOIN engram.dream_runs d ON d.id=c.run_id
JOIN engram.eligible_note_vectors v ON v.note_id=c.note_id AND v.brain_id=c.brain_id
    AND (v.model_id,v.model_revision,v.pooling)=(d.model_id,d.model_revision,d.pooling);

CREATE VIEW engram.original_dream_vectors AS
SELECT v.*,n.text,a.merge_id FROM engram.supported_note_vectors v
JOIN engram.memory_notes n ON n.id=v.note_id AND n.creation_method<>'merged'
LEFT JOIN engram.active_merge_inputs a ON a.input_note_id=v.note_id;

-- The return shape now includes original wording and any published group.
DROP FUNCTION engram.read_dream_input(uuid);
CREATE FUNCTION engram.read_dream_input(target uuid)
RETURNS TABLE(note_id uuid,brain_id uuid,embedding text,note_text text,merge_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    d engram.dream_runs;
    n integer;
BEGIN
    SELECT * INTO STRICT d FROM engram.dream_runs
    WHERE id=target AND status='running' AND read_at IS NULL FOR UPDATE;
    RETURN QUERY
        SELECT v.note_id,v.brain_id,v.embedding::text,v.text,v.merge_id
        FROM engram.original_dream_vectors v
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
    -- published group can only be extended intact.
    IF EXISTS (
        SELECT FROM engram.dream_staged_inputs WHERE run_id=target
        GROUP BY representative_id
        HAVING count(DISTINCT brain_id)>1 OR representative_id<>(array_agg(note_id ORDER BY note_id))[1]
    ) OR EXISTS (
        SELECT FROM engram.dream_staged_inputs WHERE run_id=target AND merge_id IS NOT NULL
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
            fingerprint := sha256(convert_to(array_to_string(batch.inputs,','),'UTF8'));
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

REVOKE ALL ON FUNCTION engram.read_dream_input(uuid), engram.stage_dream_memberships(uuid,jsonb),
    engram.publish_dream_run(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION engram.read_dream_input(uuid), engram.stage_dream_memberships(uuid,jsonb),
    engram.publish_dream_run(uuid) TO engram_dream;
GRANT SELECT ON engram.merges, engram.merge_inputs TO engram_dream;
GRANT SELECT ON engram.active_merge_inputs TO engram_search;
