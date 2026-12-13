import math
from unittest.mock import Mock
from uuid import UUID

import pytest

from dream import layout
from dream.store import Input


def vectors(count):
    return [
        Input(UUID(int=index + 1), UUID(int=42),
              [float(index == axis) for axis in range(12)], "", None)
        for index in range(count)
    ]


def representatives(rows):
    return {row.note_id: row.note_id for row in rows}


@pytest.mark.parametrize("count", [0, 1, 2, 4, 9])
def test_degenerate_layout_has_a_finite_distinct_point_for_each_note(count, monkeypatch):
    monkeypatch.setattr(layout, "fit_umap", Mock(side_effect=AssertionError("fallback expected")))
    rows = vectors(count)
    for row in rows:
        row.vector[:] = [1.0] * 12
    result = layout.plan_layout(rows, representatives(rows), {})
    assert result == layout.plan_layout(rows[::-1], representatives(rows), {})
    points = [point.xyz for point in result.values()]
    assert len(set(points)) == count
    assert all(len(point) == 3 and all(map(math.isfinite, point)) for point in points)
    if count == 1:
        assert points == [(0.0, 0.0, 0.0)]


def test_real_umap_repeats_and_preserves_append_anchors(monkeypatch):
    rows = vectors(8)
    fit = Mock(wraps=layout.fit_umap)
    monkeypatch.setattr(layout, "fit_umap", fit)
    first = layout.plan_layout(rows, representatives(rows), {})
    assert len({point.xyz for point in first.values()}) == len(rows)
    assert all(all(map(math.isfinite, point.xyz)) for point in first.values())
    fit.assert_called_once()
    assert layout.plan_layout(rows[::-1], representatives(rows), {}) == first
    fit.reset_mock()
    assert layout.plan_layout(rows, representatives(rows), first) == first
    fit.assert_not_called()

    grown = vectors(9)
    second = layout.plan_layout(grown, representatives(grown), first)
    fit.assert_called_once()
    assert second.keys() == representatives(grown).keys()
    assert all(second[note_id] == point for note_id, point in first.items())
    assert all(map(math.isfinite, second[grown[-1].note_id].xyz))


def test_nonfinite_umap_falls_back_and_merge_uses_representative(monkeypatch):
    rows = vectors(7)
    groups = representatives(rows)
    groups[rows[1].note_id] = rows[0].note_id
    fit = Mock(return_value=[(float("nan"), 0.0, 0.0)] * 6)
    monkeypatch.setattr(layout, "fit_umap", fit)
    result = layout.plan_layout(rows, groups, {})
    assert len(result) == 6 and rows[1].note_id not in result
    assert list(fit.call_args.args[0]) == [row.vector for row in [rows[0], *rows[2:]]]
    assert all(all(map(math.isfinite, point.xyz)) for point in result.values())


def test_align_rotates_and_translates_in_the_previous_frame():
    points = [(0, 0, 0), (2, 0, 0), (0, 3, 0), (1, 2, 4)]
    anchors = [(0, (10, 20, 30)), (1, (10, 22, 30)), (2, (7, 20, 30))]
    aligned = layout.align(points, anchors)
    for index, expected in anchors:
        assert aligned[index] == pytest.approx(expected)
    assert aligned[3] == pytest.approx((8, 21, 34))
