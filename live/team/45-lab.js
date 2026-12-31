// 45-lab.js: the sums behind Backtesting and Simulation. Real daily prices from the owner's own platform go in; what happened,
// or what could happen, comes out. Nothing here talks to Claude, and nothing here can place a trade.
const CX = window.CX = window.CX || {};
const K = CX.core, TR = CX.trade, L = CX.lab = {}, DAY = 864e5, kept = new Map();
// Up to ten years of finished days, oldest first. Today's bar isn't finished, so it's left out.
L.history = async function history(plug, symbol, years = 10, tell) {
  const key = `${plug.id}|${symbol}|${years}`, had = kept.get(key); if (had && Date.now() - had.at < 36e5) return had.c;
  const from = Date.now() - years * 365.25 * DAY, raw = plug.history ? await plug.history(symbol, from, tell) : await plug.candles(symbol, "1d", Math.ceil(years * 366));
  const c = (raw || []).filter(x => x.t >= from && x.o > 0 && x.h > 0 && x.l > 0 && x.c > 0 && x.t + DAY <= Date.now()); kept.set(key, { at: Date.now(), c }); return c;
};
L.forget = () => kept.clear();

/* ---------- three plain rules, each decided on a day's close and acted on at the next day's open ---------- */
const mean = (c, i, n) => { let s = 0; for (let k = i - n + 1; k <= i; k++) s += c[k].c; return s / n; };
const wide = (c, i, n) => { const m = mean(c, i, n); let s = 0; for (let k = i - n + 1; k <= i; k++) s += (c[k].c - m) ** 2; return Math.sqrt(s / n); };
const top = (c, i, n) => { let v = -Infinity; for (let k = i - n; k < i; k++) v = Math.max(v, c[k].h); return v; }, low = (c, i, n) => { let v = Infinity; for (let k = i - n; k < i; k++) v = Math.min(v, c[k].l); return v; };
L.usual = (c, i = c.length - 1, n = 14) => { let s = 0; for (let k = i - n + 1; k <= i; k++) s += Math.max(c[k].h - c[k].l, Math.abs(c[k].h - c[k - 1].c), Math.abs(c[k].l - c[k - 1].c)); return s / n; };   // a usual day's move
L.RULES = {
  breakout: { name: "Breakout", rule: "Buy when the price closes above its highest point of the last 20 days. Get out when it closes under its lowest point of the last 10.", now: "closed above its 20-day high", stop: 2, enter: (c, i) => c[i].c > top(c, i, 20), leave: (c, i) => c[i].c < low(c, i, 10) },
  pullback: { name: "Pullback", rule: "In a rising market, wait for a dip under the 20-day average and buy when it climbs back over. Get out at twice the risk, or if the 50-day average breaks.", now: "dipped in a rising market and climbed back", stop: 2, reward: 2, enter: (c, i) => mean(c, i, 20) > mean(c, i, 50) && c[i - 1].c < mean(c, i - 1, 20) && c[i].c > mean(c, i, 20), leave: (c, i) => c[i].c < mean(c, i, 50) },
  reversion: { name: "Back to average", rule: "Buy when the price has fallen unusually far under its 20-day average. Get out when it's back at the average.", now: "fell unusually far under its average", stop: 3, enter: (c, i) => c[i].c < mean(c, i, 20) - 2 * wide(c, i, 20), leave: (c, i) => c[i].c >= mean(c, i, 20) },
};
L.rule = s => { s = String(s || "").toLowerCase(); return L.RULES[s] ? s : /break ?-?out/.test(s) ? "breakout" : /pull ?-?back|buy the dip/.test(s) ? "pullback" : /revers|back to (the )?average/.test(s) ? "reversion" : null; };
L.setups = c => c.length < 60 ? [] : Object.keys(L.RULES).filter(k => L.RULES[k].enter(c, c.length - 1));
const START = 60;
L.backtest = function backtest(c, id) {
  const R = L.RULES[id]; if (!R) throw new Error("There's no rule by that name."); if (c.length < START + 120) return null;
  const trades = [], curve = []; let cash = 100, p = null, buy = false, sell = false, days = 0;
  const out = (px, t) => { const r = px / p.in - 1 - TR.COST; cash = p.cash * (1 + r); trades.push({ r, from: p.t, to: t }); p = null; };
  for (let i = START; i < c.length; i++) { const x = c[i];
    if (p && sell) out(x.o, x.t);
    if (!p && buy) { const s = x.o - R.stop * L.usual(c, i - 1); if (s > 0) p = { in: x.o, stop: s, goal: R.reward ? x.o + R.reward * (x.o - s) : Infinity, t: x.t, cash }; }
    if (p) { days++; if (x.o <= p.stop) out(x.o, x.t); else if (x.l <= p.stop) out(p.stop, x.t); else if (x.h >= p.goal) out(Math.max(x.o, p.goal), x.t); }   // a jump past the stop costs the full jump; stop before goal on the same day
    buy = !p && R.enter(c, i); sell = !!p && R.leave(c, i); curve.push({ t: x.t, v: p ? p.cash * (x.c / p.in - TR.COST) : cash, h: 100 * x.c / c[START].o });
  }
  const fall = k => { let hi = 100, d = 0; for (const x of curve) { hi = Math.max(hi, x[k]); d = Math.max(d, 1 - x[k] / hi); } return d * 100; }, last = curve[curve.length - 1], mid = curve[curve.length >> 1], wins = trades.filter(t => t.r > 0).length;
  const years = []; for (const x of curve) { const y = new Date(x.t).getUTCFullYear(), g = years[years.length - 1]; if (g?.y === y) { g.v = x.v; g.h = x.h; } else years.push({ y, a: g?.v ?? 100, b: g?.h ?? 100, v: x.v, h: x.h }); }
  return { id, name: R.name, from: curve[0].t, to: last.t, bars: curve.length, trades: trades.length, wins, winPct: trades.length ? wins / trades.length * 100 : null, best: trades.length ? Math.max(...trades.map(t => t.r)) * 100 : null, worst: trades.length ? Math.min(...trades.map(t => t.r)) * 100 : null, end: last.v, hold: last.h, fall: fall("v"), holdFall: fall("h"), inPct: days / curve.length * 100, first: mid.v, second: last.v / mid.v * 100, open: !!p, curve, years: years.map(g => ({ year: g.y, rule: (g.v / g.a - 1) * 100, hold: (g.h / g.b - 1) * 100 })) };
};
const pct = v => `${Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en-US") : v.toFixed(1)}%`;
// What the test says, the bad with the good
L.verdict = (r, name) => { if (!r) return ["There isn't enough price history here to test a rule."]; const up = r.end >= 100, yrs = ((r.to - r.from) / 365.25 / DAY).toFixed(1);
  return [`${r.name} on ${name}, ${yrs} years: $100 became ${K.usd(r.end)}. Just holding it became ${K.usd(r.hold)}.`, r.trades ? `${r.trades} trades, ${Math.round(r.winPct)}% of them won. The worst lost ${pct(-r.worst)}. At its lowest it was down ${pct(r.fall)} from its peak${r.holdFall ? `; holding was down ${pct(r.holdFall)}` : ""}.` : "It never found a trade.",
    ...(r.trades && r.trades < 30 ? ["That's too few trades to lean on. It could be luck."] : []), ...(r.trades && (r.first >= 100) !== (r.second >= 100) ? ["It made money in one half of those years and lost it in the other, so it isn't steady."] : []), ...(up && r.end > r.hold ? [] : [up ? "It made less than doing nothing." : "It lost money."]), "This is what happened, not what will happen. Overnight charges aren't counted."]; };

/* ---------- 10,000 tries: real days from this market's own past, shuffled in five-day runs, with its past trend taken out ---------- */
const dice = a => () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
L.RUNS = 10000;
L.simulate = function simulate(c, { price, side = "buy", stop, target, days = 40, runs = L.RUNS, money, show = 90, seed = 7 }) {
  const h = c.slice(-1001), n = h.length - 1; if (n < 100 || !(price > 0)) return null;
  const o = new Float64Array(n), hi = new Float64Array(n), lo = new Float64Array(n), cl = new Float64Array(n); let m = 0; for (let i = 0; i < n; i++) m += Math.log(h[i + 1].c / h[i].c) / n;
  for (let i = 0; i < n; i++) { const p = h[i].c, x = h[i + 1]; o[i] = Math.log(x.o / p); hi[i] = Math.log(Math.max(x.h, x.o, x.c) / p) - m; lo[i] = Math.log(Math.min(x.l, x.o, x.c) / p) - m; cl[i] = Math.log(x.c / p) - m; }
  const rnd = dice(seed), up = side !== "sell", ends = new Float64Array(runs), S = stop > 0 ? Math.log(stop / price) : null, T = target > 0 ? Math.log(target / price) : null, out = { runs, days, price, side, stop, target, done: 0, stopped: 0, won: 0, paths: [], past: n };
  // Do some of the tries. The page calls this a piece at a time so it can draw them as they happen.
  out.step = (k = runs) => { for (const z = Math.min(runs, out.done + k); out.done < z; out.done++) { let v = 0, end = null, at = 0; const path = out.done < show ? [price] : null;
      for (let d = 0; d < days; d++) { if (d % 5 === 0) at = Math.floor(rnd() * n); const j = (at + d % 5) % n;
        if (end === null) { const a = v + o[j], x = v + hi[j], y = v + lo[j];
          if (S !== null && (up ? y <= S : x >= S)) { end = up ? Math.min(S, a) : Math.max(S, a); out.stopped++; } else if (T !== null && (up ? x >= T : y <= T)) { end = T; out.won++; } if (end !== null && !path) break; }
        v += cl[j]; if (path) path.push(price * Math.exp(v)); }
      ends[out.done] = price * Math.exp(end ?? v); if (path) out.paths.push(path); } return out; };
  out.sum = () => { const g = ends.slice(0, out.done), pay = money ? g.map(money) : g, s = Float64Array.from(pay).sort(), q = f => s[Math.min(s.length - 1, Math.floor(f * s.length))]; let t = 0; for (const x of s) t += x;
    return { runs: out.done, days, stopPct: out.stopped / out.done * 100, winPct: out.won / out.done * 100, openPct: (out.done - out.stopped - out.won) / out.done * 100, low: q(0.05), mid: q(0.5), high: q(0.95), worst: s[0], average: t / s.length, money: !!money }; };
  return out;
};
// Dollars at any exit price, for a ticket that has been through TR.check
L.pay = c => to => c.lots ? (c.t.side === "sell" ? -1 : 1) * (to - c.price) * c.market.perLot * c.t.lots : TR.move(c.t.symbol, c.t.side, c.size, c.price, to) - c.cost;
L.simWords = (s, usd, draft) => { const f = v => `${Math.round(v)} in 100`, w = v => v < 0 ? `lose ${usd(-v)}` : `make ${usd(v)}`;
  return [`${f(s.stopPct)} tries hit the ${draft ? "price where you'd get out" : "stop"}${s.winPct ? `, ${f(s.winPct)} reached the target` : ""}, and ${f(s.openPct)} were still open after ${s.days} trading days.`, `In the worst 5 of 100 you ${w(s.low)} or worse. The very worst try: you ${w(s.worst)}.`, `The average of all ${s.runs.toLocaleString("en-US")} tries: you ${w(s.average)}.`,
    "These use how far this market has really moved, with no guess about which way it goes next. Real life can be worse than any of them."]; };
