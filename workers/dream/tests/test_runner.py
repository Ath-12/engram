import pytest

from dream.runner import build_snapshot, run_dream, validate_vector
from dream.store import Input, Run
from uuid import uuid4
from unittest.mock import Mock


def test_build_snapshot_preserves_memberships():
    row = Input(uuid4(), uuid4(), [0.0, 1.0])
    assert build_snapshot([row], 2) == [(row.note_id, row.brain_id)]


@pytest.mark.parametrize("values", [[0], [0, float("nan")], [float("inf"), 0]])
def test_rejects_invalid_vectors(values):
    with pytest.raises(ValueError):
        validate_vector(values, 2)


def test_empty_snapshot():
    assert build_snapshot([], 384) == []


def test_interruption_records_failure():
    db = Mock()
    run = Run(uuid4(), "running", 0, 0, 0)
    db.start_run.return_value = run
    db.read_vectors.side_effect = KeyboardInterrupt()
    assert run_dream(db, 384) == db.fail_run.return_value
    db.fail_run.assert_called_once_with(run.id, "interrupted")
    db.publish_run.assert_not_called()
