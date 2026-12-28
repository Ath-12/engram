"""Source-supported recovery on stored vectors only. All ties follow UUID order."""
from collections import Counter, defaultdict

from .grouping import MAX_SIZE, MIN_CLUSTER_SIZE, group_vectors


def join_existing(x, groups, files, available):
    """Require the global winner, a clear margin and two same-source witnesses."""
    if not groups or not available:
        return
    import numpy as np
    from sklearn.preprocessing import normalize

    centers = normalize([x[g].mean(axis=0) for g in groups])
    counts = [Counter(s for i in g for s in files[i]) for g in groups]
    indices = sorted(available)
    pending = []
    for i, scores in zip(indices, x[indices] @ centers.T, strict=True):
        best = scores.argmax()
        if scores[best] < .60 or (len(groups) > 1 and scores[best] - np.partition(scores, -2)[-2] < .04):
            continue
        if any(counts[best][s] >= 2 for s in files[i]):
            pending.append((-scores[best], i, best))
    for _, i, best in sorted(pending):
        if len(groups[best]) < MAX_SIZE:
            groups[best].append(i)
            available.remove(i)


def subtopics(centered, indices, distances):
    """Split by average cosine distance. Exclude self when testing support."""
    from scipy.cluster.hierarchy import linkage, to_tree
    from sklearn.preprocessing import normalize

    stack = [to_tree(linkage(distances, method="average"))]
    while stack:
        node = stack.pop()
        if node.count < MIN_CLUSTER_SIZE:
            continue
        if node.count > MAX_SIZE or node.dist > .94:
            stack.extend((node.left, node.right))
            continue
        group = [indices[i] for i in node.pre_order()]
        vectors = centered[group]
        peers = normalize(vectors.sum(axis=0) - vectors)
        supported = [i for i, peer in zip(group, peers, strict=True) if centered[i] @ peer >= .18]
        if len(supported) >= MIN_CLUSTER_SIZE:
            yield supported


def recover(x, groups, files):
    """Choose one qualifying source per leftover, most support first, then source ID."""
    from scipy.spatial.distance import pdist
    from sklearn.preprocessing import normalize

    remaining = set(range(len(files))).difference(*groups)
    counts = Counter(s for i in remaining for s in files[i])
    buckets = defaultdict(list)
    for i in sorted(remaining):
        if files[i]:
            source = min(files[i], key=lambda s: (-counts[s], s))
            buckets[source].append(i)
    available = {i for bucket in buckets.values() if len(bucket) >= MIN_CLUSTER_SIZE for i in bucket}
    if not available:
        return []
    join_existing(x, groups, files, available)
    # Subtract library-wide wording before comparing subtopics within a file.
    centered = normalize(x - x.mean(axis=0))
    recovered = []
    for source in sorted(buckets):
        indices = [i for i in buckets[source] if i in available and centered[i].any()]
        if len(indices) >= MIN_CLUSTER_SIZE:
            recovered.extend(subtopics(centered, indices, pdist(centered[indices], metric="cosine")))
    return recovered


def propose(rows, previous):
    """Return all member sets and the subset formed by source recovery."""
    if len(rows) < MIN_CLUSTER_SIZE:
        return [], set()
    from sklearn.preprocessing import normalize

    ordered = sorted(rows, key=lambda row: row.note_id)
    x = normalize([r.vector for r in ordered])
    positions = {r.note_id: i for i, r in enumerate(ordered)}
    prior = ([positions[n] for n in members if n in positions]
             for _, members in sorted(previous.items()))
    groups = group_vectors(x, prior) if len(rows) >= 2 * MIN_CLUSTER_SIZE else []
    files = [frozenset(source for source, _ in row.sources) for row in ordered]
    extra = recover(x, groups, files)

    def members(group):
        return frozenset(ordered[i].note_id for i in group)

    recovered = [members(g) for g in extra]
    return [members(g) for g in groups] + recovered, set(recovered)
