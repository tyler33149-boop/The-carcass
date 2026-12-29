"""Home and the menu (live/src/87-today.js, 60-ui-menu.js, inlined into live/carcass-live.html)."""
import json
import pathlib
import re
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGE = ROOT / "live" / "carcass-live.html"
TODAY = ROOT / "live" / "src" / "87-today.js"
MENU = ROOT / "live" / "src" / "60-ui-menu.js"
NODE = shutil.which("node")
NOW = 1_800_000_000_000
H = 3_600_000


def run(expr: str):
    js = ("globalThis.window = {}; globalThis.document = { readyState: 'loading', addEventListener() {} };\n"
          + "(function () {\n" + TODAY.read_text() + "\n})();" + f"\nconst CX = window.CX, NOW = {NOW}, H = {H};\nprocess.stdout.write(JSON.stringify({expr}));")
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


needs_node = pytest.mark.skipif(NODE is None, reason="needs node")


@needs_node
def test_waits_lists_pending_approvals_questions_and_orders_newest_first():
    out = run("""CX.today.waits({
        approvals: [{ id: "a1", kind: "budget", status: "pending", agent: "Nova", summary: "More jobs today", createdAt: NOW - 3 * H },
                    { id: "a2", kind: "listing", status: "pending", agent: "Lyra", summary: "List the harbour print", createdAt: NOW - H },
                    { id: "a3", kind: "tool", status: "approved", createdAt: NOW }, null],
        reports: [{ id: "r1", createdAt: NOW - 2 * H }],
        orders: [{ id: "o1", status: "awaiting_owner", side: "buy", symbol: "SPY", createdAt: NOW - 4 * H }, { id: "o2", status: "filled" }],
      }, [{ reportId: "r1", i: 0, agent: "Orion", q: "Which store first?" }], NOW)""")
    assert [w["id"] for w in out] == ["a2", "r1:0", "a1", "o1"]
    by = {w["id"]: w for w in out}
    assert by["a1"]["quick"] is True and by["a1"]["label"] == "Daily job limit"
    assert by["a2"]["quick"] is False and by["a2"]["go"] == "approvals"   # a listing needs a price: open Approvals
    assert by["r1:0"]["go"] == "inbox" and by["o1"]["go"] == "money" and by["o1"]["text"] == "buy SPY"


@needs_node
def test_quick_kinds_never_include_ones_that_need_a_written_answer():
    quick = set(run("[...CX.today.QUICK]"))
    assert not quick & {"issue", "listing", "trade", "web_action"}


@needs_node
def test_day_counts_only_the_last_24_hours_in_real_dollars():
    out = run("""CX.today.day({
        sales: [{ amount: 25, createdAt: NOW - H }, { amount: "15.5", createdAt: NOW - 2 * H }, { amount: 100, createdAt: NOW - 30 * H }],
        tasks: [{ status: "done", finishedAt: NOW - H }, { status: "done", finishedAt: NOW - 25 * H }, { status: "error", finishedAt: NOW - 5 * H },
                { status: "running" }, { status: "queued" }, { status: "queued" }],
        files: [{ delivered: true, deliveredAt: NOW - H }, { delivered: false, createdAt: NOW - H }, { delivered: true, deliveredAt: NOW - 48 * H }],
      }, NOW)""")
    assert out["moneyIn"] == 40.5 and out["salesIn"] == 2 and out["allIn"] == 140.5 and out["salesAll"] == 3
    assert (out["done"], out["failed"], out["files"], out["running"], out["queued"]) == (1, 1, 1, 1, 2)


@needs_node
def test_log_is_finished_jobs_newest_first_and_capped():
    out = run("""CX.today.log({ tasks: [
        { id: "old", status: "done", finishedAt: NOW - 30 * H }, { id: "a", status: "done", finishedAt: NOW - 3 * H },
        { id: "b", status: "error", finishedAt: NOW - H }, { id: "c", status: "running", startedAt: NOW }, { id: "d", status: "done", finishedAt: NOW - 2 * H } ] }, NOW, 2).map(t => t.id)""")
    assert out == ["b", "d"]


@needs_node
def test_summary_sentence():
    out = run("""[CX.today.summary(0, { running: 0, done: 0 }), CX.today.summary(1, { running: 1, done: 4 }), CX.today.summary(3, { running: 0, done: 7 })]""")
    assert out == ["Nothing needs you. The crew is free.", "1 thing needs you. 1 agent is working.", "3 things need you. 7 jobs finished since yesterday."]


@needs_node
def test_bench_shows_who_is_working_and_their_latest_step():
    out = run("""CX.today.bench({ tasks: [{ id: "a", status: "running", agentId: "n", agent: "Nova", startedAt: NOW - 5 * 60e3, prompt: "Write it", trail: ["old"] },
        { id: "b", status: "running", agentId: "m", agent: "Muse", startedAt: NOW - 9 * 60e3, brief: { goal: "A logo" } }, { id: "c", status: "queued" }] }, NOW, { n: ["read x", "saved y.md"] })""")
    assert [(b["agent"], b["job"], b["step"], b["mins"]) for b in out] == [("Muse", "A logo", "Reading the job", 9), ("Nova", "Write it", "saved y.md", 5)]


@needs_node
def test_check_badges_never_call_an_unchecked_job_checked():
    out = run("""[undefined, { state: "ok" }, { state: "short", missing: ["a", "b"] }, { state: "unchecked" }, { state: "fixing" }].map(check => CX.today.checked({ check }))""")
    assert out[0] is None and out[1]["cls"] == "ok" and out[2]["text"] == "Missing 2 things" and out[3]["text"] == "Not checked" and out[4]["cls"] == "warn"


@needs_node
def test_what_the_box_says_is_escaped():
    out = run("""[CX.today.say({ phase: "ask", question: { text: "<img src=x>", choices: ['"><b>'] } }), CX.today.say({ phase: "idle", error: "<i>" }), CX.today.say({ phase: "idle" })]""")
    assert "<img" not in out[0] and "<b>\"" not in out[0] and "<i>" not in out[1] and out[2] == ""


@needs_node
def test_start_screen_defaults_to_today_and_remembers_the_city():
    out = run("""(() => { const m = {}; window.localStorage = { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; } };
        const a = CX.today.home(); CX.today.setHome("city"); const b = CX.today.home(); CX.today.setHome("nonsense"); return [a, b, CX.today.home()]; })()""")
    assert out == ["today", "city", "today"]


@needs_node
def test_menu_has_four_groups_and_the_world_view_covering_every_section():
    js = ("globalThis.window = {}; globalThis.document = { readyState: 'loading', addEventListener() {} };\n" + MENU.read_text()
          + "\nprocess.stdout.write(JSON.stringify(CX.menu.groups()));")
    groups = json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)
    assert [g["id"] for g in groups] == ["today", "crew", "work", "money", "world"]
    tabs = [t for g in groups for t in g["tabs"]]
    page_tabs = re.findall(r'<button role="tab" data-tab="([a-z]+)"', PAGE.read_text())
    assert sorted(tabs) == sorted(page_tabs) and len(tabs) == len(set(tabs))   # every section is reachable, once


def test_page_has_the_today_section_badge_and_module():
    page = PAGE.read_text()
    assert '<section id="today" hidden></section>' in page
    assert 'id="todayBadge"' in page
    assert "/* 87-today.js */" in page and "/* 87-today.css */" in page
    src = TODAY.read_text()
    assert ".add(" not in src and ".set(" not in src and ".update(" not in src   # Today never writes to the database itself


def test_the_welcome_tour_describes_the_menu_as_it_is():
    page = PAGE.read_text() if hasattr(PAGE, "read_text") else PAGE
    tour = page.split("const TOUR = [", 1)[1].split("];", 1)[0]
    assert "Home, Crew, Work, Money and World" in tour and "#tdText" in tour
    assert "Launch" not in tour and "lives and works in this city" not in tour


@needs_node
def test_the_box_plays_back_what_it_understood_and_asks_before_starting():
    out = run("""CX.today.say({ phase: "confirm", talk: [], draft: { heard: "You want <b>coins</b>", goal: "A game", done: ["game.html"], assumed: ["Phones first"], mission: "Coins", drop: [{ id: "x", agent: "Atlas", title: "Gear pack" }] } })""")
    assert "&lt;b&gt;coins" in out and "Phones first" in out and "Gear pack" in out
    assert "data-tdyes" in out and "data-tdfix" in out and 'id="tdDrop" checked' in out
    asked = run("""CX.today.say({ phase: "ask", talk: [{ q: "Who for?", a: "Kids" }], question: { text: "How big?", choices: [] }, draft: {} })""")
    assert "Kids" in asked and "data-tdskip" in asked and "td-choices" not in asked


@needs_node
def test_starters_open_a_conversation_not_a_playbook():
    page = PAGE.read_text()
    assert "data-tdstart=" in page and run("CX.today.STARTS.every(s => s[2].endsWith('?') || s[2].includes('?'))")
