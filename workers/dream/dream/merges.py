"""Group only mutually confirmed originals, never derived notes."""
from hashlib import sha256
from itertools import combinations, product
import json
import math
import re
from uuid import UUID

from .store import Input, PairKey


# Provisional until calibrated on real notes.
MERGE_COSINE_THRESHOLD = 0.90
GENERIC_ENTITIES = {
    "none", "unknown", "it", "they", "them", "this", "that", "we", "he", "she",
    *(f"{prefix}{noun}" for prefix in ("", "the ", "this ", "that ")
      for noun in ("video", "curriculum", "course", "product", "tool", "program",
                   "app", "service", "company", "document", "model", "platform", "team")),
}


def scored_candidates(rows: list[Input], threshold: float) -> list[tuple[float, UUID, UUID]]:
    norms = {r.note_id: math.hypot(*r.vector) for r in rows}
    scored = []
    for a, b in combinations(sorted(rows, key=lambda r: r.note_id), 2):
        if a.brain_id != b.brain_id:
            continue
        score = math.sumprod(a.vector, b.vector) / (norms[a.note_id] * norms[b.note_id])
        if score >= threshold:
            scored.append((score, a.note_id, b.note_id))
    return sorted(scored, key=lambda pair: (-pair[0], pair[1], pair[2]))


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


def grounded_entity(value: object, note: Input, *, verbatim: bool = False) -> str | None:
    if not isinstance(value, str):
        return None
    quote = value if verbatim else value.strip()
    normalized = " ".join(quote.casefold().split()).strip(" .,!?:;'\"")
    if not normalized or normalized in GENERIC_ENTITIES:
        return None
    if not re.search(r"(?<!\w)" + re.escape(quote) + r"(?!\w)", note.text, 0 if verbatim else re.IGNORECASE):
        return None
    return normalized


def pair_key(left: Input, right: Input) -> PairKey:
    ordered = sorted((left, right), key=lambda note: note.note_id)
    payload = [(note.text, sorted(note.sources)) for note in ordered]
    digest = sha256(json.dumps(payload, ensure_ascii=False).encode("utf-8")).hexdigest()
    return ordered[0].note_id, ordered[1].note_id, digest


def build_merge_groups(rows: list[Input], pairs: list[tuple[UUID, UUID]]) -> dict[UUID, UUID]:
    """A deferred or unconfirmed edge cannot join two groups."""
    groups = {row.note_id: {row.note_id} for row in rows}
    confirmed = set(pairs)
    for a, b in pairs:
        left, right = groups[a], groups[b]
        if left is right:
            continue
        if all((min(x, y), max(x, y)) in confirmed
               for x, y in product(sorted(left), sorted(right))):
            left.update(right)
            for note in right:
                groups[note] = left
    return {note: min(group) for note, group in groups.items()}
