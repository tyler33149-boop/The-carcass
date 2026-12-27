/* What stands around the page when it's tested: a market, the account store, a clock the test moves by hand, and a connector
   that answers late, the way the real one does. It runs in the browser before the page's own scripts. window.__cfg sets it up.
   With C.vembit there's an account on Vembit too, the stand-in from vembit.js, as window.__v. With C.share, every page in the same browser tab
   has the one account and the one store between them, the way two copies of Haul do when they're open at once. */
(() => {
  "use strict";
  const C = window.__cfg, Q = 9e5, RealDate = Date, home = C.share ? window.top : window;

  // ---- the clock. Nothing moves until the test says so.
  let now = C.now, seq = 1;
  const timers = new Map(), wait0 = new MessageChannel(), waiting = [];
  wait0.port1.onmessage = () => { const f = waiting.shift(); if (f) f(); };
  const settle = () => new Promise((go) => { waiting.push(go); wait0.port2.postMessage(0); });
  window.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } };
  const add = (f, ms, every, a) => { const id = seq++; timers.set(id, { at: now + Math.max(1, +ms || 0), every, f, a }); return id; };
  window.setTimeout = (f, ms, ...a) => add(f, ms, 0, a);
  window.setInterval = (f, ms, ...a) => add(f, ms, Math.max(1, +ms || 0), a);
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  // The page is drawn four times a second of its own time, and always once more at the end of a run, so what a test reads is never old.
  // A real screen draws far more often, and most of the time these tests took went into pictures nobody saw.
  const frames = new Set(); window.requestAnimationFrame = (f) => { const id = add(() => { frames.delete(id); f(now); }, 250, 0, []); frames.add(id); return id; };
  window.cancelAnimationFrame = (id) => { frames.delete(id); timers.delete(id); };
  window.__errors = [];
  addEventListener("error", (e) => window.__errors.push(String((e.error && e.error.stack) || e.message)));
  addEventListener("unhandledrejection", (e) => window.__errors.push("unhandled: " + String((e.reason && e.reason.stack) || (e.reason && e.reason.message) || JSON.stringify(e.reason))));
  // Moves the clock on, running everything that falls due in order and letting each answer land before the next.
  window.__run = async (ms) => {
    const to = now + ms;
    for (;;) {
      let id = 0, t = null;
      for (const [k, x] of timers) if (x.at <= to && (!t || x.at < t.at)) { id = k; t = x; }
      if (!t) break;
      now = Math.max(now, t.at);
      if (t.every) t.at = now + t.every; else timers.delete(id);
      try { t.f(...t.a); } catch (e) { window.__errors.push(String(e && e.stack)); }
      await settle();
    }
    now = to; await settle();
    for (let i = 0; i < 3 && frames.size; i++) { for (const id of [...frames]) { const t = timers.get(id); frames.delete(id); timers.delete(id); if (t) try { t.f(...t.a); } catch (e) { window.__errors.push(String(e && e.stack)); } } await settle(); }
    return now;
  };
  const later = (ms) => new Promise((go) => add(go, ms, 0, []));

  // ---- the market: made up from C.kicks, or real candles handed in as C.bars
  const list = C.list, id = new Map(list.map((s, i) => [s, i + 1])), kicks = C.kicks || {};
  const noise = (k, q) => { const x = Math.sin(q * 12.9898 + k * 78.233) * 43758.5453; return (x - Math.floor(x) - 0.5) * 0.002; };
  const close = (s, q) => { let p = ((C.base || {})[s] || 100) * (1 + noise(id.get(s) || 0, q)); for (const [a, x] of kicks[s] || []) if (q >= a) p *= x; return p; };
  const bar = C.bars
    ? (s, q) => { const b = C.bars[s]; if (!b) return null; const i = Math.min(q - b.q0, b.c.length - 1); if (i < 0) return null; return i === q - b.q0 ? { o: b.o[i], h: b.h[i], l: b.l[i], c: b.c[i], v: b.v[i] } : { o: b.c[i], h: b.c[i], l: b.c[i], c: b.c[i], v: 0 }; }
    : (s, q) => { const o = close(s, q - 1), c = close(s, q); return { o, c, h: Math.max(o, c) * 1.0002, l: Math.min(o, c) * 0.9998, v: 500 }; };
  const AT = [0, 0.3, 0.7, 1];
  const price = (s, t) => {
    const q = Math.floor(t / Q), b = bar(s, q); if (!b) return NaN;
    const f = (t - q * Q) / Q, P = b.c >= b.o ? [b.o, b.l, b.h, b.c] : [b.o, b.h, b.l, b.c], i = f < 0.3 ? 0 : f < 0.7 ? 1 : 2;
    return P[i] + ((P[i + 1] - P[i]) * (f - AT[i])) / (AT[i + 1] - AT[i]);
  };
  const range = (s, a, b) => {
    const l = [price(s, a)];
    for (let q = Math.floor(a / Q); q * Q < b; q++) for (const f of [0.3, 0.7, 0.999999]) { const t = (q + f) * Q; if (t > a && t < b) l.push(price(s, t)); }
    l.push(price(s, b - 1));
    return { o: l[0], h: Math.max(...l), l: Math.min(...l), c: l[l.length - 1] };
  };
  const TF = { "1m": 6e4, "5m": 3e5, "15m": 9e5, "1h": 36e5, "4h": 144e5, "1d": 864e5 };
  function candles(s, f, n, end) {
    const ms = TF[f], last = Math.floor((end ? end - 1 : now) / ms), out = [];
    for (let i = last - n + 1; i <= last; i++) {
      const t = i * ms, r = range(s, t, Math.min(t + ms, now + 1)); if (!(r.c > 0)) continue;
      let v = 0; for (let q = Math.floor(t / Q); q * Q < t + ms && q * Q <= now; q++) { const b = bar(s, q); v += b ? b.v * Math.min(1, ms / Q) : 0; }
      out.push(Object.assign({ t }, r, { v }));
    }
    return out;
  }
  const ticker = (s) => {
    const p = price(s, now); if (!(p > 0)) return null;
    let hi = p, lo = p; const e = Math.floor(now / Q); for (let q = e - 96; q < e; q++) { const b = bar(s, q); if (b) { hi = Math.max(hi, b.h); lo = Math.min(lo, b.l); } }
    return { symbol: s, price: p, change24h: (p / (price(s, now - 864e5) || p) - 1) * 100, high24h: hi, low24h: lo, at: now };
  };
  if (C.vembit && !home.__v) { home.__v = window.FakeVembit.make(Object.assign({}, C.vembit, { now: () => now, price: (s) => (list.includes(s) ? price(s, now) : undefined) })); add(() => home.__v.tick(), 1000, 1000, []); }
  const vembit = C.vembit ? home.__v : null;
  window.__price = (s) => price(s, now);
  window.__now = () => now;

  // ---- the connectors
  const calls = (window.__calls = []), fail = (window.__fail = C.fail || {}), copy = (x) => JSON.parse(JSON.stringify(x));
  const answers = {
    get_ticker: (x) => ({ tickers: (x.symbols ? x.symbols.split(",") : list.concat("XAUUSD", "NAS100", "EURUSD", "USOIL")).filter((s) => !(C.dead || []).includes(s)).map(ticker).filter(Boolean) }),
    get_candles: (x) => { if (x.limit > 500) throw Object.assign(new Error("limit"), { code: "tool_error" }); return { candles: candles(x.symbol, x.interval, x.limit, x.end) }; },
    list_markets: () => ({ markets: list.map((s) => ({ symbol: s, name: s.replace(/USD$/, ""), minMargin: vembit ? vembit.listed || vembit.min : 1 })) }),
    fetch_content: (x) => ({ results: x.urls.map((u) => {
      const p = new URL(u).searchParams, s = String(p.get("symbol")).replace(/USDT$/, "USD"), n = +p.get("limit"), l = [];
      if (!list.includes(s)) return { text: "Not found" };
      if (/klines/.test(u)) { const e = Math.floor(now / 1000) * 1000; for (let t = e - (n - 1) * 1000; t <= e; t += 1000) { const r = range(s, t, t + 1000); l.push([t, r.o, r.h, r.l, r.c, 1, t + 999, 4000, 1, 0, 2000 + 1500 * Math.sin(t / 4e4)]); } }
      else for (let i = 0; i < 60; i++) l.push({ a: now + i, p: price(s, now - i * 900), q: 40, T: now - i * 900, m: i % 3 === 0 });
      return { text: JSON.stringify(l) };
    }) }),
    "get-crypto-news": () => ({ articles: [] }),
  };
  // Everything that has to do with money: the whole order, and whether the page put a time limit on waiting for the answer.
  const money = (window.__money = []), MONEY = ["get_account", "list_positions", "get_history", "list_bots", "open_position", "close_position", "set_tp_sl", "close_all_positions"];
  const mcp = { callTool: async (server, tool, input, how) => {
    calls.push({ at: now, tool, s: input && (input.symbol || input.symbols), f: input && input.interval, n: input && input.limit });
    const own = MONEY.includes(tool); if (own) money.push({ at: now, server, tool, input: copy(input || {}), limited: !!(how && how.signal), kept: !(how && how.cache === false) });
    const slow = (C.slow || {})[tool] || 900;
    await later(slow + ((calls.length * 7919) % 700));
    const f = fail[tool] || (input && fail[input.symbol]); if (f) throw Object.assign(new Error(f.message || "no"), f);
    if (own && !vembit) throw Object.assign(new Error("not allowed"), { code: "consent_required" });
    return { payload: own ? vembit.call(tool, input) : answers[tool](input || {}) };
  } };

  // ---- the account store
  const docs = (home.__docs = home.__docs || (C.stored ? { [`data/users/u1/state`]: C.stored } : {})), hear = (home.__hear = home.__hear || []); window.__sets = 0;
  const snap = (ref) => ({ exists: ref in docs, metadata: { fromCache: false }, data: () => copy(docs[ref]) });
  const db = { doc: (ref) => ({
    onSnapshot: (cb, bad) => { hear.push([ref, cb]); if (C.dbDown) add(() => bad && bad(new Error("offline")), 500, 0, []); else add(() => cb(snap(ref)), C.dbDelay || 120, 0, []); return () => {}; },
    set: async (v) => { await later(80); docs[ref] = copy(v); window.__sets++; for (const [r, cb] of hear) if (r === ref) cb(snap(ref)); },
  }) };
  // Another phone saves the account.
  window.__elsewhere = (v) => { docs["data/users/u1/state"] = copy(v); for (const [r, cb] of hear) cb(snap(r)); };

  // ---- the page Haul is shown inside, if there is one. C.inside is what it's handed at the start, and window.__into hands it something new.
  let into = C.inside; const heard = new Set(); window.__emitted = [];
  window.__into = (v) => { into = copy(v); for (const f of heard) f(copy(v)); };
  const embed = { input: () => (into === undefined ? null : copy(into)), onInput: (f) => { heard.add(f); return () => heard.delete(f); }, emit: (v) => { window.__emitted.push(copy(v)); } };

  if (C.local) localStorage.setItem("goal-trader", JSON.stringify(C.local));
  window.claude = { use: async (name) => {
    await later(name === "mcp" ? C.mcpDelay || 60 : 40);
    const ask = C.answer ? Object.assign(async (text) => { (window.__asked = window.__asked || []).push(text); await later(800); return { text: C.answer }; }, {}) : null;
    const x = { mcp: C.noMcp ? null : mcp, db: C.noDb ? null : db, user: { id: async () => "u1" }, sample: ask, embed: C.noEmbed ? null : embed }[name];
    if (!x) throw new Error("not available"); return x;
  } };
  window.__saved = () => JSON.parse(localStorage.getItem("goal-trader") || "null");
  window.__stored = () => docs["data/users/u1/state"] || null;
  window.__elsewhere = (v) => { const r = "data/users/u1/state"; docs[r] = copy(v); for (const [k, cb] of hear) if (k === r) cb(snap(r)); }; // saved by another device
})();
