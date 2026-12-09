"""Shop listings in the live page (live/carcass-live.html, the block between shop:start and shop:end).

Agents only propose a product (a painting, art, or a bundle of printables) for the owner's Shopify store; the owner
approves the price, approving makes a draft product, and only the owner's "Put it on sale" click publishes it.
"""
import json
import pathlib
import re
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
PAGE = ROOT / "live" / "carcass-live.html"
NODE = shutil.which("node")

pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")


def run(expr: str):
    block = re.search(r"/\* shop:start.*?\*/(.*?)/\* shop:end \*/", PAGE.read_text(), re.S).group(1)
    js = block + f"\nprocess.stdout.write(JSON.stringify({expr}));"
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


GOOD = {
    "file": "harbour-at-dusk.paint.json",
    "title": "Harbour at Dusk Wall Art, Moody Coastal Print",
    "price_cad": 12,
    "description": "A quiet harbour at dusk in warm gouache. Digital download, print it at home or at a print shop.",
    "tags": ["coastal", "harbour", "printable"],
}


def test_prices_are_read_in_dollars_and_kept_in_range():
    assert run('[shopPrice("$12"), shopPrice("12.50 CAD"), shopPrice(8), shopPrice("1,200"), shopPrice("free"), shopPrice(0)]') == [
        12, 12.5, 8, None, None, None]


def test_owner_can_set_another_price_in_the_note():
    assert run('[shopNotePrice("$18"), shopNotePrice("18 CAD, looks great"), shopNotePrice("$15.")]') == [18, 18, 15]
    # a note that isn't a price leaves the proposed price alone
    assert run('[shopNotePrice("looks great"), shopNotePrice(""), shopNotePrice("2 more like this please")]') == [None, None, None]


def test_a_good_listing_passes():
    assert run(f"shopCheck({json.dumps(GOOD)})") == []


@pytest.mark.parametrize("change, words", [
    ({"file": "bot.mq5"}, "can't be sold"),
    ({"file": None}, "which file"),
    ({"files": [f"p{i}.pdf" for i in range(13)]}, "at most 12"),
    ({"title": "Forex signals cheat sheet"}, "trading"),
    ({"files": ["guide.md", "rsi.pine"]}, "trading"),
    ({"title": "x"}, "title"),
    ({"price_cad": 0}, "price_cad"),
    ({"price_cad": 9999}, "price_cad"),
    ({"description": "nice"}, "description"),
    ({"tags": [str(i) for i in range(14)]}, "13 tags"),
    ({"title": "Pikachu Disney Princess print"}, "brand"),
])
def test_bad_listings_are_turned_back(change, words):
    problems = run(f"shopCheck({json.dumps({**GOOD, **change})})")
    assert any(words in p for p in problems), problems


def test_a_painting_is_proposed_once():
    ap = [
        {"kind": "listing", "fileName": "a.paint.json", "status": "pending"},
        {"kind": "listing", "fileName": "b.paint.json", "status": "approved"},
        {"kind": "listing", "fileName": "c.paint.json", "status": "denied"},
        {"kind": "voiceover", "fileName": "d.paint.json", "status": "pending"},
    ]
    got = run(f"['a', 'b', 'c', 'd'].map(n => !!shopDup({json.dumps(ap)}, n + '.paint.json'))")
    assert got == [True, True, False, False]


def test_description_is_escaped_and_says_it_is_a_download():
    html = run('shopHtml("Dusk <b>sky</b>\\n\\nSecond part", {medium: "oil"})')
    assert "&lt;b&gt;" in html and "<b>" not in html
    assert html.count("<p>") == 3 and "oil painting" in html and "Digital download" in html


def test_ids_come_out_of_any_shopify_reply():
    reply = {"product": {"id": "gid://shopify/Product/42", "variants": [{"id": "gid://shopify/ProductVariant/7"}]}}
    assert run(f"shopIds({json.dumps(reply)})") == {"productId": "gid://shopify/Product/42", "variantId": "gid://shopify/ProductVariant/7"}
    assert run("shopIds('nothing')") == {"productId": None, "variantId": None}


def test_approving_makes_a_draft_and_only_the_owner_puts_it_on_sale():
    page = PAGE.read_text()
    run_listing = re.search(r"async function runListing.*?\n}\n", page, re.S).group(0)
    assert "create-digital-product" in run_listing
    assert "publish-digital-product" not in run_listing and '"ACTIVE"' not in run_listing
    assert "publishablePublish" not in page
    # publishing lives in exactly one place: shopGoLive, run from the owner's "Put it on sale" button
    assert page.count("publish-digital-product") == 1
    go_live = re.search(r"async function shopGoLive.*?\n}\n", page, re.S).group(0)
    assert "publish-digital-product" in go_live
    assert re.search(r'closest\?\.\("\[data-golive\]"\).*?shopGoLive\(p\)', page, re.S)
    assert "S.canWrite" in re.search(r"function shopRow.*?\n}\n", page, re.S).group(0)
    # the listing itself only runs from the owner's Approve button
    assert re.search(r'd\.d === "approved" && p\.kind === "listing"\) runListing\(', page)
    tool = re.search(r'name: "propose_listing".*?\n      } },', page, re.S).group(0)
    assert 'kind: "listing"' in tool and 'status: "pending"' in tool and "connCall" not in tool


def test_bundles_and_other_files_can_be_listed():
    assert run(f"shopCheck({json.dumps({**GOOD, 'file': None, 'files': ['planner.pdf', 'heart.svg', 'notes.md']})})") == []
    assert run("shopFiles({files: [' a.svg ', 'a.svg', '', 'b.pdf']})") == ["a.svg", "b.pdf"]
    assert run("shopFiles({file: 'x.paint.json'})") == ["x.paint.json"]
    # plain words like "stock" or "colour options" are fine; trading tools are not
    assert run(f"shopCheck({json.dumps({**GOOD, 'description': GOOD['description'] + ' Comes in two colour options, always in stock.'})})") == []


def test_a_bundle_is_proposed_once():
    ap = [{"kind": "listing", "files": ["a.svg", "b.pdf"], "fileName": "a.svg + b.pdf", "status": "pending"}]
    assert run(f"!!shopDup({json.dumps(ap)}, shopKey(['a.svg', 'b.pdf']))") is True
    assert run(f"!!shopDup({json.dumps(ap)}, shopKey(['a.svg']))") is False


def test_buyers_get_print_size_files():
    assert run("['sky.paint.json', 'heart.svg', 'guide.pdf'].map(shopOutName)") == ["sky-print-3000x2250.png", "heart-print.png", "guide.pdf"]
    assert run("""shopSvgSize('<svg viewBox="0 0 200 100">')""") == {"w": 3000, "h": 1500}
    assert run("""shopSvgSize('<svg width="400" height="800">')""") == {"w": 1500, "h": 3000}
    assert run("shopSvgSize('<svg>')") == {"w": 3000, "h": 3000}
    assert run("shopSvgSize('<svg viewBox=\"0 0 5000 4000\">')") == {"w": 5000, "h": 4000}


def test_bundle_description_lists_what_is_inside():
    html = run('shopHtml("A planner set", null, ["planner.pdf", "heart-print.png"])')
    assert "A ZIP with 2 files" in html and "planner.pdf" in html and "3000 x 2250" not in html


def test_studio_painters_get_the_tool_and_the_source_module_matches_the_page():
    page = PAGE.read_text()
    assert 't?.source === "studio" ? ["propose_listing"' in page
    art = (ROOT / "live" / "src" / "77-art.js").read_text()
    assert "propose_listing" in art and art.strip() in page
