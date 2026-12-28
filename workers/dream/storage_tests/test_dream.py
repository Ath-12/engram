"""The parent owns the isolated fixture. Python only gets the app connection."""
import json
import math
from dataclasses import replace
import sys
from unittest.mock import Mock
from urllib.parse import urlsplit
from uuid import UUID

import psycopg
import pytest
from psycopg.types.json import Jsonb

from dream.bridge import generate
from dream.runner import build_snapshot, run_dream
from dream.clustering import plan_brains
from dream.layout import LayoutSettings, plan_layout
from dream.merges import pair_key
from dream.store import CLAIM_POLICY_VERSION, Store, PairVerdict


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


def read_layout(db):
    with db.transaction() as conn:
        conn.execute("SET LOCAL ROLE engram_search")
        return conn.execute("TABLE engram.current_note_layout ORDER BY note_id").fetchall()


def test_upgrade_rechecks_legacy_merge_and_reuses_accepted_result(store):
    legacy, = fixture_client("history")
    assert read_layout(store) == []
    first = run_dream(store, 384)
    assert first.published_count == 1
    assert fixture_client("calls") == 2
    assert fixture_client("history") == [legacy]
    point, = read_layout(store)
    assert point[:2] == (first.id, UUID(legacy["result_note_id"]))
    assert run_dream(store, 384).published_count == 1
    assert fixture_client("calls") == 2


def test_coordinates_merge_rerun_and_restore(db, monkeypatch):
    a, b, other = seed("a", "b", "other")
    first = run_dream(db, 384)
    assert first.status == "succeeded" and first.published_count == 2
    published = read_layout(db)
    assert len(published) == 2
    assert [(row[1], row[2]) for row in published] == read_publication(db)[1]
    assert all(row[0] == first.id and all(map(math.isfinite, row[3:])) for row in published)
    merge, = fixture_client("history")
    result = UUID(merge["result_note_id"])
    assert {row[1] for row in published} == {result, UUID(other["noteId"])}

    provider = Mock(side_effect=AssertionError("unchanged rerun called provider"))
    monkeypatch.setattr("dream.bridge.generate", provider)
    second = run_dream(db, 384)
    assert second.status == "succeeded"
    provider.assert_not_called()
    assert read_layout(db) == [(second.id, *row[1:]) for row in published]

    fixture_client("retire", a["sourceId"])
    visible = read_layout(db)
    assert [(row[1], row[2]) for row in visible] == read_publication(db)[1]
    inherited = next(row for row in visible if row[1] == UUID(b["noteId"]))
    assert inherited[3:] == next(row[3:] for row in published if row[1] == result)


def test_coordinates_retirement_hides_published_point(db):
    note = fixture_client("add")
    run = run_dream(db, 384)
    assert read_layout(db) == [(run.id, UUID(note["noteId"]), UUID(note["brainId"]), 0, 0, 0)]
    fixture_client("retire", note["sourceId"])
    assert read_layout(db) == []
    assert read_publication(db)[0] == run.id


def test_coordinates_keep_surviving_points_when_append_changes_representative(db):
    duplicate, original = sorted(seed("a", "b"), key=lambda note: note["noteId"])
    duplicate_id = UUID(duplicate["noteId"])
    original_id = UUID(original["noteId"])
    # Reserve the lower UUID without making that vector eligible for the first run.
    fixture_client("inactive", duplicate_id)
    stable_ids = {
        UUID(note["noteId"]) for note in (fixture_client("add"), *seed("other"))
    }
    first = run_dream(db, 384)
    assert first.status == "succeeded"
    before = {row[1]: row[3:] for row in read_layout(db)}
    assert before.keys() == stable_ids | {original_id}

    with db.transaction() as conn:
        conn.execute("RESET ROLE")
        assert conn.execute("UPDATE engram.embeddings SET is_active=true WHERE note_id=%s",
                            (duplicate_id,)).rowcount == 1
    independent, = seed("qualified")
    second = run_dream(db, 384)
    assert second.status == "succeeded"
    merge, = fixture_client("history")
    assert merge["representative_note_id"] == str(duplicate_id)
    after = {row[1]: row[3:] for row in read_layout(db)}
    assert after.keys() == stable_ids | {UUID(merge["result_note_id"]), UUID(independent["noteId"])}
    assert {note: after[note] for note in stable_ids} == {note: before[note] for note in stable_ids}


def test_coordinates_older_run_cannot_replace_winner(db):
    fixture_client("add")
    assert run_dream(db, 384).status == "succeeded"
    older, newer = stage(db), stage(db)
    assert db.publish_run(newer).status == "succeeded"
    winning = read_layout(db)
    assert winning[0][0] == newer
    assert db.publish_run(older).status == "stale"
    assert read_layout(db) == winning
    assert fixture_client("layout-history-count", older) == 0


def test_coordinates_commit_with_snapshot_and_roll_back(db):
    fixture_client("add")
    assert run_dream(db, 384).status == "succeeded"
    prior = read_layout(db)
    assert len(prior) == 1
    fixture_client("seed", "other")
    pending = stage(db)
    assert read_layout(db) == prior
    with pytest.raises(psycopg.errors.DivisionByZero), db.transaction() as conn:
        assert conn.execute("SELECT status FROM engram.publish_dream_run(%s)",
                            (pending,)).fetchone() == ("succeeded",)
        assert read_layout(db) == prior
        conn.execute("SELECT 1/0")
    assert read_layout(db) == prior
    assert fixture_client("layout-history-count", pending) == 0
    assert db.publish_run(pending).status == "succeeded"
    after = read_layout(db)
    assert len(after) == 2 and all(row[0] == pending for row in after)


@pytest.mark.parametrize("invalid", ["missing", "duplicate", "orphan", "nan", "infinite"])
def test_coordinates_reject_invalid_staging(db, invalid):
    note = fixture_client("add")
    run = db.start_run()
    db.read_vectors(run.id)
    rep, brain = note["noteId"], note["brainId"]
    membership = {"note_id": rep, "brain_id": brain, "merge_id": None, "representative_id": rep}
    point = {"representative_id": rep, "digest": "a" * 64, "x": 0, "y": 0, "z": 0}
    points = {
        "missing": [],
        "duplicate": [point, point],
        "orphan": [dict(point, representative_id=str(UUID(int=999)))],
        "nan": [dict(point, x="NaN")],
        "infinite": [dict(point, x="Infinity")],
    }[invalid]
    with pytest.raises(psycopg.errors.RaiseException, match="invalid dream layout"), db.transaction() as conn:
        conn.execute("SELECT engram.stage_dream_memberships(%s,%s)", (run.id, Jsonb([membership])))
        conn.execute("SELECT engram.stage_dream_pair_verdicts(%s,%s,'[]'::jsonb,0)",
                     (run.id, CLAIM_POLICY_VERSION))
        conn.execute("SELECT engram.stage_dream_brains(%s,%s,%s)",
                     (run.id, Jsonb({rep: brain}),
                      Jsonb({"names": [], "layout_version": LayoutSettings.VERSION, "points": points})))
    assert read_layout(db) == []
    assert read_run(db, run.id)["staged_at"] is None


def read_run(db, run_id):
    with db.transaction() as conn:
        conn.row_factory = psycopg.rows.dict_row
        return conn.execute("SELECT * FROM engram.dream_runs WHERE id=%s", (run_id,)).fetchone()


def stage(db):
    run = db.start_run()
    rows = db.read_vectors(run.id)
    snapshot = build_snapshot(rows, 384, db.read_pair_verdicts(rows, CLAIM_POLICY_VERSION))
    reps = {m.note_id: m.representative_id for m in snapshot.memberships}
    targets, labels = plan_brains(rows, reps,
                                  *db.read_brains(), db.model, False)
    db.stage_memberships(run.id, snapshot.memberships, snapshot.decisions, snapshot.deferred_count,
                         targets=targets, labels=tuple(labels),
                         layout_version=LayoutSettings.VERSION,
                         layout=plan_layout(rows, reps, db.read_previous_layout(run.id, LayoutSettings.VERSION)))
    return run.id


def stage_legacy_snapshot(db, run_id, rows, verdicts=None):
    entries = build_snapshot(rows, 384, verdicts).memberships
    reps = {entry.note_id: entry.representative_id for entry in entries}
    db.stage_memberships(run_id, entries, layout_version=LayoutSettings.VERSION,
                         layout=plan_layout(rows, reps, {}))


def test_reads_stored_vectors(db):
    note = fixture_client("add")
    run_id = db.start_run().id
    rows = db.read_vectors(run_id)
    assert len(rows) == 1
    assert rows[0].vector == [0.6, 0.8] + [0] * 382
    assert str(rows[0].note_id) == note["noteId"]
    assert str(rows[0].brain_id) == note["brainId"]
    stage_legacy_snapshot(db, run_id, rows)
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
    assert prior.published_count == 1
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
    assert read_layout(db) == []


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
    assert generate("claim_check", "synthetic") == {"verdict": "unrelated"}


def test_worker_role_is_restricted(db):
    with db.transaction() as conn:
        assert conn.execute("SELECT session_user,current_user").fetchone() == (
            "engram_app", "engram_dream"
        )
        with pytest.raises(psycopg.errors.InsufficientPrivilege), conn.transaction():
            conn.execute("UPDATE engram.library_state SET revision=revision+1")


def seed(*kinds):
    return [fixture_client("seed", kind) for kind in kinds]


def ids(result):
    return sorted(n["id"] for n in result["notes"])


def test_provider_failure_preserves_previous_publication(db):
    a, b = seed("a", "b")
    fixture_client("mode", "reject")
    assert run_dream(db, 384).published_count == 2
    published = read_publication(db)
    before = fixture_client("search")
    fixture_client("clearVerdicts")
    assert ids(before) == sorted([a["noteId"], b["noteId"]])
    fixture_client("mode", "timeout")
    failed = run_dream(db, 384)
    assert failed.status == "failed" and failed.published_count == 0
    assert fixture_client("calls") == 1
    assert read_publication(db) == published
    assert fixture_client("search") == before
    assert fixture_client("history") == []


def test_invalid_provider_output_publishes_without_caching(db):
    seed("a", "b")
    fixture_client("mode", "invalid")
    for expected_calls in (1, 2):
        run = run_dream(db, 384)
        assert (run.status, run.published_count, run.deferred_count) == ("succeeded", 2, 1)
        assert fixture_client("calls") == expected_calls
        assert fixture_client("verdictCounts") == {"accepted": 0, "rejected": 0}


def test_merge_twice(db):
    a, b = seed("a", "b")
    originals = fixture_client("originals")
    first = run_dream(db, 384)
    assert (first.input_count, first.staged_count, first.published_count) == (2, 2, 1)
    history = fixture_client("history")
    result = fixture_client("search")
    second = run_dream(db, 384)
    assert second.id != first.id and second.status == "succeeded"
    assert second.published_count == 1 and fixture_client("calls") == 2
    assert fixture_client("originals") == originals
    assert fixture_client("history") == history
    assert fixture_client("search") == result
    merge, = history
    assert merge["run_id"] == str(first.id)
    assert merge["inputs"] == sorted([a["noteId"], b["noteId"]])
    assert merge["representative_note_id"] == originals[0]["id"]
    for field in ("text", "vector", "model_id", "model_revision", "pooling"):
        assert merge[field] == originals[0][field]
    assert merge["sources"] == sorted([a["sourceId"], b["sourceId"]])
    assert read_publication(db) == (second.id, [(UUID(merge["result_note_id"]), UUID(a["brainId"]))])


def test_qualifier_difference(db):
    a, b = seed("a", "qualified")
    assert run_dream(db, 384).published_count == 2
    assert fixture_client("calls") == 1
    assert ids(fixture_client("search")) == sorted([a["noteId"], b["noteId"]])


@pytest.mark.parametrize("same_source", [True, False], ids=["subjects", "scope"])
def test_always_equivalent_cannot_merge_distinct_claims(db, same_source):
    notes = fixture_client("shared-subjects") if same_source else seed("new-orders", "renewals")
    fixture_client("mode", "always-equivalent")

    run = run_dream(db, 384)
    assert (run.status, run.published_count) == ("succeeded", 2)
    assert fixture_client("history") == []
    hits = {hit["id"]: hit for hit in fixture_client("search")["notes"]}
    assert set(hits) == {note["noteId"] for note in notes}
    for note in notes:
        hit = hits[note["noteId"]]
        assert hit["text"] == note["text"]
        assert [ref["source_id"] for ref in hit["source_references"]] == [note["sourceId"]]
    assert fixture_client("verdictCounts") == {"accepted": 0, "rejected": 1}


@pytest.mark.parametrize(("mode", "kinds"), [
    ("omit-scope", ("new-orders", "renewals")),
    ("partial-scope", ("india-only", "canada-only")),
    ("shared-infrastructure", ("elm-relay", "birch-relay")),
])
def test_misleading_evidence_keeps_both_originals_searchable(db, mode, kinds):
    notes = seed(*kinds)
    fixture_client("mode", mode)
    run = run_dream(db, 384)
    assert (run.status, run.published_count) == ("succeeded", 2)
    hits = {hit["id"]: hit for hit in fixture_client("search")["notes"]}
    assert set(hits) == {note["noteId"] for note in notes}
    for note in notes:
        assert hits[note["noteId"]]["text"] == note["text"]
        assert [ref["source_id"] for ref in hits[note["noteId"]]["source_references"]] == [note["sourceId"]]
    assert fixture_client("history") == []
    assert fixture_client("verdictCounts") == {"accepted": 0, "rejected": 1}


@pytest.mark.parametrize("policy", [4, 5])
def test_older_acceptance_cannot_authorize_a_merge(db, policy):
    notes = seed("new-orders", "renewals")
    prior = db.start_run()
    rows = db.read_vectors(prior.id)
    key = pair_key(*rows)
    stage_legacy_snapshot(db, prior.id, rows, {key: PairVerdict("equivalent")})
    assert db.publish_run(prior.id).published_count == 1
    legacy = fixture_client("history")
    fixture_client("acceptUnderPriorPolicy", json.dumps([policy, *map(str, key)]))
    assert db.read_pair_verdicts(rows, policy) == {key: PairVerdict("equivalent")}
    assert db.read_pair_verdicts(rows, CLAIM_POLICY_VERSION) == {}

    fixture_client("mode", "omit-scope")
    assert run_dream(db, 384).published_count == 2
    assert fixture_client("calls") == 1
    assert ids(fixture_client("search")) == sorted(note["noteId"] for note in notes)
    assert db.read_pair_verdicts(rows, CLAIM_POLICY_VERSION) == {key: PairVerdict("unrelated")}
    assert db.read_pair_verdicts(rows, policy) == {key: PairVerdict("equivalent")}
    assert fixture_client("history") == legacy


@pytest.mark.parametrize("subject", ["video", "curriculum"])
def test_unresolved_subjects_from_distinct_sources_do_not_merge(db, subject):
    a, b = seed(subject + "-a", subject + "-b")
    run = run_dream(db, 384)
    assert (run.status, run.published_count) == ("succeeded", 2)
    assert fixture_client("calls") == 1
    assert ids(fixture_client("search")) == sorted([a["noteId"], b["noteId"]])
    assert fixture_client("history") == []


@pytest.mark.parametrize("subject", ["video", "curriculum"])
def test_grounding_overrules_always_equivalent_provider(db, subject):
    a, b = seed(subject + "-a", subject + "-b")
    fixture_client("mode", "always-equivalent")
    for _ in range(3):
        assert run_dream(db, 384).published_count == 2
        assert ids(fixture_client("search")) == sorted([a["noteId"], b["noteId"]])
    assert fixture_client("history") == []
    assert fixture_client("calls") == 1
    assert fixture_client("verdictCounts") == {"accepted": 0, "rejected": 1}


def test_cached_rejection_prevents_flipping_provider_from_merging(db):
    a, _ = seed("named-a", "named-b")
    fixture_client("mode", "flipping")
    assert run_dream(db, 384).published_count == 2
    before = fixture_client("search")
    assert run_dream(db, 384).published_count == 2
    assert fixture_client("search") == before
    assert fixture_client("calls") == 1
    assert fixture_client("verdictCounts") == {"accepted": 0, "rejected": 1}
    fixture_client("renameSource", a["sourceId"])
    assert run_dream(db, 384).published_count == 1
    assert fixture_client("calls") == 3
    assert fixture_client("verdictCounts") == {"accepted": 1, "rejected": 1}


def test_explicitly_named_entity_can_merge_across_sources(db):
    seed("named-a", "named-b")
    assert run_dream(db, 384).published_count == 1
    assert fixture_client("calls") == 2
    assert fixture_client("verdictCounts") == {"accepted": 1, "rejected": 0}
    rows = db.read_vectors(db.start_run().id)
    assert db.read_pair_verdicts(rows, CLAIM_POLICY_VERSION + 1) == {}


@pytest.mark.parametrize("subject", ["video", "curriculum"])
def test_rejected_legacy_merge_restores_searchable_originals(db, subject):
    a, b = seed(subject + "-a", subject + "-b")
    run = db.start_run()
    rows = db.read_vectors(run.id)
    stage_legacy_snapshot(db, run.id, rows, {pair_key(*rows): PairVerdict("equivalent")})
    assert db.publish_run(run.id).published_count == 1
    merged, = fixture_client("history")
    assert ids(fixture_client("search")) == [merged["result_note_id"]]
    originals = fixture_client("originals")

    fixture_client("mode", "timeout")
    assert run_dream(db, 384).status == "failed"
    assert ids(fixture_client("search")) == [merged["result_note_id"]]

    fixture_client("mode", "normal")
    assert run_dream(db, 384).published_count == 2
    restored = fixture_client("search")
    assert ids(restored) == sorted([a["noteId"], b["noteId"]])
    for note in (a, b):
        hit = next(hit for hit in restored["notes"] if hit["id"] == note["noteId"])
        assert [ref["source_id"] for ref in hit["source_references"]] == [note["sourceId"]]
    assert run_dream(db, 384).published_count == 2
    assert fixture_client("search") == restored
    assert fixture_client("history") == [merged]
    assert fixture_client("originals") == originals


def test_embedding_revision_change_publishes_new_merge(db):
    seed("a", "b")
    previous_revision = db.model["revision"] + "-previous"
    fixture_client("reembed", previous_revision)
    old_store = Store(db.url, {**db.model, "revision": previous_revision})
    old_run = run_dream(old_store, 384)
    assert old_run.status == "succeeded"
    old_merge, = fixture_client("history")
    assert old_merge["model_revision"] == previous_revision

    fixture_client("reembed", db.model["revision"])
    first = run_dream(db, 384)
    search = fixture_client("search")
    second = run_dream(db, 384)
    assert (first.status, second.status) == ("succeeded", "succeeded")
    assert first.published_count == second.published_count == 1
    current, = [m for m in fixture_client("history") if m != old_merge]
    assert old_merge in fixture_client("history")
    assert current["model_revision"] == db.model["revision"]
    original = next(n for n in fixture_client("originals")
                    if n["id"] == current["representative_note_id"]
                    and n["model_revision"] == db.model["revision"])
    assert current["vector"] == original["vector"]
    assert current["vector"] != old_merge["vector"]
    assert current["run_id"] == str(first.id)
    assert ids(search) == [current["result_note_id"]]
    assert fixture_client("search") == search


def test_extend_merge(db):
    a, b = seed("a", "b")
    first = run_dream(db, 384)
    old, = fixture_client("history")
    c, = seed("c")
    assert ids(fixture_client("search")) == sorted([old["result_note_id"], c["noteId"]])
    assert len(read_publication(db)[1]) == 1
    assert run_dream(db, 384).published_count == 1
    assert fixture_client("calls") == 6
    history = fixture_client("history")
    history.remove(old)
    extended, = history
    assert extended["inputs"] == sorted(n["noteId"] for n in (a, b, c))
    assert ids(fixture_client("search")) == [extended["result_note_id"]]
    with db.transaction() as conn:
        assert conn.execute("SELECT note_id FROM engram.dream_memberships WHERE run_id=%s",
                            (first.id,)).fetchall() == [(UUID(old["result_note_id"]),)]
    fixture_client("retire", c["sourceId"])
    assert ids(fixture_client("search")) == old["inputs"]
    assert run_dream(db, 384).published_count == 1
    assert ids(fixture_client("search")) == [old["result_note_id"]]
    assert len(fixture_client("history")) == 2


def assert_proof(result, library, brain):
    assert result["proof"]["whole_library_baseline"]["tokens"] == library
    key = "searched_brain_baseline" if result["brain"] else "contributing_brains_baseline"
    assert result["proof"][key]["tokens"] == brain


@pytest.mark.parametrize("retire_representative", [True, False])
def test_retire_merge_input(db, retire_representative):
    a, b, other = seed("a", "b", "other")
    retired, kept = sorted([a, b], key=lambda n: n["noteId"], reverse=not retire_representative)
    before = fixture_client("search", a["brainId"])
    total = a["tokens"] + b["tokens"]
    assert_proof(before, total + other["tokens"], total)
    run = run_dream(db, 384)
    assert run.published_count == 2 and fixture_client("calls") == 2
    merged = fixture_client("search", a["brainId"])
    assert_proof(merged, total + other["tokens"], total)
    note, = merged["notes"]
    assert note["id"] not in ids(before) and note["rank"] == 1
    assert note["source_references"] == sorted(
        [n["source_references"][0] for n in before["notes"]], key=lambda r: r["source_id"])
    assert merged["details"]["notes"][0]["source_references"] == note["source_references"]
    assert [n["searchable_note_count"] for n in merged["brains"]] == [1, 1]
    assert merged["proof"]["tokens_returned"] != before["proof"]["tokens_returned"]
    logs = fixture_client("log", note["id"])
    entry, = logs
    assert entry["tokens_returned"] == merged["proof"]["tokens_returned"]
    assert entry["rank"] == 1 and entry["note_id"] == note["id"]
    assert entry["whole_library_tokens"] == total + other["tokens"]
    assert entry["searched_brain_tokens"] == total
    # Check the current snapshot and the original citations before another run.
    fixture_client("retire", retired["sourceId"])
    restored = fixture_client("search", a["brainId"])
    assert ids(restored) == [kept["noteId"]]
    citation, = restored["notes"][0]["source_references"]
    assert citation["source_id"] == kept["sourceId"]
    assert citation["locator"]["manual_locator"] == kept["locator"]
    assert_proof(restored, kept["tokens"] + other["tokens"], kept["tokens"])
    expected = sorted((UUID(n["noteId"]), UUID(n["brainId"])) for n in (kept, other))
    assert read_publication(db) == (run.id, expected)
    assert run_dream(db, 384).published_count == 2
    assert fixture_client("search", a["brainId"]) == restored
    assert fixture_client("log", note["id"]) == logs
    assert len(fixture_client("history")) == 1


def test_merge_lineage_and_mixed_support(db):
    a, b = seed("a", "b")
    fixture_client("share", a["noteId"] + "," + b["noteId"])
    assert run_dream(db, 384).published_count == 1
    assert len(fixture_client("search")["notes"][0]["source_references"]) == 2
    fixture_client("retire", b["sourceId"])
    assert fixture_client("search")["notes"] == []
    assert read_publication(db)[1] == []


def test_manual_locator_only_follows_its_own_lineage(db):
    a, b, outside = seed("a", "b", "opposite")
    fixture_client("share", a["noteId"] + "," + outside["noteId"])
    assert run_dream(db, 384).published_count == 2
    merge, = fixture_client("history")
    note = next(n for n in fixture_client("search")["notes"] if n["id"] == merge["result_note_id"])
    locators = {r["source_id"]: r["locator"].get("manual_locator") for r in note["source_references"]}
    assert locators == {a["sourceId"]: a["locator"], b["sourceId"]: b["locator"], outside["sourceId"]: None}


def test_merged_search_and_snapshot(db):
    a, b, opposing = seed("a", "b", "opposite")
    fixture_client("flag", b["noteId"] + "," + opposing["noteId"])
    pending = stage(db)
    before = fixture_client("search")
    assert len(before["notes"]) == 3
    with db.transaction() as conn:
        conn.execute("SELECT engram.publish_dream_run(%s)", (pending,))
        assert fixture_client("search") == before
    after = fixture_client("search")
    merge, = fixture_client("history")
    merged_id = merge["result_note_id"]
    assert ids(after) == sorted([merged_id, opposing["noteId"]])
    assert ids(after) == [str(n) for n, _ in read_publication(db)[1]]
    assert before["route"] == after["route"]
    assert after["route"] == {"mode": "automatic", "reason": "Searched all brains."}
    for note in after["notes"]:
        flag, = note["open_contradictions"]
        assert flag["other_claim"]["id"] == next(i for i in ids(after) if i != note["id"])
    assert after["proof"]["whole_library_baseline"]["tokens"] == sum(
        n["tokens"] for n in (a, b, opposing))


def test_correction_withdraws_merge(db):
    source = fixture_client("import")
    kept, = seed("b")
    assert run_dream(db, 384).published_count == 1
    assert fixture_client("importCount", source["sourceId"]) == source["noteCount"] == 1
    corrected = fixture_client("correct", source["sourceId"])
    result = fixture_client("search")
    assert kept["noteId"] in ids(result) and len(result["notes"]) == 2
    assert sorted(r["source_id"] for n in result["notes"] for r in n["source_references"]) == sorted(
        [kept["sourceId"], corrected["sourceId"]])
    assert read_publication(db)[1] == [(UUID(kept["noteId"]), UUID(kept["brainId"]))]


def test_flag_on_superseded_result_follows_extension(db):
    _, _, opposing = seed("a", "b", "opposite")
    assert run_dream(db, 384).published_count == 2
    legacy, = fixture_client("history")
    fixture_client("flag", legacy["result_note_id"] + "," + opposing["noteId"])

    def check_inline(result, merged_id):
        assert ids(result) == sorted([merged_id, opposing["noteId"]])
        projected = []
        flag_ids = set()
        for note in result["notes"]:
            other, = [n for n in result["notes"] if n["id"] != note["id"]]
            claim = {key: other[key] for key in ("text", "source_references")}
            flag, = note["open_contradictions"]
            assert flag["other_claim"] == {"id": other["id"], **claim}
            assert flag["rationale"] == "Fixture"
            flag_ids.add(flag["id"])
            projected.append({
                "text": note["text"],
                "source_references": note["source_references"],
                "open_contradictions": [{"other_claim": claim, "rationale": "Fixture"}],
            })
        compact = json.dumps(projected, ensure_ascii=False, separators=(",", ":"))
        assert result["proof"]["tokens_returned"] == fixture_client("countTokens", compact)
        assert len(flag_ids) == 1
        return flag_ids.pop()

    original_flag = check_inline(fixture_client("search"), legacy["result_note_id"])
    seed("c")
    assert run_dream(db, 384).published_count == 2
    history = fixture_client("history")
    history.remove(legacy)
    extended, = history
    assert check_inline(fixture_client("search"), extended["result_note_id"]) == original_flag


def test_stale_merge_publication(db):
    first = run_dream(db, 384)
    a, b = seed("a", "b")
    pending = stage(db)
    fixture_client("retire", a["sourceId"])
    assert db.publish_run(pending).status == "stale"
    assert read_publication(db) == (first.id, [])
    assert fixture_client("history") == []
    assert ids(fixture_client("search")) == [b["noteId"]]


def test_merge_rollback(db):
    first = run_dream(db, 384)
    seed("a", "b")
    before = fixture_client("search")
    pending = stage(db)
    assert fixture_client("verdictCounts") == {"accepted": 0, "rejected": 0}
    with pytest.raises(psycopg.errors.DivisionByZero), db.transaction() as conn:
        assert conn.execute("SELECT published_count FROM engram.publish_dream_run(%s)",
                            (pending,)).fetchone() == (1,)
        conn.execute("SELECT 1/0")
    assert read_publication(db) == (first.id, [])
    assert fixture_client("history") == []
    assert fixture_client("search") == before
    assert fixture_client("verdictCounts") == {"accepted": 0, "rejected": 0}


def test_competing_and_expired_merge_runs(db):
    seed("a", "b")
    expired, older, newer = stage(db), stage(db), stage(db)
    fixture_client("expire", expired)
    assert db.publish_run(expired).status == "failed"
    assert read_layout(db) == []
    assert fixture_client("layout-history-count", expired) == 0
    assert fixture_client("history") == []
    assert fixture_client("verdictCounts") == {"accepted": 0, "rejected": 0}
    assert db.publish_run(newer).published_count == 1
    assert db.publish_run(older).status == "stale"
    merge, = fixture_client("history")
    assert merge["run_id"] == str(newer)
    assert ids(fixture_client("search")) == [merge["result_note_id"]]
    assert fixture_client("verdictCounts") == {"accepted": 1, "rejected": 0}


def test_inactive_result_cannot_mask_originals_or_publish_again(db):
    a, b = seed("a", "b")
    prior = run_dream(db, 384)
    merge, = fixture_client("history")
    fixture_client("inactive", merge["result_note_id"])
    assert ids(fixture_client("search")) == sorted([a["noteId"], b["noteId"]])
    assert run_dream(db, 384).status == "failed"
    assert read_publication(db)[0] == prior.id


def test_invalid_merge_plan(db):
    seed("a", "other")
    run = db.start_run()
    left, right = build_snapshot(db.read_vectors(run.id), 384).memberships
    with pytest.raises(psycopg.Error):
        db.stage_memberships(run.id, [left, left], layout_version=LayoutSettings.VERSION, layout={})
    with pytest.raises(psycopg.Error):
        db.stage_memberships(run.id, [left, replace(right, representative_id=left.note_id)],
                             layout_version=LayoutSettings.VERSION, layout={})
    assert read_publication(db) == (None, [])


def test_budget_defers_without_deciding_and_resumes(db):
    # Ten equal vectors give 45 pairs. Identical scores break ties by UUID.
    notes = sorted(n["noteId"] for n in seed(*(["a"] * 10)))
    fixture_client("mode", "reject")
    first = run_dream(db, 384)
    assert first.status == "succeeded" and first.published_count == 10
    assert fixture_client("calls") == 40
    assert first.deferred_count == 5
    assert ids(fixture_client("search")) == notes
    assert not any(n["open_contradictions"] for n in fixture_client("search")["notes"])
    assert fixture_client("verdictCounts") == {"accepted": 0, "rejected": 40}
    with db.transaction() as conn:
        checked = conn.execute(
            "SELECT left_note_id,right_note_id FROM engram.claim_pair_verdicts ORDER BY 1,2"
        ).fetchall()
    assert [(str(a), str(b)) for a, b in checked] == [(a, b) for a in notes for b in notes if a < b][:40]
    positions = read_layout(db)
    assert len(positions) == len(notes)
    second = run_dream(db, 384)
    assert second.status == "succeeded" and second.deferred_count == 0
    # Deferred claim checks can make provider calls without changing the layout.
    assert read_layout(db) == [(second.id, *row[1:]) for row in positions]
    assert fixture_client("calls") == 45
    assert fixture_client("verdictCounts") == {"accepted": 0, "rejected": 45}
    third = run_dream(db, 384)
    assert third.status == "succeeded" and third.published_count == len(notes)
    assert read_layout(db) == [(third.id, *row[1:]) for row in positions]
    # The fully processed unchanged rerun has no remaining provider work.
    assert fixture_client("calls") == 45


def test_planted_contradiction(db):
    a, b = seed("a", "conflict")
    before = fixture_client("originals")
    first = run_dream(db, 384)
    assert first.status == "succeeded" and first.published_count == 2
    assert fixture_client("originals") == before
    result = fixture_client("search")
    assert ids(result) == sorted([a["noteId"], b["noteId"]])
    flag = assert_inline_conflict(result)
    assert fixture_client("calls") == 2
    for note in (a, b):
        entry, = fixture_client("log", note["noteId"])
        assert entry["tokens_returned"] == result["proof"]["tokens_returned"]
    assert fixture_client("mcp", a["brainId"]) == flag
    assert run_dream(db, 384).published_count == 2
    assert fixture_client("calls") == 2
    assert fixture_client("search") == result
    record, = fixture_client("flags")
    assert record["id"] == flag and record["detection_run_id"] == str(first.id)
    assert fixture_client("list") == [flag]
    # Even a fresh positive staged before the human action must not reopen it.
    fixture_client("renameSource", a["sourceId"])
    pending = stage(db)
    assert fixture_client("calls") == 4
    fixture_client("resolve", flag)
    assert db.publish_run(pending).status == "succeeded"
    assert run_dream(db, 384).published_count == 2
    assert fixture_client("list") == []
    after = fixture_client("search")
    assert all(not n["open_contradictions"] for n in after["notes"])
    assert after["proof"]["tokens_returned"] < result["proof"]["tokens_returned"]
    resolved, = fixture_client("flags")
    assert resolved["id"] == flag and resolved["status"] == "resolved"
    assert resolved["resolution"] == "Reviewed fixture" and resolved["resolved_at"]


def assert_inline_conflict(result):
    projected, flags = [], set()
    for note in result["notes"]:
        other, = [n for n in result["notes"] if n["id"] != note["id"]]
        flag, = note["open_contradictions"]
        flags.add(flag["id"])
        claim = {key: other[key] for key in ("text", "source_references")}
        assert flag["other_claim"] == {"id": other["id"], **claim}
        assert flag["rationale"] == "Opposite advice for Acorn."
        projected.append({"text": note["text"], "source_references": note["source_references"],
                          "open_contradictions": [{"other_claim": claim, "rationale": flag["rationale"]}]})
    assert len(flags) == 1
    compact = json.dumps(projected, ensure_ascii=False, separators=(",", ":"))
    assert result["proof"]["tokens_returned"] == fixture_client("countTokens", compact)
    assert result["details"]["notes"] == sorted(
        [{key: n[key] for key in ("id", "text", "source_references", "open_contradictions")}
         for n in result["notes"]], key=lambda n: n["id"])
    return flags.pop()


@pytest.mark.parametrize(("kinds", "mode"), [
    (("a", "conflict"), "flip-conflict"),
    (("qualified", "conflict"), "normal"),
    (("video-a", "video-b"), "force-conflict"),
])
def test_rejected_conflict_stays_rejected(db, kinds, mode):
    seed(*kinds)
    fixture_client("mode", mode)
    assert run_dream(db, 384).published_count == 2
    before = fixture_client("search")
    calls = fixture_client("calls")
    assert calls == (2 if mode == "flip-conflict" else 1)
    assert run_dream(db, 384).published_count == 2
    assert fixture_client("calls") == calls
    assert fixture_client("flags") == []
    assert fixture_client("search") == before
    assert fixture_client("verdictCounts") == {"accepted": 0, "rejected": 1}


def test_flag_survives_merge_extension_retirement_and_restore(db):
    _, opposing = seed("a", "conflict")
    assert run_dream(db, 384).published_count == 2
    flag = assert_inline_conflict(fixture_client("search"))
    seed("b")
    assert run_dream(db, 384).published_count == 2
    assert assert_inline_conflict(fixture_client("search")) == flag
    seed("c")
    assert run_dream(db, 384).published_count == 2
    assert assert_inline_conflict(fixture_client("search")) == flag
    assert fixture_client("list") == [flag]
    fixture_client("retire", opposing["sourceId"])
    assert fixture_client("list") == []
    assert all(not n["open_contradictions"] for n in fixture_client("search")["notes"])
    assert run_dream(db, 384).published_count == 1
    fixture_client("restore", opposing["sourceId"])
    assert assert_inline_conflict(fixture_client("search")) == flag
    fixture_client("resolve", flag)
    assert run_dream(db, 384).published_count == 2
    assert fixture_client("list") == []
    assert all(not n["open_contradictions"] for n in fixture_client("search")["notes"])


def test_flag_restores_on_independently_supported_original(db):
    a, b, opposing = seed("a", "b", "conflict")
    assert run_dream(db, 384).published_count == 2
    assert_inline_conflict(fixture_client("search"))
    fixture_client("retire", b["sourceId"])
    after = fixture_client("search")
    assert ids(after) == sorted([a["noteId"], opposing["noteId"]])
    assert_inline_conflict(after)


def test_contradiction_publication_is_atomic(db):
    a, _ = seed("a", "conflict")
    pending = stage(db)
    assert fixture_client("flags") == []
    with pytest.raises(psycopg.errors.DivisionByZero), db.transaction() as conn:
        assert conn.execute("SELECT status FROM engram.publish_dream_run(%s)", (pending,)).fetchone() == ("succeeded",)
        assert fixture_client("flags") == []
        conn.execute("SELECT 1/0")
    assert fixture_client("flags") == []
    fixture_client("expire", pending)
    assert db.publish_run(pending).status == "failed"
    stale = stage(db)
    fixture_client("retire", a["sourceId"])
    assert db.publish_run(stale).status == "stale"
    assert fixture_client("flags") == []
    assert fixture_client("verdictCounts") == {"accepted": 0, "rejected": 0}


def test_named_publication_rolls_back_and_older_run_cannot_win(db):
    fixture_client("topics")
    prior = read_publication(db), db.read_brains(), fixture_client("search")
    pending = stage(db)
    assert (read_publication(db), db.read_brains(), fixture_client("search")) == prior
    with pytest.raises(psycopg.errors.DivisionByZero), db.transaction() as conn:
        assert conn.execute("SELECT status FROM engram.publish_dream_run(%s)",
                            (pending,)).fetchone() == ("succeeded",)
        assert conn.execute("SELECT count(*) FROM engram.dream_brains WHERE run_id=%s",
                            (pending,)).fetchone() == (2,)
        assert db.read_brains() == prior[1]
        conn.execute("SELECT 1/0")
    assert (read_publication(db), db.read_brains(), fixture_client("search")) == prior
    assert fixture_client("verdictCounts") == {"accepted": 0, "rejected": 0}
    assert db.publish_run(pending).status == "succeeded"
    older, newer = stage(db), stage(db)
    assert db.publish_run(newer).status == "succeeded"
    winning = read_publication(db), db.read_brains()
    assert db.publish_run(older).status == "stale"
    assert (read_publication(db), db.read_brains()) == winning
    with db.transaction() as conn:
        assert not conn.execute("SELECT FROM engram.dream_brains WHERE run_id=%s", (older,)).fetchall()


def test_published_brain_id_survives_three_way_split_and_recombination(db):
    groups = fixture_client("identity-topics")
    fixture_client("mode", "reject")

    def assigned_ids():
        run = run_dream(db, 384)
        assert run.status == "succeeded" and run.published_count == 24
        assignments = dict(read_publication(db)[1])
        destinations = [{assignments[UUID(note)] for note in group} for group in groups]
        assert all(len(destination) == 1 for destination in destinations)
        return [next(iter(destination)) for destination in destinations]

    parent, second, third, control = assigned_ids()
    assert parent == second == third != control
    fixture_client("identity-vectors", json.dumps({"groups": groups, "split": True}))
    split = assigned_ids()
    assert len(set(split)) == 4 and parent in split[:3] and split[3] == control
    fixture_client("identity-vectors", json.dumps({"groups": groups, "split": False}))
    combined = assigned_ids()
    assert combined[0] == combined[1] == combined[2] and combined[0] in split[:3]
    assert combined[3] == control


def test_named_brains_mcp_merge_retirement_and_cache(db, monkeypatch):
    a, b = seed("a", "b")
    assert run_dream(db, 384).published_count == 1
    original_merge, = fixture_client("history")
    notes = fixture_client("topics")
    fixture_client("flag", a["noteId"] + "," + notes[-1]["noteId"])
    flag, = fixture_client("flags")
    first = run_dream(db, 384)
    assert first.status == "succeeded" and first.published_count == 11
    coordinates = read_layout(db)
    assert len(coordinates) == first.published_count
    assert [(row[1], row[2]) for row in coordinates] == read_publication(db)[1]
    assert all(row[0] == first.id and all(map(math.isfinite, row[3:])) for row in coordinates)
    routed = fixture_client("search")
    assert routed["brain"] is None
    assert routed["notes"][0]["brain_name"] == "Outreach"
    brain = routed["notes"][0]["brain_id"]
    other = next(item["id"] for item in routed["brains"] if item["name"] == "Gardening")
    assert fixture_client("named-mcp")
    total = a["tokens"] + b["tokens"] + sum(n["tokens"] for n in notes)
    garden = [n for n in notes if n["topic"] == "Gardening"]
    assert_proof(routed, total, total - sum(n["tokens"] for n in garden))
    merged, = fixture_client("history")
    assert merged == original_merge
    assert merged["result_note_id"] in ids(routed)
    visible = next(n for n in routed["notes"] if n["id"] == merged["result_note_id"])
    crossing, = visible["open_contradictions"]
    assert crossing["id"] == flag["id"]
    assert crossing["other_claim"]["id"] == notes[-1]["noteId"]
    assert crossing["other_claim"]["source_references"][0]["source_id"] == notes[-1]["sourceId"]
    scoped = fixture_client("search", brain)
    scoped_note = next(n for n in scoped["notes"] if n["id"] == merged["result_note_id"])
    assert scoped_note["open_contradictions"] == [{"id": flag["id"]}]
    with db.transaction() as conn:
        stats = conn.execute("""
            SELECT brain_id, centroid::text FROM engram.dream_brains WHERE run_id=%s
        """, (first.id,)).fetchall()
    centroids = {str(i): json.loads(v) for i, v in stats}
    assert set(centroids) == {brain, other}
    for bid in centroids:
        assert math.hypot(*centroids[bid]) == pytest.approx(1)
    assert centroids[brain][0] > centroids[other][0]
    assert "centroid_similarity" not in routed["route"]
    assert centroids[other][1] == pytest.approx(math.cos(0.03))
    before = read_publication(db)[1]
    calls = fixture_client("calls")
    with monkeypatch.context() as patch:
        provider = Mock(side_effect=AssertionError("unchanged rerun called provider"))
        fit = Mock(side_effect=AssertionError("unchanged rerun recomputed UMAP"))
        patch.setattr("dream.bridge.generate", provider)
        patch.setattr("dream.layout.fit_umap", fit)
        rerun = run_dream(db, 384)
        assert rerun.status == "succeeded"
        provider.assert_not_called()
        fit.assert_not_called()
    assert read_layout(db) == [(rerun.id, *row[1:]) for row in coordinates]
    assert read_publication(db)[1] == before
    assert fixture_client("calls") == calls
    assert fixture_client("search") == routed
    fixture_client("resolve", flag["id"])
    assert run_dream(db, 384).status == "succeeded"
    assert fixture_client("list") == []
    assert not any(n["open_contradictions"] for n in fixture_client("search", brain)["notes"])
    fixture_client("retire", a["sourceId"])
    assert b["noteId"] in ids(fixture_client("search", brain))
    for n in garden:
        fixture_client("retire", n["sourceId"])
    empty = fixture_client("search", other)
    assert empty["brain"]["searchable_note_count"] == 0
    assert empty["notes"] == []
    assert_proof(empty, total - a["tokens"] - sum(n["tokens"] for n in garden), 0)
    assert {n["brain_id"] for n in fixture_client("search")["notes"]} == {brain}
    assert run_dream(db, 384).status == "succeeded"
    assert fixture_client("search", other)["brain"]["name"] == "Gardening"


def test_deferred_candidates_can_later_produce_both_actions(db):
    # 45 pairs at 1.0 precede all ten conflicting pairs at 0.8.
    seed(*(["a"] * 10), "conflict")
    fixture_client("mode", "reject")
    first = run_dream(db, 384)
    assert (first.status, first.published_count, first.deferred_count) == ("succeeded", 11, 15)
    assert fixture_client("history") == fixture_client("flags") == []
    fixture_client("mode", "normal")
    second = run_dream(db, 384)
    assert (second.status, second.deferred_count) == ("succeeded", 0)
    assert fixture_client("calls") == 30  # 15 fresh pairs, two positive verdicts each
    assert fixture_client("history")
    assert len(fixture_client("flags")) == 10
    assert fixture_client("verdictCounts")["accepted"] == 5
    before = fixture_client("search")
    assert run_dream(db, 384).published_count == second.published_count
    assert fixture_client("calls") == 30
    assert fixture_client("search") == before


def test_preview_is_read_only_and_counts_active_merges_once(db, monkeypatch):
    from dream.preview import preview, read_snapshot
    seed("a", "b")
    assert run_dream(db, 384).published_count == 1
    before = read_publication(db), read_layout(db), db.read_brains(), fixture_client("calls")
    with psycopg.connect(db.url) as conn:
        rows, originals, _, visible = read_snapshot(conn, db.model)
        assert conn.execute("SHOW transaction_read_only").fetchone() == ("on",)
        assert conn.execute("SHOW transaction_isolation").fetchone() == ("repeatable read",)
        assert len(rows) == 1 and len(originals[rows[0].note_id]) == 2
        assert not rows[0].text and len(rows[0].sources) == 2
        assert all(label == '' for _, label in rows[0].sources)
        assert visible[rows[0].note_id] != rows[0].note_id
    monkeypatch.setattr("dream.bridge.generate", Mock(side_effect=AssertionError("provider")))
    assert preview(db.url, db.model) == (1, 0, 1, 1, 0, 0)
    assert before == (read_publication(db), read_layout(db), db.read_brains(), fixture_client("calls"))


def test_recovery_sample_and_two_full_publications(db):
    from dream.preview import preview
    fixture_client("lecture-files")
    before = read_publication(db), db.read_brains(), fixture_client("calls")
    assert preview(db.url, db.model) == (72, 12, 72, 0, 6, 72)
    sample = preview(db.url, db.model, sample=True)
    assert sample == preview(db.url, db.model, sample=True)
    assert len(sample) == 10 and sum(g["recovered"] for g in sample) >= 5
    assert all(len(g["notes"]) == 5 for g in sample)
    assert len({s for g in sample for s in g["notes"]}) == 50
    assert all(len(s) <= 160 and s.startswith("Lesson ") for g in sample for s in g["notes"])
    assert before == (read_publication(db), db.read_brains(), fixture_client("calls"))

    first = run_dream(db, 384)
    assert first.status == "succeeded" and first.published_count == 72
    pointer, members = read_publication(db)
    assert pointer == first.id and len({b for _, b in members}) == 12
    catalog, labels = db.read_brains()
    assert all("archive" not in name and "/" not in name for name, _ in catalog.values())
    assert preview(db.url, db.model) == (72, 12, 0, 0, 6, 0)
    second = run_dream(db, 384)
    assert second.status == "succeeded" and second.published_count == 72
    assert first.id != second.id
    assert read_publication(db) == (second.id, members)
    assert db.read_brains() == (catalog, labels)
