"""Group only mutually confirmed originals, never derived notes."""
from functools import cache
from itertools import combinations, product
import json
import math
from uuid import UUID

from . import bridge
from .store import Input


# Provisional until calibrated on real notes.
MERGE_COSINE_THRESHOLD = 0.90


def candidate_pairs(rows: list[Input]) -> list[tuple[UUID, UUID]]:
    norms = {r.note_id: math.hypot(*r.vector) for r in rows}
    scored = []
    for a, b in combinations(sorted(rows, key=lambda r: r.note_id), 2):
        if a.brain_id != b.brain_id or (a.merge_id and a.merge_id == b.merge_id):
            continue
        score = math.sumprod(a.vector, b.vector) / (norms[a.note_id] * norms[b.note_id])
        if score >= MERGE_COSINE_THRESHOLD:
            scored.append((-score, a.note_id, b.note_id))
    return [(a, b) for _, a, b in sorted(scored)]


def claim_check_prompt(left: str, right: str) -> str:
    # The trusted comparison instructions live in the bridge's system message.
    return json.dumps([left, right])


def confirm_equivalent(left: str, right: str) -> bool:
    reply = bridge.generate("claim_check", claim_check_prompt(left, right))
    verdict = reply.get("verdict")
    if verdict not in ("equivalent", "incompatible", "unrelated"):
        raise RuntimeError("Invalid claim verdict")
    return verdict == "equivalent"


def build_merge_groups(rows: list[Input]) -> dict[UUID, UUID]:
    """Keep published groups intact. Each extension must pass every cross-pair."""
    existing: dict[UUID, set[UUID]] = {}
    groups = {}
    texts = {}
    for row in rows:
        group = existing.setdefault(row.merge_id, set()) if row.merge_id else set()
        group.add(row.note_id)
        groups[row.note_id] = group
        texts[row.note_id] = row.text

    pairs = candidate_pairs(rows)
    candidates = set(pairs)

    @cache
    def matches(a: UUID, b: UUID) -> bool:
        return (a, b) in candidates and confirm_equivalent(texts[a], texts[b])

    for a, b in pairs:
        left, right = groups[a], groups[b]
        if left is right:
            continue
        if all(matches(min(x, y), max(x, y))
               for x, y in product(sorted(left), sorted(right))):
            left.update(right)
            for note in right:
                groups[note] = left
    return {note: min(group) for note, group in groups.items()}
