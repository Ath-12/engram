"""Short, independent transactions on the pooled runtime connection."""
from contextlib import contextmanager
from dataclasses import dataclass
import json
from typing import Literal
from uuid import UUID

import psycopg
from psycopg.types.json import Jsonb


PairKey = tuple[UUID, UUID, str]
XYZ = tuple[float, float, float]
CLAIM_POLICY_VERSION = 6


@dataclass(frozen=True)
class PairVerdict:
    verdict: Literal["equivalent", "unrelated", "incompatible"]
    rationale: str | None = None


@dataclass(frozen=True)
class Run:
    id: UUID
    status: str
    input_count: int
    staged_count: int
    published_count: int
    deferred_count: int = 0


@dataclass(frozen=True)
class Input:
    note_id: UUID
    brain_id: UUID
    vector: list[float]
    text: str
    merge_id: UUID | None
    sources: tuple[tuple[str, str], ...] = ()
    entity_checked: bool = True
    import_paths: tuple[str, ...] = ()


@dataclass(frozen=True)
class Membership:
    note_id: UUID
    brain_id: UUID
    merge_id: UUID | None
    representative_id: UUID


@dataclass(frozen=True)
class BrainLabel:
    brain_id: UUID
    name: str
    key: str | None


@dataclass(frozen=True)
class LayoutPoint:
    vector_digest: bytes
    xyz: XYZ


class Store:
    def __init__(self, url: str, model: dict):
        self.url = url
        self.model = model

    @contextmanager
    def transaction(self):
        with psycopg.connect(self.url, connect_timeout=10, prepare_threshold=None) as db:
            db.execute("SET LOCAL ROLE engram_dream")
            yield db

    def expire_runs(self):
        with self.transaction() as db:
            db.execute("SELECT engram.expire_dream_runs()")

    def start_run(self) -> Run:
        with self.transaction() as db:
            return Run(*db.execute(
                """SELECT id,status,input_count,staged_count,published_count,deferred_count
                   FROM engram.start_dream_run(%(id)s,%(revision)s,%(pooling)s)""",
                self.model,
            ).fetchone())

    def read_vectors(self, run_id: UUID) -> list[Input]:
        with self.transaction() as db:
            rows = db.execute("SELECT * FROM engram.read_dream_input(%s)", (run_id,))
            return [
                Input(note, brain, json.loads(vector), text, merge_id,
                      tuple((source["id"], source["label"]) for source in sources),
                      entity_checked,
                      tuple(path for source in sources for path in source.get("paths", ())))
                for note, brain, vector, text, merge_id, sources, entity_checked in rows
            ]

    def read_brains(self):
        with self.transaction() as db:
            catalog = {brain: (name, automatic) for brain, name, automatic in db.execute(
                "SELECT id,name,automatic FROM engram.brains")}
            labels = dict(db.execute("""
                SELECT DISTINCT ON (label_key) label_key,name FROM engram.dream_brains b
                JOIN engram.dream_runs d ON d.id=b.run_id WHERE label_key IS NOT NULL
                ORDER BY label_key,d.published_at DESC"""))
            return catalog, labels

    def read_previous_layout(self, run_id: UUID, version: int) -> dict[UUID, LayoutPoint]:
        with self.transaction() as db:
            rows = db.execute("SELECT * FROM engram.read_previous_dream_layout(%s,%s)",
                              (run_id, version))
            return {rep: LayoutPoint(digest, (x, y, z)) for rep, digest, x, y, z in rows}

    def stage_memberships(self, run_id: UUID, entries: list[Membership],
                          verdicts: dict[PairKey, PairVerdict] | None = None, deferred_count: int = 0,
                          *, targets: dict[UUID, UUID] | None = None, labels: tuple[BrainLabel, ...] = (),
                          layout_version: int, layout: dict[UUID, LayoutPoint]):
        if targets is None:
            targets = {m.representative_id: m.brain_id for m in entries}
        proposed = {str(rep): str(brain) for rep, brain in targets.items()}
        names = [{"id": str(b.brain_id), "name": b.name, "label_key": b.key} for b in labels]
        points = [{"representative_id": str(rep), "digest": point.vector_digest.hex(),
                   "x": point.xyz[0], "y": point.xyz[1], "z": point.xyz[2]}
                  for rep, point in layout.items()]
        items = [{
            "note_id": str(m.note_id), "brain_id": str(m.brain_id),
            "merge_id": str(m.merge_id) if m.merge_id else None,
            "representative_id": str(m.representative_id),
        } for m in entries]
        decisions = [{"left_note_id": str(left), "right_note_id": str(right),
                      "input_digest": digest, "verdict": decision.verdict, "rationale": decision.rationale}
                     for (left, right, digest), decision in (verdicts or {}).items()]
        with self.transaction() as db:
            db.execute("SELECT engram.stage_dream_memberships(%s,%s)", (run_id, Jsonb(items)))
            db.execute("SELECT engram.stage_dream_pair_verdicts(%s,%s,%s,%s)",
                       (run_id, CLAIM_POLICY_VERSION, Jsonb(decisions), deferred_count))
            db.execute("SELECT engram.stage_dream_brains(%s,%s,%s)",
                       (run_id, Jsonb(proposed),
                        Jsonb({"names": names, "layout_version": layout_version, "points": points})))

    def publish_run(self, run_id: UUID) -> Run:
        with self.transaction() as db:
            return Run(*db.execute(
                """SELECT id,status,input_count,staged_count,published_count,deferred_count
                   FROM engram.publish_dream_run(%s)""", (run_id,),
            ).fetchone())

    def read_pair_verdicts(self, inputs: list[Input], policy_version: int) -> dict[PairKey, PairVerdict]:
        ids = [row.note_id for row in inputs]
        with self.transaction() as db:
            rows = db.execute(
                """SELECT left_note_id,right_note_id,encode(input_digest,'hex'),verdict,rationale
                   FROM engram.claim_pair_verdicts WHERE policy_version=%s
                   AND left_note_id=ANY(%s::uuid[]) AND right_note_id=ANY(%s::uuid[])""",
                (policy_version, ids, ids),
            )
            return {(left, right, digest): PairVerdict(verdict, rationale)
                    for left, right, digest, verdict, rationale in rows}

    def fail_run(self, run_id: UUID, reason: str) -> Run:
        with self.transaction() as db:
            return Run(*db.execute(
                """SELECT id,status,input_count,staged_count,published_count,deferred_count
                   FROM engram.fail_dream_run(%s,%s)""", (run_id, reason),
            ).fetchone())
