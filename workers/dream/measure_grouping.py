"""Measure split size, noise, topic purity and ID retention after 5% growth."""
from collections import Counter
import json
import sys
from uuid import UUID

from dream.clustering import cluster, match_brains
from dream.store import Input


def measure(size, rows):
    original = [Input(UUID(int=i+1), UUID(int=0), r["vector"], str(r["topic"]), None)
                for i, r in enumerate(rows)]
    topics = {r.note_id: r.text for r in original}
    previous = {}
    initial = {}
    for batch in (original[:size], original):
        groups = cluster(batch)
        ids = match_brains(groups, previous)
        membership = {note: ids[group] for group in groups for note in group}
        mixed = sum(len(group) - max(Counter(topics[n] for n in group).values()) for group in groups)
        print(dict(size=len(batch), groups=len(groups), largest=max(map(len, groups), default=0),
                   inbox=len(batch)-len(membership), minority_notes=mixed,
                   retained=sum(membership.get(n) == brain for n, brain in initial.items()),
                   prior_grouped=len(initial)), flush=True)
        previous = {brain: group for group, brain in ids.items()}
        initial = membership


if __name__ == "__main__":
    for line in sys.stdin:
        measure(**json.loads(line))
