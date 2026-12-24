/*
 * Groups: teams of ideas that work on separate things, each with its own markets, strategies, money rules and
 * goal. Pretend money only: nothing here can create, start or stop a bot. The page edits the groups
 * (settings/groups) and the hourly watch works them (settings/watch, field groups). See trading/README.md.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const Desk = inNode ? require("./desk.js") : root.Desk;
  const F = inNode ? require("./factory.js") : root.Factory;
  const MIN = 60000, DAY = 86400000, WARM = 300, MAX_GROUPS = 8, MAX_DAYS = 45, READS = 60;
  const FRAMES = { "15m": ["15 min", 15 * MIN], "30m": ["30 min", 30 * MIN], "1h": ["1 hour", 60 * MIN], "2h": ["2 hours", 120 * MIN], "4h": ["4 hours", 240 * MIN] };
  const CLASSES = {
    Crypto: { BTCUSD: "Bitcoin", ETHUSD: "Ethereum", SOLUSD: "Solana", XRPUSD: "XRP", BNBUSD: "BNB", DOGEUSD: "Dogecoin", ADAUSD: "Cardano", AVAXUSD: "Avalanche", LINKUSD: "Chainlink", LTCUSD: "Litecoin", SUIUSD: "Sui", DOTUSD: "Polkadot" },
    "Metals and energy": { XAUUSD: "Gold", XAGUSD: "Silver", XPTUSD: "Platinum", XCUUSD: "Copper", USOIL: "US oil", UKOIL: "Brent oil", NATGAS: "Natural gas" },
    Indexes: { NAS100: "Nasdaq 100", US30: "Dow Jones 30", SPX500: "S&P 500" },
    Currencies: { EURUSD: "Euro / Dollar", GBPUSD: "Pound / Dollar", USDJPY: "Dollar / Yen", AUDUSD: "Aussie / Dollar", USDCAD: "Dollar / Canadian", USDCHF: "Dollar / Franc", NZDUSD: "Kiwi / Dollar", GBPJPY: "Pound / Yen", EURJPY: "Euro / Yen" },
  };
  const MARKETS = Object.assign({}, ...Object.values(CLASSES));
  const MODES = { solo: "Each strategy trades alone", council: "They vote on every trade", regime: "Switch with the market" };
  const GOALS = { profit: "Most profit", smooth: "Smoothest ride", wins: "Wins most often" };
  const SIDES = { both: "Up and down", long: "Only up", short: "Only down" };
  // field: [label, lowest, highest, step, unit, usual]
  const NUMS = {
    quorum: ["Votes needed", 2, 6, 1, "", 3], adxLine: ["Trend strength that switches", 10, 50, 1, "ADX", 25],
    cash: ["Pretend money per idea", 100, 100000, 100, "$", 1000], pct: ["Money in each trade", 1, 100, 1, "%", 20], leverage: ["Leverage", 1, 50, 1, "x", 3],
    slPct: ["Stop loss", 0.2, 30, 0.1, "%", 5], tpPct: ["Take profit (0 is off)", 0, 100, 0.1, "%", 0],
    maxTradesPerDay: ["Most trades a day", 1, 50, 1, "", 6], dailyLossPct: ["Stop for the day after losing", 1, 50, 1, "%", 8],
    maxDrawdownPct: ["Quit after falling (0 is off)", 0, 90, 1, "%", 0], lossStreak: ["Rest after losses in a row (0 is off)", 0, 10, 1, "", 0], cooldownBars: ["Length of that rest", 1, 100, 1, "candles", 10],
    ideas: ["Ideas at once", 1, 16, 1, "", 10], reviewDays: ["Days between reviews", 1, 30, 1, "", 5],
  };
  const PARAMS = { // strategy numbers: [label, lowest, highest, step]
    fast: ["Fast average", 2, 100, 1], mid: ["Middle average", 3, 150, 1], slow: ["Slow average", 5, 200, 1], trend: ["Trend filter (0 is off)", 0, 200, 1], signal: ["Signal line", 2, 50, 1],
    period: ["Lookback", 2, 200, 1], mult: ["Band width", 0.5, 6, 0.1], entryZ: ["Enter at (deviations)", 0.5, 5, 0.1], exitZ: ["Leave at (deviations)", 0, 3, 0.1], stopZ: ["Give up at (deviations)", 1, 8, 0.1],
    oversold: ["Oversold line", 5, 45, 1], overbought: ["Overbought line", 55, 95, 1], entry: ["Entry channel", 3, 200, 1], exit: ["Exit channel", 2, 100, 1], trail: ["Trailing stop (ATRs)", 0.5, 10, 0.1], hold: ["Longest hold in candles (0 is off)", 0, 200, 1],
    afStep: ["Speed-up step", 0.005, 0.1, 0.005], afMax: ["Top speed", 0.05, 0.5, 0.05], adxPeriod: ["ADX lookback", 5, 50, 1], adxMin: ["Weakest trend allowed", 10, 50, 1], atrPeriod: ["ATR lookback", 3, 50, 1],
    lr: ["Learning speed", 0.005, 0.3, 0.005], edge: ["Confidence needed", 0.01, 0.2, 0.01], warmup: ["Candles to learn first", 50, 280, 10],
    look: ["Highs and lows to watch", 5, 200, 1], depth: ["Overshoot needed (ATRs)", 0, 2, 0.05], wick: ["Wick share of the candle", 0.1, 0.9, 0.05], vol: ["Volume needed (0 is off)", 0, 5, 0.1],
    rr: ["Target (times the risk)", 0.5, 10, 0.1], hold: ["Longest hold in candles (0 is off)", 0, 300, 1], lookback: ["Calm period to compare", 20, 200, 1], window: ["Candles to act in", 1, 60, 1],
    stop: ["First stop (ATRs)", 0.5, 8, 0.1], big: ["Candle size (times normal)", 1.2, 6, 0.1], close: ["Close near the end (share)", 0.5, 0.95, 0.05],
    confirm: ["Wait for the turn"], zeroFilter: ["Only trade with the bigger trend"],
  };
  const r2 = (x) => Math.round(x * 100) / 100;
  const fit = (v, [, lo, hi, step], usual) => {
    const n = v === "" || v === null || v === undefined ? NaN : +v;
    if (!Number.isFinite(n)) return usual;
    return Math.round(Math.min(hi, Math.max(lo, step >= 1 ? Math.round(n / step) * step : n)) * 1000) / 1000;
  };
  const only = (list, known) => [...new Set(Array.isArray(list) ? list : [])].filter((x) => Object.prototype.hasOwnProperty.call(known, x));
  const paramsOf = (g, id) => Object.assign({}, Desk.AGENTS[id].defaults, g.params[id]);

  // Whatever was typed or stored, as a group that can be worked. problems says what still has to be chosen.
  function clean(raw) {
    const g = raw && typeof raw === "object" ? raw : {}, out = { id: String(g.id || "").replace(/[^a-z0-9-]/gi, "").slice(0, 40), name: String(g.name || "").trim().slice(0, 40) || "New group", on: g.on !== false };
    out.markets = only(g.markets, MARKETS).slice(0, 8);
    out.frames = only(g.frames, FRAMES).slice(0, 3);
    out.agents = only(g.agents, Desk.AGENTS);
    for (const [k, all, usual] of [["mode", MODES, "solo"], ["goal", GOALS, "smooth"], ["side", SIDES, "both"]]) out[k] = only([g[k]], all)[0] || usual;
    for (const [k, spec] of Object.entries(NUMS)) out[k] = fit(g[k], spec, spec[5]);
    out.tweak = g.tweak !== false;
    out.params = {};
    for (const id of out.agents) {
      const mine = g.params && g.params[id], set = {};
      for (const [k, usual] of Object.entries(Desk.AGENTS[id].defaults)) {
        if (!mine || mine[k] === undefined) continue;
        const v = typeof usual === "boolean" ? !!mine[k] : fit(mine[k], PARAMS[k], usual);
        if (v !== usual) set[k] = v;
      }
      if (Object.keys(set).length) out.params[id] = set;
    }
    const v = Desk.vembitCheck({ leverage: out.leverage, slPct: out.slPct }), notes = [], problems = [];
    if (out.slPct >= v.maxStop) { out.slPct = Math.floor(v.maxStop * 9.5) / 10; notes.push(`At ${out.leverage}x the stop loss has to be under ${r2(v.maxStop)}%, so it's now ${out.slPct}%.`); }
    if (!out.markets.length) problems.push("Pick at least one market.");
    if (!out.frames.length) problems.push("Pick at least one candle size.");
    if (!out.agents.length) problems.push("Pick at least one strategy.");
    const roles = out.agents.map((id) => Desk.AGENTS[id].role);
    if (out.mode === "council" && out.agents.length < 2) problems.push("A vote needs at least two strategies.");
    else if (out.mode === "council" && out.quorum > out.agents.length) { out.quorum = Math.max(2, out.agents.length); notes.push(`Only ${out.agents.length} can vote, so it now takes ${out.quorum}.`); }
    if (out.mode === "regime" && !(roles.includes("trend") && roles.includes("revert"))) problems.push("Switching needs one trend strategy and one reversal strategy.");
    for (const id of out.agents) {
      const p = paramsOf(out, id), name = Desk.AGENTS[id].name;
      if (p.fast !== undefined && !(p.fast < (p.mid || p.slow) && (p.mid || 0) < p.slow)) problems.push(`${name}: the averages have to go from fast to slow.`);
    }
    return { group: out, problems, notes };
  }

  const trend = ["trend-ema", "supertrend", "breakout", "macd-momentum", "psar-trend", "triple-ema", "adx-trend"], revert = ["zscore-revert", "rsi-reversal", "bollinger-revert"];
  const PRESETS = [
    ["Trend Riders", "Follow big moves and stay in", { markets: ["BTCUSD", "ETHUSD", "SOLUSD", "XAUUSD"], frames: ["1h", "4h"], agents: trend, goal: "profit" }],
    ["Dip Buyers", "Buy sharp drops, never bet on a fall", { markets: ["BTCUSD", "ETHUSD", "XAUUSD", "NAS100"], frames: ["1h"], agents: revert, side: "long", slPct: 4, tpPct: 4, goal: "wins" }],
    ["Gold and Silver Desk", "Metals only, every style", { markets: ["XAUUSD", "XAGUSD"], frames: ["30m", "1h"], agents: trend.concat(revert), slPct: 3, ideas: 12 }],
    ["Altcoin Hunters", "Breakouts in the smaller coins", { markets: ["XRPUSD", "DOGEUSD", "AVAXUSD", "LINKUSD", "SUIUSD"], frames: ["1h"], agents: ["breakout", "atr-breakout", "keltner-breakout", "supertrend"], pct: 10, slPct: 6, goal: "profit" }],
    ["Currency Desk", "Small, steady moves with more leverage", { markets: ["EURUSD", "GBPUSD", "USDJPY", "AUDUSD"], frames: ["1h", "4h"], agents: ["bollinger-revert", "zscore-revert", "trend-ema", "adx-trend"], leverage: 10, slPct: 1 }],
    ["The Committee", "Six strategies, and four must agree", { markets: ["BTCUSD", "ETHUSD", "XAUUSD", "NAS100"], frames: ["1h", "4h"], agents: ["trend-ema", "supertrend", "macd-momentum", "psar-trend", "adx-trend", "breakout"], mode: "council", quorum: 4, ideas: 8 }],
    ["Quick Traders", "Short candles, quick profits, long rests", { markets: ["BTCUSD", "ETHUSD", "SOLUSD"], frames: ["15m"], agents: ["rsi-reversal", "bollinger-revert", "keltner-breakout", "macd-momentum"], slPct: 1.5, tpPct: 2, maxTradesPerDay: 12, lossStreak: 3, cooldownBars: 20, reviewDays: 3 }],
    ["Weather Watchers", "Ride trends, then switch when they fade", { markets: ["BTCUSD", "SOLUSD", "XAUUSD", "USOIL"], frames: ["1h", "4h"], agents: ["supertrend", "zscore-revert"], mode: "regime", ideas: 8 }],
    ["Sweep Hunters", "Your Bot Lab strategies, on more markets", { markets: ["BTCUSD", "ETHUSD", "SOLUSD", "XAUUSD"], frames: ["1h", "4h"], agents: ["sweep-reclaim", "trend-flush", "squeeze-launch", "trend-rider", "cascade-revert"], pct: 10, leverage: 5, slPct: 8, ideas: 10 }],
  ];
  const preset = (i, id) => clean(Object.assign({ id, name: PRESETS[i][0] }, PRESETS[i][2])).group;

  // ---------------------------------------------------------------- ideas
  const nameOf = (g, t) => (t.templateId === "council" ? "The vote" : t.templateId === "regime" ? "The switch" : Desk.AGENTS[t.templateId] ? Desk.AGENTS[t.templateId].name : String(t.templateId));
  const idOf = (t) => [t.templateId, t.symbol, t.timeframe, JSON.stringify(t.params || 0)].join("|");
  function combos(g) { // spread over strategies and markets, so a short list is still a mixed one
    const spots = g.frames.flatMap((timeframe) => g.markets.map((symbol) => ({ symbol, timeframe })));
    if (g.mode !== "solo") return spots.map((s) => Object.assign({ templateId: g.mode }, s));
    return spots.flatMap((_, j) => g.agents.map((id, a) => Object.assign({ templateId: id }, spots[(a + j) % spots.length], { params: paramsOf(g, id) })));
  }
  const riskOf = (g) => ({ startCash: g.cash, pct: g.pct, leverage: g.leverage, slPct: g.slPct, tpPct: g.tpPct, side: g.side, maxTradesPerDay: g.maxTradesPerDay,
    dailyLossLimitUsd: (g.cash * g.dailyLossPct) / 100, maxDrawdownPct: g.maxDrawdownPct, lossStreak: g.lossStreak, cooldownBars: g.lossStreak ? g.cooldownBars : 0 });
  function test(g, t, bars, from = 0) {
    const members = g.mode === "solo" ? [{ id: t.templateId, params: t.params }] : g.agents.map((id) => ({ id, params: paramsOf(g, id) }));
    const out = Desk.backtest(bars, { mode: g.mode, members, quorum: g.quorum, adxLine: g.adxLine, from,
      // Bot Lab strategies set their own stops, so they get the lab's tougher fills
      risk: Object.assign(riskOf(g), g.mode === "solo" && Desk.AGENTS[t.templateId].lab ? { slippageBps: 3, stopSlippageBps: 5 } : {}) });
    const done = out.trades.filter((x) => x.why !== "end"), wins = done.filter((x) => x.pnl > 0).length;
    return { returnPct: out.stats.returnPct, trades: done.length, wins, maxDrawdownPct: out.stats.maxDrawdownPct };
  }
  function score(g, t) {
    if (!t.trades) return 0;
    return g.goal === "profit" ? t.returnPct : g.goal === "wins" ? (t.trades < 5 ? 0 : (t.wins / t.trades) * 100 - 50) + t.returnPct / 100 : t.returnPct / (1 + (t.maxDrawdownPct || 0));
  }
  const ranked = (g, trials) => trials.slice().sort((a, b) => score(g, b) - score(g, a) || (b.trades || 0) - (a.trades || 0));
  // Every idea has the same pretend money, so the group's result is their average.
  const total = (trials) => (trials.length ? r2(trials.reduce((s, t) => s + (t.returnPct || 0), 0) / trials.length) : 0);

  // ---------------------------------------------------------------- the hourly work
  // Changing how a group trades starts it again; a new name, a pause or a new goal doesn't.
  const keyOf = (g) => JSON.stringify([g.markets, g.frames, g.agents, g.params, g.mode, g.quorum, g.adxLine, riskOf(g), g.ideas]);
  const fresh = (t, now) => Object.assign({ params: undefined }, t, { since: now, at: 0, days: 0, trades: 0, wins: 0, returnPct: 0, maxDrawdownPct: 0 });

  function plan(g, prev, now) {
    const key = keyOf(g), again = !prev || prev.key !== key;
    const w = again ? { id: g.id, key, since: now, reviewAt: now + g.reviewDays * DAY, trials: [], dropped: [], log: [{ at: now, text: prev ? "Started again with new settings." : "Started work." }] }
      : Object.assign({}, prev, { trials: prev.trials.map((t) => Object.assign({}, t)), dropped: prev.dropped.slice(), log: prev.log.slice() });
    const say = (text) => w.log.unshift({ at: now, text });
    const drop = (t, why) => { w.trials.splice(w.trials.indexOf(t), 1); w.dropped.unshift(idOf(t)); say(`Dropped ${nameOf(g, t)} on ${MARKETS[t.symbol]}: ${why}.`); };
    for (const t of w.trials.filter((x) => now - x.since > MAX_DAYS * DAY)) drop(t, `its ${MAX_DAYS} days are up, at ${r2(t.returnPct)}%`);
    const known = () => new Set(w.trials.map(idOf).concat(w.dropped));
    const next = () => combos(g).find((c) => !known().has(idOf(c)));
    if (now >= w.reviewAt) {
      w.reviewAt = now + g.reviewDays * DAY;
      const judged = ranked(g, w.trials.filter((t) => t.trades >= 3)), best = judged[0];
      let swaps = 0;
      for (const t of judged.slice(1).reverse().slice(0, Math.max(1, Math.floor(judged.length / 4)))) {
        if (score(g, t) >= score(g, best)) continue;
        const twist = g.tweak && best.params && best.returnPct > 0 && F.nudges(best.params).map((params) => ({ templateId: best.templateId, symbol: best.symbol, timeframe: best.timeframe, params })).find((c) => !known().has(idOf(c)));
        const c = twist || next();
        if (!c) break;
        drop(t, `one of the weakest, at ${r2(t.returnPct)}% over ${t.trades} trades`);
        w.trials.push(fresh(c, now)); swaps++;
        say(twist ? `Added a tweaked ${nameOf(g, c)} on ${MARKETS[c.symbol]}, because the original leads.` : `Added ${nameOf(g, c)} on ${MARKETS[c.symbol]}.`);
      }
      if (!swaps) say("Reviewed the ideas and kept them all.");
    }
    while (w.trials.length < g.ideas) { const c = next(); if (!c) break; w.trials.push(fresh(c, now)); }
    w.dropped = w.dropped.slice(0, 20); w.log = w.log.slice(0, 12);
    return w;
  }

  // Works every group once. Price reads are limited, so with many groups the longest unread markets go first.
  async function work(candles, list, prev, now, reads = READS) {
    const seen = new Set(), groups = (Array.isArray(list) ? list : []).map(clean).filter((c) => c.group.id && !c.problems.length && !seen.has(c.group.id) && seen.add(c.group.id)).map((c) => c.group).slice(0, MAX_GROUPS);
    const old = new Map((prev || []).map((w) => [w.id, w])), sets = new Map();
    const out = groups.map((g) => (g.on ? plan(g, old.get(g.id), now) : old.get(g.id))).filter(Boolean), byId = new Map(groups.map((g) => [g.id, g]));
    for (const w of out) if (byId.get(w.id).on) for (const t of w.trials) {
      const k = t.symbol + "|" + t.timeframe, s = sets.get(k) || { k, days: 0, at: Infinity, jobs: [] };
      s.days = Math.max(s.days, (now - t.since + WARM * FRAMES[t.timeframe][1]) / DAY); s.at = Math.min(s.at, t.at || 0); s.jobs.push([byId.get(w.id), t]);
      sets.set(k, s);
    }
    let left = reads;
    const due = [...sets.values()].sort((a, b) => a.at - b.at).filter((s) => { const n = Math.ceil((s.days * DAY) / FRAMES[s.k.split("|")[1]][1] / 1000) + 1; if (n > left) return false; left -= n; return true; });
    const got = await Promise.allSettled(due.map((s) => candles(...s.k.split("|"), s.days, now))), missing = [];
    due.forEach((s, i) => {
      if (got[i].status === "rejected" || got[i].value.length < 60) { missing.push(s.k.replace("|", " ")); return; }
      for (const [g, t] of s.jobs) Object.assign(t, test(g, t, got[i].value, t.since), { at: now, days: r2((now - t.since) / DAY) });
    });
    return { groups: out, missing, waiting: sets.size - due.length };
  }

  const Groups = { FRAMES, CLASSES, MARKETS, MODES, GOALS, SIDES, NUMS, PARAMS, PRESETS, MAX_GROUPS, clean, preset, combos, paramsOf, test, score, ranked, total, nameOf, idOf, keyOf, plan, work };
  if (inNode) module.exports = Groups;
  else root.Groups = Groups;
})(typeof self !== "undefined" ? self : this);
