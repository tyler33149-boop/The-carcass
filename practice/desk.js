/* Crash Test: the Trade tab's pretend account. Pure functions on plain data, so the page can keep it and the tests can check it.
   It never asks anyone to do anything: there is no real-money switch in this file, and nothing here can reach an exchange.

   Three ways to trade, all on pretend money:
   - Hold: press and hold the top half of the chart to go long, the bottom half to go short; letting go closes it.
   - Slide: slide up to buy or down to sell; the trade stays open with the mode's stop and target.
   - Bots: the bots' suggestions, taken by themselves while the Trade tab is open, if you turn that on. */
(function (root) {
  "use strict";
  const C = typeof module === "object" && module.exports ? require("./engine.js") : root.Crash;
  const MODES = {
    steady: { name: "Steady", say: "Small, methodical bets: 5% of the account at 2x, a 2% stop and a 4% target.", stake: 5, lev: 2, stop: 2, take: 4, most: 3 },
    big: { name: "Big bets", say: "Big swings: 25% of the account at 5x, a 3% stop and a 9% target. Wins and losses come fast.", stake: 25, lev: 5, stop: 3, take: 9, most: 2 },
  };
  const COST = 0.0002, START = 1000, KEEP = 200; // 0.02% each way, about the spread Vembit charged on the owner's trades (no fee)
  const fresh = () => ({ v: 1, cash: START, open: [], done: [], mode: "steady", auto: false, n: 0, amt: 0, lev: 2, sl: 2, tp: 4 });
  // lev, sl and tp: the order ticket's leverage and stop and target (percent of price, 0 for none). The modes fill them in.
  const LEV_MAX = 1000;
  // amt: dollars per trade the owner picked. 0 means the mode's share of the account.
  const AMT_MAX = 1000;

  function tidy(a) {
    const f = fresh();
    if (!a || typeof a !== "object") return f;
    const ok = (p) => p && ["BTC", "ETH", "SOL", "XRP", "DOGE", "ADA", "LINK", "LTC", "AVAX", "BNB", "SUI", "NEAR"].includes(p.coin) && (p.side === 1 || p.side === -1) && [p.entry, p.put, p.size].every((x) => Number.isFinite(+x) && +x > 0);
    return {
      v: 1, cash: Number.isFinite(+a.cash) ? +a.cash : START, mode: MODES[a.mode] ? a.mode : "steady", auto: !!a.auto, n: +a.n || 0, amt: Number.isFinite(+a.amt) ? Math.min(AMT_MAX, Math.max(0, Math.round(+a.amt))) : 0,
      lev: Number.isFinite(+a.lev) && +a.lev >= 1 ? Math.min(LEV_MAX, Math.round(+a.lev)) : MODES[a.mode] ? MODES[a.mode].lev : 2,
      sl: Number.isFinite(+a.sl) ? Math.min(50, Math.max(0, +a.sl)) : MODES[a.mode] ? MODES[a.mode].stop : 2,
      tp: Number.isFinite(+a.tp) ? Math.min(500, Math.max(0, +a.tp)) : MODES[a.mode] ? MODES[a.mode].take : 4,
      open: (Array.isArray(a.open) ? a.open : []).filter(ok).slice(0, 20),
      done: (Array.isArray(a.done) ? a.done : []).filter((x) => x && Number.isFinite(+x.pnl)).slice(-KEEP),
    };
  }

  const pnlOf = (p, price) => { const raw = p.side * p.size * (price - p.entry); return Math.max(raw, -p.put); };
  function equity(a, prices) { return a.cash + a.open.reduce((s, p) => s + p.put + pnlOf(p, (prices && prices[p.coin]) || p.entry), 0); }

  // Opens a trade. `how` is "hold", "slide" or "bot". Hold trades have no stop or target of their own: you let go.
  function open(a, o) {
    const m = MODES[a.mode], stake = o.stake != null ? o.stake : m.stake, lev = o.lev != null ? o.lev : m.lev, price = +o.price;
    if (!(price > 0)) return { a, err: "No live price yet." };
    const put = o.amt > 0 ? +o.amt : o.stake == null && a.amt > 0 ? a.amt : equity(a, { [o.coin]: price }) * stake / 100;
    const size = put * lev / price, fee = size * price * COST, side = o.side;
    if (put + fee > a.cash || put < 1) return { a, err: "Not enough pretend money left for that." };
    const sp = o.stop != null ? +o.stop : m.stop, tk = o.take != null ? +o.take : m.take; // 0 means none
    const stop = o.how === "hold" || !(sp > 0) ? null : price * (1 - side * sp / 100);
    const take = o.how === "hold" || !(tk > 0) ? null : price * (1 + side * tk / 100);
    const p = { id: "t" + (a.n + 1), coin: o.coin, side, entry: price, at: o.at || Date.now(), put, size, lev, stop, take, how: o.how || "slide", why: String(o.why || "").slice(0, 160) };
    return { a: Object.assign({}, a, { cash: a.cash - put - fee, n: a.n + 1, open: a.open.concat([p]) }), p };
  }

  function close(a, id, price, why, at) {
    const p = a.open.find((x) => x.id === id); if (!p) return { a };
    const pnl = pnlOf(p, price), fee = why === "wiped" ? 0 : p.size * price * COST;
    const d = { id: p.id, coin: p.coin, side: p.side, entry: p.entry, exit: price, from: p.at, to: at || Date.now(), lev: p.lev, how: p.how, why: why || "you", pnl: pnl - fee - p.size * p.entry * COST, put: p.put };
    return { a: Object.assign({}, a, { cash: a.cash + p.put + pnl - fee, open: a.open.filter((x) => x !== p), done: a.done.concat([d]).slice(-KEEP) }), d };
  }

  // A new price for one coin: stops, targets and wipe-outs that it reaches are closed, in that order.
  function tick(a, coin, price, at) {
    const out = [];
    for (const p of a.open.filter((x) => x.coin === coin)) {
      const wipe = p.entry * (1 - p.side / p.lev);
      let why = null, at_ = price;
      if (p.side * (price - wipe) <= 0) { why = "wiped"; at_ = price; }
      else if (p.stop !== null && p.side * (price - p.stop) <= 0) why = "stop";
      else if (p.take !== null && p.side * (price - p.take) >= 0) why = "target";
      if (why) { const r = close(a, p.id, at_, why, at); a = r.a; out.push(r.d); }
    }
    return { a, closed: out };
  }

  /* Suggested trades: what three of the tested bots want on a coin's daily prices (Trend flip, Breakout, Slow trend), and which way
     the live price has moved in the last minute. Two bots agreeing makes a suggestion; three make a strong one. */
  const VOTERS = [{ bot: "flip" }, { bot: "breakout" }, { bot: "slow" }];
  function suggest(coin, bars, ticks) {
    if (!bars || bars.length < 260) return null;
    const votes = VOTERS.map((v) => { const d = C.tidy({ bot: v.bot, coin }), w = C.want(bars, d); return { bot: v.bot, name: C.BOTS[v.bot].name, w: w[w.length - 1] }; });
    const up = votes.filter((v) => v.w > 0), dn = votes.filter((v) => v.w < 0), side = up.length >= 2 ? 1 : dn.length >= 2 ? -1 : 0;
    if (!side) return { coin, side: 0, votes, say: "The bots don't agree on " + coin + " right now." };
    const with_ = side > 0 ? up : dn, t = (ticks || []).filter((x) => x.t >= (ticks[ticks.length - 1] || { t: 0 }).t - 60000);
    const move = t.length >= 2 ? t[t.length - 1].p / t[0].p - 1 : 0, along = Math.sign(move) === side;
    return { coin, side, strong: with_.length === 3, votes, move, along,
      say: `${with_.map((v) => v.name).join(with_.length === 3 ? ", " : " and ").replace(/, ([^,]*)$/, " and $1")} want ${coin} ${side > 0 ? "up" : "down"}` + (t.length < 2 ? "." : move === 0 ? "; the last minute was flat." : `; the last minute moved ${move > 0 ? "+" : "−"}${Math.abs(move * 100).toFixed(2)}%, ${along ? "the same way" : "against it"}.`) };
  }

  // What the bots do by themselves on a tick, when that's turned on: take a suggestion that two bots or more back and that the last
  // minute agrees with, if that coin has no bot trade open and the mode has room; close a bot trade the bots no longer back.
  function auto(a, s, price, at) {
    if (!a.auto || !s) return { a, did: null };
    const mine = a.open.filter((x) => x.coin === s.coin && x.how === "bot");
    for (const p of mine) if (s.side !== p.side) { const r = close(a, p.id, price, "bots turned", at); return { a: r.a, did: r.d }; }
    if (!s.side || mine.length || !s.along || a.open.filter((x) => x.how === "bot").length >= MODES[a.mode].most) return { a, did: null };
    const r = open(a, { coin: s.coin, side: s.side, price, how: "bot", at, why: s.say });
    return r.p ? { a: r.a, did: r.p } : { a, did: null };
  }

  function stats(a) {
    const d = a.done, wins = d.filter((x) => x.pnl > 0).length, sum = d.reduce((s, x) => s + x.pnl, 0);
    return { trades: d.length, wins, sum, best: d.reduce((m, x) => Math.max(m, x.pnl), 0), worst: d.reduce((m, x) => Math.min(m, x.pnl), 0) };
  }

  /* The brain's scoreboard. A lock is {coin, side, price, at}: the coin's last daily close when it locked. One day on, the first daily
     close at least a day later says whether it went the way the lock said. Before costs, and a day is a short time: it's a record,
     not a promise. */
  const DAY = 864e5;
  function lockScore(locks, barsOf) {
    const out = { n: locks.length, checked: 0, right: 0, sum: 0, rows: [] };
    for (const l of locks) {
      const b = barsOf(l.coin); let r = null;
      if (b && b.length) { const a = b.find((x) => x.t >= l.at + DAY - 1); if (a) r = l.side * (a.c / l.price - 1); }
      if (r !== null) { out.checked++; out.sum += r; if (r > 0) out.right++; }
      out.rows.push(Object.assign({}, l, { move: r }));
    }
    out.avg = out.checked ? out.sum / out.checked : 0;
    return out;
  }
  // A new lock is kept unless the same coin locked the same way in the last day.
  function addLock(locks, l) {
    if (locks.some((x) => x.coin === l.coin && x.side === l.side && l.at - x.at < DAY)) return locks;
    return locks.concat([l]).slice(-60);
  }

  // What one trade would put in and risk, for the amount picker: {put, controls, atStop}.
  function sizeOf(a, price, coin) {
    const m = MODES[a.mode], put = a.amt > 0 ? a.amt : equity(a, { [coin]: price }) * m.stake / 100, lev = a.lev || m.lev, sl = a.sl != null ? a.sl : m.stop, tp = a.tp != null ? a.tp : m.take;
    return { put, lev, controls: put * lev, atStop: sl > 0 ? Math.min(put, put * lev * sl / 100) : put, stop: sl, take: tp, room: 100 / lev, fee: put * lev * COST * 2 };
  }
  const Desk = { LEV_MAX, AMT_MAX, sizeOf, lockScore, addLock, MODES, START, COST, fresh, tidy, equity, open, close, tick, suggest, auto, stats, pnlOf };
  if (typeof module === "object" && module.exports) module.exports = Desk; else root.Desk = Desk;
})(typeof self !== "undefined" ? self : this);
