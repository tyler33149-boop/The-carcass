// 43-plug-mt5.js: the MetaTrader 5 plug. MetaTrader's own connection runs on the customer's computer, so the
// page reaches it as host:metatrader5, and only inside the Claude desktop app on that computer.
// It looks at any account. It places, changes and closes on practice accounts only, because it hasn't been proven on a real
// terminal yet. Before every order the account is read again, and anything but a practice account stops it there.
// The order boxes are the ones MetaTrader itself lists (build 6230). An order is sent once, always. check() writes down what this terminal calls its reading boxes and answers, never a value,
// so a version that names things differently can be fixed.
// Field names below come from an open-source reader tested on a live terminal. Where a name isn't certain, more than one is
// tried, and what can't be found is left empty, never guessed.
const CX = window.CX = window.CX || {};
const K = CX.core, n = K.num, SERVER = "host:metatrader5";
const pick = (o, ...ks) => { for (const k of ks) { const v = n(o?.[k]); if (v != null) return v; } return null; };
const side = s => /^(sell|short)/i.test(String(s)) ? "sell" : "buy", iso = ms => new Date(ms).toISOString().slice(0, 19);
const stamp = v => { const s = String(v || "").trim().replace(/^(\d{4})\.(\d\d)\.(\d\d)/, "$1-$2-$3").replace(" ", "T"); return s ? Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/.test(s) ? s : s + "Z") || 0 : 0; };
const AWAY = new Set(["server_not_connected", "server_not_found", "selection_required", "no_mcp", "not_granted", "consent_required", "capability_disabled", "capability_removed", "not_in_manifest", "self_only"]);
const say = (c, m) => AWAY.has(c) ? "MetaTrader isn't reachable from here." : c === "approval_required" || c === "cancelled" ? "You didn't allow it, so nothing was read." : /401|unauthori/i.test(m) ? "MetaTrader didn't accept the key. Make a new one, put it in the settings file and restart both programs." : K.str(m, 240) || "MetaTrader didn't answer. Is it open?";
const PERIOD = { "15m": ["M15", 9e5], "1h": ["H1", 36e5], "4h": ["H4", 144e5], "1d": ["D1", 864e5] };
const TRADE = ["trade_send_market_order", "trade_close_single_position", "trade_modify_sl_tp", "trade_delete_order"], OTHER = ["chart_*", "*shell*", "write*", "edit*", "delete*", "create*", "replace*", "send_*", "tester_*"];
// Only a plain no counts as "nothing happened". Everything else might have gone through, so the account is looked at.
const SAID_NO = /not enough|insufficient|no money|invalid (?:stops|s\/l|volume|price|order|symbol|ticket|position|parameter|argument|fill|expiration|request)|market (?:is )?closed|disabled|not allowed|prohibited|rejected|is not available|unknown tool|not found|no changes|must be/i, UNCLEAR = /time[d ]?.?out|connection|network|may have|unknown (?:error|outcome)/i;
const RET_NO = new Set([10006, 10007, 10013, 10014, 10015, 10016, 10017, 10018, 10019, 10022, 10025, 10026, 10027, 10030, 10033, 10034, 10035, 10036, 10038, 10040, 10042, 10043, 10044, 10045, 10046]);
const lines = hide => JSON.stringify({ mcpServers: { metatrader5: { command: "npx", args: ["-y", "mcp-remote@0.18.3", "http://127.0.0.1:22346/mcp", "--header", "Authorization:${MT5_KEY}", ...[...hide, ...OTHER].flatMap(x => ["--ignore-tool", x])], env: { MT5_KEY: "Bearer PUT-YOUR-KEY-HERE" } } } }, null, 2);
const LOOK = lines(["trade_*"]), PRACTISE = lines(["trade_send_pending_order", "trade_close_by_position"]);

CX.plugs = CX.plugs || {};
CX.plugs.mt5 = function mt5(mcp) {
  const once = async (tool, input) => {
    let r; try { if (!mcp) throw { code: "no_mcp" }; r = await mcp.callTool(SERVER, tool, input || {}, { cache: false }); } catch (e) { throw { code: e?.code || "", say: say(e?.code, e?.message), off: AWAY.has(e?.code), retry: !!e?.retryable, ran: "no" }; }
    let p = r?.payload; if (typeof p === "string") { try { p = JSON.parse(p); } catch { /* plain words */ } }
    if (r?.isError || !K.obj(p) || p.ok === false || p.error) { const m = K.str(p?.error?.message || p?.error || p?.message || p, 240); throw { code: "tool_error", say: say("", m), said: m, ran: "no" }; }
    return p;
  };
  // MetaTrader ignores a box it doesn't know and sends back everything it has, so the names are checked before asking.
  const shapes = {}, fits = async (tool, keys) => { let p = shapes[tool]; if (p === undefined) { try { p = (await mcp.describeTool(SERVER, tool))?.inputSchema?.properties || null; } catch { p = null; } shapes[tool] = p; } if (p && Object.keys(p).length && keys.some(k => !(k in p))) throw { code: "shape", say: "Your MetaTrader version asks for this in a way the page doesn't know yet. Press Check MetaTrader below.", ran: "no" }; };
  const read = async (tool, input) => { if (input && mcp?.describeTool) await fits(tool, Object.keys(input)); try { return await once(tool, input); } catch (e) { if (!e.retry) throw e; await K.sleep(1200); return once(tool, input); } };
  const rows = (p, k) => { if (!Array.isArray(p?.[k])) throw { code: "shape", say: "MetaTrader answered in a way this page doesn't know.", ran: "no" }; return p[k]; };
  // one answer is shared by the calls made in the same breath
  const held = {}, soon = (k, fn, ms = 2500) => { const h = held[k]; if (h && Date.now() - h.at < ms) return h.p; const p = fn(); held[k] = { at: Date.now(), p }; p.catch(() => { if (held[k]?.p === p) delete held[k]; }); return p; };
  const money = () => soon("account", () => read("get_trading_account_info")), watch = () => soon("watch", async () => rows(await read("get_marketwatch_symbols"), "symbols")), live = () => soon("live", () => read("get_trading_open_positions"));
  // MetaTrader stamps everything in the broker's own time. The gap to world time is used only when it looks like a real one.
  const clock = () => soon("clock", async () => { const t = await read("get_time_information").catch(() => ({})), now = stamp(t.utc_time) || Date.now(), srv = stamp(t.trade_server_last_known_time), gap = Math.round((srv - now) / 18e5) * 18e5, sure = !!srv && Math.abs(gap) <= 5 * 36e5 && Math.abs(srv - now - gap) < 12e4; return { now, gap: sure ? gap : 0, sure }; }, 6e4);
  const range = async (tool, back, extra, key) => { const c = await clock(), ask = to => read(tool, { ...extra, datetime_from: iso(to - back), datetime_to: iso(to) }); let p; try { p = await ask(c.now + c.gap); } catch (e) { if (!(c.gap > 0) || !/datetime|range/i.test(e.said || "")) throw e; p = await ask(c.now); } return { list: rows(p, key), at: v => { const t = stamp(v); return t ? t - c.gap : 0; } }; };
  // what one whole step in price is worth in the account's own money, for this many lots
  const worth = (m, lots) => { const v = n(m?.tick_value), s = n(m?.tick_size); return v > 0 && s > 0 && lots > 0 ? v / s * lots : null; };
  // Can it place here? Works it out from a fresh answer and keeps the reason in plain words.
  const judge = p => {
    const a = K.obj(p?.account) || {}, t = K.obj(p?.terminal) || {}, demo = /^(demo|contest)$/i.test(String(a.type || ""));
    const why = !demo ? "real" : a.read_only === true ? "readonly" : !granted ? "notyet" : t.mcp_trade_allowed !== true || !me.takesOrders ? "off" : "";
    me.why = why; me.looks = !!why; return why;
  };
  const NO = { notyet: "This page isn't allowed to use MetaTrader's order buttons yet, so nothing was sent.", real: "This isn't a practice account, so nothing was sent. Placing here works on practice accounts only for now.", readonly: "This sign-in can only look, so nothing was sent.", off: "Placing isn't switched on in MetaTrader, so nothing was sent." };
  const guard = async () => { let p; try { p = await once("get_trading_account_info"); } catch (e) { throw { say: `Your account couldn't be read, so nothing was sent. ${e.say || ""}`.trim(), ran: "no" }; } const why = judge(p); if (why) throw { say: NO[why], ran: "no" }; };
  const write = async (tool, input) => {
    await guard(); for (const k of Object.keys(held)) delete held[k];
    let r; try { r = await mcp.callTool(SERVER, tool, input, { cache: false }); } catch (e) { const m = K.str(e?.message, 240), no = AWAY.has(e?.code) || ["approval_required", "blocked_by_policy", "bad_request"].includes(e?.code) || (e?.code === "tool_error" && SAID_NO.test(m) && !UNCLEAR.test(m)); throw { code: e?.code || "", say: say(e?.code, m), ran: no ? "no" : "unknown" }; }
    let p = r?.payload; if (typeof p === "string") { try { p = JSON.parse(p); } catch { /* plain words */ } }
    const code = K.obj(p) ? pick(p, "retcode", "result_retcode", "code") : null, bad = r?.isError || (K.obj(p) && (p.ok === false || p.error)) || RET_NO.has(code), m = K.str(p?.error?.message || p?.error || p?.message || p?.comment || (typeof p === "string" ? p : ""), 240);
    if (bad) throw { code: "tool_error", say: m || "MetaTrader said no.", ran: RET_NO.has(code) || (SAID_NO.test(m) && !UNCLEAR.test(m)) ? "no" : "unknown" };
    return p;
  };
  const ticket = id => { const v = Number(id); if (!Number.isSafeInteger(v) || v <= 0) throw { say: "This page can't name that trade safely. Use MetaTrader itself.", ran: "no" }; return v; };
  const row = async (id, list, what) => { let p; try { p = rows(await once("get_trading_open_positions"), list); } catch (e) { throw { say: e.say, ran: "no" }; } const x = p.find(x => String(x.position_id != null && list === "positions" ? x.position_id : x.order_id ?? x.ticket ?? "") === id); if (!x) throw { say: `That ${what} isn't there any more.`, ran: "no" }; return x; };
  // Which order buttons is this page allowed to use? A page whose list leaves them out (granted false) can only look.
  let boxes = false, granted = true; const findBoxes = async () => { granted = true; try { if (mcp.listTools) granted = JSON.stringify(await mcp.listTools()).includes(TRADE[0]); } catch { granted = false; }
    try { const p = (await mcp.describeTool(SERVER, TRADE[0]))?.inputSchema?.properties; boxes = !!p && ["symbol", "type", "volume", "sl", "tp", "comment"].every(k => k in p); } catch (e) { boxes = false; if (e?.code === "not_in_manifest") granted = false; } me.takesOrders = boxes; };
  const me = {
    id: "mt5", name: "MetaTrader 5", server: SERVER, lots: true, looks: true, why: "off", takesOrders: false, copy: LOOK, copyPractice: PRACTISE,
    how: { intro: "Carcass can look at your MetaTrader 5 account through the MetaTrader program on your own computer. For now, trades from here are for practice accounts only. Your password and key never leave that computer.",
      steps: ["In MetaTrader 5, sign in to a demo account to begin with.", "Open Tools, Options, AI Assistant, and set Trading to Disabled.", "Open Tools, Options, MCP. Tick Enable internal server and make an API key. Then close MetaTrader and open it again.", "Install Node from nodejs.org if this computer doesn't have it. The small bridge between the two programs needs it.", "In the Claude desktop app, open Settings, Developer, Edit Config, and add the lines below with your own key in them. Don't paste the key here or in a chat.", "Restart the Claude desktop app and open this page in it."],
      after: "This only works in the Claude desktop app on the computer MetaTrader runs on, not in a web browser or on a phone. The lines below also keep MetaTrader's order buttons locked away from Claude." },
    async status() { const [p] = await Promise.all([money(), findBoxes()]); if (p.terminal?.server_connected === false) throw { say: "MetaTrader is open, but it isn't signed in to your broker.", ran: "no" }; judge(p); return { connected: true, canTrade: !me.looks, currency: K.str(p.account?.currency, 6) }; },
    async account() {
      const p = await money(), a = K.obj(p.account); judge(p); if (!a) throw { code: "shape", say: "MetaTrader answered in a way this page doesn't know.", ran: "no" };
      const equity = n(a.equity), used = n(a.margin), type = String(a.type || "").toLowerCase();
      return { equity, cash: n(a.balance), free: pick(a, "margin_free", "free_margin", "margin_available") ?? (equity != null && used != null ? equity - used : null), pnl: n(a.profit), currency: K.str(a.currency, 6), halted: false, demo: /demo|contest/.test(type) };
    },
    async markets() { return (await watch()).map(m => ({ symbol: K.str(m.symbol, 32), name: K.str(m.description, 60) || K.str(m.symbol, 32), kind: K.str(m.currency_profit, 6), open: !/disabled|close only/i.test(`${m.trade_mode_name ?? ""} ${m.trade_mode ?? ""}`) && n(m.trade_mode) !== 0, maxLeverage: null, minMargin: null, maxMargin: null, perLot: worth(m, 1), minLots: n(m.volume_min), maxLots: n(m.volume_max), stepLots: n(m.volume_step), gap: (n(m.trade_stops_level) || 0) * (n(m.point) || 0) })).filter(m => m.symbol); },
    async quote(symbol) { const m = (await watch()).find(x => x.symbol === symbol), v = n(m?.bid) || n(m?.last); if (!(v > 0)) throw { code: "no_price", say: `MetaTrader has no price for ${symbol}. Add it to Market Watch.`, ran: "no" }; return { price: v, ask: n(m.ask), change: null, high: null, low: null, at: 0 }; },
    async candles(symbol, interval, limit = 120) { const [period, ms] = PERIOD[interval] || PERIOD["1h"], r = await range("get_chart_history", limit * ms * 2.5, { symbol, period, limit: Math.ceil(limit * 3) }, "history"); return r.list.map(x => ({ t: r.at(x.time), o: n(x.open), h: n(x.high), l: n(x.low), c: n(x.close) })).filter(x => x.t && x.c > 0).sort((a, b) => a.t - b.t).slice(-limit); },
    async positions() {
      const [p, w, c] = await Promise.all([live(), watch().catch(() => []), clock()]);
      return rows(p, "positions").map(x => {
        const lots = pick(x, "open_volume", "volume", "volume_current"), entry = pick(x, "open_price", "price_open"), price = pick(x, "current_price", "price_current"), profit = n(x.profit), t = stamp(x.open_time), sd = side(x.type);
        let per = worth(w.find(m => m.symbol === x.symbol), lots); const should = per && entry && price ? (sd === "sell" ? -1 : 1) * (price - entry) * per : null;
        if (should != null && profit != null && Math.abs(should - profit) > Math.max(1, Math.abs(profit) * 0.25)) per = null;   // the sum doesn't match MetaTrader's own, so don't show ours
        const pos = v => v > 0 ? v : null;
        return { id: String(x.position_id ?? x.ticket ?? ""), symbol: K.str(x.symbol, 32), side: sd, lots, margin: null, leverage: null, entry, price, liq: null, stop: pos(pick(x, "sl", "stop_loss")), target: pos(pick(x, "tp", "take_profit")), stopUnknown: !["sl", "stop_loss"].some(k => k in x), perPoint: per, pnl: profit, openedAt: t && c.sure ? t - c.gap : 0 };
      });
    },
    async orders() { return rows(await live(), "orders").map(x => ({ id: String(x.order_id ?? x.ticket ?? ""), symbol: K.str(x.symbol, 32), side: side(x.type), type: K.str(x.type, 24), price: pick(x, "price_open", "open_price"), lots: pick(x, "volume_current", "volume_initial"), margin: null, leverage: null, status: K.str(x.state, 20) })); },
    async closed(limit = 100) {
      const get = days => range("get_trading_history_positions", days * 864e5, { limit: 1000 }, "positions"); let r = await get(30); if (r.list.length >= 1000) r = await get(2); if (r.list.length >= 1000) throw { say: "Too many past trades to read at once.", ran: "no" };
      return r.list.map(x => ({ id: String(x.position_id ?? ""), symbol: K.str(x.symbol, 32), side: side(x.type), lots: pick(x, "close_volume", "open_volume"), margin: null, leverage: null, entry: n(x.open_price), exit: n(x.close_price), pnl: n(x.profit) == null ? null : n(x.profit) + (pick(x, "swap", "swaps") || 0) + (pick(x, "commission", "commissions") || 0), openedAt: r.at(x.open_time), closedAt: r.at(x.close_time), reason: K.str(x.close_reason, 30) })).filter(x => x.closedAt).sort((a, b) => b.closedAt - a.closedAt).slice(0, limit);
    },
    // ---- orders, on practice accounts only. Called only from a tap (62-trade-ui.js). No agent has a way in.
    open: async (t, key) => { if (!(t.lots > 0) || !(t.stop > 0)) throw { say: "A trade here needs lots and a stop.", ran: "no" }; return write("trade_send_market_order", { symbol: t.symbol, type: t.side === "sell" ? "sell" : "buy", volume: t.lots, sl: t.stop, ...(t.target ? { tp: t.target } : {}), comment: String(key || "").slice(0, 31) }); },
    close: async id => { const x = await row(id, "positions", "trade"); return write("trade_close_single_position", { symbol: x.symbol, position_ticket: ticket(id) }); },
    // MetaTrader refuses a value that is already set, so only what changed is sent
    protect: async (id, stop, target) => { const x = await row(id, "positions", "trade"), was = (a, b) => pick(x, a, b) || 0, off = (v, w) => v > 0 && Math.abs(v - w) > Math.abs(w) * 1e-7, out = { ...(off(stop, was("sl", "stop_loss")) ? { sl: stop } : {}), ...(off(target, was("tp", "take_profit")) ? { tp: target } : {}) }; if (!Object.keys(out).length) throw { say: "Those are the same as before, so there was nothing to change.", ran: "no" }; return write("trade_modify_sl_tp", { symbol: x.symbol, position_ticket: ticket(id), ...out }); },
    cancel: async id => { const x = await row(id, "orders", "order"); return write("trade_delete_order", { symbol: x.symbol, order_ticket: ticket(id) }); },
    // Names only: which buttons this MetaTrader has, what each asks for and what it calls its answers. No values are kept.
    async check() {
      const out = { inputs: {}, answers: {} }, names = (v, d = 0) => Array.isArray(v) ? [v.length ? names(v[0], d + 1) : "empty"] : K.obj(v) && d < 5 ? Object.fromEntries(Object.keys(v).slice(0, 80).map(k => [k, names(v[k], d + 1)])) : v === null ? "null" : typeof v;
      for (const t of CX.plugs.mt5.tools) { try { out.inputs[t] = (await mcp.describeTool(SERVER, t))?.inputSchema || null; } catch (e) { out.inputs[t] = "not shown: " + K.str(e?.code, 40); } }
      for (const [k, f] of [["account", money], ["markets", watch], ["open", live], ["time", () => read("get_time_information")]]) { try { out.answers[k] = names(await f()); } catch (e) { out.answers[k] = "no answer: " + K.str(e?.code, 40); } }
      return out;
    },
  };
  return me;
};
CX.plugs.mt5.tools = ["get_trading_account_info", "get_trading_open_positions", "get_trading_history_positions", "get_marketwatch_symbols", "get_chart_history", "get_time_information", ...TRADE];
