/*
 * The School: looks back at past trades, says what went wrong or right, and changes the next decision.
 * No page code, and nothing here can place an order.
 *
 *  review()   one finished trade -> what happened and what to do next time
 *  study()    the desk's trades on recent prices -> agent standings, promotions and rules
 *  tuneUp()   one Vembit bot -> better settings, only if they also win on prices they weren't picked on
 *  botRank()  a title for a Vembit bot. A title never starts a bot or moves it to real money.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const Desk = inNode ? require("./desk.js") : root.Desk;
  const Factory = inNode ? require("./factory.js") : root.Factory;

  const FEE = 0.0002, HOLD_BARS = 24, STOP_ATR = 2, TARGET = 1.5, DAY = 864e5;
  const START = ["trend-ema", "supertrend", "macd-momentum", "zscore-revert", "rsi-reversal"];
  const POOL = Object.keys(Desk.AGENTS).filter((id) => Desk.AGENTS[id].vembit !== false);
  const r2 = (x) => Math.round(x * 100) / 100;
  const word = (s) => (s === 1 ? "long" : "short");

  // ---------------------------------------------------------------- one trade
  const TAGS = {
    leverage: { good: false, title: "Too much leverage", next: "Stay at 10x or less, so a normal wobble can't close the trade." },
    against: { good: false, title: "Fought the trend", next: "Skip trades that go against the 50-bar average." },
    tight: { good: false, title: "Stop too close", next: "Give the stop more room and make the trade smaller to match." },
    gaveback: { good: false, title: "Gave the win back", next: "Take profit sooner once it's well ahead." },
    fair: { good: true, title: "Good trade, bad luck", next: "Change nothing. The plan was followed and the loss was small." },
    lucky: { good: false, title: "Won, but got lucky", next: "Don't repeat it just because it paid. It was deep in the red first." },
    early: { good: true, title: "Won, but left early", next: "It kept going after the exit. Watch whether that keeps happening." },
    clean: { good: true, title: "Clean win", next: "Do this again." },
  };

  // tr: {side: 1|-1, entry, exit, openT, closeT, won, why, leverage}. bars: candles around it, oldest first.
  function review(tr, bars) {
    const out = (tag, what) => ({ tag, title: TAGS[tag].title, good: TAGS[tag].good, next: TAGS[tag].next, what, won: tr.won, t: tr.closeT, side: tr.side });
    const move = tr.side * (tr.exit / tr.entry - 1) * 100;
    if (tr.why === "liquidated" || tr.leverage > 20) {
      if (!tr.won) return out("leverage", `At ${tr.leverage}x, a ${Math.abs(move).toFixed(2)}% move was enough to do the damage.`);
      return out("lucky", `It won at ${tr.leverage}x, where about ${(100 / tr.leverage).toFixed(2)}% the other way wipes out the margin.`);
    }
    let a = -1, b = -1;
    for (let i = 0; i < bars.length; i++) { if (bars[i].t <= tr.openT) a = i; if (bars[i].t <= tr.closeT) b = i; }
    if (a < 50 || b < a) return null; // not enough prices to judge fairly
    const c = bars.map((x) => x.c), avg = Desk.ind.sma(c, 50)[a], atr = Desk.ind.atr(bars.map((x) => x.h), bars.map((x) => x.l), c, 14)[a] / c[a] * 100;
    let best = Math.max(0, move), worst = Math.min(0, move);
    for (let i = a + 1; i < b; i++) { // the exit bar's extremes may come after the exit
      const hi = tr.side * ((tr.side === 1 ? bars[i].h : bars[i].l) / tr.entry - 1) * 100, lo = tr.side * ((tr.side === 1 ? bars[i].l : bars[i].h) / tr.entry - 1) * 100;
      if (hi > best) best = hi; if (lo < worst) worst = lo;
    }
    let after = 0; const later = bars.slice(b + 1, b + 1 + HOLD_BARS);
    for (const x of later) after = Math.max(after, tr.side * ((tr.side === 1 ? x.h : x.l) / tr.exit - 1) * 100);
    const withTrend = (tr.entry > avg) === (tr.side === 1);
    if (!tr.won) {
      if (best >= 1.5 * atr) return out("gaveback", `It was ${best.toFixed(1)}% ahead, then finished ${move.toFixed(1)}%.`);
      if (tr.why === "stop" && move + after > 0.5 * atr) return out("tight", `The stop closed it, then price came back past the entry within ${later.length} bars.`);
      if (!withTrend) return out("against", `It went ${word(tr.side)} while price was ${tr.entry > avg ? "above" : "below"} its 50-bar average.`);
      return out("fair", `It went with the trend, and lost ${Math.abs(move).toFixed(1)}%.`);
    }
    if (-worst > 2 * atr && -worst > move) return out("lucky", `It was ${(-worst).toFixed(1)}% down before it made ${move.toFixed(1)}%.`);
    if (after > 1.5 * move && after > 2 * atr) return out("early", `It made ${move.toFixed(1)}%, then price ran another ${after.toFixed(1)}%.`);
    return out("clean", `It made ${move.toFixed(1)}%${withTrend ? " with the trend behind it" : ""}.`);
  }

  // ---------------------------------------------------------------- the desk's own trades on recent prices
  // Same terms as a card on the Play tab: 2 ATR stop, 1.5x target, out after 24 bars, one at a time.
  const NO_RULES = { trend: false, wider: false, sooner: false };
  const stopAtr = (rules) => STOP_ATR * (rules && rules.wider ? 1.35 : 1);
  const targetX = (rules) => (rules && rules.sooner ? 1 : TARGET);
  const seats = (crew) => { const ids = crew.active.concat(crew.chief ? [crew.chief] : []); return { members: ids.map((id) => ({ id })), quorum: Math.floor(ids.length / 2) + 1 }; };

  function practice(bars, members, quorum, rules = NO_RULES) {
    const { targets } = Desk.deskTargets(bars, members.length === 1 ? { mode: "solo", members } : { mode: "council", members, quorum });
    const c = bars.map((b) => b.c), avg = Desk.ind.sma(c, 50), atr = Desk.ind.atr(bars.map((b) => b.h), bars.map((b) => b.l), c, 14);
    const out = []; let cur = 0, free = 0;
    for (let i = 0; i < bars.length - 1; i++) {
      const t = targets[i]; if (t === null || t === cur) continue;
      cur = t;
      if (!t || i < 50 || i < free || (rules.trend && (c[i] > avg[i]) !== (t === 1))) continue;
      const slPct = (atr[i] / c[i]) * 100 * stopAtr(rules), entry = c[i], stop = entry * (1 - t * slPct / 100), goal = entry * (1 + t * slPct * targetX(rules) / 100);
      let exit = null, why = "time", j = i + 1;
      for (; j <= Math.min(i + HOLD_BARS, bars.length - 1); j++) {
        const b = bars[j];
        if (t === 1 ? b.l <= stop : b.h >= stop) { exit = t === 1 ? Math.min(stop, b.o) : Math.max(stop, b.o); why = "stop"; break; }
        if (t === 1 ? b.h >= goal : b.l <= goal) { exit = goal; why = "target"; break; }
      }
      if (exit === null) { if (i + HOLD_BARS > bars.length - 1) break; j = i + HOLD_BARS; exit = c[j]; } // still open: not a finished trade
      const pct = t * (exit / entry - 1) * 100 - 2 * FEE * 100;
      out.push({ side: t, entry, exit, openT: bars[i].t, closeT: bars[j].t, why, won: pct > 0, r: pct / slPct, leverage: 1 });
      free = j;
    }
    return out;
  }
  const sumR = (list) => list.reduce((s, x) => s + x.r, 0);

  function standings(books) {
    const all = Object.values(books), mid = (b) => b[Math.floor(b.length * 0.6)].t;
    return POOL.map((id) => {
      const trades = all.flatMap((bars) => practice(bars, [{ id }], 1).map((x) => ({ r: x.r, won: x.won, late: x.openT >= mid(bars) })));
      return { id, name: Desk.AGENTS[id].name, trades: trades.length, wins: trades.filter((x) => x.won).length, r: r2(sumR(trades)), early: r2(sumR(trades.filter((x) => !x.late))), late: r2(sumR(trades.filter((x) => x.late))) };
    }).sort((a, b) => b.r - a.r || b.wins - a.wins);
  }

  const RULES = {
    trend: { tag: "against", text: "Don't fight the 50-hour trend" },
    wider: { tag: "tight", text: "Give stops 35% more room" },
    sooner: { tag: "gaveback", text: "Take profit sooner" },
  };
  const freshCrew = () => ({ active: START.slice(), chief: null, rules: Object.assign({}, NO_RULES), log: [], day: "" });

  // At most one swap a day, and only for a clear gap, so one lucky afternoon doesn't rewrite the desk.
  function promote(crew, table, now) {
    const q = { active: crew.active.slice(), chief: crew.chief }, moves = [], by = Object.fromEntries(table.map((x) => [x.id, x]));
    const sit = table.filter((x) => q.active.includes(x.id)), worst = sit[sit.length - 1], best = table.find((x) => !q.active.includes(x.id));
    if (worst && best && worst.trades >= 5 && best.trades >= 5 && worst.r < 0 && best.r > 0 && best.late > 0 && best.r - worst.r >= 3) {
      q.active = q.active.filter((id) => id !== worst.id).concat(best.id);
      moves.push({ at: now, id: worst.id, dir: "down", text: `${worst.name} was benched after losing ${money(-worst.r)} over ${worst.trades} practice trades.` });
      moves.push({ at: now, id: best.id, dir: "up", text: `${best.name} joined the desk after making ${money(best.r)} over ${best.trades}.` });
    }
    const top = table.find((x) => q.active.includes(x.id)), chief = top && top.trades >= 10 && top.r >= 4 && top.early > 0 && top.late > 0 ? top.id : null;
    const old = by[q.chief];
    if (chief !== q.chief && (!old || !q.active.includes(q.chief) || !chief || by[chief].r - old.r >= 2 || old.r < 0)) {
      if (old && q.active.includes(old.id)) moves.push({ at: now, id: old.id, dir: "down", text: `${old.name} is no longer Chief.` });
      if (chief) moves.push({ at: now, id: chief, dir: "up", text: `${by[chief].name} is now Chief, with two votes.` });
      q.chief = chief;
    }
    if (q.chief && !q.active.includes(q.chief)) q.chief = null;
    return Object.assign(q, { moves });
  }
  const money = (r) => (r < 0 ? "-$" : "$") + Math.abs(r * 10).toFixed(0); // every practice trade risks $10

  // A mistake has to show up at least 3 times, and its fix has to help on both the older prices and the newer ones.
  function lessons(books, crew) {
    const { members, quorum } = seats(crew), reviews = [], base = {};
    for (const [symbol, bars] of Object.entries(books)) {
      base[symbol] = practice(bars, members, quorum);
      for (const x of base[symbol]) { const v = review(x, bars); if (v) reviews.push(Object.assign(v, { symbol, r: r2(x.r) })); }
    }
    const count = (tag) => reviews.filter((v) => v.tag === tag).length;
    const split = (make) => { let old = 0, late = 0; for (const [s, bars] of Object.entries(books)) { const cut = bars[Math.floor(bars.length * 0.6)].t; for (const x of make(s, bars)) if (x.openT < cut) old += x.r; else late += x.r; } return { old, late }; };
    const plain = split((s) => base[s]), rules = {}, notes = [];
    for (const [key, d] of Object.entries(RULES)) {
      const n = count(d.tag), fix = split((s, bars) => practice(bars, members, quorum, Object.assign({}, NO_RULES, { [key]: true })));
      const helpsOld = fix.old > plain.old, helpsLate = fix.late > plain.late;
      rules[key] = n >= 3 && helpsOld && helpsLate;
      notes.push({ key, tag: d.tag, title: TAGS[d.tag].title, text: d.text, seen: n, on: rules[key], gain: r2(fix.old + fix.late - plain.old - plain.late),
        why: n < 3 ? `Seen ${n} time${n === 1 ? "" : "s"}. It takes 3 to count as a habit.` : rules[key] ? `Seen ${n} times. The fix helped on older and newer prices, so the desk now uses it.` : `Seen ${n} times, but the fix didn't help on ${helpsLate ? "older" : "newer"} prices.` });
    }
    reviews.sort((a, b) => b.t - a.t);
    return { rules, notes, reviews, trades: Object.values(base).flat().length, r: r2(plain.old + plain.late) };
  }

  // The whole daily class. books: {symbol: closed 1-hour candles}
  function study(crew, books, now) {
    const usable = Object.fromEntries(Object.entries(books).filter(([, b]) => b.length >= 200));
    const day = new Date(now).toISOString().slice(0, 10), markets = Object.keys(usable).length;
    if (!markets) return { crew, table: [], school: null };
    const table = standings(usable); let next = crew;
    const newDay = crew.day !== day && markets >= 3; // too few markets open is no fair test
    if (newDay) {
      const p = promote(crew, table, now);
      next = Object.assign({}, crew, { active: p.active, chief: p.chief, day, log: p.moves.concat(crew.log || []).slice(0, 30) });
    }
    const school = lessons(usable, next);
    if (newDay) {
      for (const k of Object.keys(RULES)) if (!!(crew.rules || {})[k] !== school.rules[k]) next.log = [{ at: now, dir: school.rules[k] ? "rule" : "drop", text: school.rules[k] ? `New rule: ${RULES[k].text.toLowerCase()}.` : `Dropped a rule that stopped helping: ${RULES[k].text.toLowerCase()}.` }].concat(next.log).slice(0, 30);
      next.rules = school.rules;
    }
    return { crew: next, table, school, changed: newDay };
  }

  // ---------------------------------------------------------------- Vembit bots
  const RANKS = ["Benched", "On notice", "Trainee", "Agent", "Senior", "Chief"];
  function botRank(bot) {
    const L = bot.live || {}, n = L.trades || 0, made = L.realised || 0, lev = (bot.risk && bot.risk.leverage) || 1;
    const is = (rank, why) => ({ rank, title: RANKS[rank], why });
    if (lev > 10) return is(0, `It's set to ${lev}x. Nothing over 10x gets a rank.`);
    if (n < 5) return is(2, n ? `${n} finished trade${n === 1 ? "" : "s"}. It takes 5 to earn a rank.` : "No finished trades yet. It takes 5 to earn a rank.");
    if (made <= 0) return n >= 15 ? is(0, `Down after ${n} trades. Keep it off real money.`) : is(1, `Down after ${n} trades. It needs to turn around by trade 15.`);
    if (n >= 30) return is(5, `Still ahead after ${n} trades.`);
    if (n >= 15) return is(4, `Ahead after ${n} trades, enough to start trusting it.`);
    return is(3, `Ahead after ${n} trades. Next rank at 15.`);
  }
  // old: {botId: rank}. A bot seen for the first time is not a promotion.
  function rankMoves(bots, old, now) {
    const ranks = {}, moves = [];
    for (const b of bots) { const k = botRank(b); ranks[b.id] = k.rank; if (old[b.id] !== undefined && old[b.id] !== k.rank) moves.push({ at: now, id: b.id, dir: k.rank > old[b.id] ? "up" : "down", text: `${b.name} ${k.rank > old[b.id] ? "was promoted to" : "dropped to"} ${k.title}.` }); }
    return { ranks, moves };
  }
  const returnOf = (b) => { const L = b.live || {}; return L.startCash ? ((L.equity || L.startCash) / L.startCash - 1) * 100 : null; };
  const board = (bots) => bots.map((b) => ({ bot: b, rank: botRank(b), made: (b.live && b.live.realised) || 0, pct: returnOf(b) })).sort((a, b) => b.rank.rank - a.rank.rank || b.made - a.made || ((b.bot.live || {}).trades || 0) - ((a.bot.live || {}).trades || 0));

  const botTrades = (d) => {
    const b = d.bot || d, list = (d.history && d.history.length ? d.history : null) || b.liveTrades || (b.paper && b.paper.history) || [];
    return list.map((x) => ({ id: x.id, side: x.side === "short" || x.side === -1 ? -1 : 1, entry: +x.entry, exit: +x.exit, openT: +(x.openTime || x.openedAt), closeT: +(x.closeTime || x.closedAt), pnl: +x.pnl, won: +x.pnl > 0,
      why: x.reason === "sl" || x.reason === "stop" ? "stop" : x.reason === "tp" ? "target" : x.reason === "liquidated" ? "liquidated" : "signal", leverage: +(x.leverage || (b.risk && b.risk.leverage) || 1) }))
      .filter((x) => x.entry > 0 && x.exit > 0 && x.openT > 0 && x.closeT > 0).sort((a, b) => b.closeT - a.closeT);
  };

  function tuneUp(bot, bars) {
    if (!Desk.AGENTS[bot.templateId] || bars.length < 400) return null;
    const lev = Math.min(10, bot.risk.leverage), risk = (sl) => ({ pct: Math.min(30, bot.risk.amount), leverage: lev, slPct: sl, tpPct: bot.risk.tpPct || 0, maxTradesPerDay: bot.risk.maxTradesPerDay || 6, startCash: 1000, dailyLossLimitUsd: 80 });
    const cut = Math.floor(bars.length * 0.7), old = bars.slice(0, cut), late = bars.slice(cut);
    const run = (b, params, sl) => Desk.backtest(b, { mode: "solo", members: [{ id: bot.templateId, params }], risk: risk(sl) }).stats;
    const sl0 = bot.risk.slPct || 5, grade = (s) => s.returnPct - s.maxDrawdownPct / 2 - (s.trades < 5 ? 100 : 0);
    let best = null;
    for (const params of [bot.params].concat(Factory.nudges(bot.params))) for (const sl of [...new Set([sl0, r2(sl0 * 0.6), r2(Math.min(10, sl0 * 1.5))])]) { const s = run(old, params, sl), g = grade(s); if (!best || g > best.g) best = { params, sl, g, old: s }; }
    const now = run(late, bot.params, sl0), then = run(late, best.params, best.sl), same = best.sl === sl0 && JSON.stringify(best.params) === JSON.stringify(bot.params);
    const better = !same && then.returnPct > 0 && then.returnPct > now.returnPct + 0.5 && then.maxDrawdownPct <= now.maxDrawdownPct + 2 && then.trades >= 5;
    return { better, same, params: best.params, slPct: best.sl, leverage: lev, now, then, from: late[0].t, to: late[late.length - 1].t };
  }

  // The owner's own closed trades, by leverage.
  function ownTrades(list) {
    const g = [{ name: "10x or less", ok: (l) => l <= 10 }, { name: "11x to 100x", ok: (l) => l > 10 && l <= 100 }, { name: "Over 100x", ok: (l) => l > 100 }];
    return g.map((x) => { const t = list.filter((y) => x.ok(+y.leverage || 1)); return { name: x.name, trades: t.length, wins: t.filter((y) => y.pnl > 0).length, wiped: t.filter((y) => y.reason === "liquidated").length, pnl: r2(t.reduce((s, y) => s + (+y.pnl || 0), 0)) }; }).filter((x) => x.trades);
  }

  const Learn = { TAGS, RULES, RANKS, POOL, NO_RULES, freshCrew, seats, stopAtr, targetX, review, practice, standings, promote, lessons, study, botRank, rankMoves, board, botTrades, tuneUp, ownTrades, money, DAY };
  if (inNode) module.exports = Learn; else root.Learn = Learn;
})(typeof self !== "undefined" ? self : this);
