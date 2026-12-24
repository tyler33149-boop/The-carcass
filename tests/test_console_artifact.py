"""The claude.ai version of the console does its roof sums in the browser: they must match the server's."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from carcass import quote, takeoff

PAGE = Path(__file__).parent.parent / "live" / "console" / "index.html"


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_browser_and_server_give_the_same_roof_price():
    html = PAGE.read_text()
    js = html[html.index("/* ROOF MATH"):html.index("/* END ROOF MATH */")]
    cases = [{"length_ft": ln, "width_ft": w, "pitch_rise": p, "style": s, "overhang_in": o}
             for ln in (8, 24, 30, 41.5, 60) for w in (10, 15, 24, 33.25) for p in (1, 4, 7.5, 12) for s in ("gable", "shed") for o in (0, 12, 18)]
    rates = {"labour_rate_per_hour": 52.75, "crew_size": 3, "squares_per_crew_day": 3.5, "overhead_pct": 12.5,
             "contingency_pct": 5, "markup_pct": 17.5, "tax_pct": 15}
    prices = {}
    for c in cases[:2] + cases[3:5]:
        for i, line in enumerate(takeoff.steel_roof(_spec(c))["lines"]):
            prices[line["item"].lower()] = [48.37, 6.15, 17.99, 21.05, 33.33, 2.49, 2.75, 0.12, 0.08, 164.95][i]
    run = subprocess.run(["node", "-e", js + "\nconst d=JSON.parse(require('fs').readFileSync(0));"
                          "console.log(JSON.stringify(d.cases.map(c=>{const t=takeoff(c);return {t,q:price(t,d.prices,d.rates)}})))"],
                         input=json.dumps({"cases": cases, "prices": prices, "rates": rates}), capture_output=True, text=True, check=True)
    server_rates = {k: v for k, v in rates.items() if k != "squares_per_crew_day"}
    for c, got in zip(cases, json.loads(run.stdout), strict=True):
        want = takeoff.steel_roof(_spec(c))
        assert [(x["item"], x["qty"], x["unit"]) for x in got["t"]["lines"]] == [(x["item"], x["qty"], x["unit"]) for x in want["lines"]], c
        q = quote.build_quote(want, quote.read_price_list("item,unit_price\n" + "\n".join(f'"{k.replace(chr(34), chr(34) * 2)}",{v}' for k, v in prices.items())),
                              quote.Rates(**server_rates), quote.roof_labour(want, rates["squares_per_crew_day"]))
        assert q["complete"] and not got["q"]["missing"], c
        assert [got["q"][k] for k in ("materials", "labour", "markup", "tax", "total")] == [int(q["totals"][k] * 100) for k in ("materials", "labour", "markup", "tax", "total")], c


def _spec(c):
    return takeoff.RoofSpec(length_ft=c["length_ft"], width_ft=c["width_ft"], pitch_rise=c["pitch_rise"], style=c["style"],
                            eave_overhang_in=c["overhang_in"], rake_overhang_in=c["overhang_in"])
