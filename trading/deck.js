/*
 * Next Moves and the Bot Forge: the rules, with no page code. Play money only.
 *
 * A card is one market and one suggestion from five agents (long, short or stand aside). The player takes it,
 * flips it or passes. Each decision is then settled on real 5-minute prices, for the player and for the
 * desk's own call, so the two can be compared. Nothing here can place an order.
 *
 * Points are for reading, sitting out and beating the desk. Never pay points for trading more or bigger.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const Desk = inNode ? require("./desk.js") : root.Desk;
  const Factory = inNode ? require("./factory.js") : root.Factory;
  const Learn = inNode ? require("./learn.js") : root.Learn;

  const HOUR = 36e5, M5 = 3e5;
  const MARKETS = [["BTCUSD", "Bitcoin"], ["ETHUSD", "Ethereum"], ["SOLUSD", "Solana"], ["XRPUSD", "XRP"], ["XAUUSD", "Gold"],
    ["EURUSD", "Euro / dollar"], ["USOIL", "US oil"], ["NAS100", "Nasdaq 100"]].map(([symbol, name]) => ({ symbol, name }));
  const nameOf = (s) => (MARKETS.find((m) => m.symbol === s) || { name: s }).name;
  const START = 1000, FEE = 0.0002, MAX_LEV = 10, HOLD = 24 * HOUR, REDEAL = 4 * HOUR;
  const RISKS = { small: 0.5, normal: 1, bold: 2 }; // % of the play bankroll lost if the stop is hit
  const r2 = (x) => Math.round(x * 100) / 100;
  const pct = (x, d = 1) => (x > 0 ? "+" : "") + x.toFixed(d) + "%";
  const word = (s) => (s === 1 ? "long" : s === -1 ? "short" : "stand aside");

  // ---------------------------------------------------------------- cards
  // bars: closed 1-hour candles, oldest first. Null when there isn't enough to judge.
  // crew: who votes and which learned rules apply (see learn.js). A Chief sits twice, so it counts as two votes.
  function makeCard(symbol, bars, crew = Learn.freshCrew()) {
    if (bars.length < 120) return null;
    const { members, quorum } = Learn.seats(crew), seats = members.length, rules = crew.rules || {};
    const cfg = { mode: "council", members, quorum,
      risk: { pct: 20, leverage: 3, slPct: 5, dailyLossLimitUsd: 0, maxTradesPerDay: 6 } };
    const now = Desk.readNow(bars, cfg), past = Desk.backtest(bars, cfg).stats;
    const c = bars.map((b) => b.c), last = c[c.length - 1], n = c.length - 1;
    const rsi = Desk.ind.rsi(c, 14)[n], avg = Desk.ind.sma(c, 50)[n];
    const adx = Desk.ind.adx(bars.map((b) => b.h), bars.map((b) => b.l), c, 14)[n];
    const day = (last / c[n - 24] - 1) * 100, days = Math.round((bars[n].t - bars[0].t) / (24 * HOUR));
    const lean = now.target, agree = now.votes.filter((v) => v.pos === lean && lean).length;
    const against = now.votes.slice(0, crew.active.length).filter((v) => v.pos === -lean && lean);
    const weak = lean !== 0 && past.trades >= 3 && past.profitFactor < 1;
    const fading = lean !== 0 && agree < quorum;
    const taught = lean !== 0 && !weak && !fading && !!rules.trend && (last > avg) !== (lean === 1);
    const call = weak || fading || taught ? 0 : lean;
    const pro = [], con = [];
    if (call) {
      pro.push(`${agree} of ${seats} votes say ${word(call)}.`);
      if ((last > avg) === (call === 1)) pro.push(`Price is ${last > avg ? "above" : "below"} its 50-hour average.`); else con.push(`Price is still ${last > avg ? "above" : "below"} its 50-hour average.`);
      if (past.trades >= 3) pro.push(`This same vote made ${pct(past.returnPct)} over ${past.trades} trades in the last ${days} days.`);
      else con.push(`This vote has traded only ${past.trades} time${past.trades === 1 ? "" : "s"} here in ${days} days, so there's little proof.`);
      if (against.length) con.push(`${against.map((v) => v.name).join(" and ")} say${against.length === 1 ? "s" : ""} the opposite.`);
      if (adx < 20) con.push(`The trend is weak (strength ${Math.round(adx)} of 100).`); else if (adx >= 25) pro.push(`The trend is strong (strength ${Math.round(adx)} of 100).`);
      if (call === 1 && rsi > 68) con.push(`It has already run up hard (RSI ${Math.round(rsi)}).`);
      if (call === -1 && rsi < 32) con.push(`It has already dropped hard (RSI ${Math.round(rsi)}).`);
      if (!con.length) con.push(`${days} days of history is a short test. It can still be wrong.`);
    } else {
      if (weak) pro.push(`The agents lean ${word(lean)}, but this vote lost money here over ${days} days (${pct(past.returnPct)}).`);
      else if (fading) pro.push(`The last signal was ${word(lean)}, but only ${agree} of ${seats} votes still back it.`);
      else if (taught) pro.push(`The agents lean ${word(lean)}, but the School's rule is not to fight the 50-hour trend.`);
      else pro.push("The agents don't agree on a direction.");
      if (adx < 20) pro.push(`The trend is weak (strength ${Math.round(adx)} of 100).`);
      con.push("If it moves without you, you miss it. That costs nothing.");
    }
    const slPct = Math.max(0.15, r2(now.atrPct * Learn.stopAtr(rules)));
    if (call && rules.wider) pro.push("The School gave this stop 35% more room, after too many got clipped.");
    if (call && rules.sooner) pro.push("The School set a nearer target, after too many wins were given back.");
    return { symbol, name: nameOf(symbol), call, lean, agree, votes: now.votes.slice(0, crew.active.length).map((v) => ({ id: v.id, name: v.name, pos: v.pos, chief: v.id === crew.chief })), pro, con,
      price: last, t: bars[n].t, day: r2(day), slPct, tpPct: r2(slPct * Learn.targetX(rules)), past: { returnPct: past.returnPct, trades: past.trades, profitFactor: past.profitFactor, days },
      spark: c.slice(-72) };
  }
  const isClosed = (bars, now) => !bars.length || now - bars[bars.length - 1].t > 4 * HOUR;
  // Best-backed calls first, then the ones to sit out.
  const rank = (cards) => cards.slice().sort((a, b) => Math.abs(b.call) - Math.abs(a.call) || b.agree - a.agree || b.past.profitFactor - a.past.profitFactor);

  // A market comes back once its last decision is settled, and at least four hours after it was made.
  function canDeal(symbol, plays, now) {
    return !plays.some((p) => p.symbol === symbol && (!p.you || now - p.openedAt < REDEAL));
  }

  // ---------------------------------------------------------------- decisions
  const openNotional = (plays) => plays.filter((p) => !p.you && p.side).reduce((s, p) => s + p.notional, 0);

  // Size so that hitting the stop, fees included, costs the chosen share of the bankroll.
  function size(card, risk, bank, plays = [], playing = true) {
    const want = (bank * RISKS[risk]) / 100, perDollar = card.slPct / 100 + 2 * FEE;
    const room = MAX_LEV * bank - (playing ? openNotional(plays) : 0);
    const notional = Math.max(0, Math.min(want / perDollar, room));
    return { notional: r2(notional), loss: r2(notional * perDollar), gain: r2(notional * (card.tpPct / 100 - 2 * FEE)), lev: r2(notional / bank), full: notional < want / perDollar * 0.2 };
  }

  // side: 1, -1 or 0 (pass)
  function decide(card, side, risk, bank, plays, entry, now, read) {
    const s = size(card, risk, bank, plays, side !== 0);
    if (side && s.full) throw new Error("Your play money is fully used. Let something finish first.");
    const action = side === 0 ? (card.call ? "pass" : "sit out") : side === card.call ? "take" : card.call ? "flip" : "went anyway";
    const nil = { pnl: 0, why: "no trade", exit: entry, t: now };
    const p = { id: `${now}-${card.symbol}`, symbol: card.symbol, openedAt: now, entry, slPct: card.slPct, tpPct: card.tpPct, notional: s.notional, risk,
      call: card.call, side, action, read: !!read, you: side ? null : nil, desk: card.call ? null : nil };
    return p;
  }

  const pnlAt = (p, side, price) => r2((side * (price - p.entry) / p.entry - 2 * FEE) * p.notional);

  // Where one side of a decision stands on 5-minute bars. Null while still open.
  function outcome(p, side, bars, now) {
    const stop = p.entry * (1 - side * p.slPct / 100), goal = p.entry * (1 + side * p.tpPct / 100), end = p.openedAt + HOLD;
    let last = p.entry, lastT = p.openedAt;
    const done = (exit, why, t) => ({ pnl: pnlAt(p, side, exit), why, exit, t });
    for (const b of bars) {
      if (b.t + M5 <= p.openedAt || b.t >= end) continue;
      const mid = b.t < p.openedAt; // the bar it opened in: its high and low may be from before
      const lo = mid ? b.c : b.l, hi = mid ? b.c : b.h, o = mid ? b.c : b.o;
      if (side === 1 ? lo <= stop : hi >= stop) return done(side === 1 ? Math.min(stop, o) : Math.max(stop, o), "stop", b.t);
      if (side === 1 ? hi >= goal : lo <= goal) return done(goal, "target", b.t);
      last = b.c; lastT = b.t;
    }
    return now >= end ? done(last, "24 hours up", lastT) : null;
  }
  function settle(p, bars, now) {
    if (!bars.length) return p;
    const q = Object.assign({}, p);
    if (!q.you) q.you = outcome(p, p.side, bars, now);
    if (!q.desk) q.desk = p.side === p.call && q.you && q.you.why !== "closed early" ? q.you : outcome(p, p.call, bars, now);
    return q;
  }
  const isOpen = (p) => !p.you || !p.desk;
  const closeEarly = (p, price, now) => Object.assign({}, p, { you: { pnl: pnlAt(p, p.side, price), why: "closed early", exit: price, t: now } });

  // ---------------------------------------------------------------- score
  const LEVELS = [["Rookie", 0], ["Apprentice", 50], ["Chart reader", 150], ["Strategist", 350], ["Risk manager", 700], ["Desk head", 1200]];
  const beat = (p) => !isOpen(p) && p.call !== 0 && p.side !== p.call && p.you.pnl > p.desk.pnl;
  const points = (p) => (p.read ? 5 : 0) + (p.action === "sit out" ? 10 : 0) + (beat(p) ? 20 : 0);

  // Binning the same bot on the same market again counts once.
  const binned = (forged) => new Set(forged.filter((f) => f.verdict === "bin" && f.action === "bin").map((f) => f.bot + f.symbol)).size;

  function score(plays, forged = []) {
    const settled = plays.filter((p) => !isOpen(p)).sort((a, b) => a.openedAt - b.openedAt);
    const you = r2(START + plays.reduce((s, p) => s + (p.you ? p.you.pnl : 0), 0)), desk = r2(START + plays.reduce((s, p) => s + (p.desk ? p.desk.pnl : 0), 0));
    // compared on finished cards only, so one side isn't ahead just because the other is still open
    let a = START, b = START;
    const path = [{ you: a, desk: b }].concat(settled.map((p) => ({ you: (a = r2(a + p.you.pnl)), desk: (b = r2(b + p.desk.pnl)) })));
    const xp = plays.reduce((s, p) => s + points(p), 0) + binned(forged) * 10;
    let lv = 0; while (lv + 1 < LEVELS.length && xp >= LEVELS[lv + 1][1]) lv++;
    const next = LEVELS[lv + 1] || null;
    const count = (f) => plays.filter(f).length;
    const badge = (name, how, have, need) => ({ name, how, have: Math.min(have, need), need, got: have >= need });
    const badges = [
      badge("Homework", "Read the reasons on 5 cards", count((p) => p.read), 5),
      badge("Cool head", "Sit out 5 stand-aside cards", count((p) => p.action === "sit out"), 5),
      badge("Bullet dodger", "Pass on 3 calls that went on to lose", count((p) => p.action === "pass" && beat(p)), 3),
      badge("Contrarian", "Beat the desk with 3 flips", count((p) => p.action === "flip" && beat(p)), 3),
      badge("Stuck to the plan", "Let 5 trades end at their stop, target or time limit", count((p) => p.side && p.you && p.you.why !== "closed early"), 5),
      badge("Desk beater", "Be ahead of the desk after 10 finished cards", a > b ? settled.length : Math.min(settled.length, 9), 10),
      badge("Quality control", "Bin 3 bots the Forge says to bin", binned(forged), 3),
    ];
    return { you, desk, path, settled: settled.length, xp, level: lv, title: LEVELS[lv][0], next: next && { title: next[0], at: next[1] }, from: LEVELS[lv][1], badges };
  }

  // ---------------------------------------------------------------- bot forge
  const STYLES = {
    trend: { name: "Trend rider", ids: ["supertrend", "psar-trend", "trend-ema"], help: "Follows a move until it turns. Loses in choppy markets." },
    dip: { name: "Dip buyer", ids: ["zscore-revert", "rsi-reversal", "bollinger-revert"], help: "Bets that a big move snaps back. Loses when it doesn't." },
    breakout: { name: "Breakout hunter", ids: ["atr-breakout", "breakout", "keltner-breakout"], help: "Jumps on sudden big moves. Expect plenty of false starts." },
    momentum: { name: "Momentum", ids: ["macd-momentum", "triple-ema", "adx-trend"], help: "Waits for speed and direction to agree, so it trades less." },
  };
  const TEMPERS = {
    careful: { name: "Careful", pct: 10, leverage: 1, slPct: 3 },
    steady: { name: "Steady", pct: 20, leverage: 3, slPct: 5 },
    bold: { name: "Bold", pct: 30, leverage: 5, slPct: 5 },
  };
  const forgeRisk = (temper) => { const t = TEMPERS[temper]; return { pct: t.pct, leverage: t.leverage, slPct: t.slPct, tpPct: 0, maxTradesPerDay: 6, startCash: START, dailyLossLimitUsd: START * 0.08 }; };
  const botRisk = (temper, cash) => { const t = TEMPERS[temper]; return { mode: "percent", amount: t.pct, leverage: t.leverage, tpPct: 0, slPct: t.slPct, maxOpen: 1, side: "both",
    dailyLossLimitUsd: Math.max(1, r2(cash * 0.08)), maxTradesPerDay: 6 }; };

  function judge(b) {
    const s = b.test, why = [];
    if (s.liquidated || b.train.liquidated) return { verdict: "bin", why: ["It wiped out the account in testing."] };
    if (s.trades === 0) return { verdict: "bin", why: ["It never traded on the unseen prices."] };
    if (s.returnPct <= 0) return { verdict: "bin", why: [`It lost money on prices it hadn't seen (${pct(s.returnPct)}).`] };
    if (b.train.returnPct <= 0) why.push("It lost money on the older prices, so the newer gain may be luck.");
    if (s.trades < 8) why.push(`Only ${s.trades} trade${s.trades === 1 ? "" : "s"} on unseen prices. Too few to trust.`);
    if (s.profitFactor < 1.1) why.push(`It won only $${s.profitFactor.toFixed(2)} for each $1 lost.`);
    if (s.maxDrawdownPct > 15) why.push(`It fell ${s.maxDrawdownPct.toFixed(1)}% at its worst.`);
    if (b.steady < 0.7) why.push("Small changes to its settings turn it into a loser.");
    return why.length ? { verdict: "tweak", why } : { verdict: "make", why: [`It made ${pct(s.returnPct)} over ${s.trades} trades on prices it hadn't seen, and small setting changes didn't break it.`] };
  }
  const ORDER = { make: 0, tweak: 1, bin: 2 };

  function forge(bars, style, temper) {
    const risk = forgeRisk(temper), cut = Math.floor(bars.length * 0.7), unseen = bars.slice(cut);
    const out = STYLES[style].ids.map((id) => {
      const best = Desk.optimize(bars, id, risk);
      const run = (params) => Desk.backtest(unseen, { mode: "solo", members: [{ id, params }], risk });
      const near = Factory.nudges(best.params).map((p) => run(p).stats.returnPct);
      const eq = run(best.params).curve.map((x) => x.eq), step = Math.max(1, Math.floor(eq.length / 80));
      const b = { id, name: Desk.AGENTS[id].name, params: best.params, train: best.train, test: best.test,
        steady: near.length ? near.filter((x) => x > 0).length / near.length : 0, path: eq.filter((_, k) => k % step === 0 || k === eq.length - 1) };
      return Object.assign(b, judge(b));
    });
    out.sort((a, b) => ORDER[a.verdict] - ORDER[b.verdict] || b.test.returnPct - a.test.returnPct);
    return { bots: out, from: unseen[0].t, to: unseen[unseen.length - 1].t };
  }
  // Vembit's own 90-day test has the last word. It can lower a verdict, never raise it.
  function secondOpinion(bot, s) {
    const weak = Factory.weakness(s);
    if (!weak) return Object.assign({}, bot, { vembit: s });
    return Object.assign({}, bot, { vembit: s, verdict: s.returnPct <= 0 || s.liquidated ? "bin" : "tweak", why: [`Vembit's own 90-day test disagrees: it ${weak}.`].concat(bot.verdict === "make" ? [] : bot.why) });
  }

  const Deck = { MARKETS, nameOf, START, MAX_LEV, RISKS, HOLD, LEVELS, STYLES, TEMPERS, word, makeCard, isClosed, rank, canDeal, size, decide, pnlAt, outcome, settle, isOpen, closeEarly,
    beat, points, binned, score, forge, judge, secondOpinion, forgeRisk, botRisk };
  if (inNode) module.exports = Deck; else root.Deck = Deck;
})(typeof self !== "undefined" ? self : this);
