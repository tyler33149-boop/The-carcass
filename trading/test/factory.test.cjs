"use strict";
const test = require("node:test");
const assert = require("node:assert");
const F = require("../factory.js");
const R = F.RULES, NOW = 1798000000000, DAY = 86400000;

const paper = (o = {}) => Object.assign({ id: "p1", name: "Factory · supertrend · SOLUSD 1h", templateId: "supertrend", slug: "SOLUSD", timeframe: "1h",
  params: { period: 10, mult: 3 }, status: "paper", mode: "paper", startedAt: NOW - 15 * DAY,
  paper: { startCash: 1000, cash: 1050, totals: { trades: 20 }, history: [{ pnl: 80 }, { pnl: -30 }] }, live: { equity: 1050 } }, o);
const liveBot = (o = {}) => Object.assign({ id: "l1", name: "Factory LIVE · breakout · BTCUSD 1h", templateId: "breakout", slug: "BTCUSD", timeframe: "1h",
  params: {}, status: "live", mode: "live", live: { realised: 0, unrealised: 0, trades: 3 } }, o);

function fake(bots, o = {}) {
  const calls = [];
  const list = bots.slice();
  return { calls, list,
    account: async () => Object.assign({ equity: 12.53 }, o.account),
    bots: async () => list.slice(), bot: async (id) => list.find((b) => b.id === id),
    candles: async () => o.bars || [], backtest: async () => ({ stats: o.stats }),
    draft: async (d) => { calls.push(["draft", d]); const b = { id: "n" + calls.length, name: d.name, templateId: d.templateId, slug: d.symbol, timeframe: d.timeframe, params: d.params, status: "draft", risk: Object.assign({}, d.risk, o.savedRisk) }; list.push(b); return b; },
    start: async (id, mode) => { calls.push(["start", id, mode]); Object.assign(list.find((b) => b.id === id), { status: "live", mode }); },
    stop: async (id, close) => { calls.push(["stop", id, close]); list.find((b) => b.id === id).status = "stopped"; } };
}
const went = (api) => api.calls.filter((c) => c[0] === "start" && c[2] === "live").length;
const go = (api, opts = { act: true, live: true }) => F.run(api, opts, R, NOW);

test("a dry run changes nothing, even with a bot ready to promote", async () => {
  const api = fake([paper(), liveBot({ live: { realised: -9, trades: 5 } })]);
  await go(api, {});
  await go(api, { live: true });
  assert.deepEqual(api.calls, []);
});

test("without --live a passing paper bot stays on paper", async () => {
  const api = fake([paper()]);
  await go(api, { act: true });
  assert.equal(api.calls.length, 0);
});

test("a passing paper bot goes live with sizes that fit the balance", async () => {
  const api = fake([paper()]);
  await go(api);
  const d = api.calls.find((c) => c[0] === "draft")[1];
  assert.equal(d.risk.leverage, 3); assert.equal(d.risk.amount, 20);
  assert.equal(d.risk.dailyLossLimitUsd, 1);
  assert.equal(went(api), 1);
});

test("a bot Vembit saved with a different size never starts", async () => {
  const api = fake([paper()], { savedRisk: { leverage: 100 } });
  await go(api);
  assert.equal(went(api), 0);
});

test("the trial needs enough days, trades, profit and profit factor", () => {
  const v = (o) => F.judgePaper(paper(o), NOW).verdict;
  assert.equal(v(), "promote");
  assert.equal(v({ startedAt: NOW - 5 * DAY }), "wait");
  assert.equal(v({ paper: { startCash: 1000, totals: { trades: 4 } } }), "wait");
  assert.equal(v({ startedAt: NOW - 31 * DAY, paper: { startCash: 1000, totals: { trades: 4 } } }), "retire");
  assert.equal(v({ live: { equity: 990 } }), "retire");
  assert.equal(v({ startedAt: NOW - DAY, live: { equity: 890 } }), "retire");
  assert.equal(v({ paper: { startCash: 1000, totals: { trades: 20 }, history: [] } }), "retire");
  assert.equal(v({ paper: { startCash: 1000 }, live: {} }), "wait");
});

test("only one factory bot is live, and never on the owner's live market", async () => {
  const one = fake([paper(), liveBot()]); await go(one); assert.equal(went(one), 0);
  const own = fake([paper(), liveBot({ name: "My bot", slug: "SOLUSD" })]); await go(own); assert.equal(went(own), 0);
  const other = fake([paper(), liveBot({ name: "My bot" })]); await go(other); assert.equal(went(other), 1);
});

test("too small a balance blocks real money", async () => {
  const api = fake([paper()], { account: { equity: 5 } }); await go(api); assert.equal(went(api), 0);
});

test("a losing live bot is stopped and its position closed; the owner's bots are never touched", async () => {
  const api = fake([liveBot({ live: { realised: -1, unrealised: -0.5, trades: 5 } }), liveBot({ id: "mine", name: "My bot", live: { realised: -9, trades: 50 } })]);
  await go(api);
  assert.deepEqual(api.calls, [["stop", "l1", true]]);
});

test("past the total loss limit everything factory-made stops and nothing new goes live", async () => {
  const api = fake([paper(), liveBot({ status: "stopped", live: { realised: -7, trades: 9 } }), liveBot({ id: "l2", live: { realised: 1, trades: 2 } })]);
  await go(api);
  assert.ok(api.calls.some((c) => c[0] === "stop" && c[1] === "l2" && c[2] === true));
  assert.equal(went(api), 0);
});

test("a trading halt on Vembit stops the run", async () => {
  const api = fake([paper()], { account: { tradingHalted: true } }); await go(api); assert.equal(api.calls.length, 0);
});

// A slow, clean wave that trend followers can really trade.
const wave = Array.from({ length: 6000 }, (_, i) => { const f = (t) => 100 + 12 * Math.sin(t / 14); const o = f(i), c = f(i + 1); return { t: NOW - (6000 - i) * 3600000, o, c, h: Math.max(o, c) + 0.2, l: Math.min(o, c) - 0.2 }; });
// A coin flip nobody can trade after costs.
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let px = 100; const noise = Array.from({ length: 4000 }, (_, i) => { const o = px; px *= 1 + (rnd() - 0.5) * 0.01; return { t: NOW - (4000 - i) * 3600000, o, c: px, h: Math.max(o, px) * 1.001, l: Math.min(o, px) * 0.999 }; });
const good = { returnPct: 10, trades: 50, profitFactor: 1.5, maxDrawdownPct: 5, liquidated: false };

test("a real pattern is found, random prices mostly are not", () => {
  assert.ok(F.findCandidates(wave, "BTCUSD", "1h").found.length > 0);
  assert.ok(F.findCandidates(noise, "BTCUSD", "1h").found.length <= 1);
});

test("new bots start on paper only, up to the cap, and need Vembit's backtest to agree", async () => {
  const api = fake([], { bars: wave, stats: good }); await go(api);
  const starts = api.calls.filter((c) => c[0] === "start");
  assert.ok(starts.length > 0 && starts.length <= R.maxPaper);
  assert.ok(starts.every((c) => c[2] === "paper"));
  const bad = fake([], { bars: wave, stats: Object.assign({}, good, { returnPct: -1 }) }); await go(bad);
  assert.equal(bad.calls.length, 0);
});

test("a full bot list or a full set of running bots blocks new ones", async () => {
  const full = fake(Array.from({ length: 19 }, (_, i) => ({ id: "x" + i, name: "Old", status: "paused" })), { bars: wave, stats: good });
  await go(full); assert.equal(full.calls.length, 0);
  const busy = fake(Array.from({ length: 5 }, (_, i) => ({ id: "x" + i, name: "Own", status: "live", mode: "paper" })), { bars: wave, stats: good });
  await go(busy); assert.equal(busy.calls.length, 0);
});
