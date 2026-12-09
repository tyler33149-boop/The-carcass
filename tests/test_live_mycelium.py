"""The Mycelium layer and the Live view (live/src/89-mycelium.js, inlined into live/carcass-live.html)."""
import json
import pathlib
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGE = ROOT / "live" / "carcass-live.html"
MYC = ROOT / "live" / "src" / "89-mycelium.js"
NODE = shutil.which("node")
NOW = 1_800_000_000_000
H = 3_600_000


def run(expr: str):
    js = ("globalThis.window = {}; globalThis.document = { readyState: 'loading', addEventListener() {} };\n"
          + "(function () {\n" + MYC.read_text() + "\n})();" + f"\nconst CX = window.CX, NOW = {NOW}, H = {H};\nprocess.stdout.write(JSON.stringify({expr}));")
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


needs_node = pytest.mark.skipif(NODE is None, reason="needs node")


@needs_node
def test_tool_calls_become_present_tense_narration_with_a_screen():
    out = run("""[CX.myc.say("web_search", { query: "etsy wall art prices" }), CX.myc.say("web_fetch", { url: "https://www.etsy.com/c/art" }),
                  CX.myc.say("save_file", { name: "pricing.md", content: "# Prices\\nA4 print: $18" }), CX.myc.say("delegate_task", { agent_name: "Nova", brief: "Write hooks" }),
                  CX.myc.say("make_deck", { name: "pitch.pptx" }), CX.myc.say("some_new_tool", {})]""")
    assert out[0]["say"] == "Searching “etsy wall art prices”" and out[0]["app"] == "browser"
    assert out[1]["say"] == "Reading etsy.com" and out[1]["target"] == "https://www.etsy.com/c/art"
    assert out[2]["say"] == "Writing pricing.md" and out[2]["app"] == "editor" and "A4 print" in out[2]["body"]
    assert out[3]["say"] == "Handing a job to Nova" and out[3]["app"] == "chat"
    assert out[4]["say"].startswith("Making a deck") and out[4]["app"] == "office"
    assert out[5]["say"] == "Using some new tool"


@needs_node
def test_owner_steps_are_recognised_and_ordinary_work_is_not():
    out = run("""["Publish the listing on Shopify", "Set the price to $18 and go live", "Connect the Etsy account", "Buy ads for the launch",
                  "Email customers the new pack", "Research what similar prints cost", "Write three listing drafts", "Turn pricing.md into a sheet"].map(CX.myc.needsOwner)""")
    assert out == [True, True, True, True, True, False, False, False]


@needs_node
def test_context_shows_teammates_trails_and_handoffs_that_fit():
    out = run("""CX.myc.context({ now: NOW, me: { id: "a1", name: "Nova", dept: "marketing" },
        task: { prompt: "Brief from Lyra: write listing copy for the harbour art print" },
        names: { a1: { name: "Nova", dept: "marketing" }, a2: { name: "Orion", dept: "research" }, a3: { name: "Lyra", dept: "marketing" } },
        tasks: [{ agentId: "a2", agent: "Orion", status: "running", prompt: "Brief from Atlas: price research for art prints" }, { agentId: "a1", status: "running", prompt: "mine" }],
        myc: [
          { kind: "trail", agentId: "a2", agent: "Orion", dept: "research", goal: "art print prices", did: "Saved print-prices.md with 12 harbour art print prices", files: ["print-prices.md"], next: "Write listing copy", createdAt: NOW - H },
          { kind: "trail", agentId: "a2", agent: "Orion", dept: "research", goal: "unrelated", did: "Checked the weather station", files: [], createdAt: NOW - H },
          { id: "sp1", kind: "spore", status: "open", from: "Lyra", fromId: "a3", to: "", dept: "marketing", goal: "Harbour print listing copy", next: "Write the listing copy for the harbour art print", createdAt: NOW - H },
          { id: "sp2", kind: "spore", status: "open", from: "Lyra", fromId: "a3", to: "Orion", dept: "research", goal: "Other", next: "Other", createdAt: NOW - H },
          { id: "sp3", kind: "spore", status: "taken", from: "Lyra", fromId: "a3", goal: "x", next: "y", createdAt: NOW - H },
          { id: "sp4", kind: "spore", status: "open", from: "Lyra", fromId: "a3", dept: "marketing", goal: "Harbour art print on sale", next: "Publish the harbour art print listing", needsOwner: true, createdAt: NOW - H } ] })""")
    assert "Orion: price research for art prints" in out          # who is doing what right now
    assert "print-prices.md" in out and "weather" not in out        # only trails that fit this job
    assert "[sp1]" in out and "[sp2]" not in out and "[sp3]" not in out   # open, and for me or my department
    assert "[sp4]" in out and "needs the owner's OK first" in out   # owner steps are flagged, never hidden
    assert "leave a handoff" in out


@needs_node
def test_router_picks_a_free_teammate_and_never_routes_owner_steps():
    out = run("""(() => { const crew = [
        { id: "l", name: "Lyra", dept: "marketing", lead: true }, { id: "n", name: "Nova", dept: "marketing", lead: false, busy: true },
        { id: "s", name: "Spark", dept: "marketing", lead: false }, { id: "o", name: "Orion", dept: "research", lead: true, queued: true },
        { id: "z", name: "Zed", dept: "marketing", lead: false, away: true } ];
      const sp = x => ({ status: "open", fromId: "l", tries: 0, ...x });
      return [CX.myc.pickFor(sp({ dept: "marketing" }), crew), CX.myc.pickFor(sp({ to: "Orion" }), crew), CX.myc.pickFor(sp({ to: "spark" }), crew),
              CX.myc.pickFor(sp({ dept: "marketing", needsOwner: true }), crew), CX.myc.pickFor(sp({ dept: "marketing", tries: 2 }), crew),
              CX.myc.pickFor(sp({ dept: "finance" }), crew), CX.myc.pickFor(sp({ status: "taken" }), crew)]; })()""")
    # a free worker before a lead; a named agent only when free; owner steps, used-up and taken handoffs never route
    assert out == ["s", None, "s", None, None, None, None]


@needs_node
def test_tree_puts_the_ceo_on_top_and_each_lead_over_its_team():
    out = run("""(() => { const r = CX.myc.tree([
        { id: "atlas", name: "Atlas", apex: true }, { id: "lyra", name: "Lyra", bossId: "atlas" }, { id: "nova", name: "Nova", bossId: "lyra" },
        { id: "spark", name: "Spark", bossId: "nova" }, { id: "orion", name: "Orion", bossId: "atlas" }, { id: "lost", name: "Lost", bossId: "gone" } ]);
      return { top: r.top.id, groups: r.groups.map(g => [g.lead ? g.lead.id : null, g.members.map(m => m.id)]) }; })()""")
    assert out["top"] == "atlas"
    assert out["groups"] == [["lyra", ["nova", "spark"]], ["orion", []], [None, ["lost"]]]


@needs_node
def test_live_prefers_the_newest_of_this_page_and_the_shared_record():
    out = run("""[CX.myc.live({ say: "Writing a.md", app: "editor", at: NOW }, { say: "Old", app: "browser", at: NOW - 5000 }, { prompt: "Brief from Atlas: do it", brain: "quick" }, NOW),
                  CX.myc.live(null, { say: "Reading etsy.com", app: "browser", at: NOW }, null, NOW), CX.myc.live(null, null, null, NOW)]""")
    assert out[0]["say"] == "Writing a.md" and out[0]["task"] == "do it" and out[0]["brain"] == "quick"
    assert out[1]["say"] == "Reading etsy.com" and out[1]["app"] == "browser"
    assert out[2] is None


def test_page_wires_the_mycelium_into_every_run_and_the_runner():
    page = PAGE.read_text()
    assert '<section id="live" hidden></section>' in page and 'data-tab="live"' in page
    assert 'sub(db.collection("mycelium").orderBy("createdAt", "desc").limit(80), "myc");' in page
    assert "window.CX?.myc?.start?.(agent, t)" in page and "window.CX?.myc?.finish?.(agent, t, status, result, [...made])" in page
    assert "window.CX?.myc?.doing?.(agent, tl.name, args || {})" in page and "window.CX?.myc?.saw?.(agent, tl.name, args || {}, out)" in page
    assert "window.CX?.myc?.promptFor?.(agent, t)" in page and "window.CX?.myc?.tools?.(agent, t, logStep)" in page
    # open handoffs are offered before Atlas plans new work, and pick-ups still pass the work log (no repeat-free source)
    route, nudge = page.index("window.CX?.myc?.route?.()"), page.index("if (await nudgeAtlas()) continue;")
    assert route < nudge
    rf = page[page.index("const REPEAT_FREE = "):].split("\n", 1)[0]
    assert "myc" not in rf
    assert '"delegate_task", "mycelium"' in page
    assert '["live", "Live"]' in page


def test_router_checks_the_work_log_before_queueing():
    src = MYC.read_text()
    route = src[src.index("M.route = async function route()"):src.index("/* ================= the Live view")]
    assert "doneBefore(" in route and "sameInFlight(" in route and route.index("doneBefore(") < route.index("addTask(")
    assert "needsOwner" in route and 'status: "dropped"' in route
