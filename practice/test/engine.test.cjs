// The rules of Crash Test on made-up prices, where the right answer can be worked out by hand.
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../engine.js");

const T0 = Date.UTC(2018, 0, 1), DAY = C.DAY;
// Days from a list of closes; each day opens at the last close and swings 1% each way unless told otherwise.
const days = (cs, t0 = T0) => cs.map((c, i) => { const o = i ? cs[i - 1] : c; return { t: t0 + i * DAY, o, h: Math.max(o, c) * 1.01, l: Math.min(o, c) * 0.99, c }; });
const flat = (n, p = 100) => Array(n).fill(p);
const ramp = (n, a, b) => Array.from({ length: n }, (_, i) => a + (b - a) * i / (n - 1));
const D = (x) => Object.assign({ coin: "BTC", stake: 100, lev: 1, stop: 0, cost: 0, side: "both" }, x);
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);

test("tidy turns any design into one the rules can run", () => {
  const d = C.tidy({ bot: "nope", lev: 7, stake: 900, stop: -3, set: { len: 9999 } });
  assert.deepEqual([d.bot, d.lev, d.stake, d.stop, d.set.len, d.side], ["slow", 2, 100, 0, 250, "both"]);
  assert.equal(C.tidy({ bot: "grid", side: "both", stop: 8 }).side, "up");
  assert.equal(C.tidy({ bot: "grid", stop: 8 }).stop, 0);
  assert.ok(C.tidy({ bot: "cross", set: { fast: 80, slow: 50 } }).set.fast < 50);
  assert.equal(C.tidy({ bot: "grid", set: { gap: 3 } }).set.gap, 8);
});

test("a bot decides on a close and buys at the next day's open, paying the cost each way", () => {
  const b = days([...flat(40), 101, 102, 103, 104]);
  const r = C.run(b, D({ bot: "slow", set: { len: 30 }, cost: 0.1 }));
  assert.equal(r.trades.length, 0);
  assert.equal(r.pos.from, b[41].t); near(r.pos.entry, b[41].o); // close above the average on day 40, bought at day 41's open
  near(r.end, 1000 * 104 / 101 - 1000 * 0.001); // still open: the 0.1% cost was paid going in only
});

test("the bot never sees a price before it could have", () => {
  const cs = [...flat(40), ...ramp(30, 100, 160), ...ramp(30, 160, 90)], b = days(cs), d = D({ bot: "slow", set: { len: 30 } });
  const full = C.run(b, d), cut = C.run(b.slice(0, 60), d);
  assert.deepEqual(cut.eq.map((x) => x.v), full.eq.slice(0, 60).map((x) => x.v));
});

test("a stop sells at its price, or at the open when the price gaps past it", () => {
  const b = days([...flat(40), 101, 102, 102]);
  b.push({ t: b[42].t + DAY, o: 100, h: 100, l: 92, c: 95 });
  let r = C.run(b, D({ bot: "slow", set: { len: 30 }, stop: 5, side: "up" }));
  assert.equal(r.trades[0].why, "stop"); near(r.trades[0].exit, 101 * 0.95);
  b[43] = { t: b[43].t, o: 90, h: 91, l: 89, c: 90 };
  r = C.run(b, D({ bot: "slow", set: { len: 30 }, stop: 5, side: "up" }));
  near(r.trades[0].exit, 90);
});

test("after a stop it waits for the rule to change its mind before going the same way again", () => {
  const b = days([...flat(40), 101, 102, 102]);
  b.push({ t: b[42].t + DAY, o: 102, h: 102, l: 95, c: 101 }, { t: b[42].t + 2 * DAY, o: 101, h: 103, l: 100, c: 103 });
  const r = C.run(b, D({ bot: "slow", set: { len: 30 }, stop: 5, side: "up" }));
  assert.equal(r.trades.length, 1); assert.equal(r.pos, null);
});

test("too much leverage wipes the stake out, and the night's borrowing is charged", () => {
  const b = days([...flat(40), 101, 101, 101]);
  b.push({ t: b[42].t + DAY, o: 100, h: 100, l: 85, c: 88 });
  const r = C.run(b, D({ bot: "slow", set: { len: 30 }, stake: 50, lev: 10, side: "up" }));
  assert.equal(r.wiped, 1); assert.equal(r.trades[0].why, "wiped");
  near(r.end, 500 - 500 * 9 * C.CARRY * 2, 1e-6); // half the account gone, two nights of borrowing on the rest
});

test("a short gains when the price falls", () => {
  const b = days([...flat(40), 99, 98, 90, 80]);
  const r = C.run(b, D({ bot: "slow", set: { len: 30 } }));
  assert.equal(r.pos.side, -1); near(r.end, 1000 * (1 + (99 - 80) / 99));
});

test("only up never goes short", () => {
  const b = days([...flat(40), ...ramp(40, 100, 50)]);
  assert.equal(C.run(b, D({ bot: "slow", set: { len: 30 }, side: "up" })).trades.length + (C.run(b, D({ bot: "slow", set: { len: 30 }, side: "up" })).pos ? 1 : 0), 0);
});

test("average cross goes up on the cross and turns down on the cross back", () => {
  const b = days([...flat(60), ...ramp(30, 100, 140), ...ramp(40, 140, 80)]);
  const r = C.run(b, D({ bot: "cross", set: { fast: 5, slow: 20 } }));
  assert.equal(r.trades[0].side, 1); assert.equal(r.pos.side, -1);
});

test("trend flip follows a rise and turns on a fall", () => {
  const b = days([...ramp(40, 100, 150), ...ramp(40, 150, 90)]);
  const w = C.want(b, C.tidy(D({ bot: "flip" })));
  assert.equal(w[38], 1); assert.equal(w[79], -1);
});

test("breakout buys a new high and leaves when the price falls back past the shorter range", () => {
  const b = days([...flat(30), 101, 105, 110, 108, 104, 100, 96, 95]);
  const r = C.run(b, D({ bot: "breakout", set: { inn: 20, out: 3 }, side: "up" }));
  assert.equal(r.trades.length, 1); near(r.trades[0].entry, b[32].o); // the close of 101 only ties the old high of 101; 105 beats it
});

test("dip buyer buys once a fall drives RSI under 30, and sells once the bounce takes it over 55", () => {
  const b = days([...flat(20), ...ramp(20, 100, 60), ...ramp(20, 60, 90)]);
  assert.equal(C.run(b.slice(0, 41), D({ bot: "dip", side: "up" })).trades.length, 0);
  const r = C.run(b, D({ bot: "dip", side: "up" }));
  assert.equal(r.trades.length, 1); assert.ok(r.trades[0].entry < 100 && r.trades[0].from < b[40].t && r.trades[0].to > b[40].t);
});

test("buys more as it falls: a piece at each step down, everything sold at the goal, and it starts over at once", () => {
  const b = [{ t: T0, o: 100, h: 100, l: 100, c: 100 }, { t: T0 + DAY, o: 100, h: 100, l: 84, c: 84 }, { t: T0 + 2 * DAY, o: 84, h: 100, l: 84, c: 99 }];
  const r = C.run(b, D({ bot: "more", set: { drop: 8, take: 8, buys: 5 } }));
  // bought $ amounts at 100, 92 and 84.64, an average near 91.9, so it sells at 1.08 times that (99.2) and buys again there
  assert.equal(r.trades.length, 1); assert.equal(r.trades[0].buys, 3);
  const avg = r.trades[0].entry; near(r.trades[0].exit, avg * 1.08, 1e-9); near(r.pos.entry, avg * 1.08, 1e-9); assert.equal(r.pos.buys, 1);
});

test("a grid buys at each line down and sells each piece one line up", () => {
  const cs = [100, 89, 80, 89, 100], b = cs.map((c, i) => ({ t: T0 + i * DAY, o: i ? cs[i - 1] : c, h: Math.max(i ? cs[i - 1] : c, c), l: Math.min(i ? cs[i - 1] : c, c), c }));
  const r = C.run(b, D({ bot: "grid", set: { gap: 10, lines: 4 } }));
  assert.equal(r.trades.length, 2); assert.equal(r.pos, null); assert.ok(r.end > 1000);
});

test("crashes are found from the price alone", () => {
  const b = days([...flat(30), ...ramp(20, 100, 60), ...ramp(60, 60, 100), ...ramp(100, 100, 90)]);
  const c = C.crashes(b);
  assert.equal(c.length, 1); assert.ok(c[0].coin <= -1 / 3);
});

test("the report never looks at the sealed year, and its years add up", () => {
  const now = T0 + 900 * DAY, cs = Array.from({ length: 900 }, (_, i) => 100 + 30 * Math.sin(i / 40) + i / 10), b = days(cs);
  const r = C.report(b, D({ bot: "slow", set: { len: 30 } }), { now });
  assert.ok(r.to < C.sealed(now).from);
  const bad = b.map((x) => (x.t >= C.sealed(now).from ? Object.assign({}, x, { o: 1, h: 1, l: 1, c: 1 }) : x));
  assert.equal(C.report(bad, D({ bot: "slow", set: { len: 30 } }), { now }).growth, r.growth);
  near(r.years.reduce((a, y) => a * (1 + y.bot), 1) - 1, r.growth, 1e-9);
  assert.equal(r.marks.find((m) => m.id === "sealed").ok, null);
});

test("the five marks follow their rules", () => {
  const r = { design: C.tidy({}), perYear: 0.05, worst: { drop: 0.31 }, crashes: [{ ok: true }], trades: 30, noLuck: 0.01 };
  assert.deepEqual(C.marks(r).map((m) => m.ok), [true, false, true, true, null]);
  assert.equal(C.marks(r, { seen: { key: C.key(r.design), ok: true } })[4].ok, true);
  assert.equal(C.marks(r, { seen: { key: "other", ok: true } })[4].ok, null);
  assert.equal(C.marks(r, { seen: { key: "other", ok: true }, days: 90, live: 5 })[4].ok, true);
  assert.equal(C.marks(r, { seen: { key: "other", ok: true }, days: 90, live: -1 })[4].ok, false);
});

test("the sealed year opens on its own year only", () => {
  const now = T0 + 800 * DAY, b = days([...flat(400), ...ramp(400, 100, 200)]);
  const u = C.unseal(b, D({ bot: "slow", set: { len: 30 } }), { now });
  assert.equal(u.from, C.sealed(now).from); assert.ok(u.bot > 0 && u.coin > 0); assert.ok(u.days >= 360);
});

test("the ladder shows the same bot at each leverage, and more leverage on a calm rise makes more", () => {
  const now = T0 + 900 * DAY, b = days(ramp(900, 100, 300));
  const l = C.ladder(b, D({ bot: "slow", set: { len: 30 }, stake: 20 }), { now });
  assert.deepEqual(l.map((x) => x.lev), C.LEVS);
  assert.ok(l[4].perYear > l[0].perYear);
});

test("practice works the trades out again from the start time, and marks an open trade at the latest price", () => {
  const b = days([...flat(40), ...ramp(20, 100, 120)]), at = b[44].t;
  const p = C.practice(b, D({ bot: "slow", set: { len: 30 } }), { at, cash: 1000 }, { now: b[59].t + DAY, price: 130 });
  assert.equal(p.pos.side, 1); near(p.pos.entry, b[45].o);
  near(p.value, 1000 * 130 / b[45].o, 1e-6); assert.equal(p.days, 16); assert.equal(p.next, 1);
  assert.deepEqual(C.practice(b, D({ bot: "slow", set: { len: 30 } }), { at, cash: 1000 }, { now: b[59].t + DAY, price: 130 }).value, p.value);
});

test("learns from losses: after a loss it takes the other side the next time that pattern shows up, and plain never flips", () => {
  const cs = Array.from({ length: 400 }, (_, i) => 100 + 15 * Math.sin(i / 9) + 4 * Math.sin(i / 2.3)), b = days(cs);
  const d = D({ bot: "learn", set: { len: 20, hold: 2 } }), r = C.run(b, d), p = C.run(b, d, { plain: true });
  assert.ok(r.trades.length > 30);
  let flips = 0;
  for (let i = 0; i < r.trades.length; i++) {
    const t = r.trades[i], next = r.trades.slice(i + 1).find((x) => x.tag === t.tag);
    if (next && t.share < 0) { assert.equal(next.side, -t.side, `after losing ${t.tag}`); flips++; }
    if (next && t.share > 0) assert.equal(next.side, t.side);
  }
  assert.ok(flips > 3);
  for (const t of p.trades) assert.equal(t.side, t.tag.startsWith("above") ? 1 : -1);
  assert.ok(r.trades.every((t) => t.to - t.from <= 2 * DAY || t.why !== "rule"));
});
