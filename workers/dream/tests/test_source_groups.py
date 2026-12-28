from uuid import UUID

import numpy as np
import pytest
from sklearn.preprocessing import normalize

from dream.source_groups import join_existing, propose, recover
from dream.store import Input
from measure_sources import passes, quality


def test_splits_unrelated_sections_and_leaves_isolated_outsiders():
    x = np.vstack([np.tile(v, (12, 1)) for v in np.eye(8)] + [np.zeros((1, 8))])
    x = normalize(np.column_stack([x, [0]*96 + [1]]))
    sources = [frozenset([str(i // 24)]) for i in range(96)] + [frozenset(["0"])]
    groups = recover(x, [], sources)
    assert {frozenset(g) for g in groups} == {frozenset(range(i, i+12)) for i in range(0, 96, 12)}


def test_multiple_sources_have_one_deterministic_assignment():
    x = normalize(np.vstack([np.tile(v, (10, 1)) for v in np.eye(4)]))
    files = [frozenset(["b", "a"]) for _ in x]
    groups = recover(x, [], files)
    assert set().union(*groups) == set(range(40)) and sum(map(len, groups)) == 40
    rows = [Input(UUID(int=i+1), UUID(int=0), v.tolist(), "", None, (("a",""),("b","")))
            for i, v in enumerate(x)]
    assert propose(rows, {}) == propose(rows[::-1], {})


def test_existing_destination_requires_a_clear_supported_match_and_space():
    groups = [list(range(99)), list(range(99, 104))]
    x = normalize([[1,0,0]]*99 + [[0,1,0]]*5 +
                  [[1,1,0],[1,0,0],[1,0,.1],[0,1,0],[0,.55,.84],[1,0,0]])
    sources = [frozenset(["shared"]) for _ in x]
    sources[107] = frozenset(["other"])
    available = set(range(104,110))
    join_existing(x, groups, sources, available)
    assert groups[0][-1] == 105 and len(groups[0]) == 100
    assert available == {104,106,107,108,109}


def test_no_source_evidence_or_too_few_leftovers():
    x = np.eye(9)
    assert not recover(x, [], [frozenset()]*5 + [frozenset(["a"])]*4)


def test_scoring_counts_ties_and_both_kinds_of_outlier_as_errors():
    result = quality([{0,1,2,3},{4,5}], [1,1,-1,-2,2,3,-1,-2], set(range(8)))
    assert (result["correct"], result["placed"]) == (2,6)
    assert result["unrelated_left"] == result["strays_left"] == 1


@pytest.mark.parametrize("key,value", [("inbox", 547), ("correct", 2789), ("unrelated_left", 159)])
def test_acceptance_boundaries(key, value):
    result = dict(inbox=545, placed=3100, correct=2790, unrelated_left=160)
    assert passes(result, [3281,3281], True, 59.99, 100)
    assert not passes(dict(result, **{key:value}), [3281,3281], True, 59.99, 100)
    assert not passes(result, [3281,3280], True, 59.99, 100)
    assert not passes(result, [3281,3281], True, 60, 100)
    assert not passes(result, [3281,3281], False, 59.99, 100)
    assert not passes(result, [3281,3281], True, 59.99, 101)
