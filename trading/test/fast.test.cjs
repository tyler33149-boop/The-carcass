"use strict";
const test = require("node:test"), assert = require("node:assert");
const Desk = require("../desk.js"), Rules = require("../rules.js"), Fast = require("../fast.js"), F = require("../factory.js"), W = require("../watch.js"), V = require("../factory-view.js");
const R = F.RULES, NOW = 1798000000000, MIN = 60000, DAY = 86400000;
const gold = Fast.RECIPES[0], find = (id, symbol) => Fast.RECIPES.find((r) => r.id === id && r.symbol === symbol);
const play = (r, closes) => {
  const bars = closes.map((c, i) => { const o = i ? closes[i - 1] : c; return { t: i * 15 * MIN, o, c, h: Math.max(o, c) + 0.02, l: Math.min(o, c) - 0.02, v: 1 }; });
  return Desk.backtest(bars, { mode: "solo", members: [{ id: r.id, params: r.params }], risk: { feeRate: 0, slippageBps: 0, slPct: 5 } }).trades;
};
// A quiet hour or two, a burst, a long climb and a slow way back, over and over: what a run rider lives on.
const cycle = (i) => { const k = i % 240, w = (i % 2) * 0.02; return 100 + w + (k < 60 ? 0 : k < 160 ? 0.6 + (k - 60) * 0.02 : 2.6 - (k - 159) * 0.0325); };
const runs = Array.from({ length: 9600 }, (_, i) => { const o = cycle(i - 1 < 0 ? 0 : i - 1), c = cycle(i); return { t: NOW - (9600 - i) * 5 * MIN, o, c, h: Math.max(o, c) + 0.01, l: Math.min(o, c) - 0.01, v: 1 }; });
const good = { returnPct: 4, trades: 60, profitFactor: 1.3, maxDrawdownPct: 3, liquidated: false }, bad = Object.assign({}, good, { returnPct: -1 });
function fake(bots = [], o = {}) {
  const calls = [], asked = [];
  return { calls, asked, account: async () => ({ equity: 0 }), bots: async () => bots.slice(), bot: async (id) => bots.find((b) => b.id === id),
    candles: async (s, tf, days) => { asked.push([s, tf, days]); return tf === "4h" ? [] : o.bars || runs; }, backtest: async (b) => { calls.push(["test", b]); return { stats: o.stats || good }; },
    draft: async (d) => { calls.push(["draft", d]); return { id: "n" + calls.length, name: d.name }; }, start: async (id, mode) => { calls.push(["start", id, mode]); }, stop: async () => {} };
}
const drafts = (api) => api.calls.filter((c) => c[0] === "draft").map((c) => c[1]), only = (o) => Object.assign({}, R, { markets: [] }, o);

test("every fixed rule can be read, is listed once, and gets a bot only if it made money in the year it had never seen", () => {
  assert.equal(new Set(Fast.RECIPES.map(F.signature)).size, Fast.RECIPES.length);
  for (const r of Fast.RECIPES) {
    assert.ok(Rules.parse(r.params.long).length + Rules.parse(r.params.short).length > 0);
    if (r.lane === "fast") assert.ok(r.params.slAtr > 0 && r.params.maxBars > 0, "every fast trade has a stop and a time limit");
    assert.ok(Desk.AGENTS[r.id].name && !Object.keys(Desk.AGENTS).includes(r.id));
    if (r.held) assert.ok(r.year.returnPct > 0 && r.year.trades >= 50);
  }
});

test("the run rider buys a burst upwards and not a slow climb", () => {
  const quiet = Array.from({ length: 60 }, (_, i) => 100 + (i % 2) * 0.05);
  assert.equal(play(gold, [...quiet, 100.6, 100.8, 101]).length, 1);
  assert.equal(play(gold, Array.from({ length: 80 }, (_, i) => 100 + i * 0.02)).length, 0);
});

test("the dip buyer buys a sharp drop while the trend is up, and leaves a falling market alone", () => {
  const dip = find("dip-buyer", "BTCUSD"), up = Array.from({ length: 300 }, (_, i) => 100 + i * 0.05 + (i % 2) * 0.05);
  assert.equal(play(dip, [...up, 110.6, 110.7, 110.8]).length, 1);
  assert.equal(play(dip, [...up.map((x) => 215 - x), 97, 96.9, 96.8]).length, 0);
});

test("a bot on Vembit is known by its rule; somebody else's written rule is not one of ours", () => {
  const on = (o) => Object.assign({ templateId: "custom-rules", slug: "XAUUSD", timeframe: "5m", params: gold.params }, o);
  assert.equal(Fast.of(on()), gold); assert.equal(F.signature(on()), F.signature(gold));
  assert.equal(Fast.of(on({ params: Object.assign({ exitHour: -1 }, gold.params, { long: "close > ema(20)" }) })), null);
  assert.equal(Fast.of(on({ slug: "BTCUSD" })), null); assert.equal(Fast.of({ templateId: "supertrend", slug: "XAUUSD", timeframe: "5m", params: {} }), null);
});

test("each market is charged what it really costs, and half again", () => {
  assert.deepEqual(F.costs("BTCUSD"), { feeRate: 0.0002, slippageBps: 1 }); // the desk's own default
  assert.ok(F.costs("XAUUSD").feeRate < F.costs("BTCUSD").feeRate / 5 && F.costs("XAUUSD").feeRate > 0);
});

test("the nightly run starts the fast bots that made money, on paper, word for word as they were tested", async () => {
  const api = fake(), { report } = await F.run(api, { act: true }, only(), NOW), made = drafts(api);
  assert.equal(made.length, R.fast.maxPaper); assert.ok(api.calls.filter((c) => c[0] === "start").every((c) => c[2] === "paper"));
  assert.deepEqual([made[0].templateId, made[0].symbol, made[0].timeframe], ["custom-rules", "XAUUSD", "5m"]);
  assert.equal(made[0].params.long, gold.params.long); assert.equal(made[0].params.maxBars, gold.params.maxBars);
  assert.match(made[0].name, /^Factory · run-rider · XAUUSD 5m$/); assert.equal(made[0].risk.paperCash, 1000);
  assert.ok(api.calls.filter((c) => c[0] === "test").every((c) => c[1].templateId === "custom-rules"));
  assert.ok(api.calls.filter((c) => c[0] === "test").every((c) => c[1].days === 180), "Vembit's longest test, so a rule that trades once or twice a week can pass");
  assert.ok(api.asked.filter((a) => a[1] !== "4h").every((a) => a[2] === R.fast.days)); assert.equal(new Set(api.asked.map(String)).size, api.asked.length, "no prices are fetched twice");
  assert.equal(report.fast.length, Fast.RECIPES.length); assert.equal(report.fast[0].status, "trial"); assert.ok(report.fast[0].test.trades > 20);
  for (const c of report.fast) if (!Fast.of(c).held) assert.equal(c.status, "practice");
});

test("a small profit over the half year is enough to try a fast bot on paper: how the last half year went said nothing about the next two months", () => {
  assert.equal(F.weakness({ returnPct: 1.8, trades: 258, maxDrawdownPct: 5.7, profitFactor: 1.04 }, F.limits(gold)), null);
  assert.match(F.weakness({ returnPct: -0.1, trades: 258, maxDrawdownPct: 5.7, profitFactor: 0.99 }, F.limits(gold)), /lost money/);
});

test("no fast bot starts when it lost money in either test, when the list is full, or while one is already on trial", async () => {
  const none = async (bots, o) => drafts(Object.assign(await (async () => { const a = fake(bots, o); await F.run(a, { act: true }, only(), NOW); return a; })())).filter((d) => d.symbol === "XAUUSD").length;
  assert.equal(await none([], { stats: bad }), 0);
  assert.equal(await none([], { bars: runs.map((b) => ({ t: b.t, o: 200 - b.o, c: 200 - b.c, h: 200 - b.l, l: 200 - b.h, v: 1 })) }), 0);
  assert.equal(await none(Array.from({ length: 19 }, (_, i) => ({ id: "x" + i, name: "Old", status: "paused" }))), 0);
  const running = { id: "g", name: "Factory · run-rider · XAUUSD 5m", templateId: "custom-rules", slug: "XAUUSD", timeframe: "5m", params: gold.params, status: "paper", mode: "paper", startedAt: NOW - DAY, paper: { startCash: 1000, totals: { trades: 1 } }, live: { equity: 1001 } };
  assert.equal(await none([running]), 0);
});

test("a fast bot gets a longer trial than the others, and one bad fortnight doesn't end it", () => {
  const b = (o) => Object.assign({ templateId: "custom-rules", slug: "XAUUSD", timeframe: "5m", params: gold.params, startedAt: NOW - 20 * DAY,
    paper: { startCash: 1000, totals: { trades: 30 }, history: [{ pnl: 20 }, { pnl: -30 }] }, live: { equity: 990 } }, o);
  assert.equal(F.judgePaper(b(), NOW).verdict, "wait"); assert.equal(F.judgePaper(b({ templateId: "supertrend" }), NOW).verdict, "retire");
  assert.equal(F.judgePaper(b({ live: { equity: 880 } }), NOW).verdict, "retire");
  assert.equal(F.judgePaper(b({ startedAt: NOW - R.fast.paperDays * DAY, paper: { startCash: 1000, totals: { trades: 90 }, history: [{ pnl: 60 }, { pnl: -30 }] }, live: { equity: 1030 } }), NOW).verdict, "promote");
});

test("the hourly check follows every fixed rule with pretend money, even when its list is full", async () => {
  const old = Array.from({ length: W.PRACTICE.max }, (_, i) => ({ templateId: "breakout", symbol: "M" + i, timeframe: "1h", params: {}, since: NOW - DAY, trades: 0, days: 1, returnPct: 0 }));
  const list = W.roster(old, [], NOW).keep; assert.equal(list.length, W.PRACTICE.max);
  for (const r of Fast.RECIPES) assert.ok(list.some((p) => F.signature(p) === F.signature(r)), r.id + r.symbol);
  const p = Object.assign({}, list.find((x) => F.signature(x) === F.signature(gold)), { since: NOW - 10 * DAY }), cheap = W.practise(p, runs), dear = W.practise(Object.assign({}, p, { symbol: "BTCUSD" }), runs);
  assert.ok(cheap.trades > 5 && cheap.returnPct > dear.returnPct, "gold is charged gold's cost");
});

test("the Factory tab lists the fast bots with their tests, practice and trial, and escapes what it's given", () => {
  const evil = "<img src=x>", bot = { id: "g", name: "Factory · run-rider · XAUUSD 5m", templateId: "custom-rules", slug: "XAUUSD", timeframe: "5m", params: gold.params, status: "paper", mode: "paper", startedAt: NOW - DAY, paper: { startCash: 1000, totals: { trades: 0 } }, live: { equity: 1000 } };
  const fast = [{ templateId: "run-rider", symbol: "XAUUSD", timeframe: "5m", status: "passed", test: { returnPct: 2.56, trades: 256, maxDrawdownPct: 6.25, profitFactor: 1.07 } }, { templateId: "run-rider", symbol: "NAS100", timeframe: "5m", status: "failed", why: evil }];
  const s = { now: NOW, bots: [bot], account: { equity: 0 }, runs: [{ at: NOW - DAY, mode: "paper", tested: 0, board: [], fast }], watch: { at: NOW, live: 0, paper: 1, practice: [{ templateId: "dip-buyer", symbol: "SOLUSD", timeframe: "15m", trades: 3, returnPct: 1.25, days: 4 }] } };
  const html = V.sections(s).fBots;
  assert.match(html, /Fast bots/); assert.match(html, /Run rider/); assert.match(html, /Gold, 5-minute candles/); assert.match(html, /\+2\.6%/); assert.match(html, /256 trades/); assert.match(html, /\+1\.3%/);
  assert.ok(!html.includes("<img") && html.includes("&lt;img"), "why a rule isn't passing is shown, escaped"); assert.match(html, new RegExp(`1 of ${R.fast.paperDays}`)); assert.match(html, /In tests it traded about 1\.4 times a day/); assert.ok(!html.includes("custom-rules"));
  assert.ok(!V.sections(s).fWatch.includes("Dip buyer"), "fast bots have their own list, so they're not in the practice table too");
  assert.match(V.sections({ now: NOW, bots: [] }).fBots, /Fast bots/);
  assert.ok(html.indexOf("6 more, practice only") > html.indexOf("Nasdaq 100") && html.indexOf("Dip buyer</b>") < html.indexOf("6 more, practice only"), "what can get a bot comes first");
});

test("Vembit runs ten tests a minute, so the tenth waits for a minute to pass since the first", () => {
  const { slot } = require("../factory-run.cjs"), starts = [];
  for (let i = 0; i < 20; i++) slot(starts, NOW);
  assert.deepEqual(starts.slice(0, 9), Array(9).fill(NOW));
  for (let i = 0; i + 9 < starts.length; i++) assert.ok(starts[i + 9] - starts[i] > MIN);
});
