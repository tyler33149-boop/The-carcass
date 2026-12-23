/*
 * Bot factory: the rules that decide which Vembit bots get created, trialled, promoted and retired.
 *
 * Pure functions plus run(), which talks to Vembit through a client passed in, so the tests can use a
 * fake one. All state lives on Vembit: the factory only ever touches bots whose name starts with PREFIX.
 */
"use strict";
const Desk = require("./desk.js");

const PREFIX = "Factory";
const DAY = 86400000;

const RULES = {
  markets: ["BTCUSD", "SOLUSD", "XAUUSD", "SPX500"],
  frames: [{ tf: "15m", days: 90 }, { tf: "1h", days: 180 }],
  // size used everywhere: backtest, paper and live
  pct: 20, leverage: 3, slPct: 5, maxTradesPerDay: 6, dailyLossPct: 8,
  // a candidate, on prices it was not tuned on
  minTrades: 30, minProfitFactor: 1.1, maxDrawdownPct: 15, minNudgeWins: 0.7,
  shortlist: 6,
  // paper trial
  maxPaper: 3, paperCash: 1000, paperDays: 14, paperTrades: 15, paperGiveUpDays: 30, paperMaxLossPct: 10,
  // real money
  maxLive: 1, minTradeUsd: 1.2, liveMaxLossPct: 10, liveReviewTrades: 20, factoryMaxLossPct: 25,
  // Vembit's caps, with one bot slot left for the owner
  maxBots: 19, maxRunning: 5,
};

const isFactory = (b) => String(b.name || "").startsWith(PREFIX + " ");
const isRunning = (b) => b.status === "live" || b.status === "paper" || b.status === "running";
const isLive = (b) => isRunning(b) && b.mode === "live";
const sortKeys = (o) => Object.fromEntries(Object.entries(o || {}).sort(([a], [b]) => (a < b ? -1 : 1)));
const signature = (b) => [b.templateId, b.slug || b.symbol, b.timeframe, JSON.stringify(sortKeys(b.params))].join("|");
const round2 = (x) => Math.round(x * 100) / 100;

const deskRisk = (R) => ({ pct: R.pct, leverage: R.leverage, slPct: R.slPct, tpPct: 0, maxTradesPerDay: R.maxTradesPerDay,
  startCash: R.paperCash, dailyLossLimitUsd: (R.paperCash * R.dailyLossPct) / 100 });

const botRisk = (R, cash) => ({ mode: "percent", amount: R.pct, leverage: R.leverage, tpPct: 0, slPct: R.slPct, maxOpen: 1,
  side: "both", dailyLossLimitUsd: round2((cash * R.dailyLossPct) / 100), maxTradesPerDay: R.maxTradesPerDay });

// ------------------------------------------------------------------ finding candidates
function passes(s, R) {
  return !s.liquidated && s.returnPct > 0 && s.trades >= R.minTrades &&
    (s.profitFactor === null || s.profitFactor >= R.minProfitFactor) && s.maxDrawdownPct <= R.maxDrawdownPct;
}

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
  const risk = deskRisk(R), cut = Math.floor(bars.length * 0.7), unseen = bars.slice(cut), found = [];
  if (bars.length < 600) return { tested: 0, found };
  const test = (b, id, params) => Desk.backtest(b, { mode: "solo", members: [{ id, params }], risk }).stats;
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
    found.push({ templateId: id, symbol, timeframe, params: best.params, unseen: best.test, nudgeWins: round2(nudgeWins),
      score: median / (1 + best.test.maxDrawdownPct) });
  }
  return { tested, found };
}

// ------------------------------------------------------------------ judging running bots
function judgePaper(bot, now, R = RULES) {
  const p = bot.paper || {}, start = p.startCash || R.paperCash, days = (now - (bot.startedAt || now)) / DAY;
  const equity = bot.live && bot.live.equity !== undefined ? bot.live.equity : p.cash;
  if (!Number.isFinite(equity)) return { verdict: "wait", why: "no paper balance reported" };
  const ret = ((equity - start) / start) * 100, trades = (p.totals && p.totals.trades) || 0;
  const facts = `${ret >= 0 ? "+" : ""}${round2(ret)}% over ${trades} trades in ${Math.floor(days)} days`;
  if (ret <= -R.paperMaxLossPct) return { verdict: "retire", why: facts };
  if (days < R.paperDays || trades < R.paperTrades) {
    return { verdict: days >= R.paperGiveUpDays ? "retire" : "wait", why: facts };
  }
  const pnls = (p.history || []).map((t) => +t.pnl || 0);
  const won = pnls.filter((x) => x > 0).reduce((a, b) => a + b, 0), lost = -pnls.filter((x) => x < 0).reduce((a, b) => a + b, 0);
  const pf = lost > 0 ? won / lost : won > 0 ? Infinity : 0;
  return { verdict: ret > 0 && pf >= R.minProfitFactor ? "promote" : "retire", why: `${facts}, profit factor ${round2(pf)}` };
}

const livePnl = (b) => (b.live ? (+b.live.realised || 0) + (+b.live.unrealised || 0) : 0);

function judgeLive(bot, equity, R = RULES) {
  const pnl = livePnl(bot), trades = (bot.live && bot.live.trades) || 0;
  const why = `$${round2(pnl)} over ${trades} trades`;
  if (pnl <= -(equity * R.liveMaxLossPct) / 100) return { verdict: "retire", why };
  if (trades >= R.liveReviewTrades && pnl <= 0) return { verdict: "retire", why };
  return { verdict: "keep", why };
}

// Total real money the factory has made or lost. Past the limit it stops trading for good until the owner steps in.
function factoryTripped(bots, equity, R = RULES) {
  const pnl = bots.filter((b) => isFactory(b) && b.mode === "live").reduce((s, b) => s + livePnl(b), 0);
  return { pnl: round2(pnl), tripped: pnl < 0 && -pnl >= ((equity - pnl) * R.factoryMaxLossPct) / 100 };
}

// Why real money can't be switched on for this market right now, or null.
function liveBlock(symbol, bots, equity, tripped, R = RULES) {
  if (tripped) return "the factory's total loss limit was reached";
  if (bots.filter((b) => isFactory(b) && isLive(b)).length >= R.maxLive) return "a factory bot is already live";
  if (bots.some((b) => !isFactory(b) && isLive(b) && b.slug === symbol)) return `one of your own bots is live on ${symbol}`;
  if ((equity * R.pct) / 100 < R.minTradeUsd) return `$${round2(equity)} is too small for a ${R.pct}% trade`;
  if (bots.length >= R.maxBots) return "Vembit's bot list is nearly full";
  if (bots.filter(isRunning).length >= R.maxRunning) return "Vembit's running-bot limit is reached";
  return null;
}

// ------------------------------------------------------------------ one night
// opts: act = create and trial bots on paper; live = also use real money. Both off is a dry run.
async function run(api, opts = {}, R = RULES, now = Date.now()) {
  const log = [], say = (s) => log.push(s), act = !!opts.act, live = act && !!opts.live;
  const account = await api.account();
  if (account.tradingHalted || account.apiTradingHalted) return { log: ["Vembit has trading paused, so nothing was done."], report: {} };
  const equity = account.equity;
  let bots = await api.bots();
  const refresh = async () => { if (act) bots = await api.bots(); };
  const trip = factoryTripped(bots, equity, R);
  say(`Balance $${round2(equity)}. Factory real-money result so far: $${trip.pnl}.`);

  // 1. protect real money first
  for (const b of bots.filter((x) => isFactory(x) && isLive(x))) {
    const j = trip.tripped ? { verdict: "retire", why: "total loss limit reached" } : judgeLive(b, equity, R);
    if (j.verdict === "retire") { if (act) await api.stop(b.id, true); say(`${act ? "Stopped" : "Would stop"} live bot ${b.name}: ${j.why}.`); }
    else say(`Kept live bot ${b.name}: ${j.why}.`);
  }
  await refresh();

  // 2. paper bots: wait, retire or promote
  for (const row of bots.filter((x) => isFactory(x) && isRunning(x) && x.mode !== "live")) {
    const b = Object.assign({}, row, act || opts.detail ? await api.bot(row.id) : {});
    const j = judgePaper(b, now, R);
    if (j.verdict === "wait") { say(`Paper bot ${b.name}: ${j.why}. Still on trial.`); continue; }
    if (j.verdict === "retire") { if (act) await api.stop(b.id, false); say(`${act ? "Retired" : "Would retire"} paper bot ${b.name}: ${j.why}.`); continue; }
    if (bots.some((x) => isFactory(x) && x.mode === "live" && signature(x) === signature(b))) { if (act) await api.stop(b.id, false); continue; }
    // the paper bot stops first, which frees its running slot for the live one
    const block = live ? liveBlock(b.slug, bots.filter((x) => x.id !== b.id).concat([{ name: "slot", status: "paused" }]), equity, trip.tripped, R) : "real money is switched off for this run";
    if (block) { say(`Paper bot ${b.name} passed (${j.why}) but isn't live yet: ${block}.`); continue; }
    await api.stop(b.id, false);
    const d = await api.draft({ name: `${PREFIX} LIVE · ${b.templateId} · ${b.slug} ${b.timeframe}`.slice(0, 60), templateId: b.templateId,
      symbol: b.slug, timeframe: b.timeframe, params: b.params, risk: botRisk(R, equity) });
    const wrong = riskMismatch(d.risk, botRisk(R, equity));
    if (wrong) { say(`${d.name} was not started: Vembit saved a different ${wrong}.`); continue; }
    await api.start(d.id, "live");
    say(`WENT LIVE with real money: ${d.name} (paper: ${j.why}).`);
    await refresh();
  }
  await refresh();
  for (const b of bots.filter((x) => isFactory(x) && x.status === "paused")) say(`${b.name} is paused (${b.pausedReason || "no reason given"}). The factory leaves it alone.`);

  // 3. look for new ones
  const paperNow = bots.filter((x) => isFactory(x) && isRunning(x) && x.mode !== "live");
  let room = Math.min(R.maxPaper - paperNow.length, R.maxBots - bots.length, R.maxRunning - bots.filter(isRunning).length);
  let tested = 0, pool = [];
  const sets = R.markets.flatMap((symbol) => R.frames.map((f) => ({ symbol, tf: f.tf, days: f.days })));
  const loaded = await Promise.allSettled(sets.map((s) => api.candles(s.symbol, s.tf, s.days, now)));
  sets.forEach((s, i) => {
    if (loaded[i].status === "rejected") { say(`Skipped ${s.symbol} ${s.tf}: ${loaded[i].reason.message}`); return; }
    const r = findCandidates(loaded[i].value, s.symbol, s.tf, R);
    if (!r.tested) say(`Skipped ${s.symbol} ${s.tf}: only ${loaded[i].value.length} candles available.`);
    tested += r.tested; pool = pool.concat(r.found);
  });
  pool.sort((a, b) => b.score - a.score);
  say(`Tuned and tested ${tested} strategy and market pairs. ${pool.length} held up on unseen prices.`);

  const tried = new Set(bots.filter(isFactory).map(signature));
  const busy = new Set(paperNow.map((b) => b.templateId + b.slug)), board = [];
  for (const c of pool.filter((x) => !tried.has(signature(x))).slice(0, R.shortlist)) {
    const s = (await api.backtest({ templateId: c.templateId, symbol: c.symbol, timeframe: c.timeframe, params: c.params, days: 90, risk: botRisk(R, R.paperCash) })).stats;
    c.vembit = s; c.ok = passes(s, R); board.push(c);
    if (!c.ok || room <= 0 || busy.has(c.templateId + c.symbol)) continue;
    if (act) {
      const d = await api.draft({ name: `${PREFIX} · ${c.templateId} · ${c.symbol} ${c.timeframe}`.slice(0, 60), templateId: c.templateId,
        symbol: c.symbol, timeframe: c.timeframe, params: c.params, risk: Object.assign(botRisk(R, R.paperCash), { paperCash: R.paperCash }) });
      await api.start(d.id, "paper");
    }
    busy.add(c.templateId + c.symbol); room--;
    say(`${act ? "Started" : "Would start"} a paper trial: ${c.templateId} on ${c.symbol} ${c.timeframe}.`);
  }
  if (bots.length >= R.maxBots) say("Vembit's 20-bot list is nearly full. Delete old bots on vembit.com/bots so new ones can be tried.");
  return { log, report: { equity, tested, board } };
}

// Real money only starts if Vembit saved the size, leverage, stop and limits that were asked for.
function riskMismatch(got, want) {
  for (const k of ["mode", "amount", "leverage", "slPct", "maxOpen", "dailyLossLimitUsd", "maxTradesPerDay"]) if (!got || got[k] !== want[k]) return k;
  return null;
}

module.exports = { RULES, PREFIX, isFactory, signature, passes, nudges, findCandidates, judgePaper, judgeLive, factoryTripped, liveBlock, riskMismatch, botRisk, run };
