/* Crash Test: the Heavy hitter. A bot that waits for a burst, jumps in with a small stake at very high leverage (up to 1000x, the
   most Vembit allows on its crypto markets), and holds until the candles show the move is tiring, or rides it while it keeps going.
   This file only works out what it would have done on past candles, with pretend money. Nothing here places an order.

   The rules, all on finished candles:
   - In: a candle that closes past the highest high (or lowest low) of the last `look` candles, with a body at least `burst` times
     the average candle range. It goes in at the next candle's open, the same way as the burst. One trade at a time.
   - Wiped out: at `lev` times leverage a move of 1/lev against the trade (0.1% at 1000x) takes the whole stake, as Vembit's
     liquidation does. It's checked first in every candle, since a candle's low and high come before its close as far as we know.
   - Out when the move tires: a candle closes against the trade with a body of `turn` times the average range, or the trade gives
     back `give` of its best gain, or it has been open `most` candles.
   - Or, with stop "chart" (what most guides on high leverage come down to): a stop `sd` average candle ranges past the entry, and
     the leverage cut, if it has to be, so the liquidation price sits beyond that stop. A loss then costs part of the stake, not all.
   - Costs: the spread, `cost` each way, on the whole leveraged amount. Vembit charged no fee on the owner's trades, only the spread. */
(function (root) {
  "use strict";
  const LEVS = [10, 50, 100, 250, 500, 1000];
  const num = (v, d, a, b) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : d);
  function tidy(o) {
    o = o || {};
    return {
      put: num(o.put, 50, 1, 1000), lev: num(o.lev, 1000, 1, 1000), cost: num(o.cost, 0.0001, 0, 0.01), look: Math.round(num(o.look, 20, 3, 200)),
      burst: num(o.burst, 1.5, 0.2, 10), turn: num(o.turn, 0.6, 0.1, 5), give: num(o.give, 0.5, 0.1, 1), most: Math.round(num(o.most, 240, 1, 5000)),
      side: o.side === "up" ? "up" : "both", cash: num(o.cash, 1000, 1, 1e7), stop: o.stop === "chart" ? "chart" : "liq", sd: num(o.sd, 1, 0.2, 10),
    };
  }
  // Average candle range (high to low) over the `n` candles before i.
  function ranges(bars, n) {
    const out = new Array(bars.length).fill(null); let s = 0;
    for (let i = 0; i < bars.length; i++) { s += bars[i].h - bars[i].l; if (i >= n) s -= bars[i - n].h - bars[i - n].l; if (i >= n - 1) out[i] = s / n; }
    return out;
  }
  // +1, -1 or 0: does candle i call a burst?
  function burst(bars, i, rg, o) {
    if (i < o.look || rg[i - 1] === null) return 0;
    const b = bars[i], body = b.c - b.o; let hi = -Infinity, lo = Infinity;
    for (let k = i - o.look; k < i; k++) { hi = Math.max(hi, bars[k].h); lo = Math.min(lo, bars[k].l); }
    if (b.c > hi && body >= o.burst * rg[i - 1]) return 1;
    if (o.side !== "up" && b.c < lo && -body >= o.burst * rg[i - 1]) return -1;
    return 0;
  }

  function run(bars, opt) {
    const o = tidy(opt), rg = ranges(bars, o.look), trades = []; let cash = o.cash, pos = null, bust = null;
    const shut = (i, px, why) => {
      const exit = why === "wiped" ? pos.liq : px * (1 - pos.side * o.cost);
      const raw = o.put * pos.lev * pos.side * (exit / pos.entry - 1), pnl = why === "wiped" ? -o.put : Math.max(raw, -o.put);
      cash += pnl; trades.push({ side: pos.side, lev: pos.lev, from: bars[pos.i].t, to: bars[i].t, entry: pos.entry, exit, best: pos.bestMove, held: i - pos.i + 1, why, pnl });
      pos = null; if (cash < o.put && bust === null) bust = trades.length;
    };
    for (let i = 1; i < bars.length; i++) {
      const b = bars[i];
      if (!pos && bust === null) {
        const s = burst(bars, i - 1, rg, o);
        if (s) {
          const entry = b.o * (1 + s * o.cost); let lev = o.lev, stop = null;
          if (o.stop === "chart") { const d = Math.max(o.sd * rg[i - 1] / entry, 3 * o.cost, 1e-5); lev = Math.max(1, Math.min(o.lev, Math.floor(1 / (d * 1.25)))); stop = entry * (1 - s * d); }
          pos = { side: s, i, entry, lev, stop, liq: entry * (1 - s / lev), best: entry, bestMove: 0 };
        }
      }
      if (!pos) continue;
      const sd = pos.side;
      const past = (x) => (sd > 0 ? x <= pos.liq : x >= pos.liq);
      if (pos.stop !== null && !past(b.o) && (sd > 0 ? b.l <= pos.stop : b.h >= pos.stop)) { shut(i, pos.stop, "stopped"); continue; }
      if (past(sd > 0 ? b.l : b.h)) { shut(i, pos.liq, "wiped"); continue; }
      pos.best = sd > 0 ? Math.max(pos.best, b.h) : Math.min(pos.best, b.l);
      const gain = sd * (pos.best / pos.entry - 1), now = sd * (b.c / pos.entry - 1); pos.bestMove = gain;
      const body = b.c - b.o, r = rg[i] || 0;
      if (i === pos.i) continue; // the candle it went in on only counts for the stop and liquidation
      if (sd * body < 0 && Math.abs(body) >= o.turn * r) shut(i, b.c, "tired");
      else if (gain > 2 * o.cost && gain - now >= o.give * gain) shut(i, b.c, "gave back");
      else if (i - pos.i + 1 >= o.most) shut(i, b.c, "time");
    }
    if (pos) { const i = bars.length - 1; shut(i, bars[i].c, "still open"); }
    const wins = trades.filter((t) => t.pnl > 0), wiped = trades.filter((t) => t.why === "wiped"), levs = trades.map((t) => t.lev);
    const rangeMed = median(bars.slice(1).map((x) => (x.h - x.l) / x.o));
    return {
      o, trades, wins: wins.length, wiped: wiped.length, stopped: trades.filter((t) => t.why === "stopped").length, levMed: median(levs), sum: cash - o.cash, cash, bust,
      best: trades.reduce((m, t) => Math.max(m, t.pnl), 0), worst: trades.reduce((m, t) => Math.min(m, t.pnl), 0),
      costEach: o.put * o.lev * o.cost * 2, room: 1 / o.lev, rangeMed, from: bars.length ? bars[0].t : null, to: bars.length ? bars[bars.length - 1].t : null, candles: bars.length,
    };
  }
  function median(a) { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  // The same rules at each leverage, so the cost of 1000x shows beside 10x.
  const ladder = (bars, opt) => LEVS.map((lev) => { const r = run(bars, Object.assign({}, opt, { lev })); return { lev, n: r.trades.length, wiped: r.wiped, stopped: r.stopped, wins: r.wins, sum: r.sum, bust: r.bust, levMed: r.levMed }; });

  const Heavy = { LEVS, tidy, ranges, burst, run, ladder, median };
  if (typeof module === "object" && module.exports) module.exports = Heavy; else root.Heavy = Heavy;
})(typeof self !== "undefined" ? self : this);
