// A made-up market with its own clock, so the engine can be tested on days that never happened.
const T = require("../team.js");
const G = require("../core.js");
const Q = T.Q;
const START = 2000000; // a quarter-hour number, on a 4-hour mark

const noise = (k, q) => { const x = Math.sin(q * 12.9898 + k * 78.233) * 43758.5453; return (x - Math.floor(x) - 0.5) * 0.002; };

function world(opts = {}) {
  const w = { now: START * Q + 3000, reads: [], inflight: 0, most: 0, kicks: {}, fail: {}, stuck: new Set(), log: [], timers: [] };
  const id = new Map(T.ALL.map((s, i) => [s, i + 1])), dead = new Set(opts.dead || []);
  // from quarter q on, this coin trades at x times the price it would have had
  w.kick = (s, q, x) => { (w.kicks[s] = w.kicks[s] || []).push([q, x]); return w; };
  w.close = (s, q) => { let p = 100 * (1 + noise(id.get(s), q)); for (const [a, x] of w.kicks[s] || []) if (q >= a) p *= x; return p; };
  w.bar = (s, q) => { const o = w.close(s, q - 1), c = w.close(s, q), e = (w.wicks || {})[s + q] || {}; return { t: q * Q, o, h: Math.max(o, c, e.h || 0) * 1.0002, l: Math.min(o, c, e.l || Infinity) * 0.9998, c, v: 500 }; };
  w.wick = (s, q, e) => { (w.wicks = w.wicks || {})[s + q] = e; return w; };
  w.price = (s) => { const q = Math.floor(w.now / Q), f = (w.now - q * Q) / Q, a = w.close(s, q - 1), b = w.close(s, q); return a + (b - a) * f; };
  const candle = (s, a, k) => { const n = Math.floor(w.now / Q), l = []; for (let q = a; q < a + k && q <= n; q++) l.push(q < n ? w.bar(s, q) : (() => { const o = w.close(s, q - 1), p = w.price(s); return { t: q * Q, o, h: Math.max(o, p), l: Math.min(o, p), c: p, v: 100 }; })()); return { t: a * Q, o: l[0].o, h: Math.max(...l.map((b) => b.h)), l: Math.min(...l.map((b) => b.l)), c: l[l.length - 1].c, v: l.reduce((x, b) => x + b.v, 0) }; };
  w.read = async (s, tf, limit) => {
    w.reads.push({ s, tf, limit, at: w.now });
    w.inflight++; w.most = Math.max(w.most, w.inflight);
    try {
      if (w.stuck.has(s)) await new Promise(() => {});
      const asked = w.now;
      await (opts.slow ? new Promise((r) => w.timers.push([w.now + opts.slow, r])) : null);
      const f = w.fail[s] || w.fail.all;
      if (f) throw Object.assign(new Error("no"), f);
      const k = { "15m": 1, "1h": 4, "4h": 16 }[tf], end = Math.floor(Math.floor(asked / Q) / k), back = w.now;
      w.now = asked; // the candles are as they stood when they were asked for
      const l = Array.from({ length: limit }, (_, i) => (end - limit + 1 + i) * k).filter((q) => q >= ((opts.born || {})[s] || 0) && !(opts.nocur && q === end * k)).map((q) => candle(s, q, k));
      w.now = back;
      return l;
    } finally { w.inflight--; }
  };

  // The account, as the app keeps it, but only the parts the engine touches.
  w.st = Object.assign({ cash: 1000, peak: 1000, on: true, mult: 1, open: [], done: [], team: { v: 7, size: 4, from: START - 1 } }, opts.st);
  let n = 0;
  w.io = {
    now: () => w.now, team: () => w.st.team, open: () => w.st.open, done: () => w.st.done,
    list: () => (opts.list || T.ALL).filter((s) => !dead.has(s)),
    money: () => ({ cash: w.st.cash, free: w.st.cash - w.st.open.reduce((a, t) => a + t.stake, 0), peak: w.st.peak, mult: w.st.mult, on: w.st.on }),
    quote: (s) => { let hi = -Infinity, lo = Infinity; const e = Math.floor(w.now / Q); for (let q = e - 96; q < e; q++) { const b = w.bar(s, q); hi = Math.max(hi, b.h); lo = Math.min(lo, b.l); } const p = w.price(s); return { p, at: w.now, hi: Math.max(hi, p), lo: Math.min(lo, p) }; },
    read: (s, tf, limit) => w.read(s, tf, limit),
    enter: (d) => {
      const l = d.tgs.map((g, i) => ({ id: "t" + ++n, symbol: d.sym, side: d.side, entry: d.price, stake: d.size.stake, lev: d.size.lev, sl: d.price * (1 - d.side * d.stop), tp: d.price * (1 + d.side * g), live: true, at: d.at, seen: d.at, till: d.till, risk: d.size.risk, b0: d.b0, q: d.b0 - 1, now: d.live, r: { v: 7, rule: d.rule }, pc: i + 1 }));
      w.st.open.push(...l); w.log.push({ k: "in", s: d.sym, rule: d.rule, side: d.side, at: d.at, price: d.price, live: d.live });
      return l;
    },
    leave: (t, price, why, at) => {
      const pnl = t.stake * t.lev * (t.side * (price / t.entry - 1) - (opts.cost === undefined ? T.FEE : opts.cost));
      w.st.open = w.st.open.filter((x) => x !== t); w.st.cash += pnl; w.st.peak = Math.max(w.st.peak, w.st.cash);
      w.st.done.unshift(Object.assign({}, t, { exit: price, pnl, why, end: at }));
      w.log.push({ k: "out", s: t.symbol, rule: t.r.rule, why, at, price, pc: t.pc });
      return pnl;
    },
    moved: () => {}, refused: (d, why) => w.log.push({ k: "no", s: d.sym, rule: d.rule, why }), saw: () => {}, change: () => {},
  };
  // Let promises settle, then move the clock on in small steps, calling the engine the way the app does.
  const settle = async () => { for (let i = 0; i < 12; i++) await null; };
  w.run = async (E, ms, step = 250) => { const end = w.now + ms; let t = -1; while (w.now < end) { w.now = Math.min(end, w.now + step); w.timers = w.timers.filter(([at, go]) => at > w.now || go()); const beat = Math.floor((w.now - 3000) / 30000); if (beat !== t) { t = beat; E.tick(); } E.pump(); await settle(); } };
  w.opened = (s) => w.log.filter((x) => x.k === "in" && (!s || x.s === s));
  w.closed = (s) => w.log.filter((x) => x.k === "out" && (!s || x.s === s));
  return w;
}
module.exports = { world, START, Q, T, G };
