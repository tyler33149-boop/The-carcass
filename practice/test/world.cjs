"use strict";
// Runs in the page before its scripts: window.claude with mcp, db and user, and a record of every connector call.
module.exports = function world(cfg) {
  const DAY = 864e5, now = Date.now(), first = Date.UTC(2017, 10, 1), n = Math.floor((now - first) / DAY) + 1;
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const make = (start) => { let p = start; return Array.from({ length: n }, (_, i) => { const o = p; p = o * Math.exp(0.0008 + 0.035 * (rnd() - 0.5) * 2 - (i % 500 > 480 ? 0.03 : 0)); return { t: first + i * DAY, o, h: Math.max(o, p) * 1.01, l: Math.min(o, p) * 0.99, c: p, v: 1 }; }); };
  const coins = {}; window.__calls = []; window.__saves = 0; window.__errors = []; window.__busy = 0; window.__most = 0;
  addEventListener("error", (e) => window.__errors.push(String(e.message)));
  addEventListener("unhandledrejection", (e) => window.__errors.push("unhandled: " + String(e.reason && e.reason.message)));
  const mcp = { callTool: async (server, tool, input) => {
    window.__calls.push([server, tool, input]); window.__busy++; window.__most = Math.max(window.__most, window.__busy);
    await new Promise((r) => setTimeout(r, 5)); window.__busy--;
    if (server !== "Vembit") throw new Error("not declared");
    if (tool === "get_ticker" && !input.symbols) { window.__tk = (window.__tk || 0) + 1; return { payload: { tickers: ["BTCUSD", "ETHUSD", "XAUUSD", "XAGUSD", "NAS100", "EURUSD", "USOIL", "PEPEUSD"].map((s, k) => ({ symbol: s, price: 100 * (1 + k / 10) * (1 + 0.002 * window.__tk * (k % 3 - 1)), change24h: (k - 3) * 1.5, high24h: 200, low24h: 50, at: now })) } }; }
    if (tool === "get_ticker") return { payload: { tickers: input.symbols.split(",").map((s) => ({ symbol: s, price: (coins[s.replace("USD", "")] || make(100)).slice(-1)[0].c * 1.02, at: now })) } };
    if (tool === "open_position") { window.__real = window.__real || []; const p = { id: "p" + (window.__real.length + 1), entry: (coins[input.symbol.replace("USD", "")] || make(100)).slice(-1)[0].c * 1.02, margin: input.margin, clientOrderId: input.clientOrderId }; window.__real.push(p); return { payload: { position: p } }; }
    if (tool === "get_account") return { payload: { cash: 25, equity: 26.5, available: 20, unrealisedPnl: 1.5, openPositions: 1, tradingHalted: false } };
    if (tool === "get_history") return { payload: { trades: [{ id: "h1", symbol: "BTCUSD", side: "long", margin: 5, leverage: 3, entry: 1, exit: 1.1, pnl: 1.2, fee: 0.01, closeFee: 0.01, reason: "manual", closeTime: now - 3600e3 }, { id: "h2", symbol: "<b>X</b>USD", side: "short", margin: 7, leverage: 500, pnl: -7, reason: "liquidated", closeTime: now - 7200e3 }], nextBefore: null } };
    if (tool === "list_bots") return { payload: { bots: [{ id: "b1", name: "Test <i>bot</i>", slug: "BTCUSD", timeframe: "1h", status: "paper", risk: { leverage: 3, slPct: 5 }, live: { mode: "paper", trades: 3, wins: 1, losses: 2, realised: -4, unrealised: 1, equity: 997 } }] } };
    if (tool === "list_positions") return { payload: { positions: window.__real || [] } };
    if (tool === "close_position") { window.__real = (window.__real || []).filter((p) => p.id !== input.id); return { payload: { closed: { pnl: 0.5, fee: 0.01, closeFee: 0.01, exit: 1 } } }; }
    if (tool === "list_markets") return { payload: { markets: ["BTC", "ETH", "SOL", "XRP", "DOGE", "ADA", "LINK", "LTC", "AVAX", "BNB", "SUI", "NEAR"].map((c) => ({ symbol: c + "USD", name: c, class: "crypto", open: true, maxLeverage: 1000, minMargin: 2 })).concat([{ symbol: "XAUUSD", name: "Gold", class: "metals", open: true, maxLeverage: 500, minMargin: 2 }, { symbol: "XAGUSD", name: "Silver", class: "metals", open: true, maxLeverage: 500, minMargin: 2 }, { symbol: "NAS100", name: "Nasdaq 100", class: "indices", open: false, maxLeverage: 200, minMargin: 2 }, { symbol: "EURUSD", name: "EUR/USD", class: "forex", open: true, maxLeverage: 1000, minMargin: 2 }]) } };
    if (tool !== "get_candles") throw new Error("not declared");
    const c = input.symbol.replace("USD", ""); coins[c] = coins[c] || make(c === "BTC" ? 15000 : 50);
    return { payload: { candles: coins[c].filter((b) => input.end == null || b.t < input.end).slice(-(input.limit || 100)) } };
  } };
  const store = new Map(Object.entries(cfg.stored || {})); window.__store = store;
  const db = { doc: (p) => ({ get: async () => ({ exists: store.has(p), data: () => store.get(p) }), set: async (v) => { window.__saves++; store.set(p, JSON.parse(JSON.stringify(v))); } }) };
  const user = { id: async () => "u_test" };
  window.claude = { use: async (name) => (name === "mcp" ? (cfg.noMcp ? null : mcp) : name === "db" ? db : name === "user" ? user : null) };
  if (cfg.still) matchMedia = (q) => ({ matches: /reduce/.test(q) });
};
