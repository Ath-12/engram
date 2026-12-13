"""Stable map positions from the same stored vectors used by merge publication."""
from hashlib import sha256
import math
from struct import pack
from uuid import UUID

from .store import Input, LayoutPoint, XYZ


class LayoutSettings:
    VERSION = 1
    MIN_DISTINCT_VECTORS = 5
    MAX_NEIGHBORS = 15
    COMPONENTS = 3
    METRIC = "cosine"
    SEED = 42
    INIT = "random"
    MIN_DIST = 0.1
    THREADS = 1


def circle(count: int) -> list[XYZ]:
    if count == 1:
        return [(0.0, 0.0, 0.0)]
    angles = (index * math.tau / count for index in range(count))
    return [(math.cos(angle), math.sin(angle), 0.0) for angle in angles]


def fit_umap(vectors: list[list[float]]) -> list[XYZ]:
    from numba import set_num_threads
    import numpy as np
    from threadpoolctl import threadpool_limits
    from umap import UMAP

    settings = LayoutSettings
    set_num_threads(settings.THREADS)
    with threadpool_limits(limits=settings.THREADS):
        positions = UMAP(
            n_components=settings.COMPONENTS, metric=settings.METRIC,
            random_state=settings.SEED, init=settings.INIT, min_dist=settings.MIN_DIST,
            n_neighbors=min(settings.MAX_NEIGHBORS, len(vectors) - 1),
            n_jobs=settings.THREADS,
        ).fit_transform(np.asarray(vectors, dtype=np.float32))
    return [(float(x), float(y), float(z)) for x, y, z in positions]


def align(positions: list[XYZ], anchors: list[tuple[int, XYZ]]) -> list[XYZ]:
    if not anchors:
        return positions

    import numpy as np
    from threadpoolctl import threadpool_limits

    with threadpool_limits(limits=LayoutSettings.THREADS):
        points = np.asarray(positions)
        source = points[[index for index, _ in anchors]]
        target = np.asarray([xyz for _, xyz in anchors])
        origin, center = source.mean(axis=0), target.mean(axis=0)
        covariance = (source - origin).T @ (target - center)
        aligned = points - origin
        if np.linalg.matrix_rank(covariance) >= 2:
            left, _, right = np.linalg.svd(covariance)
            if np.linalg.det(left @ right) < 0:
                left[:, -1] *= -1
            aligned = aligned @ left @ right
        return [(float(x), float(y), float(z)) for x, y, z in aligned + center]


def plan_layout(rows: list[Input], representatives: dict[UUID, UUID],
                previous: dict[UUID, LayoutPoint]) -> dict[UUID, LayoutPoint]:
    ordered = sorted((row for row in rows if representatives[row.note_id] == row.note_id),
                     key=lambda row: row.note_id)
    vectors = [row.vector for row in ordered]
    digests = {row.note_id: sha256(pack(f"!{len(row.vector)}f", *row.vector)).digest()
               for row in ordered}
    shared = {note: point for note, point in previous.items()
              if digests.get(note) == point.vector_digest}
    if len(shared) == len(ordered) == len(previous):
        return shared

    positions = (circle(len(vectors)) if len(set(digests.values())) < LayoutSettings.MIN_DISTINCT_VECTORS
                 else fit_umap(vectors))
    if not all(math.isfinite(value) for xyz in positions for value in xyz):
        positions = circle(len(vectors))

    anchors = [(index, shared[row.note_id].xyz) for index, row in enumerate(ordered)
               if row.note_id in shared]
    positions = align(positions, anchors)
    result = {row.note_id: LayoutPoint(digests[row.note_id], xyz)
              for row, xyz in zip(ordered, positions, strict=True)}
    if len(shared) == len(previous):
        result.update(shared)
    return result
