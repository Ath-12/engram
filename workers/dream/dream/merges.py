"""Group only mutually confirmed originals, never derived notes."""
from functools import cache
from hashlib import sha256
from itertools import combinations, product
import json
import math
import re
from uuid import UUID

from . import bridge
from .store import Input, PairKey


# Provisional until calibrated on real notes.
MERGE_COSINE_THRESHOLD = 0.90
GENERIC_ENTITIES = {
    "none", "unknown", "it", "they", "them", "this", "that", "we", "he", "she",
    *(f"{prefix}{noun}" for prefix in ("", "the ", "this ", "that ")
      for noun in ("video", "curriculum", "course", "product", "tool", "program",
                   "app", "service", "company", "document", "model", "platform", "team")),
}


def candidate_pairs(rows: list[Input]) -> list[tuple[UUID, UUID]]:
    norms = {r.note_id: math.hypot(*r.vector) for r in rows}
    scored = []
    for a, b in combinations(sorted(rows, key=lambda r: r.note_id), 2):
        if a.brain_id != b.brain_id:
            continue
        score = math.sumprod(a.vector, b.vector) / (norms[a.note_id] * norms[b.note_id])
        if score >= MERGE_COSINE_THRESHOLD:
            scored.append((-score, a.note_id, b.note_id))
    return [(a, b) for _, a, b in sorted(scored)]


def same_sources(left: Input, right: Input) -> bool:
    left_sources = {source_id for source_id, _ in left.sources}
    right_sources = {source_id for source_id, _ in right.sources}
    return bool(left_sources) and left_sources == right_sources


def claim_check_prompt(left: Input, right: Input) -> str:
    return json.dumps({
        "same_sources": same_sources(left, right),
        "claims": [
            {"text": note.text, "source_labels": [label for _, label in note.sources]}
            for note in (left, right)
        ],
    })


def claim_is_equivalent(prompt: str) -> bool:
    reply = bridge.generate("claim_check", prompt)
    verdict = reply.get("verdict")
    if verdict not in ("equivalent", "incompatible", "unrelated"):
        raise RuntimeError("Invalid claim verdict")
    return verdict == "equivalent"


def grounded_entity(value: object, note: Input) -> str | None:
    if not isinstance(value, str):
        return None
    quote = value.strip()
    normalized = " ".join(quote.casefold().split()).strip(" .,!?:;'\"")
    if not normalized or normalized in GENERIC_ENTITIES:
        return None
    if not re.search(r"(?<!\w)" + re.escape(quote) + r"(?!\w)", note.text, re.IGNORECASE):
        return None
    return normalized


def confirm_equivalent(left: Input, right: Input) -> bool:
    prompt = claim_check_prompt(left, right)
    if not claim_is_equivalent(prompt):
        return False
    if not same_sources(left, right):
        grounded = bridge.generate("entity_grounding", prompt)
        left_entity = grounded_entity(grounded.get("left"), left)
        if left_entity is None or left_entity != grounded_entity(grounded.get("right"), right):
            return False
    return claim_is_equivalent(prompt)


def pair_key(left: Input, right: Input) -> PairKey:
    ordered = sorted((left, right), key=lambda note: note.note_id)
    payload = [(note.text, sorted(note.sources)) for note in ordered]
    digest = sha256(json.dumps(payload, ensure_ascii=False).encode("utf-8")).hexdigest()
    return ordered[0].note_id, ordered[1].note_id, digest


def build_merge_groups(rows: list[Input], cached: dict[PairKey, bool] | None = None,
                       decided: dict[PairKey, bool] | None = None) -> dict[UUID, UUID]:
    """Rebuild groups from the same ordered candidates and versioned pair verdicts."""
    cached = {} if cached is None else cached
    decided = {} if decided is None else decided
    groups = {row.note_id: {row.note_id} for row in rows}
    notes = {row.note_id: row for row in rows}

    pairs = candidate_pairs(rows)
    candidates = set(pairs)

    @cache
    def matches(a: UUID, b: UUID) -> bool:
        if (a, b) not in candidates:
            return False
        key = pair_key(notes[a], notes[b])
        if key in cached:
            return cached[key]
        decided[key] = confirm_equivalent(notes[a], notes[b])
        return decided[key]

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
