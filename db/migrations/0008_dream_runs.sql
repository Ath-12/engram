-- Shared by retrieval and dreaming. Keep the predicates visible to the planner.
CREATE VIEW engram.note_refs_with_state AS
SELECT p.*, s.display_label, s.original_token_count, c.ordinal, c.heading, c.start_ms, c.end_ms,
    s.ingest_state='published' AND c.processing_state='complete'
    AND NOT EXISTS (SELECT FROM engram.source_retirements r WHERE r.source_id=s.id) AS searchable
FROM engram.note_provenance p
JOIN engram.sources s ON s.id=p.source_id
JOIN engram.chunks c ON c.id=p.chunk_id;

CREATE VIEW engram.eligible_note_vectors AS
SELECT m.brain_id, m.note_id, e.embedding, e.model_id, e.model_revision, e.pooling
FROM engram.note_brain_memberships m JOIN engram.embeddings e USING(note_id)
WHERE e.is_active
  AND EXISTS (SELECT FROM engram.note_refs_with_state r WHERE r.note_id=m.note_id AND r.searchable)
  AND NOT EXISTS (SELECT FROM engram.note_refs_with_state r WHERE r.note_id=m.note_id AND NOT r.searchable);

CREATE TABLE engram.dream_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    input_revision bigint NOT NULL,
    previous_run_id uuid REFERENCES engram.dream_runs(id),
    model_id text NOT NULL,
    model_revision text NOT NULL,
    pooling text NOT NULL,
    status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','succeeded','failed','stale')),
    started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL DEFAULT clock_timestamp() + interval '1 hour',
    read_at timestamptz,
    staged_at timestamptz,
    completed_at timestamptz,
    published_at timestamptz,
    input_count integer NOT NULL DEFAULT 0 CHECK (input_count >= 0),
    staged_count integer NOT NULL DEFAULT 0 CHECK (staged_count BETWEEN 0 AND input_count),
    published_count integer NOT NULL DEFAULT 0 CHECK (published_count BETWEEN 0 AND staged_count),
    failure_code text CHECK (failure_code IN ('expired','interrupted','worker_error')),
    CHECK ((status='running') = (completed_at IS NULL)),
    CHECK ((status='succeeded') = (published_at IS NOT NULL)),
    CHECK ((status='failed') = (failure_code IS NOT NULL)),
    CHECK (status='succeeded' OR published_count=0)
);
CREATE INDEX dream_expiry_idx ON engram.dream_runs(expires_at) WHERE status='running';
CREATE INDEX dream_previous_idx ON engram.dream_runs(previous_run_id);

CREATE TABLE engram.dream_memberships (
    run_id uuid NOT NULL REFERENCES engram.dream_runs(id),
    note_id uuid NOT NULL REFERENCES engram.memory_notes(id),
    brain_id uuid NOT NULL REFERENCES engram.brains(id),
    PRIMARY KEY(run_id, note_id)
);
CREATE INDEX dream_membership_note_idx ON engram.dream_memberships(note_id);
CREATE INDEX dream_membership_brain_idx ON engram.dream_memberships(brain_id);
ALTER TABLE engram.library_state ADD COLUMN published_dream_run_id uuid REFERENCES engram.dream_runs(id);

-- History retains withdrawn support. Consumers of the publication only see live notes.
CREATE VIEW engram.current_dream_memberships AS
SELECT m.run_id, m.note_id, m.brain_id
FROM engram.library_state s
JOIN engram.dream_runs d ON d.id=s.published_dream_run_id
JOIN engram.dream_memberships m ON m.run_id=d.id
JOIN engram.eligible_note_vectors v ON v.note_id=m.note_id
    AND (v.model_id,v.model_revision,v.pooling)=(d.model_id,d.model_revision,d.pooling);

CREATE FUNCTION engram.start_dream_run(model text, revision_id text, pool_method text)
RETURNS engram.dream_runs LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    INSERT INTO engram.dream_runs(input_revision,previous_run_id,model_id,model_revision,pooling)
    SELECT revision,published_dream_run_id,model,revision_id,pool_method FROM engram.library_state WHERE singleton
    RETURNING *;
$$;

CREATE FUNCTION engram.read_dream_input(target uuid)
RETURNS TABLE(note_id uuid,brain_id uuid,embedding text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    d engram.dream_runs;
    n integer;
BEGIN
    SELECT * INTO STRICT d FROM engram.dream_runs
    WHERE id=target AND status='running' AND read_at IS NULL FOR UPDATE;
    RETURN QUERY
        SELECT v.note_id,v.brain_id,v.embedding::text FROM engram.eligible_note_vectors v
        WHERE (v.model_id,v.model_revision,v.pooling)=(d.model_id,d.model_revision,d.pooling)
        ORDER BY v.note_id;
    GET DIAGNOSTICS n = ROW_COUNT;
    UPDATE engram.dream_runs SET input_count=n,read_at=clock_timestamp() WHERE id=target;
END
$$;

CREATE FUNCTION engram.stage_dream_memberships(target uuid, items jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    expected integer;
BEGIN
    SELECT input_count INTO STRICT expected FROM engram.dream_runs
    WHERE id=target AND status='running' AND read_at IS NOT NULL AND staged_at IS NULL FOR UPDATE;
    IF jsonb_array_length(items) IS DISTINCT FROM expected THEN
        RAISE EXCEPTION 'Incomplete dream snapshot';
    END IF;
    INSERT INTO engram.dream_memberships(run_id,note_id,brain_id)
    SELECT target,x.note_id,x.brain_id FROM jsonb_to_recordset(items) AS x(note_id uuid,brain_id uuid);
    UPDATE engram.dream_runs SET staged_count=expected,staged_at=clock_timestamp() WHERE id=target;
END
$$;

CREATE FUNCTION engram.publish_dream_run(target uuid)
RETURNS engram.dream_runs LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    d engram.dream_runs;
    library engram.library_state;
    finished timestamptz;
BEGIN
    -- Ingest and retirement update this same row. No lock is held during computation.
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
           SELECT FROM (SELECT note_id,brain_id FROM engram.dream_memberships WHERE run_id=target) staged
           FULL JOIN (SELECT note_id,brain_id FROM engram.eligible_note_vectors
               WHERE (model_id,model_revision,pooling)=(d.model_id,d.model_revision,d.pooling)) live
           USING(note_id,brain_id)
           WHERE staged.note_id IS NULL OR live.note_id IS NULL
       ) THEN
        UPDATE engram.dream_runs SET status='stale',completed_at=clock_timestamp()
        WHERE id=target RETURNING * INTO d;
        RETURN d;
    END IF;
    finished := clock_timestamp();
    IF d.expires_at <= finished THEN
        UPDATE engram.dream_runs SET status='failed',failure_code='expired',completed_at=finished
        WHERE id=target RETURNING * INTO d;
        RETURN d;
    END IF;
    UPDATE engram.library_state SET published_dream_run_id=target WHERE singleton;
    UPDATE engram.dream_runs SET status='succeeded',published_count=staged_count,
        completed_at=finished,published_at=finished WHERE id=target RETURNING * INTO d;
    RETURN d;
END
$$;

CREATE FUNCTION engram.fail_dream_run(target uuid, reason text)
RETURNS engram.dream_runs LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    d engram.dream_runs;
BEGIN
    -- A lost commit acknowledgement must never downgrade a published run.
    UPDATE engram.dream_runs SET status='failed',failure_code=reason,completed_at=clock_timestamp()
    WHERE id=target AND status='running';
    SELECT * INTO STRICT d FROM engram.dream_runs WHERE id=target;
    RETURN d;
END
$$;

CREATE FUNCTION engram.expire_dream_runs()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    UPDATE engram.dream_runs SET status='failed',failure_code='expired',completed_at=clock_timestamp()
    WHERE status='running' AND expires_at <= clock_timestamp();
$$;

REVOKE ALL ON FUNCTION engram.start_dream_run(text,text,text), engram.read_dream_input(uuid),
    engram.stage_dream_memberships(uuid,jsonb), engram.publish_dream_run(uuid),
    engram.fail_dream_run(uuid,text), engram.expire_dream_runs() FROM PUBLIC;
GRANT USAGE ON SCHEMA engram TO engram_dream;
GRANT SELECT ON engram.note_refs_with_state, engram.eligible_note_vectors TO engram_search;
GRANT SELECT ON engram.eligible_note_vectors, engram.dream_runs, engram.dream_memberships,
    engram.current_dream_memberships TO engram_dream;
GRANT SELECT(singleton,revision,published_dream_run_id) ON engram.library_state TO engram_dream;
GRANT EXECUTE ON FUNCTION engram.start_dream_run(text,text,text), engram.read_dream_input(uuid),
    engram.stage_dream_memberships(uuid,jsonb), engram.publish_dream_run(uuid),
    engram.fail_dream_run(uuid,text), engram.expire_dream_runs() TO engram_dream;
