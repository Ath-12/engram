"""One request at a time over the launcher's private stdio pipes."""
import json
import sys
from typing import TextIO


def generate(operation: str, prompt: str, reader: TextIO = sys.stdin,
             writer: TextIO = sys.stdout) -> dict:
    request = {"type": "generate", "operation": operation, "prompt": prompt}
    print(json.dumps(request), file=writer, flush=True)
    try:
        value = json.loads(reader.readline())["value"]
        if isinstance(value, dict):
            return value
    except (ValueError, KeyError, TypeError):
        pass
    raise RuntimeError("Provider request failed")
