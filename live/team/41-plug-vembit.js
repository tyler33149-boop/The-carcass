// 41-plug-vembit.js: the Vembit plug. It uses the viewer's own Vembit connection in claude.ai, so every customer trades
// their own account and Carcass never holds a key. Reading may be tried twice. An order is sent once, always.
const CX = window.CX = window.CX || {};
const K = CX.core, n = K.num, SERVER = "Vembit";
const side = s => /^(short|sell)$/i.test(String(s)) ? "sell" : "buy", when = v => typeof v === "number" ? v : v ? Date.parse(v) || 0 : 0;
const pick = (o, ...ks) => { for (const k of ks) { const v = n(o?.[k]); if (v != null) return v; } return null; };
// These refusals happen before the platform is asked. Anything else might have gone through, a tool error included:
// a gateway failure comes back as one too, so only wording that is plainly the platform's own no counts as "never ran".
const SAID_NO = /insufficient|not enough|minimum|at least|maximum|at most|exceed|market (?:is )?closed|halted|invalid|must be|unknown symbol|not (?:supported|allowed)|no longer offers/i, UNCLEAR = /unknown outcome|outcome unknown|time[d ]? ?out|gateway|cloudflare|\b5\d\d\b|may have|network|connection/i;
const refused = m => SAID_NO.test(m) && !UNCLEAR.test(m);
const NEVER_RAN = new Set(["needs_reauth", "server_not_connected", "selection_required", "server_not_found", "not_in_manifest", "blocked_by_policy", "self_only", "approval_required", "bad_request", "not_granted",
  "capability_disabled", "capability_removed", "consent_required", "no_mcp"]);
const CONNECT = new Set(["server_not_connected", "server_not_found", "selection_required", "no_mcp", "not_granted", "consent_required", "capability_disabled", "capability_removed"]);
const say = e => { const c = e?.code; return CONNECT.has(c) ? "Vembit isn't connected yet." : c === "needs_reauth" ? "Vembit needs you to sign in again: claude.ai, Settings, Connectors."
  : c === "not_in_manifest" || c === "blocked_by_policy" ? "This page isn't allowed to do that with Vembit." : c === "approval_required" ? "You didn't allow it, so nothing was sent." : c === "rate_limited" ? "Vembit is busy. Wait a minute."
  : K.str(e?.message, 240) || "Vembit didn't answer."; };
CX.plugs = CX.plugs || {};
// Shared by the plugs. names(): what an answer calls its boxes, never what is in them; a key that looks like a holding is hidden too.
CX.plugKit = { NEVER_RAN, CONNECT, names: (v, d = 0) => Array.isArray(v) ? [v.length ? CX.plugKit.names(v[0], d + 1) : "empty"] : K.obj(v) && d < 5 ? Object.fromEntries(Object.keys(v).slice(0, 80).map(k => [/^[A-Z.]{1,6}$|\d{4}/.test(k) ? "(hidden)" : k, CX.plugKit.names(v[k], d + 1)])) : v === null ? "null" : typeof v };
CX.plugs.vembit = function vembit(mcp) {
  const wrap = (e, write) => ({ code: e?.code || "", say: say(e), off: CONNECT.has(e?.code) || e?.code === "needs_reauth", retry: !!e?.retryable, wait: e?.retryAfterMs, ran: write ? (NEVER_RAN.has(e?.code) || (e?.code === "tool_error" && refused(String(e?.message || ""))) ? "no" : "unknown") : "no" });
  const send = async (tool, input, write) => {
    if (!mcp) throw wrap({ code: "no_mcp" }, write);
    let r; try { r = await mcp.callTool(SERVER, tool, input || {}, { cache: false }); } catch (e) { throw wrap(e, write); }
    let p = r?.payload; if (typeof p === "string") { try { p = JSON.parse(p); } catch { /* plain words */ } }
    if (r?.isError || (K.obj(p) && (p.error || p.ok === false))) { const said = K.str(p?.message || p?.error?.message || p?.error || p, 240); throw { code: "tool_error", say: said || "Vembit gave an error.", ran: !write || refused(said) ? "no" : "unknown" }; }
    return p;
  };
  const read = async (tool, input) => { try { return await send(tool, input, false); } catch (e) { if (!e.retry) throw e; await K.sleep(Math.min(e.wait || 1200, 5000)); return send(tool, input, false); } };
  const write = (tool, input) => send(tool, input, true);
  const rows = (p, k) => Array.isArray(p) ? p : Array.isArray(p?.[k]) ? p[k] : null;
  const must = (p, k) => { const r = rows(p, k); if (!r) throw { code: "shape", say: "Vembit answered in a way this page doesn't know.", ran: "no" }; return r; };
  let list = null, listAt = 0;
  return {
    id: "vembit", name: "Vembit", server: SERVER,
    how: { intro: "Carcass works through your own Vembit account. It never sees your password and it can't take money out.", steps: ["Open an account at Vembit if you don't have one. It has to be your own: Vembit doesn't allow shared accounts.", "In claude.ai, open Settings, then Connectors, and connect Vembit.", "Come back here and press the button."] },
    async status() { const p = await read("check_connection"); return { connected: !!p?.connected, canTrade: /trad/i.test(String(p?.access || "")), halted: !!(p?.tradingHalted || p?.apiTradingHalted), ending: K.str(p?.connectionSuffix, 8), currency: K.str(p?.currency, 6) || "USD" }; },
    async account() {
      const [a, s] = await Promise.all([read("get_account"), read("check_connection")]), o = K.obj(a?.account) || a || {};
      const free = pick(o, "available", "freeCash", "free", "freeMargin", "availableCash") ?? pick(s, "available"), cash = pick(o, "cash", "balance", "cashBalance"), pnl = pick(o, "unrealizedPnl", "unrealisedPnl", "unrealizedPnL", "openPnl", "pnl");
      return { equity: pick(o, "equity", "totalEquity") ?? (cash != null ? cash + (pnl || 0) : null), cash, free, pnl, currency: K.str(o.currency || s?.currency, 6) || "USD", halted: !!(o.tradingHalted || s?.tradingHalted || s?.apiTradingHalted) };
    },
    async markets() { if (list && Date.now() - listAt < 300e3) return list; const p = must(await read("list_markets"), "markets"); listAt = Date.now();
      return list = p.map(m => ({ symbol: K.str(m.symbol || m.slug, 24), name: K.str(m.name, 60) || K.str(m.symbol, 24), kind: K.str(m.class, 20), open: m.open !== false, maxLeverage: n(m.maxLeverage), minMargin: n(m.minMargin), maxMargin: n(m.maxMargin) })).filter(m => m.symbol); },
    async quote(symbol) { symbol = String(symbol).toUpperCase(); const p = must(await read("get_ticker", { symbols: symbol }), "tickers"), q = p.find(x => (x.symbol || x.slug) === symbol), v = n(q?.price); if (!(v > 0)) throw { code: "no_price", say: `Vembit has no price for ${symbol} right now.`, ran: "no" }; return { price: v, change: n(q.change24h), high: n(q.high24h), low: n(q.low24h), at: when(q.at) }; },
    async candles(symbol, interval, limit, end) { const p = must(await read("get_candles", { symbol, interval, limit: Math.min(500, limit || 120), ...(end ? { end } : {}) }), "candles"); return p.map(x => ({ t: when(x.t ?? x.time), o: n(x.o ?? x.open), h: n(x.h ?? x.high), l: n(x.l ?? x.low), c: n(x.c ?? x.close) })).filter(x => x.t && x.c > 0).sort((a, b) => a.t - b.t); },
    // Years of days, 500 at a time and one page after another: Vembit asks for no side-by-side history reads.
    async history(symbol, from, tell) { let out = [], end; for (let i = 0; i < 12; i++) { let p; try { p = await this.candles(symbol, "1d", 500, end); } catch (e) { if (out.length < 500) throw e; break; } p = p.filter(x => !out.length || x.t < out[0].t); if (!p.length) break; out = [...p, ...out]; tell?.(out.length); if (out[0].t <= from) break; end = out[0].t; } return out; },
    async positions() { return must(await read("list_positions"), "positions").map(x => ({ id: String(x.id), symbol: K.str(x.symbol || x.slug, 24), side: side(x.side), margin: n(x.margin), leverage: n(x.leverage), entry: pick(x, "entry", "entryPrice"), price: pick(x, "price", "mark", "markPrice", "currentPrice"), liq: pick(x, "liq", "liquidationPrice"), stop: pick(x, "sl", "stopLoss"), target: pick(x, "tp", "takeProfit"), pnl: pick(x, "pnl", "unrealizedPnl", "unrealisedPnl"), openedAt: when(x.openTime ?? x.openedAt) })); },
    async orders() { return must(await read("list_pending_orders", { limit: 20 }), "orders").map(x => ({ id: String(x.id), symbol: K.str(x.symbol || x.slug, 24), side: side(x.side), type: K.str(x.type, 12), price: n(x.triggerPrice), margin: n(x.margin), leverage: n(x.leverage), status: K.str(x.status, 20) })); },
    async closed(limit) { return must(await read("get_history", { limit: Math.min(100, limit || 30) }), "trades").map(x => ({ id: String(x.id), symbol: K.str(x.symbol || x.slug, 24), side: side(x.side), margin: n(x.margin), leverage: n(x.leverage), entry: n(x.entry), exit: n(x.exit), pnl: n(x.pnl), openedAt: when(x.openTime), closedAt: when(x.closeTime), reason: K.str(x.reason, 30) })); },
    // ---- orders. Called only from a tap (62-trade-ui.js). No agent has a way in.
    open: (t, key) => write("open_position", { symbol: t.symbol, side: t.side === "sell" ? "short" : "long", leverage: t.leverage, margin: t.margin, sl: t.stop, ...(t.target ? { tp: t.target } : {}), clientOrderId: key }),
    close: id => write("close_position", { id, fraction: 1 }),
    protect: (id, stop, target) => write("set_tp_sl", { id, ...(stop ? { sl: stop } : {}), ...(target ? { tp: target } : {}) }),
    cancel: id => write("cancel_pending_order", { id }),
  };
};
CX.plugs.vembit.tools = ["check_connection", "get_account", "list_markets", "get_ticker", "get_candles", "list_positions", "list_pending_orders", "get_history", "open_position", "close_position", "set_tp_sl", "cancel_pending_order"];
