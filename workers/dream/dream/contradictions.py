"""Classify original pairs once for both duplicate and contradiction decisions."""
from collections.abc import Iterable
from uuid import UUID

from . import bridge
from .merges import claim_check_prompt, grounded_entity, pair_key
from .store import Input, PairKey, PairVerdict


# Provisional until calibrated against real notes. The budget counts pairs,
# including their grounding and confirmation calls, not individual HTTP attempts.
CONTRADICTION_COSINE_THRESHOLD = 0.75
NEW_PAIR_BUDGET = 40
REJECTED = PairVerdict("unrelated")


def normalized_condition(value: object, note: Input) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return None
    quote = value.casefold()
    if quote == "none stated":
        return ""
    if quote not in note.text.casefold():
        return None
    return " ".join(quote.split()).strip(" .,;:!?") or None


def grounded_claim_evidence(reply: dict, left: Input, right: Input) -> tuple[str, str] | None:
    condition = normalized_condition(reply.get("left_condition"), left)
    if condition is None or condition != normalized_condition(reply.get("right_condition"), right):
        return None
    entity = grounded_entity(reply.get("left"), left)
    if entity and entity == grounded_entity(reply.get("right"), right):
        return entity, condition
    return None


def confirm_claim(prompt: str) -> dict:
    reply = bridge.generate("claim_check", prompt)
    if reply.get("verdict") not in ("equivalent", "incompatible", "unrelated"):
        raise RuntimeError("Invalid claim verdict")
    return reply


def classify_pair(left: Input, right: Input) -> PairVerdict:
    prompt = claim_check_prompt(left, right)
    reply = confirm_claim(prompt)
    verdict = reply["verdict"]
    if verdict == "unrelated":
        return REJECTED
    evidence = grounded_claim_evidence(reply, left, right)
    if evidence is not None:
        confirmation = confirm_claim(prompt)
        if confirmation["verdict"] != verdict or grounded_claim_evidence(confirmation, left, right) != evidence:
            return REJECTED
        if verdict == "incompatible":
            return PairVerdict("incompatible", reply["rationale"])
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
    attempt_budget_exhausted = False
    for a, b in pairs:
        left, right = notes[a], notes[b]
        key = pair_key(left, right)
        verdict = cached.get(key)
        if verdict is None:
            if attempt_budget_exhausted or len(decisions) >= NEW_PAIR_BUDGET:
                deferred += 1
                continue
            try:
                verdict = decisions[key] = classify_pair(left, right)
            except bridge.AttemptBudgetExhausted:
                attempt_budget_exhausted = True
                deferred += 1
                continue
        if verdict.verdict == "equivalent":
            equivalent.add((a, b))
    return equivalent, decisions, deferred
