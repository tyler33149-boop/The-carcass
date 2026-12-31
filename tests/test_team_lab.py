"""Testing a plain trading rule on past prices, and 10,000 tries of one trade (live/team/45-lab.js). Made-up prices, no account, no order."""
import pytest

from tests.team_js import NODE, run

pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")
WALK = """let s = 11; const r = () => (s = s * 16807 % 2147483647) / 2147483647, c = [], n = Date.now(); let p = 100;
for (let i = 0; i < 2600; i++) { const o = p, q = o * (1 + (r() + r() + r() - 1.5) * .04); c.push({ t: n - (2601 - i) * 864e5, o, h: Math.max(o, q) * 1.004, l: Math.min(o, q) * .996, c: q }); p = q; } const L = CX.lab, P = c.at(-1).c;"""


def test_the_tries_add_up_repeat_and_guess_no_direction():
    o = run(WALK + "const go = x => L.simulate(c, { price: P, stop: P * .95, target: P * 1.05, ...x }).step().sum(); return [go({}), go({}), go({ stop: P * .9 }), go({ side: 'sell', stop: P * 1.05, target: P * .95 })];")
    a, again, wide, sell = o
    assert a == again and a["runs"] == 10000 and abs(a["stopPct"] + a["winPct"] + a["openPct"] - 100) < 0.01
    assert abs(a["stopPct"] - a["winPct"]) < 12 and wide["stopPct"] < a["stopPct"] and abs(sell["stopPct"] - a["winPct"]) < 12


def test_a_rule_never_uses_tomorrows_price():
    o = run(WALK + "return Object.keys(L.RULES).map(k => { const cut = c.slice(0, 1500), wild = [...cut, ...c.slice(1500).map(x => ({ ...x, o: x.o * 9, h: x.h * 9, l: x.l * 9, c: x.c * 9 }))]; return [500, 900, 1400].every(i => !!L.RULES[k].enter(cut, i) === !!L.RULES[k].enter(wild, i)); });")
    assert o == [True, True, True]


def test_a_result_comes_with_what_holding_made_and_too_little_history_says_so():
    o = run(WALK + "const b = L.backtest(c, 'breakout'); return [b.trades, b.hold, b.fall, L.verdict(b, 'Gold').join(' '), L.verdict(null, 'Gold')[0], L.setups(c.slice(0, 20))];")
    assert o[0] > 5 and o[1] is not None and o[2] is not None and "hold" in o[3].lower() and "isn't enough" in o[4] and o[5] == []
