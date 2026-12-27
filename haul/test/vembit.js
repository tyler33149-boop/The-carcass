/* A stand-in for a Vembit account, for the tests only. It keeps its books the way the real one does: every order is its own position with
   its own stop and target, the whole balance backs all of them, results are in whole cents, and the same order id never opens twice.
   It charges the way the real one does. A coin in o.fees has no gap: 0.02% of the whole position leaves the balance when a trade opens and
   again when it closes, in whole cents. Everything else has a gap: you're in at one side of the price and out at the other.
   It can also be told to fail: before it does anything, or after, so the answer is lost on the way back. */
(function (root) {
  "use strict";
  const HALF = 0.0002, RATE = 0.0002, KEEP = 864e5, cents = (x) => Math.round(x * 100) / 100 + 0, fine = (x) => +x.toPrecision(12);

  // o: {now: () => ms, price: (symbol) => number, cash, bots, fees: [symbols], gap: {symbol: half of it, as a share of the price}}, and
  // open and done for an account that has been traded on before.
  function make(o) {
    const v = { cash: o.cash || 0, open: o.open || [], done: o.done || [], bots: o.bots || [], min: o.min || 1, halted: false, apiHalted: false, readOnly: false, fail: {}, late: 0, calls: [], echo: true };
    const used = new Map(), waiting = []; // used: order ids and what they opened
    let n = v.open.length + v.done.length;
    const no = (code, message) => { throw Object.assign(new Error(`${code}: ${message}`), { code: "tool_error", result: { isError: true, content: [{ type: "text", text: `${code}: ${message}` }] } }); };
    const px = (s) => { const p = o.price(s); if (p === undefined) no("invalid_request", `Unknown symbol "${s}" — GET /api/v1/markets lists them`); if (!(p > 0)) no("price_unavailable", "No live price for this market right now"); return p; };
    const plAt = (p, x) => p.margin * p.leverage * (p.side === "long" ? 1 : -1) * (x / p.entry - 1);
    const half = (s) => ((o.fees || []).includes(s) ? 0 : (o.gap || {})[s] || HALF), toll = (p) => (p.lockedFeeRate && !p.halfSpread ? cents(p.margin * p.leverage * p.lockedFeeRate) : 0);
    const mark = (p) => o.price(p.symbol) || p.entry, far = (p) => mark(p) * (1 - (p.side === "long" ? 1 : -1) * half(p.symbol)), held = () => v.open.reduce((a, p) => a + p.margin, 0), floating = () => v.open.reduce((a, p) => a + plAt(p, far(p)), 0);
    const seen = (p) => Object.assign({}, p, { markPrice: mark(p), unrealisedPnl: cents(plAt(p, far(p))) }, v.echo ? {} : { clientOrderId: undefined });
    const find = (id) => v.open.find((p) => p.id === id) || no("not_found", "No open position with this id");
    const sides = (p, entry) => {
      const up = p.side === "long";
      if (p.sl && (up ? p.sl >= entry : p.sl <= entry)) no("invalid_request", `Stop loss must be ${up ? "below" : "above"} the current price`);
      if (p.tp && (up ? p.tp <= entry : p.tp >= entry)) no("invalid_request", `Take profit must be ${up ? "above" : "below"} the current price`);
    };
    // Takes a position, or a share of it, off at a price. The result goes to the cash in whole cents.
    function shut(p, exit, reason, fraction = 1, at = o.now()) {
      const part = fraction < 1, x = part ? Object.assign({}, p, { id: `${p.id}-p${(p.parts = (p.parts || 0) + 1)}`, margin: cents(p.margin * fraction), partial: { of: p.id, fraction } }) : p;
      const pnl = cents(plAt(x, exit === undefined ? mark(p) : exit)), closeFee = reason === "liquidated" ? 0 : toll(x), d = Object.assign({ fee: 0 }, x, { closeFee, exit: fine(exit === undefined ? mark(p) : exit), closeTime: at, pnl, reason });
      v.cash = cents(v.cash + x.margin + pnl - closeFee);
      if (part) { p.margin = cents(p.margin - x.margin); d.partial.restMargin = p.margin; } else v.open = v.open.filter((q) => q !== p);
      v.done.unshift(d);
      return d;
    }

    const tools = {
      get_account: () => ({ cash: v.cash, equity: cents(v.cash + held() + floating()), available: Math.max(0, cents(v.cash + Math.min(0, floating()))), unrealisedPnl: cents(floating()), marginMode: "cross", openPositions: v.open.length, tradingHalted: v.halted, apiTradingHalted: v.apiHalted, maxLeverage: 1000, currency: "USD", apiKey: { id: "k1", name: "Test", scopes: v.readOnly ? ["read"] : ["read", "trade"] } }),
      list_positions: () => ({ positions: v.open.map(seen) }),
      get_history: ({ limit = 50, before }) => {
        const shown = v.done.filter((d) => !(d.closeTime > o.now() - (v.slowBooks || 0))), i = before ? shown.findIndex((d) => `${d.closeTime}:${d.id}` === before) + 1 : 0, l = shown.slice(i, i + limit), z = l[l.length - 1];
        return { trades: l, nextBefore: z && i + limit < shown.length ? `${z.closeTime}:${z.id}` : null };
      },
      list_bots: () => ({ bots: v.bots, botsHalted: false, tradingHalted: v.halted }),
      open_position: (x) => {
        const was = used.get(x.clientOrderId); if (was && o.now() - was.at < KEEP) return { position: was.p, cash: v.cash, clientOrderId: x.clientOrderId, idempotent: true };
        if (v.halted) no("trading_halted", "Trading is paused"); if (v.apiHalted) no("api_trading_halted", "Opening trades through the API is paused");
        if (v.readOnly) no("forbidden_scope", "This key can only read"); if ((v.shut || []).includes(x.symbol)) no("market_closed", "This market is closed right now");
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(x.clientOrderId || "")) no("invalid_request", "clientOrderId is not valid"); if (!Number.isInteger(x.leverage) || x.leverage < 1 || x.leverage > 1000) no("invalid_request", "leverage must be a whole number from 1 to 1000");
        if (x.margin < v.min) no("invalid_request", `Minimum margin is $${v.min.toFixed(2)}.`); if (!(x.margin > 0 && x.margin <= 100000)) no("invalid_request", "margin must be at most $100,000"); if (!["long", "short"].includes(x.side)) no("invalid_request", "side must be long or short");
        const p0 = px(x.symbol), gap = half(x.symbol), entry = fine(p0 * (1 + (x.side === "long" ? 1 : -1) * gap)), margin = cents(x.margin); sides(x, entry); if (margin > tools.get_account().available + 1e-9) no("insufficient_funds", "Not enough free cash for this order");
        const p = { id: `p${++n}`, symbol: x.symbol, slug: x.symbol, side: x.side, margin, leverage: x.leverage, entry, liq: 0, openTime: o.now(), halfSpread: fine(p0 * gap), via: "api", keyId: "k1", clientOrderId: x.clientOrderId };
        if (!gap) p.lockedFeeRate = RATE; p.fee = toll(p); if (x.tp) p.tp = x.tp; if (x.sl) p.sl = x.sl; v.cash = cents(v.cash - margin - p.fee); v.open.push(p); used.set(x.clientOrderId, { at: o.now(), p: Object.assign({}, p) });
        return { position: Object.assign({}, p), cash: v.cash, clientOrderId: x.clientOrderId };
      },
      close_position: ({ id, fraction = 1 }) => {
        const p = find(id); px(p.symbol); if (fraction < 1 && !(p.margin * fraction >= v.min && p.margin * (1 - fraction) >= v.min)) no("invalid_request", `Both parts must be at least $${v.min.toFixed(2)} of margin`);
        const d = shut(p, far(p), "manual", fraction); return Object.assign({ closed: d, cash: v.cash, fraction }, fraction < 1 ? { position: seen(p) } : {});
      },
      set_tp_sl: (x) => {
        const p = find(x.id), z = Object.assign({}, p); for (const k of ["sl", "tp"]) if (k in x) { if (x[k] === null) delete z[k]; else z[k] = x[k]; } sides(z, mark(p));
        for (const k of ["sl", "tp"]) if (z[k]) p[k] = z[k]; else delete p[k]; return { position: seen(p) };
      },
      close_all_positions: ({ symbol }) => {
        const closed = [], errors = []; for (const p of v.open.filter((q) => !symbol || q.symbol === symbol)) { if (!(o.price(p.symbol) > 0)) { errors.push({ id: p.id, symbol: p.symbol, code: "price_unavailable", message: "No live price for this market right now" }); continue; } closed.push(shut(p, far(p), "manual")); }
        return { closed, errors, cash: v.cash };
      },
    };
    const lost = (code) => { throw Object.assign(new Error("The connector didn't answer"), { code, retryable: code === "server_unavailable" }); };

    // What the page calls. v.fail[tool] = {when: "before" | "after" | "later", code, message, times, ms}: before is a plain refusal, after
    // means it was done and the answer got lost, and later means the answer was lost and it was only done ms afterwards.
    v.call = (tool, input) => {
      v.calls.push({ at: o.now(), tool, input }); const f = v.fail[tool], run = () => JSON.parse(JSON.stringify(tools[tool](input || {})));
      if (!tools[tool]) throw Object.assign(new Error("no such tool"), { code: "blocked_by_policy" });
      if (!f || f.times === 0) return run(); if (f.times) f.times--;
      if (f.when === "after") { run(); lost(f.code || "server_unavailable"); } if (f.when === "later") { waiting.push({ at: o.now() + f.ms, run }); lost(f.code || "server_unavailable"); }
      if (f.tool) no(f.tool, f.message || "Refused"); throw Object.assign(new Error(f.message || "refused"), { code: f.code || "server_unavailable" });
    };
    // Moves things on at the prices now: orders that were on their way, then stops and targets, then an account that has run out.
    v.tick = () => {
      for (const w of waiting.splice(0)) if (w.at <= o.now()) { try { w.run(); } catch (e) { /* refused in the end */ } } else waiting.push(w);
      for (const p of v.open.slice()) { const x = o.price(p.symbol), up = p.side === "long"; if (!(x > 0)) continue; if (p.sl && (up ? x <= p.sl : x >= p.sl)) shut(p, x, "sl"); else if (p.tp && (up ? x >= p.tp : x <= p.tp)) shut(p, p.tp, "tp"); }
      if (v.open.length && v.cash + held() + floating() <= 0) { for (const p of v.open.slice()) shut(p, undefined, "liquidated"); v.cash = Math.max(0, v.cash); }
    };
    // Things that happen on Vembit's own site.
    v.deposit = (x) => { v.cash = cents(v.cash + x); };
    v.site = (x) => { const r = tools.open_position(Object.assign({ clientOrderId: "site" + ++n }, x)); const p = v.open.find((q) => q.id === r.position.id); delete p.clientOrderId; delete p.via; if (x.bot) p.bot = x.bot; return p; };
    v.shutAt = (id, reason = "manual") => { const p = find(id); return shut(p, far(p), reason); };
    v.part = (id, fraction) => tools.close_position({ id, fraction });
    v.tools = tools;
    return v;
  }
  if (typeof module !== "undefined" && module.exports) module.exports = { make }; else root.FakeVembit = { make };
})(typeof self !== "undefined" ? self : this);
