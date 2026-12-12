"""Short, independent transactions on the pooled runtime connection."""
from contextlib import contextmanager
from dataclasses import dataclass
import json
from uuid import UUID

import psycopg
from psycopg.types.json import Jsonb


@dataclass(frozen=True)
class Run:
    id: UUID
    status: str
    input_count: int
    staged_count: int
    published_count: int


@dataclass(frozen=True)
class Input:
    note_id: UUID
    brain_id: UUID
    vector: list[float]
    text: str
    merge_id: UUID | None
    sources: tuple[tuple[str, str], ...] = ()
    entity_checked: bool = True


@dataclass(frozen=True)
class Membership:
    note_id: UUID
    brain_id: UUID
    merge_id: UUID | None
    representative_id: UUID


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
                """SELECT id,status,input_count,staged_count,published_count
                   FROM engram.start_dream_run(%(id)s,%(revision)s,%(pooling)s)""",
                self.model,
            ).fetchone())

    def read_vectors(self, run_id: UUID) -> list[Input]:
        with self.transaction() as db:
            rows = db.execute("SELECT * FROM engram.read_dream_input(%s)", (run_id,))
            return [
                Input(note, brain, json.loads(vector), text, merge_id,
                      tuple((source["id"], source["label"]) for source in sources),
                      entity_checked)
                for note, brain, vector, text, merge_id, sources, entity_checked in rows
            ]

    def stage_memberships(self, run_id: UUID, entries: list[Membership]):
        items = [{
            "note_id": str(m.note_id), "brain_id": str(m.brain_id),
            "merge_id": str(m.merge_id) if m.merge_id else None,
            "representative_id": str(m.representative_id),
        } for m in entries]
        with self.transaction() as db:
            db.execute("SELECT engram.stage_dream_memberships(%s,%s)", (run_id, Jsonb(items)))

    def publish_run(self, run_id: UUID) -> Run:
        with self.transaction() as db:
            return Run(*db.execute(
                """SELECT id,status,input_count,staged_count,published_count
                   FROM engram.publish_dream_run(%s)""", (run_id,),
            ).fetchone())

    def fail_run(self, run_id: UUID, reason: str) -> Run:
        with self.transaction() as db:
            return Run(*db.execute(
                """SELECT id,status,input_count,staged_count,published_count
                   FROM engram.fail_dream_run(%s,%s)""", (run_id, reason),
            ).fetchone())
