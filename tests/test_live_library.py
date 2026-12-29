"""v52 The Library desk (live/src/82-library.js): it teaches how to do things and lends tools."""
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

LIVE = Path(__file__).resolve().parent.parent / "live"
SRC = (LIVE / "src" / "82-library.js").read_text(encoding="utf-8")
PAGE = (LIVE / "carcass-live.html").read_text(encoding="utf-8")


def test_module_follows_the_contract():
    assert "</script" not in SRC.lower() and "<!--" not in SRC
    assert not re.search(r"https?://", SRC)
    assert "window.CX = window.CX || {}" in SRC and "CX.library" in SRC


def test_page_hooks():
    assert "CX.library = CX.library || {}" in PAGE  # inlined by tools/build_live.py
    assert 'enum: ["list", "read", "howto", "tools", "borrow", "return", "request"]' in PAGE
    assert "window.CX.library.act(agent, { action, filter, id, question, tool, why }, { offered: offered.map(x => x.name), inRun: tools.map(x => x.name), logStep })" in PAGE
    assert "window.CX?.library?.note?.(agent, (lean ? lean.tools(offered, t, deptOf(agent)) : offered).map(x => x.name), tools.map(x => x.name))" in PAGE
    assert "window.CX?.library?.must?.(agent, offered, t?.prompt)" in PAGE
    # the Library break and a wander to the Library send them to the desk
    assert "1. skills action tools: see what's in your bag" in PAGE
    assert "AT THE LIBRARY DESK (the skills tool)" in PAGE


def test_skills_tool_description_stays_under_1kb():
    i = PAGE.index('{ name: "skills", description: `')
    desc = PAGE[i + 33:PAGE.index("`,", i)]
    assert len(desc.encode()) < 900  # Claude refuses a run if any tool description is over 1 KB (the count is filled in)


HARNESS = r"""
const store = new Map();
global.window = global;
global.db = { doc: path => ({ async update(v) { store.set(path, { ...(store.get(path) || {}), ...JSON.parse(JSON.stringify(v)) }); } }) };
global.now = () => 1000; const posts = []; global.post = async (a, b) => posts.push(a + ": " + b);
global.LIB_SKILLS = { "chart-making": { n: "Chart Making", c: "Research", d: "Turn numbers into a clear chart", t: "1. Pick one message. 2. Use a bar chart for comparisons.", r: [] },
  "email-sequences": { n: "Email Sequences", c: "Marketing", d: "Write a welcome sequence", t: "Three emails, one idea each.", r: [] } };
global.ABILITIES = { memory: { label: "Memory", tools: ["save_memory", "read_memory"] }, charts: { label: "Charts", tools: ["make_chart"] }, trading: { label: "Trading", tools: ["paper_trade"] } };
global.TOOL_ABILITY = { save_memory: "memory", read_memory: "memory", make_chart: "charts", paper_trade: "trading" };
global.abilityOn = (a, k) => k !== "trading";
global.kbSearch = q => /chart/.test(q) ? [{ q: "How to: charts", a: "Label the axes." }] : [];
global.kbLine = h => "- " + h.q + ": " + h.a;
const vega = { id: "vega", name: "Vega" };
global.S = { agents: [vega] };
require(process.argv[2]);
const L = CX.library;
const ctx = { offered: ["report_to_owner", "skills", "save_file", "save_memory", "read_memory", "make_chart", "save_knowledge"], inRun: ["report_to_owner", "skills", "save_file"], logStep() {} };
(async () => {
  const out = {};
  out.howto = await L.act(vega, { action: "howto", question: "how do I make a chart of sales" }, ctx);
  out.howtoNone = await L.act(vega, { action: "howto", question: "juggle flaming torches" }, ctx);
  out.tools = await L.act(vega, { action: "tools" }, ctx);
  out.borrow = await L.act(vega, { action: "borrow", tool: "save_memory" }, ctx);
  out.stored = store.get("agents/vega");
  out.card = L.cardOf(vega);
  out.again = await L.act(vega, { action: "borrow", tool: "save_memory" }, ctx);
  out.offErr = await L.act(vega, { action: "borrow", tool: "paper_trade" }, ctx).then(() => "", e => e.message);
  out.unknownErr = await L.act(vega, { action: "borrow", tool: "teleport" }, ctx).then(() => "", e => e.message);
  for (const t of ["read_memory", "make_chart", "save_knowledge", "save_file", "skills"]) { try { await L.act(vega, { action: "borrow", tool: t }, ctx); } catch (e) { out.lastErr = e.message; } }
  out.full = await L.act(vega, { action: "borrow", tool: "report_to_owner" }, ctx).then(() => "", e => e.message);
  out.ret = await L.act(vega, { action: "return", tool: "skills" }, ctx);
  out.cardAfter = L.cardOf(vega);
  out.note = L.note(vega, ctx.offered, ctx.inRun);
  out.noteNone = L.note(vega, ["a"], ["a"]);
  out.must = L.must(vega, ctx.offered.map(name => ({ name })), "Save it with save_knowledge, then report_to_owner.");
  out.posts = posts;
  console.log(JSON.stringify(out));
})().catch(e => console.log(JSON.stringify({ error: String(e && e.stack || e) })));
"""


@pytest.fixture(scope="module")
def run(tmp_path_factory):
    if not shutil.which("node"):
        pytest.skip("node is not installed")
    d = tmp_path_factory.mktemp("lib")
    (d / "h.js").write_text(HARNESS, encoding="utf-8")
    p = subprocess.run(["node", str(d / "h.js"), str(LIVE / "src" / "82-library.js")], capture_output=True, text=True, timeout=60)
    out = json.loads(p.stdout.strip().splitlines()[-1])
    assert "error" not in out, out.get("error")
    return out


def test_howto_teaches_from_skills_the_crew_and_the_tools(run):
    h = run["howto"]
    assert "Chart Making [chart-making]" in h and "bar chart" in h
    assert "How to: charts: Label the axes." in h
    assert "make_chart: yours, but left out of this run: borrow it" in h
    assert "Email Sequences" not in h
    assert "has nothing on" in run["howtoNone"]


def test_tools_shows_the_bag_what_was_left_out_and_what_is_off(run):
    t = run["tools"]
    assert "IN YOUR BAG THIS RUN (3): report_to_owner, skills, save_file." in t
    assert "LEFT OUT OF THIS RUN" in t and "save_memory, read_memory, make_chart, save_knowledge" in t
    assert "trading (Trading: paper_trade)" in t and "request_ability" in t


def test_borrowing_puts_a_tool_on_the_card(run):
    assert run["borrow"].startswith("Borrowed save_memory.")
    assert run["stored"]["libraryCard"]["tools"] == ["save_memory"] and run["card"] == ["save_memory"]
    assert "already on your library card" in run["again"]
    assert 'ask the owner with request_ability (ability "trading")' in run["offErr"].lower()
    assert "no tool called teleport" in run["unknownErr"]
    assert "Card is full" in run["full"] or "card is full" in run["full"]
    assert run["cardAfter"] == ["save_memory", "read_memory", "make_chart", "save_knowledge", "save_file"]
    assert any("Borrowed save_memory from the Library" in p for p in run["posts"])


def test_runs_keep_named_tools_then_the_card_then_the_desk(run):
    assert run["must"] == ["report_to_owner", "save_knowledge", "save_memory", "read_memory", "make_chart", "save_file", "skills"]
    assert "LEFT OUT OF THIS RUN (one call can carry only 3 tools)" in run["note"] and "skills action borrow" in run["note"]
    assert run["noteNone"] == ""


# v53: asking the Library for a tool the agent doesn't have
def _req(expr):
    import json as _j, subprocess as _sp, shutil as _sh, pathlib as _pl
    src = (_pl.Path(__file__).resolve().parent.parent / "live" / "src" / "82-library.js").read_text()
    js = ("globalThis.window = {}; const TOOL_ABILITY = {make_voiceover: 'voice', web_fetch: 'web'};"
          "const ABILITIES = {voice: {label: 'Voiceovers', tools: ['make_voiceover']}, web: {label: 'Web lookup', tools: ['web_fetch']}};"
          "const abilityOn = (a, k) => (a.on || []).includes(k);\n" + src + f"\nconst LIB = window.CX.library; process.stdout.write(JSON.stringify({expr}));")
    return _j.loads(_sp.run([_sh.which("node"), "-e", js], capture_output=True, text=True, check=True).stdout)


def test_request_needs_a_reason():
    assert "error" in _req('LIB.reqKind({name: "Muse"}, "Etsy API", "need")')


def test_request_for_a_new_outside_tool_goes_as_other():
    k = _req('LIB.reqKind({name: "Harbor"}, "Etsy API", "list the Valentine set and read shop stats")')
    assert k["ability"] == "other" and k["tool"] == "Etsy API"


def test_request_for_a_tool_behind_an_off_ability_names_the_ability():
    assert _req('LIB.reqKind({name: "Muse", on: []}, "make_voiceover", "narrate the product video")')["ability"] == "voice"


def test_no_request_when_the_agent_already_has_it_or_asked_this_week():
    assert "have" in _req('LIB.reqKind({name: "Vega"}, "web_fetch", "read a page in full", {inRun: ["web_fetch"]})')
    assert "borrow" in _req('LIB.reqKind({name: "Vega", on: ["web"]}, "web_fetch", "read a page in full")')["have"]
    asked = '{name: "Harbor", libraryRequests: [{tool: "Etsy API", at: 1000, to: "Wrench"}]}'
    assert "already asked" in _req(f'LIB.reqKind({asked}, "etsy api", "list the Valentine set", {{}}, 2000)')["have"]
