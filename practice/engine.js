/* Crash Test: the rules. Plain arithmetic on daily prices, shared by the page and the tests. Nothing here asks anything of
   anyone: it takes candles ({t, o, h, l, c}, oldest first, one per finished day) and a design, and says what the bot would
   have done. A bot decides on a day's close and acts at the next day's open, so it never sees a price before it could have.

   Money is pretend. A stake is the share of the account put on a trade; leverage multiplies it; a stop is how far the price
   may go against the trade before it's sold. Costs: a cut of every buy and sale, and a nightly charge on borrowed money. */
(function (root) {
  "use strict";
  const DAY = 864e5, FIRST = Date.UTC(2018, 0, 1), TRIAL = 90, LEVS = [1, 2, 3, 5, 10], CARRY = 0.0003;

  const n = (label, def, min, max, step, unit) => ({ label, def, min, max, step, unit });
  const BOTS = {
    slow: { name: "Slow trend", say: "Goes with the price while it's above its long average, and the other way below it.",
      set: { len: n("Average of the last", 100, 30, 250, 10, "days") } },
    flip: { name: "Trend flip", say: "Follows a line that sits under a rising price and over a falling one, and turns when the price crosses it (Supertrend).",
      set: { len: n("Measures the swings over", 10, 5, 30, 1, "days"), mult: n("Line sits", 3, 1, 6, 0.5, "swings away") } },
    cross: { name: "Average cross", say: "Goes up when the short average crosses above the long one, and down when it crosses below.",
      set: { fast: n("Short average", 20, 5, 60, 1, "days"), slow: n("Long average", 50, 20, 250, 5, "days") } },
    breakout: { name: "Breakout", say: "Goes with a price that beats every high or low of recent weeks, and leaves when it falls back past a shorter range.",
      set: { inn: n("Beats the last", 20, 10, 90, 1, "days"), out: n("Leaves past the last", 10, 3, 45, 1, "days") } },
    dip: { name: "Dip buyer", say: "Buys when the price has fallen hard for days (a low RSI) and sells once it has bounced.",
      set: { low: n("Buys under RSI", 30, 10, 45, 1, ""), high: n("Sells over RSI", 55, 40, 80, 1, "") } },
    learn: { name: "Learns from losses", say: "Goes with the trend at first. When a trade loses, it remembers the pattern it went in on (trend, RSI, the last two days) and takes the other side the next time that pattern shows up. A win keeps the side it had.",
      set: { len: n("Trend: average of the last", 50, 20, 200, 10, "days"), hold: n("Holds each trade", 3, 1, 15, 1, "days") } },
    more: { name: "Buys more as it falls", up: true, nostop: true, say: "Buys a piece, then another each time the price falls further, and sells everything once it's back above the average price paid by a set amount.",
      set: { drop: n("Buys again every", 8, 5, 25, 1, "% lower"), take: n("Sells at", 8, 4, 30, 1, "% over the average"), buys: n("Pieces at most", 5, 2, 10, 1, "") } },
    grid: { name: "Grid", up: true, nostop: true, say: "Spreads buy lines under the price and sells each piece one line higher. Earns in a sideways market, gets stuck in a long fall.",
      set: { gap: n("Lines are", 10, 8, 20, 1, "% apart"), lines: n("Lines", 4, 3, 10, 1, "") } },
  };
  const HOLD = { id: "hold", name: "Just holding", say: "Buys on the first day and keeps it, with no leverage and no costs." };

  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const num = (x, d) => (Number.isFinite(+x) && x !== "" && x !== null ? +x : d);

  // Any design, however partial or odd, made into one the rules can run.
  function tidy(d) {
    d = d || {};
    const bot = BOTS[d.bot] ? d.bot : "slow", B = BOTS[bot], set = {};
    for (const k in B.set) { const s = B.set[k]; set[k] = clamp(Math.round(num(d.set && d.set[k], s.def) / s.step) * s.step, s.min, s.max); }
    if (bot === "cross" && set.fast >= set.slow) set.fast = Math.max(B.set.fast.min, set.slow - 5);
    if (bot === "breakout" && set.out > set.inn) set.out = set.inn;
    if (bot === "dip" && set.high <= set.low) set.high = Math.min(B.set.high.max, set.low + 10);
    return {
      bot, set, coin: String(d.coin || "BTC").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 8) || "BTC",
      stake: clamp(num(d.stake, 20), 1, 100), lev: LEVS.includes(+d.lev) ? +d.lev : 2,
      stop: B.nostop ? 0 : clamp(num(d.stop, 8), 0, 50), side: B.up || d.side === "up" ? "up" : "both",
      cost: clamp(num(d.cost, 0.1), 0, 2),
    };
  }
  const key = (d) => { d = tidy(d); return [d.bot, ...Object.values(d.set), d.coin, d.stake, d.lev, d.stop, d.side, d.cost].join("|"); };

  // ---- measures, each one value per day, null until there's enough to say.
  function sma(x, p) { const o = new Array(x.length).fill(null); let s = 0; for (let i = 0; i < x.length; i++) { s += x[i]; if (i >= p) s -= x[i - p]; if (i >= p - 1) o[i] = s / p; } return o; }
  function rsi(x, p) {
    const val = (u, d) => (u + d === 0 ? 50 : d === 0 ? 100 : 100 - 100 / (1 + u / d));
    const o = new Array(x.length).fill(null); let up = 0, dn = 0;
    for (let i = 1; i < x.length; i++) {
      const ch = x[i] - x[i - 1], u = Math.max(ch, 0), d = Math.max(-ch, 0);
      if (i <= p) { up += u / p; dn += d / p; if (i === p) o[i] = val(up, dn); continue; }
      up = (up * (p - 1) + u) / p; dn = (dn * (p - 1) + d) / p; o[i] = val(up, dn);
    }
    return o;
  }
  function atr(b, p) {
    const o = new Array(b.length).fill(null); let a = 0;
    for (let i = 0; i < b.length; i++) {
      const tr = i ? Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c)) : b[i].h - b[i].l;
      if (i < p) { a += tr / p; if (i === p - 1) o[i] = a; } else { a = (a * (p - 1) + tr) / p; o[i] = a; }
    }
    return o;
  }

  // What each signal bot wants at each day's close: 1 up, -1 down, 0 out.
  function want(b, d) {
    const c = b.map((x) => x.c), s = d.set, w = new Array(b.length).fill(0);
    if (d.bot === "slow") { const m = sma(c, s.len); for (let i = 0; i < b.length; i++) w[i] = m[i] === null ? 0 : Math.sign(c[i] - m[i]); }
    else if (d.bot === "cross") { const f = sma(c, s.fast), l = sma(c, s.slow); for (let i = 0; i < b.length; i++) w[i] = l[i] === null ? 0 : Math.sign(f[i] - l[i]); }
    else if (d.bot === "flip") {
      const a = atr(b, s.len); let dir = 0, up = 0, dn = 0;
      for (let i = 0; i < b.length; i++) {
        if (a[i] === null) continue;
        const mid = (b[i].h + b[i].l) / 2, u = mid - s.mult * a[i], v = mid + s.mult * a[i];
        if (!dir) { dir = c[i] >= mid ? 1 : -1; up = u; dn = v; }
        else {
          up = c[i - 1] > up ? Math.max(u, up) : u; dn = c[i - 1] < dn ? Math.min(v, dn) : v;
          if (dir === 1 && c[i] < up) dir = -1; else if (dir === -1 && c[i] > dn) dir = 1;
        }
        w[i] = dir;
      }
    } else if (d.bot === "breakout") {
      let at = 0;
      for (let i = s.inn; i < b.length; i++) {
        let hi = -Infinity, lo = Infinity, ho = -Infinity, lw = Infinity;
        for (let j = i - s.inn; j < i; j++) { hi = Math.max(hi, b[j].h); lo = Math.min(lo, b[j].l); }
        for (let j = i - s.out; j < i; j++) { ho = Math.max(ho, b[j].h); lw = Math.min(lw, b[j].l); }
        if (at === 1 && c[i] < lw) at = 0; else if (at === -1 && c[i] > ho) at = 0;
        if (c[i] > hi) at = 1; else if (c[i] < lo && d.side !== "up") at = -1;
        w[i] = at;
      }
    } else if (d.bot === "dip") {
      const r = rsi(c, 14); let at = 0;
      for (let i = 0; i < b.length; i++) {
        if (r[i] === null) continue;
        if (at === 1 && r[i] > s.high) at = 0; else if (at === -1 && r[i] < 100 - s.high) at = 0;
        if (!at && r[i] < s.low) at = 1; else if (!at && d.side !== "up" && r[i] > 100 - s.low) at = -1;
        w[i] = at;
      }
    }
    if (d.side === "up") for (let i = 0; i < w.length; i++) if (w[i] < 0) w[i] = 0;
    return w;
  }

  // ---- running a bot. The window [from, to) is where it trades; days before it only warm up the measures.
  function span(bars, o) {
    let i0 = 0, i1 = bars.length;
    if (o.from != null) while (i0 < bars.length && bars[i0].t < o.from) i0++;
    if (o.to != null) while (i1 > i0 && bars[i1 - 1].t >= o.to) i1--;
    return [i0, i1];
  }

  function run(bars, d, o) {
    d = tidy(d); o = o || {};
    if (d.bot === "more" || d.bot === "grid") return inday(bars, d, o);
    return follow(bars, d.bot === "learn" ? learner(bars, d, o) : want(bars, d), d, o);
  }

  /* Learns from losses. Each close is given a pattern: is the price above its average, is RSI low, middling or high, and were the
     last two days both up, both down or mixed. It starts on the trend's side. After each finished trade it remembers the result
     for the pattern it went in on: a loss means the other side next time, a win keeps the side. It only learns from trades that
     have already closed, so it never knows how a trade ends before it does. With o.plain it never flips, for comparison. */
  function pattern(c, m, r, j) {
    if (m[j] === null || r[j] === null || j < 2) return null;
    const tr = c[j] > m[j] ? 1 : -1, rb = r[j] < 40 ? 0 : r[j] > 60 ? 2 : 1, a = Math.sign(c[j] - c[j - 1]), b = Math.sign(c[j - 1] - c[j - 2]);
    return { tr, key: `${tr > 0 ? "above" : "below"}|${["rsi low", "rsi mid", "rsi high"][rb]}|${a > 0 && b > 0 ? "2 up" : a < 0 && b < 0 ? "2 down" : "mixed"}` };
  }
  function learner(bars, d, o) {
    const c = bars.map((x) => x.c), m = sma(c, d.set.len), r = rsi(c, 14), mem = {};
    let seen = 0;
    return (j, trades, pos) => {
      for (; seen < trades.length; seen++) { const t = trades[seen]; if (t.tag && !o.plain) mem[t.tag] = t.share < 0 ? -t.side : t.side; }
      if (pos) { const age = j - (pos.i0 == null ? (pos.i0 = j) : pos.i0); return { side: age + 1 >= d.set.hold ? 0 : pos.side }; }
      const p = pattern(c, m, r, j); if (!p) return { side: 0 };
      let side = mem[p.key] || p.tr; if (d.side === "up" && side < 0) side = 0;
      return { side, tag: p.key };
    };
  }

  function follow(bars, w, d, o) {
    const [i0, i1] = span(bars, o), start = o.cash || 1000, cost = d.cost / 100, stop = d.stop / 100;
    let cash = start, pos = null, paid = 0, wiped = 0, dead = false, block = 0;
    const eq = [], trades = [];
    const value = (p) => cash + (pos ? pos.put + pos.side * pos.size * (p - pos.entry) : 0);
    const close = (t, p, why) => {
      let pnl = pos.side * pos.size * (p - pos.entry);
      if (pnl < -pos.put) pnl = -pos.put;
      const fee = why === "wiped" ? 0 : pos.size * p * cost, before = pos.before;
      paid += fee; cash += pos.put + pnl - fee;
      trades.push({ from: pos.from, to: t, side: pos.side, entry: pos.entry, exit: p, gain: pos.side * (p / pos.entry - 1) * d.lev, share: (cash - before) / before, buys: 1, why, tag: pos.tag });
      if (why === "stop" || why === "wiped") block = pos.side;
      if (why === "wiped") wiped++;
      pos = null;
      if (cash < start * 0.01) dead = true;
    };
    const open = (t, p, side, tag) => {
      const put = cash * d.stake / 100, size = put * d.lev / p, fee = size * p * cost;
      if (put <= 0 || dead) return;
      paid += fee; const before = cash; cash -= put + fee;
      pos = { side, entry: p, from: t, buys: 1, put, size, before, tag, i: 0 };
    };
    for (let i = i0; i < i1; i++) {
      const b = bars[i], ask = typeof w === "function" ? (i > 0 ? w(i - 1, trades, pos) : { side: 0 }) : null, wantNow = ask ? ask.side : i > 0 ? w[i - 1] : 0;
      if (pos && wantNow !== pos.side) close(b.t, b.o, "rule");
      if (block && wantNow !== block) block = 0;
      if (!pos && wantNow && wantNow !== block && !dead) open(b.t, b.o, wantNow, ask && ask.tag);
      if (pos) pos.i = i;
      if (pos) {
        const wipeAt = pos.entry * (1 - pos.side / d.lev), stopAt = stop ? pos.entry * (1 - pos.side * stop) : null;
        // Whichever the price reaches first going against the trade: the stop if it's nearer, else the wipe-out.
        const near = stopAt !== null && (pos.side === 1 ? stopAt > wipeAt : stopAt < wipeAt) ? [stopAt, "stop"] : [wipeAt, "wiped"];
        const worst = pos.side === 1 ? b.l : b.h, hit = pos.side === 1 ? worst <= near[0] : worst >= near[0];
        if (hit) {
          const gapped = pos.side === 1 ? b.o <= near[0] : b.o >= near[0];
          close(b.t, gapped && near[1] === "stop" ? b.o : near[0], near[1]);
        }
      }
      if (pos) { const fee = pos.put * (d.lev - 1) * CARRY; cash -= fee; paid += fee; }
      eq.push({ t: b.t, v: value(b.c) });
    }
    return finish(bars, i0, i1, eq, trades, pos, { paid, wiped, dead, start });
  }

  // The two bots that act inside a day. Each day is walked from the open to the nearer of the high and low, then the other, then
  // the close, the way most testers do it with daily prices. They hold pieces ("lots"), long only.
  function inday(bars, d, o) {
    const [i0, i1] = span(bars, o), start = o.cash || 1000, cost = d.cost / 100, s = d.set;
    let cash = start, lots = [], paid = 0, wiped = 0, dead = false, center = null, cycle = null;
    const eq = [], trades = [];
    const value = (p) => cash + lots.reduce((a, x) => a + x.put + x.size * (p - x.entry), 0);
    const pieces = d.bot === "more" ? s.buys : s.lines;
    const buy = (t, p, k) => {
      const base = cycle ? cycle.base : value(p), put = base * d.stake / 100 / pieces;
      if (put > cash || put <= 0 || dead) return false;
      const size = put * d.lev / p, fee = size * p * cost;
      if (!cycle) cycle = { base, from: t, before: value(p) };
      cash -= put + fee; paid += fee; lots.push({ entry: p, put, size, k, from: t });
      return true;
    };
    const sell = (t, p, which, why) => {
      for (const x of which) {
        let pnl = x.size * (p - x.entry); if (pnl < -x.put) pnl = -x.put;
        const fee = why === "wiped" ? 0 : x.size * p * cost; cash += x.put + pnl - fee; paid += fee;
      }
      const before = cycle ? cycle.before : start, avg = avgOf(which);
      lots = lots.filter((x) => !which.includes(x));
      trades.push({ from: Math.min(...which.map((x) => x.from)), to: t, side: 1, entry: avg, exit: p, gain: (p / avg - 1) * d.lev, share: (value(p) - before) / before, buys: which.length, why });
      if (!lots.length) cycle = null; else cycle.before = value(p);
      if (why === "wiped") wiped++;
      if (cash < start * 0.01 && !lots.length) dead = true;
    };
    const avgOf = (ls) => { const u = ls.reduce((a, x) => a + x.size, 0); return ls.reduce((a, x) => a + x.size * x.entry, 0) / u; };
    const wipeLine = () => { // the price at which every piece together has lost what was put in
      const u = lots.reduce((a, x) => a + x.size, 0), put = lots.reduce((a, x) => a + x.put, 0);
      return lots.length ? avgOf(lots) - put / u : -Infinity;
    };
    // Moves the price from a to b, doing every buy and sale on the way in order.
    const walk = (t, a, b) => {
      for (let guard = 0; guard < 200; guard++) {
        if (dead) return;
        const down = b < a, w = wipeLine();
        if (down && lots.length && b <= w) { const p = Math.min(a, w); sell(t, p, lots.slice(), "wiped"); if (d.bot === "grid") center = null; a = p; continue; }
        if (d.bot === "more") {
          if (!lots.length) { if (!buy(t, a, 0)) return; continue; }
          const last = lots[lots.length - 1].entry, next = last * (1 - s.drop / 100), goal = avgOf(lots) * (1 + s.take / 100);
          if (down && lots.length < s.buys && b <= next) { const p = Math.min(a, next); if (!buy(t, p, lots.length)) return; a = p; continue; }
          if (!down && b >= goal) { const p = Math.max(a, goal); sell(t, p, lots.slice(), "target"); a = p; continue; }
          return;
        }
        // grid
        if (center === null) center = a;
        if (!lots.length && a > center * (1 + s.gap / 100)) center = a;
        const g = s.gap / 100, held = new Set(lots.map((x) => x.k));
        if (down) {
          let k = 0, best = null;
          for (k = 1; k <= s.lines; k++) { const L = center * Math.pow(1 - g, k); if (!held.has(k) && L < a && b <= L && (best === null || L > best[0])) best = [L, k]; }
          if (best) { if (!buy(t, best[0], best[1])) return; a = best[0]; continue; }
          return;
        }
        let best = null;
        for (const x of lots) { const L = center * Math.pow(1 - g, x.k) * (1 + g); if (L > a && b >= L && (best === null || L < best[0])) best = [L, x]; }
        if (best) { sell(t, best[0], [best[1]], "target"); a = best[0]; continue; }
        return;
      }
    };
    for (let i = i0; i < i1; i++) {
      const b = bars[i], hiFirst = b.h - b.o < b.o - b.l, path = hiFirst ? [b.o, b.h, b.l, b.c] : [b.o, b.l, b.h, b.c];
      for (let j = 1; j < path.length; j++) walk(b.t, path[j - 1], path[j]);
      for (const x of lots) { const fee = x.put * (d.lev - 1) * CARRY; cash -= fee; paid += fee; }
      eq.push({ t: b.t, v: value(b.c) });
    }
    const pos = lots.length ? { side: 1, entry: avgOf(lots), from: Math.min(...lots.map((x) => x.from)), buys: lots.length, put: lots.reduce((a, x) => a + x.put, 0), size: lots.reduce((a, x) => a + x.size, 0) } : null;
    return finish(bars, i0, i1, eq, trades, pos, { paid, wiped, dead, start });
  }

  function finish(bars, i0, i1, eq, trades, pos, x) {
    const end = eq.length ? eq[eq.length - 1].v : x.start;
    return { eq, trades, pos, end, start: x.start, paid: x.paid, wiped: x.wiped, dead: x.dead, bars: i1 - i0, from: i0 < i1 ? bars[i0].t : null, to: i0 < i1 ? bars[i1 - 1].t : null };
  }

  // ---- what a run comes to.
  function worstDrop(vals) { let top = -Infinity, w = 0, at = [0, 0], ti = 0; vals.forEach((v, i) => { if (v > top) { top = v; ti = i; } const dd = 1 - v / top; if (dd > w) { w = dd; at = [ti, i]; } }); return { drop: w, at }; }

  // Every fall of a third or more within 45 days, found from the price alone.
  function crashes(bars) {
    const out = []; let i = 0;
    while (i < bars.length) {
      let p = i;
      for (let j = Math.max(0, i - 45); j <= i; j++) if (bars[j].c > bars[p].c) p = j;
      if (bars[i].c <= bars[p].c * (2 / 3) && (!out.length || bars[p].t > out[out.length - 1].to)) {
        let lo = i; for (let j = i; j < Math.min(bars.length, p + 46); j++) if (bars[j].c < bars[lo].c) lo = j;
        const dt = new Date(bars[p].t);
        out.push({ id: "c" + bars[p].t, name: dt.toLocaleString("en", { month: "short", timeZone: "UTC" }) + " " + dt.getUTCFullYear(), from: bars[p].t, to: bars[lo].t, coin: bars[lo].c / bars[p].c - 1 });
        i = lo + 1; continue;
      }
      i++;
    }
    return out;
  }

  function sealed(now) { const end = Math.floor(now / DAY) * DAY; return { from: end - 365 * DAY, to: end }; }

  function report(bars, d, o) {
    d = tidy(d); o = o || {};
    const now = o.now != null ? o.now : bars.length ? bars[bars.length - 1].t + DAY : Date.now(), S = sealed(now);
    const r = run(bars, d, { from: FIRST, to: S.from, cash: 1000, plain: o.plain });
    if (r.bars < 60) return null;
    const [i0] = span(bars, { from: FIRST }), p0 = bars[i0].c;
    const days = r.eq.map((x, i) => ({ t: x.t, eq: x.v, hold: 1000 * bars[i0 + i].c / p0 }));
    const yrs = {};
    days.forEach((x, i) => { const y = new Date(x.t).getUTCFullYear(); (yrs[y] = yrs[y] || []).push(i); });
    const years = Object.keys(yrs).map((y) => {
      const ix = yrs[y], a = ix[0] ? days[ix[0] - 1] : { eq: 1000, hold: 1000 }, z = days[ix[ix.length - 1]];
      return { year: +y, days: ix.length, bot: z.eq / a.eq - 1, coin: z.hold / a.hold - 1, trades: r.trades.filter((t) => new Date(t.to).getUTCFullYear() === +y).length, drop: worstDrop([a.eq, ...ix.map((i) => days[i].eq)]).drop };
    });
    const cb = o.crashBars || bars, at = (t) => { let k = 0; while (k < days.length - 1 && days[k + 1].t <= t) k++; return k; };
    const cr = crashes(cb.filter((b) => b.t >= FIRST && b.t < S.from)).map((c) => {
      const a = at(c.from), z = at(c.to), bot = days[z].eq / days[a].eq - 1, coin = days[z].hold / days[a].hold - 1;
      return Object.assign({}, c, { bot, coin, ok: bot >= -0.1 });
    });
    const W = worstDrop(days.map((x) => x.eq)), H = worstDrop(days.map((x) => x.hold));
    const growth = r.end / 1000 - 1, span_ = (days[days.length - 1].t - days[0].t + DAY) / (365 * DAY), perYear = growth <= -1 ? -1 : Math.pow(1 + growth, 1 / span_) - 1;
    let streak = 0, run_ = 0; for (const t of r.trades) { if (t.share < 0) { run_++; streak = Math.max(streak, run_); } else run_ = 0; }
    const best3 = r.trades.map((t) => t.share).sort((a, b) => b - a).slice(0, 3);
    const noLuck = best3.reduce((a, s) => a / (1 + s), r.end / 1000) - 1;
    const out = {
      design: d, from: days[0].t, to: days[days.length - 1].t, days, years, crashes: cr,
      worst: { drop: W.drop, from: days[W.at[0]].t, to: days[W.at[1]].t }, growth, perYear, noLuck,
      trades: r.trades.length, wins: r.trades.filter((t) => t.share > 0).length, streak, paid: r.paid, wiped: r.wiped, dead: r.dead,
      hold: { growth: days[days.length - 1].hold / 1000 - 1, worst: H.drop }, sealed: S, list: r.trades,
    };
    out.plain = plain(out); out.hint = hint(out); out.marks = marks(out, o);
    return out;
  }

  const pc = (x, dp) => (x >= 0 ? "+" : "−") + Math.abs(x * 100).toFixed(dp == null ? 0 : dp) + "%";
  function plain(r) {
    const name = BOTS[r.design.bot].name, y0 = new Date(r.from).getUTCFullYear(), y1 = new Date(r.to).getUTCFullYear();
    if (r.dead) return `${name} on ${r.design.coin} lost the whole pretend account between ${y0} and ${y1}.`;
    return `${name} on ${r.design.coin} turned $1,000 into $${Math.round(1000 * (1 + r.growth)).toLocaleString("en")} from ${y0} to ${y1} (${pc(r.perYear)} a year), and at its worst was ${Math.round(r.worst.drop * 100)}% under its best. Just holding: ${pc(r.hold.growth)}, worst ${Math.round(r.hold.worst * 100)}% under.`;
  }
  function hint(r) {
    if (r.wiped) return `Leverage wiped out the stake ${r.wiped} time${r.wiped > 1 ? "s" : ""}. Try less leverage or a closer stop.`;
    if (r.paid > 300) return `Costs came to $${Math.round(r.paid).toLocaleString("en")} on a $1,000 account. Fewer trades would keep more.`;
    const bad = r.crashes.filter((c) => !c.ok);
    if (bad.length) return `It lost more than 10% in ${bad.length} crash${bad.length > 1 ? "es" : ""}, the worst in ${bad.sort((a, b) => a.bot - b.bot)[0].name}.`;
    const y = r.years.slice().sort((a, b) => a.bot - b.bot)[0];
    return y && y.bot < 0 ? `Its worst year was ${y.year} (${pc(y.bot)}).` : "Nothing stood out as hurting it.";
  }

  /* The five marks. Their thresholds were set before any results were seen: don't change them to fit. `seen` is what's known about
     this coin's sealed year: null if it's still sealed, else {key, ok} from the first look. */
  function marks(r, o) {
    o = o || {};
    const seen = o.seen || null, k = key(r.design), days = o.days || 0;
    let five = null, rule5 = "Made money in the sealed year on the first look.";
    if (seen) {
      if (seen.key === k) five = !!seen.ok;
      else { rule5 = "This coin's year has been looked at, so only 90 days of practice in profit can earn this."; five = days >= TRIAL ? (o.live || 0) > 0 : null; }
    }
    return [
      { id: "pays", name: "Pays", rule: "At least 4% a year after costs.", ok: r.perYear >= 0.04 },
      { id: "holds", name: "Holds up", rule: "Never fell more than 30% under its best.", ok: r.worst.drop <= 0.3 },
      { id: "crash", name: "Survives crashes", rule: "Never lost more than 10% in a crash.", ok: r.crashes.every((c) => c.ok) },
      { id: "luck", name: "Isn't luck", rule: "30 trades or more, and still ahead without its three best.", ok: r.trades >= 30 && r.noLuck > 0 },
      { id: "sealed", name: "Passes the sealed year", rule: rule5, ok: five },
    ];
  }
  const score = (m) => m.filter((x) => x.ok === true).length;

  // The sealed year, run once the settings are picked.
  function unseal(bars, d, o) {
    const S = sealed(o && o.now != null ? o.now : Date.now()), r = run(bars, d, { from: S.from, to: S.to, cash: 1000, plain: o && o.plain });
    if (!r.bars) return null;
    const [i0, i1] = span(bars, S);
    return { from: S.from, to: S.to, bot: r.end / 1000 - 1, coin: bars[i1 - 1].c / bars[i0].o - 1, drop: worstDrop(r.eq.map((x) => x.v)).drop, trades: r.trades.length, days: r.bars };
  }

  // The same bot at each leverage.
  function ladder(bars, d, o) {
    return LEVS.map((lev) => { const r = report(bars, Object.assign({}, tidy(d), { lev }), o); return r && { lev, perYear: r.perYear, drop: r.worst.drop, wiped: r.wiped, dead: r.dead, marks: score(r.marks) }; }).filter(Boolean);
  }

  /* Practice: the bot on the prices since it was started, with pretend money. Nothing runs in the background: the same rule on the
     same prices gives the same trades, so each look works them out again. `price` marks the open trade at the latest price. */
  function practice(bars, d, p, o) {
    d = tidy(d); o = o || {};
    const at = Math.floor(p.at / DAY) * DAY + DAY, cash = p.cash || 1000, r = run(bars, d, { from: at, cash });
    const price = o.price || (bars.length ? bars[bars.length - 1].c : 0);
    let value = r.end;
    if (r.pos && r.eq.length) { const last = bars[bars.length - 1].c; value = r.end + r.pos.side * r.pos.size * (price - last); }
    if (!r.eq.length) value = cash;
    const w = BOTS[d.bot].nostop ? null : want(bars, d), next = w && w.length ? w[w.length - 1] : null;
    const now = o.now != null ? o.now : Date.now();
    return { value, change: value / cash - 1, coin: d.coin, days: Math.max(0, Math.floor((now - p.at) / DAY)), pos: r.pos, trades: r.trades, eq: r.eq, t: at, drop: worstDrop([cash, ...r.eq.map((x) => x.v)]).drop, wiped: r.wiped, dead: r.dead, next };
  }

  const Crash = { DAY, FIRST, TRIAL, LEVS, CARRY, BOTS, HOLD, tidy, key, sma, rsi, atr, want, run, follow, report, crashes, sealed, unseal, ladder, marks, score, practice, worstDrop };
  if (typeof module === "object" && module.exports) module.exports = Crash; else root.Crash = Crash;
})(typeof self !== "undefined" ? self : this);
