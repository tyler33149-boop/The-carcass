"""The MetaTrader 5 plug: it places on practice accounts only, says what it can't see, and never guesses (live/team/43 and 62)."""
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
  s.mcp = { ...(s.lists ? { async listTools() { return [{ server: 'host:metatrader5', tools: s.lists.map(name => ({ name })) }]; } } : {}), async describeTool(sv, t) { if (/^trade_/.test(t) && s.armed && !s.noTools) return { inputSchema: { properties: Object.fromEntries(['symbol', 'type', 'volume', 'sl', 'tp', 'comment'].map(k => [k, {}])) } }; if (/^trade_/.test(t)) throw Object.assign(new Error('x'), { code: 'not_in_manifest' }); return { inputSchema: { type: 'object', properties: Object.fromEntries((s.props || props[t] || []).map(k => [k, {}])) } }; },
    async callTool(sv, t, i) { s.calls.push([sv, t, i]); if (s.off) throw Object.assign(new Error('no'), { code: 'server_not_connected' });
      const R = p => ({ payload: JSON.stringify({ ok: true, ...p }) });
      if (t === 'get_trading_account_info') return R({ account: { balance: 5000, equity: 5010, margin: 110, profit: 10, currency: s.currency || 'USD', type: s.type ?? 'demo', read_only: !!s.readonly, broker: 'B', login: '123456' }, terminal: { build: 6410, server_connected: s.signed !== false, mcp_trade_allowed: 'allowed' in s ? s.allowed : !!s.armed } });
      if (t === 'get_marketwatch_symbols') return R({ symbols: [{ symbol: 'EURUSDp', description: 'Euro vs US Dollar', bid: 1.101, ask: 1.1012, tick_size: 0.00001, tick_value: s.tick || 1, trade_mode: 4, volume_min: 0.01, volume_max: 50, volume_step: 0.01, trade_stops_level: 10, point: 0.00001 }, { symbol: 'OLD', description: 'Shut', bid: 0, trade_mode: 0 }] });
      if (t === 'get_time_information') return R({ utc_time: isoAt(Date.now()), trade_server_last_known_time: isoAt(s.server) });
      if (t === 'get_trading_open_positions') return R({ positions: s.open, orders: [{ order_id: '9', symbol: 'EURUSDp', type: 'sell limit', price_open: 1.2, volume_current: 0.2, state: 'placed' }] });
      if (t === 'get_chart_history') { if (s.strict && Date.parse(i.datetime_to + 'Z') > Date.now() + 6e4) return { payload: { ok: false, error: 'invalid datetime range' } }; return R({ history: s.empty ? [] : Array.from({ length: i.limit }, (_, k) => ({ time: isoAt(s.server - (i.limit - k) * 36e5), open: 1, high: 2, low: 0.5, close: 1 + k / 1000 })) }); }
      if (t === 'get_trading_history_positions') return R({ positions: [{ position_id: '1', symbol: 'EURUSDp', type: 'sell', open_volume: 0.1, close_volume: 0.1, open_price: 1.1, close_price: 1.102, profit: -20, swap: -1, commission: -2, open_time: isoAt(s.server - 6e6), close_time: isoAt(s.server - 6e4) }] });
      if (/^trade_/.test(t) && s.armed) { if (s.answer) return { payload: s.answer }; if (t === 'trade_send_market_order') s.open.push({ position_id: '501', symbol: i.symbol, type: i.type, open_volume: i.volume, open_price: 1.1012, current_price: 1.101, sl: i.sl, tp: i.tp || 0, profit: -2, open_time: isoAt(s.server) }); if (s.lost) throw Object.assign(new Error('gone'), { code: 'upstream_error' }); return R({ retcode: 10009 }); }
      throw Object.assign(new Error('no such tool'), { code: 'tool_error' }); } };
  s.sent = () => s.calls.filter(c => /^trade_/.test(c[1])).map(c => [c[1], c[2]]); s.plug = CX.plugs.mt5(s.mcp); return s;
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


PRACTICE = "{ armed: true, open: [] }"
LOTS = "{ symbol: 'EURUSDp', side: 'buy', lots: 0.1, stop: 1.0962, target: 1.112 }"
WRITES = "trade_send_market_order", "trade_close_single_position", "trade_modify_sl_tp", "trade_delete_order"


def ready(opts, extra=""):
    return go(f"const v = mt5({opts}); await v.plug.status(); {extra} const saved = []; const r = await TR.place({{ plug: v.plug, ticket: {LOTS}, seen: 1.1012, limits: {{}}, wait: 1, save: async p => {{ saved.push(p.status); }} }}); return {{ r, saved, sent: v.sent() }};")


def test_a_practice_order_is_sent_once_with_metatraders_own_box_names():
    o = ready(PRACTICE)
    assert o["r"]["state"] == "placed" and o["saved"] == ["placing", "placed"] and len(o["sent"]) == 1
    tool, box = o["sent"][0]
    assert tool == "trade_send_market_order" and len(box.pop("comment")) <= 31
    assert box == {"symbol": "EURUSDp", "type": "buy", "volume": 0.1, "sl": 1.0962, "tp": 1.112}


@pytest.mark.parametrize("how", ["type: 'real'", "type: ''", "readonly: true", "allowed: false", "allowed: null", "noTools: true", "lists: ['get_trading_account_info']"])
def test_nothing_is_ever_sent_unless_it_is_plainly_a_practice_account_with_trading_on(how):
    o = ready("{ armed: true, open: [], " + how + " }")
    assert o["r"]["state"] == "blocked" and o["sent"] == [] and o["saved"] == []


def test_switching_to_a_real_account_at_the_last_moment_stops_every_button():
    o = go("const v = mt5({ armed: true }); await v.plug.status(); const could = !v.plug.looks; v.type = 'real'; const say = []; for (const f of [() => v.plug.open({ symbol: 'EURUSDp', side: 'buy', lots: 0.1, stop: 1.09 }, 'k'), () => v.plug.close('77'), () => v.plug.protect('77', 1.09, null), () => v.plug.cancel('9')]) say.push(await f().catch(e => [e.ran, e.say])); return { could, say, sent: v.sent() };")
    assert o["could"] is True and o["sent"] == []
    assert all(x[0] == "no" and "practice" in x[1] for x in o["say"])


def test_closing_changing_and_cancelling_name_the_right_trade():
    o = go("const v = mt5({ armed: true }); await v.plug.status(); await v.plug.protect('77', 1.097, null); await v.plug.close('77'); await v.plug.cancel('9'); const same = await v.plug.protect('77', 1.095, null).catch(e => e.ran); return { sent: v.sent(), same };")
    assert o["sent"] == [["trade_modify_sl_tp", {"symbol": "EURUSDp", "position_ticket": 77, "sl": 1.097}], ["trade_close_single_position", {"symbol": "EURUSDp", "position_ticket": 77}], ["trade_delete_order", {"symbol": "EURUSDp", "order_ticket": 9}]]
    assert o["same"] == "no"   # MetaTrader refuses unchanged values, so nothing is sent


@pytest.mark.parametrize("answer, state", [("{ ok: false, error: 'not enough money' }", "refused"), ("{ ok: false, retcode: 10018 }", "refused"), ("{ ok: false, retcode: 10012, error: 'request timeout' }", "unsure"), ("{ ok: false, error: 'something odd' }", "unsure")])
def test_only_a_plain_no_counts_as_never_placed(answer, state):
    o = ready("{ armed: true, open: [], answer: " + answer + " }")
    assert o["r"]["state"] == state and len(o["sent"]) == 1


def test_a_lost_answer_is_found_in_the_account():
    o = ready("{ armed: true, open: [], lost: true }")
    assert o["r"]["state"] == "placed" and len(o["sent"]) == 1


def lots(ticket, market="", rest=""):
    base = "symbol: 'EURUSDp', name: 'Euro', open: true, perLot: 100000, minLots: 0.01, maxLots: 5, stepLots: 0.01, gap: 0.0005"
    return go(f"const c = TR.check({{ symbol: 'EURUSDp', side: 'buy', lots: 0.1, stop: 1.0962, {ticket} }}, {{ market: {{ {base}, {market} }}, price: 1.1012, account: {{ equity: 5000, free: 4900, currency: 'CAD' }}, positions: [], limits: {{}}, lostToday: 0, {rest} }}); return {{ ...c, words: TR.words(c) }};")


def test_lots_are_turned_into_what_you_could_lose():
    o = lots("target: 1.1112")
    assert o["ok"] and round(o["loss"], 2) == 50 and round(o["gain"], 2) == 100
    text = " ".join(o["words"])
    assert "0.1 lots" in text and "50.00 CAD" in text and "$" not in text and "commission" in text and "put up" not in text.split("A fast")[0]


@pytest.mark.parametrize("ticket, market, rest, says", [
    ("lots: 0.015", "", "", "steps of 0.01"), ("lots: 0.001", "", "", "smallest"), ("lots: 9", "", "", "largest"), ("lots: null", "", "", "how many lots"),
    ("stop: 1.1011", "", "", "at least"), ("stop: 0", "", "", "Set a stop"), ("lots: 1", "", "", "Use fewer lots"), ("", "perLot: null", "", "can't be worked out"),
    ("", "", "positions: [{ id: '1', symbol: 'EURUSDp' }]", "close that one first"), ("lots: 3, stop: 1.1006", "", "", "times your whole account")])
def test_lots_that_break_a_rule_are_stopped(ticket, market, rest, says):
    o = lots(ticket, market, rest)
    assert not o["ok"] and any(says in p for p in o["problems"]), o["problems"]


def test_it_reads_with_reading_tools_only_and_the_order_buttons_are_locked_to_begin_with():
    o = go("const v = mt5(); await v.plug.check(); return { called: v.calls.map(c => c[1]), servers: [...new Set(v.calls.map(c => c[0]))], look: v.plug.copy, practise: v.plug.copyPractice };")
    assert all(t.startswith("get_") for t in o["called"]) and o["servers"] == ["host:metatrader5"]
    assert "trade_*" in json.loads(o["look"])["mcpServers"]["metatrader5"]["args"] and "PUT-YOUR-KEY-HERE" in o["look"]
    args = json.loads(o["practise"])["mcpServers"]["metatrader5"]["args"]
    assert "trade_*" not in args and "trade_send_pending_order" in args and not set(WRITES) & set(args)


def test_only_a_tap_can_reach_the_order_buttons():
    for f in SRC.glob("*.js"):
        if f.name not in ("40-trade.js", "41-plug-vembit.js", "43-plug-mt5.js", "62-trade-ui.js"):
            assert "trade_send" not in f.read_text() and "plug.open(" not in f.read_text(), f.name


def test_the_check_keeps_names_and_no_values():
    text = json.dumps(go("return mt5().plug.check();"))
    assert "open_price" in text and "datetime_from" in text and "tick_value" in text
    for private in ("5010", "123456", "EURUSDp", "1.095"):
        assert private not in text


def test_trader_cannot_prepare_a_trade_where_it_can_only_look():
    names = go("const t = p => CX.traderTools(p, {}, { id: 'j' }, () => {}).tools(() => {}).map(x => x.name); return { look: t(mt5().plug), practise: await (async () => { const v = mt5({ armed: true }); await v.plug.status(); return t(v.plug); })(), trade: t(vembit().plug) };")
    assert "prepare_trade" not in names["look"] and "read_market" in names["look"] and "prepare_trade" in names["trade"] and "prepare_trade" in names["practise"]


def test_the_trading_screen_keeps_every_part_it_is_called_by():
    o = go("return ['plug', 'ready', 'on', 'use', 'refresh', 'pick', 'tick', 'enter', 'draw', 'ticket', 'press', 'review', 'load', 'start'].filter(k => typeof CX.tradeUI[k] !== 'function');")
    assert o == []


@pytest.mark.parametrize("how", ["{ armed: true }", "{}"])
def test_every_reading_still_works_after_connecting(how):
    o = go(f"const p = mt5({how}).plug, out = {{}}; await p.status(); for (const k of ['account', 'positions', 'orders', 'closed', 'markets']) out[k] = !!(await p[k]()); out.q = !!(await p.quote('EURUSDp')); out.c = (await p.candles('EURUSDp', '1h', 20)).length; return out;")
    assert o == {"account": True, "positions": True, "orders": True, "closed": True, "markets": True, "q": True, "c": 20}


def test_a_page_without_the_order_buttons_says_so_and_unlocks_when_it_gets_them():
    o = go("const why = async x => { const p = mt5({ armed: true, ...x }).plug; await p.status(); return [p.why, p.looks]; }; return [await why({ lists: ['get_trading_account_info'] }), await why({ lists: ['trade_send_market_order'] }), await why({ noTools: true })];")
    assert o == [["notyet", True], ["", False], ["notyet", True]]   # the pretend terminal says not_in_manifest
