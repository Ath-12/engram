from dataclasses import dataclass
import math

from .bridge import ProviderSession
from .clustering import MIN_CLUSTER_SIZE, plan_brains
from .contradictions import CONTRADICTION_COSINE_THRESHOLD, classify_candidates
from .layout import LayoutSettings, plan_layout
from .merges import MERGE_COSINE_THRESHOLD, build_merge_groups, scored_candidates
from .store import CLAIM_POLICY_VERSION, Input, Membership, PairKey, PairVerdict, Run, Store


def validate_vector(vector: list[float], dimensions: int):
    if len(vector) != dimensions or not all(map(math.isfinite, vector)) or not any(vector):
        raise ValueError("Invalid stored vector")


@dataclass(frozen=True)
class Snapshot:
    memberships: list[Membership]
    decisions: dict[PairKey, PairVerdict]
    deferred_count: int


def build_snapshot(rows: list[Input], dimensions: int,
                   cached: dict[PairKey, PairVerdict] | None = None, *,
                   neutral_source_labels: bool = False,
                   provider: ProviderSession | None = None) -> Snapshot:
    for row in rows:
        validate_vector(row.vector, dimensions)
    candidates = scored_candidates(rows, CONTRADICTION_COSINE_THRESHOLD)
    equivalent, decisions, deferred = classify_candidates(
        ((a, b) for _, a, b in candidates), {r.note_id: r for r in rows}, cached or {},
        neutral_source_labels=neutral_source_labels, provider=provider)
    merge_pairs = [(a, b) for score, a, b in candidates
                   if score >= MERGE_COSINE_THRESHOLD and (a, b) in equivalent]
    representatives = build_merge_groups(rows, merge_pairs)
    memberships = [Membership(r.note_id, r.brain_id, r.merge_id, representatives[r.note_id])
                   for r in rows]
    return Snapshot(memberships, decisions, deferred)


def run_dream(store: Store, dimensions: int, *, neutral_source_labels: bool = False) -> Run:
    store.expire_runs()
    run = store.start_run()
    try:
        inputs = store.read_vectors(run.id)
        cached = store.read_pair_verdicts(inputs, CLAIM_POLICY_VERSION)
        catalog, labels = store.read_brains()
        provider = ProviderSession()
        eligible = {brain for brain, (name, automatic) in catalog.items() if automatic or name == "Inbox"}
        provider.reserve_labels = sum(row.brain_id in eligible for row in inputs) >= 2 * MIN_CLUSTER_SIZE
        snapshot = build_snapshot(inputs, dimensions, cached, neutral_source_labels=neutral_source_labels,
                                  provider=provider)
        representatives = {m.note_id: m.representative_id for m in snapshot.memberships}
        targets, proposed = plan_brains(
            inputs, representatives, catalog, labels, store.model, neutral_source_labels, provider)
        previous = store.read_previous_layout(run.id, LayoutSettings.VERSION)
        layout = plan_layout(inputs, representatives, previous)
        store.stage_memberships(run.id, snapshot.memberships, snapshot.decisions, snapshot.deferred_count,
                                targets=targets, labels=tuple(proposed),
                                layout_version=LayoutSettings.VERSION, layout=layout)
        return store.publish_run(run.id)
    except KeyboardInterrupt:
        return store.fail_run(run.id, "interrupted")
    except Exception:
        return store.fail_run(run.id, "worker_error")
