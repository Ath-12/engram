import pytest

from dream.runner import build_snapshot, run_dream, validate_vector
from dream.store import Input, Run, Membership
from uuid import uuid4
from unittest.mock import Mock


def test_build_snapshot_preserves_memberships():
    row = Input(uuid4(), uuid4(), [0.0, 1.0], "One", None)
    assert build_snapshot([row], 2).memberships == [Membership(row.note_id, row.brain_id, None, row.note_id)]


@pytest.mark.parametrize("values", [[0], [0, 0], [0, float("nan")], [float("inf"), 0]])
def test_rejects_invalid_vectors(values):
    with pytest.raises(ValueError):
        validate_vector(values, 2)


def test_empty_snapshot():
    assert build_snapshot([], 384).memberships == []


def test_interruption_records_failure():
    db = Mock()
    run = Run(uuid4(), "running", 0, 0, 0)
    db.start_run.return_value = run
    db.read_vectors.side_effect = KeyboardInterrupt()
    assert run_dream(db, 384) == db.fail_run.return_value
    db.fail_run.assert_called_once_with(run.id, "interrupted")
    db.publish_run.assert_not_called()


def test_provider_failure_preserves_publication(monkeypatch):
    db = Mock()
    brain = uuid4()
    db.read_vectors.return_value = [Input(uuid4(), brain, [1, 0], "A", None) for _ in range(2)]
    db.read_pair_verdicts.return_value = {}
    db.read_brains.return_value = ({brain: ("Inbox", False)}, {})
    generate = Mock(side_effect=TimeoutError)
    monkeypatch.setattr("dream.bridge.generate", generate)
    assert run_dream(db, 2) == db.fail_run.return_value
    db.fail_run.assert_called_once_with(db.start_run.return_value.id, "worker_error")
    generate.assert_called_once()
    db.stage_memberships.assert_not_called()
    db.publish_run.assert_not_called()
