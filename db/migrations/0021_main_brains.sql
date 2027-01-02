-- Main brains belong to the person. They are a layer above engram.brains, which
-- the dream cycle makes and names. The dream role gets no access to them.
CREATE TABLE engram.main_brains (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (name ~ '\S'),
    description text NOT NULL CHECK (description ~ '\S'),
    position integer NOT NULL CHECK (position > 0),
    removed_at timestamptz
);
CREATE UNIQUE INDEX main_brains_name_idx ON engram.main_brains (lower(name))
    WHERE removed_at IS NULL;

-- One row per sorting file that was applied. Undoing it hides its choices.
CREATE TABLE engram.main_brain_runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    undone_at timestamptz
);

-- Every choice is kept, and the newest one counts. No main brain means that
-- the note was looked at and stays Unsorted. Choices are stored for original
-- notes only, so they survive when the dream merges or splits notes.
CREATE TABLE engram.main_brain_choices (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    note_id uuid NOT NULL REFERENCES engram.memory_notes(id),
    main_brain_id uuid REFERENCES engram.main_brains(id),
    chosen_by text NOT NULL CHECK (chosen_by IN ('hand', 'file', 'agent')),
    run_id uuid REFERENCES engram.main_brain_runs(id),
    CHECK ((chosen_by = 'file') = (run_id IS NOT NULL))
);
CREATE INDEX main_brain_choices_note_idx ON engram.main_brain_choices (note_id, id DESC);
CREATE INDEX main_brain_choices_run_idx ON engram.main_brain_choices (run_id);

-- The main brain of each note that has a choice. chosen_brain_id stays when the
-- main brain is removed, and main_brain_id is then empty.
CREATE VIEW engram.note_main_brains AS
WITH current_choices AS (
    SELECT DISTINCT ON (c.note_id) c.note_id, c.id, c.main_brain_id, c.chosen_by
    FROM engram.main_brain_choices c LEFT JOIN engram.main_brain_runs r ON r.id = c.run_id
    WHERE r.undone_at IS NULL
    ORDER BY c.note_id, c.id DESC
), merged AS (
    SELECT m.result_note_id, c.*,
        -- The newest hand choice wins. Otherwise the original whose wording is
        -- shown decides, and then the newest choice.
        row_number() OVER (PARTITION BY m.id ORDER BY c.chosen_by = 'hand' DESC,
            c.chosen_by <> 'hand' AND c.note_id = m.representative_note_id DESC, c.id DESC) AS place,
        count(*) FILTER (WHERE c.main_brain_id IS NULL) OVER (PARTITION BY m.id) AS unsorted,
        min(c.main_brain_id::text) OVER (PARTITION BY m.id) AS lowest,
        max(c.main_brain_id::text) OVER (PARTITION BY m.id) AS highest
    FROM engram.merges m
    JOIN engram.merge_inputs i ON i.merge_id = m.id
    JOIN current_choices c ON c.note_id = i.input_note_id
), resolved AS (
    SELECT note_id, main_brain_id, chosen_by, false AS originals_differ FROM current_choices
    UNION ALL
    SELECT result_note_id, main_brain_id, chosen_by,
        lowest IS DISTINCT FROM highest OR (unsorted > 0 AND lowest IS NOT NULL)
    FROM merged WHERE place = 1
)
SELECT r.note_id, b.id AS main_brain_id, r.main_brain_id AS chosen_brain_id,
    r.chosen_by, r.originals_differ
FROM resolved r LEFT JOIN engram.main_brains b ON b.id = r.main_brain_id AND b.removed_at IS NULL;

REVOKE ALL ON engram.main_brains, engram.main_brain_runs, engram.main_brain_choices,
    engram.note_main_brains FROM PUBLIC, engram_app, engram_search, engram_dream;
GRANT SELECT ON engram.main_brains, engram.note_main_brains TO engram_app, engram_search;
GRANT SELECT ON engram.main_brain_runs, engram.main_brain_choices TO engram_app;
GRANT INSERT ON engram.main_brains, engram.main_brain_runs, engram.main_brain_choices TO engram_app;
GRANT UPDATE (name, description, position, removed_at) ON engram.main_brains TO engram_app;
GRANT UPDATE (undone_at) ON engram.main_brain_runs TO engram_app;
