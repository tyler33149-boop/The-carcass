/* The floor: forty rule-based traders with small books of their own. Pure rules, play money only.
   Half read one market second by second, half read many markets minute by minute. Signals use finished candles, and a
   trade goes in at the next price, so nobody sees the future. Every trade pays Vembit's fee both ways. */
(function (root) {
  "use strict";
  const FEE = 0.0004, BOOK = 10, r2 = (x) => Math.round(x * 1e6) / 1e6;
  const KINDS = { burst: ["Breakouts", "Jumps on when price breaks its recent range"], fade: ["Snap-backs", "Bets a stretched price comes back"], cross: ["Crossovers", "Trades when a fast average crosses a slow one"], flow: ["Order flow", "Follows whichever side is trading bigger"], turn: ["Turns", "Waits for a run to stall, then goes the other way"], drift: ["Drift", "Rides a steady push"] };
  const NAMES = "Mercer Vale Quill Harrow Sable Finch Rook Lark Thorne Wren Ash Birch Cole Dane Ember Flint Gale Hawke Iris Jett Keane Lowell Marlow Nash Onyx Pike Quincy Reeve Slate Tarn Umber Vesper Wilder Yates Zane Arden Blythe Calder Drake Ellis".split(" ");
  const pick = (a, u) => a[Math.floor(u * a.length) % a.length];
  // Each trader starts from its own settings, so no two trade alike. sec: reads seconds; otherwise minutes.
  function hire(i, rnd = Math.random) {
    const sec = i % 5 < 3, ks = sec ? ["burst", "fade", "flow", "turn", "drift", "cross"] : ["burst", "fade", "cross", "turn", "drift"], kind = ks[Math.floor(i / 2) % ks.length];
    return { id: i, name: NAMES[i % NAMES.length], sec, kind, p: { n: sec ? pick([20, 30, 45, 60, 90], rnd()) : pick([10, 14, 20, 30], rnd()), k: 1.4 + rnd() * 1.1, s: 0.5 + rnd() * 0.7, rr: 1.1 + rnd() * 1.1, hold: sec ? pick([30, 45, 75, 120, 240], rnd()) : pick([600, 1200, 2400, 4800], rnd()) }, lev: pick([3, 5, 8, 10], rnd()), cash: BOOK, put: BOOK, n: 0, w: 0, streak: 0, gen: 1, rest: 0, open: null, last: null };
  }
  const crew = (rnd) => Array.from({ length: 40 }, (_, i) => hire(i, rnd));
  const mean = (a, i, n) => { let s = 0; for (let k = i - n + 1; k <= i; k++) s += a[k].c; return s / n; };
  const span = (a, i, n) => { let h = -Infinity, l = Infinity; for (let k = i - n + 1; k <= i; k++) { if (a[k].h > h) h = a[k].h; if (a[k].l < l) l = a[k].l; } return { h, l }; };
  // 1 buy, -1 sell, 0 nothing, from candles up to and including i.
  function call(t, a, i) {
    const { n, k } = t.p; if (i < n * 3) return 0; const c = a[i].c;
    if (t.kind === "burst") { const r = span(a, i - 1, n); return c > r.h && a[i - 1].c <= r.h ? 1 : c < r.l && a[i - 1].c >= r.l ? -1 : 0; }
    if (t.kind === "cross") { const f = Math.max(3, Math.round(n / 3)), d = mean(a, i, f) - mean(a, i, n), e = mean(a, i - 1, f) - mean(a, i - 1, n); return d > 0 && e <= 0 ? 1 : d < 0 && e >= 0 ? -1 : 0; }
    if (t.kind === "flow") { let b = 0, v = 0; for (let j = i - n + 1; j <= i; j++) { b += a[j].b || 0; v += a[j].v || 0; } if (!(v > 0)) return 0; const s = b / v, mv = c - a[i - n].c; return s > 0.5 + 0.12 * k && mv > 0 ? 1 : s < 0.5 - 0.12 * k && mv < 0 ? -1 : 0; }
    let sd = 0; const m = mean(a, i, n); for (let j = i - n + 1; j <= i; j++) sd += (a[j].c - m) ** 2; sd = Math.sqrt(sd / n); if (!(sd > 0)) return 0;
    if (t.kind === "fade") { const z = (c - m) / sd; return z > k + 0.4 ? -1 : z < -k - 0.4 ? 1 : 0; }
    if (t.kind === "turn") { const q = Math.max(2, Math.round(n / 8)), run = (a[i - q].c - a[i - n].c) / sd, bk = (c - a[i - q].c) / sd; return run > k && bk < -0.3 ? -1 : run < -k && bk > 0.3 ? 1 : 0; }
    const push = (c - a[i - n + 1].c) / sd; return push > k + 1 ? 1 : push < -k - 1 ? -1 : 0;
  }
  // The numbers behind a signal, kept with the trade so its reasons can be read later. tt: how long a move to the target
  // usually took lately; hit: how often one came inside the time this trader allows.
  function because(t, a, i, d, lv) {
    const n = t.p.n, c = a[i].c, m = mean(a, i, n), w = Math.min(i, t.sec ? 180 : 40), rg = span(a, i, w), r = { k: t.kind, n, w, rg: (rg.h - rg.l) / c, a: 0, b: 0 }; let sd = 0; for (let j = i - n + 1; j <= i; j++) sd += (a[j].c - m) ** 2; sd = Math.sqrt(sd / n) || 1;
    if (t.kind === "burst") { const x = span(a, i - 1, n); r.a = d > 0 ? x.h : x.l; } else if (t.kind === "fade") r.a = Math.abs(c - m) / sd; else if (t.kind === "cross") r.b = Math.max(3, Math.round(n / 3)); else if (t.kind === "flow") { let b = 0, v = 0; for (let j = i - n + 1; j <= i; j++) { b += a[j].b || 0; v += a[j].v || 0; } r.a = d > 0 ? b / v : 1 - b / v; } else if (t.kind === "turn") { r.b = Math.max(2, Math.round(n / 8)); r.a = Math.abs(a[i - r.b].c - a[i - n].c) / sd; } else r.a = Math.abs(c - a[i - n + 1].c) / sd;
    return Object.assign(r, pace(a, i, d, lv.target, t.sec ? t.p.hold : Math.max(1, Math.round(t.p.hold / 60))));
  }
  function pace(a, i, d, target, hold) { const got = []; let tries = 0, inside = 0; for (let s = Math.max(0, i - 700); s < i - hold; s += Math.max(1, Math.floor(700 / 60))) { tries++; const e = a[s].c * (1 + d * target); for (let j = s + 1; j <= i; j++) if (d > 0 ? a[j].h >= e : a[j].l <= e) { got.push(j - s); if (j - s <= hold) inside++; break; } } got.sort((x, y) => x - y); return { tt: got.length ? got[got.length >> 1] : 0, hit: tries ? inside / tries : 0 }; }
  // Stop and target from how far this market really travels in the time the trader means to hold.
  function levels(t, a, i) { const len = Math.min(i, t.sec ? 180 : 40), r = span(a, i, len), room = Math.max(((r.h - r.l) / a[i].c) * t.p.s, t.sec ? 0.0005 : 0.0009); return { stop: room, target: room * t.p.rr }; }
  function enter(t, side, price, lv, sym, now, r) { const stake = r2(Math.max(1, t.cash * 0.1)); if (t.cash < 1 || t.open) return null; t.open = { sym, side, entry: price, stake, lev: t.lev, sl: price * (1 - side * lv.stop), tp: price * (1 + side * lv.target), at: now, till: now + t.p.hold * 1000, sec: t.sec, k2: t.kind }; if (r) t.open.r = r; return t.open; }
  const worth = (o, p) => r2(Math.max(-o.stake, o.stake * o.lev * (o.side * (p / o.entry - 1) - FEE)));
  // What one candle, or one price, does to an open trade. A candle that touched both counts as the stop.
  function exit(t, b, now) {
    const o = t.open, bad = o.side > 0 ? b.l : b.h, good = o.side > 0 ? b.h : b.l; let p = 0, why = "";
    if (o.side * (bad - o.sl) <= 0) { p = o.side > 0 ? Math.min(o.sl, b.o) : Math.max(o.sl, b.o); why = "stop"; } else if (o.side * (good - o.tp) >= 0) { p = o.tp; why = "target"; } else if (now >= o.till) { p = b.c; why = "time"; } else return null;
    return shut(t, p, why, now);
  }
  function shut(t, p, why, now) { const o = t.open, pnl = worth(o, p); t.cash = r2(t.cash + pnl); t.n++; if (pnl > 0) { t.w++; t.streak = Math.max(1, t.streak + 1); } else t.streak = Math.min(-1, t.streak - 1); t.open = null; t.rest = now + (t.sec ? 4000 : 30000) * (pnl > 0 ? 1 : 2); t.last = { sym: o.sym, side: o.side, entry: o.entry, exit: p, pnl, why, at: o.at, end: now }; return Object.assign({ id: t.id }, o, t.last); }
  const roi = (t) => (t.cash - t.put) / t.put;
  // The worst trader with enough trades to judge is let go. The new one starts from the best one's settings, nudged.
  function shuffle(list, now, rnd = Math.random) {
    const fit = list.filter((t) => t.n >= 15 && !t.open), bust = list.find((t) => t.cash < 1 && !t.open); if (fit.length < 6 && !bust) return null; const s = fit.slice().sort((a, b) => roi(a) - roi(b)), out = bust || s[0], best = list.filter((t) => t.sec === out.sec && t.n >= 15 && t !== out).sort((a, b) => roi(b) - roi(a))[0]; if (!best || roi(out) > -0.004) return null;
    const j = (x, w) => x * (1 + (rnd() - 0.5) * w), was = { name: out.name, roi: roi(out), kind: out.kind }; Object.assign(out, { kind: best.kind, lev: best.lev, p: { n: Math.max(8, Math.round(j(best.p.n, 0.5))), k: Math.min(3, Math.max(1.1, j(best.p.k, 0.3))), s: Math.min(1.6, Math.max(0.4, j(best.p.s, 0.4))), rr: Math.min(3, Math.max(1, j(best.p.rr, 0.4))), hold: Math.max(30, Math.round(j(best.p.hold, 0.6))) }, cash: BOOK, put: BOOK, n: 0, w: 0, streak: 0, gen: out.gen + 1, last: null, rest: now + 5000 });
    return { out: was, name: out.name, from: best.name, lost: was.roi * BOOK };
  }
  const Pit = { because, pace, FEE, BOOK, KINDS, crew, hire, call, levels, enter, worth, exit, shut, roi, shuffle };
  if (typeof module !== "undefined" && module.exports) module.exports = Pit; else root.Pit = Pit;
})(typeof self !== "undefined" ? self : this);
