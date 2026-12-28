"""Read-only grouping preview. Only explicit sampling reads note text."""
from collections import Counter
import json
from random import Random
import sys

import psycopg

from .clustering import assign_groups
from .source_groups import propose
from .store import Input


class InsufficientGroups(Exception):
    pass


def cluster(rows, previous=None):
    return propose(rows, previous or {})[0]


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
        SELECT v.note_id, v.brain_id, v.embedding::text, coalesce(o.ids, ARRAY[v.note_id]),
               ARRAY(SELECT DISTINCT p.source_id FROM engram.note_provenance p
                     WHERE p.note_id = v.note_id ORDER BY p.source_id)
        FROM engram.eligible_note_vectors v
        LEFT JOIN originals o ON o.result_note_id = v.note_id
        WHERE (v.model_id, v.model_revision, v.pooling) = (%(id)s, %(revision)s, %(pooling)s)
        ORDER BY v.note_id
    """, model)
    rows, originals, visible = [], {}, {}
    for result, brain, embedding, ids, sources in records:
        # Published merges carry all citations and use the lowest original UUID.
        rep = ids[0]
        originals[rep] = frozenset(ids)
        visible[rep] = result
        rows.append(Input(rep, brain, json.loads(embedding), "", None,
                          tuple((str(source), "") for source in sources)))
    return rows, originals, catalog, visible


def plan(rows, originals, catalog):
    inbox = next(b for b, (name, _) in catalog.items() if name == "Inbox")
    current = {r.note_id: r.brain_id for r in rows}
    targets = current.copy()
    previous = {}
    eligible = []
    for row in rows:
        if catalog[row.brain_id][1]:
            previous.setdefault(row.brain_id, set()).update(originals[row.note_id])
        elif row.brain_id != inbox:
            continue
        eligible.append(row)
        targets[row.note_id] = inbox

    matches, groups, recovered = assign_groups(eligible, originals, previous)
    for members, brain in matches.items():
        targets.update(dict.fromkeys(groups[members], brain))
    counts = Counter(targets.values())
    after = counts.pop(inbox, 0)
    numbers = (len(current), len(counts), sum(b == inbox for b in current.values()),
               after, max(counts.values(), default=0),
               sum(targets[n] != b for n, b in current.items()))
    return numbers, set(groups.values()), recovered


def summarize(rows, originals, catalog):
    return plan(rows, originals, catalog)[0]


def sample_notes(db, groups, recovered, visible):
    rng = Random(6035)
    eligible = {g for g in groups if len(g) >= 5}
    fresh = eligible & recovered
    if len(eligible) < 10 or len(fresh) < 5:
        raise InsufficientGroups
    ordered = lambda pool: sorted(pool, key=lambda g: tuple(sorted(g)))
    chosen = rng.sample(ordered(fresh), 5)
    chosen += rng.sample(ordered(eligible - set(chosen)), 5)
    ids = [[visible[n] for n in rng.sample(sorted(group), 5)] for group in chosen]
    texts = dict(db.execute("""
        SELECT id, left(text, 160) FROM engram.memory_notes WHERE id = ANY(%s)
    """, ([note for group in ids for note in group],)))
    return [dict(recovered=g in recovered, notes=[texts[n] for n in selected])
            for g, selected in zip(chosen, ids, strict=True)]


def preview(url, model, sample=False):
    with psycopg.connect(url, connect_timeout=10, prepare_threshold=None) as db:
        rows, originals, catalog, visible = read_snapshot(db, model)
        if sample:
            _, groups, recovered = plan(rows, originals, catalog)
            return sample_notes(db, groups, recovered, visible)
    return summarize(rows, originals, catalog)


if __name__ == "__main__":
    try:
        config = json.load(sys.stdin)
        result = preview(config["url"], config["model"], config["sample"])
        if config["sample"]:
            print(json.dumps(result))
        else:
            print(*result)
    except InsufficientGroups:
        sys.exit(4)
    except (psycopg.OperationalError, psycopg.ProgrammingError) as error:
        sys.exit(3 if error.sqlstate else 2)
    except psycopg.Error:
        sys.exit(3)
    except (Exception, KeyboardInterrupt):
        sys.exit(1)
