"""The Closer (live/src/92-closer.js): the support agent that hands the owner files ready to sell, as a sale kit
that passed a ready-to-sell gate checked in code."""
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

GOOD = {
    "product": "Gear Icon Pack",
    "store": "itch.io",
    "price": 6,
    "currency": "USD",
    "title": "Gear Icon Pack: 24 hand-made RPG item icons (SVG + PNG)",
    "ai_disclosure": "Made with AI tools and checked by hand.",
    "tags": ["icons", "rpg", "game assets"],
    "files": ["gear-sword.svg", "README.md", "rain.paint.json"],
    "owner_steps": ["Upload the ZIP to itch.io", "Publish the page"],
}
GOOD["description"] = ("24 RPG item icons for your game: swords, shields, potions and more, as SVG and 512 px PNG. "
                       "Drop them in Godot, Unity or any engine. Licence: use in commercial games, don't resell the icons alone. "
                       + GOOD["ai_disclosure"])
HAVE = {"gear-sword.svg": "<svg viewBox='0 0 64 64'></svg>", "README.md": "# How to use\nCopy the folder.", "rain.paint.json": "{}"}


def run(expr: str, pre: str = ""):
    js = ("globalThis.window = globalThis; globalThis.document = { readyState: 'loading', addEventListener() {} };\n"
          "globalThis.setTimeout = () => 0; globalThis.setInterval = () => 0;\n" + pre + "\n"
          + "(function () {\n" + (SRC / "92-closer.js").read_text() + "\n})();"
          + f"\nconst NOW = {NOW}, H = {H}, GOOD = {json.dumps(GOOD)}, HAVE = {json.dumps(HAVE)};\n"
          + "Promise.resolve((async () => {\n" + expr + "\n})()).then(v => { process.stdout.write(JSON.stringify(v)); process.exit(0); });")
    r = subprocess.run([NODE, "-e", js], capture_output=True, text=True, timeout=20)
    assert r.returncode == 0, r.stderr[-1500:]
    return json.loads(r.stdout)


@needs_node
def test_a_finished_kit_passes_the_gate():
    assert run("return CX.closer.gate(GOOD, HAVE);") == []


@needs_node
def test_the_gate_names_every_gap_in_plain_words():
    out = run("""const C = CX.closer;
      return {
        empty: C.gate({}, {}),
        missing: C.gate({ ...GOOD, files: [...GOOD.files, "ghost.png"] }, HAVE),
        todo: C.gate(GOOD, { ...HAVE, "README.md": "# How to use\\nTODO write this" }),
        bracket: C.gate(GOOD, { ...HAVE, "README.md": "Licence: [insert licence here]" }),
        noAiInDesc: C.gate({ ...GOOD, description: GOOD.description.replace(GOOD.ai_disclosure, "") + " ".repeat(5) }, HAVE),
        store: C.gate({ ...GOOD, store: "eBay" }, HAVE),
        free: C.gate({ ...GOOD, price: 0 }, HAVE),
        tags: C.gate({ ...GOOD, tags: ["a"] }, HAVE),
      };""")
    assert len(out["empty"]) >= 8
    assert any("ghost.png doesn't exist" in p for p in out["missing"])
    assert any("README.md still has a placeholder (TODO)" in p for p in out["todo"])
    assert any("README.md still has a placeholder" in p for p in out["bracket"])
    assert any("AI disclosure line in the description" in p for p in out["noAiInDesc"])
    assert any("Pick the store" in p for p in out["store"])
    assert any("price" in p for p in out["free"])
    assert any("at least 3 tags" in p for p in out["tags"])


@needs_node
def test_the_zip_exports_art_to_png_and_keeps_the_originals():
    out = run("""const C = CX.closer, m = GOOD;
      return { plan: C.kitPlan(m), listing: C.listingText(m), steps: C.stepsText(m, "Closer", NOW) };""")
    plan = {(p["to"], p["kind"]) for p in out["plan"]}
    assert ("buyer-files/gear-sword.png", "svg") in plan and ("buyer-files/gear-sword.svg", "text") in plan
    assert ("buyer-files/rain-3000x2250.png", "paint") in plan and ("buyer-files/README.md", "text") in plan
    assert out["listing"].startswith("# Gear Icon Pack: 24") and "6 USD" in out["listing"] and GOOD["ai_disclosure"] in out["listing"]
    assert "1. [ ] Upload the ZIP to itch.io" in out["steps"] and "Nothing has been uploaded, published or priced live" in out["steps"]


@needs_node
def test_the_closer_runs_soon_after_a_pass_and_otherwise_every_two_hours():
    out = run("""const C = CX.closer;
      return [C.due(NOW, 0, 0), C.due(NOW, NOW - 10 * 60e3, 3), C.due(NOW, NOW - 40 * 60e3, 1), C.due(NOW, NOW - 1.5 * H, 0), C.due(NOW, NOW - 2 * H, 0)];""")
    assert out == [True, False, True, False, True]


@needs_node
def test_sale_kit_saves_the_kit_to_the_outbox_only_when_the_gate_passes():
    pre = """
      globalThis.FILES = { "gear-sword.svg": "<svg viewBox='0 0 64 64'></svg>", "README.md": "# How to use\\nCopy the folder.", "rain.paint.json": "{}" };
      globalThis.SAVED = []; globalThis.POSTS = []; globalThis.PATCH = null;
      globalThis.S = { fileIdx: {} };
      globalThis.idxId = n => "i-" + n;
      globalThis.indexEntry = async n => FILES[n] == null ? null : { fileId: n, name: n, createdAt: 1 };
      globalThis.fileBody = async f => ({ content: FILES[f.id] });
      globalThis.addFile = async d => { SAVED.push(d); };
      globalThis.post = async (who, text, ch) => { POSTS.push([who, text, ch]); };
      globalThis.db = { doc: p => ({ update: async x => { PATCH = [p, x]; } }) };
    """
    out = run("""const C = CX.closer;
      const none = C.tools({ name: "Rook", support: "" });
      const [tool] = C.tools({ name: "Closer", support: "closer" });
      const bad = await tool.execute({ ...GOOD, price: 0 });
      const savedAfterBad = SAVED.length;
      const ok = await tool.execute(GOOD);
      return { none: none.length, name: tool.name, bad, savedAfterBad, ok, saved: SAVED.map(s => s.name), kit: JSON.parse(SAVED[0].content),
               patch: PATCH, posts: POSTS };""", pre)
    assert out["none"] == 0 and out["name"] == "sale_kit"
    assert out["bad"].startswith("Not ready yet") and out["savedAfterBad"] == 0
    assert out["saved"] == ["gear-icon-pack.sale.json"] and out["kit"]["by"] == "Closer" and out["kit"]["store"] == "itch.io"
    assert out["patch"][0] == "fileindex/i-gear-icon-pack.sale.json" and out["patch"][1]["delivered"] is True
    assert out["posts"][0][2] == "outbox" and "request_human_approval" in out["ok"]


@needs_node
def test_the_closer_never_publishes_and_asks_the_owner():
    order = run("return CX.closer.ORDER;")
    assert "never upload, publish, price live, sign up or contact anyone" in order
    assert 'request_human_approval kind "publish"' in order and "sale_kit" in order


def test_the_page_carries_the_closer():
    page = PAGE.read_text()
    assert "92-closer.js" in page
    assert 'closer: { name: "Closer", listing: "closer"' in page and 'LISTINGS["closer"]' in page
    assert 'a.support === "closer" ? window.CX?.closer?.ORDER' in page
    assert 'agent.support === "closer" ? ["list_files"' in page and '"sale_kit"' in page
    assert "window.CX?.closer?.tools?.(agent, t, logStep)" in page
    assert "data-salekit" in page
    assert "if (!S.agents.some(x => x.id === id)) S.agents.push" in page                 # a new support agent shows once, not twice
    assert 'k === "relay" || k === "closer") return null' in page                        # a super agent never stands in for it
    assert "|relay|closer|" in (SRC / "91-depts.js").read_text()                         # Relay doesn't rewrite the Closer's jobs
