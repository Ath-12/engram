"""Group normalized, UUID-ordered vectors. No text or naming/provider dependencies."""
from collections import defaultdict

MIN_CLUSTER_SIZE = 5
MAX_SIZE = 100
TARGET_SIZE = 40


def density_groups(vectors):
    from sklearn.cluster import HDBSCAN
    labels = HDBSCAN(min_cluster_size=MIN_CLUSTER_SIZE, min_samples=3, metric="euclidean",
                     algorithm="brute", n_jobs=1, cluster_selection_method="eom",
                     allow_single_cluster=False).fit_predict(vectors)
    groups = defaultdict(list)
    for index, label in enumerate(labels):
        if label >= 0:
            groups[label].append(index)
    return groups.values()


def seeds(vectors):
    """Look inside a giant density cluster once before accepting smaller cores."""
    from sklearn.cluster import KMeans
    for indices in density_groups(vectors):
        if len(indices) > 3 * MAX_SIZE:
            parts = [[indices[i] for i in part] for part in density_groups(vectors[indices])]
        else:
            parts = [indices]
        for part in parts:
            if len(part) <= MAX_SIZE:
                yield part
            elif len(part) <= 3 * MAX_SIZE:
                labels = KMeans(n_clusters=round(len(part) / TARGET_SIZE),
                                random_state=42, n_init=1).fit_predict(vectors[part])
                children = defaultdict(list)
                for i, label in zip(part, labels, strict=True):
                    children[label].append(i)
                yield from children.values()
            # Still giant? Reconsider in the residual pass instead of forcing seats.


def attach(vectors, groups, remaining):
    """One simultaneous round. Never let early arrivals pull the centroid."""
    if not remaining or len(groups) < 2:
        return
    import numpy as np
    from sklearn.preprocessing import normalize
    centers = normalize([vectors[g].mean(axis=0) for g in groups])
    floors = [max(.60, np.quantile(vectors[g] @ c, .10) - .15)
              for g, c in zip(groups, centers, strict=True)]
    indices = sorted(remaining)
    choices = []
    for i, scores in zip(indices, vectors[indices] @ centers.T, strict=True):
        best = scores.argmax()
        score = scores[best]
        if score >= floors[best] and score - np.partition(scores, -2)[-2] >= .03:
            choices.append((-score, i, best))
    for _, i, best in sorted(choices):
        if len(groups[best]) < MAX_SIZE:
            groups[best].append(i)
            remaining.remove(i)


def residual_groups(vectors, remaining):
    """Require nearby support, then cut average-linkage subtrees by distance and size."""
    import numpy as np
    from scipy.cluster.hierarchy import linkage, to_tree
    from scipy.spatial.distance import pdist

    if len(remaining) < MIN_CLUSTER_SIZE:
        return
    indices = np.array(sorted(remaining))
    # Include self plus three neighbours. Bound temporary memory on dense inputs.
    supported = []
    for start in range(0, len(indices), 256):
        chunk = indices[start:start + 256]
        counts = np.count_nonzero(vectors[chunk] @ vectors.T >= .60, axis=1)
        supported.extend(chunk[counts >= 4])
    if len(supported) < MIN_CLUSTER_SIZE:
        return
    distances = pdist(vectors[supported], metric="cosine")
    stack = [to_tree(linkage(distances, method="average"))]
    while stack:
        node = stack.pop()
        if node.count < MIN_CLUSTER_SIZE:
            continue
        if node.count <= MAX_SIZE and node.dist <= .55:
            yield [supported[i] for i in node.pre_order()]
        else:
            stack.extend((node.left, node.right))


def group_vectors(vectors, previous, *, recover=True):
    import numpy as np
    remaining = set(range(len(vectors)))
    groups = []

    def keep(indices):
        members = sorted(remaining.intersection(indices))
        if not MIN_CLUSTER_SIZE <= len(members) <= MAX_SIZE:
            return
        # Length of the mean of unit vectors measures their agreement.
        if np.linalg.norm(vectors[members].mean(axis=0)) < .61:
            return
        groups.append(members)
        remaining.difference_update(members)

    # A newly coherent core can reunite previously separate brains.
    cores = list(seeds(vectors))
    for core in cores:
        if np.linalg.norm(vectors[core].mean(axis=0)) >= .95:
            keep(core)
    for prior in previous:
        prior = sorted(prior)
        if MIN_CLUSTER_SIZE <= len(prior) <= MAX_SIZE:
            center = vectors[prior].mean(axis=0)
            # Old assignments alone are insufficient evidence for a stray member.
            keep(i for i in prior if vectors[i] @ center >= .45 * np.linalg.norm(center))
    for seed in cores:
        keep(seed)
    attach(vectors, groups, remaining)
    if recover:
        for group in residual_groups(vectors, remaining):
            keep(group)
        attach(vectors, groups, remaining)
    return groups if len(groups) >= 2 else []
