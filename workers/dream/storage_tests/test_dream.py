"""The parent owns the isolated fixture. Python only gets the app connection."""
import json
import sys
from urllib.parse import urlsplit
from uuid import UUID

import psycopg
import pytest

from dream.bridge import generate
from dream.runner import build_snapshot, run_dream
from dream.store import Store


def fixture_client(action, target=None):
    request = json.dumps({"action": action, "id": str(target)})
    print("\n@@fixture " + request, flush=True)
    return json.loads(sys.stdin.readline())


@pytest.fixture(scope="session")
def store():
    config = json.loads(sys.stdin.readline())
    url = urlsplit(config["url"])
    if (url.hostname, url.path, url.username) != (
        "127.0.0.1", "/engram_dream_fixture", "engram_app"
    ):
        pytest.fail("Expected the disposable dream fixture")
    return Store(config["url"], config["model"])


@pytest.fixture
def db(store):
    fixture_client("reset")
    return store


def read_publication(db):
    with db.transaction() as conn:
        pointer = conn.execute("SELECT published_dream_run_id FROM engram.library_state").fetchone()[0]
        notes = conn.execute(
            "SELECT note_id,brain_id FROM engram.current_dream_memberships ORDER BY note_id"
        ).fetchall()
        return pointer, notes


def read_run(db, run_id):
    with db.transaction() as conn:
        conn.row_factory = psycopg.rows.dict_row
        return conn.execute("SELECT * FROM engram.dream_runs WHERE id=%s", (run_id,)).fetchone()


def stage(db):
    run = db.start_run()
    db.stage_memberships(run.id, build_snapshot(db.read_vectors(run.id), 384))
    return run.id


def test_reads_stored_vectors(db):
    note = fixture_client("add")
    run_id = db.start_run().id
    rows = db.read_vectors(run_id)
    assert len(rows) == 1
    assert rows[0].vector == [0.6, 0.8] + [0] * 382
    assert str(rows[0].note_id) == note["noteId"]
    assert str(rows[0].brain_id) == note["brainId"]
    db.stage_memberships(run_id, build_snapshot(rows, 384))
    db.publish_run(run_id)
    assert read_publication(db) == (run_id, [(rows[0].note_id, rows[0].brain_id)])
    assert db.read_vectors(db.start_run().id) == rows


def test_two_runs_record_two_rows(db):
    fixture_client("add")
    first, second = run_dream(db, 384), run_dream(db, 384)
    assert first.id != second.id
    with db.transaction() as conn:
        assert conn.execute("SELECT count(*) FROM engram.dream_runs").fetchone() == (2,)
    for run in (first, second):
        row = read_run(db, run.id)
        assert row["started_at"] <= row["completed_at"] == row["published_at"]
        assert row["input_count"] == row["staged_count"] == row["published_count"] == 1
        assert row["status"] == "succeeded"
    assert read_run(db, second.id)["previous_run_id"] == first.id
    assert read_publication(db)[0] == second.id


def test_staging_is_invisible_until_commit(db):
    run_dream(db, 384)
    prior = read_publication(db)
    fixture_client("add")
    pending = stage(db)
    assert read_publication(db) == prior
    with db.transaction() as conn:
        conn.execute("SELECT engram.publish_dream_run(%s)", (pending,))
        assert read_publication(db) == prior
        assert read_run(db, pending)["status"] == "running"
    pointer, notes = read_publication(db)
    assert pointer == pending and len(notes) == 1


def test_interruption_preserves_publication(db, monkeypatch):
    fixture_client("add")
    run_dream(db, 384)
    prior = read_publication(db)

    def interrupt(_):
        raise KeyboardInterrupt()

    monkeypatch.setattr(db, "publish_run", interrupt)
    run = run_dream(db, 384)
    assert run.status == "failed" and run.staged_count == 1
    assert read_run(db, run.id)["failure_code"] == "interrupted"
    assert read_publication(db) == prior


def test_publication_rollback_preserves_previous_run(db, monkeypatch):
    fixture_client("add")
    run_dream(db, 384)
    prior = read_publication(db)
    executed = []

    def abort(run_id):
        with db.transaction() as conn:
            result = conn.execute("SELECT status FROM engram.publish_dream_run(%s)", (run_id,))
            executed.append(result.fetchone()[0])
            conn.execute("SELECT 1/0")

    monkeypatch.setattr(db, "publish_run", abort)
    run = run_dream(db, 384)
    assert executed == ["succeeded"]
    assert run.status == "failed" and run.published_count == 0
    assert read_run(db, run.id)["completed_at"] is not None
    assert read_publication(db) == prior


def test_retirement_during_run(db):
    retired = fixture_client("add")
    survivor = fixture_client("add")
    prior = run_dream(db, 384)
    pending = stage(db)
    fixture_client("retire", retired["sourceId"])
    expected = (prior.id, [(UUID(survivor["noteId"]), UUID(survivor["brainId"]))])
    assert read_publication(db) == expected
    assert db.publish_run(pending).status == "stale"
    assert read_publication(db) == expected
    assert run_dream(db, 384).published_count == 1
    assert read_publication(db)[1] == expected[1]


def test_ingest_during_run(db):
    prior = run_dream(db, 384)
    pending = stage(db)
    fixture_client("add")
    assert db.publish_run(pending).status == "stale"
    assert read_publication(db) == (prior.id, [])


def test_revision_alone_invalidates_a_run(db):
    # Retirement still invalidates the snapshot if its note was already ineligible.
    note = fixture_client("add")
    fixture_client("inactive", note["noteId"])
    pending = stage(db)
    fixture_client("retire", note["sourceId"])
    assert db.publish_run(pending).status == "stale"
    assert read_publication(db) == (None, [])


def test_membership_drift_without_revision_change(db):
    note = fixture_client("add")
    pending = stage(db)
    fixture_client("inactive", note["noteId"])
    assert db.publish_run(pending).status == "stale"
    assert read_publication(db) == (None, [])


def test_stale_run_cannot_replace_newer_run(db):
    fixture_client("add")
    older, newer = stage(db), stage(db)
    assert read_run(db, older)["input_revision"] == read_run(db, newer)["input_revision"]
    assert db.publish_run(newer).status == "succeeded"
    assert db.publish_run(older).status == "stale"
    assert read_publication(db)[0] == newer
    assert read_run(db, older)["published_at"] is None


def test_retired_and_incomplete_notes_are_excluded(db):
    fixture_client("retire", fixture_client("add")["sourceId"])
    fixture_client("incomplete", fixture_client("add")["sourceId"])
    for kind in ("wrong_model", "inactive", "mixed"):
        fixture_client(kind, fixture_client("add")["noteId"])
    kept = fixture_client("add")
    assert run_dream(db, 384).input_count == 1
    assert read_publication(db)[1] == [(UUID(kept["noteId"]), UUID(kept["brainId"]))]


def test_empty_library_publication(db):
    run = run_dream(db, 384)
    assert run.status == "succeeded"
    assert run.input_count == run.staged_count == run.published_count == 0
    assert read_publication(db) == (run.id, [])


def test_abandoned_run_recovery(db):
    prior = run_dream(db, 384)
    abandoned, expired = stage(db), stage(db)
    for target in (abandoned, expired):
        fixture_client("expire", target)
    assert db.publish_run(expired).status == "failed"
    db.expire_runs()
    assert read_run(db, abandoned)["failure_code"] == "expired"
    assert db.publish_run(abandoned).status == "failed"
    assert read_publication(db)[0] == prior.id


def test_provider_round_trip(db):
    print(flush=True)
    assert generate("label", "synthetic") == {"label": "Outreach"}
    assert generate("claim_check", "synthetic") == {"verdict": "equivalent"}


def test_worker_role_is_restricted(db):
    with db.transaction() as conn:
        assert conn.execute("SELECT session_user,current_user").fetchone() == (
            "engram_app", "engram_dream"
        )
        with pytest.raises(psycopg.errors.InsufficientPrivilege), conn.transaction():
            conn.execute("UPDATE engram.library_state SET revision=revision+1")
