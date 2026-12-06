"""v48 lean crew: credit savings run from the start, memory goes into prompts compactly,
read_memory looks up the rest, and the Auto brain no longer defaults the lead bot to Advanced."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

PAGE = (Path(__file__).resolve().parent.parent / "live" / "carcass-live.html").read_text(encoding="utf-8")


def _function(name: str) -> str:
    start = PAGE.index(f"function {name}(")
    return PAGE[start:PAGE.index("\n}\n", start) + 3]


def test_savings_run_without_buildings_and_can_be_switched_off():
    assert "const infraOn = k => !(S.ops.infraOff || {})[k];" in PAGE
    assert "infraKickoff().catch" not in PAGE  # no automatic build job at start-up
    assert "infraKickoff(true)" in PAGE  # the owner can still ask for the landmarks
    assert "INFRASTRUCTURE saves the company credits" not in _function("cityLine")


def test_read_memory_tool_is_wired_in():
    assert 'name: "read_memory"' in PAGE
    assert 'tools: ["save_memory", "read_memory"]' in PAGE
    assert '"save_memory", "read_memory", "market"' in PAGE  # kept when tools are capped
    assert 'read_memory: "academy"' in PAGE


def test_auto_brain_is_lighter():
    assert 'return a.tier === "apex" ? "complex" : "default"; };' not in PAGE
    assert "const MEM_SHOW = 20, MEM_CLIP = 220;" in PAGE


@pytest.mark.skipif(not shutil.which("node"), reason="node is not installed")
def test_memory_goes_into_prompts_compactly():
    js = """
const MEM_SHOW = 20, MEM_CLIP = 220, clip = (s, n) => s.length > n ? s.slice(0, n - 1) + "…" : s;
let on = true; const infraOn = () => on, bumpInfra = () => {};
%s
const notes = Array.from({ length: 50 }, (_, i) => `note ${i + 1} ` + "x".repeat(600));
const compact = memoryText(notes, false); on = false; const full = memoryText(notes, false);
console.log(JSON.stringify({ compact, full }));
""" % _function("memoryText")
    out = json.loads(subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True).stdout)
    lines = [x for x in out["compact"].splitlines()[1:] if x]
    assert len(lines) == 20 and lines[0].startswith("31. note 31") and lines[-1].startswith("50. note 50")
    assert all(len(x) <= 225 for x in lines)
    assert "read_memory" in out["compact"].splitlines()[0]
    assert "all 50 notes" in out["full"] and len(out["compact"]) < len(out["full"]) / 5
