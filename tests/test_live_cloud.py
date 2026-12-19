"""The page's half of the cloud shift (live/src/93-cloud.js): a heartbeat, jobs a cloud shift claimed are left alone,
free time waits while real work is queued, and a Cloud shift card on Today."""
import json
import pathlib
import re
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "live" / "src"
PAGE = ROOT / "live" / "carcass-live.html"
NODE = shutil.which("node")
NOW = 1_800_000_000_000
H = 3_600_000
needs_node = pytest.mark.skipif(NODE is None, reason="needs node")


def run(expr: str):
    js = ("globalThis.window = globalThis; globalThis.document = { readyState: 'loading', addEventListener() {} };\n"
          "globalThis.setTimeout = () => 0; globalThis.setInterval = () => 0;\n"
          "(function () {\n" + (SRC / "93-cloud.js").read_text() + "\n})();"
          + f"\nconst NOW = {NOW}, H = {H};\n"
          + "Promise.resolve((async () => {\n" + expr + "\n})()).then(v => { process.stdout.write(JSON.stringify(v)); process.exit(0); });")
    r = subprocess.run([NODE, "-e", js], capture_output=True, text=True, timeout=20)
    assert r.returncode == 0, r.stderr[-1500:]
    return json.loads(r.stdout)


@needs_node
def test_free_time_is_spotted_by_source_or_prompt():
    assert run("""return [CX.cloud.isFree({ source: "wander" }), CX.cloud.isFree({ source: "x", prompt: "FREE TIME: A WANDER" }),
      CX.cloud.isFree({ source: "wiki" }), CX.cloud.isFree({ source: "recipe", prompt: "PLAYBOOK" }), CX.cloud.isFree({ source: "owner" })];""") == [True, True, True, False, False]


@needs_node
def test_a_cloud_claim_holds_only_while_its_lease_lasts():
    assert run("""const t = { status: "running", by: "cloud", cloudUntil: NOW + H };
      return [CX.cloud.cloudHeld(t, NOW), CX.cloud.cloudHeld(t, NOW + 2 * H), CX.cloud.cloudHeld({ ...t, by: undefined }, NOW), CX.cloud.cloudHeld({ ...t, status: "done" }, NOW)];""") == [True, False, False, False]


@needs_node
def test_work_waiting_ignores_free_time_held_and_later_jobs():
    assert run("""const W = CX.cloud.workWaiting;
      return [W([{ status: "queued", source: "wander" }], NOW),
              W([{ status: "queued", source: "recipe" }], NOW),
              W([{ status: "queued", source: "recipe", notBefore: NOW + H }], NOW),
              W([{ status: "queued", source: "recipe", agentId: "x" }], NOW, t => t.agentId === "x"),
              W([{ status: "running", source: "recipe" }], NOW)];""") == [False, True, False, False, False]


@needs_node
def test_summary_lines():
    out = run("""const S = CX.cloud.summary;
      return [S({ on: false }, NOW).line, S({}, NOW).line, S({ runningUntil: NOW + 1 }, NOW).line,
              S({ lastRun: NOW - 2 * H, runs: [{ at: NOW - 2 * H, jobs: [{ agent: "Vega", what: "x", files: ["a.md", "b.md"] }], needsYou: ["Upload it"] }] }, NOW)];""")
    assert out[0].startswith("Off.") and "Not scheduled" in out[1] and "right now" in out[2]
    assert out[3]["jobs"] == 1 and out[3]["files"] == 2 and out[3]["needs"] == ["Upload it"] and "2 h ago" in out[3]["line"]


@needs_node
def test_the_card_escapes_and_respects_view_only():
    html = run("""return CX.cloud.card({ lastRun: NOW - H, runs: [{ at: NOW - H, jobs: [{ agent: "<b>x</b>", what: "made <i>it</i>" }] }], maxJobs: 10 }, NOW, false);""")
    assert "<b>x</b>" not in html and "&lt;b&gt;x&lt;/b&gt;" in html
    assert html.count("disabled") == 2 and '<option value="10" selected>' in html and 'data-cloud="on"' in html


def test_the_page_wires_it_in():
    page = PAGE.read_text()
    assert "/* 93-cloud.js */" in page and "/* 93-cloud.css */" in page, "rebuild the page: python3 tools/build_live.py"
    assert re.search(r"const inFlight = .*cloudHeld", page), "a cloud job counts as in flight"
    assert re.search(r"x\.status === \"running\" && !S\.running\[x\.agentId\] && now\(\) - \(x\.startedAt \|\| x\.createdAt\) > STALE_MS && !window\.CX\?\.cloud\?\.cloudHeld", page), \
        "a cloud job is never re-queued as interrupted"
    for f in ("75-life.js", "76-explore.js", "77-art.js", "81-frontier.js"):
        assert "window.CX?.cloud?.workFirst?.()" in (SRC / f).read_text(), f + ": free time waits for real work"
    assert "CX?.cloud?.card" in (SRC / "87-today.js").read_text()


def test_presence_window_matches_the_helper():
    import sys
    sys.path.insert(0, str(ROOT / "tools"))
    import cloudshift
    js = (SRC / "93-cloud.js").read_text()
    assert f"K.PRESENCE_MS = {cloudshift.PRESENCE_MS // 60000} * 60e3" in js
    assert re.search(r"K\.FREE = /\^\(curiosity\|wander\|studio\|expedition\|library\|wiki\|gallery\|webstudio\|free\)/i", js)
    assert cloudshift.FREE_TIME.pattern == r"^(curiosity|wander|studio|expedition|library|wiki|gallery|webstudio|free)"
