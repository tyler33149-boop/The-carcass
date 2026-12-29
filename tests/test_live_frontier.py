"""v51 The Frontier (live/src/81-frontier.js): an evolving world the crew explores."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

LIVE = Path(__file__).resolve().parent.parent / "live"
SRC = (LIVE / "src" / "81-frontier.js").read_text(encoding="utf-8")
PAGE = (LIVE / "carcass-live.html").read_text(encoding="utf-8")
MENU = (LIVE / "src" / "60-ui-menu.js").read_text(encoding="utf-8")


def test_module_follows_the_contract():
    assert "</script" not in SRC.lower() and "<!--" not in SRC
    assert not re.search(r"https?://", SRC)
    assert "window.CX = window.CX || {}" in SRC and "CX.frontier" in SRC


def test_page_has_the_frontier_tab():
    assert "CX.frontier = CX.frontier || {}" in PAGE  # inlined by tools/build_live.py
    assert '<button role="tab" data-tab="frontier"' in PAGE and '<section id="frontier" hidden></section>' in PAGE
    assert "frontier: () => { try { window.CX?.frontier?.render?.(); }" in PAGE
    assert '["frontier", "Frontier", "more"]' in MENU and '["frontier", "Frontier", "more"]' in PAGE
    # a job keeps the tools its own task names, so breaks can still save_knowledge and save_memory when the A team has every ability
    assert 'offered.filter(x => new RegExp("\\\\b" + x.name + "\\\\b").test(String(t?.prompt || ""))).map(x => x.name).slice(0, 10)' in PAGE


HARNESS = r"""
const store = new Map(), clone = v => v === undefined ? v : JSON.parse(JSON.stringify(v));
const ref = path => ({ id: path.split("/").pop(),
  async get() { const d = store.get(path); return { exists: d !== undefined, id: path.split("/").pop(), data: () => clone(d) }; },
  async set(v) { store.set(path, clone(v)); },
  async update(v) { store.set(path, { ...(store.get(path) || {}), ...clone(v) }); } });
let seq = 0; const posts = [];
global.window = global;
global.document = { addEventListener() {}, getElementById() { return null; }, visibilityState: "visible", readyState: "complete" };
global.db = { doc: ref, collection: c => ({ doc: id => ref(c + "/" + (id || "auto" + seq++)),
  async add(v) { const id = "auto" + seq++; store.set(c + "/" + id, clone(v)); return { id }; } }) };
global.now = () => Date.now(); global.post = async (a, b) => posts.push(b); global.toast = () => {};
global.BUILD_KINDS = { observatory: { w: 8, d: 8, h: 9 }, museum: { w: 14, d: 10, h: 7 }, park: { w: 14, d: 12, h: 0.25 }, greenhouse: { w: 10, d: 6, h: 4 },
  studio: { w: 8, d: 8, h: 5 }, amphitheater: { w: 16, d: 12, h: 2 }, lighthouse: { w: 4, d: 4, h: 16 } };
global.cityObstacles = () => []; global.overlaps = () => false; global.freePlots = () => ["(118, 0)", "(-118, 0)"];
const tasks = [];
global.addTask = async (a, prompt, source) => { const id = "t" + tasks.length; tasks.push({ id, agentId: a.id, agent: a.name, prompt, source, status: "queued", createdAt: Date.now() }); return id; };
global.S = { loaded: true, canWrite: true, ops: {}, cityplan: [], tasks,
  agents: [{ id: "atlas", name: "Atlas", tier: "apex" }, { id: "vega", name: "Vega", tier: "pro" }, { id: "forge", name: "Forge", tier: "pro" }, { id: "old", name: "Old", tier: "pro", retired: true }] };
global.setInterval = () => 0;
global.CX = { life: { where: a => "WHERE YOU ARE: at your desk." } };
require(process.argv[2]);
const F = CX.frontier;
(async () => {
  await F.load();
  const st = F.state(), out = {};
  out.seeded = !!st.seed && Object.keys(st.charted).length === 1 && !!st.charted["4,4"];
  out.frontier = F.frontier().sort();
  out.sameMap = F.cell("2,3").name === F.cell("2,3").name && F.cell("2,3").name !== F.cell("6,6").name;
  out.cityCell = F.cell("4,4").city === true;
  const c = F.cell("5,4"); out.cell = { name: c.name, biome: c.biome, field: c.field, dist: c.dist, dir: c.dir };
  out.clock = { day: F.day(), season: F.season(1), season8: F.season(8), season29: F.season(29), year29: F.year(29), weather: typeof F.weather() };
  F.init();
  out.where = CX.life.where({ id: "vega" });
  // an expedition goes out, comes back and charts a region
  const r1 = await F.expedition(true);
  out.trip = r1 && { agent: r1.agent, reachable: out.frontier.includes(r1.cell) };
  out.notApex = r1 && r1.agent !== "Atlas" && r1.agent !== "Old";
  out.prompt = tasks[0].prompt;
  out.outStored = !!F.state().out[r1.cell];
  out.secondSkipped = await F.expedition(false);   // one expedition at a time when not forced
  tasks[0].status = "done"; tasks[0].finishedAt = Date.now(); tasks[0].result = "Discovery: I found glowing rocks.\nReal fact: quartz is piezoelectric.";
  await F.tick();
  const s2 = F.state();
  out.charted = s2.charted[r1.cell] && { by: s2.charted[r1.cell].by, find: s2.charted[r1.cell].find };
  out.outCleared = !s2.out[r1.cell];
  out.points = F.points();
  out.grew = F.frontier().length > out.frontier.length - 1;
  // wanders count, once
  const sky0 = F.state().fields.sky || 0;   // the charted region may be a sky region too (random seed)
  tasks.push({ id: "w1", agentId: "forge", agent: "Forge", source: "wander", status: "done", result: "Discovery: the stars of the comet and a planet in orbit", createdAt: Date.now() });
  await F.tick(); await F.tick();
  out.skyPoints = (F.state().fields.sky || 0) - sky0;
  out.classify = [F.classify("an old ruin and its ancient map"), F.classify("coral reef fish and the tide"), F.classify("I drew two birds. I had no memory tool in this run, no tool to save.")];
  // enough finds unlock wonders, an era and a city build
  st.fields = { sky: 4, history: 1 }; Object.assign(F.state(), { fields: { sky: 4, history: 1 } });
  await (async () => { const d = store.get("settings/world"); d.fields = { sky: 4, history: 2 }; store.set("settings/world", d); })();
  await F.tick();
  const s3 = F.state();
  out.wonders = Object.keys(s3.wonders);
  out.builds = [...store].filter(([k, v]) => k.startsWith("cityplan/")).map(([, v]) => ({ kind: v.kind, name: v.name, x: v.x, byId: v.byId }));
  out.era = F.era(); out.eraName = F.ERAS[F.era()][1];
  out.posts = posts;
  // the owner can switch it off; the context goes quiet
  Object.assign(F.state(), { on: false }); out.whereOff = CX.life.where({ id: "vega" });
  console.log(JSON.stringify(out));
})().catch(e => { console.log(JSON.stringify({ error: String(e && e.stack || e) })); });
"""


@pytest.fixture(scope="module")
def run(tmp_path_factory):
    if not shutil.which("node"):
        pytest.skip("node is not installed")
    d = tmp_path_factory.mktemp("fx")
    (d / "h.js").write_text(HARNESS, encoding="utf-8")
    p = subprocess.run(["node", str(d / "h.js"), str(LIVE / "src" / "81-frontier.js")], capture_output=True, text=True, timeout=60)
    out = json.loads(p.stdout.strip().splitlines()[-1])
    assert "error" not in out, out.get("error")
    return out


def test_the_world_starts_with_the_city_and_its_four_neighbours(run):
    assert run["seeded"] and run["cityCell"] and run["sameMap"]
    assert run["frontier"] == ["3,4", "4,3", "4,5", "5,4"]
    assert run["cell"]["dist"] == 1 and run["cell"]["dir"] == "east" and run["cell"]["field"]


def test_seasons_turn_every_week(run):
    c = run["clock"]
    assert c["day"] == 1 and c["season"] == "spring" and c["season8"] == "summer" and c["season29"] == "spring" and c["year29"] == 2


def test_every_run_sees_the_world(run):
    assert run["where"].startswith("WHERE YOU ARE: at your desk. THE WORLD: day 1, spring of year 1")
    assert "0 of 80 frontier regions charted" in run["where"]
    assert run["whereOff"] == "WHERE YOU ARE: at your desk."  # switched off: no extra words in every prompt


def test_an_expedition_charts_a_region_with_a_real_subject(run):
    assert run["trip"]["reachable"] and run["notApex"] and run["outStored"]
    p = run["prompt"]
    assert "EXPEDITION TO THE FRONTIER" in p and "REAL" in p and "save_knowledge" in p and 'starting "Discovery:"' in p
    assert "contact nobody, buy nothing" in p
    assert run["secondSkipped"] is None
    assert run["charted"]["by"] in ("Vega", "Forge") and "quartz is piezoelectric" in run["charted"]["find"]
    assert run["outCleared"] and run["points"] >= 2 and run["grew"]


def test_wanders_count_once_and_land_in_the_right_field(run):
    assert run["skyPoints"] == 1
    assert run["classify"] == ["history", "sea", "nature"]  # "no memory tool" is not a craft find


def test_finds_unlock_wonders_that_get_built_in_the_city(run):
    assert "starmap" in run["wonders"]
    assert any(b["kind"] == "observatory" and b["name"] == "Star Map" and b["byId"] == "frontier" for b in run["builds"])
    assert any("Star Map" in p for p in run["posts"])
    assert run["eraName"] == "Settlement"  # 6 finds
