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
                   "app", "service", "company", "document", "model", "platform", "team",
                   "infrastructure", "server", "database", "api")),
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


def claim_check_prompt(left: Input, right: Input, *, neutral_source_labels: bool = False) -> str:
    notes = (left, right)
    if neutral_source_labels:
        source_ids = sorted({source_id for note in notes for source_id, _ in note.sources})
        aliases = {source_id: f"Source {index}" for index, source_id in enumerate(source_ids, 1)}
        labels = [[aliases[source_id] for source_id, _ in sorted(note.sources)] for note in notes]
    else:
        labels = [[label for _, label in note.sources] for note in notes]
    return json.dumps({
        "same_sources": same_sources(left, right),
        "claims": [
            {"text": note.text, "source_labels": source_labels}
            for note, source_labels in zip(notes, labels, strict=True)
        ],
    })


def grounded_entity(value: object, note: Input) -> str | None:
    if not isinstance(value, str):
        return None
    normalized = " ".join(value.casefold().split()).strip(" .,!?:;'\"")
    if not normalized or normalized in GENERIC_ENTITIES:
        return None
    if not re.search(r"(?<!\w)" + re.escape(value) + r"(?!\w)", note.text):
        return None
    return normalized


def grounded_subject(value: object, claim: object, note: Input) -> str | None:
    entity = grounded_entity(value, note)
    if not entity or not isinstance(claim, str) or claim != note.text.strip():
        return None
    # A note with several sentences can have several subjects. Abstain rather
    # than infer a subject from one sentence selected by the provider.
    if re.search(r"[.!?]\s+\S", claim):
        return None
    name = re.escape(value)
    beginning = rf"(?:[Tt]he\s+)?{name}(?=\s)"
    imperative = r"(?:name|use|keep|avoid|choose)\b"
    topic = rf"(?:[Ff]or|[Ii]n (?:the|your) subject line for)\s+{name},\s*(?i:{imperative})"
    restriction = r"(?:[Ff]or|[Ii]f|[Ww]hen|[Uu]nless)\b[^,]+,\s*"
    passive = (rf"^{restriction}[a-z][^,;.!?]*\b(?:is|are|was|were)\s+"
               rf"\w+ed\s+by\s+{name}[.!?]?$")
    command = rf"^(?i:{imperative})[^,;.!?]*\bfor\s+{name}[.!?]?$"
    if (re.match(rf"(?:{restriction})?{beginning}", claim)
            or re.match(topic, claim)
            or re.search(passive, claim)
            or re.search(command, claim)):
        return entity
    return None


def pair_key(left: Input, right: Input, *, neutral_source_labels: bool = False) -> PairKey:
    ordered = sorted((left, right), key=lambda note: note.note_id)
    payload = [(note.text, sorted(note.sources)) for note in ordered]
    digest = sha256()
    if neutral_source_labels:
        digest.update(b"neutral-source-labels:")
    digest.update(json.dumps(payload, ensure_ascii=False).encode("utf-8"))
    return ordered[0].note_id, ordered[1].note_id, digest.hexdigest()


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
