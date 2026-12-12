import json
import sys

from .runner import run_dream
from .store import Run, Store


def read_configuration():
    if sys.version_info[:3] != (3, 13, 6) or sys.prefix == sys.base_prefix:
        raise RuntimeError("Incorrect Python runtime")
    config = json.loads(sys.stdin.readline())
    return config["url"], config["model"], config.get("neutral_source_labels", False)


def write_summary(run: Run):
    print(json.dumps({
        "type": "summary", "id": str(run.id), "status": run.status,
        "read": run.input_count, "staged": run.staged_count,
        "published": run.published_count, "deferred": run.deferred_count,
    }), flush=True)


def main():
    try:
        url, model, neutral_source_labels = read_configuration()
        write_summary(run_dream(Store(url, model), model["dimensions"],
                                neutral_source_labels=neutral_source_labels))
    except (Exception, KeyboardInterrupt):
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
