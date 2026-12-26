// The Jumps tile, away from the page. It has to find what Haul's own team would have sold, and say honestly how each one did.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const { world, START, Q } = require("../../test/world.cjs");
const Engine = require("../../engine.js");
const T = require("../site/team.js"), J = require("../site/jumps.js");
const L = START - 1, near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
// Three and a half days of every coin, as Binance would send them. x: what each price is worth here.
const sent = (w, s, from, to) => Array.from({ length: to - from + 1 }, (_, i) => { const b = w.bar(s, from + i); return [b.t, String(b.o), String(b.h), String(b.l), String(b.c), String(b.v), b.t + Q - 1, "0"]; });
const coins = (w, list = T.ALL) => new Map(list.map((s) => [s, J.join(null, J.rows(sent(w, s, START - J.FIRST + 1, START), 1), L)]));

test("the rule is Haul's own, letter for letter", () => {
  const at = (...p) => fs.readFileSync(path.join(__dirname, ...p), "utf8"); assert.equal(at("..", "site", "team.js"), at("..", "..", "team.js"), "copy haul/team.js over prices/site/team.js");
});

test("it finds the same jumps Haul's team would have sold, at the same prices, and follows each one to the same end", async () => {
  const w = world({ st: { team: { v: 7, size: 4, from: START - 100 } } });
  w.kick("GALAUSD", START - 90, 1.09).kick("GALAUSD", START - 80, 0.9); // gave it all back
  w.kick("DYMUSD", START - 70, 1.1).kick("DYMUSD", START - 60, 1.35); // kept going, and went again
  w.kick("BLURUSD", START - 60, 1.07); // stayed up there
  w.kick("MINAUSD", START - 12, 1.08).kick("MINAUSD", START - 8, 0.97); // a third of the way out
  w.kick("TRBUSD", START - 1, 1.06); // just now
  w.kick("ADAUSD", START - 50, 1.04); // not enough
  const E = Engine.make(w.io); await w.run(E, 5 * 60000);
  const ins = w.opened().filter((x) => x.rule[0] === "j"), outs = w.closed().filter((x) => x.rule[0] === "j"), all = coins(w), got = J.find(all, L).list; assert.ok(ins.length >= 6, `${ins.length} to compare`);
  const key = (x) => `${x.s} ${x.rule || x.id}`; assert.deepEqual(got.map(key).sort(), ins.map(key).sort());
  for (const j of got) {
    const i = ins.find((x) => key(x) === key(j)), f = J.fate(j, all.get(j.s)), o = outs.filter((x) => key(x) === key(j) && x.at >= i.at); if (j.q < L) near(j.entry, i.price);
    near(j.sl, j.entry * (1 + Math.min(0.4, 3 * j.move))); near(j.tps[2], j.entry * (1 - j.move)); assert.equal(f.outs.length, o.length, `${key(j)}: as many pieces out`); f.outs.forEach((p, n) => near(p, o[n].price)); assert.equal(f.open, o.length < 3);
    if (o.length === 3) assert.equal(f.how, o[2].why, key(j));
  }
  assert.deepEqual([...new Set(got.map((j) => J.fate(j, all.get(j.s)).how))].sort(), ["", "stop", "target", "time"], "one of each kind");
});

test("when everything jumps at once it leaves them all alone, and says the whole market is moving", () => {
  const w = world(); for (const s of T.ALL) w.kick(s, L, 1.07); const r = J.find(coins(w), L); assert.deepEqual(r.list, []); assert.equal(r.calm, false); assert.equal(r.way, 1); assert.equal(r.judged, T.ALL.length);
  const q = world(), d = J.find(coins(q), L); assert.deepEqual(d.list, []); assert.equal(typeof d.calm, "boolean");
});

test("busy coins are left alone, and it doesn't guess before it has enough to go on", () => {
  const w = world().kick("GALAUSD", L, 1.09), all = coins(w); assert.equal(J.find(all, L).list.length, 1);
  all.get("GALAUSD").v = all.get("GALAUSD").v.map((v) => v * 3); assert.deepEqual(J.find(all, L).list, [], "over $10 million a day");
  const few = coins(world().kick("GALAUSD", L, 1.09), T.CALM.slice(0, 20).concat("GALAUSD")), r = J.find(few, L); assert.deepEqual(r.list, []); assert.equal(r.calm, null, "twenty coins aren't a market");
  const late = coins(w); late.get("GALAUSD").c.pop(); assert.deepEqual(J.find(late, L).list, [], "a coin that's behind waits for its bars");
});

test("only the last day is listed, newest first, and one jump isn't listed twice", () => {
  const w = world().kick("GALAUSD", L - 100, 1.09).kick("GALAUSD", L - 95, 0.92).kick("BLURUSD", L - 40, 1.08).kick("TRBUSD", L - 3, 1.08), l = J.find(coins(w), L).list; assert.deepEqual(l.map((j) => j.s), ["TRBUSD", "BLURUSD"]); assert.equal(l[1].q, L - 40); assert.equal(l[1].at, (L - 39) * Q, "it's a jump once its quarter-hour is over"); assert.equal(l[1].say, "30 minutes");
});

test("how one ended: the stop counts first, a leap past it costs more, and the fee is taken off", () => {
  const bars = (...l) => { const c = { q0: 10, o: [], h: [], l: [], c: [], v: [], cur: null }; for (const [o, h, lo, k] of l) { c.o.push(o); c.h.push(h); c.l.push(lo); c.c.push(k); c.v.push(1); } return c; }, j = { q: 9, entry: 100, sl: 130, tps: [97, 94, 90] };
  let f = J.fate(j, bars([100, 131, 89, 95])); assert.equal(f.how, "stop"); assert.deepEqual(f.outs, [130, 130, 130]); near(f.got, -0.3 - 0.0004); assert.equal(f.open, false);
  f = J.fate(j, bars([100, 101, 96, 100], [140, 141, 139, 140])); assert.deepEqual(f.outs, [97, 140, 140]); near(f.got, (0.03 - 0.4 - 0.4) / 3 - 0.0004);
  f = J.fate(j, bars([100, 101, 93, 95])); assert.equal(f.open, true); assert.equal(f.parts, 2); assert.equal(f.how, ""); near(f.got, (0.03 + 0.06 + 0.05) / 3 - 0.0004, 1e-9); assert.equal(f.now, 95);
  const going = bars([100, 101, 98, 99]); going.cur = { q: 11, o: 99, h: 99, l: 89, c: 91 }; f = J.fate(j, going); assert.equal(f.how, "target"); assert.deepEqual(f.outs, [97, 94, 90], "the bar that's still going counts too");
  f = J.fate(j, bars(...Array(32).fill([100, 101, 99, 99.5]))); assert.equal(f.how, "time"); assert.deepEqual(f.outs, [99.5, 99.5, 99.5]); assert.equal(J.fate(j, bars(...Array(31).fill([100, 101, 99, 99.5]))).open, true);
  f = J.fate(j, { q0: 5, o: [1], h: [1], l: [1], c: [1], v: [1], cur: null }); assert.equal(f.open, true); near(f.got, -0.0004);
});

test("new bars go on the end: what's still going stays apart, nothing-traded gaps are filled, and it doesn't grow forever", () => {
  const w = world(), row = (from, to) => J.rows(sent(w, "GALAUSD", from, to), 1), c = J.join(null, row(L - 20, L + 1), L); assert.equal(c.c.length, 21); assert.equal(c.q0, L - 20); assert.equal(c.cur.q, L + 1);
  J.join(c, row(L, L + 2), L + 1); assert.equal(c.c.length, 22); near(c.c[21], w.close("GALAUSD", L + 1)); assert.equal(c.cur.q, L + 2);
  J.join(c, row(L + 4, L + 4), L + 4); assert.equal(c.c.length, 25); near(c.c[23], c.c[21]); assert.equal(c.v[23], 0); J.join(c, [], L + 6); assert.equal(c.c.length, 27, "a coin nobody traded is level with the rest"); assert.equal(c.cur, null);
  J.join(c, row(L + 7, L + 500), L + 500); assert.ok(c.c.length <= 400 && c.c.length >= J.FIRST); near(c.c[c.c.length - 1], w.close("GALAUSD", L + 500)); assert.equal(c.q0 + c.c.length - 1, L + 500);
  const k = J.rows([[START * Q, "0.000004", "0.000005", "0.000003", "0.0000045", "1000000", 0, "0"], [START * Q + Q, "x", "", "", "", "", 0, ""]], 1000); assert.equal(k.length, 1); near(k[0].o, 0.004); near(k[0].c, 0.0045); near(k[0].v, 4.5, 1e-9);
});
