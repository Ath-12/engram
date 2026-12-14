from dataclasses import replace
import json
from math import sqrt
from unittest.mock import Mock
from uuid import UUID

import pytest

from dream.contradictions import classify_pair, CONTRADICTION_COSINE_THRESHOLD
from dream.merges import pair_key
from dream.runner import build_snapshot
from dream.store import Input, PairVerdict


LEFT = Input(UUID(int=1), UUID(int=20), [1, 0], "Acorn requires approval.", None, (("1", "A"),))
RIGHT = Input(UUID(int=2), LEFT.brain_id, [0.8, 0.6], "Acorn forbids approval.", None, (("2", "B"),))
CONFLICT = dict(verdict="incompatible", left_qualifiers=[], right_qualifiers=[],
                left="Acorn", right="Acorn", left_claim=LEFT.text, right_claim=RIGHT.text,
                rationale="Opposite approval requirements.")


def test_planted_contradiction(monkeypatch):
    fake = Mock(return_value=CONFLICT)
    monkeypatch.setattr("dream.bridge.generate", fake)
    plan = build_snapshot([RIGHT, LEFT], 2)
    assert plan.decisions == {pair_key(LEFT, RIGHT): PairVerdict("incompatible", CONFLICT["rationale"])}
    assert all(m.note_id == m.representative_id for m in plan.memberships)
    assert fake.call_count == 2
    for call in fake.call_args_list:
        op, prompt = call.args
        assert op == "claim_check"
        assert json.loads(prompt)["claims"] == [
            {"text": LEFT.text, "source_labels": ["A"]}, {"text": RIGHT.text, "source_labels": ["B"]}]


def test_neutral_claim_labels_and_cache(monkeypatch):
    imported = ("imported-source-id", "synthetic-client.txt")
    manual = ("manual-source-id", "Synthetic Manual Author")
    left = replace(LEFT, sources=(imported,))
    right = replace(RIGHT, sources=(manual, imported))
    fake = Mock(return_value=CONFLICT)
    monkeypatch.setattr("dream.bridge.generate", fake)

    descriptive = build_snapshot([right, left], 2)
    assert json.loads(fake.call_args.args[1])["claims"] == [
        {"text": left.text, "source_labels": [imported[1]]},
        {"text": right.text, "source_labels": [manual[1], imported[1]]},
    ]
    fake.reset_mock()
    neutral = build_snapshot([right, left], 2, descriptive.decisions, neutral_source_labels=True)
    assert set(neutral.decisions).isdisjoint(descriptive.decisions)
    assert list(neutral.decisions.values()) == list(descriptive.decisions.values())
    assert fake.call_count == 2
    for call in fake.call_args_list:
        op, prompt = call.args
        assert op == "claim_check"
        assert json.loads(prompt) == {
            "same_sources": False,
            "claims": [
                {"text": left.text, "source_labels": ["Source 1"]},
                {"text": right.text, "source_labels": ["Source 1", "Source 2"]},
            ],
        }
    fake.reset_mock()
    assert not build_snapshot([left, right], 2, neutral.decisions, neutral_source_labels=True).decisions
    fake.assert_not_called()

    classify_pair(left, replace(right, sources=left.sources), neutral_source_labels=True)
    assert json.loads(fake.call_args.args[1])["same_sources"] is True


@pytest.mark.parametrize("value", [["only for renewals"], ["invented"], None, []])
def test_conditions_and_qualifiers(monkeypatch, value):
    right = replace(RIGHT, text="Acorn forbids approval only for renewals.")
    fake = Mock(return_value={**CONFLICT, "right_claim": right.text, "right_qualifiers": value})
    monkeypatch.setattr("dream.bridge.generate", fake)
    assert classify_pair(LEFT, right).verdict == "unrelated"


@pytest.mark.parametrize("quote", ["ACORN", "corn", "acorn", "Acorn!", "none", "A", "Cedar", ""])
def test_verbatim_entity_quotes(monkeypatch, quote):
    fake = Mock(return_value={**CONFLICT, "left": quote})
    monkeypatch.setattr("dream.bridge.generate", fake)
    assert classify_pair(LEFT, replace(RIGHT, sources=LEFT.sources)).verdict == "unrelated"


def test_unnamed_cross_source(monkeypatch):
    left = replace(LEFT, text="The video has captions.")
    right = replace(RIGHT, text="The video has no captions.")
    fake = Mock(return_value={**CONFLICT, "left": "The video", "right": "The video",
                              "left_claim": left.text, "right_claim": right.text})
    monkeypatch.setattr("dream.bridge.generate", fake)
    assert classify_pair(left, right).verdict == "unrelated"


@pytest.mark.parametrize("second", [{"verdict": "unrelated"}, {"verdict": "equivalent"},
                                    {**CONFLICT, "verdict": "equivalent"},
                                    {**CONFLICT, "right": "invented"}])
def test_flipping_provider(monkeypatch, second):
    fake = Mock(side_effect=[CONFLICT, second])
    monkeypatch.setattr("dream.bridge.generate", fake)
    first = build_snapshot([LEFT, RIGHT], 2)
    assert first.decisions == {pair_key(LEFT, RIGHT): PairVerdict("unrelated")}
    assert not build_snapshot([LEFT, RIGHT], 2, first.decisions).decisions
    assert fake.call_count == 2


def test_candidate_threshold(monkeypatch):
    assert CONTRADICTION_COSINE_THRESHOLD == 0.75
    fake = Mock(return_value=CONFLICT)
    monkeypatch.setattr("dream.bridge.generate", fake)
    below = replace(RIGHT, vector=[0.74, sqrt(1 - 0.74**2)])
    assert not build_snapshot([LEFT, below], 2).decisions
    assert not build_snapshot([LEFT, replace(RIGHT, brain_id=UUID(int=99))], 2).decisions
    fake.assert_not_called()
    assert build_snapshot([LEFT, replace(RIGHT, vector=[0.75, sqrt(1 - 0.75**2)])], 2).decisions


def test_highest_similarity_first_and_deferred_pairs_have_no_effect(monkeypatch):
    monkeypatch.setattr("dream.contradictions.NEW_PAIR_BUDGET", 1)
    fake = Mock(return_value={"verdict": "unrelated"})
    monkeypatch.setattr("dream.bridge.generate", fake)
    third = replace(RIGHT, note_id=UUID(int=3))
    first = build_snapshot([third, RIGHT, LEFT], 2)
    assert first.deferred_count == 2
    assert list(first.decisions) == [pair_key(RIGHT, third)]
    assert len({m.representative_id for m in first.memberships}) == 3
    fake.return_value = CONFLICT
    second = build_snapshot([LEFT, RIGHT, third], 2, first.decisions)
    assert second.deferred_count == 1
    assert list(second.decisions) == [pair_key(LEFT, RIGHT)]
    assert second.decisions[pair_key(LEFT, RIGHT)].verdict == "incompatible"


def test_deferred_edge_blocks_transitive_merge(monkeypatch):
    monkeypatch.setattr("dream.contradictions.NEW_PAIR_BUDGET", 0)
    third = replace(LEFT, note_id=UUID(int=3))
    second = replace(LEFT, note_id=RIGHT.note_id)
    cached = {pair_key(LEFT, n): PairVerdict("equivalent") for n in (second, third)}
    snapshot = build_snapshot([LEFT, second, third], 2, cached)
    assert snapshot.deferred_count == 1 and not snapshot.decisions
    assert [m.representative_id for m in snapshot.memberships] == [LEFT.note_id, LEFT.note_id, third.note_id]

def test_disjoint_acorn_scope_with_always_incompatible_provider(monkeypatch):
    left = replace(LEFT, text="Acorn requires approval for new orders only.")
    right = replace(RIGHT, text="Acorn forbids approval for renewals only.")
    fake = Mock(return_value={**CONFLICT, "same_situation": True, "matching_qualifiers": True,
                              "left_claim": left.text, "right_claim": right.text,
                              "left_qualifiers": ["new orders only"],
                              "right_qualifiers": ["renewals only"]})
    monkeypatch.setattr("dream.bridge.generate", fake)
    snap = build_snapshot([left, right], 2)
    assert snap.decisions == {pair_key(left, right): PairVerdict("unrelated")}
    assert not build_snapshot([left, right], 2, snap.decisions).decisions
    assert fake.call_count == 1


def test_matching_conditions_are_grounded_and_confirmed(monkeypatch):
    left = replace(LEFT, text="Acorn requires approval for new orders only.")
    right = replace(RIGHT, text="Acorn forbids approval for NEW ORDERS ONLY.")
    fake = Mock(return_value={**CONFLICT, "left_claim": left.text, "right_claim": right.text,
                              "left_qualifiers": ["new orders only"],
                              "right_qualifiers": ["NEW ORDERS ONLY"]})
    monkeypatch.setattr("dream.bridge.generate", fake)
    assert classify_pair(left, right).verdict == "incompatible"
    assert fake.call_count == 2


def test_budget_interruption_during_confirmation_defers_pair(monkeypatch):
    from dream.bridge import AttemptBudgetExhausted

    fake = Mock(side_effect=[CONFLICT, AttemptBudgetExhausted()])
    monkeypatch.setattr("dream.bridge.generate", fake)
    partial = build_snapshot([LEFT, RIGHT], 2)
    assert partial.deferred_count == 1 and partial.decisions == {}
    fake.side_effect = [CONFLICT, CONFLICT]
    resumed = build_snapshot([LEFT, RIGHT], 2, partial.decisions)
    assert resumed.deferred_count == 0
    assert resumed.decisions[pair_key(LEFT, RIGHT)].verdict == "incompatible"
