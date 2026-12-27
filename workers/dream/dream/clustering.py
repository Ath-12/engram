"""Deterministic clustering and naming of canonical notes from stored vectors."""
from hashlib import sha256
import json
import math
import re
from uuid import UUID, uuid5

from . import bridge
from .store import BrainLabel, Input

# Provisional for small libraries. Calibrate only against evaluated retrieval.
MIN_CLUSTER_SIZE = 5
MIN_SAMPLES = 3
SPLIT_THRESHOLD = 100
TARGET_SIZE = 40
BRAIN_MATCH_JACCARD_THRESHOLD = 0.50

BRAIN_NAMESPACE = UUID("944ebc4a-c203-4b4a-853a-b9f045907cd1")
LABEL_POLICY = 1
Members = frozenset[UUID]
FILE_PATH = re.compile(r"(?<![\w/\\])(?:[\w.-]+[/\\])+[\w.-]+\.[\w-]+")


def cluster(rows: list[Input]) -> list[Members]:
    if len(rows) < 2 * MIN_CLUSTER_SIZE:
        return []
    # Keep tiny and empty runs independent of the numerical runtime startup.
    from sklearn.cluster import HDBSCAN, KMeans
    from sklearn.preprocessing import normalize

    ordered = sorted(rows, key=lambda r: r.note_id)
    vectors = normalize([r.vector for r in ordered])
    labels = HDBSCAN(
        min_cluster_size=MIN_CLUSTER_SIZE, min_samples=MIN_SAMPLES,
        metric="euclidean", algorithm="brute", n_jobs=1,
        cluster_selection_method="eom", allow_single_cluster=False,
    ).fit_predict(vectors)
    clusters = {}
    for index, label in enumerate(labels):
        if label >= 0:
            clusters.setdefault(label, []).append(index)

    groups = []
    for indices in clusters.values():
        if len(indices) <= SPLIT_THRESHOLD:
            groups.append(frozenset(ordered[i].note_id for i in indices))
            continue
        count = round(len(indices) / TARGET_SIZE)
        parts = KMeans(n_clusters=count, random_state=42, n_init=1).fit_predict(vectors[indices])
        children = {}
        for index, part in zip(indices, parts, strict=True):
            children.setdefault(part, set()).add(ordered[index].note_id)
        groups.extend(frozenset(child) for child in children.values())
    return groups if len(groups) >= 2 else []


def match_brains(groups: list[Members], previous: dict[UUID, Members]) -> dict[Members, UUID]:
    """One-to-one overlap matching on original IDs, independent of HDBSCAN numbering."""
    edges = []
    for group in groups:
        members = tuple(sorted(group))
        for brain, prior in previous.items():
            shared = len(group & prior)
            if not shared:
                continue
            overlap = shared / len(group | prior)
            if overlap >= BRAIN_MATCH_JACCARD_THRESHOLD:
                edges.append((0, -overlap, brain, members))
            else:
                edges.append((1, -shared / len(prior), brain, members))
    matches = {}
    used = set()
    for _, _, brain, members in sorted(edges):
        group = frozenset(members)
        if brain not in used and group not in matches:
            matches[group] = brain
            used.add(brain)
    for group in groups:
        if group in matches:
            continue
        seed = ",".join(map(str, sorted(group)))
        brain = uuid5(BRAIN_NAMESPACE, seed)
        while brain in used or brain in previous:
            seed += "+"
            brain = uuid5(BRAIN_NAMESPACE, seed)
        matches[group] = brain
        used.add(brain)
    return matches


def naming_identifiers(rows: list[Input]) -> tuple[str, ...]:
    identifiers = {value.strip() for row in rows for source in row.sources for value in source}
    paths = {path for row in rows for path in row.import_paths}
    paths.update(path for row in rows for path in FILE_PATH.findall(row.text))
    for path in paths:
        unix = path.replace("\\", "/")
        identifiers.update((unix, unix.replace("/", "\\"), unix.rsplit("/", 1)[-1]))
    identifiers.discard("")
    return tuple(sorted(identifiers, key=lambda value: (-len(value), value)))


def identifier_pattern(identifiers: tuple[str, ...]) -> re.Pattern:
    alternatives = []
    for value in identifiers:
        literal = re.escape(value)
        before = r"(?<!\w)" if re.match(r"\w", value) else ""
        after = r"(?!\w)" if re.search(r"\w$", value) else ""
        alternatives.append(before + literal + after)
    return re.compile("|".join(alternatives) or r"(?!)", re.IGNORECASE)


def label_prompt(rows: list[Input], blocked: re.Pattern) -> str:
    center = [math.fsum(column) for column in zip(*(row.vector for row in rows), strict=True)]
    def distance(row):
        return -math.sumprod(center, row.vector) / math.hypot(*row.vector), row.note_id
    closest = sorted(rows, key=distance)[:5]
    return json.dumps({"excerpts": [blocked.sub(" ", r.text)[:400] for r in closest]}, ensure_ascii=False)


def unique_name(name: str, brain: UUID, reserved: dict[str, UUID], blocked: re.Pattern) -> str:
    for index in range(1, len(reserved) + 100):
        suffix = "" if index == 1 else f" ({index})"
        candidate = name[:80 - len(suffix)].rstrip() + suffix
        if index > 1 and blocked.search(candidate):
            suffix = f" {index}"
            candidate = name[:80 - len(suffix)].rstrip() + suffix
        key = candidate.casefold()
        if reserved.get(key, brain) == brain and not blocked.search(candidate):
            reserved[key] = brain
            return candidate
    raise ValueError("No safe unique brain name")


def needs_name(brain, catalog):
    return brain not in catalog or bool(re.fullmatch(
        r"(?:Brain|Topic) [0-9a-f]{8}(?: (?:\(\d+\)|\d+))?", catalog[brain][0], re.I))


def label_reserve(rows, catalog):
    """Estimate destinations before uncached pair checks can change membership."""
    eligible = [row for row in rows if catalog[row.brain_id][1] or catalog[row.brain_id][0] == "Inbox"]
    if len(eligible) < 2 * MIN_CLUSTER_SIZE:
        return 0
    previous = {}
    for row in eligible:
        if catalog[row.brain_id][1]:
            previous.setdefault(row.brain_id, set()).add(row.note_id)
    matches = match_brains(cluster(eligible), previous)
    missing = sum(needs_name(brain, catalog) for brain in matches.values())
    return min(90, max(24, missing))


def plan_brains(rows: list[Input], representatives: dict[UUID, UUID],
                catalog: dict[UUID, tuple[str, bool]], cache: dict[str, str],
                model: dict, neutral: bool,
                provider: bridge.ProviderSession | None = None) -> tuple[dict[UUID, UUID], list[BrainLabel]]:
    provider = provider or bridge.ProviderSession()
    inbox = next(brain for brain, (name, _) in catalog.items() if name == "Inbox")
    previous = {}
    targets = {}
    canonical = {}
    originals = {}
    for row in rows:
        rep = representatives[row.note_id]
        _, automatic = catalog[row.brain_id]
        if not automatic and row.brain_id != inbox:
            targets[rep] = row.brain_id
            continue
        if automatic:
            previous.setdefault(row.brain_id, set()).add(row.note_id)
        originals.setdefault(rep, set()).add(row.note_id)
        targets[rep] = inbox
        if rep == row.note_id:
            canonical[rep] = row

    groups = {frozenset(n for rep in group for n in originals[rep]): group
              for group in cluster(list(canonical.values()))}
    matches = match_brains(list(groups), previous)
    identifiers = naming_identifiers(rows) if matches else ()
    blocked = identifier_pattern(identifiers)
    reserved = {name.casefold(): brain for brain, (name, _) in catalog.items()}
    labels = []
    priority = lambda item: (not needs_name(item[1], catalog), item[1])
    for members, brain in sorted(matches.items(), key=priority):
        group = groups[members]
        targets.update(dict.fromkeys(group, brain))
        prompt = label_prompt([canonical[rep] for rep in sorted(group)], blocked)
        payload = [LABEL_POLICY, str(brain), model, neutral, prompt]
        key = sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()
        name = cache.get(key)
        if name and blocked.search(name):
            name = None
        if not name and not provider.stopped:
            try:
                name = provider.generate("label", prompt, blocked_identifiers=identifiers)["label"]
                if blocked.search(name):
                    name = None
            except bridge.InvalidOutput:
                name = None
            except (bridge.ProviderFailed, bridge.AttemptBudgetExhausted):
                if not provider.stopped:
                    raise
        if not name:
            # A changed prompt still needs a retry. Never cache this fallback.
            prior = catalog[brain][0] if brain in previous else None
            # Old labels may predate today's provider-side filename checks.
            if prior and re.search(r"[\\\x00-\x1f\x7f-\x9f\u2028\u2029]|(?:^|\s)/\S|\b\S+\.(?:md|txt|markdown)\b",
                                   prior, re.IGNORECASE):
                prior = None
            options = (prior, f"Brain {brain.hex[:8]}", f"Topic {brain.hex[:8]}")
            name = next((candidate for candidate in options if candidate and not blocked.search(candidate)), None)
            if name is None:
                raise ValueError("No safe temporary brain name")
            key = None
        labels.append(BrainLabel(brain, unique_name(name, brain, reserved, blocked), key))
    return targets, labels
