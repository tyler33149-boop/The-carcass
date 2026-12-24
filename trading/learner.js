/*
 * Bot Lab learning engine. Plain JavaScript, runs in the phone browser and in Node (tests).
 *
 *   walkForward  tunes a bot on older prices, then trades the pick on the next stretch it has never
 *                seen, several times over (anchored walk-forward, as in TradeStation's optimizer and
 *                Freqtrade's hyperopt with a held-back time range). Fees, slippage and leverage are in.
 *   monteCarlo   reshuffles a bot's own trades hundreds of times to show the range of luck.
 *   signals      what each bot wants to do on the last closed candle.
 *
 * Nothing here places an order or touches the Vembit account.
 */
(function (root) {
  "use strict";
  const Desk = typeof module !== "undefined" && module.exports ? require("./desk.js") : root.Desk;
  const DAY = 864e5;

  function combos(grid) {
    let out = [{}];
    for (const k of Object.keys(grid || {})) out = out.flatMap((o) => grid[k].map((v) => Object.assign({}, o, { [k]: v })));
    return out;
  }
  const valid = (p) => !(p.fast !== undefined && p.slow !== undefined && p.fast >= p.slow) && !(p.mid !== undefined && !(p.fast < p.mid && p.mid < p.slow));
  const days = (bars, from) => { const a = bars.find((b) => b.t >= (from || 0)) || bars[0]; return Math.max(1, (bars[bars.length - 1].t - a.t) / DAY); };
  // the pick is judged on return over drawdown, and needs some trades and no wipe-out
  const score = (s) => (s.liquidated || s.trades < 5 ? -Infinity : s.returnPct / (1 + s.maxDrawdownPct));

  function run(bars, id, params, risk, from) {
    return Desk.backtest(bars, { mode: "solo", members: [{ id, params }], risk, from });
  }

  // One job per (bot, fold), so the page can do a little at a time and stay smooth.
  // folds: how many unseen stretches; test: share of the prices they cover together.
  function plan(bars, opts = {}) {
    const folds = opts.folds || 3, testShare = opts.test || 0.5, warm = opts.warm || 250;
    const n = bars.length, first = Math.floor(n * (1 - testShare)), size = Math.floor((n - first) / folds);
    const out = [];
    for (let k = 0; k < folds; k++) {
      const a = first + k * size, z = k === folds - 1 ? n : a + size;
      out.push({ k, trainEnd: a, testStart: a, testEnd: z, warmFrom: Math.max(0, a - warm) });
    }
    return out;
  }

  // Tune on everything before the fold, test the pick on the fold.
  function fold(bars, id, risk, f) {
    const A = Desk.AGENTS[id], train = bars.slice(0, f.trainEnd);
    let best = null;
    for (const p of combos(A.grid)) {
      const params = Object.assign({}, A.defaults, p);
      if (!valid(params)) continue;
      const s = run(train, id, params, risk).stats;
      if (!best || score(s) > score(best.train)) best = { params, train: s };
    }
    if (!best) return null;
    const test = bars.slice(f.warmFrom, f.testEnd), from = bars[f.testStart].t;
    const res = run(test, id, best.params, risk, from);
    return { k: f.k, params: best.params, train: best.train, trainDays: days(train), test: res.stats, testDays: days(test, from), trades: res.trades };
  }

  // How the folds add up. A monthly rate puts the long tuning stretch and the short test stretch
  // on the same footing; efficiency = unseen rate / tuned rate (TradeStation calls it walk-forward
  // efficiency; above about 50% is usually taken as a sign the tuning found something real).
  function summary(bars, id, risk, folds) {
    const ok = folds.filter(Boolean);
    if (!ok.length) return null;
    const month = (ret, d) => (ret / d) * 30;
    const isM = ok.reduce((s, f) => s + month(f.train.returnPct, f.trainDays), 0) / ok.length;
    const oosRet = ok.reduce((s, f) => s + f.test.returnPct, 0);
    const oosDays = ok.reduce((s, f) => s + f.testDays, 0);
    const oosM = month(oosRet, oosDays);
    const trades = ok.flatMap((f) => f.trades);
    const won = ok.filter((f) => f.test.returnPct > 0).length;
    const worst = ok.reduce((m, f) => Math.max(m, f.test.maxDrawdownPct), 0);
    // robustness: every grid setting traded over the whole unseen span; how many still made money?
    const A = Desk.AGENTS[id];
    const start = plan(bars, { folds: ok.length })[0].testStart, near = [];
    for (const p of combos(A.grid)) {
      const params = Object.assign({}, A.defaults, p);
      if (!valid(params)) continue;
      near.push(run(bars.slice(Math.max(0, start - 250)), id, params, risk, bars[start].t).stats.returnPct);
    }
    const robust = near.length ? near.filter((x) => x > 0).length / near.length : 0;
    // the settings to use next: tuned on all the prices, the last step of a walk-forward
    const final = fold(bars, id, risk, { k: ok.length, trainEnd: bars.length, testStart: bars.length - 1, testEnd: bars.length, warmFrom: bars.length - 1 });
    const gw = trades.filter((t) => t.pnl > 0).reduce((s, t) => s + t.pnl, 0), gl = -trades.filter((t) => t.pnl <= 0).reduce((s, t) => s + t.pnl, 0);
    const pf = gl > 0 ? gw / gl : gw > 0 ? 99 : 0;
    const eff = isM > 0 ? oosM / isM : null;
    const keep = oosRet > 0 && won * 2 >= ok.length + 1 && pf >= 1.1 && robust >= 0.5 && trades.length >= 8;
    return {
      id, folds: ok, inMonthPct: r2(isM), outMonthPct: r2(oosM), outPct: r2(oosRet), outDays: Math.round(oosDays), efficiency: eff === null ? null : r2(eff),
      foldsWon: won, foldsRun: ok.length, outTrades: trades.length, outPF: r2(pf), worstFoldDrop: r2(worst), robust: r2(robust), nearCount: near.length,
      keep, why: keep ? "Made money on the unseen prices, in most stretches, with nearby settings agreeing."
        : oosRet <= 0 ? "Lost money on prices it never saw." : won * 2 < ok.length + 1 ? "Only one stretch of unseen prices paid; the rest lost."
        : pf < 1.1 ? "Barely above breakeven after costs on unseen prices." : trades.length < 8 ? "Too few unseen trades to trust."
        : "Only this exact setting works; small changes lose, which points to luck.",
      learned: final ? final.params : Desk.AGENTS[id].defaults, outTradesList: trades,
    };
  }
  const r2 = (x) => Math.round(x * 100) / 100;

  function walkForward(bars, id, risk, opts) {
    const fs = plan(bars, opts).map((f) => fold(bars, id, risk, f));
    return summary(bars, id, risk, fs);
  }

  // ---------------------------------------------------------------- Monte Carlo
  // Each trade becomes a share of the account it was taken with; those shares are drawn again at
  // random (with replacement) to build many other orders of luck.
  function monteCarlo(trades, start = 1000, runs = 500, seed = 7) {
    if (!trades || trades.length < 5) return null;
    let eq = start; const share = [];
    for (const t of trades) { share.push(eq > 0 ? t.pnl / eq : 0); eq += t.pnl; }
    let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const ends = [], drops = [];
    for (let r = 0; r < runs; r++) {
      let e = start, peak = start, dd = 0;
      for (let k = 0; k < share.length; k++) {
        e *= 1 + share[Math.floor(rnd() * share.length)];
        if (e <= 0) { e = 0; dd = 100; break; }
        peak = Math.max(peak, e); dd = Math.max(dd, ((peak - e) / peak) * 100);
      }
      ends.push(e); drops.push(dd);
    }
    ends.sort((a, b) => a - b); drops.sort((a, b) => a - b);
    const q = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
    return { runs, trades: trades.length, p5: r2(q(ends, 0.05)), p50: r2(q(ends, 0.5)), p95: r2(q(ends, 0.95)),
      dd50: r2(q(drops, 0.5)), dd95: r2(q(drops, 0.95)), lose: r2((ends.filter((e) => e < start).length / runs) * 100),
      dd20: r2((drops.filter((d) => d >= 20).length / runs) * 100) };
  }

  // ---------------------------------------------------------------- live signal board
  // What a bot would do at the open of the next candle, from the last closed one.
  function signal(bars, id, params, risk) {
    const res = Desk.deskTargets(bars, { mode: "solo", members: [{ id, params }], risk });
    const n = bars.length, t = res.targets, now = t[n - 1], before = n > 1 ? t[n - 2] : 0;
    const side = risk && risk.side === "long" && now === -1 ? 0 : now;
    const plan1 = res.plans ? res.plans[n - 1] : null;
    let since = n - 1; while (since > 0 && t[since - 1] === now) since--;
    return { id, side: side || 0, fresh: side !== 0 && now !== before, since: bars[since].t, plan: plan1, price: bars[n - 1].c, at: bars[n - 1].t };
  }

  const Learner = { combos, plan, fold, summary, walkForward, monteCarlo, signal };
  if (typeof module !== "undefined" && module.exports) module.exports = Learner;
  else root.Learner = Learner;
})(typeof self !== "undefined" ? self : this);
