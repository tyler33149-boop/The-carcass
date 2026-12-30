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


def run_async(expr: str):
    js = ("globalThis.window = {}; globalThis.document = { readyState: 'loading', addEventListener() {} }; globalThis.performance = { now: () => Date.now() };\n"
          + "(function () {\n" + MYC.read_text() + "\n})();" + f"\nconst CX = window.CX, NOW = {NOW}, H = {H};\n({expr}).then(v => process.stdout.write(JSON.stringify(v)));")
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


@needs_node
def test_checker_is_a_tester_in_the_makers_department_first():
    out = run("""(() => { const crew = [
        { id: "m", name: "Forge", dept: "product", listing: "writer" }, { id: "g", name: "Gauge", dept: "product", listing: "checker" },
        { id: "e", name: "Echo", dept: "marketing", listing: "checker" }, { id: "l", name: "Lyra", dept: "marketing", listing: "scribe", lead: true },
        { id: "f", name: "Floater", dept: "command", listing: "checker", support: true } ];
      return [CX.myc.pickChecker({ id: "m", dept: "product" }, crew), CX.myc.pickChecker({ id: "x", dept: "marketing" }, crew),
              CX.myc.pickChecker({ id: "m", dept: "product" }, crew.map(a => a.id === "g" ? { ...a, away: true } : a)),
              CX.myc.pickChecker({ id: "g", dept: "product" }, crew), CX.myc.pickChecker({ id: "q", dept: "research" }, [crew[0], crew[3]])]; })()""")
    assert out == ["g", "e", "e", "e", None]


@needs_node
def test_only_finished_jobs_with_files_get_checked_and_never_in_a_loop():
    out = run("""(() => { const t = { agentId: "m", source: "agent:Atlas" }, W = (x, st, f, u, q, on) => CX.myc.qaWanted(x, st, f, u, q || [], NOW, on);
      const ten = Array.from({ length: 10 }, (_, i) => ({ makerId: "z" + i, status: "passed", files: [], createdAt: NOW - H }));
      return [W(t, "done", ["guide.md"]), W(t, "error", ["guide.md"]), W(t, "done", []), W(t, "done", ["guide.md"], true), W(t, "done", ["logo.png"]),
              W({ ...t, source: "qa:Forge" }, "done", ["a.md"]), W({ ...t, source: "qa-fix:Gauge" }, "done", ["a.md"]), W(t, "done", ["a.md"], false, ten),
              W(t, "done", ["a.md"], false, [{ makerId: "m", status: "fixing", files: ["a.md"], createdAt: NOW - H }]), W(t, "done", ["a.md"], false, [], false)]; })()""")
    assert out == [True, False, False, False, False, False, False, False, False, False]


@needs_node
def test_each_round_reads_as_a_different_job_to_the_work_log():
    out = run("""[1, 2, 3].map(r => CX.myc.qaPrompt({ maker: "Forge", round: r, brief: "Write the guide", files: ["guide.html"], fixes: "1. Fix the price" }))""")
    assert "round 1/3" in out[0] and "round 2/3" in out[1] and "round 3/3" in out[2]
    assert "Last round you asked" not in out[0] and "1. Fix the price" in out[1]
    assert all("test_page" in p and "mycelium action verdict" in p for p in out)


@needs_node
def test_quality_rounds_send_fixes_back_then_check_again_then_pass():
    out = run_async("""(async () => {
      const docs = {}, tasks = []; let n = 0;
      const ref = id => ({ get: async () => ({ exists: !!docs[id], id, data: () => docs[id] }), update: async p => { docs[id] = { ...docs[id], ...p }; }, set: async p => { docs[id] = p; } });
      globalThis.db = { doc: path => { const [c, id] = path.split("/"); return c === "tasks" ? { update: async p => { Object.assign(tasks.find(t => t.id === id), p); } } : ref(id); },
        collection: () => ({ add: async d => { const id = "q" + (++n); docs[id] = d; return { id }; } }) };
      globalThis.S = { agents: [{ id: "m", name: "Forge", listing: "writer" }, { id: "g", name: "Gauge", listing: "checker" }], tasks, myc: [], mycCfg: {}, running: {} };
      globalThis.deptOf = () => "product"; globalThis.unavailable = () => ""; globalThis.isLead = () => false; globalThis.post = async () => {};
      globalThis.needsFollowUp = () => false; globalThis.addTask = async (a, p, src) => { const id = "t" + tasks.length; tasks.push({ id, agentId: a.id, agent: a.name, prompt: p, source: src }); return id; };
      const M = CX.myc, forge = S.agents[0], gauge = S.agents[1];
      await M.finish(forge, { id: "job", agentId: "m", source: "agent:Atlas", prompt: "Brief from Atlas: write guide.html" }, "done", "Saved it.", ["guide.html"]);
      const qa = Object.keys(docs).find(k => docs[k].kind === "qa"), check1 = tasks[0];
      const r1 = await M.qaVerdict(gauge, check1, false, "1. Price says $0; use $18.");
      const fix = tasks[1];
      S.myc = Object.entries(docs).map(([id, d]) => ({ id, ...d }));
      await M.finish(forge, fix, "done", "Fixed.", ["guide.html"]);
      const check2 = tasks[2];
      const r2 = await M.qaVerdict(gauge, check2, true, "", "Looks right");
      const again = await M.qaVerdict(gauge, check2, true);
      return { sources: tasks.map(t => t.source), rounds: [check1.prompt.includes("round 1/3"), check2.prompt.includes("round 2/3")], fixHas: fix.prompt.includes("$18"),
        status: docs[qa].status, round: docs[qa].round, r1, r2, again, flash: M.flash.text, qaIds: tasks.every(t => t.qaId === qa) };
    })()""")
    assert out["sources"] == ["qa:Forge", "qa-fix:Gauge", "qa:Forge"]
    assert out["rounds"] == [True, True] and out["fixHas"] and out["qaIds"]
    assert out["status"] == "passed" and out["round"] == 2 and out["flash"] == "All checks passed"
    assert "round 2/3" in out["r1"] and "already has a verdict" in out["again"]


@needs_node
def test_a_document_gets_one_check_and_a_page_three():
    out = run("""[CX.myc.roundsFor(["plan.md", "prices.csv"]), CX.myc.roundsFor(["plan.md", "game.html"]), CX.myc.qaPrompt({ maker: "Forge", round: 1, brief: "x", files: ["guide.md"] }).includes("round 1/1")]""")
    assert out == [1, 3, True]


@needs_node
def test_work_in_progress_card_counts_ready_files():
    out = run("""CX.myc.board(
        [{ status: "running", agent: "Forge", prompt: "Brief from Atlas: write the FAQ", createdAt: NOW }, { status: "queued", agent: "Echo", prompt: "check", createdAt: NOW }, { status: "done", prompt: "old" }],
        [{ name: "guide.md", agent: "Forge", createdAt: NOW - H }, { name: "Prices.csv", agent: "Orion", createdAt: NOW - 2 * H }, { name: "old.md", createdAt: NOW - 30 * H }],
        [{ files: ["prices.csv"], status: "passed", round: 2, updatedAt: NOW }], NOW)""")
    assert out["total"] == 4 and out["ready"] == 2
    assert [(i["name"], i["state"]) for i in out["items"]] == [("write the FAQ", "working"), ("check", "queued"), ("guide.md", "ready"), ("Prices.csv", "checked")]


@needs_node
def test_rpg_classes_levels_and_pixel_portraits():
    out = run("""(() => { const M = CX.myc;
      const classes = [M.classOf({ apex: true, dept: "command" }), M.classOf({ support: "floater", dept: "command" }), M.classOf({ support: "toolsmith" }),
        M.classOf({ listing: "checker", dept: "product" }), M.classOf({ dept: "research" }), M.classOf({ dept: "marketing" }), M.classOf({ dept: "finance" }),
        M.classOf({ dept: "product" }), M.classOf({ dept: "command" }), M.classOf({ dept: "game-design" }), M.classOf({ dept: "operations" }), M.classOf({ dept: "" }), M.classOf(null)];
      const other = [M.classOf({ dept: "zzqx" }), M.classOf({ dept: "zzqx" })];
      const levels = [0, 1, 3, 4, 9, 10].map(M.level);
      const rows = [...M.SPRITES.BUST, ...Object.values(M.SPRITES.HATS).flatMap(h => Object.values(h))];
      const a = M.sprite("Knight", "#ff7a1a", "Atlas"), b = M.sprite("Knight", "#ff7a1a", "Atlas"), bad = M.sprite("Bard", "red;}<x", "Nova");
      return { classes, other, levels, widths: [...new Set(rows.map(r => r.length))], same: a === b, svg: a.startsWith("<svg") && a.includes("crispEdges") && a.includes("#ff7a1a"),
        safe: !bad.includes("<x") && bad.includes("#7aa7ff"), rects: (a.match(/<rect/g) || []).length }; })()""")
    assert out["classes"] == ["Guild Master", "Cleric", "Tinker", "Paladin", "Ranger", "Bard", "Merchant", "Artificer", "Knight", "Bard", "Knight", "Adventurer", "Adventurer"]
    assert out["other"][0] == out["other"][1] and out["other"][0] in ["Knight", "Ranger", "Artificer", "Bard", "Merchant"]
    # the city's formula: 1 + floor(sqrt(jobs)), with progress to the next level
    assert [l["lvl"] for l in out["levels"]] == [1, 2, 2, 3, 4, 4]
    assert out["levels"][0] == {"lvl": 1, "pct": 0, "toNext": 1} and out["levels"][5]["toNext"] == 6
    assert out["widths"] == [12] and out["same"] and out["svg"] and out["safe"]
    assert 20 < out["rects"] < 120   # runs of one colour are merged into one rect


def test_live_keeps_the_portraits_and_speaks_plainly():
    page = PAGE.read_text()
    for bit in ['id="lvDlg"', "Passed along", "What the crew is doing", "M.sprite(c.cls"]:
        assert bit in page, bit
    for gone in ("Quest log", "Guild hall", "Level up!", "on a quest"):
        assert gone not in page, gone
