"""Trading on the new page: the arithmetic, the limits, and what happens to an order (live/team/40, 41, 42 and 62)."""
import re

import pytest

from tests.team_js import NODE, SRC, run

pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")


def test_the_ticket_says_what_can_be_lost():
    c = run("const c = TR.check(good, at({ limits: { lossPct: 5 } })); return { ...c, words: TR.words(c) };")
    assert c["ok"] and c["size"] == 500
    assert c["loss"] == pytest.approx(500 * 0.03 + 0.2) and c["gain"] == pytest.approx(500 * 0.08 - 0.2)
    text = " ".join(c["words"])
    assert "$15.20" in text and "1.5% of your account" in text and "more than you put up" in text
    assert "guarantee" not in text.lower()


def test_the_arithmetic_matches_how_a_real_leveraged_trade_loses():
    # a small margin at 1000 times: the loss is bigger than the money put up, and the page must say so
    c = run("const t = { symbol: 'BTCUSD', side: 'buy', margin: 7.2, leverage: 1000, stop: 49908 }; return TR.check(t, at({ limits: { maxLeverage: 1000, lossPct: 50 } }));")
    assert c["loss"] > 7.2
    assert any("further away than the money you put up" in w for w in c["warnings"])


def test_a_market_priced_in_another_currency_is_turned_into_dollars():
    assert run("return TR.move('USDJPY', 'buy', 1000, 150, 147);") == pytest.approx(-1000 * 3 / 147)
    assert run("return TR.move('EURUSD', 'sell', 1000, 1.10, 1.09);") == pytest.approx(1000 * 0.01 / 1.10)


@pytest.mark.parametrize("change, world, says", [
    ("{ stop: null }", "{}", "Set a stop"),
    ("{ stop: 51000 }", "{}", "goes below"),
    ("{ side: 'sell', target: 40000 }", "{}", "goes above"),
    ("{ target: 49000 }", "{}", "target on a buy goes above"),
    ("{ margin: 2 }", "{}", "smallest amount"),
    ("{ margin: 2000 }", "{}", "free to trade"),
    ("{ margin: '' }", "{}", "how much"),
    ("{ margin: -50 }", "{}", "how much"),
    ("{ leverage: 2.5 }", "{}", "whole number"),
    ("{ leverage: 50 }", "{}", "Your own limit is 20 times"),
    ("{}", "{ limits: { lossPct: 1 } }", "Your own limit is 1%"),
    ("{}", "{ lostToday: 60 }", "daily limit"),
    ("{}", "{ lostToday: null }", "daily limit can't be checked"),
    ("{}", "{ account: null }", "can't be read"),
    ("{}", "{ account: { equity: 1000, free: 1000, halted: true } }", "stopped trading"),
    ("{}", "{ account: { equity: null, free: null } }", "didn't say how much"),
    ("{}", "{ account: { equity: 0, free: 0 } }", "$0.00 free"),
    ("{}", "{ price: null }", "no live price"),
    ("{}", "{ market: { ...M, open: false } }", "closed right now"),
    ("{}", "{ market: undefined }", "isn't on your platform"),
])
def test_a_bad_ticket_cannot_go_through(change, world, says):
    c = run(f"return TR.check({{ ...good, ...{change} }}, at({world}));")
    assert c["ok"] is False and any(says in p for p in c["problems"]), c["problems"]


def test_a_good_order_is_written_down_first_then_sent_once():
    o = run("return place(vembit());")
    assert o["r"]["state"] == "placed" and len(o["opens"]) == 1
    assert [s["status"] for s in o["saved"]] == ["placing", "placed"]
    sent = o["opens"][0][1]
    assert sent["side"] == "long" and sent["margin"] == 100 and sent["leverage"] == 5 and sent["sl"] == 48500 and sent["tp"] == 54000
    assert "lots" not in sent and re.fullmatch(r"[A-Za-z0-9_-]{1,64}", sent["clientOrderId"]) and sent["clientOrderId"] == o["saved"][0]["key"]


@pytest.mark.parametrize("how, state", [("lost", "placed"), ("gone", "closed"), ("dropped", "unsure"), ("no", "refused")])
def test_a_lost_answer_is_never_sent_again(how, state):
    o = run(f"return place(vembit('{how}'));")
    assert o["r"]["state"] == state and len(o["opens"]) == 1


@pytest.mark.parametrize("message, ran", [
    ("Not enough margin", "no"), ("Minimum margin is 5", "no"), ("Error 502: Bad gateway, outcome unknown", "unknown"),
    ("Request timed out", "unknown"), ("Something went wrong", "unknown"), ("Invalid response from gateway", "unknown"), ("", "unknown"),
])
def test_only_a_plain_no_counts_as_never_placed(message, ran):
    for how in ("throw Object.assign(new Error(M), { code: 'tool_error' })", "return { isError: true, payload: { error: M } }"):
        assert run(f"const M = {message!r}; return CX.plugs.vembit({{ callTool: async () => {{ {how}; }} }}).close('p1').catch(e => e.ran);") == ran


def test_when_the_account_cannot_be_read_afterwards_it_says_it_does_not_know():
    o = run("const v = vembit('dropped'); const send = v.mcp.callTool; v.mcp.callTool = async (s, t, i) => { const r = send(s, t, i); if (t === 'open_position') v.blind = true; return r; }; return place(v);")
    assert o["r"]["state"] == "unsure" and o["r"]["read"] is False and len(o["opens"]) == 1


def test_nothing_is_sent_when_it_cannot_be_checked_or_written_down():
    assert run("const v = vembit(); v.down = true; return place(v);")["opens"] == []
    o = run("const v = vembit(); const r = await TR.place({ plug: v.plug, ticket: good, seen: 50000, limits: { lossPct: 5 }, save: async () => { throw new Error('x'); }, wait: 1 }); return { r, opens: v.opens() };")
    assert o["r"]["state"] == "blocked" and o["opens"] == []


def test_a_moved_price_goes_back_to_the_customer():
    o = run("const v = vembit('ok', { price: 50400 }); return place(v);")
    assert o["r"]["state"] == "moved" and o["r"]["price"] == 50400 and o["opens"] == [] and o["saved"] == []


def test_two_quick_taps_place_one_trade():
    o = run("const v = vembit(); const r = await Promise.all([place(v), place(v)]); return { states: r.map(x => x.r.state), n: v.opens().length };")
    assert o == {"states": ["placed", "blocked"], "n": 1}


def test_an_older_trade_that_looks_the_same_is_not_mistaken_for_the_new_one():
    o = run("const v = vembit('dropped'); v.pos.push({ id: 'old', symbol: 'BTCUSD', side: 'long', margin: 100, leverage: 5, entry: 50000, openTime: 5 }); return place(v);")
    assert o["r"]["state"] == "unsure"


def test_checking_again_later_only_reads():
    o = run("""const v = vembit(); v.pos.push({ id: 'n', symbol: 'BTCUSD', side: 'long', margin: 100, leverage: 5, entry: 50000, openTime: NOW });
      const r = await TR.again({ plug: v.plug, saved: { ...good, before: [], sentAt: NOW }, save: async () => {}, wait: 1 }); return { s: r.state, tools: [...new Set(v.calls.map(c => c[0]))].sort() };""")
    assert o == {"s": "placed", "tools": ["get_history", "list_positions"]}


def test_reading_may_be_tried_twice_but_writing_never():
    o = run("const v = vembit(); v.down = true; const e = await v.plug.close('p1').catch(e => e); const n = v.calls.length; await v.plug.positions().catch(() => {}); return { ran: e.ran, n, reads: v.calls.length - n };")
    assert o == {"ran": "unknown", "n": 1, "reads": 2}


def test_no_agent_can_place_close_change_or_cancel_anything():
    o = run("""const v = vembit(); const box = { limits: async () => ({ lossPct: 5 }), addTicket: async t => { box.t = t; return 'k1'; } }; const got = [];
      const ctx = { files: { list: () => [] }, web: {}, lab: null, made: new Set(), state: { said: 'x', asked: '' }, note: async () => {}, sayBack: async () => {}, trade: CX.traderTools(v.plug, box, { id: 'j1' }, id => got.push(id)) };
      const tools = T.tools({ who: 'trader' }, ctx), out = {}; for (const t of tools) { const a = t.name === 'prepare_trade' ? { ...good, why: 'It has been rising all week.', against: 'It could turn at any time.' } : { symbol: 'BTCUSD', search: '', interval: '1h' }; if (/market|account|trade/.test(t.name)) out[t.name] = await t.execute(a).catch(e => 'ERR ' + e.message); }
      return { names: tools.map(t => t.name), called: [...new Set(v.calls.map(c => c[0]))], prepared: JSON.parse(out.prepare_trade), got, status: box.t.status || '', by: box.t.by };""")
    assert not {"open_position", "close_position", "set_tp_sl", "cancel_pending_order", "place_pending_order", "close_all_positions"} & set(o["called"] + o["names"])
    assert o["prepared"]["prepared"] is True and o["got"] == ["k1"] and o["by"] == "Trader"
    src = (SRC / "42-trade-tools.js").read_text() + (SRC / "30-team.js").read_text()
    assert not re.search(r"plug\??\.(open|close|protect|cancel)\(|TR\.place|trade\.place", src)


def test_the_writing_calls_live_in_one_place_behind_a_real_press():
    for p in SRC.glob("*.js"):
        writes = re.findall(r"plug\.(?:open|close|protect|cancel)\(", p.read_text())
        assert not writes or p.name in ("40-trade.js", "62-trade-ui.js"), p.name
    ui = (SRC / "62-trade-ui.js").read_text()
    assert "if (!e.isTrusted || !U.act || S.busy) return;" in ui and '$("#sureYes").addEventListener("click", U.press)' in ui
    assert ui.count("TR.place(") == 1


def test_trader_must_give_the_case_against_and_stay_inside_the_limits():
    o = run("""const v = vembit(); const box = { limits: async () => ({}), addTicket: async () => 'k' }; const t = CX.traderTools(v.plug, box, { id: 'j' }, () => {}).tools(() => {}).find(t => t.name === 'prepare_trade');
      return [await t.execute({ ...good, why: 'up', against: '' }).catch(e => e.message), JSON.parse(await t.execute({ ...good, margin: 900, why: 'rising', against: 'It could easily turn.' }))];""")
    assert "case against" in o[0] and o[1]["prepared"] is False and o[1]["problems"]


def test_not_connected_is_said_plainly():
    assert run("return CX.plugs.vembit(null).status().catch(e => [e.off, e.say, e.ran]);") == [True, "Vembit isn't connected yet.", "no"]
