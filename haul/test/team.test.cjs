// The team's rules, one at a time. Prices are made up here so each answer can be worked out by hand.
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../team.js");

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
// A coin that wobbles by a small, steady amount every quarter-hour.
const wobble = (n, step = 0.001, from = 100) => Array.from({ length: n }, (_, i) => from * (i % 2 ? 1 + step : 1));

test("the desk covers every rule once, and the first two traders are the jump traders", () => {
  assert.equal(T.DESK.length, 4);
  assert.deepEqual(T.DESK.flatMap((d) => d[2]).sort(), [...T.ORDER].sort());
  assert.ok(T.DESK.slice(0, 2).flatMap((d) => d[2]).every((id) => T.RULES[id].fam === "jump"));
  for (const id of T.ORDER) assert.ok(T.DESK[T.owner(id)][2].includes(id));
});

test("there are 150 markets, 45 of them main ones, and 75 used to tell if the market is calm", () => {
  assert.equal(new Set(T.ALL).size, 150);
  assert.equal(T.UNI.length, 45);
  assert.ok(T.UNI.every((s) => T.ALL.includes(s)));
  assert.equal(new Set(T.CALM).size, 75);
  assert.ok(T.UNI.every((s) => T.CALM.includes(s)));
  assert.ok(T.ALL.every((s) => /^[0-9A-Z]+USD$/.test(s)));
});

test("a move is measured against that coin's own usual move", () => {
  const c = wobble(400);
  c.push(c[399] * 1.05);
  const m = T.moves(c, 1);
  near(m.r[400], 0.05, 1e-12);
  // Its usual quarter-hour is about 0.1%, so 5% is about fifty times that.
  assert.ok(m.z[400] > 45 && m.z[400] < 55, String(m.z[400]));
});

test("a coin with less than two days of prices has no usual move yet", () => {
  const c = wobble(190);
  c.push(c[189] * 1.2);
  assert.equal(T.moves(c, 1).z[190], 0);
});

test("one wild move doesn't stop the next one from standing out", () => {
  const c = wobble(400);
  c.push(c[399] * 1.5, c[399] * 1.5 * 1.05);
  assert.ok(T.moves(c, 1).z[401] > 5);
});

test("the middle coin says whether the whole market is moving", () => {
  const mk = (kick) => Array.from({ length: 30 }, (_, k) => { const c = wobble(400, 0.001 + k * 1e-5); c.push(c[399] * (1 + (k < kick ? 0.05 : 0.001))); return T.moves(c, 1).r; });
  const quiet = T.middle(mk(3)), surge = T.middle(mk(25));
  assert.ok(Math.abs(quiet[400]) < 2, String(quiet[400]));
  assert.ok(surge[400] > 5, String(surge[400]));
});

test("with too few coins to judge, the market is not called calm", () => {
  const mk = Array.from({ length: 12 }, () => T.moves(wobble(400), 1).r);
  assert.ok(Number.isNaN(T.middle(mk)[399]));
});

const jump = (o) => Object.assign({ r: 0.06, z: 6, mz: 0.5, usd: 4e6 }, o);
test("a lone jump in a calm market is sold, in three pieces, with the stop at three times the jump", () => {
  const d = T.jump(jump());
  assert.equal(d.side, -1);
  near(d.stop, 0.18);
  assert.equal(d.tgs.length, 3);
  near(d.tgs[0], 0.0198); near(d.tgs[1], 0.0396); near(d.tgs[2], 0.06);
  assert.equal(d.w, 6);
});

test("a jump is left alone when any one of the checks fails", () => {
  assert.equal(T.jump(jump({ z: 4.99 })), null, "not unusual enough");
  assert.equal(T.jump(jump({ r: 0.0499 })), null, "too small");
  assert.equal(T.jump(jump({ mz: 2 })), null, "the whole market is up");
  assert.equal(T.jump(jump({ mz: -2.4 })), null, "the whole market is down");
  assert.equal(T.jump(jump({ mz: NaN })), null, "can't tell if the market is calm");
  assert.equal(T.jump(jump({ usd: 1e7 })), null, "a big, busy coin");
  assert.equal(T.jump(jump({ usd: NaN })), null, "volume not known");
  assert.equal(T.jump(jump({ r: -0.08, z: -7 })), null, "a drop, not a jump");
});

test("the stop on a very big jump is capped at 40%", () => near(T.jump(jump({ r: 0.3, z: 20 })).stop, 0.4));

const bars = (n, f) => { const s = { q0: 0, o: [], h: [], l: [], c: [], v: [] }; for (let i = 0; i < n; i++) { const b = f(i); for (const k of "ohlcv") s[k].push(b[k]); } return s; };
const flat = (i) => ({ o: 100, h: 101, l: 99, c: 100, v: 10 });

test("whole candles are built on the clock, and a part one at either end is left out", () => {
  const s = bars(11, (i) => ({ o: i, h: i + 1, l: i - 1, c: i, v: 1 }));
  s.q0 = 2; // quarters 2 to 12: the hour of 0-3 has only two of its quarters, and 12 has only one
  const f = T.frames(s, 4);
  assert.equal(f.i0, 1);
  assert.equal(f.c.length, 2);
  assert.deepEqual([f.h[0], f.l[0], f.c[0], f.v[0]], [6, 1, 5, 4]);
});

test("normal travel is the running average of each candle's reach, gaps included", () => {
  const s = bars(3, (i) => [{ o: 10, h: 12, l: 10, c: 11, v: 1 }, { o: 15, h: 16, l: 15, c: 16, v: 1 }, { o: 16, h: 16, l: 16, c: 16, v: 1 }][i]);
  const f = T.frames(s, 1);
  near(f.a[0], 2);
  near(f.a[1], 2 + (5 - 2) / 20); // from the last close of 11 up to 16
  near(f.a[2], f.a[1] + (0 - f.a[1]) / 20);
});

test("a breakout is a close past every price of the last n candles", () => {
  const R = { fam: "break", k: 1, n: 120, m: 3 };
  const up = T.frames(bars(130, (i) => (i === 129 ? { o: 100, h: 103, l: 100, c: 102, v: 40 } : flat(i))), 1);
  const b = T.broke(R, up, 129);
  assert.equal(b.side, 1);
  assert.equal(b.lvl, 101);
  near(b.vol, 4);
  assert.equal(T.broke(R, up, 128).side, 0);
  const dn = T.frames(bars(130, (i) => (i === 129 ? { o: 100, h: 100, l: 97, c: 98, v: 10 } : flat(i))), 1);
  assert.equal(T.broke(R, dn, 129).side, -1);
  assert.equal(T.broke(R, dn, 129).lvl, 99);
});

test("touching the old high isn't enough, and neither is a new coin with little history", () => {
  const R = { fam: "break", k: 1, n: 120, m: 3 };
  const at = T.frames(bars(130, (i) => (i === 129 ? { o: 100, h: 105, l: 100, c: 101, v: 10 } : flat(i))), 1);
  assert.equal(T.broke(R, at, 129).side, 0);
  const young = T.frames(bars(100, (i) => (i === 99 ? { o: 100, h: 105, l: 100, c: 104, v: 10 } : flat(i))), 1);
  assert.equal(T.broke(R, young, 99), null);
});

test("the stop follows the best price and never goes back", () => {
  const o = { side: 1, entry: 100, sl: 94, best: 100 };
  assert.deepEqual(T.trail(o, 3, { h: 110, l: 100, c: 109 }, 2), {});
  assert.equal(o.sl, 104);
  T.trail(o, 3, { h: 108, l: 105, c: 107 }, 3); // three wider candles behind 110 would be 101
  assert.equal(o.sl, 104);
  assert.equal(o.moved, 1);
});

test("a close already past where the stop should be gets out at that close", () => {
  const o = { side: 1, entry: 100, sl: 94, best: 112 };
  assert.deepEqual(T.trail(o, 3, { h: 110, l: 104, c: 105 }, 2), { out: 105 });
  const s = { side: -1, entry: 100, sl: 106, best: 100 };
  assert.deepEqual(T.trail(s, 3, { h: 100, l: 90, c: 91 }, 2), {});
  assert.equal(s.sl, 96);
});

const J = T.RULES.j4, B = T.RULES.b4;
test("a jump puts a tenth of the bank to work, split in three", () => {
  const z = T.size({ cash: 1000, free: 1000, peak: 1000, mult: 1 }, 0.18, J);
  assert.equal(z.lev, 3); // 70% of the stake at most if the stop is hit
  near(z.stake * z.lev, 1000 * 0.1 / 3, 0.05);
  near(z.risk, z.stake * z.lev * 0.18, 1e-9);
});

test("a breakout is sized so its stop loses a tenth of one percent of the bank", () => {
  const z = T.size({ cash: 10000, free: 10000, peak: 10000, mult: 1 }, 0.05, B);
  assert.equal(z.lev, 10);
  near(z.stake * z.lev * 0.05, 10, 0.05);
  near(T.size({ cash: 10000, free: 10000, peak: 10000, mult: 2 }, 0.05, B).risk, 20, 0.1);
});

test("no stake is under a dollar", () => {
  const z = T.size({ cash: 76, free: 76, peak: 76, mult: 1 }, 0.15, J);
  assert.equal(z.stake, 1);
  assert.equal(z.lev, 2);
  const b = T.size({ cash: 76, free: 76, peak: 76, mult: 1 }, 0.3, B);
  assert.equal(b.stake, 1);
  assert.equal(b.lev, 1);
});

test("bets are halved while the bank is more than a tenth below its best", () => {
  const full = T.size({ cash: 8900, free: 8900, peak: 9000, mult: 1 }, 0.05, B), half = T.size({ cash: 8900, free: 8900, peak: 10000, mult: 1 }, 0.05, B);
  near(half.stake, full.stake / 2, 0.02);
  assert.equal(half.half, true);
  assert.equal(full.half, false);
});

test("a trade is refused when the money isn't free, or when it would take over a third of the bank", () => {
  assert.equal(T.size({ cash: 76, free: 2.9, peak: 76, mult: 1 }, 0.15, J), null); // three pieces at $1 need $3
  assert.ok(T.size({ cash: 76, free: 3, peak: 76, mult: 1 }, 0.15, J));
  assert.equal(T.size({ cash: 8, free: 8, peak: 8, mult: 1 }, 0.15, J), null); // $3 of $8
  assert.equal(T.size({ cash: 76, free: 76, peak: 76, mult: 1 }, 0.003, J), null); // nothing left after the fee
});

test("when the smallest trade is bigger, each piece is that big, with less leverage to match", () => {
  const m = (cash) => ({ cash, free: cash, peak: cash, mult: 2, min: 2 }), z = T.size(m(60), 0.07, J), w = T.size(m(18), 0.07, J);
  assert.deepEqual([z.stake, z.lev, z.parts], [2, 2, 3]); near(z.stake * z.lev, (60 * T.LIM.jump * 2) / 3, 0.01);
  assert.deepEqual([w.stake, w.lev], [2, 1]);
  assert.equal(T.size(m(17), 0.07, J), null); // three $2 pieces are over its share of $17
  assert.equal(T.size(m(9.68), 0.07, B).stake, 2);
  assert.equal(T.size(m(5.7), 0.07, B), null); // $2 of $5.70
});

test("a rule that loses ten bets' worth over thirty trades sits out two days", () => {
  const b = {};
  for (let i = 0; i < 29; i++) assert.equal(T.score(b, -0.5, 1000), false);
  assert.equal(T.score(b, -0.5, 1000), true);
  assert.equal(b.sit, 1000 + 192);
  assert.equal(b.rs.length, 15);
  const good = {};
  for (let i = 0; i < 40; i++) assert.equal(T.score(good, i % 2 ? -1 : 1, 5), false);
  assert.equal(good.rs.length, 30);
});

test("every market has a scout, and no scout is left without one", () => {
  const all = T.scouts().flatMap((s) => T.covers(s.id, T.ALL));
  assert.equal(all.length, 150);
  assert.ok(T.scouts().every((s) => T.covers(s.id, T.ALL).length >= 6));
});

test("a lower leverage limit holds for the team too", () => {
  const J = T.RULES.j4, B = T.RULES.b1, m = { cash: 1000, free: 1000, peak: 1000, mult: 1 };
  assert.equal(T.size(m, 0.05, B).lev, 10);
  const z = T.size(Object.assign({ lev: 5 }, m), 0.05, B);
  assert.equal(z.lev, 5);
  assert.ok(Math.abs(z.stake * z.lev - 20) < 0.06, "the same full size, with more put in");
  assert.equal(T.size(Object.assign({ lev: 100 }, m), 0.05, B).lev, 10); // it can only bring it down
  assert.equal(T.size(Object.assign({ lev: 2 }, m), 0.16, J).lev, 2);
});
