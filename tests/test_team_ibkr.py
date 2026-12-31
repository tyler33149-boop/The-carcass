"""The Interactive Brokers plug: it sends drafts only, reads each tool's own boxes, and never guesses (live/team/44, 40 and 62)."""
import re

import pytest

from tests.team_js import NODE, SRC, run

pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")

# A pretend connection. The tool names, contract_id, quantity, limit_price, step_count, period and the hyphens in price answers come
# from Interactive Brokers' own tool descriptions and a public bug report; the rest of each answer is a guess, so there are two styles.
FAKE = r"""
const I = { type: 'integer' }, ST = { type: 'string' }, NU = { type: 'number' };
function ib(o = {}) {
  const s = { calls: [], drafts: [], base: 'USD', style: 'a', free: 9000, trades: [], ...o };
  const tools = { get_account_summary: {}, get_account_balances: {}, get_account_positions: {}, get_account_orders: {}, get_order_instructions: {}, get_account_trades: { days: I },
    search_contracts: { query: ST, _need: ['query'] }, get_price_snapshot: { contract_id: I, market_data_names: { type: 'array', items: { enum: ['last', 'bid_ask', 'change_percent', 'option_midpoint_iv'] } }, _need: ['contract_id', 'market_data_names'] },
    get_price_history: { contract_id: I, step: { enum: ['5min', '15min', '1h', '4h', '1d', '1w'] }, step_count: I, period: { enum: ['1d', '1m', '1y'] }, outside_rth: { type: 'boolean' }, _need: ['contract_id', 'step', 'outside_rth'] },
    create_order_instruction: { contract_id: I, side: { enum: ['BUY', 'SELL'] }, quantity: NU, order_type: { enum: ['MARKET', 'LIMIT'] }, limit_price: NU, time_in_force: { enum: ['DAY', 'GTC'] }, _need: ['contract_id', 'side', 'quantity', 'order_type'] }, delete_order_instruction: { instruction_id: ST, _need: ['instruction_id'] }, ...s.tools };
  const b = s.style === 'b', err = c => Object.assign(new Error(c), { code: c });
  s.mcp = { async describeTool(sv, t) { if (sv !== 'Interactive Brokers (IBKR)') throw err('server_not_found'); if (s.off) throw err('server_not_connected'); const d = tools[t]; if (!d) throw err('tool_not_found'); const { _need, ...properties } = d; return { inputSchema: { type: 'object', properties, required: _need } }; },
    async callTool(sv, t, i) { s.calls.push([t, i]); if (s.off) throw err('server_not_connected'); const R = p => ({ payload: b ? p : JSON.stringify(p) });
      if (t === 'get_account_summary') return R(b ? { summary: [{ name: 'net-liquidation', value: '10,000.00', currency: s.base }, { name: 'available-funds', value: String(s.free) }, { name: 'total-cash-value', value: '9000' }, { name: 'unrealized-pnl', value: 50 }] } : { net_liquidation: { amount: 10000, currency: s.base }, available_funds: { amount: s.free, currency: s.base }, total_cash_value: { amount: 9000 }, unrealized_pnl: { amount: 50 }, currency: s.base });
      if (t === 'get_account_balances') return R({ balances: [{ currency: s.base, cash: 9000, exchange_rate: 1 }, { currency: s.base === 'USD' ? 'CAD' : 'USD', cash: 0, exchange_rate: s.rate ?? (s.base === 'USD' ? 0.7 : 1.4) }] });
      if (t === 'get_account_positions') return R(s.none ? { positions: [] } : b ? [{ contract: { conid: 265598, symbol: 'AAPL', currency: 'USD', sec_type: 'STK' }, position: 10, avg_cost: '190', market_price: 200, unrealized_pnl: 100 }] : { positions: [{ contract_id: 265598, symbol: 'AAPL', description: 'APPLE INC', currency: 'USD', quantity: 10, average_price: 190, market_price: 200, unrealized_pnl: 100 }] });
      if (t === 'get_account_orders') return R({ orders: [{ order_id: 5, contract_id: 265598, symbol: 'AAPL', side: 'SELL', quantity: 5, limit_price: 250, status: 'Submitted' }, { order_id: 6, contract_id: 265598, symbol: 'AAPL', side: 'BUY', quantity: 5, limit_price: 150, status: 'Filled' }] });
      if (t === 'get_order_instructions') { if (s.blind) throw err('upstream_error'); return R({ instructions: s.drafts }); }
      if (t === 'get_account_trades') return R({ trades: s.trades });
      if (t === 'search_contracts') return R({ results: [{ contract_id: 265598, symbol: 'AAPL', company_name: 'APPLE INC', description: 'NASDAQ', country_code: 'US', sections: [{ type: 'STK' }, { type: 'OPT' }] }, { contract_id: 9, symbol: 'AAPL', company_name: 'APPLE CDR', description: 'NEO', country_code: 'CA', sections: ['STK'] }, { contract_id: 11, symbol: 'AAPL', company_name: 'APPLE LSE', description: 'LSE', country_code: 'GB', sections: ['STK'] }, { contract_id: 12, symbol: 'ES', company_name: 'E-mini', sections: ['FUT'] }] });
      if (t === 'get_price_snapshot') return R({ last: 'C200.00', 'bid-ask': '199.98 x 200.013', 'change-percent': '1.5%' });
      if (t === 'get_price_history') return R({ bars: Array.from({ length: i.step_count }, (_, k) => ({ time: Math.floor(Date.now() / 1000) - (i.step_count - k) * 3600, open: 1, high: 2, low: 0.5, close: 1 + k / 1000 })) });
      if (t === 'create_order_instruction') { if (s.how === 'denied') throw err('approval_required'); if (s.how === 'gone') throw err('upstream_error'); s.drafts.push({ instruction_id: 'd' + (s.drafts.length + 1), contract_id: i.contract_id, description: 'x', side: i.side, quantity: i.quantity, order_type: 'LIMIT', limit_price: i.limit_price, creation_time: new Date().toISOString() }); if (s.how === 'lost') throw err('server_unavailable'); return R({ instruction_id: 'd' + s.drafts.length, url: s.url || 'https://www.interactivebrokers.com/portal/#/x' }); }
      if (t === 'delete_order_instruction') { s.drafts = s.drafts.filter(d => d.instruction_id !== i.instruction_id); return R({ ok: true }); }
      throw err('tool_not_found'); } };
  s.sent = () => s.calls.filter(c => /^(create|delete)_/.test(c[0])); s.plug = CX.plugs.ibkr(s.mcp); return s;
}
const buy = { symbol: 'AAPL.265598', side: 'buy', lots: 5, stop: 190, target: 220 };
const go = async (s, t = buy, x = {}) => { await s.plug.status(); await s.plug.search('AAPL'); const saved = []; const r = await TR.place({ plug: s.plug, ticket: t, seen: 200.013, limits: { lossPct: 5 }, save: async p => { saved.push(p); }, wait: 1, ...x }); return { r, saved, sent: s.sent() }; };
"""


def go(body):
    return run(body, FAKE)


@pytest.mark.parametrize("style", ["a", "b"])
def test_it_reads_the_account_in_either_style_of_answer(style):
    o = go("const p = ib({ style: '%s' }).plug; return { s: await p.status(), a: await p.account(), p: await p.positions() };" % style)
    assert o["s"] == {"connected": True, "canTrade": True}
    assert o["a"] == {"equity": 10000, "cash": 9000, "free": 9000, "pnl": 50, "currency": "USD", "halted": False, "demo": None}
    x = o["p"][0]
    assert (x["symbol"], x["lots"], x["entry"], x["price"], x["pnl"], x["sellable"], x["stopUnknown"]) == ("AAPL.265598", 10, 190, 200, 100, True, True)


def test_a_draft_uses_the_tools_own_boxes_and_never_pays_more_than_the_price_on_screen():
    o = go("return go(ib());")
    assert o["sent"] == [["create_order_instruction", {"contract_id": 265598, "side": "BUY", "quantity": 5, "order_type": "LIMIT", "limit_price": 200.02}]]
    assert o["r"]["state"] == "drafted" and [s["status"] for s in o["saved"]] == ["placing", "drafted"]
    assert o["r"]["row"]["url"].startswith("https://www.interactivebrokers.com/")


def test_the_words_never_say_it_is_bought_or_that_a_stop_is_set():
    w = " ".join(go("const s = ib(); await s.plug.search('AAPL'); return TR.words(TR.check(buy, { market: TR.market(await s.plug.markets(), buy.symbol), price: 200, account: await s.plug.account(), positions: [], limits: {}, lostToday: 0 }));"))
    assert "A draft to buy 5 shares" in w and "no stop on it" in w and "you lose about $50.00" in w and "0.5% of your account" in w
    assert "closes itself" not in w and "lot" not in w.replace("lost", "")


@pytest.mark.parametrize("how, state", [("lost", "drafted"), ("gone", "unsure"), ("denied", "refused")])
def test_a_lost_answer_is_looked_up_and_never_sent_twice(how, state):
    o = go("return go(ib({ how: '%s' }));" % how)
    assert o["r"]["state"] == state and len(o["sent"]) == 1


def test_a_lost_draft_is_found_after_the_page_was_closed():
    o = go("const s = ib(); const r = await go(s); const p = CX.plugs.ibkr(s.mcp); return TR.again({ plug: p, saved: { ...buy, before: [], sentAt: Date.now() }, save: async () => {}, wait: 1 });")
    assert o["state"] == "drafted" and o["row"]["symbol"] == "AAPL.265598"


def test_nothing_is_sent_while_the_waiting_drafts_cannot_be_read():
    o = go("return go(ib({ blind: true }));")
    assert o["r"]["state"] == "blocked" and not o["sent"]


@pytest.mark.parametrize("ticket, says", [("side: 'sell', stop: 210, target: 180", "use Sell on the open trade"), ("lots: 1.5", "whole shares"), ("lots: 48, stop: 199", "9,000.00 free"), ("lots: 40, stop: 100", "Use fewer shares"), ("stop: ''", "get out if you're wrong")])
def test_drafts_that_break_a_rule_are_stopped(ticket, says):
    o = go("return go(ib(), { ...buy, %s });" % ticket)
    assert o["r"]["state"] == "blocked" and says in " ".join(o["r"]["problems"]) and not o["sent"]


@pytest.mark.parametrize("tools", ["create_order_instruction: null", "create_order_instruction: { contract_id: I, side: { enum: ['LONG'] }, quantity: NU, order_type: { enum: ['LIMIT'] }, limit_price: NU }",
                                   "create_order_instruction: { contract_id: I, side: ST, quantity: NU, order_type: { enum: ['MARKET'] }, limit_price: NU }", "create_order_instruction: { contract_id: I, side: ST, quantity: NU, order_type: ST, limit_price: NU, account: ST, _need: ['account'] }"])
def test_a_draft_tool_it_does_not_fully_know_leaves_it_looking_only(tools):
    o = go("const s = ib({ tools: { %s } }); const x = await go(s); let e; try { await s.plug.open({ ...buy, price: 200 }); } catch (y) { e = y; } return { ...x, looks: s.plug.looks, ran: e?.ran, n: s.sent().length };" % tools)
    assert o["looks"] is True and o["r"]["state"] == "blocked" and o["n"] == 0 and o["ran"] == "no"


def test_dollars_are_turned_into_the_accounts_own_money_or_not_at_all():
    js = "const s = ib({ base: 'CAD', rate: %s }); const f = await s.plug.search('AAPL'); await s.plug.account(); return { per: f.map(m => m.perLot), names: f.map(m => m.symbol), pnl: (await s.plug.positions())[0].pnl };"
    o = go(js % "1.4")
    assert o["per"] == [1.4, 1, None] and o["pnl"] == pytest.approx(140) and o["names"] == ["AAPL.265598", "AAPL.9", "AAPL.11"]
    o = go(js % "0.714")   # the wrong way round: not used
    assert o["per"][0] is None and o["pnl"] is None
    r = go("return go(ib({ base: 'CAD', rate: 0.714 }));")
    assert r["r"]["state"] == "blocked" and not r["sent"]


def test_prices_and_charts():
    o = go("const s = ib(), q = await s.plug.quote('AAPL.265598'), c = await s.plug.candles('AAPL.265598', '1h'); return { q, n: c.length, asked: s.calls.filter(x => x[0].startsWith('get_price')).map(x => x[1]) };")
    assert o["q"] == {"price": 200, "bid": 199.98, "ask": 200.013, "change": 1.5}
    assert o["asked"][0]["market_data_names"] == ["last", "bid_ask", "change_percent"]
    assert o["asked"][1] == {"contract_id": 265598, "step": "1h", "step_count": 121, "outside_rth": False} and o["n"] > 100


def test_selling_drafts_whole_shares_you_own_and_nothing_else():
    o = go("const s = ib(); await s.plug.status(); await s.plug.close('265598'); let e; try { await s.plug.close('9'); } catch (x) { e = x; } return { sent: s.sent(), ran: e.ran };")
    assert o["sent"] == [["create_order_instruction", {"contract_id": 265598, "side": "SELL", "quantity": 10, "order_type": "LIMIT", "limit_price": 199.98}]] and o["ran"] == "no"


def test_waiting_drafts_and_live_orders_are_kept_apart_and_a_draft_can_be_deleted():
    o = go("const s = ib(); await go(s); const a = await s.plug.orders(); await s.plug.cancel(a[0].id); return { a, b: await s.plug.orders(), last: s.sent().pop() };")
    assert [(x.get("draft"), x["side"], x["lots"]) for x in o["a"]] == [(True, "buy", 5), (None, "sell", 5)]
    assert len(o["b"]) == 1 and o["last"] == ["delete_order_instruction", {"instruction_id": "d1"}]


def test_a_link_to_anywhere_else_is_dropped():
    for bad in ("https://interactivebrokers.com.evil.io/x", "javascript:alert(1)", "https://evilibkr.com/x"):
        assert go("return (await go(ib({ url: '%s' }))).r.row.url;" % bad) == ""


def test_todays_sales_without_a_result_are_a_warning_not_a_free_pass():
    js = "const s = ib({ trades: [{ trade_id: 1, contract_id: 265598, symbol: 'AAPL', side: 'SELL', size: 1, price: 180, currency: 'USD', trade_time: new Date().toISOString() %s }] }); const c = await s.plug.closed(); await s.plug.search('AAPL'); const l = TR.lostToday(c, []); return { l, w: TR.check(buy, { market: TR.market(await s.plug.markets(), buy.symbol), price: 200, account: await s.plug.account(), positions: [], limits: {}, lostToday: l }) };"
    o = go(js % "")
    assert o["l"] is None and o["w"]["ok"] and "daily limit isn't checked" in " ".join(o["w"]["warnings"])
    o = go(js % ", realized_pnl: -600")
    assert o["l"] == 600 and not o["w"]["ok"]


def test_not_connected_is_said_plainly_and_an_unknown_answer_is_not_an_empty_account():
    assert go("return ib({ off: true }).plug.status().catch(e => ({ off: e.off, say: e.say }));") == {"off": True, "say": "Interactive Brokers isn't connected yet."}
    assert "Press Check" in go("const s = ib(); const c = s.mcp.callTool; s.mcp.callTool = async (a, t, i) => t === 'get_account_positions' ? { payload: { oops: 1 } } : c(a, t, i); return s.plug.positions().catch(e => e.say);")
    assert go("return ib({ none: true }).plug.positions();") == []


def test_trader_can_prepare_a_buy_and_nothing_more():
    o = go("const s = ib(); await s.plug.status(); let t; const T0 = CX.traderTools(s.plug, { limits: async () => ({}), addTicket: async x => { t = x; return 'k'; } }, { id: 'j' }, () => {}).tools(() => {}); const P = T0.find(x => x.name === 'prepare_trade'); await T0.find(x => x.name === 'find_market').execute({ search: 'apple' }); const r = JSON.parse(await P.execute({ ...buy, why: 'because', against: 'it could easily fall instead' })); return { r, t, sides: P.inputSchema.properties.side.enum, names: T0.map(x => x.name), sent: s.sent() };")
    assert o["r"]["prepared"] and o["t"]["plat"] == "ibkr" and o["sides"] == ["buy"] and not o["sent"]
    assert o["names"] == ["find_market", "read_market", "my_account", "my_past_trades", "try_strategy", "simulate_trade", "prepare_trade"]


def test_the_check_keeps_names_and_no_values():
    o = go("return JSON.stringify(await ib().plug.check());")
    assert "limit_price" in o and "net_liquidation" in o and "bid-ask" in o
    assert "10000" not in o and "APPLE" not in o and "C200" not in o


def test_only_the_screen_calls_the_draft_tools():
    for p in SRC.glob("*.js"):
        s = p.read_text(encoding="utf-8")
        if p.name != "44-plug-ibkr.js":
            assert "create_order_instruction" not in s and "delete_order_instruction" not in s
        if p.name not in ("40-trade.js", "62-trade-ui.js", "41-plug-vembit.js", "43-plug-mt5.js", "44-plug-ibkr.js"):
            assert not re.search(r"plug\??\.(open|close|cancel|protect)\(", s)
