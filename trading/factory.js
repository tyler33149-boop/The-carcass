/*
 * Bot factory: the rules that decide which Vembit bots get created, trialled, promoted and retired.
 *
 * run() is one night's work. It talks to Vembit through a client passed in, so the tests can use a fake
 * one. The rest is pure. The nightly script (Node) and the Factory tab (browser) share this file, so the
 * tab judges a bot by exactly the rules that will be used on it. All state lives on Vembit: the factory
 * only ever touches bots whose name starts with PREFIX.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const Desk = inNode ? require("./desk.js") : root.Desk;
  const Fast = inNode ? require("./fast.js") : root.Fast;

  const PREFIX = "Factory";
  const DAY = 86400000;

  const RULES = {
    markets: ["BTCUSD", "SOLUSD", "XAUUSD", "SPX500"],
    frames: [{ tf: "15m", days: 90 }, { tf: "1h", days: 180 }],
    // size used everywhere: backtest, paper and live
    pct: 20, leverage: 3, slPct: 5, maxTradesPerDay: 6, dailyLossPct: 8,
    // a candidate, on prices it was not tuned on
    minTrades: 30, minProfitFactor: 1.1, maxDrawdownPct: 15, minNudgeWins: 0.7,
    shortlist: 6, checkDays: 90,
    // paper trials: with five bots allowed to run, one place stays the owner's
    maxPaper: 4, maxPaperPerMarket: 2, paperCash: 1000, paperDays: 14, paperTrades: 15, paperGiveUpDays: 30, paperMaxLossPct: 10,
    // real money
    maxLive: 1, minTradeUsd: 1.2, liveMaxLossPct: 10, liveReviewTrades: 20, factoryMaxLossPct: 25,
    // Vembit's caps, with one bot slot left for the owner
    maxBots: 19, maxRunning: 5,
    // the fast lane (fast.js). It wins small and often loses, so any profit will do for a start and the trial is long:
    // over three years even the gold rule, which made money, would have passed a two-week trial only half the time.
    fast: { days: 180, checkDays: 180, maxPaper: 2, minTrades: 20, minProfitFactor: 1, paperDays: 56, paperTrades: 40, paperGiveUpDays: 90 },
  };

  // What Vembit takes from a trade, in and out, in % of its size: measured in its own simulator, December 2026.
  // Every market not listed is charged what most coins cost. Tests charge half as much again, for slipping.
  const COST = { XAUUSD: 0.0054, NAS100: 0.0056, SPX500: 0.0069, USDJPY: 0.0019, EURUSD: 0.0028, USOIL: 0.024, XAGUSD: 0.046 }, COIN = 0.04;
  const costs = (symbol) => { const c = COST[symbol] || COIN; return { feeRate: c / 200, slippageBps: c * 25 }; };

  const isFactory = (b) => String(b.name || "").startsWith(PREFIX + " ");
  const isRunning = (b) => b.status === "live" || b.status === "paper" || b.status === "running";
  const isLive = (b) => isRunning(b) && b.mode === "live";
  const isTrial = (b) => isFactory(b) && isRunning(b) && b.mode !== "live";
  const sortKeys = (o) => Object.fromEntries(Object.entries(o || {}).sort(([a], [b]) => (a < b ? -1 : 1)));
  const strategy = (b) => (Fast.of(b) || b).templateId; // a fast bot goes by its own name, not Vembit's "custom-rules"
  const signature = (b) => [strategy(b), b.slug || b.symbol, b.timeframe, Fast.of(b) ? "fixed" : JSON.stringify(sortKeys(b.params))].join("|");
  const limits = (b, R = RULES) => (Fast.of(b) ? Object.assign({}, R, R.fast) : R);
  const round2 = (x) => Math.round(x * 100) / 100;
  const usd = (x) => (round2(x) < 0 ? "-$" : "$") + Math.abs(round2(x)).toFixed(2);
  const many = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

  const deskRisk = (R, symbol) => ({ ...costs(symbol), pct: R.pct, leverage: R.leverage, slPct: R.slPct, tpPct: 0, maxTradesPerDay: R.maxTradesPerDay,
    startCash: R.paperCash, dailyLossLimitUsd: (R.paperCash * R.dailyLossPct) / 100 });

  const botRisk = (R, cash) => ({ mode: "percent", amount: R.pct, leverage: R.leverage, tpPct: 0, slPct: R.slPct, maxOpen: 1,
    side: "both", dailyLossLimitUsd: round2((cash * R.dailyLossPct) / 100), maxTradesPerDay: R.maxTradesPerDay });

  // ---------------------------------------------------------------- finding candidates
  // Why a test result isn't good enough, or null when it is. A missing number counts as a fail.
  function weakness(s, R = RULES) {
    if (s.liquidated) return "wiped out the account";
    if (!(s.returnPct > 0)) return "lost money";
    if (!(s.trades >= R.minTrades)) return `made only ${many(s.trades, "trade")}`;
    if (!(s.maxDrawdownPct <= R.maxDrawdownPct)) return `fell ${s.maxDrawdownPct}% at its worst`;
    if (s.profitFactor !== null && !(s.profitFactor >= R.minProfitFactor)) return `won only ${usd(s.profitFactor)} for each $1 lost`;
    return null;
  }
  const passes = (s, R) => weakness(s, R) === null;
  const brief = (s) => ({ returnPct: s.returnPct, trades: s.trades, maxDrawdownPct: s.maxDrawdownPct, profitFactor: s.profitFactor });

  // The same settings with one number moved about 15% each way.
  function nudges(params) {
    const out = [];
    for (const [k, v] of Object.entries(params)) {
      if (typeof v !== "number" || v === 0) continue;
      const step = Number.isInteger(v) && v >= 4 ? Math.max(1, Math.round(v * 0.15)) : v * 0.15;
      for (const n of [v - step, v + step]) {
        const p = Object.assign({}, params, { [k]: Number.isInteger(v) && v >= 4 ? n : Math.round(n * 1000) / 1000 });
        if (p.fast !== undefined && p.slow !== undefined && p.fast >= p.slow) continue;
        out.push(p);
      }
    }
    return out;
  }

  function findCandidates(bars, symbol, timeframe, R = RULES) {
    const risk = deskRisk(R, symbol), cut = Math.floor(bars.length * 0.7), unseen = bars.slice(cut), found = [];
    if (bars.length < 600) return { tested: 0, found };
    const test = (b, id, params) => Desk.backtest(b, { mode: "solo", members: [{ id, params }], risk }).stats;
    const unseenDays = Math.round((unseen[unseen.length - 1].t - unseen[0].t) / DAY);
    let tested = 0;
    for (const id of Object.keys(Desk.AGENTS)) {
      if (Desk.AGENTS[id].vembit === false) continue;
      const best = Desk.optimize(bars, id, risk);
      tested++;
      if (!best || !passes(best.test, R)) continue;
      const mid = Math.floor(unseen.length / 2); // not one lucky stretch
      if (test(unseen.slice(0, mid), id, best.params).returnPct <= 0) continue;
      if (test(unseen.slice(mid), id, best.params).returnPct <= 0) continue;
      const near = nudges(best.params).map((p) => test(unseen, id, p).returnPct);
      const nudgeWins = near.length ? near.filter((x) => x > 0).length / near.length : 0;
      if (nudgeWins < R.minNudgeWins) continue;
      // score on the middle nudged result, not the tuned one, so luck counts for less
      const median = near.sort((a, b) => a - b)[Math.floor(near.length / 2)];
      found.push({ templateId: id, symbol, timeframe, params: best.params, unseen: brief(best.test), unseenDays,
        nudgeWins: round2(nudgeWins), score: Math.round((median / (1 + best.test.maxDrawdownPct)) * 1e4) / 1e4 });
    }
    return { tested, found };
  }

  // A fixed rule has nothing to tune, so it's tested on the whole stretch.
  const testFixed = (bars, c, R = RULES) => Desk.backtest(bars, { mode: "solo", members: [{ id: c.templateId, params: c.params }], risk: deskRisk(R, c.symbol) }).stats;

  // ---------------------------------------------------------------- judging running bots
  // A closed trade's result after fees. Vembit's per-bot list has fees taken out already (it carries a
  // separate gross figure); the raw trade record lists them beside the result.
  const net = (t) => (t.gross !== undefined ? +t.pnl || 0 : (+t.pnl || 0) - (+t.fee || 0) - (+t.closeFee || 0));
  // The fees on a trade that's still open: what it paid going in, and the same again to get out. A market with a gap between its prices
  // (halfSpread) has none to get out, and Vembit's running result has the gap in it already.
  const tolls = (p) => { const fee = +p.fee || 0; return p.halfSpread > 0 ? fee : fee + (p.lockedFeeRate > 0 ? round2(p.margin * p.leverage * p.lockedFeeRate) : fee); };
  const closedTrades = (bot) => (bot.history && bot.history.length ? bot.history : (bot.paper && bot.paper.history) || []);

  // How a paper trial stands. The nightly run judges on these numbers and the Factory tab shows them.
  function trial(bot, now, R = RULES) {
    const p = bot.paper || {}, start = p.startCash || R.paperCash;
    const equity = bot.live && bot.live.equity !== undefined ? bot.live.equity : p.cash;
    const nets = closedTrades(bot).map(net);
    const won = nets.filter((x) => x > 0).reduce((a, b) => a + b, 0), lost = -nets.filter((x) => x < 0).reduce((a, b) => a + b, 0);
    return { start, equity, days: (now - (bot.startedAt || now)) / DAY, trades: (p.totals && p.totals.trades) || 0,
      returnPct: Number.isFinite(equity) ? ((equity - start) / start) * 100 : null,
      profitFactor: !nets.length ? null : lost > 0 ? won / lost : won > 0 ? Infinity : 0 };
  }

  function judgePaper(bot, now, rules = RULES) {
    const R = limits(bot, rules), t = trial(bot, now, R);
    if (t.returnPct === null) return { verdict: "wait", why: "no paper balance reported" };
    const facts = `${t.returnPct > 0 ? "+" : ""}${round2(t.returnPct)}% over ${many(t.trades, "trade")} in ${many(Math.floor(t.days), "day")}`;
    if (t.returnPct <= -R.paperMaxLossPct) return { verdict: "retire", why: facts };
    if (t.days < R.paperDays || t.trades < R.paperTrades) return { verdict: t.days >= R.paperGiveUpDays ? "retire" : "wait", why: facts };
    const pf = t.profitFactor || 0;
    return { verdict: t.returnPct > 0 && pf >= R.minProfitFactor ? "promote" : "retire", why: `${facts}, profit factor ${round2(pf)}` };
  }

  const livePnl = (b) => (b.live ? (+b.live.realised || 0) + (+b.live.unrealised || 0) : 0);

  function judgeLive(bot, equity, R = RULES) {
    const pnl = livePnl(bot), trades = (bot.live && bot.live.trades) || 0;
    const why = `${usd(pnl)} over ${many(trades, "trade")}`;
    if (pnl <= -(equity * R.liveMaxLossPct) / 100) return { verdict: "retire", why };
    if (trades >= R.liveReviewTrades && pnl <= 0) return { verdict: "retire", why };
    return { verdict: "keep", why };
  }

  // Total real money the factory has made or lost. Past the limit it stops trading for good until the owner steps in.
  function factoryTripped(bots, equity, R = RULES) {
    const pnl = bots.filter((b) => isFactory(b) && b.mode === "live").reduce((s, b) => s + livePnl(b), 0);
    const limit = ((equity - pnl) * R.factoryMaxLossPct) / 100;
    return { pnl: round2(pnl), limit, tripped: pnl < 0 && -pnl >= limit };
  }

  // Why real money can't be switched on for this market right now, or null.
  function liveBlock(symbol, bots, equity, tripped, R = RULES) {
    if (tripped) return "the factory's total loss limit was reached";
    if (bots.filter((b) => isFactory(b) && isLive(b)).length >= R.maxLive) return "a factory bot is already live";
    if (bots.some((b) => !isFactory(b) && isLive(b) && b.slug === symbol)) return `one of your own bots is live on ${symbol}`;
    if ((equity * R.pct) / 100 < R.minTradeUsd) return `the balance is too small for a ${R.pct}% trade`;
    if (bots.length >= R.maxBots) return "Vembit's bot list is nearly full";
    if (bots.filter(isRunning).length >= R.maxRunning) return "Vembit's running-bot limit is reached";
    return null;
  }
  // The bot list once this paper bot has stopped to make way for its live copy: one fewer running, same length.
  const afterStopping = (bots, bot) => bots.map((b) => (b.id === bot.id ? { name: "stopped", status: "stopped" } : b));

  // Real money only starts if Vembit saved the size, leverage, stop and limits that were asked for.
  function riskMismatch(got, want) {
    for (const k of ["mode", "amount", "leverage", "slPct", "maxOpen", "dailyLossLimitUsd", "maxTradesPerDay"]) if (!got || got[k] !== want[k]) return k;
    return null;
  }

  // The hourly watch and the nightly run stop bots the same way. The owner's switch stops everything the factory runs.
  // One refusal from Vembit must not keep the other bots running.
  async function stopAll(api, bots, act, why) {
    const done = [], failed = [];
    for (const b of bots.filter((x) => isFactory(x) && isRunning(x)).sort((a, c) => isLive(c) - isLive(a))) {
      try { if (act) await api.stop(b.id, isLive(b)); done.push({ id: b.id, name: b.name, why }); } catch (e) { failed.push(`${b.name}: ${e.message}`); }
    }
    return { done, failed };
  }

  // Practice results from the hourly watch, by strategy, market and candle size. A clear loser there gets no trial.
  const spot = (x) => [strategy(x), x.slug || x.symbol, x.timeframe].join("|");
  const losing = (p, trades = 10) => !!p && p.trades >= trades && p.days >= 5 && p.returnPct < 0;

  // ---------------------------------------------------------------- one night
  // opts: act = create bots and trial them on paper; live = also use real money. Both off is a dry run.
  // halted = the owner's switch is on: stop every factory bot and start nothing. hold = the switch couldn't be
  // read: look after the running bots but start nothing. practice = the hourly watch's results.
  // Always answers with what it did. If Vembit fails halfway, report.error says so and the log keeps
  // everything done up to then. The report is what the Factory tab shows: it never holds the balance.
  async function run(api, opts = {}, R = RULES, now = Date.now()) {
    const act = !!opts.act, live = act && !!opts.live;
    const report = { at: now, mode: live ? "live" : act ? "paper" : "dry", tested: 0, heldUp: 0, checked: 0, passed: 0, skipped: [],
      started: [], wentLive: [], stopped: [], board: [], fast: [], log: [], error: null };
    const out = { log: report.log, report, equity: null, realPnl: null };
    try { await night(api, act, live && !opts.hold, R, now, out, opts); } catch (e) {
      report.error = e.message;
      report.log.push(`The run stopped early: ${e.message}`);
    }
    return out;
  }

  async function night(api, act, live, R, now, out, opts) {
    const { report } = out, say = (s) => report.log.push(s);
    const account = await api.account();
    if (account.tradingHalted || account.apiTradingHalted) { say("Vembit has trading paused, so nothing was done."); return; }
    const equity = (out.equity = account.equity);
    let bots = await api.bots();
    const refresh = async () => { if (act) bots = await api.bots(); };
    const end = async (b, closeOpen, why) => { await api.stop(b.id, closeOpen); report.stopped.push({ id: b.id, name: b.name, why }); };
    const trip = factoryTripped(bots, equity, R);
    out.realPnl = trip.pnl;
    if (opts.halted) {
      const r = await stopAll(api, bots, act, "you stopped the factory");
      report.stopped.push(...(act ? r.done : []));
      say(`You stopped the factory, so nothing new was looked for. ${many(r.done.length, "bot")} ${act ? "stopped" : "would be stopped"}.`);
      if (r.failed.length) throw new Error(`could not stop ${r.failed.join("; ")}`);
      return;
    }
    if (opts.hold) say("The page's stop switch couldn't be read, so nothing new was started tonight.");

    // 1. protect real money first
    for (const b of bots.filter((x) => isFactory(x) && isLive(x))) {
      const j = trip.tripped ? { verdict: "retire", why: "total loss limit reached" } : judgeLive(b, equity, R);
      if (j.verdict !== "retire") { say(`Kept live bot ${b.name}: ${j.why}.`); continue; }
      if (act) await end(b, true, j.why);
      say(`${act ? "Stopped" : "Would stop"} live bot ${b.name}: ${j.why}.`);
    }
    await refresh();

    // 2. paper bots: wait, retire or promote
    for (const row of bots.filter(isTrial)) {
      const b = Object.assign({}, row, await api.bot(row.id));
      const j = judgePaper(b, now, R);
      if (j.verdict === "wait") { say(`Paper bot ${b.name}: ${j.why}. Still on trial.`); continue; }
      if (j.verdict === "retire") {
        if (act) await end(b, false, j.why);
        say(`${act ? "Retired" : "Would retire"} paper bot ${b.name}: ${j.why}.`);
        continue;
      }
      if (bots.some((x) => isFactory(x) && x.mode === "live" && signature(x) === signature(b))) {
        if (act) await end(b, false, "these settings have already been live once");
        say(`${act ? "Ended" : "Would end"} the trial of ${b.name}: these settings have already been live once.`);
        continue;
      }
      // stopping the paper bot frees its running slot for the live one
      const block = live ? liveBlock(b.slug, afterStopping(bots, b), equity, trip.tripped, R) : "real money is switched off for this run";
      if (block) { say(`Paper bot ${b.name} passed (${j.why}) but isn't live yet: ${block}.`); continue; }
      // the draft comes first: if Vembit won't save it, the trial just carries on
      const d = await api.draft({ name: `${PREFIX} LIVE · ${strategy(b)} · ${b.slug} ${b.timeframe}`.slice(0, 60), templateId: b.templateId,
        symbol: b.slug, timeframe: b.timeframe, params: b.params, risk: botRisk(R, equity) });
      const wrong = riskMismatch(d.risk, botRisk(R, equity));
      await end(b, false, wrong ? `it passed, but Vembit saved its live copy with a different ${wrong}` : "it passed, and its real-money copy took over");
      if (wrong) { say(`${d.name} was not started: Vembit saved a different ${wrong}.`); continue; }
      await api.start(d.id, "live");
      report.wentLive.push({ id: d.id, name: d.name });
      say(`WENT LIVE with real money: ${d.name} (paper: ${j.why}).`);
      await refresh();
    }
    await refresh();
    // the factory's own stops may show as paused too, so mention only bots it had no reason to stop
    const byHand = (b) => (b.mode === "live" ? judgeLive(b, equity, R).verdict === "keep" : judgePaper(b, now, R).verdict === "wait");
    for (const b of bots.filter((x) => isFactory(x) && x.status === "paused" && byHand(x))) say(`${b.name} is paused (${b.pausedReason || "no reason given"}). The factory leaves it alone.`);

    // 3. look for new ones
    const paperNow = bots.filter(isTrial);
    let room = Math.min(R.maxPaper - paperNow.length, R.maxBots - bots.length, R.maxRunning - bots.filter(isRunning).length);
    const pool = (report.board = []);
    const asked = {}, prices = (...k) => asked[k] || (asked[k] = api.candles(...k, now)); // the same prices are only fetched once
    const sets = R.markets.flatMap((symbol) => R.frames.map((f) => ({ symbol, tf: f.tf, days: f.days })));
    const lane = (report.fast = Fast.RECIPES.map((r) => ({ templateId: r.id, symbol: r.symbol, timeframe: r.timeframe })));
    const [loaded, laneLoaded] = await Promise.all([Promise.allSettled(sets.map((s) => prices(s.symbol, s.tf, s.days))),
      Promise.allSettled(lane.map((c) => prices(c.symbol, c.timeframe, R.fast.days)))]);
    sets.forEach((s, i) => {
      const skip = (why) => { report.skipped.push({ symbol: s.symbol, timeframe: s.tf, why }); say(`Skipped ${s.symbol} ${s.tf}: ${why}`); };
      if (loaded[i].status === "rejected") return skip(loaded[i].reason.message);
      const r = findCandidates(loaded[i].value, s.symbol, s.tf, R);
      if (!r.tested) skip(`only ${loaded[i].value.length} candles available.`);
      report.tested += r.tested;
      pool.push(...r.found);
    });
    pool.sort((a, b) => b.score - a.score);
    report.heldUp = pool.length;
    say(`Tuned and tested ${report.tested} strategy and market pairs. ${pool.length} held up on unseen prices.`);

    // status: queued, failed, error, passed, trial, live or tried
    const mine = new Map();
    for (const b of bots.filter(isFactory)) if (isRunning(b) || !mine.has(signature(b))) mine.set(signature(b), b);
    for (const c of pool) {
      const b = mine.get(signature(c));
      c.status = !b ? "queued" : isLive(b) ? "live" : isRunning(b) ? "trial" : "tried";
    }
    // The fast lane: a rule has to have made money over the last half year, and then in Vembit's own test.
    const quick = Object.assign({}, R, R.fast);
    lane.forEach((c, i) => {
      const r = Fast.of(c), b = mine.get(signature(c)), got = laneLoaded[i], n = got.value ? got.value.length : 0;
      c.status = b ? (isLive(b) ? "live" : isRunning(b) ? "trial" : "tried") : r.held ? "queued" : "practice";
      if (n < 600) { c.why = got.reason ? got.reason.message : `only ${n} candles available`; if (!b) c.status = "error"; return; }
      const s = testFixed(got.value, r, R), why = weakness(s, quick);
      c.test = brief(s);
      if (why) c.why = why;
      if (why && c.status === "queued") c.status = "failed";
    });
    const sprint = lane.filter((c) => c.status === "queued").slice(0, R.shortlist);
    say(`Tested ${many(lane.length, "fast rule")} over the last ${R.fast.days} days. ${lane.filter((c) => c.test && !c.why).length} made money.`);

    // Vembit checks the best new ones, plus the ones already running so their latest numbers show too
    const fresh = pool.filter((c) => c.status === "queued").slice(0, R.shortlist);
    const toCheck = pool.concat(lane).filter((c) => c.status === "trial" || c.status === "live").concat(sprint, fresh);
    const checks = await Promise.allSettled(toCheck.map((c) => api.backtest({ ...Fast.forVembit(c), symbol: c.symbol, timeframe: c.timeframe,
      days: limits(c, R).checkDays, risk: botRisk(R, R.paperCash) })));
    toCheck.forEach((c, i) => {
      const isNew = fresh.includes(c) || sprint.includes(c), failed = checks[i].status === "rejected";
      if (!failed) c.vembit = brief(checks[i].value.stats);
      if (!isNew) return;
      c.why = failed ? checks[i].reason.message : weakness(checks[i].value.stats, limits(c, R));
      c.status = failed ? "error" : c.why ? "failed" : "passed";
    });
    report.checked = fresh.length;
    report.passed = fresh.filter((c) => c.status === "passed").length;

    // markets with the fewest trials first, so the bots don't all lose on the same bad day
    const busy = new Set(paperNow.map((b) => strategy(b) + b.slug)), onMarket = {};
    let quickRoom = R.fast.maxPaper - paperNow.filter((b) => Fast.of(b)).length;
    for (const b of paperNow) onMarket[b.slug] = (onMarket[b.slug] || 0) + 1;
    const practice = new Map((opts.practice || []).map((p) => [spot(p), p]));
    const next = fresh.filter((x) => x.status === "passed").sort((a, b) => (onMarket[a.symbol] || 0) - (onMarket[b.symbol] || 0));
    for (const c of sprint.filter((x) => x.status === "passed").concat(next)) {
      const r = Fast.of(c);
      if (opts.hold) { c.why = "the stop switch couldn't be read"; continue; }
      if (busy.has(c.templateId + c.symbol)) { c.why = "the same strategy is already on trial on this market"; continue; }
      if (losing(practice.get(spot(c)), r ? R.fast.paperTrades : undefined)) { c.why = "it's losing in practice on live prices"; continue; }
      if ((onMarket[c.symbol] || 0) >= R.maxPaperPerMarket) { c.why = `${R.maxPaperPerMarket} bots are already on trial on this market`; continue; }
      if (r && quickRoom <= 0) { c.why = `${R.fast.maxPaper} fast bots are already on trial`; continue; }
      if (room <= 0) { c.why = "no free place for another trial"; continue; }
      if (act) {
        const d = await api.draft({ name: `${PREFIX} · ${c.templateId} · ${c.symbol} ${c.timeframe}`.slice(0, 60), ...Fast.forVembit(c),
          symbol: c.symbol, timeframe: c.timeframe, risk: Object.assign(botRisk(R, R.paperCash), { paperCash: R.paperCash }) });
        await api.start(d.id, "paper");
        c.status = "trial";
        report.started.push({ id: d.id, name: d.name });
      }
      busy.add(c.templateId + c.symbol); room--; if (r) quickRoom--; onMarket[c.symbol] = (onMarket[c.symbol] || 0) + 1;
      say(`${act ? "Started" : "Would start"} a paper trial: ${c.templateId} on ${c.symbol} ${c.timeframe}.`);
    }
    if (bots.length >= R.maxBots) say("Vembit's 20-bot list is nearly full. Delete old bots on vembit.com/bots so new ones can be tried.");
  }

  const Factory = { RULES, PREFIX, isFactory, isRunning, isLive, isTrial, strategy, signature, limits, costs, weakness, passes, nudges, findCandidates, net, tolls, closedTrades,
    trial, stopAll, spot, losing, judgePaper, livePnl, judgeLive, factoryTripped, liveBlock, afterStopping, riskMismatch, botRisk, run };
  if (inNode) module.exports = Factory;
  else root.Factory = Factory;
})(typeof self !== "undefined" ? self : this);
