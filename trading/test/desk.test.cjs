// Run with: node --test trading/test
const test = require("node:test");
const assert = require("node:assert/strict");
const Desk = require("../desk.js");

// Deterministic price path: a range, a strong trend up, a crash and a recovery.
function makeBars(n = 1200, seed = 7) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) - 0.5;
  const bars = [];
  let p = 50000;
  const t0 = Date.UTC(2026, 9, 1);
  for (let i = 0; i < n; i++) {
    const drift = i < 300 ? 0 : i < 600 ? 0.0015 : i < 700 ? -0.004 : 0.0005;
    const o = p;
    const c = o * (1 + drift + rnd() * 0.012);
    const h = Math.max(o, c) * (1 + Math.abs(rnd()) * 0.006);
    const l = Math.min(o, c) * (1 - Math.abs(rnd()) * 0.006);
    bars.push({ t: t0 + i * 3600000, o, h, l, c, v: 100 });
    p = c;
  }
  return bars;
}

const bars = makeBars();
const solo = (id, risk) => ({ mode: "solo", members: [{ id }], risk });

test("indicators line up with the bars", () => {
  const c = bars.map((b) => b.c);
  const e = Desk.ind.ema(c, 10);
  assert.equal(e.length, c.length);
  assert.ok(Number.isNaN(e[8]));
  assert.ok(Number.isFinite(e[9]));
  const r = Desk.ind.rsi(c, 14);
  assert.ok(r.slice(20).every((x) => x >= 0 && x <= 100));
  const s = Desk.ind.sma([1, 2, 3, 4], 2);
  assert.deepEqual(s.slice(1), [1.5, 2.5, 3.5]);
});

const realBars = JSON.parse(require("node:fs").readFileSync(require("node:path").join(__dirname, "prices.json"))).BTCUSD;
test("a Bot Lab agent's own stop is used, only ever tightens, and pays the extra slippage", () => {
  const run = (o) => Desk.backtest(realBars, { mode: "solo", members: [{ id: "trend-rider", params: { entry: 20, adxMin: 10 } }], risk: Object.assign({ slPct: 8, feeRate: 0 }, o) });
  const a = run({}), b = run({ slPct: 4 });
  assert.ok(a.trades.length > 0); assert.deepEqual(a.trades.map((t) => t.exit), b.trades.map((t) => t.exit));
  if (a.trades.some((t) => t.why === "stop")) assert.ok(run({ stopSlippageBps: 50 }).stats.returnPct < a.stats.returnPct);
});
test("every agent produces trades and sane stats", () => {
  for (const id of Object.keys(Desk.AGENTS)) {
    const cfg = solo(id);
    if (id === "atr-breakout") cfg.members[0].params = { mult: 0.6 }; // the test path has no big spikes
    // nor the wicks, calm spells and floods of volume the Bot Lab agents wait for, so they get real prices
    const { stats } = Desk.backtest(Desk.AGENTS[id].lab ? realBars : bars, cfg);
    assert.ok(stats.trades > 0, `${id} made no trades`);
    assert.ok(stats.winRate >= 0 && stats.winRate <= 100);
    assert.ok(stats.maxDrawdownPct >= 0);
    assert.equal(stats.liquidated, false, `${id} liquidated at 3x`);
  }
});

test("a trend agent makes money on the trend leg", () => {
  const trend = bars.slice(280, 620);
  const { stats } = Desk.backtest(trend, solo("supertrend", { side: "long" }));
  assert.ok(stats.pnl > 0, `expected profit, got ${stats.pnl}`);
});

test("fees are charged on both sides", () => {
  const free = Desk.backtest(bars, solo("supertrend", { feeRate: 0 })).stats;
  const paid = Desk.backtest(bars, solo("supertrend", { feeRate: 0.0002 })).stats;
  assert.ok(paid.fees > 0);
  assert.ok(paid.pnl < free.pnl);
});

test("1000x cross margin empties the account", () => {
  const { stats } = Desk.backtest(bars, solo("trend-ema", { leverage: 1000, pct: 10, slPct: 3, vembitRules: false }));
  assert.equal(stats.liquidated, true);
  assert.ok(stats.endEquity <= 0.01);
});

test("isolated 1000x loses margin per trade but keeps the rest of the account", () => {
  const { stats } = Desk.backtest(bars, solo("trend-ema", { leverage: 1000, pct: 1, slPct: 0, margin: "isolated", vembitRules: false }));
  assert.ok(stats.liquidations > 0);
  assert.ok(stats.endEquity > 0);
});

test("liquidation price math", () => {
  const r = Object.assign({}, Desk.DEFAULT_RISK, { margin: "isolated", maintenance: 0 });
  const liq = Desk.liquidationPrice(1, 100, 1000, 500, 1, r); // $1 margin, $1000 notional -> 0.1%
  assert.ok(Math.abs(liq - 99.9) < 1e-9);
  const rs = Desk.liquidationPrice(-1, 100, 1000, 500, 1, r);
  assert.ok(Math.abs(rs - 100.1) < 1e-9);
});

test("daily loss limit and kill switch stop new trades", () => {
  const loose = Desk.backtest(bars, solo("bollinger-revert", { dailyLossLimitUsd: 0 })).stats;
  const tight = Desk.backtest(bars, solo("bollinger-revert", { dailyLossLimitUsd: 0.01 })).stats;
  assert.ok(tight.trades <= loose.trades);
  const kill = Desk.backtest(bars, solo("trend-ema", { leverage: 20, pct: 50, maxDrawdownPct: 10, vembitRules: false })).stats;
  assert.equal(kill.killed, true);
});

test("council and regime modes run", () => {
  const members = [{ id: "trend-ema" }, { id: "supertrend" }, { id: "macd-momentum" }, { id: "zscore-revert" }];
  const council = Desk.backtest(bars, { mode: "council", members, quorum: 3 }).stats;
  assert.ok(council.trades > 0);
  const regime = Desk.backtest(bars, { mode: "regime", members: [{ id: "supertrend" }, { id: "zscore-revert" }] }).stats;
  assert.ok(regime.trades > 0);
});

test("optimizer reports an out-of-sample result", () => {
  const best = Desk.optimize(bars, "zscore-revert");
  assert.ok(best && best.params && best.train && best.test);
  assert.ok(Desk.AGENTS["zscore-revert"].grid.period.includes(best.params.period));
});

test("leverage lab covers 1x to 1000x", () => {
  const rows = Desk.leverageLab(bars, solo("supertrend"));
  assert.equal(rows[0].leverage, 1);
  assert.equal(rows[rows.length - 1].leverage, 1000);
  assert.ok(rows[rows.length - 1].liqMovePct < 1);
  assert.equal(Desk.liqMovePct({ leverage: 1000, margin: "isolated", maintenance: 0 }), 0.1);
});

test("live read warns about high leverage", () => {
  const now = Desk.readNow(bars, solo("trend-ema", { leverage: 410, pct: 40, slPct: 0.2 }));
  assert.ok([1, -1, 0].includes(now.target));
  assert.ok(now.warnings.length >= 2);
});

test("Vembit draft uses the template's own keys", () => {
  const d = Desk.toVembitDraft(solo("zscore-revert", { pct: 5, leverage: 2 }), "BTCUSD", "1h");
  assert.equal(d.templateId, "zscore-revert");
  assert.deepEqual(Object.keys(d.params).sort(), ["entryZ", "exitZ", "period", "stopZ"]);
  assert.equal(d.risk.leverage, 2);
  assert.throws(() => Desk.toVembitDraft({ mode: "council", members: [{ id: "trend-ema" }] }, "BTCUSD", "1h"));
});

test("Vembit's stop rules", () => {
  assert.equal(Desk.vembitCheck({ leverage: 3, slPct: 3 }).ok, true);
  const big = Desk.vembitCheck({ leverage: 1000, slPct: 0.08 });
  assert.equal(big.ok, false);
  assert.equal(big.maxLeverage, 562);
  assert.equal(Desk.vembitCheck({ leverage: 100, slPct: 3 }).ok, false); // stop past 0.9%
  assert.equal(Desk.vembitCheck({ leverage: 100, slPct: 0.5 }).ok, true);
});

test("arena ranks every agent plus the council and regime desks on unseen prices", () => {
  const a = Desk.arena(bars, { pct: 10, leverage: 3, slPct: 3 });
  assert.equal(a.results.length, Object.keys(Desk.AGENTS).length + 2);
  assert.equal(a.results[0].rank, 1);
  assert.ok(a.raceFrom > bars[0].t);
  for (const r of a.results) assert.ok(r.path.length > 1 && Number.isFinite(r.returnPct));
  const learner = a.results.find((r) => r.key === "ml-learner");
  assert.equal(learner.vembit, false);
  assert.throws(() => Desk.toVembitDraft(learner.cfg, "BTCUSD", "1h"));
});

test("the learner only learns from closed bars", () => {
  // Same prices up to bar 900: its decisions up to there must not change when later bars change.
  const a = bars.slice(0, 1000), b = bars.slice(0, 900).concat(makeBars(100, 99).map((x, k) => Object.assign({}, x, { t: bars[900 + k].t })));
  const ta = Desk.deskTargets(a, solo("ml-learner")).targets.slice(0, 899);
  const tb = Desk.deskTargets(b, solo("ml-learner")).targets.slice(0, 899);
  assert.deepEqual(ta, tb);
});

test("backtests use the stop Vembit would force at high leverage", () => {
  const s = Desk.backtest(bars, solo("trend-ema", { leverage: 250, pct: 10, slPct: 3 })).stats;
  assert.equal(s.stopForced, true);
  assert.ok(s.slPctUsed < 0.36 && s.slPctUsed > 0.3);
  const ok = Desk.backtest(bars, solo("trend-ema", { leverage: 3, slPct: 3 })).stats;
  assert.equal(ok.stopForced, false);
  assert.equal(ok.slPctUsed, 3);
});
