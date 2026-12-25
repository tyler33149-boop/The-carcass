// The account's own rules that the busier team leans on.
const test = require("node:test");
const assert = require("node:assert/strict");
const G = require("../core.js");

const order = { symbol: "BTCUSD", tf: "5m", goal: "", waits: false, market: 100 };
const plan = () => G.plan({ side: 1, entry: 100, stake: 1, lev: 2, stop: 0.01, target: 0.02 }, []);

test("your own trades stop at twenty, and the team can be given more room", () => {
  const s = G.blank();
  for (let i = 0; i < 20; i++) assert.equal(typeof G.place(s, plan(), order, i), "object");
  assert.match(G.place(s, plan(), order, 20), /20 trades is the most/);
  assert.equal(typeof G.place(s, plan(), order, 20, 90), "object");
  for (let i = 0; i < 70; i++) G.place(s, plan(), order, 21 + i, 90);
  assert.match(G.place(s, plan(), order, 99, 90), /90 trades is the most|You have/);
});

test("a dollar is the smallest trade", () => {
  assert.match(G.place(G.blank(), Object.assign(plan(), { stake: 0.99 }), order, 1), /\$1/);
});

// ---- Review
const Q = 9e5, series = (n, f) => Array.from({ length: n }, (_, i) => ({ t: i * Q, o: f(i), h: f(i) * 1.001, l: f(i) * 0.999, c: f(i + 1) }));
const done = (o) => Object.assign({ symbol: "GALAUSD", side: -1, entry: 160, sl: 190, sl0: 190, tp: 150, stake: 1, lev: 3, at: 60 * Q, end: 64 * Q, exit: 161, pnl: -0.02, why: "time" }, o);

test("Review doesn't mark a sold jump down for going against the trend, because that's the idea", () => {
  const up = series(70, (i) => 100 + i);
  assert.ok(G.dissect(done(), up, Q, []).tags.includes("against"));
  assert.ok(!G.dissect(done(), up, Q, [], { trend: false }).tags.includes("against"));
});

test("Review says when time ran out, instead of calling it a stop", () => {
  const flat = series(70, () => 160);
  assert.match(G.dissect(done(), flat, Q, [], { trend: false }).notes.join(" "), /time ran out/i);
  assert.match(G.dissect(done({ pnl: 0.02, exit: 159 }), flat, Q, [], { trend: false }).notes.join(" "), /time ran out/i);
});

test("playing a trade back says when it ended, so one that ended hours ago isn't dated now", () => {
  const t = { live: true, side: 1, entry: 100, sl: 98, tp: 104, at: 0, seen: 0, lev: 1, stake: 1 };
  const b = [[100, 101, 99], [101, 102, 100], [102, 105, 101]].map(([o, h, l], i) => ({ t: i * 6e4, o, h, l, c: o }));
  assert.deepEqual(G.replay(t, b, 6e4), { why: "target", price: 104, at: 3 * 6e4 });
  assert.deepEqual(G.replay(Object.assign({}, t, { sl: 99.5 }), b, 6e4), { why: "stop", price: 99.5, at: 6e4 });
});
