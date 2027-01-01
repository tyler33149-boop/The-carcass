"use strict";
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const W = require("../watch.js"), F = require("../factory.js"), V = require("../factory-view.js");
F.RULES.tunedBots = true; // these are about trials for tuned ideas, which are off by default now (slow.test.cjs tests that)
const real = JSON.parse(fs.readFileSync(path.join(__dirname, "prices.json"))).BTCUSD, H = 3600000, DAY = 24 * H, NOW = real[real.length - 1].t + H;
const bot = (o) => Object.assign({ id: "p", name: "Factory · supertrend · BTCUSD 1h", templateId: "supertrend", slug: "BTCUSD", timeframe: "1h", params: {}, status: "paper", mode: "paper", live: { realised: 0, trades: 0 } }, o);
const live = (o) => bot(Object.assign({ id: "l", name: "Factory LIVE · supertrend · BTCUSD 1h", status: "live", mode: "live" }, o));
const own = live({ id: "own", name: "My bot", live: { realised: -90, trades: 40 } });
function fake(bots, o = {}) {
  const calls = [];
  return { calls, account: async () => ({ equity: 100 }), bots: async () => bots, candles: async (s) => { if (s !== "BTCUSD") throw new Error("503"); return real; },
    stop: async (id, close) => { if (o.stuck === id) throw new Error("busy"); calls.push([id, close]); },
    start: async () => assert.fail("the watch must never start a bot"), draft: async () => assert.fail("the watch must never create a bot") };
}

test("a live factory bot past its loss limit is stopped and closed; healthy, paper and own bots are left alone", async () => {
  const bad = live({ live: { realised: -11, trades: 3 } }), api = fake([bot(), bad, live({ id: "ok" }), own]);
  const r = await W.watch(api, { act: true }, NOW);
  assert.deepEqual(api.calls, [["l", true]]);
  assert.equal(r.doc.live, 1); assert.equal(r.doc.paper, 1); assert.equal(r.doc.events[0].id, "l");
});
test("the hourly check leaves a live bot alone when the account is empty and the bot hasn't lost its share", async () => {
  const at = async (realised) => { const api = fake([live({ live: { realised, trades: 3 } })]); api.account = async () => ({ equity: 0 }); await W.watch(api, { act: true }, NOW); return api.calls; };
  assert.deepEqual(await at(-0.1), []); assert.deepEqual(await at(-3), [["l", true]]);
});
test("without --go nothing is stopped and nothing is recorded as stopped", async () => {
  const api = fake([live({ live: { realised: -50, trades: 3 } })]), r = await W.watch(api, { halted: true }, NOW);
  assert.deepEqual(api.calls, []); assert.deepEqual(r.doc.events, []); assert.equal(r.doc.live, 1);
});
test("the owner's switch stops every factory bot, real money first, and one refusal doesn't save the rest", async () => {
  const api = fake([bot(), live({ id: "l1" }), live({ id: "l2" }), own], { stuck: "l1" }), r = await W.watch(api, { act: true, halted: true }, NOW);
  assert.deepEqual(api.calls, [["l2", true], ["p", false]]);
  assert.match(r.doc.error, /busy/); assert.equal(r.doc.live, 1);
});
test("the nightly run obeys the switch, and starts nothing when it can't read it", async () => {
  const paper = bot({ startedAt: NOW - 15 * DAY, paper: { startCash: 1000, cash: 1050, totals: { trades: 20 }, history: [{ pnl: 80 }, { pnl: -30 }] }, live: { equity: 1050 } });
  const mk = () => Object.assign(fake([paper]), { bot: async () => paper, backtest: async () => ({ stats: { returnPct: 9, trades: 90, maxDrawdownPct: 3, profitFactor: 2 } }) });
  let api = mk(), r = await F.run(api, { act: true, live: true, halted: true }, F.RULES, NOW);
  assert.deepEqual(api.calls, [["p", false]]); assert.equal(r.report.started.length + r.report.wentLive.length, 0); assert.equal(r.report.tested, 0);
  api = mk(); r = await F.run(api, { act: true, live: true, hold: true }, F.RULES, NOW);
  assert.equal(r.report.error, null); assert.deepEqual(api.calls, []); assert.match(r.report.log.join(), /couldn't be read/);
});
test("practice counts only prices since an idea joined, and lost price feeds keep the last result", async () => {
  const since = NOW - 5 * DAY, p = { templateId: "supertrend", symbol: "BTCUSD", timeframe: "1h", params: { period: 7, mult: 2 }, since };
  const D = require("../desk.js"), t = D.backtest(real, { mode: "solo", members: [{ id: "supertrend", params: p.params }], from: since });
  assert.ok(t.trades.length && t.trades.every((x) => x.entryT >= since));
  const gold = { templateId: "breakout", symbol: "XAUUSD", timeframe: "1h", params: {}, since, trades: 4, returnPct: 3, days: 5 };
  const r = await W.watch(fake([]), { prev: { practice: [p, gold] } }, NOW), of = (s) => r.doc.practice.find((x) => x.symbol === s && x.since === since);
  assert.equal(of("BTCUSD").days, 5); assert.ok(of("BTCUSD").trades > 0); assert.equal(of("XAUUSD").returnPct, 3);
});
test("the list stays full but capped; tested ideas push out usual settings; losers can't come back clean", () => {
  const first = W.roster([], [], NOW).keep;
  assert.equal(first.length, W.PRACTICE.max);
  const idea = { templateId: "breakout", symbol: "SPX500", timeframe: "15m", params: { entry: 10, exit: 5 } }, loser = Object.assign(first[0], { held: true, returnPct: -30, trades: 20 });
  const next = W.roster(first, [{ board: [idea, Object.assign({}, loser, { params: { period: 99 } })] }], NOW + DAY).keep;
  assert.equal(next.length, W.PRACTICE.max); assert.ok(next.some((x) => x.held && x.symbol === "SPX500" && x.timeframe === "15m"));
  assert.equal(next.find((x) => F.spot(x) === F.spot(loser)).returnPct, -30);
  const slow = first.filter((p) => p.templateId === "slow-trend").length; assert.equal(slow, 3);
  assert.equal(W.roster(first, [], NOW + 46 * DAY).ended, first.length - slow, "a slow rule needs longer than that"); assert.equal(W.roster(first, [], NOW + 366 * DAY).ended, first.length);
});
test("trials spread over markets, and a loser in practice gets none", async () => {
  const pass = { returnPct: 9, trades: 90, maxDrawdownPct: 3, profitFactor: 2 }, made = [];
  const R = Object.assign({}, F.RULES, { minTrades: 0, minProfitFactor: 0, minNudgeWins: 0, maxDrawdownPct: 100, maxPaper: 6, maxRunning: 9 });
  const wave = Array.from({ length: 1500 }, (_, i) => { const p = (k) => 100 + 12 * Math.sin(k / 14), o = p(i - 1), c = p(i); return { t: NOW - (1500 - i) * H, o, c, h: Math.max(o, c) + 0.1, l: Math.min(o, c) - 0.1, v: 1 }; });
  const api = () => ({ account: async () => ({ equity: 0 }), bots: async () => [], candles: async () => wave, backtest: async () => ({ stats: pass }), draft: async (d) => { made.push(d); return { id: "x" + made.length, name: d.name }; }, start: async () => {}, stop: async () => {} });
  await F.run(api(), { act: true }, R, NOW);
  assert.ok(made.length); const n = {}; for (const d of made) n[d.symbol] = (n[d.symbol] || 0) + 1;
  assert.ok(Math.max(...Object.values(n)) <= 2);
  const bad = made[0]; made.length = 0;
  const r = await F.run(api(), { act: true, practice: [{ templateId: bad.templateId, symbol: bad.symbol, timeframe: bad.timeframe, trades: 12, days: 6, returnPct: -4 }] }, R, NOW);
  assert.ok(!made.some((d) => F.spot(d) === F.spot(bad))); assert.match(JSON.stringify(r.report.board), /losing in practice/);
});
test("a settings listing is read from saved text, and an unreadable one is never taken for 'switch off'", () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "w-")), "s.txt");
  fs.writeFileSync(f, 'notice text\n<untrusted-document-1>\n{"id":"halt","data":{"on":true},"version":3}\n</untrusted-document-1>\n');
  assert.equal(W.readDocs(f).get("halt").data.on, true);
  fs.writeFileSync(f, "error"); assert.equal(W.readDocs(f), null); assert.equal(W.readDocs("/nope"), null); assert.equal(W.readDocs(undefined), null);
});
test("the page shows the check, the switch and overdue checks, and escapes what it's given", () => {
  const evil = "<img src=x>", w = { at: NOW - H, live: 0, paper: 3, events: [{ id: "a", at: NOW, name: evil, why: evil }], practice: [{ templateId: evil, symbol: evil, timeframe: evil, trades: 2, returnPct: 1.5, days: 2 }], error: evil };
  const html = (o) => V.sections(Object.assign({ now: NOW, bots: [], watch: w }, o)).fWatch;
  assert.ok(!html({}).includes("<img")); assert.match(html({}), /3 bots running, none with real money/); assert.match(html({}), /data-halt="ask"/);
  assert.match(html({ watch: Object.assign({}, w, { at: NOW - 3 * H }) }), /overdue/); assert.match(html({ watch: null }), /hasn&#39;t reported/);
  assert.match(html({ halt: { on: true, at: NOW } }), /stop at the next hourly check/);
  assert.match(html({ halt: { on: true, at: NOW - 2 * H }, watch: Object.assign({}, w, { halted: true, paper: 0 }) }), /All its bots have stopped/);
});
