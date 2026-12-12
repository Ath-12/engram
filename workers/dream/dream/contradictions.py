"""Classify original pairs once for both duplicate and contradiction decisions."""
from collections.abc import Iterable
from uuid import UUID

from . import bridge
from .merges import claim_check_prompt, grounded_entity, pair_key, same_sources
from .store import Input, PairKey, PairVerdict


# Provisional until calibrated against real notes. The budget counts pairs,
# including their grounding and confirmation calls, not individual HTTP attempts.
CONTRADICTION_COSINE_THRESHOLD = 0.75
NEW_PAIR_BUDGET = 40
REJECTED = PairVerdict("unrelated")


def validate_incompatibility(reply: dict, left: Input, right: Input) -> str | None:
    if (reply.get("verdict") != "incompatible" or reply.get("same_situation") is not True
            or reply.get("matching_qualifiers") is not True):
        return None
    entity = grounded_entity(reply.get("left"), left, verbatim=True)
    if entity and entity == grounded_entity(reply.get("right"), right, verbatim=True):
        return entity
    return None


def confirm_claim(prompt: str) -> dict:
    reply = bridge.generate("claim_check", prompt)
    if reply.get("verdict") not in ("equivalent", "incompatible", "unrelated"):
        raise RuntimeError("Invalid claim verdict")
    return reply


def classify_pair(left: Input, right: Input) -> PairVerdict:
    prompt = claim_check_prompt(left, right)
    reply = confirm_claim(prompt)
    if reply["verdict"] == "incompatible":
        entity = validate_incompatibility(reply, left, right)
        if entity and validate_incompatibility(confirm_claim(prompt), left, right) == entity:
            return PairVerdict("incompatible", reply["rationale"])
        return REJECTED
    if reply["verdict"] == "equivalent":
        if not same_sources(left, right):
            grounded = bridge.generate("entity_grounding", prompt)
            entity = grounded_entity(grounded.get("left"), left)
            if not entity or entity != grounded_entity(grounded.get("right"), right):
                return REJECTED
        if confirm_claim(prompt)["verdict"] == "equivalent":
            return PairVerdict("equivalent")
    return REJECTED


def classify_candidates(
    pairs: Iterable[tuple[UUID, UUID]],
    notes: dict[UUID, Input],
    cached: dict[PairKey, PairVerdict],
) -> tuple[set[tuple[UUID, UUID]], dict[PairKey, PairVerdict], int]:
    decisions: dict[PairKey, PairVerdict] = {}
    equivalent = set()
    deferred = 0
    for a, b in pairs:
        left, right = notes[a], notes[b]
        key = pair_key(left, right)
        verdict = cached.get(key)
        if verdict is None:
            if len(decisions) >= NEW_PAIR_BUDGET:
                deferred += 1
                continue
            verdict = decisions[key] = classify_pair(left, right)
        if verdict.verdict == "equivalent":
            equivalent.add((a, b))
    return equivalent, decisions, deferred
