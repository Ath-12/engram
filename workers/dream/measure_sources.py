"""Frozen source grouping comparison. Only tuning may compare alternatives."""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import sys
from time import perf_counter
from uuid import UUID

from dream.clustering import match_brains
from dream.grouping import group_vectors
from dream.source_groups import join_existing, propose, subtopics
from dream.store import Input

HASHES = {
    "tune": "306807fb9bd1180931290a371683686948107405382335bd7f199589e1789b40",
    "holdout": "c6e80aa5f48182659ac520e992fa3c935cee1f8601c0beb839c3885ed2597bc0",
}
INBOX = UUID(int=0)


def fixture(split):
    raw = Path(f".cache/sources-eval/{split}.json").read_bytes()
    if sha256(raw).hexdigest() != HASHES[split]:
        raise ValueError("Fixture changed")
    batches = [[], [], []]
    labels = {}
    for i, (phase, file, label, vector) in enumerate(json.loads(raw)["vectors"], 1):
        note = UUID(int=i)
        batches[phase].append(Input(note, INBOX, vector, "", None, ((str(file), ""),)))
        labels[note] = label
    base = batches[0]
    assert list(map(len, batches)) == [3645, 182, 88]
    counts = Counter(row.sources[0][0] for row in base)
    assert len(counts) == 520 and sum(1 <= n <= 5 for n in counts.values()) == 485
    assert sum(40 <= n <= 120 for n in counts.values()) == 35
    assert sum(labels[r.note_id] == -1 for r in base) == 200
    assert sum(labels[r.note_id] == -2 for r in base) == 130
    return batches, labels


def comparison(rows, bonus=None):
    """Reproduce the old preview or blend source and cosine similarity on tuning."""
    import numpy as np
    from scipy.spatial.distance import squareform
    from sklearn.preprocessing import normalize
    x = normalize([row.vector for row in rows])
    groups = group_vectors(x, [])
    if bonus is not None:
        files = [frozenset([row.sources[0][0]]) for row in rows]
        remaining = set(range(len(rows))).difference(*groups)
        counts = Counter(rows[i].sources[0][0] for i in remaining)
        available = {i for i in remaining if counts[rows[i].sources[0][0]] >= 5}
        join_existing(x, groups, files, available)
        ids = sorted(available)
        centered = normalize(x - x.mean(axis=0))
        sources = np.array([rows[i].sources[0][0] for i in ids])
        distances = 1 - centered[ids] @ centered[ids].T + bonus * (sources[:, None] != sources)
        groups.extend(subtopics(centered, ids, squareform(np.maximum(distances, 0), checks=False)))
    return [frozenset(rows[i].note_id for i in g) for g in groups]


def quality(groups, labels, base):
    placed = set().union(*groups)
    assert len(placed) == sum(map(len, groups)) and placed <= base
    correct = 0
    for group in groups:
        top = Counter(labels[n] for n in group if labels[n] >= 0).most_common(2)
        if top and (len(top) == 1 or top[0][1] > top[1][1]):
            correct += top[0][1]
    left = Counter(labels[n] for n in base - placed)
    return dict(brains=len(groups), largest=max(map(len, groups), default=0),
                inbox=len(base - placed), placed=len(placed), correct=correct,
                unrelated_left=left[-1], strays_left=left[-2])


def run(rows, previous):
    start = perf_counter()
    groups, recovered = propose(rows, previous)
    ids = match_brains(groups, previous)
    destination = {note: ids[g] for g in groups for note in g}
    assert len(destination) == sum(map(len, groups))
    return {b: g for g, b in ids.items()}, destination, recovered, perf_counter() - start


def passes(stats, retained, repeated, seconds, largest):
    return (stats["inbox"] <= 3645 * .15 and stats["correct"] >= stats["placed"] * .90
            and stats["unrelated_left"] >= 160 and largest <= 100
            and min(retained) >= 3645 * .90 and repeated and seconds < 60)


def evaluate(split):
    (rows, growth, long_file), labels = fixture(split)
    base = {r.note_id for r in rows}
    if split == "tune":
        for bonus in [None, .10, .20]:
            stats = quality(comparison(rows, bonus), labels, base)
            if bonus is None:
                assert .45 <= stats["inbox"] / len(rows) <= .65
            print("baseline" if bonus is None else f"bonus {bonus}", stats, flush=True)
    previous, first, new, seconds = run(rows, {})
    stats = quality(previous.values(), labels, base)
    print("selected", stats, "new", len(new), "seconds", round(seconds, 3), flush=True)
    # Same input twice in opposite order, with identical prior state.
    again, second, recovered, repeat_time = run(rows[::-1], {})
    repeated = previous == again and first == second and new == recovered
    print("repeat", repeated, "seconds", round(repeat_time, 3), flush=True)
    retained = []
    largest = stats["largest"]
    # Each growth scenario starts from the original IDs, never the other extension.
    for additions in (growth, long_file):
        groups, after, _, elapsed = run(rows + additions, previous)
        largest = max(largest, max(map(len, groups.values()), default=0))
        retained.append(sum(first.get(n) == after.get(n) for n in base))
        print("added", len(additions), "same", retained[-1], "grouped_same",
              sum(after.get(n) == b for n, b in first.items()), "largest",
              max(map(len, groups.values()), default=0), "seconds", round(elapsed, 3), flush=True)
    print("PASS" if passes(stats, retained, repeated, max(seconds, repeat_time), largest) else "FAIL")


if __name__ == "__main__":
    if sys.argv[1:] not in (["tune"], ["holdout"]):
        raise SystemExit("Specify tune or holdout")
    evaluate(sys.argv[1])
