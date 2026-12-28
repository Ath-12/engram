"""One request at a time over the launcher's private stdio pipes."""
import json
import sys
from typing import TextIO


class AttemptBudgetExhausted(Exception):
    pass


class InvalidOutput(RuntimeError):
    pass


class ProviderFailed(RuntimeError):
    pass


class ProviderSession:
    """Track successful requests and an early stop across both worker phases."""

    def __init__(self):
        self.succeeded = False
        self.stopped = False
        self.reserve_labels = 0
        self.pairs_exhausted = False

    def generate(self, operation: str, prompt: str, **kwargs) -> dict:
        reserved = self.reserve_labels and operation == "claim_check"
        if reserved:
            if self.pairs_exhausted:
                raise AttemptBudgetExhausted()
            kwargs["reserve_labels"] = self.reserve_labels
        try:
            value = generate(operation, prompt, **kwargs)
        except AttemptBudgetExhausted:
            if reserved:
                self.pairs_exhausted = True
            else:
                self.stopped = True
            raise
        except ProviderFailed:
            self.stopped = self.succeeded
            raise
        self.succeeded = True
        return value


def generate(operation: str, prompt: str, reader: TextIO = sys.stdin,
             writer: TextIO = sys.stdout, *, blocked_identifiers: tuple[str, ...] = (),
             reserve_labels: int = 0) -> dict:
    request = {"type": "generate", "operation": operation, "prompt": prompt}
    if reserve_labels:
        request["reserve_labels"] = reserve_labels
    if blocked_identifiers:
        request["blocked_identifiers"] = blocked_identifiers
    print(json.dumps(request), file=writer, flush=True)
    try:
        reply = json.loads(reader.readline())
        if isinstance(reply, dict):
            if reply.get("error") == "attempt_budget_exhausted":
                raise AttemptBudgetExhausted()
            if reply.get("error") == "invalid_output":
                raise InvalidOutput("Invalid provider output")
            if reply.get("error") == "provider_failed":
                raise ProviderFailed("Provider request failed")
        value = reply["value"]
        if isinstance(value, dict):
            return value
    except (ValueError, KeyError, TypeError):
        pass
    raise RuntimeError("Provider request failed")
