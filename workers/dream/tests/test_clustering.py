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
    # Nine notes are too few for global grouping, but six have both source and topic support.
    assert cluster([replace(r, sources=()) for r in rows[:9]]) == cluster([]) == []
    assert cluster(rows[:9]) == expected[:1]
    from dream.clustering import label_reserve
    assert label_reserve(rows[:9], {uid(1): ('Inbox', False)}) == 24
    assert cluster([replace(row, vector=[1, 0, 0]) for row in rows]) == []


def test_large_topics_split_deterministically():
    from dream.clustering import cluster
    rows = [Input(uid(i + 10), uid(1), [1, i / 1000, 0] if i < 107 else [0, i / 1000, 1],
                  "synthetic", None) for i in range(215)]
    groups = cluster(rows)
    assert len(groups) == 6
    assert groups == cluster(rows[::-1])
    for topic in (rows[:107], rows[107:]):
        ids = {row.note_id for row in topic}
        parts = [group for group in groups if group <= ids]
        assert len(parts) == 3
        assert set().union(*parts) == ids
        assert sum(map(len, parts)) == len(ids)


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
    assert match_brains([right], {uid(3): left | right | {uid(77)}})[right] == uid(3)


def test_three_way_split_and_recombination_preserve_one_id():
    from dream.clustering import match_brains
    children = [frozenset(map(uid, range(start, start + 6))) for start in (10, 16, 22)]
    combined = frozenset().union(*children)
    split = match_brains(children, {uid(2): combined})
    assert split[children[0]] == uid(2)
    assert len(set(split.values())) == 3
    assert match_brains(children[::-1], {uid(2): combined}) == split
    prior = {brain: members for members, brain in split.items()}
    assert match_brains([combined], prior) == {combined: uid(2)}
    assert match_brains([combined], dict(reversed(list(prior.items())))) == {combined: uid(2)}
    larger = children[0] | children[1]
    two = match_brains([children[2], larger], {uid(2): combined})
    assert two[larger] == uid(2)
    assert match_brains([combined], {brain: members for members, brain in two.items()}) == {combined: uid(2)}


def test_label_cache_privacy_and_budget(monkeypatch):
    from dream.clustering import plan_brains
    rows = topics()
    representatives = {r.note_id: r.note_id for r in rows}
    calls = []

    def fake(operation, prompt, *, blocked_identifiers):
        assert operation == "label"
        assert len(json.loads(prompt)["excerpts"]) == 5
        assert "private.md" not in prompt and "secret-id" not in prompt
        assert set(blocked_identifiers) == {"private.md", "secret-id"}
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
    assert [b.name for b in labels if not b.key] == ["Related notes · draft"]
    cache = {b.key: b.name for b in labels if b.key}
    _, complete = plan(cache)
    assert len(calls) == 3 and len({b.name for b in complete}) == 2
    assert all(b.key for b in complete)
    cache = {b.key: b.name for b in complete}
    assert plan(cache) == (targets, complete)
    assert len(calls) == 3
    plan(cache, False)
    assert len(calls) == 5


def test_unexpected_provider_failure_propagates(monkeypatch):
    from dream.clustering import plan_brains
    def fail(*args, **kwargs):
        raise RuntimeError("provider failed")
    monkeypatch.setattr(bridge, "generate", fail)
    rows = topics()
    with pytest.raises(RuntimeError, match="provider failed"):
        plan_brains(rows, {r.note_id: r.note_id for r in rows},
                    {uid(1): ("Inbox", False)}, {}, {}, True)


def test_name_disambiguation_avoids_identifiers_in_the_suffix():
    from dream.clustering import identifier_pattern, unique_name
    assert unique_name("Topic", uid(2), {"topic": uid(1)}, identifier_pattern(("(",))) == "Topic 2"


@pytest.mark.parametrize("code", ["invalid_output", "provider_failed"])
def test_provider_failure_propagates_only_without_success(monkeypatch, code):
    from io import StringIO
    from dream.clustering import plan_brains
    rows = topics()
    original = bridge.generate
    calls = []
    def fake(operation, prompt, *, blocked_identifiers):
        calls.append(prompt)
        reply = {"value": {"label": "Outreach"}} if len(calls) == 1 else {"error": code}
        return original(operation, prompt, StringIO(json.dumps(reply)), StringIO(),
                        blocked_identifiers=blocked_identifiers)
    monkeypatch.setattr(bridge, "generate", fake)
    _, labels = plan_brains(rows, {r.note_id: r.note_id for r in rows},
                            {uid(1): ("Inbox", False)}, {}, {}, False)
    assert len(calls) == len(labels) == 2
    assert sorted(label.key is None for label in labels) == [False, True]


def test_short_source_labels_do_not_mangle_outreach_excerpts():
    from dream.clustering import identifier_pattern
    assert identifier_pattern(("AI",)).sub(" ", "AI improves Email Outreach.") == "  improves Email Outreach."
    assert identifier_pattern(("Email",)).search("Email Outreach")


@pytest.mark.parametrize("stop", [bridge.InvalidOutput, bridge.AttemptBudgetExhausted])
@pytest.mark.parametrize("unsafe", ["private.md", "older-name.txt", "/old/import", "old-deck.pptx", "drive/archive"])
def test_failed_refresh_preserves_only_safe_prior_names(monkeypatch, stop, unsafe):
    from dream.clustering import plan_brains
    rows = [replace(row, brain_id=uid(2 if i < 6 else 3)) for i, row in enumerate(topics())]
    catalog = {uid(1): ("Inbox", False), uid(2): ("Outreach", True), uid(3): (unsafe, True)}
    def fail(*args, **kwargs):
        raise stop()
    monkeypatch.setattr(bridge, "generate", fail)
    targets, labels = plan_brains(rows, {r.note_id: r.note_id for r in rows}, catalog, {}, {}, True)
    assert targets == {r.note_id: r.brain_id for r in rows}
    assert all(label.key is None for label in labels)
    assert labels[0].name == "Outreach"
    assert labels[1].name == "Related notes · draft"


def test_pair_budget_does_not_stop_labels(monkeypatch):
    provider = bridge.ProviderSession()
    provider.reserve_labels = 65
    def fake(operation, prompt, **kwargs):
        if operation == "claim_check":
            raise bridge.AttemptBudgetExhausted()
        return {"label": "Mail"}
    monkeypatch.setattr(bridge, "generate", fake)
    with pytest.raises(bridge.AttemptBudgetExhausted):
        provider.generate("claim_check", "test")
    assert not provider.stopped
    assert provider.generate("label", "test") == {"label": "Mail"}

def test_65_temporary_names_before_refresh(monkeypatch):
    from dream.clustering import plan_brains
    groups = [frozenset([uid(100+i)]) for i in range(87)]
    monkeypatch.setattr("dream.clustering.propose", lambda _, previous: (groups, set()))
    catalog = {uid(1): ("Inbox", False)}
    rows = []
    for i, group in enumerate(groups):
        brain = uid(i+2)
        catalog[brain] = (f"Existing {i}" if i < 22 else f"Brain {brain.hex[:8]}", True)
        rows.append(replace(topics()[0], note_id=next(iter(group)), brain_id=brain, text=f"Sample {i}"))
    calls = []
    def fake(operation, prompt, **kwargs):
        calls.append(json.loads(prompt)["excerpts"][0])
        if len(calls)>65:
            raise bridge.AttemptBudgetExhausted()
        return {"label": f"Subject {len(calls)}"}
    monkeypatch.setattr(bridge, "generate", fake)
    _, labels = plan_brains(rows, {r.note_id:r.note_id for r in rows}, catalog, {}, {}, True)
    from dream.clustering import label_reserve
    assert label_reserve(rows, catalog) == 65
    assert calls[0] == "Sample 22"
    assert sum(label.key is not None for label in labels) == 65
    assert all(label.name.startswith("Subject") for label in labels if label.brain_id.int >= 24)
    assert all(label.name.startswith("Existing") for label in labels if label.brain_id.int < 24)


def test_distinctive_names_are_private_unique_and_retryable(monkeypatch):
    from dream.clustering import plan_brains, needs_name
    rows = [replace(row, text="Agents memory retrieval secret-id private.md /home/hidden.csv")
            for row in topics()]
    ids = {r.note_id: r.note_id for r in rows}
    catalog = {uid(1): ("Inbox", False)}

    def fail(*args, **kwargs):
        raise bridge.InvalidOutput()

    monkeypatch.setattr(bridge, "generate", fail)
    targets, labels = plan_brains(rows, ids, catalog, {}, {}, True)
    assert {label.name for label in labels} == {"Agents, memory, retrieval · draft",
                                                "Agents, memory, retrieval · draft (2)"}
    assert all(label.key is None for label in labels)
    catalog.update({b.brain_id: (b.name, True) for b in labels})
    assert all(needs_name(b.brain_id, catalog) for b in labels)
    catalog[labels[1].brain_id] = ("Curated", True)
    rows = [replace(r, brain_id=targets[r.note_id]) for r in rows]
    monkeypatch.setattr(bridge, "generate", lambda *args, **kwargs: {"label": "Refined"})
    _, refreshed = plan_brains(rows, ids, catalog, {}, {}, True)
    assert {b.name for b in refreshed} == {"Curated", "Refined"}
    assert next(b for b in refreshed if b.name == "Refined").key


def test_merge_combines_all_source_ids_before_recovery(monkeypatch):
    from dream.clustering import plan_brains
    rows = [replace(r, sources=((str(i), f"private-{i}.pdf"),)) for i, r in enumerate(topics())]
    reps = {r.note_id: r.note_id for r in rows}
    reps[uid(11)] = uid(10)
    def checked(canonical, previous):
        merged = next(row for row in canonical if row.note_id == uid(10))
        assert {s for s, _ in merged.sources} == {"0", "1"}
        assert len(canonical) == 11
        return [], set()
    monkeypatch.setattr("dream.clustering.propose", checked)
    targets, names = plan_brains(rows, reps, {uid(1): ("Inbox", False)}, {}, {}, True)
    assert len(targets) == 11 and names == []


def test_provider_and_cache_cannot_name_a_brain_after_a_file(monkeypatch):
    from dream.clustering import plan_brains
    rows = topics()
    ids = {r.note_id: r.note_id for r in rows}
    catalog = {uid(1): ("Inbox", False)}
    monkeypatch.setattr(bridge, "generate", lambda *args, **kwargs: {"label": "Safe"})
    _, valid = plan_brains(rows, ids, catalog, {}, {}, True)
    cache = {b.key: "unseen.pptx" for b in valid}
    monkeypatch.setattr(bridge, "generate", lambda *args, **kwargs: {"label": "unseen/path"})
    _, labels = plan_brains(rows, ids, catalog, cache, {}, True)
    assert len(labels) == 2 and all(label.key is None and "unseen" not in label.name for label in labels)
