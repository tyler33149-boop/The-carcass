"""v49 Super crew (live/src/79-super.js): 120 agents become 6 super agents and come back with undo."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

LIVE = Path(__file__).resolve().parent.parent / "live"
SRC = (LIVE / "src" / "79-super.js").read_text(encoding="utf-8")
PAGE = (LIVE / "carcass-live.html").read_text(encoding="utf-8")


def test_module_follows_the_contract():
    assert "</script" not in SRC.lower() and "<!--" not in SRC
    assert not re.search(r"https?://", SRC)
    assert "window.CX = window.CX || {}" in SRC and "CX.super" in SRC


def test_page_is_built_with_the_module_and_its_hooks():
    assert "CX.super = CX.super || {}" in PAGE  # inlined by tools/build_live.py
    assert 'window.CX?.super?.card?.()' in PAGE
    assert "window.CX?.super?.supportFor?.(k)" in PAGE  # no re-hiring Floater and Wrench
    assert "const noteCap = a => a.superCrew" in PAGE and PAGE.count("noteCap(agent)") == 2
    assert "agent.absorbed" in PAGE  # read_memory searches what the merged crew knew
    assert "!orgOn() && !window.CX?.super?.on?.()" in PAGE  # no re-hiring the 12 overseers and managers on reload
    assert PAGE.count("window.CX?.super?.leadFor?.(dept)") == 2  # hires and new departments report to a super agent


HARNESS = r"""
const store = new Map(), clone = v => v === undefined ? v : JSON.parse(JSON.stringify(v));
const ref = path => ({ id: path.split("/").pop(),
  async get() { const d = store.get(path); return { exists: d !== undefined, id: path.split("/").pop(), data: () => clone(d) }; },
  async set(v) { store.set(path, clone(v)); },
  async update(v) { if (!store.has(path)) throw new Error("missing " + path); store.set(path, { ...store.get(path), ...clone(v) }); } });
let seq = 0;
global.window = global;
global.document = { addEventListener() {}, getElementById() { return null; } };
global.db = { doc: ref, collection: c => ({ doc: id => ref(c + "/" + (id || "auto" + seq++)), orderBy() { return this; }, limit() { return this; },
  async get() { return { docs: [...store].filter(([k]) => k.startsWith(c + "/") && k.split("/").length === 2).map(([k, v]) => ({ id: k.split("/")[1], data: () => clone(v) })) }; } }) };
global.now = () => Date.now(); global.NOTE_MAX = 2500; global.post = async () => {};
global.ABILITIES = { web: 1, files: 1, city: 1, memory: 1, market: 1, code: 1 };
global.LISTINGS = { "business-architect": { tier: "apex" }, researcher: { tier: "pro" }, writer: { tier: "pro" }, "sales-rep": { tier: "pro" } };
global.DEPT_STAFF = { sales: ["sales-rep"] }; global.HOME_DEPT = { researcher: "research" };
global.abilityOn = (a, k) => !!((a.custom || {}).abilities || {})[k] || k === "memory";
global.skillsOf = a => (a.custom || {}).skills || [];
global.skillText = k => k.startsWith("x-") ? "" : "how to " + k;
global.walletOf = a => typeof a.wallet === "number" ? a.wallet : 100;
global.opsOf = a => ({ prio: "normal", ...((a.custom || {}).ops || {}) });
global.isLead = a => a.rank === "overseer" || a.rank === "manager" || !a.boss || !!a.lead;  // as the page: ranks count as leads
global.deptOf = a => a.department || "command";
const AREAS = { engineering: "Engineering", video: "Creative", seo: "Marketing", legal: "Finance & legal", intel: "Strategy & research", support: "Sales & customers" };
global.orgSpec = d => AREAS[d] ? { m: { area: AREAS[d] } } : null;
global.slugId = n => n.toLowerCase().replace(/[^a-z0-9]+/g, "-"); global.freeName = () => "Nova";

const agents = [{ id: "atlas", name: "Atlas", tier: "apex", department: "command", custom: { abilities: { city: true } } },
  { id: "orion", name: "Orion", tier: "pro", rank: "overseer", orgDivision: "build", boss: "Atlas" },
  { id: "kepler", name: "Kepler", tier: "pro", rank: "manager", orgArea: "Engineering", boss: "Orion" },
  { id: "floater", name: "Floater", tier: "free", department: "command", support: "floater", boss: "Atlas" }];
const depts = ["engineering", "video", "seo", "legal", "intel", "research", "marketing", "finance", "product", "command"];
for (let i = agents.length; i < 120; i++) {
  const d = depts[i % depts.length], lead = i < 24;
  agents.push({ id: "a" + i, name: "Agent " + i, tier: "pro", department: d, boss: lead ? "Atlas" : "Lead", lead, wallet: 10,
    perks: i === 41 ? { themepack: true } : {}, custom: { skills: i % 3 ? ["research-" + d, "x-unknown"] : ["research-" + d, "writing"],
      abilities: i === 50 ? { web: true } : i === 58 ? { code: true } : {}, ops: i === 41 ? {} : { cap: 3 } } });
}
for (const a of agents) store.set("agents/" + a.id, (({ id, ...r }) => r)(a));
for (const a of agents) store.set("memory/" + a.id, { notes: ["Client prefers short emails and a phone call first.", "ok", "Note " + a.id + ": prices checked on the official site."] });
global.S = { canWrite: true, agents: agents.map(a => ({ ...a })),
  tasks: [{ id: "t1", agentId: "a39", agent: "Agent 39", status: "queued" }] };   // the page holds only the newest jobs
store.set("tasks/t2", { agentId: "a35", agent: "Agent 35", status: "done" });     // older finished work, still counted
store.set("tasks/t3", { agentId: "a35", agent: "Agent 35", status: "done" });
store.set("tasks/t1", { agentId: "a39", agent: "Agent 39", status: "queued" });
store.set("schedules/s1", { agentId: "a45", agent: "Agent 45", on: true });
require(process.argv[2]);
const SUP = window.CX.super;
(async () => {
  if (process.argv[3] === "ateam") {   // a fresh station: wipe, then the A team
    store.clear(); S.agents = []; S.tasks = []; global.START_CR = 100;
    const n = await SUP.installATeam();
    const team = [...store].filter(([k]) => k.startsWith("agents/")).map(([k, v]) => ({ id: k.slice(7), ...v }));
    S.agents = team.map(a => ({ ...a }));
    console.log(JSON.stringify({ n, team, on: SUP.on(), cut: SUP.cutOn(), card: SUP.card(), lead: SUP.leadFor("seo") && SUP.leadFor("seo").name }));
    return;
  }
  await SUP.loadTasks();   // the newest 1000 jobs, as the preview and the cut read them
  const before = SUP.plan().map(x => ({ g: x.g.id, base: x.base && x.base.id, n: x.members.length }));
  const r = await SUP.apply();
  const all = [...store].filter(([k]) => k.startsWith("agents/")).map(([k, v]) => ({ id: k.slice(7), ...v }));
  const active = all.filter(a => !a.retired);
  const out = { before, r, active: active.map(a => ({ id: a.id, name: a.name, dept: a.department, boss: a.boss, rank: a.rank, sup: a.superCrew,
      absorbed: (a.absorbed || []).length, wallet: a.wallet, perks: a.perks, skills: a.custom.skills, abil: a.custom.abilities, cap: a.custom.ops.cap,
      notes: store.get("memory/" + a.id).notes })),
    t1: store.get("tasks/t1"), s1: store.get("schedules/s1"), retiredInto: all.filter(a => a.retired).every(a => a.mergedInto) };
  S.agents = active.map(a => ({ ...a }));
  out.support = SUP.supportFor("toolsmith") && SUP.supportFor("toolsmith").superCrew;
  out.card = SUP.card().includes("Bring back the old crew");
  out.leadFor = [SUP.leadFor("seo"), SUP.leadFor("legal"), SUP.leadFor("command")].map(a => a && a.superCrew);
  if (process.argv[3] === "lost") store.set("settings/supercrew", { ...store.get("settings/supercrew"), retired: [] });   // the page closed before saving who it retired
  const back = await SUP.undo();
  const after = [...store].filter(([k]) => k.startsWith("agents/")).map(([k, v]) => ({ id: k.slice(7), ...v }));
  out.undo = { back, active: after.filter(a => !a.retired).length, atlas: after.find(a => a.id === "atlas"),
    atlasNotes: store.get("memory/atlas").notes.length, t1: store.get("tasks/t1"), s1: store.get("schedules/s1"), hiredRetired: after.filter(a => a.retired).map(a => a.id) };
  console.log(JSON.stringify(out));
})().catch(e => { console.log(JSON.stringify({ error: e.stack })); });
"""


def _run(tmp_path, mode=""):
    harness = tmp_path / "harness.js"
    harness.write_text(HARNESS)
    run = subprocess.run(["node", str(harness), str(LIVE / "src" / "79-super.js"), mode], capture_output=True, text=True, timeout=60)
    assert run.stdout.strip(), run.stderr[-2000:]
    out = json.loads(run.stdout.strip().splitlines()[-1])
    assert "error" not in out, out.get("error")
    return out


@pytest.mark.skipif(not shutil.which("node"), reason="node is not installed")
def test_cut_to_six_keeps_the_best_and_undo_brings_everyone_back(tmp_path):
    out = _run(tmp_path)

    groups = {x["g"]: x for x in out["before"]}
    assert list(groups) == ["command", "research", "build", "growth", "sales", "money"]
    assert groups["command"]["base"] == "atlas" and groups["build"]["base"] == "kepler"  # a manager outranks plain leads
    assert groups["research"]["base"] == "a35"  # two finished jobs: the most experienced researcher
    assert groups["sales"]["base"] is None  # nobody in sales: a fresh hire fills it
    assert sum(x["n"] for x in out["before"]) == 120

    active = {a["sup"]: a for a in out["active"]}
    assert len(out["active"]) == 6 and set(active) == set(groups)
    assert out["r"]["retired"] == 115 and out["r"]["hired"] == 1 and out["retiredInto"]
    assert active["research"]["id"] == "a35"  # the cut picks the same lead as the preview
    assert active["sales"]["name"] == "Harbor" and active["sales"]["dept"] == "sales"
    assert active["command"]["boss"] is None and all(a["boss"] == "Atlas" for k, a in active.items() if k != "command")
    assert all(a["rank"] is None for a in out["active"])  # the old chain of command is gone

    build = active["build"]
    assert build["absorbed"] == groups["build"]["n"] - 1
    assert build["abil"]["web"] is True and build["abil"]["code"] is True  # every ability anyone in the area had
    assert len(build["skills"]) <= 5 and "x-unknown" not in build["skills"]
    assert build["wallet"] == 100 + 100 + 10 * (groups["build"]["n"] - 2)  # Kepler and Orion start at 100 each
    assert build["cap"] == 60  # 23 workers x 3 jobs, at most 60; the auto-made overseer and manager had no limit and don't count
    assert active["growth"]["cap"] == 0  # a worker the owner left unlimited keeps the area unlimited
    assert active["growth"]["perks"] == {"themepack": True}

    notes = build["notes"]
    assert sum("short emails" in n for n in notes) == 1  # a note everyone had is kept once
    assert not any(n.endswith("ok") for n in notes)  # scraps are dropped
    assert any(n.startswith("[from ") for n in notes) and len(notes) <= 150

    assert out["t1"]["agentId"] == "atlas" and out["s1"]["agentId"] == "a35"  # waiting work follows its area
    assert out["support"] == "build" and out["card"] is True
    assert out["leadFor"] == ["growth", "money", "command"]  # rebuilding: new hires report to the area's super agent

    u = out["undo"]
    assert u["back"] == 115 and u["active"] == 120  # 115 back, the fresh hire retired again
    assert "superCrew" not in u["atlas"] or u["atlas"]["superCrew"] is None
    assert u["atlasNotes"] == 3 and u["t1"]["agentId"] == "a39" and u["s1"]["agentId"] == "a45"
    assert len(u["hiredRetired"]) == 1


@pytest.mark.skipif(not shutil.which("node"), reason="node is not installed")
def test_undo_still_finds_everyone_if_the_page_closed_mid_cut(tmp_path):
    u = _run(tmp_path, "lost")["undo"]
    assert u["back"] == 115 and u["active"] == 120  # found by the cut's tag on each retired agent


@pytest.mark.skipif(not shutil.which("node"), reason="node is not installed")
def test_a_team_reset_starts_with_six_fully_powered_agents(tmp_path):
    out = _run(tmp_path, "ateam")
    team = {a["superCrew"]: a for a in out["team"]}
    assert out["n"] == 6 and set(team) == {"command", "research", "build", "growth", "sales", "money"}
    assert [a["name"] for a in out["team"] if a["tier"] == "apex"] == ["Atlas"]  # only Atlas is the CEO
    assert all(a["tier"] == "pro" for a in out["team"] if a["name"] != "Atlas")
    assert team["command"]["boss"] is None and all(a["boss"] == "Atlas" for k, a in team.items() if k != "command")
    for a in out["team"]:
        c = a["custom"]
        assert a["wallet"] == 2000 and c["ops"]["cap"] == 20 and c["effort"] == "high" and len(c["skills"]) == 5
        assert c["abilities"]["web"] and c["abilities"]["code"] and "trading" not in c["abilities"] and "voice" not in c["abilities"]
        assert a["perks"]["priority"]["n"] == 10 and "home" in a["perks"] and "A team" in c["role"]
    assert team["command"]["custom"]["brain"] == "complex" and "brain" not in team["build"]["custom"]
    assert out["on"] and not out["cut"]  # a fresh A team has no old crew to bring back
    assert "Bring back the old crew" not in out["card"] and "Start over with the A team" in out["card"]
    assert out["lead"] == "Muse"  # more hires report to the right super agent


def test_start_over_offers_the_a_team_first():
    assert 'name="cxf-fresh" value="ateam"' in PAGE and "await CX.super.installATeam()" in PAGE
    assert '"schedules", "settings", "supercrew", "foreman"]' in PAGE  # a reset also clears old cut snapshots (and backups keep them)
    assert "wipeAll, startOverPick, tour" in PAGE
