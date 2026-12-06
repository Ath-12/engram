import sys


def test_dream_worker_uses_pinned_python_in_a_virtual_environment():
    assert sys.version_info[:3] == (3, 13, 6)
    assert sys.prefix != sys.base_prefix
