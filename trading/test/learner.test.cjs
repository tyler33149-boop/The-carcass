// The Bot Lab's learning engine: it must judge a bot only on prices the tuning never saw.
const test = require("node:test"), assert = require("node:assert");
const Learner = require("../learner.js"), Desk = require("../desk.js");

const HOUR = 36e5;
const bars = Array.from({ length: 900 }, (_, i) => {
  const p = (k) => 100 + 8 * Math.sin(k / 40) + 2 * Math.sin(k / 7);
  const o = p(i), c = p(i + 1);
  return { t: i * HOUR, o, h: Math.max(o, c) + 0.3, l: Math.min(o, c) - 0.3, c, v: 1 };
});
const risk = { startCash: 1000, pct: 10, leverage: 3, slPct: 8, tpPct: 0, dailyLossLimitUsd: 0, maxTradesPerDay: 0, side: "both" };
const LAB = Object.keys(Desk.AGENTS).filter((id) => Desk.AGENTS[id].lab);

test("the unseen stretches follow each other and never overlap the prices used for tuning", () => {
  const p = Learner.plan(bars, { folds: 3, test: 0.5 });
  assert.equal(p.length, 3);
  for (const f of p) assert.equal(f.trainEnd, f.testStart);
  for (let i = 1; i < p.length; i++) assert.equal(p[i].testStart, p[i - 1].testEnd);
  assert.equal(p[0].testStart, 450);
  assert.equal(p[2].testEnd, bars.length);
});

test("a fold only counts trades opened on the unseen stretch", () => {
  const f = Learner.plan(bars, { folds: 2 })[1];
  let seen = 0;
  for (const id of LAB) {
    const r = Learner.fold(bars, id, risk, f);
    for (const t of r.trades) assert.ok(t.entryT >= bars[f.testStart].t, id + " traded before the unseen stretch");
    seen += r.trades.length;
  }
  assert.ok(seen > 0, "no bot traded, so this checked nothing");
});

test("a bot that loses on unseen prices is never kept", () => {
  let lost = 0;
  for (const id of LAB) {
    const r = Learner.walkForward(bars, id, Object.assign({ feeRate: 0.02 }, risk)); // fees no bot can beat
    if (r.outPct < 0) { lost += 1; assert.equal(r.why, "Lost money on prices it never saw."); }
    assert.equal(r.keep, false, id);
  }
  assert.ok(lost > 0, "no bot lost, so this checked nothing");
});

test("the luck check needs five trades, repeats exactly, and orders its range", () => {
  assert.equal(Learner.monteCarlo([{ pnl: 1 }, { pnl: 2 }]), null);
  const trades = [12, -8, 20, -15, 9, -4, 30, -11].map((pnl) => ({ pnl }));
  const a = Learner.monteCarlo(trades), b = Learner.monteCarlo(trades);
  assert.deepEqual(a, b);
  assert.ok(a.p5 <= a.p50 && a.p50 <= a.p95);
  assert.ok(a.dd50 <= a.dd95);
});

test("a longs-only desk never shows a short signal", () => {
  for (const id of LAB) for (let n = 300; n < 900; n += 50) {
    const s = Learner.signal(bars.slice(0, n), id, Desk.AGENTS[id].defaults, Object.assign({}, risk, { side: "long" }));
    assert.notEqual(s.side, -1, id);
  }
});
