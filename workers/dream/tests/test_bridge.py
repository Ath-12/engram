from io import StringIO
import json

import pytest

from dream.bridge import generate


@pytest.mark.parametrize(("operation", "value"), [
    ("label", {"label": "Email"}),
    ("claim_check", {"verdict": "equivalent"}),
])
def test_generate(operation, value):
    writer = StringIO()
    reader = StringIO(json.dumps({"value": value}) + "\n")
    assert generate(operation, "synthetic", reader, writer) == value
    assert json.loads(writer.getvalue()) == {
        "type": "generate", "operation": operation, "prompt": "synthetic"
    }


@pytest.mark.parametrize("reply", ["", "secret", '{"error":"secret"}'])
def test_bridge_failure_is_safe(reply):
    with pytest.raises(RuntimeError, match="^Provider request failed$"):
        generate("label", "test", StringIO(reply), StringIO())
