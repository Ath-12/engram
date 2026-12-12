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
        if a.brain_id != b.brain_id or (
            a.entity_checked and b.entity_checked and a.merge_id and a.merge_id == b.merge_id
        ):
            continue
        score = math.sumprod(a.vector, b.vector) / (norms[a.note_id] * norms[b.note_id])
        if score >= MERGE_COSINE_THRESHOLD:
            scored.append((-score, a.note_id, b.note_id))
    return [(a, b) for _, a, b in sorted(scored)]


def claim_check_prompt(left: Input, right: Input) -> str:
    # The trusted comparison instructions live in the bridge's system message.
    left_sources = {source_id for source_id, _ in left.sources}
    right_sources = {source_id for source_id, _ in right.sources}
    return json.dumps({
        "same_sources": bool(left_sources) and left_sources == right_sources,
        "claims": [
            {"text": note.text, "source_labels": [label for _, label in note.sources]}
            for note in (left, right)
        ],
    })


def confirm_equivalent(left: Input, right: Input) -> bool:
    reply = bridge.generate("claim_check", claim_check_prompt(left, right))
    verdict = reply.get("verdict")
    if verdict not in ("equivalent", "incompatible", "unrelated"):
        raise RuntimeError("Invalid claim verdict")
    return verdict == "equivalent"


def build_merge_groups(rows: list[Input]) -> dict[UUID, UUID]:
    """Keep entity-checked groups intact and reconsider groups accepted before that check."""
    existing: dict[UUID, set[UUID]] = {}
    groups = {}
    notes = {}
    for row in rows:
        group = existing.setdefault(row.merge_id, set()) if row.merge_id and row.entity_checked else set()
        group.add(row.note_id)
        groups[row.note_id] = group
        notes[row.note_id] = row

    pairs = candidate_pairs(rows)
    candidates = set(pairs)

    @cache
    def matches(a: UUID, b: UUID) -> bool:
        return (a, b) in candidates and confirm_equivalent(notes[a], notes[b])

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
