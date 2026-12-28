// The Heavy hitter: bursts in, wiped out at 1/lev against it, out when the move tires or gives back half, spread on the full amount.
const test = require("node:test");
const assert = require("node:assert/strict");
const H = require("../heavy.js");
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);

// Quiet candles around 100, each 0.2 high to low, then one burst candle.
const quiet = (n, p = 100) => Array.from({ length: n }, (_, i) => ({ t: i * 60000, o: p, h: p + 0.1, l: p - 0.1, c: p }));
const add = (bars, rows) => bars.concat(rows.map((r, k) => ({ t: (bars.length + k) * 60000, o: r[0], h: r[1], l: r[2], c: r[3] })));

test("a burst up opens a long at the next open, and 0.1% against it at 1000x wipes the stake", () => {
  const bars = add(quiet(25), [[100, 100.6, 99.95, 100.5], [100.5, 100.55, 100.39, 100.45]]);
  const r = H.run(bars, { put: 50, lev: 1000, cost: 0 });
  assert.equal(r.trades.length, 1); assert.equal(r.trades[0].side, 1); near(r.trades[0].entry, 100.5);
  assert.equal(r.trades[0].why, "wiped"); assert.equal(r.trades[0].pnl, -50); assert.equal(r.wiped, 1); near(r.cash, 950);
});

test("the same move at 10x survives, and the spread is charged on the whole leveraged amount", () => {
  const bars = add(quiet(25), [[100, 100.6, 99.95, 100.5], [100.5, 100.55, 100.39, 100.45], [100.45, 101.2, 100.44, 101.1], [101.1, 101.15, 100.6, 100.62]]);
  const r = H.run(bars, { put: 50, lev: 10, cost: 0.0001 });
  assert.ok(r.trades.length >= 1); assert.notEqual(r.trades[0].why, "wiped");
  const t = r.trades[0]; near(t.pnl, 50 * 10 * (t.exit / t.entry - 1)); assert.ok(t.pnl > 0); near(r.costEach, 0.1);
});

test("a short only comes with both ways, and the ladder runs every leverage", () => {
  const bars = add(quiet(25), [[100, 100.05, 99.4, 99.5], [99.5, 99.55, 99.45, 99.5]]);
  assert.equal(H.run(bars, { side: "up" }).trades.length, 0);
  assert.equal(H.run(bars, { lev: 50 }).trades[0].side, -1);
  const l = H.ladder(bars, { put: 50 }); assert.deepEqual(l.map((x) => x.lev), H.LEVS);
});

test("it stops once the pretend money can't cover another stake", () => {
  let bars = quiet(25);
  for (let k = 0; k < 4; k++) bars = add(bars, [[100, 100.6, 99.95, 100.5], [100.5, 100.5, 99.9, 100], ...quiet(22).map((x) => [x.o, x.h, x.l, x.c])]);
  const r = H.run(bars, { put: 50, lev: 1000, cost: 0, cash: 120 });
  assert.equal(r.trades.length, 2); assert.equal(r.bust, 2); assert.ok(r.cash < 50);
});

test("settings stay in range", () => {
  const o = H.tidy({ lev: 5000, put: -3, cost: 1, side: "x" });
  assert.equal(o.lev, 1000); assert.equal(o.put, 1); assert.equal(o.cost, 0.01); assert.equal(o.side, "both");
});

test("with a chart stop, leverage is cut so the stop comes before liquidation, and a stop costs part of the stake", () => {
  const bars = add(quiet(25), [[100, 100.6, 99.95, 100.5], [100.5, 100.55, 100.2, 100.3]]);
  const r = H.run(bars, { put: 50, lev: 1000, cost: 0, stop: "chart", sd: 1 });
  const t = r.trades[0]; assert.equal(t.why, "stopped"); assert.ok(t.lev < 1000 && t.lev >= 300, String(t.lev));
  assert.ok(t.pnl < 0 && t.pnl > -50, String(t.pnl)); assert.equal(r.wiped, 0);
});
