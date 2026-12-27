// The sums behind the tiles, away from the page.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../site/sums.js");
const near = (a, b, by = 1e-6, why) => assert.ok(Math.abs(a - b) <= by, `${why || ""} ${a} should be ${b}`);
const T = Date.UTC(2026, 11, 26, 20, 0, 0), bar = (i, o, h, l, c) => ({ t: T + i * 6e4, o, h, l, c });

// ---------------------------------------------------------------- candles
test("Binance's bars come in as numbers, and a coin sold by the thousand is brought up to Vembit's price", () => {
  const raw = [[T, "0.00000386", "0.00000390", "0.00000380", "0.00000388", "5", T + 59999, "12.5", 3, "0", "0", "0"]]; const [b] = M.candles(raw, 1000);
  assert.equal(b.t, T); near(b.o, 0.00386); near(b.h, 0.0039); near(b.l, 0.0038); near(b.c, 0.00388); assert.deepEqual(M.candles([[T, "x", "1", "1", "1"], null, 7], 1), []); assert.deepEqual(M.candles({ code: -1 }, 1), []);
});

test("a live price stretches the bar it belongs to, and starts the next one on the minute", () => {
  const l = [bar(0, 10, 12, 9, 11)]; M.live(l, 6e4, T + 30000, 13); assert.deepEqual(l, [bar(0, 10, 13, 9, 13)]); M.live(l, 6e4, T + 59999, 8); assert.deepEqual(l[0], bar(0, 10, 13, 8, 8));
  M.live(l, 6e4, T + 60000, 9); assert.deepEqual(l[1], bar(1, 9, 9, 9, 9)); M.live(l, 6e4, T + 20000, 99); assert.equal(l.length, 2); assert.equal(l[0].h, 13, "a late one doesn't rewrite a finished bar");
  const none = []; M.live(none, 6e4, T + 61000, 5); assert.deepEqual(none, [bar(1, 5, 5, 5, 5)], "it can start from nothing"); for (let i = 2; i < 900; i++) M.live(none, 6e4, T + i * 6e4, i); assert.ok(none.length <= M.KEEP, "and doesn't grow for ever");
});

test("fresh bars from Binance replace the ones built live, except the one still going", () => {
  const live = [bar(0, 10, 11, 9, 10), bar(1, 10, 14, 10, 13)], fresh = [bar(-1, 9, 10, 9, 10), bar(0, 10, 12, 8, 10.5), bar(1, 10.5, 12, 10, 11)];
  const l = M.join(live, fresh, T + 6e4); assert.deepEqual(l.map((x) => x.t), [T - 6e4, T, T + 6e4]); assert.deepEqual(l[1], fresh[1]); assert.deepEqual(l[2], bar(1, 10.5, 14, 10, 13), "the widest of both, and the price it's at now");
  assert.deepEqual(M.join([], fresh, T + 6e4), fresh); assert.deepEqual(M.join(live, [], T), live);
});

test("the average leans on the latest bars and starts once there are enough of them", () => {
  const l = Array.from({ length: 12 }, (_, i) => bar(i, 10, 10, 10, 10)); assert.deepEqual(M.average(l, 9).slice(0, 8), Array(8).fill(null)); near(M.average(l, 9)[11], 10);
  l.push(bar(12, 10, 20, 10, 20)); near(M.average(l, 9)[12], 10 + 10 * (2 / 10)); assert.deepEqual(M.average([], 9), []);
});

test("how far it went over a stretch, and how often a bar went that far by itself", () => {
  const l = [bar(0, 100, 110, 90, 100), bar(1, 100, 101, 99, 100), bar(2, 100, 102, 100, 101)];
  assert.deepEqual(M.reach(l, T + 6e4, 6e4), { hi: 102, lo: 99 }); assert.deepEqual(M.reach(l, T + 9e4, 6e4), { hi: 102, lo: 99 }, "a bar that's partly inside counts"); assert.deepEqual(M.reach(l, T, 6e4), { hi: 110, lo: 90 }); assert.equal(M.reach(l, T + 9e5, 6e4), null); assert.equal(M.reach([], T, 6e4), null);
  assert.equal(M.often(l, 0.0195), 3); assert.equal(M.often(l, 0.021), 1); assert.equal(M.often(l, 0.5), 0);
});

// ---------------------------------------------------------------- what to put in
const PLAN = { bal: 100, share: 20, lev: 10, side: 1, risk: 50, p: 50000 };
test("20% of $100 at 10x is $20 in, a $200 trade, and 8 cents of fee", () => {
  const x = M.plan(PLAN); assert.equal(x.stake, 20); assert.equal(x.size, 200); near(x.fee, 0.08); near(x.even, 50020); assert.equal(x.small, false); near(x.bite, 0.004, 1e-9, "the fee as a share of what's put in");
  near(M.plan({ ...PLAN, side: -1 }).even, 49980, 1e-6, "a short has to fall that far first");
});

test("the stop is where the loss, fee and all, is what you said", () => {
  for (const side of [1, -1]) for (const risk of [25, 50, 100]) { const x = M.plan({ ...PLAN, side, risk }), lost = (x.size * Math.abs(x.stop - 50000)) / 50000 + x.fee; near(lost, 20 * (risk / 100), 1e-9); near(x.lose, lost); assert.equal(Math.sign(50000 - x.stop), side, "below a long, above a short"); near(x.away, Math.abs(x.stop / 50000 - 1), 1e-12); }
});

test("when the fee alone takes more than you'd accept losing, there's no such stop", () => {
  const x = M.plan({ ...PLAN, lev: 1000, risk: 25 }); near(x.fee, 8); assert.equal(x.stop, null); near(x.bite, 0.4); assert.ok(M.plan({ ...PLAN, lev: 1000, risk: 50 }).stop, "$10 leaves two dollars of room"); near(M.plan({ ...PLAN, lev: 1000, risk: 50 }).away, 2 / 20000);
});

test("without a stop it's the whole balance that's behind the trade, the way Vembit does it", () => {
  const x = M.plan(PLAN); near(x.gone, (100 - 0.04) / 200, 1e-9, "the fee to get in is already spent, and Vembit charges none on a wipe-out"); near(M.plan({ ...PLAN, lev: 1000 }).gone, 96 / 20000, 1e-9);
  assert.equal(M.plan({ ...PLAN, lev: 1 }).gone, Infinity, "a $20 long with $100 behind it can't lose it all"); assert.ok(isFinite(M.plan({ ...PLAN, lev: 1, side: -1 }).gone), "a short can: there's no top to a price"); near(M.plan({ ...PLAN, lev: 1, side: -1 }).gone, (100 - 0.004) / 20, 1e-9);
});

test("a market that isn't charged by the trade has no fee in its sums", () => {
  const x = M.plan({ ...PLAN, p: 3600, rate: 0 }); assert.equal(x.fee, 0); assert.equal(x.even, 3600); near(x.away, 10 / 200, 1e-12); near(x.gone, 0.5, 1e-12);
});

test("under Vembit's smallest trade it says so, and nothing to go on gives nothing", () => {
  assert.equal(M.plan({ ...PLAN, bal: 9 }).small, true); assert.equal(M.plan({ ...PLAN, bal: 10 }).small, false); assert.equal(M.plan({ ...PLAN, p: 0 }), null); assert.equal(M.plan({ ...PLAN, bal: 0 }), null); assert.equal(M.plan({ ...PLAN, p: NaN }), null);
});

// ---------------------------------------------------------------- buying and selling
test("buying and selling are added up over the stretch you're looking at", () => {
  const f = M.flow(); f.open(T); f.add(T + 1000, 500, true); f.add(T + 2000, 200, false); f.add(T + 61000, 50, true);
  assert.deepEqual(f.sum(T), { buy: 550, sell: 200, n: 3 }); assert.deepEqual(f.sum(T + 1500), { buy: 50, sell: 200, n: 2 }); assert.deepEqual(f.sum(T + 9e5), { buy: 0, sell: 0, n: 0 }); assert.equal(f.since(), T);
});

test("the biggest trades come largest first, and old ones are let go", () => {
  const f = M.flow(); f.open(T); for (let i = 0; i < 4000; i++) f.add(T + i * 1000, i % 100, i % 2 === 0); const end = T + 3999000, top = f.top(end - 60000, 3);
  assert.deepEqual(top.map((x) => x.usd), [99, 98, 97]); assert.deepEqual(top.map((x) => x.buy), [false, true, false]); assert.ok(top.every((x) => x.at >= end - 60000)); assert.ok(f.size() < 1500, `${f.size()} kept`); assert.ok(f.sum(end - 3e5).n >= 300, "the last five minutes are all there");
});

test("if the line dropped, it says since when it's been counting", () => {
  const f = M.flow(); f.open(T); f.add(T + 1000, 5, true); f.shut(); assert.equal(f.since(), null); f.open(T + 90000); f.open(T + 95000); assert.equal(f.since(), T + 90000, "it was already open"); assert.equal(f.sum(T).n, 1, "what it heard before still counts");
});

// ---------------------------------------------------------------- the order book
const DEEP = (() => { const asks = [], bids = []; for (let i = 0; i < 100; i++) { asks.push([50000.5 + i, 0.1]); bids.push([49999.5 - i, 0.2]); } return { asks, bids }; })();
test("orders are gathered into even steps wide enough to show past the fee", () => {
  const x = M.ladder(DEEP, 50000, 6); assert.equal(x.step, 10, "six steps of $10 reach past two and a half fees of $20"); assert.equal(x.asks.length, 6); assert.equal(x.bids.length, 6); assert.deepEqual(x.asks.map((r) => r.p), [50010, 50020, 50030, 50040, 50050, 50060]); assert.deepEqual(x.bids.map((r) => r.p), [49990, 49980, 49970, 49960, 49950, 49940]);
  near(x.asks[0].usd, Array.from({ length: 10 }, (_, i) => (50000.5 + i) * 0.1).reduce((a, b) => a + b), 1e-6); near(x.bids[1].usd, Array.from({ length: 10 }, (_, i) => (49989.5 - i) * 0.2).reduce((a, b) => a + b), 1e-6); assert.equal(x.short, false);
});

test("it adds up what has to trade before the fee is covered, and marks the row where that is", () => {
  const x = M.ladder(DEEP, 50000, 6); near(x.up, Array.from({ length: 20 }, (_, i) => (50000.5 + i) * 0.1).reduce((a, b) => a + b), 1e-6); near(x.down, Array.from({ length: 20 }, (_, i) => (49999.5 - i) * 0.2).reduce((a, b) => a + b), 1e-6);
  assert.deepEqual(x.asks.map((r) => r.fee), [false, true, false, false, false, false]); assert.deepEqual(x.bids.map((r) => r.fee), [false, true, false, false, false, false]);
});

test("a coin whose price moves in big steps gets a row for each, and a thin book says it needs more", () => {
  const pepe = { asks: [[0.00388, 10], [0.00389, 10], [0.0039, 10]], bids: [[0.00387, 10], [0.00386, 10], [0.00385, 10]] }, x = M.ladder(pepe, 0.003875, 3); near(x.step, 0.00001, 1e-12); assert.deepEqual(x.asks.map((r) => +r.p.toFixed(6)), [0.00388, 0.00389, 0.0039]); assert.deepEqual(x.bids.map((r) => +r.p.toFixed(6)), [0.00387, 0.00386, 0.00385]); near(x.asks[0].usd, 0.0388, 1e-9); assert.equal(x.asks.filter((r) => r.fee).length, 1);
  const thin = { asks: DEEP.asks.slice(0, 12), bids: DEEP.bids.slice(0, 12) }; assert.equal(M.ladder(thin, 50000, 6).short, true, "it doesn't reach as far as the rows do"); assert.equal(M.ladder({ asks: [], bids: [] }, 50000, 6), null); assert.equal(M.ladder(DEEP, 0, 6), null);
});

// ---------------------------------------------------------------- movers, and money written short
test("movers are sorted by how far they went, in Vembit's names and prices", () => {
  const names = new Map([["PEPEUSDT", { s: "1000PEPEUSD", x: 1000 }], ["BTCUSDT", { s: "BTCUSD", x: 1 }], ["ETHUSDT", { s: "ETHUSD", x: 1 }]]);
  const l = M.movers([{ symbol: "BTCUSDT", openPrice: "100", lastPrice: "101" }, { symbol: "PEPEUSDT", openPrice: "0.000004", lastPrice: "0.000003" }, { symbol: "ETHUSDT", openPrice: "10", lastPrice: "10.5" }, { symbol: "WHATUSDT", openPrice: "1", lastPrice: "9" }, { symbol: "ETHUSDT", openPrice: "0", lastPrice: "1" }], names);
  assert.deepEqual(l.map((x) => x.s), ["ETHUSD", "BTCUSD", "1000PEPEUSD"]); near(l[0].ch, 5); near(l[2].ch, -25); near(l[2].p, 0.003); assert.deepEqual(M.movers({ code: 1 }, names), []);
});

test("big money is written short", () => {
  for (const [n, t] of [[0, "$0"], [4.4, "$4"], [940.4, "$940"], [2640, "$2.6K"], [9999, "$10K"], [262400, "$262K"], [999700, "$1.0M"], [1240000, "$1.2M"], [18400000, "$18M"], [2.36e9, "$2.4B"]]) assert.equal(M.brief(n), t);
});

test("the order book's fee line sits at what the market really costs", () => {
  const x = M.ladder(DEEP, 50000, 6), y = M.ladder(DEEP, 50000, 6, () => 40); assert.ok(y.step > x.step, "the rows reach past the wider one"); assert.ok(y.up > x.up * 1.9 && y.down > x.down * 1.9, "there's more to trade through"); const line = (r) => r.asks.find((k) => k.fee).p - r.mid; assert.ok(line(y) >= 40 && line(y) < 40 + y.step);
});

// ---------------------------------------------------------------- the words beside a trade's lines
test("the words sit above their line, and a line that's out of sight has its words at that edge", () => {
  const l = M.words([{ y: 100, text: "In", rank: 2 }, { y: 400, text: "Stop", rank: 1 }, { y: -50, text: "Target", rank: 3 }], 10, 300);
  assert.deepEqual(l.map((x) => [x.text, x.off]).sort(), [["In", false], ["▲ Target", true], ["▼ Stop", true]].sort()); const at = Object.fromEntries(l.map((x) => [x.text, x.y])); assert.ok(at.In < 100 && at.In > 82); assert.ok(at["▲ Target"] >= 10 && at["▲ Target"] < 30); assert.ok(at["▼ Stop"] <= 300 && at["▼ Stop"] > 280);
});

test("no two of them touch: one moves to the other side of its line, or stacks up at the edge, or the one that matters less is left out", () => {
  const two = M.words([{ y: 100, text: "In", rank: 2 }, { y: 104, text: "Stop", rank: 1 }], 10, 300); assert.equal(two.length, 2); const [s, i] = [two.find((x) => x.text === "Stop"), two.find((x) => x.text === "In")]; assert.ok(s.y < 104 && i.y > 100, "the stop keeps its place"); assert.ok(Math.abs(s.y - i.y) >= 17);
  const three = M.words([{ y: 100, text: "c", rank: 3 }, { y: 101, text: "b", rank: 2 }, { y: 102, text: "a", rank: 1 }], 10, 300); assert.deepEqual(three.map((x) => x.text), ["a", "b"]);
  const edge = M.words(Array.from({ length: 6 }, (_, k) => ({ y: -10 * k - 1, text: "t" + k, rank: k })), 10, 300); assert.deepEqual(edge.map((x) => x.text), ["▲ t0", "▲ t1", "▲ t2"], "three at an edge is plenty"); for (let k = 1; k < 3; k++) assert.ok(edge[k].y - edge[k - 1].y >= 17);
  const tight = M.words([{ y: 12, text: "a", rank: 1 }, { y: 299, text: "b", rank: 2 }], 10, 300); assert.ok(tight.every((x) => x.y >= 18 && x.y <= 292), "none is cut off"); assert.deepEqual(M.words([], 10, 300), []);
});
