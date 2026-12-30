"""The MetaTrader 5 plug: it only looks, it says what it can't see, and it never guesses (live/team/43 and 62)."""
import json

import pytest

from tests.team_js import NODE, SRC, run

pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")

# a pretend terminal, with the field names an open-source reader found on a live one. Broker time runs two hours ahead.
FAKE = r"""
const two = 72e5, isoAt = ms => new Date(ms).toISOString().slice(0, 19);
function mt5(o = {}) {
  const s = { calls: [], server: Date.now() + two, open: [{ position_id: '77', symbol: 'EURUSDp', type: 'buy', open_volume: 0.1, open_price: 1.1, current_price: 1.101, sl: 1.095, tp: 0, profit: 10, open_time: isoAt(Date.now() + two - 36e5) }], ...o };
  const props = { get_chart_history: ['symbol', 'period', 'datetime_from', 'datetime_to', 'limit'], get_trading_history_positions: ['symbol', 'datetime_from', 'datetime_to', 'limit'] };
  s.mcp = { async describeTool(sv, t) { if (/^trade_/.test(t)) throw Object.assign(new Error('x'), { code: 'not_in_manifest' }); return { inputSchema: { type: 'object', properties: Object.fromEntries((s.props || props[t] || []).map(k => [k, {}])) } }; },
    async callTool(sv, t, i) { s.calls.push([sv, t, i]); if (s.off) throw Object.assign(new Error('no'), { code: 'server_not_connected' });
      const R = p => ({ payload: JSON.stringify({ ok: true, ...p }) });
      if (t === 'get_trading_account_info') return R({ account: { balance: 5000, equity: 5010, margin: 110, profit: 10, currency: s.currency || 'USD', type: s.type || 'demo', broker: 'B', login: '123456' }, terminal: { build: 6410, server_connected: s.signed !== false } });
      if (t === 'get_marketwatch_symbols') return R({ symbols: [{ symbol: 'EURUSDp', description: 'Euro vs US Dollar', bid: 1.101, ask: 1.1012, tick_size: 0.00001, tick_value: s.tick || 1, trade_mode: 4 }, { symbol: 'OLD', description: 'Shut', bid: 0, trade_mode: 0 }] });
      if (t === 'get_time_information') return R({ utc_time: isoAt(Date.now()), trade_server_last_known_time: isoAt(s.server) });
      if (t === 'get_trading_open_positions') return R({ positions: s.open, orders: [{ order_id: '9', symbol: 'EURUSDp', type: 'sell limit', price_open: 1.2, volume_current: 0.2, state: 'placed' }] });
      if (t === 'get_chart_history') { if (s.strict && Date.parse(i.datetime_to + 'Z') > Date.now() + 6e4) return { payload: { ok: false, error: 'invalid datetime range' } }; return R({ history: s.empty ? [] : Array.from({ length: i.limit }, (_, k) => ({ time: isoAt(s.server - (i.limit - k) * 36e5), open: 1, high: 2, low: 0.5, close: 1 + k / 1000 })) }); }
      if (t === 'get_trading_history_positions') return R({ positions: [{ position_id: '1', symbol: 'EURUSDp', type: 'sell', open_volume: 0.1, close_volume: 0.1, open_price: 1.1, close_price: 1.102, profit: -20, swap: -1, commission: -2, open_time: isoAt(s.server - 6e6), close_time: isoAt(s.server - 6e4) }] });
      throw Object.assign(new Error('no such tool'), { code: 'tool_error' }); } };
  s.plug = CX.plugs.mt5(s.mcp); return s;
}
"""


def go(body):
    return run(body, FAKE)


def test_it_reads_the_account_and_knows_practice_money():
    a = go("const v = mt5(); return { a: await v.plug.account(), s: await v.plug.status() };")
    assert a["a"] == {"equity": 5010, "cash": 5000, "free": 4900, "pnl": 10, "currency": "USD", "halted": False, "demo": True}
    assert a["s"]["canTrade"] is False
    assert go("return (await mt5({ type: 'real' }).plug.account()).demo;") is False


def test_an_open_trade_is_in_lots_with_what_the_stop_would_cost():
    o = go("const p = (await mt5().plug.positions())[0]; return { ...p, words: TR.risk(p), old: Date.now() - p.openedAt };")
    assert o["lots"] == 0.1 and o["margin"] is None and o["target"] is None
    assert "1.095" in o["words"] and "lose about $50.00" in o["words"]   # 0.005 / 0.00001 x $1 x 0.1 lots
    assert abs(o["old"] - 3600e3) < 5000   # broker time turned into real time


def test_a_sum_that_does_not_match_metatraders_own_is_not_shown():
    assert "$" not in go("return TR.risk((await mt5({ tick: 40 }).plug.positions())[0]);")


def test_a_stop_it_cannot_see_is_not_called_a_missing_stop():
    base = "position_id: '1', symbol: 'EURUSDp', type: 'sell', open_volume: 1, open_price: 1.1, profit: 0"
    assert "didn't say" in go(f"return TR.risk((await mt5({{ open: [{{ {base} }}] }}).plug.positions())[0]);")
    assert go(f"return TR.risk((await mt5({{ open: [{{ {base}, sl: 0 }}] }}).plug.positions())[0]);").startswith("No stop")


def test_past_trades_count_fees_and_waiting_orders_know_their_side():
    o = go("const v = mt5(); return { c: await v.plug.closed(), o: await v.plug.orders() };")
    assert o["c"][0]["pnl"] == -23 and o["c"][0]["side"] == "sell"
    assert o["o"][0]["side"] == "sell" and o["o"][0]["lots"] == 0.2


def test_prices_ask_for_a_range_and_try_again_when_broker_time_is_refused():
    o = go("const v = mt5({ strict: true }); const c = await v.plug.candles('EURUSDp', '1h', 120); return { n: c.length, last: c[119].c, asks: v.calls.filter(x => x[1] === 'get_chart_history').map(x => x[2]) };")
    assert o["n"] == 120 and o["last"] == pytest.approx(1.359) and len(o["asks"]) == 2
    assert set(o["asks"][0]) == {"symbol", "period", "datetime_from", "datetime_to", "limit"} and o["asks"][0]["period"] == "H1"


def test_a_weekend_clock_is_not_mistaken_for_a_time_zone():
    o = go("const v = mt5({ server: Date.now() - 40 * 36e5 }); await v.plug.candles('EURUSDp', '1h', 20); return v.calls.find(x => x[1] === 'get_chart_history')[2].datetime_to;")
    assert go(f"return Math.abs(Date.parse({o!r} + 'Z') - Date.now()) < 60000;")


def test_a_version_with_other_box_names_is_never_asked_blind():
    # MetaTrader ignores a box it doesn't know and sends everything, so nothing may be sent
    o = go("const v = mt5({ props: ['sym', 'from'] }); const e = await v.plug.candles('EURUSDp', '1h', 20).catch(e => e); return { say: e.say, asked: v.calls.some(x => x[1] === 'get_chart_history') };")
    assert o["asked"] is False and "Check MetaTrader" in o["say"]


@pytest.mark.parametrize("how, off, says", [("{ off: true }", True, "isn't reachable"), ("{ signed: false }", False, "isn't signed in to your broker")])
def test_it_says_plainly_when_it_cannot_connect(how, off, says):
    o = go(f"return mt5({how}).plug.status().catch(e => ({{ off: !!e.off, say: e.say }}));")
    assert o["off"] is off and says in o["say"]


def test_it_can_only_look():
    src = (SRC / "43-plug-mt5.js").read_text(encoding="utf-8")
    o = go("const v = mt5(); await v.plug.check(); const names = Object.keys(v.plug); const r = await TR.place({ plug: v.plug, ticket: good, seen: 1, save: async () => {} }); return { names, r, tools: CX.plugs.mt5.tools, called: v.calls.map(c => c[1]), servers: [...new Set(v.calls.map(c => c[0]))] };")
    assert not {"open", "close", "protect", "cancel"} & set(o["names"])
    assert o["r"]["state"] == "blocked" and o["servers"] == ["host:metatrader5"]
    assert all(t.startswith("get_") for t in o["tools"] + o["called"])
    assert '"trade_*"' in src and "Bearer PUT-YOUR-KEY-HERE" in src   # the bridge keeps the order buttons locked too


def test_the_check_keeps_names_and_no_values():
    text = json.dumps(go("return mt5().plug.check();"))
    assert "open_price" in text and "datetime_from" in text and "tick_value" in text
    for private in ("5010", "123456", "EURUSDp", "1.095"):
        assert private not in text


def test_trader_cannot_prepare_a_trade_where_it_can_only_look():
    names = go("const t = p => CX.traderTools(p, {}, { id: 'j' }, () => {}).tools(() => {}).map(x => x.name); return { look: t(mt5().plug), trade: t(vembit().plug) };")
    assert "prepare_trade" not in names["look"] and "read_market" in names["look"] and "prepare_trade" in names["trade"]
