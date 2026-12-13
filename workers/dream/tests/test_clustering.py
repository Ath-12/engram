import json
from dataclasses import replace
from uuid import UUID

import pytest

from dream import bridge
from dream.store import Input


def uid(n):
    return UUID(int=n)


def topics():
    return [
        Input(uid(i + 10), uid(1), [1, i / 100, 0] if i < 6 else [0, i / 100, 1],
              f"Topic {i // 6} example {i}", None, (("secret-id", "private.md"),))
        for i in range(12)
    ]


def test_topics_noise_and_order():
    from dream.clustering import cluster
    rows = topics() + [Input(uid(99), uid(1), [0, -1, 0], "noise", None)]
    expected = [frozenset(uid(i) for i in range(start, start + 6)) for start in (10, 16)]
    assert cluster(rows) == cluster(rows[::-1]) == expected
    assert cluster(rows[:9]) == cluster([]) == []
    assert cluster([replace(row, vector=[1, 0, 0]) for row in rows]) == []


def test_small_library_scale():
    from dream.clustering import cluster
    rows = [Input(uid(i + 10), uid(1), [1, i / 1000, 0] if i < 107 else [0, i / 1000, 1],
                  "synthetic", None) for i in range(215)]
    assert cluster(rows) == [frozenset(r.note_id for r in rows[:107]),
                             frozenset(r.note_id for r in rows[107:])]


def test_identity_survives_growth_split_and_combination():
    from dream.clustering import match_brains
    left = frozenset(map(uid, range(10, 16)))
    right = frozenset(map(uid, range(16, 22)))
    grown = left | {uid(77)}
    old = {uid(2): left, uid(3): right}
    assert match_brains([grown, right], old)[grown] == uid(2)
    assert match_brains([left | right], old)[left | right] == uid(2)
    split = match_brains([right, left], {uid(2): left | right})
    assert split[left] == uid(2) and split[right] != uid(2)
    assert match_brains([right], {uid(3): left})[right] == match_brains([right], {})[right]
    assert match_brains([right], {uid(3): left | right | {uid(77)}})[right] != uid(3)


def test_label_cache_privacy_and_budget(monkeypatch):
    from dream.clustering import plan_brains
    rows = topics()
    representatives = {r.note_id: r.note_id for r in rows}
    calls = []

    def fake(operation, prompt):
        assert operation == "label"
        assert len(json.loads(prompt)["excerpts"]) == 5
        assert "private.md" not in prompt and "secret-id" not in prompt
        calls.append(prompt)
        if len(calls) == 2:
            raise bridge.AttemptBudgetExhausted()
        return {"label": "Topic"}

    monkeypatch.setattr(bridge, "generate", fake)
    def plan(cache, neutral=True):
        return plan_brains(rows, representatives, {uid(1): ("Inbox", False)}, cache, {}, neutral)
    targets, labels = plan({})
    assert len(set(targets.values())) == 2
    assert len(calls) == 2
    assert [b.name for b in labels if not b.key][0].startswith("Brain ")
    cache = {b.key: b.name for b in labels if b.key}
    _, complete = plan(cache)
    assert len(calls) == 3 and len({b.name for b in complete}) == 2
    assert all(b.key for b in complete)
    cache = {b.key: b.name for b in complete}
    assert plan(cache) == (targets, complete)
    assert len(calls) == 3
    plan(cache, False)
    assert len(calls) == 5


def test_provider_failure_propagates(monkeypatch):
    from dream.clustering import plan_brains
    def fail(*args):
        raise RuntimeError("provider failed")
    monkeypatch.setattr(bridge, "generate", fail)
    rows = topics()
    with pytest.raises(RuntimeError, match="provider failed"):
        plan_brains(rows, {r.note_id: r.note_id for r in rows},
                    {uid(1): ("Inbox", False)}, {}, {}, True)
