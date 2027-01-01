"use strict";
const test = require("node:test");
const assert = require("node:assert");
const F = require("../factory.js");
const R = F.RULES, NOW = 1798000000000, DAY = 86400000;
F.RULES.tunedBots = true; // these are about trials for tuned ideas, which are off by default now (slow.test.cjs tests that)

const paper = (o = {}) => Object.assign({ id: "p1", name: "Factory · supertrend · SOLUSD 1h", templateId: "supertrend", slug: "SOLUSD", timeframe: "1h",
  params: { period: 10, mult: 3 }, status: "paper", mode: "paper", startedAt: NOW - 15 * DAY,
  paper: { startCash: 1000, cash: 1050, totals: { trades: 20 }, history: [{ pnl: 80 }, { pnl: -30 }] }, live: { equity: 1050 } }, o);
const liveBot = (o = {}) => Object.assign({ id: "l1", name: "Factory LIVE · breakout · BTCUSD 1h", templateId: "breakout", slug: "BTCUSD", timeframe: "1h",
  params: {}, status: "live", mode: "live", live: { realised: 0, unrealised: 0, trades: 3 } }, o);

function fake(bots, o = {}) {
  const calls = [];
  const list = bots.slice();
  return { calls, list,
    account: async () => Object.assign({ equity: 100 }, o.account),
    bots: async () => list.slice(), bot: async (id) => list.find((b) => b.id === id),
    candles: async () => o.bars || [], backtest: async () => ({ stats: o.stats }),
    draft: async (d) => { calls.push(["draft", d]); const b = { id: "n" + calls.length, name: d.name, templateId: d.templateId, slug: d.symbol, timeframe: d.timeframe, params: d.params, status: "draft", risk: Object.assign({}, d.risk, o.savedRisk) }; list.push(b); return b; },
    start: async (id, mode) => { calls.push(["start", id, mode]); Object.assign(list.find((b) => b.id === id), { status: "live", mode }); },
    stop: async (id, close) => { calls.push(["stop", id, close]); list.find((b) => b.id === id).status = "stopped"; } };
}
const went = (api) => api.calls.filter((c) => c[0] === "start" && c[2] === "live").length;
const go = (api, opts = { act: true, live: true }) => F.run(api, opts, R, NOW);

test("a dry run changes nothing, even with a bot ready to promote", async () => {
  const api = fake([paper(), liveBot({ live: { realised: -11, trades: 5 } })]);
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
  assert.equal(d.risk.dailyLossLimitUsd, 8);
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

test("real money waits until a 20% trade clears Vembit's $5 smallest one, with a little to spare", async () => {
  for (const [equity, n] of [[5, 0], [29, 0], [30, 1]]) { const api = fake([paper()], { account: { equity } }); await go(api); assert.equal(went(api), n, `$${equity}`); }
});

test("a losing live bot is stopped and its position closed; the owner's bots are never touched", async () => {
  const api = fake([liveBot({ live: { realised: -8, unrealised: -2.5, trades: 5 } }), liveBot({ id: "mine", name: "My bot", live: { realised: -9, trades: 50 } })]);
  await go(api);
  assert.deepEqual(api.calls, [["stop", "l1", true]]);
});

test("past the total loss limit everything factory-made stops and nothing new goes live", async () => {
  const api = fake([paper(), liveBot({ status: "stopped", live: { realised: -40, trades: 9 } }), liveBot({ id: "l2", live: { realised: 1, trades: 2 } })]);
  await go(api);
  assert.ok(api.calls.some((c) => c[0] === "stop" && c[1] === "l2" && c[2] === true));
  assert.equal(went(api), 0);
});

test("an empty account isn't the factory's loss: both limits count from at least $30", async () => {
  const at = async (equity, ...bots) => { const api = fake(bots, { account: { equity } }); await go(api); return api.calls; }, lost = (realised) => liveBot({ live: { realised, trades: 5 } });
  for (const equity of [0, 0.3, 12]) assert.deepEqual(await at(equity, lost(-0.1)), [], `$${equity}`);
  assert.deepEqual(await at(0, lost(-2.9)), []); assert.deepEqual(await at(0, lost(-3)), [["stop", "l1", true]], "10% of $30");
  assert.equal(F.factoryTripped([lost(-7.4)], 0).tripped, false); assert.equal(F.factoryTripped([lost(-7.5)], 0).tripped, true, "25% of $30");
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

test("a fourth trial fits beside three and a fifth doesn't, so one of Vembit's five running places stays the owner's", async () => {
  const on = (slug, i) => paper({ id: "t" + i, slug, startedAt: NOW - DAY, paper: { startCash: 1000, totals: { trades: 1 } }, live: { equity: 1001 } });
  const starts = async (...slugs) => { const api = fake(slugs.map(on), { bars: wave, stats: good }); await go(api); return api.calls.filter((c) => c[0] === "start").length; };
  assert.equal(await starts("NAS100", "EURUSD", "XAGUSD"), 1);
  assert.equal(await starts("NAS100", "EURUSD", "XAGUSD", "USOIL"), 0);
});

test("a full bot list or a full set of running bots blocks new ones", async () => {
  const full = fake(Array.from({ length: 19 }, (_, i) => ({ id: "x" + i, name: "Old", status: "paused" })), { bars: wave, stats: good });
  await go(full); assert.equal(full.calls.length, 0);
  const busy = fake(Array.from({ length: 5 }, (_, i) => ({ id: "x" + i, name: "Own", status: "live", mode: "paper" })), { bars: wave, stats: good });
  await go(busy); assert.equal(busy.calls.length, 0);
});

test("the balance and the profit after fees are read the same way for either kind of trade record", () => {
  const t = F.trial(paper({ history: [{ pnl: 78, gross: 80, fees: 2 }, { pnl: -32, gross: -30, fees: 2 }] }), NOW);
  assert.equal(t.returnPct, 5); assert.equal(t.trades, 20); assert.equal(Math.round(t.days), 15);
  assert.equal(t.profitFactor, 78 / 32); // fees already taken out
  assert.equal(F.trial(paper({ history: [{ pnl: 80, fee: 1, closeFee: 1 }, { pnl: -30, fee: 1, closeFee: 1 }] }), NOW).profitFactor, 78 / 32); // fees listed beside it
  assert.equal(F.trial(paper({ paper: { startCash: 1000, totals: { trades: 0 }, history: [] } }), NOW).profitFactor, null);
});

test("a run that fails partway still reports what it had already done", async () => {
  const api = fake([paper()]);
  let reads = 0; const bots = api.bots;
  api.bots = async () => { if (++reads > 2) throw new Error("Vembit answered 503"); return bots(); };
  const { report, log } = await go(api);
  assert.equal(went(api), 1);
  assert.equal(report.wentLive.length, 1);
  assert.ok(log.some((l) => l.startsWith("WENT LIVE")));
  assert.match(report.error, /503/); assert.match(log[log.length - 1], /stopped early/);
});

test("if Vembit won't save the live copy, the paper trial carries on", async () => {
  const api = fake([paper()]);
  api.draft = async () => { throw new Error("Vembit answered 500"); };
  const { report } = await go(api);
  assert.deepEqual(api.calls, []); assert.match(report.error, /500/);
});

test("the report says what became of every idea", async () => {
  const api = fake([], { bars: wave, stats: good }); const { report } = await go(api);
  const by = (st) => report.board.filter((c) => c.status === st);
  assert.equal(report.heldUp, report.board.length);
  assert.equal(by("trial").length, report.started.length);
  assert.ok(by("passed").every((c) => c.why), "a pass that isn't on trial says why");
  assert.equal(by("queued").length, Math.max(0, report.heldUp - R.shortlist));
  assert.ok(report.board.every((c, i, a) => !i || a[i - 1].score >= c.score), "best first");
  const bad = fake([], { bars: wave, stats: Object.assign({}, good, { returnPct: -1 }) });
  assert.ok((await go(bad)).report.board.filter((c) => c.vembit).every((c) => c.status === "failed" && /lost money/.test(c.why)));
});

test("one failed Vembit backtest or price read doesn't cost the others", async () => {
  const api = fake([], { bars: wave, stats: good });
  let n = 0; api.backtest = async () => { if (++n === 1) throw new Error("Vembit answered 503"); return { stats: good }; };
  const candles = api.candles; api.candles = async (s, tf) => { if (s === "SPX500") throw new Error("no prices"); return candles(); };
  const { report } = await go(api, {});
  assert.equal(report.error, null);
  assert.equal(report.board.filter((c) => c.status === "error").length, 1);
  assert.equal(report.passed, report.checked - 1);
  assert.deepEqual(report.skipped.map((x) => x.symbol), ["SPX500", "SPX500"]);
});

test("a bot already on trial keeps its place on the board, with Vembit's latest numbers", async () => {
  const c = F.findCandidates(wave, "BTCUSD", "1h").found[0];
  const { report } = await go(fake([paper({ templateId: c.templateId, slug: "BTCUSD", params: c.params, startedAt: NOW - DAY })], { bars: wave, stats: good }));
  const row = report.board.find((x) => F.signature(x) === F.signature(c));
  assert.equal(row.status, "trial"); assert.equal(row.vembit.returnPct, 10);
});

test("the report never holds the account balance", async () => {
  for (const equity of [12.53, 5.17]) {
    const out = await go(fake([paper(), liveBot({ slug: "XAUUSD", status: "stopped" })], { account: { equity }, bars: wave, stats: good }));
    assert.equal(out.equity, equity);
    assert.ok(!JSON.stringify(Object.assign({}, out.report, { board: [] })).includes(String(equity)));
  }
});

test("only a bot paused by hand is mentioned as paused", async () => {
  const said = async (o) => (await go(fake([paper(Object.assign({ status: "paused" }, o))]))).log.some((l) => l.includes("is paused"));
  assert.equal(await said({ startedAt: NOW - 3 * DAY }), true);
  assert.equal(await said({ live: { equity: 880 } }), false); // the factory retired this one
});

test("real money needs both the --live flag and the owner's setting, and anything unclear means paper", () => {
  const { options } = require("../factory-run.cjs"), docs = (o) => new Map(Object.entries(o).map(([id, data]) => [id, { id, data }])), yes = { money: { paperOnly: false } };
  assert.equal(options(["--go", "--live"], docs(yes)).live, true); assert.equal(options(["--go"], docs(yes)).live, false);
  for (const d of [null, docs({}), docs({ money: {} }), docs({ money: { paperOnly: true } }), docs({ money: { paperOnly: "false" } }), docs({ halt: { on: false } })]) assert.equal(options(["--go", "--live"], d).live, false);
});

test("the owner's stop switch and the practice results reach the run", () => {
  const { options } = require("../factory-run.cjs"), docs = new Map([["halt", { data: { on: true } }], ["watch", { data: { practice: [{ trades: 1 }] } }]]);
  assert.deepEqual(options(["--go", "--settings", "f"], docs), { act: true, live: false, hold: false, halted: true, practice: [{ trades: 1 }] });
  assert.deepEqual(options(["--settings", "f"], null), { act: false, live: false, hold: true, halted: false, practice: [] });
});

test("each run gets its own document in the page's database", () => {
  assert.equal(require("../factory-run.cjs").documentFor({ at: Date.UTC(2026, 11, 24, 1, 41, 9) }), "runs/2026-12-24-01-41");
});
