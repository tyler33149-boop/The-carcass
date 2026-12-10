"""v59 Engineering stacks (gstack, pstack, Matt Pocock's skills) and Karpathy's LLM Wiki (live/src/84-stack.js)."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
LIVE = ROOT / "live"
SRC = (LIVE / "src" / "84-stack.js").read_text(encoding="utf-8")
PAGE = (LIVE / "carcass-live.html").read_text(encoding="utf-8")


def test_module_follows_the_contract():
    assert "</script" not in SRC.lower() and "<!--" not in SRC
    assert not re.search(r"https?://", SRC)
    assert "window.CX = window.CX || {}" in SRC and "CX.stack" in SRC
    assert "CX.stack = CX.stack || {}" in PAGE
    # loads after 83-mind, whose think() it wraps
    assert PAGE.index("/* 83-mind.js */") < PAGE.index("/* 84-stack.js */")


def test_claude_code_sessions_get_the_three_plugins():
    s = json.loads((ROOT / ".claude" / "settings.json").read_text(encoding="utf-8"))
    m, on = s["extraKnownMarketplaces"], s["enabledPlugins"]
    assert m["gstack"]["source"]["repo"] == "garrytan/gstack"
    assert m["cursor-plugins"]["source"]["repo"] == "cursor/plugins"
    assert m["mattpocock"]["source"]["repo"] == "mattpocock/skills"
    assert on["gstack@gstack"] and on["pstack@cursor-plugins"] and on["mattpocock-skills@mattpocock"]
    assert on["ponytail@ponytail"] and on["egm@egm"]  # the earlier plugins stay on


HARNESS = r"""
global.window = global;
const store = {}; global.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
global.document = { readyState: "complete", addEventListener() {}, visibilityState: "visible" };
global.setInterval = () => 0; global.setTimeout = () => 0;
global.now = () => 100 * 3600e3; global.toast = () => {};
global.LIB_SKILLS = { "pstack-unslop": { n: "Already here", c: "X", d: "keep", t: "keep" } };
const docs = {}, tasks = [];
global.db = { doc: p => ({ get: async () => ({ exists: !!docs[p], data: () => docs[p] }), set: async v => { docs[p] = JSON.parse(JSON.stringify(v)); } }) };
global.addTask = async (a, prompt, source) => { const id = "t" + tasks.length; tasks.push({ id, agentId: a.id, agent: a.name, prompt, source, status: "queued" }); return id; };
let files = false; global.abilityOn = (a, k) => k === "library" && a.id !== "nolib";
global.unavailable = () => false;
global.S = { loaded: true, canWrite: true, tasks, files: [], knowledge: [
  { q: "Etsy fees for digital files", by: "Vega", createdAt: 99 * 3600e3 }, { q: "Old fact", by: "Vega", createdAt: 1 },
  { q: "Godot export settings", by: "Forge", createdAt: 98 * 3600e3 }],
  agents: [{ id: "atlas", name: "Atlas", tier: "apex" }, { id: "nolib", name: "Nolib" }, { id: "vega", name: "Vega" }] };
// a stand-in for 83-mind
global.CX = { mind: { think: (a, t) => (t && t.source === "wander") ? "" : "THINK\n" } };
require(process.argv[2]);
const K = CX.stack, vega = S.agents[2], out = {};
(async () => {
  K.install(); K.hook(); K.hook();
  out.keptOld = LIB_SKILLS["pstack-unslop"].n;
  out.shelf = Object.keys(K.SHELF);
  out.texts = Object.fromEntries(Object.entries(K.SHELF).map(([k, v]) => [k, v.t]));
  out.cats = [...new Set(Object.values(K.SHELF).map(v => v.c))];
  out.longest = Math.max(...Object.values(K.SHELF).map(v => v.t.length));
  out.work = CX.mind.think(vega, { source: "owner" });
  out.wander = CX.mind.think(vega, { source: "wander" });
  out.wikiRun = CX.mind.think(vega, { source: "wiki" });
  S.files.push({ name: "wiki-index.md", createdAt: 1 }, { name: "listing.md", agent: "Vega", createdAt: 99.5 * 3600e3 }, { name: "wiki-etsy.md", createdAt: 99.6 * 3600e3 });
  out.workWiki = CX.mind.think(vega, { source: "owner" });
  out.noLibWiki = CX.mind.think(S.agents[1], { source: "owner" });
  out.fresh = K.fresh(50 * 3600e3);
  out.due = [K.due({ on: true, every: 24, lastAt: 0 }, 100 * 3600e3, ["a", "b", "c"]), K.due({ on: true, every: 24, lastAt: 90 * 3600e3 }, 100 * 3600e3, ["a", "b", "c"]),
    K.due({ on: true, every: 24, lastAt: 0 }, 100 * 3600e3, ["a", "b"]), K.due({ on: false, lastAt: 0 }, 100 * 3600e3, ["a", "b", "c"])];
  out.pick = K.pick(S.agents, []).id;
  out.pickBusy = K.pick(S.agents, [{ agentId: "vega", status: "running" }]).id;
  const r1 = await K.tend(false);
  out.tend = r1; out.task = tasks[0]; out.state = docs["settings/wiki"];
  out.again = await K.tend(true);   // one Wiki day at a time
  tasks[0].status = "done"; out.tooSoon = await K.tend(false);
  K.set({ habits: false }); out.habitsOff = CX.mind.think(vega, { source: "owner" });
  console.log(JSON.stringify(out));
})().catch(e => console.log(JSON.stringify({ error: String(e && e.stack || e) })));
"""


@pytest.fixture(scope="module")
def run(tmp_path_factory):
    if not shutil.which("node"):
        pytest.skip("node is not installed")
    d = tmp_path_factory.mktemp("stack")
    (d / "h.js").write_text(HARNESS, encoding="utf-8")
    p = subprocess.run(["node", str(d / "h.js"), str(LIVE / "src" / "84-stack.js")], capture_output=True, text=True, timeout=60)
    out = json.loads(p.stdout.strip().splitlines()[-1])
    assert "error" not in out, out.get("error")
    return out


def test_the_library_gets_the_engineering_method_shelf(run):
    for k in ["gstack-review-panel", "gstack-careful", "gstack-office-hours", "gstack-qa", "gstack-retro",
              "pstack-prove-it-works", "pstack-laziness", "pstack-root-cause", "pstack-interrogate", "pstack-arena",
              "mp-grill-me", "mp-to-spec", "mp-diagnose", "mp-glossary-decisions", "mp-triage", "llm-wiki"]:
        assert k in run["shelf"]
    assert run["keptOld"] == "Already here"  # an existing skill is never overwritten
    assert run["cats"] == ["Engineering method"]
    t = run["texts"]
    assert "garrytan/gstack (MIT)" in t["gstack-review-panel"] and "request_human_approval" in t["gstack-careful"]
    assert "poteto's pstack" in t["pstack-prove-it-works"] and "mattpocock/skills" in t["mp-diagnose"]
    assert "Karpathy" in t["llm-wiki"] and "wiki-index.md" in t["llm-wiki"] and "wiki-log.md" in t["llm-wiki"]
    assert run["longest"] < 1400


def test_work_runs_get_the_habits_but_breaks_and_the_wiki_run_dont(run):
    assert run["work"].startswith("THINK\n") and "WORK HABITS" in run["work"] and "smallest change" in run["work"].lower()
    assert "THE CREW WIKI" not in run["work"]  # no wiki yet
    assert run["wander"] == "" and run["wikiRun"] == "THINK\n"
    assert run["work"].count("WORK HABITS") == 1  # hooking twice doesn't double it
    assert len(run["work"]) < 700


def test_once_the_wiki_exists_work_runs_read_it_first(run):
    assert "read_file wiki-index.md" in run["workWiki"]
    assert "THE CREW WIKI" not in run["noLibWiki"]  # only agents who can read files are told to


def test_a_wiki_day_files_what_is_new(run):
    f = run["fresh"]
    assert 'knowledge: "Etsy fees for digital files" (Vega)' in f and "file: listing.md (Vega)" in f
    assert not any("Old fact" in x or "wiki-" in x for x in f)  # old entries and the wiki's own pages don't count
    assert run["due"] == [True, False, False, False]
    assert run["pick"] == "vega" and run["pickBusy"] == "atlas"  # Atlas only when nobody else with the Library is free
    assert run["tend"] == {"agent": "Vega", "items": 4}
    p = run["task"]["prompt"]
    assert run["task"]["source"] == "wiki" and "WIKI DAY" in p and "Karpathy" in p
    for w in ["wiki-index.md", "wiki-log.md", "INGEST", "LINT", "Contradictions", "edit_file", "contact nobody, buy nothing"]:
        assert w in p
    assert "Etsy fees for digital files" in p
    assert run["state"]["lastAt"] == 100 * 3600e3 and run["state"]["task"] == "t0" and run["state"]["runs"] == 1


def test_one_wiki_day_at_a_time_and_once_a_day(run):
    assert run["again"] is None and run["tooSoon"] is None


def test_owner_can_switch_the_habits_off(run):
    assert run["habitsOff"].startswith("THINK\n") and "WORK HABITS" not in run["habitsOff"]
    assert "THE CREW WIKI" in run["habitsOff"]  # the wiki pointer is separate from the habits switch
