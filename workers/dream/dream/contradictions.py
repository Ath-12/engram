"""Classify original pairs once for both duplicate and contradiction decisions."""
from collections.abc import Iterable
import re
from uuid import UUID

from . import bridge
from .merges import claim_check_prompt, grounded_subject, pair_key
from .store import Input, PairKey, PairVerdict


# The worker budgets pairs. The bridge separately budgets HTTP attempts, which
# include claim checks, confirmations, retries and fallback.
CONTRADICTION_COSINE_THRESHOLD = 0.75
NEW_PAIR_BUDGET = 40
REJECTED = PairVerdict("unrelated")

SCOPE_INTRO = (
    r"only\s+for|for|if|unless|when|except|before|after|until|during|"
    r"provided(?:\s+that)?|subject\s+to|limited\s+to"
)
SCOPE_PHRASE = re.compile(
    rf"\b(?P<intro>{SCOPE_INTRO})\s+(?P<body>[^,.!?;]+?)"
    rf"(?=\s+(?:(?:and|or)\s+)?(?:{SCOPE_INTRO})\s+|[,.!?;]|$)",
    re.IGNORECASE,
)
SCOPE_SIGNAL = re.compile(
    r"\b(?:only|solely|exclusively|never|always|may|might|typically|usually|"
    r"at\s+(?:least|most)|(?:up|subject|limited)\s+to)\b",
    re.IGNORECASE,
)


def normalize_qualifier(quote: str) -> str:
    normalized = " ".join(quote.casefold().split()).strip(" .,;:!?")
    return normalized.removeprefix("for ")


def grounded_qualifiers(value: object, note: Input, subject: str) -> frozenset[str] | None:
    if not isinstance(value, list):
        return None
    quotes = set()
    for quote in value:
        if not isinstance(quote, str) or not quote.strip() or not re.search(
                r"(?<!\w)" + re.escape(quote) + r"(?!\w)", note.text):
            return None
        normalized = normalize_qualifier(quote)
        if not normalized or normalized == "none stated":
            return None
        quotes.add(normalized)

    # Read explicit scope phrases independently of the provider. Every phrase
    # must be covered in full. A scope signal we cannot place is ambiguous.
    spans = []
    for phrase in SCOPE_PHRASE.finditer(note.text):
        if phrase["intro"].casefold() == "for" and normalize_qualifier(phrase["body"]) == subject:
            continue
        if normalize_qualifier(phrase[0]) not in quotes:
            return None
        spans.append(phrase.span())
    if any(not any(start <= signal.start() and signal.end() <= end for start, end in spans)
           for signal in SCOPE_SIGNAL.finditer(note.text)):
        return None
    return frozenset(quotes)


def grounded_claim_evidence(reply: dict, left: Input, right: Input) -> tuple[str, frozenset[str]] | None:
    entity = grounded_subject(reply.get("left"), reply.get("left_claim"), left)
    if not entity or entity != grounded_subject(reply.get("right"), reply.get("right_claim"), right):
        return None
    qualifiers = grounded_qualifiers(reply.get("left_qualifiers"), left, entity)
    if qualifiers is not None and qualifiers == grounded_qualifiers(reply.get("right_qualifiers"), right, entity):
        return entity, qualifiers
    return None


def confirm_claim(prompt: str, provider: bridge.ProviderSession) -> dict:
    reply = provider.generate("claim_check", prompt)
    if reply.get("verdict") not in ("equivalent", "incompatible", "unrelated"):
        raise RuntimeError("Invalid claim verdict")
    return reply


def classify_pair(left: Input, right: Input, *, neutral_source_labels: bool = False,
                  provider: bridge.ProviderSession | None = None) -> PairVerdict:
    provider = provider or bridge.ProviderSession()
    prompt = claim_check_prompt(left, right, neutral_source_labels=neutral_source_labels)
    reply = confirm_claim(prompt, provider)
    verdict = reply["verdict"]
    if verdict == "unrelated":
        return REJECTED
    evidence = grounded_claim_evidence(reply, left, right)
    if evidence is not None:
        confirmation = confirm_claim(prompt, provider)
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
    *,
    neutral_source_labels: bool = False,
    provider: bridge.ProviderSession | None = None,
) -> tuple[set[tuple[UUID, UUID]], dict[PairKey, PairVerdict], int]:
    provider = provider or bridge.ProviderSession()
    decisions: dict[PairKey, PairVerdict] = {}
    equivalent = set()
    deferred = 0
    checked = 0
    for a, b in pairs:
        left, right = notes[a], notes[b]
        key = pair_key(left, right, neutral_source_labels=neutral_source_labels)
        verdict = cached.get(key)
        if verdict is None:
            if provider.stopped or provider.pairs_exhausted or checked >= NEW_PAIR_BUDGET:
                deferred += 1
                continue
            checked += 1
            try:
                verdict = decisions[key] = classify_pair(
                    left, right, neutral_source_labels=neutral_source_labels, provider=provider)
            except bridge.InvalidOutput:
                deferred += 1
                continue
            except (bridge.ProviderFailed, bridge.AttemptBudgetExhausted):
                if not (provider.stopped or provider.pairs_exhausted):
                    raise
                deferred += 1
                continue
        if verdict.verdict == "equivalent":
            equivalent.add((a, b))
    return equivalent, decisions, deferred
