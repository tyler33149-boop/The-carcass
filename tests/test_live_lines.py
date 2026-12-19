"""Money lines (live/src/88-lines.js) and the playbook "done when" check (live/src/70-features.js)."""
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
STUB = "globalThis.window = {}; globalThis.document = { readyState: 'loading', addEventListener() {} };\n"


def run(expr: str, *mods: str, pre: str = ""):
    body = "".join("(function () {\n" + (SRC / m).read_text() + "\n})();\n" for m in mods)
    js = STUB + pre + body + f"const CX = window.CX, NOW = {NOW}, H = {H};\n(async () => process.stdout.write(JSON.stringify(await ({expr}))))();"
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


@needs_node
def test_line_of_text():
    out = run("""["Sold the harbour art print on Shopify", "XMR Bazaar: Monero privacy guide", "3 printables for the bazaar",
                  "Wrote 7 TikTok captions", "Fixed the landing page bug", "Budget planner printables", "",
                  "Fantasy weapon pack for Godot 4", "List the sprite sheet on XMR Bazaar"].map(CX.lines.lineOf)""", "88-lines.js")
    assert out == ["art", "bazaar", "bazaar", "content", "", "bazaar", "", "gear", "gear"]


@needs_node
def test_a_tag_beats_the_words_and_pick_falls_back_to_the_note():
    out = run("""[CX.lines.saleLine({ line: "content", note: "art print" }), CX.lines.saleLine({ line: "nope", note: "art print" }),
                  CX.lines.pick("", "YouTube sponsor"), CX.lines.pick("bazaar", "YouTube sponsor"), CX.lines.pick("junk", "")]""", "88-lines.js")
    assert out == ["content", "art", "content", "bazaar", ""]


@needs_node
def test_stats_per_line():
    out = run("""CX.lines.stats({
        sales: [{ amount: 38, line: "art", createdAt: NOW - H }, { amount: 12, note: "XMR Bazaar guide", createdAt: NOW - 2 * H },
                { amount: 5, note: "sticker", createdAt: NOW - H }, { amount: 99, line: "art", createdAt: NOW - 40 * 24 * H }],
        tasks: [{ status: "done", prompt: "Write 5 Instagram captions", finishedAt: NOW - H }, { status: "done", prompt: "Paint for the Art Studio", finishedAt: NOW - 8 * 24 * H },
                { status: "queued", prompt: "List printables on the bazaar" }],
        approvals: [{ status: "pending", kind: "listing", summary: "List Harbour at dusk" }, { status: "pending", kind: "budget", summary: "More bazaar jobs" },
                    { status: "approved", kind: "listing", summary: "old" }],
      }, NOW)""", "88-lines.js")
    by = {x["id"]: x for x in out}
    assert [x["id"] for x in out] == ["art", "content", "bazaar", "gear"]
    assert by["art"]["monthIn"] == 38 and by["art"]["allIn"] == 137 and by["art"]["sales"] == 1 and by["art"]["waiting"] == 1 and by["art"]["jobs"] == 0
    assert by["bazaar"]["monthIn"] == 12 and by["bazaar"]["running"] == 1 and by["bazaar"]["waiting"] == 1
    assert by["content"]["jobs"] == 1 and by["content"]["monthIn"] == 0


@needs_node
def test_line_playbooks_join_the_playbook_list_once():
    out = run("""(() => { CX.lines.init(); CX.lines.init(); const P = CX.features.PLAYBOOKS;
        return { ids: P.map(r => r.id), content: P.find(r => r.id === "content").line, lines: P.filter(r => r.line).map(r => r.line) }; })()""",
              "70-features.js", "88-lines.js")
    assert all(out["ids"].count(i) == 1 for i in ("line-art", "line-bazaar", "line-gear"))
    assert out["content"] == "content" and sorted(out["lines"]) == ["art", "bazaar", "content", "gear"]


@needs_node
def test_every_line_has_a_playbook_that_exists():
    out = run("""(() => { CX.lines.init(); const ids = CX.features.PLAYBOOKS.map(r => r.id); return CX.lines.LINES.map(l => ids.includes(l.playbook)); })()""",
              "70-features.js", "88-lines.js")
    assert out == [True, True, True, True]


@needs_node
def test_line_playbooks_only_propose_and_never_post():
    out = run("CX.lines.PLAYBOOKS.flatMap(r => r.steps.map(s => s[1]))", "88-lines.js")
    text = " ".join(out).lower()
    assert "propose_listing" in text and "never posts" in text
    for banned in ("publish", "post it", "send it"):
        assert banned not in text


@needs_node
def test_file_saved_check():
    pre = ("globalThis.S = { files: [{ name: 'Guide-ab12-1.md' }] };\n"
           "globalThis.indexEntry = async n => n === 'old-index.md' ? { id: 'x' } : null;\n")
    out = run("Promise.all(['guide-ab12-1.md', 'old-index.md', 'missing.md', null].map(CX.features.fileSaved))", "70-features.js", pre=pre)
    assert out == [True, True, False, True]


def test_recipe_tick_rechecks_once_then_stops_and_handles_failed_jobs():
    src = (SRC / "70-features.js").read_text()
    assert 'if (t.status === "done" && !(await fileSaved(st.file)))' in src
    assert "if (!st.retried)" in src and "CHECK FAILED" in src and 'st.status = "unchecked"; run.status = "failed"' in src
    assert '["error", "failed", "cancelled", "skipped"].includes(t.status)' in src   # a failed job ("error") no longer hangs a run


def test_sales_keep_their_line_and_the_module_is_built_in():
    page = PAGE.read_text()
    assert page.count('line: window.CX?.lines?.pick?.(') == 2
    assert 'select?.("saleLine")' in page and 'select?.("lgLine")' in page
    assert "/* 88-lines.js */" in page


@needs_node
def test_game_gear_playbook_saves_data_script_and_icons_and_says_it_is_ai_made():
    out = run("CX.lines.PLAYBOOKS.find(r => r.id === 'line-gear')", "88-lines.js")
    assert [s[2] for s in out["steps"]] == ["md", "json", "gd", "svg", "md", "none"]
    text = " ".join(s[1] for s in out["steps"]).lower()
    assert "made with ai" in text and "propose_listing" in text and "only asks" in text


def test_the_shop_takes_game_gear_files_but_still_blocks_trading_tools():
    page = PAGE.read_text()
    ext = re.search(r"const SHOP_EXT = /(.*?)/i", page).group(1)
    for name in ("items.json", "inventory.gd", "Loot.cs", "drops.lua", "icons.svg", "harbour.paint.json"):
        assert re.search(ext, name, re.I), name
    for name in ("bot.mq5", "strategy.pine", "run.exe", "pack.zip"):
        assert not re.search(ext, name, re.I), name


@needs_node
def test_a_new_playbook_learns_what_the_line_already_made():
    out = run("""(() => {
      const files = [{ name: "frontier-starter-gear.sale.json", deliveryNote: "Sale kit: Frontier Starter Gear for itch.io", createdAt: 5 },
        { name: "godot-loot-table.json", delivered: true, deliveryNote: "Godot 4 loot table", createdAt: 4 },
        { name: "harbour-print.paint.json", delivered: true, deliveryNote: "art print", createdAt: 3 }, null];
      const runs = [{ line: "gear", status: "done", name: "Make a game gear pack", topic: "RPG swords", steps: [{ file: "a-1.md" }, { file: null }, { file: "a-3.json" }] },
        { line: "gear", status: "running", name: "Make a game gear pack" }, { line: "art", status: "done", name: "Sell an art print", steps: [] }];
      return [CX.lines.already(files, runs, "gear"), CX.lines.already(files, runs, "nope"), CX.lines.already([], [], "art")];
    })()""", "88-lines.js")
    gear = out[0]
    assert gear[0].startswith("sale kit frontier-starter-gear.sale.json (Sale kit: Frontier")
    assert "delivered godot-loot-table.json" in gear and not any("harbour" in g for g in gear)
    assert 'finished playbook "Make a game gear pack" on "RPG swords" (a-1.md, a-3.json)' in gear and len(gear) == 3
    assert out[1] == [] and out[2] == []


def test_step_one_carries_the_frozen_list_and_later_steps_dont():
    src = (SRC / "70-features.js").read_text()
    assert "i === 0 && Array.isArray(run.already) && run.already.length" in src
    assert re.search(r"already = \(R\.line && window\.CX\?\.lines\?\.already\?\.\(S\.files, F\.runs, R\.line\)\) \|\| \[\]", src)
    assert re.search(r"const run = \{ recipe: R\.id, name: R\.name, line: R\.line \|\| \"\", topic: [^}]*already,", src), "frozen into the run at the start"
