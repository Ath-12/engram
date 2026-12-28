"""Offline grouping evaluation. Labels never enter the grouping function."""
from collections import Counter
from dataclasses import replace
from hashlib import sha256
import json
from pathlib import Path
import sys
from time import perf_counter
from uuid import UUID

from sklearn.preprocessing import normalize

from dream.clustering import match_brains
from dream.grouping import density_groups, group_vectors
from dream.store import Input


HASHES = {
    "tune": "5fe22524fe1c1ccf8d5d4ee5d301f5a7733a3142f46afa7c4a5b045bb601e7e6",
    "holdout": "42ce53c8d7e246af6a030d650e46897c5ec93e59b7a71feeff61bf6b097cca99",
    "stress2": "cea741bddf1d0b2747308ee8c79bdcafc3072166419d5a6216a8e3c72cfcddf6",
}


def load(name):
    data = Path(f".cache/grouping/{name}.json").read_bytes()
    if sha256(data).hexdigest() != HASHES[name]:
        raise ValueError("Frozen vectors changed")
    return json.loads(data)


def submitted(rows, previous):
    """contest-submission cluster(), with UUID-ordered rows."""
    from sklearn.cluster import KMeans
    vectors = normalize([r.vector for r in rows])
    groups = []
    for indices in density_groups(vectors):
        if len(indices) <= 100:
            groups.append(frozenset(rows[i].note_id for i in indices))
            continue
        parts = KMeans(n_clusters=round(len(indices) / 40), random_state=42,
                       n_init=1).fit_predict(vectors[indices])
        children = {}
        for index, part in zip(indices, parts, strict=True):
            children.setdefault(part, set()).add(rows[index].note_id)
        groups.extend(frozenset(child) for child in children.values())
    return groups if len(groups) >= 2 else []


def nearest_only(rows, previous):
    vectors = normalize([r.vector for r in rows])
    prior = [[n.int - 1 for n in g] for _, g in sorted(previous.items())]
    return [frozenset(rows[i].note_id for i in group)
            for group in group_vectors(vectors, prior, recover=False)]


def correct(groups, topics):
    """One winning topic per brain. Abstain on ties. An outlier can never be correct."""
    result = set()
    for group in groups:
        top = Counter(topics[n] for n in group if topics[n] >= 0).most_common(2)
        if top and (len(top) == 1 or top[0][1] > top[1][1]):
            result.update(n for n in group if topics[n] == top[0][0])
    return result


def run(method, rows, prior):
    start = perf_counter()
    groups = method(rows, prior)
    ids = match_brains(groups, prior)
    assignments = {n: ids[g] for g in groups for n in g}
    elapsed = perf_counter() - start
    assert len(assignments) == sum(map(len, groups))
    return {brain: g for g, brain in ids.items()}, assignments, elapsed


def measure(method, rows, topics, cohort=None):
    base = rows[:4000]
    groups, placed, seconds = run(method, base, {})
    good = correct(groups.values(), topics)
    grown, after, _ = run(method, rows, groups)
    same = sum(placed.get(r.note_id) == after.get(r.note_id) for r in base)
    kept = sum(after.get(n) == brain for n, brain in placed.items())
    outliers = {r.note_id for r in base if topics[r.note_id] == -1}
    if cohort is None:
        cohort = set(placed), len(good)
    old, target = cohort
    print(method.__name__, dict(brains=len(groups), inbox=len(base)-len(placed),
          placed=len(placed), correct=len(good), prior_correct=len(good & old),
          outliers_inbox=len(outliers-placed.keys()), largest=max(map(len, groups.values()), default=0),
          grown_largest=max(map(len, grown.values()), default=0), retained=same,
          placed_retained=kept, seconds=round(seconds, 3)), flush=True)
    passed = (len(placed) >= .85 * len(base) and len(good) >= .90 * len(placed)
              and len(good & old) >= target and len(outliers-placed.keys()) >= .80 * len(outliers)
              and all(len(g) <= 100 for g in [*groups.values(), *grown.values()])
              and same >= .90 * len(base) and kept >= .90 * len(placed) and seconds < 60)
    return cohort, passed


def diagnose(rows):
    stress = load("stress2")
    assert len(set(map(tuple, stress))) == len(stress)
    mixed = rows[:400] + [replace(row, vector=stress[i]) for i, row in enumerate(rows[400:4000], 400)]
    for batch in [rows[:4000], mixed[:3646], mixed[:3800], mixed[:3900], mixed]:
        raw = density_groups(normalize([r.vector for r in batch]))
        groups = submitted(batch, {})
        print(len(batch), "raw", len(raw), max(map(len, raw)), "submitted", len(groups),
              max(map(len, groups)), "Inbox", len(batch)-sum(map(len, groups)))
    from dream.preview import cluster
    print("mixed stress candidate Inbox", 4000-sum(map(len, cluster(mixed))))
    raw = density_groups(normalize([r.vector for r in rows[:4000]]))
    small = min(raw, key=len)
    reduced = [r for i, r in enumerate(rows[:4000]) if i not in small]
    print("remove", len(small), "small-cluster notes, raw groups",
          len(density_groups(normalize([r.vector for r in reduced]))),
          "submitted Inbox", len(reduced)-sum(map(len, submitted(reduced, {}))),
          "candidate Inbox", len(reduced)-sum(map(len, cluster(reduced))))


def main(split):
    from dream.preview import cluster
    data = load(split)["vectors"]
    assert len(data) == 4200 and sum(t == -1 for t, _ in data[:4000]) == 200
    rows = [Input(UUID(int=i+1), UUID(int=0), vector, "", None)
            for i, (_, vector) in enumerate(data)]
    topics = {r.note_id: t for r, (t, _) in zip(rows, data, strict=True)}
    if split == "tune":
        diagnose(rows)
    cohort, _ = measure(submitted, rows, topics)
    if split == "tune":
        measure(nearest_only, rows, topics, cohort)
    _, passed = measure(cluster, rows, topics, cohort)
    print("PASS" if passed else "FAIL")


if __name__ == "__main__":
    if sys.argv[1:] not in (["tune"], ["holdout"]):
        raise SystemExit("Specify tune or holdout")
    main(sys.argv[1])
