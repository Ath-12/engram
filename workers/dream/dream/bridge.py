"""One request at a time over the launcher's private stdio pipes."""
import json
import sys
from typing import TextIO


class AttemptBudgetExhausted(Exception):
    pass


def generate(operation: str, prompt: str, reader: TextIO = sys.stdin,
             writer: TextIO = sys.stdout, *, blocked_identifiers: tuple[str, ...] = ()) -> dict:
    request = {"type": "generate", "operation": operation, "prompt": prompt}
    if blocked_identifiers:
        request["blocked_identifiers"] = blocked_identifiers
    print(json.dumps(request), file=writer, flush=True)
    try:
        reply = json.loads(reader.readline())
        if isinstance(reply, dict) and reply.get("error") == "attempt_budget_exhausted":
            raise AttemptBudgetExhausted()
        value = reply["value"]
        if isinstance(value, dict):
            return value
    except (ValueError, KeyError, TypeError):
        pass
    raise RuntimeError("Provider request failed")
