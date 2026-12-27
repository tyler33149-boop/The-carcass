/* The rules behind Haul: goals, trades at any leverage, and honest odds. Pure functions. Nothing here places an order. A trade that is
   real carries cost, and Vembit's own figures count over anything worked out here. */
(function (root) {
  "use strict";
  const START = 100, FEE = 0.0004; // fee: Vembit's 0.02% each way, as a share of the whole position. Small coins cost more: see Real.cost
  const LEVERS = [1, 2, 3, 5, 10, 15, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000];
  const TF = { "1m": 6e4, "5m": 3e5, "15m": 9e5, "1h": 36e5, "4h": 144e5, "1d": 864e5 };
  const r2 = (x) => Math.round(x * 1e6) / 1e6; // dollars, kept to a millionth: at $1 a trade, wins are parts of a cent

  // How far price can go against a trade before the whole stake is gone: 90% of it lost, fees included.
  const wipe = (lev, fee = FEE) => Math.max(0.0001, 0.9 / lev - fee);
  const profit = (stake, lev, move, fee = FEE) => r2(Math.max(-stake, stake * lev * (move - fee)));

  function atr(bars) {
    const b = bars.slice(-15); if (b.length < 5) return NaN; let s = 0;
    for (let i = 1; i < b.length; i++) s += Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c));
    return s / (b.length - 1) / b[b.length - 1].c;
  }
  function ema(bars, n) { const k = 2 / (n + 1); let e = bars[0].c; for (const b of bars) e = b.c * k + e * (1 - k); return e; }
  // One suggestion per candle size: go with that size's trend, stop 1.5 normal candles away, target 3.
  function suggest(bars) {
    if (bars.length < 60) return null;
    const a = atr(bars), side = ema(bars, 20) >= ema(bars, 50) ? 1 : -1; if (!(a > 0)) return null;
    return { side, stop: a * 1.5, target: a * 3 };
  }
  // From every past candle: did price reach the target or the stop first? Both in one candle counts as the stop.
  function odds(bars, side, stop, target) {
    let win = 0, lose = 0;
    for (let i = 0; i < bars.length - 1; i++) {
      const e = bars[i].c, s = e * (1 - side * stop), t = e * (1 + side * target);
      for (let j = i + 1; j < bars.length && j < i + 250; j++) {
        const b = bars[j]; if (side > 0 ? b.l <= s : b.h >= s) { lose++; break; } if (side > 0 ? b.h >= t : b.l <= t) { win++; break; }
      }
    }
    const n = win + lose; return n >= 30 ? { n, p: win / n } : null;
  }
  // Everything the owner sees before opening: what it wins, what it loses, how often, and the average. fee: what this market costs, in and out.
  function plan({ side, entry, stake, lev, stop, target, fee = FEE }, bars) {
    const w = wipe(lev, fee), wiped = w <= stop, cut = wiped ? w : stop, win = profit(stake, lev, target, fee), lose = wiped ? -stake : profit(stake, lev, -stop, fee), o = odds(bars, side, cut, target);
    return { side, entry, stake, lev, wiped, cut, win, lose, sl: entry * (1 - side * cut), tp: entry * (1 + side * target), fee: r2(stake * lev * fee), p: o ? o.p : null, avg: o ? r2(o.p * win + (1 - o.p) * lose) : null };
  }
  const leverFor = (price, stake, target) => (target > FEE ? price / (stake * (target - FEE)) : Infinity);
  // The price at which this position would have paid for something.
  const priceFor = (cost, t) => t.entry * (1 + t.side * (cost / (t.stake * t.lev) + FEE));

  // ---- the account
  const blank = () => ({ v: 4, at: 0, cash: START, goals: null, active: "", open: [], done: [], won: 0, lost: 0, n: 0, wins: 0, resets: 0, shelf: [], start: START });
  const free = (s) => r2(s.cash - s.open.reduce((a, t) => a + t.stake, 0) - (s.tied || 0)); // tied: what the traders are holding out of the same bank
  const plain = (x) => "$" + (x % 1 ? x.toFixed(2) : x); // $2, or $2.50
  function place(s, p, x, now, most = 20, least = 1) {
    if (!(p.stake >= least)) return `The smallest trade is ${plain(least)}.`;
    if (p.stake > free(s) + 1e-9) return `You have $${Math.max(0, free(s)).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} free. Lower the amount.`;
    if (s.open.length >= most) return `${most} trades is the most at once. Close one first.`;
    const t = { id: `${now}-${Math.random().toString(36).slice(2, 6)}`, symbol: x.symbol, tf: x.tf, goal: x.goal, side: p.side, entry: p.entry, stake: p.stake, lev: p.lev, sl: p.sl, tp: p.tp, wiped: p.wiped, sl0: p.sl, kind: x.waits ? kindOf(p.side, p.entry, x.market) : "market", live: !x.waits, from: x.waits ? x.market : 0, at: now, seen: now };
    s.open.push(t); return t;
  }
  // A buy below the market is a limit order, a buy above it is a stop order; a sell is the other way round.
  const kindOf = (side, entry, price) => (side * (entry - price) < 0 ? "limit" : "stop");
  // A stop order fills at the market once its price is passed, so a fast move costs it. A limit never fills worse.
  function fill(t, price, now) { t.live = true; t.filled = now; if (t.kind === "stop" && t.side * (price - t.entry) > 0) t.entry = price; }
  // Moving the stop, the target or a waiting entry. The stop can't sit past the wipe-out price or the wrong side of the market.
  function amend(t, line, to, price) {
    const gap = price * 1e-4; if (line === "entry") { if (t.live) return; const d = to / t.entry; t.entry = to; t.sl *= d; t.tp *= d; t.sl0 = t.sl; t.kind = kindOf(t.side, to, price); t.from = price; }
    else if (line === "sl") { const edge = t.live ? price : t.entry; t.sl = t.side > 0 ? Math.min(to, edge - gap) : Math.max(to, edge + gap); if (!t.live) t.sl0 = t.sl; }
    else { const edge = t.live ? price : t.entry; t.tp = t.side > 0 ? Math.max(to, edge + gap) : Math.min(to, edge - gap); }
    const out = t.entry * (1 - t.side * wipe(t.lev, t.fees)); t.wiped = t.side * (t.sl - out) <= t.entry * 1e-9; if (t.wiped) t.sl = out;
  }
  // cost: only a real trade has it. It's what has to come off the price's move for this one trade, worked out from what Vembit charged it
  // (real.js). A real loss can go past what was put in, because Vembit takes it from the whole balance.
  const worth = (t, price) => { const move = t.side * (price / t.entry - 1); return t.cost === undefined ? profit(t.stake, t.lev, move) : r2(t.stake * t.lev * (move - t.cost)); };
  // net: what Vembit says it made, for a real one.
  function settle(s, t, price, why, now, net) {
    s.open = s.open.filter((x) => x.id !== t.id);
    if (!t.live) return null;
    const pnl = net !== undefined ? r2(net) : why === "wiped" ? -t.stake : worth(t, price);
    s.cash = r2(s.cash + pnl); s.n++; if (pnl > 0) { s.wins++; s.won = r2(s.won + pnl); } else s.lost = r2(s.lost - pnl);
    const g = (s.goals || []).find((q) => q.id === t.goal); if (g) g.pot = r2((g.pot || 0) + pnl);
    const d = Object.assign({}, t, { exit: price, pnl, why, end: now, bal: s.cash }); s.done = [d].concat(s.done).slice(0, 60); return d;
  }
  // "Catch the high": once a trade is properly ahead, it closes when it has given back 30% of its best gain.
  const GIVE = 0.3;
  function lock(t) { if (!t.trail || !t.peak) return 0; const best = t.side * (t.peak / t.entry - 1) * (1 - GIVE); return best > FEE * 2 ? t.entry * (1 + t.side * best) : 0; }
  const rise = (t, p) => { if (t.trail && (!t.peak || t.side * (p - t.peak) > 0)) t.peak = p; };
  const stopWhy = (t) => (t.wiped ? "wiped" : "stop");
  // What one price does to a trade: fill it, stop it, or pay it.
  function touch(t, price) {
    if (!t.live) return (t.from > t.entry ? price <= t.entry : price >= t.entry) ? "fill" : "";
    if (t.side * (price - t.sl) <= 0) return stopWhy(t);
    const k = lock(t); if (k && t.side * (price - k) <= 0) return "caught"; rise(t, price);
    return t.side * (price - t.tp) >= 0 ? "target" : "";
  }
  // The same, from 1-minute candles since the last look. A candle that touched both counts as the stop. at: when that candle closed.
  function replay(t, bars, ms) {
    for (const b of bars) {
      if (b.t + ms <= t.seen || b.t < t.at) continue;
      if (!t.live) { if (t.from > t.entry ? b.l <= t.entry : b.h >= t.entry) { fill(t, t.side > 0 ? Math.max(t.entry, b.o) : Math.min(t.entry, b.o), b.t); const w = touch(t, b.c); if (w) return { why: w, price: w === "target" ? t.tp : t.sl, at: b.t + ms }; } continue; }
      const bad = t.side > 0 ? b.l : b.h, nice = t.side > 0 ? b.h : b.l;
      if (t.side * (bad - t.sl) <= 0) return { why: stopWhy(t), price: t.wiped ? t.sl : t.side > 0 ? Math.min(t.sl, b.o) : Math.max(t.sl, b.o), at: b.t + ms };
      const k = lock(t); if (k && t.side * (bad - k) <= 0) return { why: "caught", price: t.side > 0 ? Math.min(k, b.o) : Math.max(k, b.o), at: b.t + ms }; rise(t, nice);
      if (t.side * (nice - t.tp) >= 0) return { why: "target", price: t.tp, at: b.t + ms };
    }
    return null;
  }

  // ---------------------------------------------------------------- the bot
  // It has three moves, tries each on three candle sizes, and learns which ones pay. It never uses over 10x, risks
  // about 2% of its own money on a trade, and sits out when nothing it knows has been working.
  const SEED = 100, COSTS = 0.0006, MOVES = { ride: "Trend riding", dip: "Dip buying", burst: "Breakouts" }, SIZES = ["5m", "15m", "1h", "4h"];
  const LEVELS = [ // what a rank opens up; done: finished trades, up: how far ahead of its starting money it must be
    { name: "Clerk", done: 0, up: 0, slots: 4, moves: ["ride", "dip"] }, { name: "Associate", done: 5, up: 0, slots: 5, moves: ["ride", "dip", "burst"] },
    { name: "Senior associate", done: 15, up: 0.01, slots: 6, moves: ["ride", "dip", "burst"] }, { name: "Partner", done: 40, up: 0.05, slots: 8, moves: ["ride", "dip", "burst"] }, { name: "Managing partner", done: 100, up: 0.15, slots: 10, moves: ["ride", "dip", "burst"] }];
  const hatch = (name) => ({ name, on: true, cash: SEED, put: SEED, sent: 0, goals: null, open: [], done: [], n: 0, wins: 0, won: 0, lost: 0, skill: {}, wide: {}, log: [], cases: [], level: 0, risk: 1, limit: 20, born: Date.now() });
  const upBy = (b) => (b.cash + b.sent - b.put) / b.put;
  function level(b) { let l = 0; for (let i = 1; i < LEVELS.length; i++) if (b.n >= LEVELS[i].done && upBy(b) >= LEVELS[i].up) l = i; else break; return Math.max(l, Math.min(b.level || 0, 1)); }
  function series(bars) {
    const n = bars.length, c = bars.map((b) => b.c), e20 = [], e50 = [], rsi = new Array(n).fill(50), tr = []; let a = c[0], z = c[0], g = 0, l = 0, v = bars[0].h - bars[0].l;
    for (let i = 0; i < n; i++) { a += (c[i] - a) * (2 / 21); z += (c[i] - z) * (2 / 51); e20.push(a); e50.push(z); if (i) { const d = c[i] - c[i - 1]; g += (Math.max(d, 0) - g) / 14; l += (Math.max(-d, 0) - l) / 14; rsi[i] = g + l ? (100 * g) / (g + l) : 50; v += (Math.max(bars[i].h - bars[i].l, Math.abs(bars[i].h - c[i - 1]), Math.abs(bars[i].l - c[i - 1])) - v) / 14; } tr.push(v / c[i]); }
    return { c, e20, e50, rsi, tr };
  }
  // The move's call on candle i, from closed candles only: 1 buy, -1 sell, 0 nothing.
  function call(move, bars, s, i) {
    if (i < 55) return 0;
    if (move === "ride") { const d = s.e20[i] > s.e50[i] ? 1 : -1; return d * (s.c[i] - s.e20[i]) > 0 && d * (s.c[i - 1] - s.e20[i - 1]) <= 0 ? d : 0; }
    if (move === "dip") return s.rsi[i - 1] < 30 && s.rsi[i] >= 30 ? 1 : s.rsi[i - 1] > 70 && s.rsi[i] <= 70 ? -1 : 0;
    let hi = -Infinity, lo = Infinity; for (let k = i - 20; k < i; k++) { hi = Math.max(hi, bars[k].h); lo = Math.min(lo, bars[k].l); } return s.c[i] > hi && s.c[i - 1] <= hi ? 1 : s.c[i] < lo && s.c[i - 1] >= lo ? -1 : 0;
  }
  const reach = (move, a, wide = 1) => ({ stop: a * 1.5 * wide, target: a * (move === "dip" ? 2 : 3) });
  // How the move has done on these candles, one trade at a time, fees and slippage in. avg is in units of the amount risked.
  function drill(move, bars, s) {
    let n = 0, sum = 0;
    for (let i = 55; i < bars.length - 1; i++) {
      const d = call(move, bars, s, i); if (!d) continue; const e = bars[i + 1].o, { stop, target } = reach(move, s.tr[i]), sl = e * (1 - d * stop), tp = e * (1 + d * target); let r = null, j = i + 1;
      for (; j < bars.length; j++) { const b = bars[j]; if (d > 0 ? b.l <= sl : b.h >= sl) { r = -1; break; } if (d > 0 ? b.h >= tp : b.l <= tp) { r = target / stop; break; } }
      if (r === null) break; n++; sum += r - COSTS / stop; i = j;
    }
    return { n, avg: n ? sum / n : 0 };
  }
  // Practice on past candles counts, and its own finished trades count three times as much.
  function score(b, k, d) { const m = b.skill[k] || { n: 0, r: 0 }, w = d.n + 3 * m.n; return w >= 5 ? { sc: (d.n * d.avg + 3 * m.r) / w, half: 1 } : { sc: 0.01, half: 0.5 }; } // too little to go on: a half-size try
  // Research: the best move that says go on these candles, or why it was passed over.
  function lead(b, bars, tf) {
    const s = series(bars), i = bars.length - 1, L = LEVELS[level(b)], trend = s.e20[i] > s.e50[i] ? 1 : -1; let best = null;
    for (const move of L.moves) { const d = call(move, bars, s, i); if (!d) continue; const k = `${move}-${tf}`, x = drill(move, bars, s), { sc, half } = score(b, k, x); if (!best || sc > best.sc) best = { move, k, side: d, sc, half, tr: s.tr[i], n: x.n, avg: x.avg }; }
    if (best) Object.assign(best, reach(best.move, best.tr, (b.wide || {})[best.move] || 1)); return { trend, rsi: s.rsi[i], best };
  }
  // Risk: how much to put on, or a refusal. share is 1 for a full-size trade.
  function size(b, x, price, share, now) {
    const day = new Date(now).toDateString(), lost = -b.done.filter((d) => new Date(d.end).toDateString() === day).reduce((a, d) => a + d.pnl, 0);
    if (lost >= (b.cash + lost) * (b.limit / 100)) return `today's ${b.limit}% loss limit has been reached`;
    if (b.open.length >= LEVELS[level(b)].slots) return `all ${LEVELS[level(b)].slots} trade slots are in use`;
    if (b.open.filter((t) => t.side === x.side).length >= Math.max(2, Math.ceil(LEVELS[level(b)].slots * 0.6))) return `the firm already has enough ${x.side > 0 ? "buys" : "sells"} open`;
    const notional = (b.cash * (b.risk / 100) * share) / (x.stop + COSTS), stake = Math.min(b.cash * 0.25, free(b), Math.max(1, notional / 5)), lev = Math.max(1, Math.min(10, Math.floor(notional / stake)));
    if (!(stake >= 1)) return "there isn't enough money free"; const w = wipe(lev), wiped = w <= x.stop, cut = wiped ? w : x.stop;
    return { side: x.side, entry: price, stake: r2(stake), lev, wiped, sl: price * (1 - x.side * cut), tp: price * (1 + x.side * x.target), risk: stake * lev * (cut + FEE) };
  }
  // Review: what a finished trade's own candles say about why it passed or failed. Everything is measured in R, the
  // distance from the way in to the first stop. bars run from before the trade to as long after it as there is.
  function dissect(d, bars, ms, events, look = {}) { // look.trend: false when the trade was meant to go against the trend
    const R = Math.abs(d.entry - (d.sl0 || d.sl)) || d.entry * 0.001, from = d.filled || d.at, inside = bars.filter((b) => b.t + ms > from && b.t <= d.end), before = bars.filter((b) => b.t + ms <= from), after = bars.filter((b) => b.t > d.end).slice(0, 20);
    if (!inside.length) return null; const hi = Math.max(...inside.map((b) => b.h), d.exit), lo = Math.min(...inside.map((b) => b.l), d.exit), up = (d.side > 0 ? hi - d.entry : d.entry - lo) / R, down = (d.side > 0 ? d.entry - lo : hi - d.entry) / R, notes = [], tags = [];
    const say = (tag, t) => { tags.push(tag); notes.push(t); }; let trend = 0, noise = 0; if (before.length >= 55) { trend = ema(before, 20) > ema(before, 50) ? 1 : -1; noise = atr(before) * d.entry; }
    if (d.pnl > 0) { if (down < 0.35) say("clean", "It went the right way almost from the start."); else if (down > 0.8) say("close", "It nearly hit the stop before it worked. That's as much luck as judgement."); }
    else { if (up >= 1) say("gave", `It was ahead by ${up.toFixed(1)} times the risk, then gave it all back. Catch the high would have kept some.`); else if (up < 0.25 && d.pnl + d.stake * d.lev * FEE <= 0) say("wrong", "It went the wrong way from the start."); }
    if (d.wiped || d.why === "wiped") say("lever", `At ${d.lev}x there was only ${(wipe(d.lev) * 100).toFixed(2)}% of room. The leverage lost this one, not the idea.`);
    if (noise && R < noise * 0.9 && d.pnl <= 0) say("tight", "The stop was closer than one normal candle, so ordinary movement could hit it.");
    if (trend && trend !== d.side && look.trend !== false) say("against", d.pnl > 0 ? "It won while going against the trend." : "It went against the trend.");
    const ev = (events || []).find((e) => from > e.t - 36e5 && from < e.t + 36e5); if (ev) say("news", `It was opened within an hour of ${ev.n}.`);
    const fees = d.stake * d.lev * FEE; if (d.pnl <= 0 && d.pnl + fees > 0) say("fees", "The idea made money, but fees took more than it made.");
    if (d.pnl <= 0 && d.why !== "you" && after.length && after.some((b) => d.side * ((d.side > 0 ? b.h : b.l) - d.tp) >= 0)) say("early", "After it was stopped out, price went on to the target. The stop was too close.");
    if (d.why === "you" && after.length) { const best = Math.max(...after.map((b) => d.side * ((d.side > 0 ? b.h : b.l) - d.exit))) / R; if (best > 1) say("soon", `It was closed by hand, and price then ran another ${best.toFixed(1)} times the risk.`); }
    if (d.why === "time") notes.push(d.pnl > 0 ? "Time ran out while it was ahead." : "Time ran out while it was behind.");
    if (!notes.length) notes.push(d.pnl > 0 ? "It worked as planned." : d.why === "you" ? "It was closed by hand at a loss, before the stop." : "A normal loss. The stop did its job."); return { up: r2(up), down: r2(down), tags, notes, full: after.length >= 20 };
  }
  function learn(b, d) { const m = b.skill[d.k] || (b.skill[d.k] = { n: 0, r: 0 }); m.n++; m.r = r2(m.r + d.pnl / d.risk); }

  const Goal = { SEED, MOVES, SIZES, LEVELS, hatch, upBy, level, series, call, drill, score, lead, size, dissect, learn, lock, kindOf, fill, amend, ema, START, FEE, LEVERS, TF, r2, wipe, profit, atr, suggest, odds, plan, leverFor, priceFor, blank, free, plain, place, worth, settle, touch, replay };
  if (typeof module !== "undefined" && module.exports) module.exports = Goal; else root.Goal = Goal;
})(typeof self !== "undefined" ? self : this);
