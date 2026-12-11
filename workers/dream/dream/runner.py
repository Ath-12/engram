import math
from uuid import UUID

from .store import Input, Run, Store


def validate_vector(vector: list[float], dimensions: int):
    if len(vector) != dimensions or not all(map(math.isfinite, vector)):
        raise ValueError("Invalid stored vector")


def build_snapshot(rows: list[Input], dimensions: int) -> list[tuple[UUID, UUID]]:
    for row in rows:
        validate_vector(row.vector, dimensions)
    return [(row.note_id, row.brain_id) for row in rows]


def run_dream(store: Store, dimensions: int) -> Run:
    store.expire_runs()
    run = store.start_run()
    try:
        inputs = store.read_vectors(run.id)
        store.stage_memberships(run.id, build_snapshot(inputs, dimensions))
        return store.publish_run(run.id)
    except KeyboardInterrupt:
        return store.fail_run(run.id, "interrupted")
    except Exception:
        return store.fail_run(run.id, "worker_error")
