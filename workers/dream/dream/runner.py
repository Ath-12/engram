import math

from .merges import build_merge_groups
from .store import CLAIM_POLICY_VERSION, Input, Membership, PairKey, Run, Store


def validate_vector(vector: list[float], dimensions: int):
    if len(vector) != dimensions or not all(map(math.isfinite, vector)) or not any(vector):
        raise ValueError("Invalid stored vector")


def build_snapshot(rows: list[Input], dimensions: int,
                   cached: dict[PairKey, bool] | None = None,
                   decided: dict[PairKey, bool] | None = None) -> list[Membership]:
    for row in rows:
        validate_vector(row.vector, dimensions)
    representatives = build_merge_groups(rows, cached, decided)
    return [Membership(r.note_id, r.brain_id, r.merge_id, representatives[r.note_id])
            for r in rows]


def run_dream(store: Store, dimensions: int) -> Run:
    store.expire_runs()
    run = store.start_run()
    try:
        inputs = store.read_vectors(run.id)
        cached = store.read_pair_verdicts(inputs, CLAIM_POLICY_VERSION)
        decided = {}
        snapshot = build_snapshot(inputs, dimensions, cached, decided)
        store.stage_memberships(run.id, snapshot, decided)
        return store.publish_run(run.id)
    except KeyboardInterrupt:
        return store.fail_run(run.id, "interrupted")
    except Exception:
        return store.fail_run(run.id, "worker_error")
