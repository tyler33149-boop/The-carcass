"use strict";
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), path = require("node:path");
const Rules = require("../rules.js"), Desk = require("../desk.js");
const real = JSON.parse(fs.readFileSync(path.join(__dirname, "prices.json"))).BTCUSD, M15 = 900000;
const near = (a, b) => assert.ok(Math.abs(a - b) <= Math.abs(b) * 1e-9 + 1e-9, `${a} is not ${b}`);
// flat candles at the given closes, each opening where the last one closed
const candles = (closes, wick = 0) => closes.map((c, i) => { const o = i ? closes[i - 1] : c; return { t: i * M15, o, c, h: Math.max(o, c) + wick, l: Math.min(o, c) - wick, v: 1 }; });
const on = (text, bars) => Array.from(Rules.signals(text, bars), (x, i) => (x ? i : -1)).filter((i) => i >= 0);
const play = (bars, params, risk) => Desk.backtest(bars, { mode: "solo", members: [{ id: "custom-rules", params }], risk: Object.assign({ feeRate: 0, slippageBps: 0, slPct: 5 }, risk) }).trades;

test("a rule is read as Vembit words it: 'and' joins conditions, 'or' joins groups, nothing means no rule", () => {
  const g = Rules.parse("close < bb_lower(70,2.25) and close > ema(200) or close > bb_upper(100,3.5) and adx(14) > 25");
  assert.deepEqual(g.map((x) => x.length), [2, 2]);
  assert.deepEqual(Rules.parse("  "), []);
  assert.deepEqual(on("", real), []);
});

test("what Vembit would refuse, or what can't be read here, is refused with a plain reason", () => {
  assert.throws(() => Rules.parse("(close > ema(20)) and close > 1"), /brackets/);
  assert.throws(() => Rules.parse("close > moon(5)"), /moon/);
  assert.throws(() => Rules.parse("close ema(20)"), /close ema\(20\)/);
  assert.throws(() => Rules.parse(Array(7).fill("close > 1").join(" and ")), /6 conditions/);
  assert.throws(() => Rules.parse("close > ema(20) and"), /empty/);
});

test("the highest high leaves out the candle being judged, and [1] means one candle ago", () => {
  const b = candles([1, 2, 3, 4, 3, 5, 5]);
  assert.deepEqual(on("close > donchian_high(3)", b), [3, 5]);
  assert.deepEqual(on("close < close[1]", b), [4]);
});

test("a cross counts once, on the candle where it happens", () => {
  assert.deepEqual(on("close crosses_above 3", candles([1, 2, 4, 5, 2, 6])), [2, 5]);
  assert.deepEqual(on("close crosses_below 3", candles([4, 2, 1, 5, 2])), [1, 4]);
});

test("bands, averages and strength match the desk's own maths, and UTC hours and weekdays are read from the clock", () => {
  const c = real.map((b) => b.c), i = 400, m = Desk.ind.sma(c, 50)[i], sd = Desk.ind.stdev(c, 50)[i];
  near(Rules.value("bb_upper(50,2.5)", real)[i], m + 2.5 * sd);
  near(Rules.value("bb_lower(50,2)", real)[i], m - 2 * sd);
  near(Rules.value("ema(200)", real)[i], Desk.ind.ema(c, 200)[i]);
  near(Rules.value("adx(14)", real)[i], Desk.ind.adx(real.map((b) => b.h), real.map((b) => b.l), c, 14)[i]);
  assert.equal(Rules.value("hour", real)[i], new Date(real[i].t).getUTCHours());
  assert.equal(Rules.value("weekday", [{ t: Date.UTC(2026, 11, 27) }])[0], 7); // a Sunday
});

test("nothing is true while a value is still warming up", () => {
  assert.ok(on("close > ema(200) or close < ema(200)", real).every((i) => i >= 199));
});

test("it buys at the next open, stops 2 ATRs under that price, and buys again at once if the rule still holds", () => {
  const up = Array.from({ length: 30 }, (_, i) => 100 + (i % 2)), bars = candles([...up, 110, 111, 90, 111, 112, 113], 0.5);
  const t = play(bars, { long: "close > 105", slAtr: 2, atrPeriod: 5 }), atr = Desk.ind.atr(bars.map((b) => b.h), bars.map((b) => b.l), bars.map((b) => b.c), 5)[30];
  assert.equal(t[0].entryT, bars[31].t); assert.equal(t[0].entry, 110);
  assert.equal(t[0].why, "stop"); assert.equal(t[0].exitT, bars[32].t); near(t[0].exit, 110 - Math.min(2 * atr, 5.5));
  assert.equal(t[1].entryT, bars[34].t);
});

test("a time limit gets it out at the open after that many candles, and it waits a candle before buying again", () => {
  const bars = candles([...Array(20).fill(100), ...Array(12).fill(0).map((_, i) => 110 + i * 0.1)], 0.2);
  const t = play(bars, { long: "close > 105", maxBars: 4 });
  assert.equal(t[0].entryT, bars[21].t); assert.equal(t[0].exitT, bars[25].t); assert.equal(t[0].why, "signal");
  assert.equal(t[1].entryT, bars[26].t);
});

test("exit rules, targets, sells and the opposite signal work; both rules at once do nothing", () => {
  const bars = candles([...Array(20).fill(100), 106, 107, 104, 103, 95, 94, 93, 101], 0.2);
  assert.equal(play(bars, { long: "close > 105", exitLong: "close < 105" })[0].exitT, bars[23].t);
  assert.equal(play(bars, { long: "close > 105", tpAtr: 0.1 })[0].why, "target");
  const both = play(bars, { long: "close > 105", short: "close < 104.5 and close[1] > 106", opposite: true });
  assert.deepEqual(both.map((x) => x.side), [1, -1]); assert.equal(both[0].exitT, both[1].entryT);
  assert.equal(play(bars, { long: "close > 105", short: "close > 105" }).length, 0);
});

test("written rules never show up in the desk's list of ready-made strategies", () => {
  assert.ok(Desk.AGENTS["custom-rules"]); assert.ok(!Object.keys(Desk.AGENTS).includes("custom-rules"));
});
