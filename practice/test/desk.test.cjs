// The Trade tab's pretend account: holds, slides, stops and targets, wipe-outs, suggestions and the bots trading by themselves.
const test = require("node:test");
const assert = require("node:assert/strict");
const K = require("../desk.js");

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const T0 = Date.UTC(2018, 0, 1), DAY = 864e5;
const days = (cs) => cs.map((c, i) => { const o = i ? cs[i - 1] : c; return { t: T0 + i * DAY, o, h: Math.max(o, c) * 1.01, l: Math.min(o, c) * 0.99, c }; });

test("a hold opens at the live price with no stop or target, and letting go closes it with costs both ways", () => {
  let a = K.fresh(); a.mode = "steady";
  const r = K.open(a, { coin: "BTC", side: 1, price: 100, how: "hold" });
  assert.equal(r.p.stop, null); assert.equal(r.p.take, null);
  near(r.p.put, 50); near(r.a.cash, 1000 - 50 - 50 * 2 * K.COST);
  const c = K.close(r.a, r.p.id, 101, "you");
  near(c.d.pnl, 50 * 2 * 0.01 - 101 * r.p.size * K.COST - 100 * r.p.size * K.COST);
  near(c.a.cash, 1000 + c.d.pnl); assert.equal(c.a.open.length, 0);
});

test("a slide gets the mode's stop and target, and a tick reaching either closes it", () => {
  let a = Object.assign(K.fresh(), { mode: "big" });
  let r = K.open(a, { coin: "ETH", side: -1, price: 200, how: "slide" });
  near(r.p.stop, 206); near(r.p.take, 182); near(r.p.put, 250); assert.equal(r.p.lev, 5);
  let t = K.tick(r.a, "ETH", 190, 1); assert.equal(t.closed.length, 0);
  t = K.tick(t.a, "ETH", 181, 2); assert.equal(t.closed[0].why, "target"); assert.ok(t.closed[0].pnl > 0);
  r = K.open(t.a, { coin: "ETH", side: 1, price: 200, how: "slide" }); t = K.tick(r.a, "ETH", 194, 3);
  assert.equal(t.closed[0].why, "stop"); assert.ok(t.closed[0].pnl < 0);
});

test("a hold at high leverage is wiped out, losing only what was put in", () => {
  const a = Object.assign(K.fresh(), { mode: "big" }), r = K.open(a, { coin: "SOL", side: 1, price: 100, how: "hold" });
  const t = K.tick(r.a, "SOL", 79, 1);
  assert.equal(t.closed[0].why, "wiped"); near(t.a.cash, r.a.cash);
});

test("it won't bet money the account doesn't have", () => {
  let a = Object.assign(K.fresh(), { mode: "big" });
  for (let i = 0; i < 4; i++) a = K.open(a, { coin: "BTC", side: 1, price: 100, how: "slide" }).a;
  assert.equal(K.open(a, { coin: "BTC", side: 1, price: 100, how: "slide" }).err, "Not enough pretend money left for that.");
  assert.equal(K.open(K.fresh(), { coin: "BTC", side: 1, price: 0 }).err, "No live price yet.");
});

test("suggestions need two bots to agree, and say which way the last minute went", () => {
  const up = days(Array.from({ length: 400 }, (_, i) => 100 * Math.exp(i / 40)));
  const ticks = [{ t: 0, p: 100 }, { t: 30000, p: 100.2 }, { t: 60000, p: 100.3 }];
  const s = K.suggest("BTC", up, ticks);
  assert.equal(s.side, 1); assert.equal(s.strong, true); assert.equal(s.along, true); assert.match(s.say, /want BTC up/);
  assert.equal(K.suggest("BTC", up.slice(0, 100), ticks), null);
});

test("the bots trade by themselves only when turned on, take what the last minute backs, and close when the bots turn", () => {
  const s = { coin: "BTC", side: 1, along: true, say: "x" };
  let a = K.fresh(); assert.equal(K.auto(a, s, 100, 1).did, null);
  a.auto = true; let r = K.auto(a, s, 100, 1); assert.equal(r.did.how, "bot");
  assert.equal(K.auto(r.a, s, 101, 2).did, null); // already in
  r = K.auto(r.a, Object.assign({}, s, { side: -1 }), 102, 3); assert.equal(r.did.why, "bots turned"); assert.equal(r.a.open.length, 0);
  assert.equal(K.auto(r.a, Object.assign({}, s, { along: false }), 100, 4).did, null);
});

test("a stored account that's broken or odd is made safe", () => {
  const a = K.tidy({ cash: "x", mode: "yolo", open: [{ coin: "BTC", side: 1, entry: 1, put: 1, size: 1 }, { coin: "<b>", side: 1, entry: 1, put: 1, size: 1 }], done: [{ pnl: "q" }, { pnl: 2 }] });
  assert.deepEqual([a.cash, a.mode, a.open.length, a.done.length], [1000, "steady", 1, 1]);
});

test("the brain's scoreboard checks each lock a day later, and doesn't count the same lock twice in a day", () => {
  const T = Date.UTC(2026, 0, 1), D = 864e5, bars = { BTC: [{ t: T, c: 100 }, { t: T + D, c: 110 }, { t: T + 2 * D, c: 90 }], ETH: [{ t: T, c: 50 }] };
  let l = K.addLock([], { coin: "BTC", side: 1, price: 100, at: T + 3600e3 });
  l = K.addLock(l, { coin: "BTC", side: 1, price: 101, at: T + 7200e3 }); assert.equal(l.length, 1);
  l = K.addLock(l, { coin: "BTC", side: -1, price: 100, at: T + 7200e3 });
  l = K.addLock(l, { coin: "ETH", side: 1, price: 50, at: T });
  const s = K.lockScore(l, (c) => bars[c]);
  assert.deepEqual([s.n, s.checked, s.right], [3, 2, 1]);
  near(s.rows[0].move, -0.1); near(s.rows[1].move, 0.1); assert.equal(s.rows[2].move, null);
});

test("a picked amount sets every trade's size, kept within $1,000, and 0 goes back to the mode's share", () => {
  let a = K.tidy(Object.assign(K.fresh(), { amt: 30 }));
  let r = K.open(a, { coin: "BTC", side: 1, price: 100, how: "slide" });
  near(r.p.put, 30); near(K.sizeOf(a, 100, "BTC").controls, 60); near(K.sizeOf(a, 100, "BTC").atStop, 1.2);
  assert.equal(K.tidy({ amt: 5000 }).amt, 1000); assert.equal(K.tidy({ amt: -4 }).amt, 0);
  r = K.open(K.tidy({ amt: 2000 }), { coin: "BTC", side: 1, price: 100, how: "hold" }); assert.ok(r.err);
  r = K.open(Object.assign(a, { amt: 0 }), { coin: "BTC", side: 1, price: 100, how: "slide" }); near(r.p.put, 50);
});
