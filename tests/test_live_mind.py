"""v58 Reasoning upgrades and the game dev shelf (live/src/83-mind.js)."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

LIVE = Path(__file__).resolve().parent.parent / "live"
SRC = (LIVE / "src" / "83-mind.js").read_text(encoding="utf-8")
PAGE = (LIVE / "carcass-live.html").read_text(encoding="utf-8")


def test_module_follows_the_contract():
    assert "</script" not in SRC.lower() and "<!--" not in SRC
    assert not re.search(r"https?://", SRC)
    assert "window.CX = window.CX || {}" in SRC and "CX.mind" in SRC


def test_page_hooks():
    assert "CX.mind = CX.mind || {}" in PAGE
    assert "window.CX?.mind?.think?.(agent, t)" in PAGE
    # escalation sits in routeFor, after routeBrain; the owner's pick and the workers' Standard cap still win
    i = PAGE.index("function routeFor(agent, t)")
    body = PAGE[i:PAGE.index("\n}", i)]
    assert body.index("routeBrain(t, o)") < body.index("window.CX?.mind?.escalate?.(agent, t, r.brain)")
    assert "if (!BRAIN_LEVELS.includes(o.owner))" in body
    assert '!(o.worker && up === "complex")' in body


HARNESS = r"""
global.window = global;
const store = {}; global.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
global.document = { readyState: "complete", addEventListener() {} };
global.now = () => 10_000_000; global.toast = () => {};
global.S = { deadends: [{ agentId: "vega", createdAt: 9_999_000 }, { agentId: "vega", createdAt: 9_998_000 }, { agentId: "vega", createdAt: 1 }, { agentId: "forge", createdAt: 9_999_000 }] };
let lean = false; global.leanOn = () => lean;
global.LIB_SKILLS = { "tree-of-thought": { n: "Already here", c: "X", d: "keep", t: "keep" } };
require(process.argv[2]);
const M = CX.mind;
const vega = { id: "vega" }, forge = { id: "forge" }, out = {};
M.install();
out.keptOld = LIB_SKILLS["tree-of-thought"].n;
out.shelf = Object.keys(LIB_SKILLS).sort();
out.jolt = LIB_SKILLS["godot-jolt-physics"].t;
out.cat = LIB_SKILLS["godot-terrain3d"].c;
out.think = M.think(vega, { source: "owner" });
out.thinkBreak = M.think(vega, { source: "wander" });
out.up = [M.escalate(vega, { source: "owner" }, "quick"), M.escalate(vega, { source: "owner" }, "default"), M.escalate(vega, { source: "owner" }, "complex"),
  M.escalate(forge, { source: "owner" }, "default"), M.escalate(vega, { source: "expedition" }, "default"), M.escalate(vega, { source: "x", infra: true }, "quick")];
lean = true; out.lean = M.escalate(vega, { source: "owner" }, "default"); lean = false;
M.set({ think: false, escalate: false });
out.off = [M.think(vega, { source: "owner" }), M.escalate(vega, { source: "owner" }, "quick")];
console.log(JSON.stringify(out));
"""


@pytest.fixture(scope="module")
def run(tmp_path_factory):
    if not shutil.which("node"):
        pytest.skip("node is not installed")
    d = tmp_path_factory.mktemp("mind")
    (d / "h.js").write_text(HARNESS, encoding="utf-8")
    p = subprocess.run(["node", str(d / "h.js"), str(LIVE / "src" / "83-mind.js")], capture_output=True, text=True, timeout=60)
    return json.loads(p.stdout.strip().splitlines()[-1])


def test_every_work_run_gets_the_thinking_block_but_breaks_stay_small(run):
    assert "HOW TO THINK" in run["think"] and "2-3 ways" in run["think"] and 'not verified' in run["think"]
    assert run["thinkBreak"] == ""
    assert len(run["think"]) < 900  # a few hundred tokens at most per run


def test_a_struggling_agent_thinks_one_level_harder(run):
    # vega hit 2 walls in the last hour; forge only 1
    assert run["up"] == ["default", "complex", "complex", "default", "default", "quick"]
    assert run["lean"] == "default"  # never when the owner is saving credits


def test_owner_can_switch_both_off(run):
    assert run["off"] == ["", "quick"]


def test_the_library_gets_the_game_dev_and_reasoning_shelf(run):
    for k in ["godot-jolt-physics", "godot-terrain3d", "effekseer-particles", "godot-voxel", "recast-navigation",
              "best-of-n", "self-verification", "self-improvement"]:
        assert k in run["shelf"]
    assert run["keptOld"] == "Already here"  # an existing skill is never overwritten
    assert "jrouwe/JoltPhysics" in run["jolt"] and "Jolt Physics" in run["jolt"]
    assert run["cat"] == "Game dev"
