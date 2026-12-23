"""Runs the Trading Desk engine's own tests (plain JavaScript, Node's built-in test runner)."""

import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


@pytest.mark.skipif(shutil.which("node") is None, reason="Node is not installed")
def test_trading_desk_engine():
    result = subprocess.run(
        ["node", "--test", *map(str, sorted((ROOT / "trading" / "test").glob("*.test.cjs")))],
        capture_output=True,
        text=True,
        timeout=300,
    )
    assert result.returncode == 0, result.stdout[-3000:] + result.stderr[-2000:]
