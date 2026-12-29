/* Crash Test: real money on the Trade tab. The only file that asks Vembit to open or close anything. It's off until the owner turns it
   on in the page, and it holds to these:
   - Each order goes out once, with its own id and always with a stop. If the answer is lost, the trade is looked for by that id among
     the open positions. It is never sent again.
   - Only one order at a time. Each trade uses the fixed dollar amount the owner set, never more than its cap.
   - Once the day's real losses reach the owner's limit, real money turns itself off until the owner turns it on again.
   - Vembit's figures count: the price a trade got and what it made.
   `call(tool, input)` is handed in, so all of it can be tested without a cent moving. */
(function (root) {
  "use strict";
  const CAP = 100, LEV_MAX = 1000, DAY = 864e5, SAFETY = 0.05; // the most a trade may use; a held trade's stop sits 5% away in case the page closes
  const fresh = () => ({ on: false, per: 5, limit: 25, day: 0, lost: 0, busy: false });
  function tidy(x) {
    const f = fresh(); if (!x || typeof x !== "object") return f;
    const n = (v, d, a, b) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : d);
    return { on: !!x.on, per: n(x.per, 5, 1, CAP), limit: n(x.limit, 25, 1, 1000), day: +x.day || 0, lost: n(x.lost, 0, 0, 1e6), busy: false };
  }
  const SAID = { insufficient_funds: "There isn't enough free money in your Vembit account for it.", market_closed: "That market is closed right now.", price_unavailable: "Vembit has no price for it right now.", forbidden_scope: "Your Vembit connection can only read, so it can't place orders.", trading_halted: "Trading is paused on your Vembit account.", api_trading_halted: "Trading is paused on your Vembit account.", rate_limited: "Vembit is busy. Try again in a few seconds.", not_found: "It isn't open any more.", unauthorized: "Vembit needs you to connect it again.", invalid_request: "" };
  const PAGE = { approval_required: "It needs your OK. Try again and tap Allow when Claude asks.", consent_required: "This page isn't allowed to place orders yet. Allow it when Claude asks.", not_in_manifest: "This page isn't allowed to place orders.", not_granted: "This page isn't allowed to place orders yet. Allow it when Claude asks.", server_not_connected: "Vembit isn't connected.", rate_limited: "Too many requests. Try again in a few seconds." };
  // no: it certainly wasn't done. Anything else may have been, so it has to be looked up.
  function kind(e) {
    const c = (e && e.code) || "";
    if (c === "tool_error") {
      const l = [e.message].concat(((e.result && e.result.content) || []).map((x) => x && x.text)), m = l.map((x) => /^([a-z_]+):\s*([\s\S]*)$/.exec(String(x || ""))).find(Boolean), k = m && m[1];
      return k && k in SAID ? { no: true, code: k, say: SAID[k] || `Vembit said: ${m[2].replace(/\s+/g, " ").trim().slice(0, 140)}` } : { no: false, code: "unclear", say: "Vembit's answer wasn't clear." };
    }
    return c in PAGE ? { no: true, code: c, say: PAGE[c] } : { no: false, code: c || "unclear", say: "Vembit didn't answer." };
  }

  // Why a new real order may not go now, or "" if it may.
  function check(r, now) {
    if (!r.on) return "Real money is off.";
    if (r.busy) return "Another real order is still on its way.";
    if (Math.floor(now / DAY) === r.day && r.lost >= r.limit) return `Today's real losses reached your $${r.limit} limit, so real money stayed off.`;
    if (!(r.per >= 1 && r.per <= CAP)) return "The amount per trade isn't set right.";
    return "";
  }
  const cents = (x) => Math.floor(x * 100 + 1e-6) / 100;
  const sig = (x) => +(+x).toPrecision(6);

  /* Opens one real trade. o: {coin, side, lev, stop, take, price, now}. Hands back {pid, entry, margin, oid} or {err, unsure}.
     A hold gets a stop SAFETY away and no target: letting go closes it. */
  async function open(call, r, o) {
    const why = check(r, o.now); if (why) return { err: why };
    const oid = "crash-" + o.now.toString(36) + "-" + Math.random().toString(36).slice(2, 8), side = o.side > 0 ? "long" : "short";
    const lev = Math.max(1, Math.min(LEV_MAX, Math.round(+o.lev || 1)));
    // The stop always sits inside the liquidation price (0.1% away at 1000x), so it's the stop that closes the trade, not liquidation.
    const stopPct = Math.min(o.stop != null ? o.stop / 100 : SAFETY, 0.9 / lev), sl = sig(o.price * (1 - o.side * stopPct)), tp = o.take != null ? sig(o.price * (1 + o.side * o.take / 100)) : null;
    const input = { symbol: o.symbol || o.coin + "USD", side, leverage: lev, margin: cents(r.per), sl, tp, clientOrderId: oid };
    r.busy = true;
    try {
      const a = await call("open_position", input), p = a && a.position;
      if (!p || !p.id) throw new Error("no position in the answer");
      return { pid: String(p.id), entry: +p.entry || o.price, margin: +p.margin || input.margin, oid, lev: input.leverage, sl, tp };
    } catch (e) {
      const k = kind(e); if (k.no) return { err: k.say || "Vembit said no." };
      // It may have gone through: look for it by its id. Never send it again.
      try {
        const l = await call("list_positions", {}), p = ((l && l.positions) || []).find((x) => x && x.clientOrderId === oid);
        if (p) return { pid: String(p.id), entry: +p.entry || o.price, margin: +p.margin || input.margin, oid, lev: input.leverage, sl, tp };
      } catch (x) { /* looked, couldn't tell */ }
      return { err: "Vembit didn't say whether that order went through. Check your positions on Vembit before trying again; it wasn't sent twice.", unsure: true, oid };
    } finally { r.busy = false; }
  }

  // Closes one real trade. Hands back {pnl, exit} (pnl may be null if Vembit didn't say) or {err}.
  async function close(call, r, pid, now) {
    try {
      const a = await call("close_position", { id: pid }), d = (a && a.closed) || {};
      const pnl = Number.isFinite(+d.pnl) ? Math.round((+d.pnl - (+d.fee || 0) - (+d.closeFee || 0)) * 100) / 100 : null;
      if (pnl !== null) note(r, pnl, now);
      return { pnl, exit: Number.isFinite(+d.exit) ? +d.exit : null };
    } catch (e) {
      const k = kind(e); if (k.code === "not_found") return { pnl: null, exit: null, gone: true };
      return { err: `The real trade may still be open. ${k.say}` };
    }
  }

  // Counts a real result toward today's limit, and turns real money off when the limit is reached.
  function note(r, pnl, now) {
    const d = Math.floor(now / DAY); if (r.day !== d) { r.day = d; r.lost = 0; }
    if (pnl < 0) r.lost = cents(r.lost - pnl);
    if (r.lost >= r.limit) r.on = false;
  }

  const Real = { CAP, LEV_MAX, SAFETY, fresh, tidy, kind, check, open, close, note };
  if (typeof module === "object" && module.exports) module.exports = Real; else root.Real = Real;
})(typeof self !== "undefined" ? self : this);
