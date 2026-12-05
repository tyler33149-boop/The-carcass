"""The Web Studio in the live page (live/src/78-web.js, CX.web, v42).

Agents save NAME.site.json recipes; CX.web.build renders the Plan A v2 page and CX.web.check grades it against the
Plan A wording rules (previews of real businesses never claim reviews, years, guarantees, prices or licences; real
businesses never use a 555 number; demos always use 555-01xx), the page's own lintText, contrast, title and
description length and page size. The owner's settings are reported but never scored.
"""
import json
import pathlib
import re
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
MODULE = ROOT / "live" / "src" / "78-web.js"
CSS = ROOT / "live" / "src" / "78-web.css"
PAGE = ROOT / "live" / "carcass-live.html"
NODE = shutil.which("node")

PREVIEW = {
    "kind": "preview", "name": "Chown Electrical", "trade": "Electrical", "city": "Edmonton, AB",
    "sub": "Residential and commercial electrical services in Edmonton and surrounding communities.",
    "phone": "(780) 447-4525", "official": "https://chownelectrical.ca",
    "services": ["Emergency services", "Electrical panel upgrades", "EV charger install", "Basement and renovation electrical"],
    "areas": ["Edmonton", "Sherwood Park", "St Albert"], "hours": [["Mon–Fri", "8 am – 4:30 pm"]], "theme": "spark", "extras": ["safety"],
}
DEMO = {
    "kind": "demo", "name": "Example Plumbing Co.", "trade": "Plumbing", "city": "Calgary, AB",
    "sub": "Plumbing repairs, drain clearing and water heaters for homes in Calgary and the surrounding area.",
    "phone": "(555) 555-0100", "services": ["Leaks and burst pipes", "Drain clearing", "Water heater repair and replacement"],
    "areas": ["Calgary", "Airdrie"], "hours": [["Mon–Fri", "8 am – 5 pm"]], "theme": "harbour",
    "extras": ["how", "faq", "safety"], "faq": [{"q": "Do you work weekends?", "a": "Call to ask about weekend bookings."}],
}


def run(expr: str):
    """Load the module in node with the page's own lintText, then evaluate expr."""
    page = PAGE.read_text()
    lint = re.search(r"const LINT_RULES = \[.*?\n\];\nfunction lintText.*?\n\}\n", page, re.S).group(0)
    js = f"""
global.window = {{ CX: {{}} }}; global.document = {{ readyState: "loading", addEventListener() {{}} }};
global.localStorage = {{ _: {{}}, getItem(k) {{ return this._[k] ?? null; }}, setItem(k, v) {{ this._[k] = String(v); }} }};
{lint}
global.lintText = lintText;
new Function(require("fs").readFileSync({json.dumps(str(MODULE))}, "utf8"))();
const W = window.CX.web, P = {json.dumps(PREVIEW)}, D = {json.dumps(DEMO)};
const tweak = (o, ch) => Object.assign(JSON.parse(JSON.stringify(o)), ch);
process.stdout.write(JSON.stringify({expr}));
"""
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


def test_module_follows_the_contract():
    src = MODULE.read_text()
    assert src.startswith("// 78-web.js")
    assert "const CX = window.CX = window.CX || {};" in src
    assert not re.search(r"</script|<!--", src, re.I), "build_live.py refuses these; write '<' + '/script>'"
    assert "</style" not in CSS.read_text().lower()
    # nothing loaded from another site: no font links, imports or remote images
    for bad in ["fonts.googleapis", "<link", "@import", 'src="http']:
        assert bad not in src
    assert " " not in src and " " not in src


def test_the_page_calls_the_studio():
    page = PAGE.read_text()
    assert 'return "saved." + lintNote(body) + (window.CX?.web?.onSave?.(n, body) || "");' in page
    assert "...(window.CX?.web?.agentTools?.(agent, logStep) || [])," in page
    assert '"lint_file", "check_site"] }' in page
    assert 't?.source === "webstudio" ? ["check_site", "save_file", "read_file", "report_to_owner"]' in page
    assert "/* 78-web.js */" in page, "run python3 tools/build_live.py"
    assert "check_site" in (ROOT / "live" / "src" / "32-screens.js").read_text()


pytestmark_node = pytest.mark.skipif(NODE is None, reason="needs node")


@pytestmark_node
def test_a_good_preview_and_demo_pass():
    r = run("[W.check(P), W.check(D)]")
    for res in r:
        assert res["must"] == [], res
        assert res["grade"] in ("A", "B") and res["score"] >= 88, res
    assert r[0]["settings"] == ["PROVIDER", "CONTACT", "FORM_ENDPOINT"], "shown, not scored"
    assert r[1]["settings"] == ["FORM_ENDPOINT"]


@pytestmark_node
def test_the_built_page():
    r = run("""(() => { const h = W.build(P), d = W.build(D), c = W.build(tweak(P, { kind: "client" }));
      const script = h.match(/<script>([\\s\\S]*?)<\\/script>/)[1]; let ok = true; try { new Function(script); } catch (e) { ok = String(e); }
      return { noindex: h.includes('content="noindex,nofollow"'), notice: h.includes("Sample preview, not the official site"), official: h.includes('href="https://chownelectrical.ca/"'),
        tel: h.includes('href="tel:+17804474525"'), unset: h.includes("Not ready to share"), scripts: (h.match(/<script/g) || []).length, script: ok,
        safety: h.includes('id="safety"'), demoNotice: d.includes("Demo site."), how: d.includes('id="how"'), faq: d.includes("Do you work weekends?"),
        clientIndex: c.includes('content="index,follow"'), clientLd: c.includes("application/ld+json"), clientNotice: c.includes("Sample preview, not"),
        external: /<link|@import|src="http/i.test(h + d + c), size: h.length,
        filled: W.build(P, { settings: { provider: "Acme Web", contact: "hi@acme.test", endpoint: "https://script.google.com/macros/s/x/exec" } }) }; })()""")
    assert r["noindex"] and r["notice"] and r["official"] and r["tel"] and r["unset"] and r["safety"]
    assert r["scripts"] == 1 and r["script"] is True
    assert r["demoNotice"] and r["how"] and r["faq"]
    assert r["clientIndex"] and r["clientLd"] and not r["clientNotice"]
    assert not r["external"] and 20000 < r["size"] < 150000
    filled = r["filled"]
    assert "Not ready to share" not in filled and "Acme Web" in filled and "mailto:hi@acme.test" in filled
    assert "https://script.google.com/macros/s/x/exec" in filled


@pytestmark_node
def test_text_is_escaped():
    h = run("""W.build(tweak(P, { name: '<img src=x onerror=alert(1)>', services: ['"><script>x</script>'] }))""")
    assert "<img src=x" not in h and "&lt;img src=x onerror=alert(1)&gt;" in h
    assert "<script>x" not in h


@pytestmark_node
@pytest.mark.parametrize("change, words", [
    ({"sub": "Licensed and insured electricians."}, "licensed, insured"),
    ({"sub": "Over 20 years in business."}, "years in business"),
    ({"sub": "Rated 5 stars by our customers."}, "reviews or ratings"),
    ({"sub": "Free estimates on every job."}, "prices or offers"),
    ({"sub": "Satisfaction guaranteed."}, "guarantees"),
    ({"phone": "(780) 555-1234"}, "555 placeholder"),
    ({"official": ""}, "official site"),
    ({"extras": ["faq"]}, "demos and client sites only"),
    ({"theme": {"brand": "#9ad0ff", "accent": "#ffe08a"}}, "contrast"),
    ({"kind": "blog"}, '"kind"'),
    ({"services": []}, '"services"'),
])
def test_preview_problems_are_must_fix(change, words):
    res = run(f"W.check(tweak(P, {json.dumps(change)}))")
    assert any(words in m for m in res["must"]), res["must"]
    assert res["grade"] in ("C", "D", "F")


@pytestmark_node
def test_demos_must_use_a_fictional_number():
    res = run('W.check(tweak(D, { phone: "(403) 262-1234" }))')
    assert any("555-01xx" in m for m in res["must"])


@pytestmark_node
def test_the_business_name_is_not_a_claim_but_lint_still_runs():
    res = run('[W.check(tweak(P, { name: "Best Way Electric" })), W.check(tweak(D, { sub: "Earn $500 a day with us, fully booked." }))]')
    assert res[0]["must"] == []
    assert any("income claim" in m for m in res[1]["must"])


@pytestmark_node
def test_save_hook_and_agent_tool():
    r = run("""[W.onSave("plan-a-preview-7.site.json", JSON.stringify(P)), W.onSave("notes.md", "hello there world"), W.onSave("x.site.json", "{not json"),
      W.agentTools({}, () => {}).map(t => t.name)]""")
    assert r[0].startswith("\nWeb Studio check, plan-a-preview-7.site.json: ") and "/100" in r[0]
    assert r[1] == ""
    assert "isn't valid JSON" in r[2]
    assert r[3] == ["check_site"]


@pytestmark_node
def test_every_theme_is_readable():
    themes = run("W.themes()")
    assert len(themes) == 8
    for name, t in themes.items():
        cw = run(f'W.contrast({json.dumps(t["brand"])}, "#FFFFFF")')
        ca = run(f'W.contrast({json.dumps(t["accent"])}, {json.dumps(t["onAccent"])})')
        assert cw >= 4.5 and ca >= 4.5, (name, cw, ca)
