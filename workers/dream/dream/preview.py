"""Read only currently searchable assignments. Freeze existing merges for this preview."""
from collections import Counter
import json
import sys

import psycopg

from .clustering import Members, match_brains
from .grouping import MIN_CLUSTER_SIZE, group_vectors
from .store import Input


def cluster(rows: list[Input], previous=None) -> list[Members]:
    if len(rows) < 2 * MIN_CLUSTER_SIZE:
        return []
    from sklearn.preprocessing import normalize

    ordered = sorted(rows, key=lambda r: r.note_id)
    vectors = normalize([r.vector for r in ordered])
    positions = {r.note_id: i for i, r in enumerate(ordered)}
    prior = ([positions[n] for n in members if n in positions]
             for _, members in sorted((previous or {}).items()))
    return [frozenset(ordered[i].note_id for i in group)
            for group in group_vectors(vectors, prior)]


def read_snapshot(db, model):
    db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
    db.execute("SET LOCAL ROLE engram_search")
    catalog = {brain: ("Inbox" if inbox else "", automatic)
               for brain, inbox, automatic in db.execute(
                   "SELECT id, name = 'Inbox', automatic FROM engram.brains")}
    records = db.execute("""
        WITH originals AS (
            SELECT result_note_id, array_agg(input_note_id ORDER BY input_note_id) AS ids
            FROM engram.active_merge_inputs GROUP BY result_note_id
        )
        SELECT v.brain_id, v.embedding::text, coalesce(o.ids, ARRAY[v.note_id])
        FROM engram.eligible_note_vectors v
        LEFT JOIN originals o ON o.result_note_id = v.note_id
        WHERE (v.model_id, v.model_revision, v.pooling) = (%(id)s, %(revision)s, %(pooling)s)
        ORDER BY v.note_id
    """, model)
    rows, representatives = [], {}
    for brain, embedding, ids in records:
        vector = json.loads(embedding)
        # The lowest original UUID supplies the published representative vector.
        representatives[ids[0]] = frozenset(ids)
        rows.append(Input(ids[0], brain, vector, "", None))
    return rows, representatives, catalog


def summarize(rows, representatives, catalog):
    inbox = next(b for b, (name, _) in catalog.items() if name == "Inbox")
    current = {r.note_id: r.brain_id for r in rows}
    targets = current.copy()
    previous = {}
    eligible = []
    for row in rows:
        if catalog[row.brain_id][1]:
            previous.setdefault(row.brain_id, set()).update(representatives[row.note_id])
        elif row.brain_id != inbox:
            continue  # Independently managed brain.
        eligible.append(row)
        targets[row.note_id] = inbox

    # As in plan_brains, match by original IDs but count each visible note once.
    expanded = {frozenset(n for rep in g for n in representatives[rep]): g
                for g in cluster(eligible, previous)}
    for members, brain in match_brains(list(expanded), previous).items():
        targets.update(dict.fromkeys(expanded[members], brain))
    counts = Counter(targets.values())
    after = counts.pop(inbox, 0)
    return (len(current), len(counts), sum(b == inbox for b in current.values()),
            after, max(counts.values(), default=0),
            sum(targets[n] != b for n, b in current.items()))


def preview(url, model):
    with psycopg.connect(url, connect_timeout=10, prepare_threshold=None) as db:
        snapshot = read_snapshot(db, model)
    return summarize(*snapshot)


if __name__ == "__main__":
    try:
        config = json.load(sys.stdin)
        print(*preview(config["url"], config["model"]))
    except (Exception, KeyboardInterrupt):
        sys.exit(1)
