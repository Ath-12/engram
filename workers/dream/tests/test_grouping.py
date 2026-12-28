from uuid import UUID
import numpy as np
from sklearn.preprocessing import normalize

from dream.preview import cluster, summarize
from dream.grouping import attach, residual_groups
from dream.store import Input


def test_strong_unambiguous_and_bounded():
    groups = [list(range(99)), list(range(99, 104))]
    x = normalize([[1, 0, 0]] * 99 + [[0, 1, 0]] * 5
                  + [[1, 1, 0], [0, 0, 1], [.9, 0, .4], [1, 0, 0], [0, .7, .7]])
    remaining = set(range(104, 109))
    attach(x, groups, remaining)
    assert groups[0][-1] == 107 and len(groups[0]) == 100
    assert remaining == {104, 105, 106, 108}


def test_residual_groups_reject_singletons_and_enforce_cap():
    x = normalize([[1, i/1000, 0] for i in range(210)] + [[0, 0, 1]])
    groups = list(residual_groups(x, set(range(211))))
    assert groups and all(5 <= len(g) <= 100 for g in groups)
    assert 210 not in set().union(*groups)


def test_isolated_notes_cannot_form_a_brain():
    rows = [Input(UUID(int=i+1), UUID(int=0), v.tolist(), "", None)
            for i, v in enumerate(np.eye(16))]
    assert cluster(rows) == []


def test_candidate_uses_stable_ids_and_keeps_manual_brains():
    inbox, left, right, manual = (UUID(int=i) for i in range(4))
    catalog = {inbox: ("Inbox", False), left: ("", True), right: ("", True), manual: ("", False)}
    rows = [Input(UUID(int=i+10), left if i < 6 else right,
                  [1, i/1000, 0] if i < 6 else [0, i/1000, 1], "", None)
            for i in range(12)]
    rows += [Input(UUID(int=22), manual, [1, 0, 0], "", None),
             Input(UUID(int=23), inbox, [0, -1, 0], "", None),
             Input(UUID(int=24), inbox, [1, 0, 0], "", None)]
    originals = {r.note_id: frozenset([r.note_id]) for r in rows}
    assert summarize(rows, originals, catalog) == (15, 3, 2, 1, 7, 1)
    assert cluster(rows[:12]) == cluster(rows[11::-1])
    assert summarize([], {}, catalog) == (0, 0, 0, 0, 0, 0)


def test_empty_small_and_outlier_scoring():
    from measure_grouping import correct
    assert cluster([]) == []
    assert correct([{0, 1, 2}, {3, 4}, {5}], [1, 1, -1, 2, 3, -1]) == {0, 1}
