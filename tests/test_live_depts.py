"""Department starter kits and Relay (live/src/91-depts.js), plus the v56 fixes around them: quality checks stay in
the maker's team (89-mycelium.js pickChecker) and the Foreman gives new hires a grace period (90-boss.js)."""
import json
import pathlib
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


def run(expr: str, module: str = "91-depts.js"):
    js = ("globalThis.window = globalThis; globalThis.document = { readyState: 'loading', addEventListener() {} };\n"
          "globalThis.setTimeout = () => 0; globalThis.setInterval = () => 0;\n"
          + "(function () {\n" + (SRC / module).read_text() + "\n})();" + f"\nconst NOW = {NOW}, H = {H};\n"
          + "Promise.resolve((async () => {\n" + expr + "\n})()).then(v => { process.stdout.write(JSON.stringify(v)); process.exit(0); });")
    r = subprocess.run([NODE, "-e", js], capture_output=True, text=True, timeout=20)
    assert r.returncode == 0, r.stderr[-1500:]
    return json.loads(r.stdout)


@needs_node
def test_every_new_department_gets_a_charter_with_real_builds_and_its_references():
    out = run("""const D = CX.depts;
      const game = D.kitFor("gameplay", "Gameplay Code", "game code", "game"), eng = D.kitFor("backend", "Backend", "APIs", "eng");
      const other = D.kitFor("podcast", "Podcast", "episode plans, outlines, show notes", "creative");
      const team = [{ name: "Halo", title: "Gameplay Programmer", lead: true }, { name: "Iris", title: "Game Tester" }];
      return { g: D.charter(game, team, "Forge"), e: D.charter(eng, [], null), o: D.charter(other, [], null), og: other.builds.length,
               sec: D.securityFile(), file: D.fileFor("game_art") };""")
    g = out["g"]
    assert "# Gameplay Code: charter" in g and "Halo (Gameplay Programmer, lead), Iris (Game Tester)" in g and "reports to Forge" in g
    assert g.count("- [ ] ") == 3 and "gear_demo_scene.gd" in g
    assert "github.com/jrouwe/JoltPhysics" in g and "github.com/Zylann/godot_voxel" in g and "licence" in g
    assert "security-checklist.md" in out["e"] and "JoltPhysics" not in out["e"]
    assert "## Backlog" in out["o"] and out["og"] == 2 and "Podcast" in out["o"]          # departments without a written kit still get one
    assert out["sec"].count("**") == 40 and "security_invoker" in out["sec"] and "NFKC" in out["sec"]
    assert out["file"] == "game-art-charter.md"


@needs_node
def test_the_lead_works_the_first_unticked_backlog_line_instead_of_idling():
    out = run("""const D = CX.depts, k = D.kitFor("frontend", "Frontend", "web pages", "eng");
      const c = D.charter(k, [], null), ticked = c.replace("- [ ] gear-pack-demo.html", "- [x] gear-pack-demo.html");
      const done = c.split("- [ ] ").join("- [x] ");
      return { first: D.nextBuild(c), second: D.nextBuild(ticked), none: D.nextBuild(done), order: D.order(k, "frontend-charter.md", D.nextBuild(ticked)),
               role: D.roleFor("You build fast web pages.", k, true, "Forge", "frontend-charter.md") };""")
    assert out["first"].startswith("gear-pack-demo.html")
    assert out["second"].startswith("products-hub.html")
    assert out["none"] == ""
    o = out["order"]
    assert "read_file frontend-charter.md" in o and "products-hub.html" in o and "edit_file" in o and "report_to_owner" in o
    assert "nothing" not in o.lower()                                                    # no "if nothing is open, stop"
    assert out["role"].startswith("You build fast web pages.") and "as its lead" in out["role"] and "frontend-charter.md" in out["role"]


@needs_node
def test_relay_gets_finished_work_with_a_next_step_in_batches():
    out = run("""const D = CX.depts;
      const t = (id, who, h, result, source) => ({ id, agentId: who.toLowerCase(), agent: who, status: "done", prompt: "job " + id, result, source: source || "factory", finishedAt: NOW - h * H });
      const tasks = [t("a", "Rook", 0.5, "Built it.\\n\\nNext: Sable tests the page."), t("b", "Quill", 0.4, "Nothing to do."), t("c", "Halo", 0.3, "Saved x.gd\\n**Next:** the owner runs it in Godot."),
        t("d", "Orion", 0.2, "Passed.\\nNext: ship it.", "qa:Muse"), t("e", "Relay", 0.1, "Handed out.\\nNext: more.", "relay"), t("f", "Ember", 3, "Old.\\nNext: x"), t("a", "Rook", 0.5, "Built it.\\n\\nNext: Sable tests the page.")];
      const p = D.relayPending(tasks, "relay", NOW - 2 * H);
      return { ids: p.map(x => x.id), dueTwo: D.relayDue(p, NOW - 0.5 * H + 60e3), dueOld: D.relayDue(p, NOW - 0.5 * H + 20 * 60e3), dueNone: D.relayDue([], NOW),
               prompt: D.relayPrompt(D.RELAY_ORDER, p, x => x.agent === "Rook" ? "Frontend" : ""), next: D.nextOf("a\\n**Next:** do b") };""")
    assert out["ids"] == ["a", "c"]                 # no "Next:", quality checks, Relay itself and old jobs are left out
    assert out["dueTwo"] is False and out["dueOld"] is True and out["dueNone"] is False
    p = out["prompt"]
    assert "Rook (Frontend)" in p and "Sable tests the page." in p and "the owner runs it in Godot." in p
    assert "GOAL" in p and "DONE WHEN" in p and "Waiting on the owner" in p and "delegate_task" in p
    assert out["next"] == "do b"


@needs_node
def test_quality_checks_stay_in_the_makers_team():
    out = run("""const M = CX.myc;
      const crew = [{ id: "atlas", dept: "command", group: "core", listing: "business-architect", lead: true },
        { id: "orion", dept: "product_mgmt", group: "insight", listing: "checker", load: 3 },
        { id: "cipher", dept: "mobile", group: "eng", listing: "qa-engineer" }, { id: "sable", dept: "frontend", group: "eng", listing: "qa-engineer" },
        { id: "pixel", dept: "backend", group: "eng", listing: "code-reviewer" }, { id: "iris", dept: "gameplay", group: "game", listing: "game-tester" },
        { id: "byte", dept: "mobile", group: "eng", listing: "mobile-dev", lead: true }];
      const pick = (id, dept, group, c) => M.pickChecker({ id, dept, group }, c || crew);
      return [pick("atlas", "command", "core"), pick("muse", "marketing", "core"), pick("byte", "mobile", "eng"), pick("rook", "frontend", "eng"),
              pick("jett", "game_art", "game"), pick("quill", "backend", "eng"),
              pick("halo", "gameplay", "game", crew.map(a => a.id === "iris" ? { ...a, away: true } : a)),
              pick("x", "ops", "biz", [{ ...crew[2], load: 2 }, { ...crew[3], load: 0 }, { ...crew[2], id: "cipher2", load: 4 }])];""",
              module="89-mycelium.js")
    assert out[0] == "orion" and out[1] == "orion"   # the company Checker, not Mobile's QA engineer
    assert out[2] == "cipher" and out[3] == "sable" and out[5] == "pixel"
    assert out[4] == "iris"                          # same group (game studio)
    assert out[6] == "orion"
    assert out[7] == "sable"                         # nobody closer: the least busy tester


@needs_node
def test_the_foreman_leaves_new_hires_alone_while_they_settle_in():
    out = run("""const B = CX.boss;
      const job = (id, who, h) => ({ id, agentId: who.toLowerCase(), agent: who, status: "done", prompt: "check in " + id, source: "factory", startedAt: NOW - h * H - 60e3, finishedAt: NOW - h * H });
      const agents = [{ id: "byte", name: "Byte", department: "mobile", createdAt: NOW - 2 * H }, { id: "muse", name: "Muse", department: "marketing", createdAt: NOW - 100 * H }];
      const tasks = [job("1", "Byte", 0.2), job("2", "Byte", 0.4), job("3", "Byte", 0.6), job("4", "Muse", 0.2), job("5", "Muse", 0.4), job("6", "Muse", 0.6)]
        .map((t, i) => ({ ...t, prompt: "job " + i }));
      const d = { now: NOW, agents, tasks, files: [] };
      return B.verdicts(B.score(d), d).map(a => [a.name, a.type]);""", module="90-boss.js")
    assert out == [["Muse", "warn"]]


def test_the_page_carries_the_kits_relay_and_the_hook():
    page = PAGE.read_text()
    assert "/* 91-depts.js */" in page
    assert "window.CX?.depts?.orderFor?.(a)" in page            # the lead's standing order comes from the kit
    assert 'LISTINGS["relay"]' in page and 'relay: { name: "Relay", listing: "relay"' in page
    assert 'agent.support === "relay" ? ["team_status"' in page
    assert 'k === "relay" ||' in (SRC / "79-super.js").read_text()   # a super agent never stands in for Relay


@needs_node
def test_with_a_mission_departments_build_for_it_instead_of_the_starter_lines():
    out = run("""const D = CX.depts, k = D.kitFor("gameplay", "Gameplay Code", "game code", "game", "Make a coin game."), none = D.kitFor("gameplay", "Gameplay Code", "game code", "game", "");
      return { c: D.charter(k, [], null), n: D.charter(none, [], null) };""")
    for text in out.values():
        assert "Shopify" not in text and "XMR" not in text and "gear_demo_scene" not in text and "JoltPhysics" not in text
    assert "Make a coin game." in out["c"] and "hasn't set a mission yet" in out["n"]
