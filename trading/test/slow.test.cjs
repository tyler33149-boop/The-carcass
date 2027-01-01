"use strict";
const test = require("node:test"), assert = require("node:assert");
const Desk = require("../desk.js"), Rules = require("../rules.js"), Fast = require("../fast.js"), F = require("../factory.js"), W = require("../watch.js"), V = require("../factory-view.js");
const R = F.RULES, NOW = 1798000000000, DAY = 86400000, H4 = DAY / 6;
const lane = (name) => Fast.RECIPES.filter((r) => r.lane === name), slow = (symbol) => lane("slow").find((r) => r.symbol === symbol), btc = slow("BTCUSD"), gold = Fast.RECIPES[0];
const bars = (closes, end = NOW) => closes.map((c, i) => { const o = i ? closes[i - 1] : c; return { t: end - (closes.length - i) * H4, o, c, h: Math.max(o, c), l: Math.min(o, c), v: 1 }; });
const line = (n, from, step) => Array.from({ length: n }, (_, i) => from + step * i), last = (a) => a[a.length - 1];
// 240 days of long climbs and long falls: what a slow trend lives on
const swings = bars(Array.from({ length: 1440 }, (_, i) => 100 + 30 * Math.sin(i / 115) + (i % 2) * 0.05));
const good = { returnPct: 9, trades: 40, profitFactor: 1.5, maxDrawdownPct: 9, liquidated: false }, bad = Object.assign({}, good, { returnPct: -1 });

const trial = (o) => Object.assign({ status: "paper", mode: "paper", startedAt: NOW - 3 * DAY, paper: { startCash: 1000, totals: { trades: 2 } }, live: { equity: 1000 } }, o);
const tuned = (id, slug, equity, templateId = "supertrend") => trial({ id, name: `Factory · ${templateId} · ${slug} 15m`, templateId, slug, timeframe: "15m", params: { period: 10, mult: 3 }, live: { equity } });
const fixed = (r, o) => trial(Object.assign({ id: r.id + r.symbol, name: `Factory · ${r.id} · ${r.symbol} ${r.timeframe}`, templateId: "custom-rules", slug: r.symbol, timeframe: r.timeframe, params: r.params }, o));
function fake(start = [], o = {}) {
  const calls = [], asked = [], bots = start.map((b) => Object.assign({}, b));
  return { calls, asked, bots: async () => bots.map((b) => Object.assign({}, b)), account: async () => ({ equity: 0 }), bot: async (id) => bots.find((b) => b.id === id),
    candles: async (s, tf, days) => { asked.push([s, tf, days]); return (o.bars && o.bars[tf]) || (tf === "4h" ? swings : []); }, backtest: async (b) => { calls.push(["test", b]); return { stats: o.stats || good }; },
    draft: async (d) => { if (o.refuse) throw new Error("Vembit answered 500"); calls.push(["draft", d]); const b = { id: "n" + calls.length, name: d.name, slug: d.symbol, status: "draft" }; bots.push(b); return b; },
    start: async (id, mode) => { calls.push(["start", id, mode]); }, stop: async (id, close) => { calls.push(["stop", id, close]); bots.find((b) => b.id === id).status = "stopped"; } };
}
const did = (api, what) => api.calls.filter((c) => c[0] === what), only = Object.assign({}, R, { markets: [] }), go = (api, o = { act: true }, rules = only) => F.run(api, o, rules, NOW);

test("the slow rule goes with a move once two of its three averages agree, up or down", () => {
  const fall = line(400, 200, -0.2), at = (closes, rule) => last([...Rules.signals(rule, bars(closes))]);
  assert.equal(at(line(400, 100, 0.2), btc.params.long), 1); assert.equal(at(fall, btc.params.short), 1); assert.equal(at(fall, btc.params.long), 0);
  const bounce = [...fall, ...line(4, last(fall) + 8, 0.1)]; // above the 10-day average, still under the other two
  assert.equal(at(bounce, btc.params.long), 0); assert.equal(at(bounce, btc.params.short), 1);
  assert.equal(Rules.parse(btc.params.long).flat().length, 6, "Vembit's limit"); assert.deepEqual([...new Set(lane("slow").map((r) => r.params.long))], [btc.params.long], "one rule for every coin");
});

test("a slow bot is smaller than a fast one, has a wider stop, and turns round when the move does", () => {
  const L = F.limits(btc), closes = [...line(400, 200, -0.2), ...line(400, 120, 0.3)], t = Desk.backtest(bars(closes), F.setup(btc)).trades;
  assert.deepEqual([L.pct, L.leverage, L.slPct], [20, 2, 8]); assert.deepEqual([F.limits(gold).leverage, F.limits(gold).slPct], [3, 5]);
  assert.deepEqual(t.map((x) => x.side), [-1, 1]); assert.equal(t[0].why, "signal"); assert.equal(t[0].lev, 2);
  const crash = [...line(400, 100, 0.1), 139, 130.5, 129, 120, 119], out = Desk.backtest(bars(crash), F.setup(btc)).trades.find((x) => x.why === "stop");
  assert.ok(!out || out.exit / out.entry < 0.93, "never out on a 5% dip"); assert.equal(F.setup(btc).members[0].params.cap, 8); assert.equal(F.setup(gold).members[0].params.cap, 5);
});

test("the test gives the averages 60 days to warm up and scores only the half year after", async () => {
  const api = fake(); await go(api);
  assert.deepEqual([...new Set(api.asked.filter((a) => a[1] === "4h").map((a) => a[2]))], [240]);
  const s = F.testFixed(swings, btc), all = Desk.backtest(swings, F.setup(btc)).stats;
  assert.ok(s.trades > 2 && s.trades <= all.trades); assert.ok(Desk.backtest(swings, Object.assign(F.setup(btc), { from: last(swings).t - 180 * DAY })).trades.every((t) => t.entryT >= last(swings).t - 180 * DAY));
  assert.equal(s.returnPct, Desk.backtest(swings, Object.assign(F.setup(btc), { from: last(swings).t - 180 * DAY })).stats.returnPct);
});

test("the nightly run starts two slow bots on paper, word for word and at their own size, once both tests agree", async () => {
  const R12 = Object.assign({}, only, { slow: Object.assign({}, R.slow, { minTrades: 2 }) }), api = fake(), { report } = await go(api, { act: true }, R12), made = did(api, "draft").map((c) => c[1]);
  assert.deepEqual(made.map((d) => [d.templateId, d.symbol, d.timeframe]), [["custom-rules", "BTCUSD", "4h"], ["custom-rules", "ETHUSD", "4h"]]);
  assert.equal(made[0].params.long, btc.params.long); assert.equal(made[0].params.opposite, true); assert.equal(made[0].params.cap, undefined, "Vembit has no such setting");
  assert.deepEqual([made[0].risk.amount, made[0].risk.leverage, made[0].risk.slPct, made[0].risk.paperCash], [20, 2, 8, 1000]); assert.match(made[0].name, /^Factory · slow-trend · BTCUSD 4h$/);
  assert.ok(did(api, "test").filter((c) => c[1].timeframe === "4h").every((c) => c[1].days === 180 && c[1].risk.leverage === 2)); assert.ok(did(api, "start").every((c) => c[2] === "paper"));
  assert.match(report.fast.find((c) => c.symbol === "SOLUSD" && c.timeframe === "4h").why, /2 slow bots are already on trial/);
  const no = fake([], { stats: bad }); await go(no, { act: true }, R12); assert.equal(did(no, "draft").length, 0);
});

test("a slow bot is judged after three months, and a drop a good one often has doesn't end it", () => {
  const b = (days, equity, trades = 14) => fixed(btc, { startedAt: NOW - days * DAY, paper: { startCash: 1000, totals: { trades }, history: [{ pnl: 60 }, { pnl: -30 }] }, live: { equity } }), v = (...a) => F.judgePaper(b(...a), NOW).verdict;
  assert.equal(v(40, 860), "wait"); assert.equal(v(40, 790), "retire"); assert.equal(v(89, 1030), "wait"); assert.equal(v(91, 1030), "promote"); assert.equal(v(91, 990), "retire"); assert.equal(v(91, 1030, 5), "wait"); assert.equal(v(151, 1030, 5), "retire");
});

test("tuned ideas are still found and shown, but none gets a bot or a place in Vembit's test", async () => {
  const wave = Array.from({ length: 6000 }, (_, i) => { const f = (t) => 100 + 12 * Math.sin(t / 14), o = f(i), c = f(i + 1); return { t: NOW - (6000 - i) * 3600000, o, c, h: Math.max(o, c) + 0.2, l: Math.min(o, c) - 0.2 }; });
  const api = fake([], { bars: { "1h": wave, "15m": wave, "5m": [], "4h": [] } }), { report } = await go(api, { act: true }, R);
  assert.ok(report.heldUp > 0 && report.board.length === report.heldUp); assert.ok(report.board.every((c) => c.status === "practice" && !c.why)); assert.equal(did(api, "draft").length, 0);
  assert.ok(did(api, "test").every((c) => c[1].templateId === "custom-rules")); assert.match(report.log.join("\n"), /practise/);
});

test("a tuned trial that has done its time ends, however well it went", () => {
  const done = Object.assign(tuned("t", "BTCUSD", 1090), { startedAt: NOW - 20 * DAY, paper: { startCash: 1000, totals: { trades: 30 }, history: [{ pnl: 120 }, { pnl: -30 }] } });
  const j = F.judgePaper(done, NOW); assert.equal(j.verdict, "retire"); assert.match(j.why, /\+9%.*only practise/);
  assert.equal(F.judgePaper(done, NOW, Object.assign({}, R, { tunedBots: true })).verdict, "promote");
});

const R2 = Object.assign({}, only, { slow: Object.assign({}, R.slow, { minTrades: 2 }) }), quick = [fixed(gold), fixed(lane("fast")[1])];
test("with every place taken, slow bots take over from the tuned trials, a crowded market's own first", async () => {
  const api = fake([tuned("t1", "BTCUSD", 1010), tuned("t2", "BTCUSD", 985, "trend-ema"), ...quick]), { report } = await go(api, { act: true }, R2);
  assert.deepEqual(api.calls.filter((c) => c[0] !== "test").map((c) => (c[0] === "draft" ? "draft " + c[1].symbol : c.slice(0, 2).join(" ").replace(/ n\d+/, " new"))), ["draft BTCUSD", "stop t2", "start new", "draft ETHUSD", "stop t1", "start new"]);
  assert.deepEqual(report.stopped.map((x) => x.id), ["t2", "t1"]); assert.match(report.stopped[0].why, /place went to Slow trend/);
  const sol = fake([tuned("t1", "BTCUSD", 990), tuned("t2", "SOLUSD", 1010), ...quick]); await go(sol, { act: true }, R2); assert.deepEqual(did(sol, "stop").map((c) => c[1]), ["t1", "t2"], "the one doing worst goes first");
});

test("nobody makes way for a bot that can't start: a full list, an unread switch, a test run, or Vembit refusing it", async () => {
  const bots = [tuned("t1", "BTCUSD", 1010), tuned("t2", "BTCUSD", 985, "trend-ema"), ...quick], old = Array.from({ length: 15 }, (_, i) => ({ id: "x" + i, name: "Old", status: "stopped" }));
  const full = fake([...bots, ...old]), r = await go(full, { act: true }, R2); assert.equal(did(full, "stop").length + did(full, "draft").length, 0); assert.match(r.report.fast.find((c) => c.timeframe === "4h").why, /bot list is full/);
  const hold = fake(bots); await go(hold, { act: true, hold: true }, R2); assert.equal(did(hold, "stop").length, 0);
  const dry = fake(bots), d = await go(dry, {}, R2); assert.equal(did(dry, "stop").length + did(dry, "draft").length, 0); assert.match(d.log.join("\n"), /Would stop .*trend-ema/);
  const refuse = fake(bots, { refuse: true }); await go(refuse, { act: true }, R2); assert.equal(did(refuse, "stop").length, 0);
});

test("a rule whose bot was saved but never started gets that same bot started the next night", async () => {
  const api = fake(); api.start = async () => { throw new Error("Vembit answered 503"); };
  const first = await go(api, { act: true }, R2); assert.match(first.report.error, /503/); assert.equal(first.report.started.length, 0);
  const saved = did(api, "draft")[0][1], left = { id: "d1", name: saved.name, templateId: saved.templateId, slug: saved.symbol, timeframe: saved.timeframe, params: saved.params, risk: saved.risk, status: "draft" };
  const old = Array.from({ length: 18 }, (_, i) => ({ id: "x" + i, name: "Old", status: "stopped" })), again = fake([left, ...old]), r = await go(again, { act: true }, R2);
  assert.deepEqual(did(again, "start"), [["start", "d1", "paper"]], "even with the list full: it has its place already"); assert.equal(did(again, "draft").length, 0); assert.equal(r.report.fast.find((c) => c.symbol === "BTCUSD" && c.timeframe === "4h").status, "trial");
  const sized = fake([Object.assign({}, left, { risk: Object.assign({}, left.risk, { leverage: 50 }) })]); await go(sized, { act: true }, R2); assert.ok(!did(sized, "start").some((c) => c[1] === "d1"), "one saved at another size is left alone");
  const over = fake([Object.assign({}, left, { status: "stopped" })]); await go(over, { act: true }, R2); assert.ok(!did(over, "draft").some((c) => c[1].symbol === "BTCUSD"), "one whose trial has ended isn't tried again");
});

test("the hourly check follows slow bots at their own size, with their averages warmed up, for a year", () => {
  const p = W.roster([], [], NOW).keep.find((x) => F.signature(x) === F.signature(btc)); assert.ok(p, "always has a place");
  const old = Object.assign({}, p, { since: NOW - 200 * DAY }), idea = { templateId: "breakout", symbol: "BTCUSD", timeframe: "1h", params: {}, since: NOW - 60 * DAY }, kept = W.roster([old, idea], [], NOW);
  assert.ok(kept.keep.some((x) => x.since === old.since && x.templateId === "slow-trend")); assert.ok(!kept.keep.some((x) => x.since === idea.since)); assert.equal(kept.ended, 1);
  const got = W.practise(old, swings), same = Desk.backtest(swings, Object.assign(F.setup(btc), { from: old.since })); assert.equal(got.returnPct, same.stats.returnPct); assert.ok(got.trades > 0);
  assert.ok(W.WARM["4h"] >= 360); assert.equal(W.PRACTICE.max, Fast.RECIPES.length + 40);
});

const words = (html) => html.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " "), state = (o) => Object.assign({ now: NOW, bots: [], account: { equity: 0 }, runs: [], details: {} }, o);
test("the Factory tab shows the slow bots with every year they were tested on, the bad ones too", () => {
  const fast = [{ templateId: "slow-trend", symbol: "BTCUSD", timeframe: "4h", status: "passed", test: { returnPct: 8.1, trades: 39, maxDrawdownPct: 10.4, profitFactor: 1.4 } }];
  const html = V.sections(state({ runs: [{ at: NOW - DAY, mode: "paper", tested: 0, board: [], fast }] })).fBots, t = words(html);
  assert.match(t, /Slow bots/); assert.match(t, /Slow trend .*BTC\/USD, 4-hour candles \+8\.1% 39 trades worst drop 10\.4%/); assert.ok(html.indexOf("Slow bots") < html.indexOf("Fast bots"));
  for (const r of lane("slow")) { assert.ok(r.years.length >= 6); for (const [, x] of r.years) assert.ok(html.includes(V.pct(x, 0)), `${r.symbol} ${x}`); }
  assert.ok(slow("SOLUSD").years.some(([, x]) => x < 0)); assert.match(t, /worst drop was 4\d%/); assert.match(t, /four trades in five/);
});

test("a tuned trial says it's on its way out, and the board says its ideas only practise", () => {
  const idea = { templateId: "breakout", symbol: "BTCUSD", timeframe: "1h", params: { a: 1 }, unseen: { returnPct: 5, trades: 40, maxDrawdownPct: 6, profitFactor: 1.3 }, unseenDays: 54, status: "practice" };
  const s = V.sections(state({ bots: [tuned("t1", "BTCUSD", 1010)], runs: [{ at: NOW - DAY, mode: "paper", tested: 72, heldUp: 1, checked: 0, passed: 0, board: [idea], fast: [] }] }));
  assert.match(words(s.fBots), /gives up its place as soon as a fixed rule needs it/); assert.match(words(s.fBoard), /Practice only/); assert.match(words(s.fBoard), /72 ideas tested 1 held up on unseen prices/); assert.doesNotMatch(words(s.fBoard), /checked by Vembit|passed both tests/);
  assert.match(words(s.fRules), /only practise/); assert.match(words(s.fRules), /Grid bots/); assert.doesNotMatch(words(s.fRules), /The best 6 new ones/);
});

test("the board has no column for Vembit's test and no labels once ideas only practise, but an older report still shows what Vembit said", () => {
  const idea = (o) => Object.assign({ templateId: "breakout", symbol: "BTCUSD", timeframe: "1h", params: { a: 1 }, unseen: { returnPct: 5, trades: 40, maxDrawdownPct: 6, profitFactor: 1.3 }, unseenDays: 54, status: "practice" }, o), vembit = { returnPct: 32, trades: 190, maxDrawdownPct: 12, profitFactor: 1.2 };
  const board = (o, bots = []) => V.sections(state({ bots, runs: [Object.assign({ at: NOW - DAY, mode: "paper", tested: 72, heldUp: 2, checked: 0, passed: 0, fast: [] }, o)] })).fBoard;
  const mine = idea({ templateId: "supertrend", timeframe: "15m", params: { period: 10, mult: 3 }, status: "trial", vembit }), now = board({ board: [mine, idea()] }, [tuned("t1", "BTCUSD", 1010)]);
  assert.doesNotMatch(now, /Vembit/); assert.deepEqual([...now.matchAll(/class="tag[^>]*>([^<]+)/g)].map((m) => m[1]), ["On trial"], "only what is running has a label"); assert.doesNotMatch(board({ board: [idea(), idea({ status: "tried", symbol: "SOLUSD" })] }), /class="tag|>Result</);
  const before = board({ checked: 1, passed: 1, board: [idea({ status: "passed", vembit }), idea({ status: "queued", symbol: "SOLUSD" })] }); assert.match(before, /Vembit's test/); assert.match(before, /\+32\.0%/); assert.match(before, /Practice only/); assert.doesNotMatch(before, /Not checked/);
});

test("when a bot has passed and only a full list keeps it waiting, the top of the tab says what to do", () => {
  const fast = ["BTCUSD", "ETHUSD", "SOLUSD"].map((symbol) => ({ templateId: "slow-trend", symbol, timeframe: "4h", status: "passed", why: "Vembit's bot list is full" })), many = Array.from({ length: 19 }, (_, i) => ({ id: "x" + i, name: "Old", status: "stopped" }));
  const head = (bots) => words(V.sections(state({ bots, runs: [{ at: NOW - DAY, mode: "paper", tested: 0, board: [], fast }] })).fHead);
  assert.match(head(many), /Slow trend on BTC\/USD and ETH\/USD passed and can't start, because Vembit's bot list is full\. Delete old bots at vembit\.com\/bots, and the next nightly run starts them\./);
  const done = Object.assign(tuned("t9", "BTCUSD", 990), { status: "stopped" }); assert.match(head([...many, done]), /Delete the finished bots listed under Paper trials at vembit\.com\/bots, and the next nightly run starts them\./);
  assert.match(head([...many, fixed(btc)]), /Slow trend on BTC\/USD passed and can't start/, "there's only room for one more beside it"); assert.doesNotMatch(head(many.slice(0, 5)), /can't start/);
});

test("a slow bot that passes goes live word for word, at its own size, and its paper bot makes way", async () => {
  const passed = fixed(btc, { startedAt: NOW - 95 * DAY, paper: { startCash: 1000, totals: { trades: 14 }, history: [{ pnl: 60 }, { pnl: -30 }] }, live: { equity: 1030 } }), api = fake([passed]);
  api.account = async () => ({ equity: 100 }); api.draft = async (d) => { api.calls.push(["draft", d]); return { id: "real", name: d.name, risk: d.risk }; };
  const { report } = await go(api, { act: true, live: true }), [[, d]] = did(api, "draft");
  assert.equal(d.name, "Factory LIVE · slow-trend · BTCUSD 4h"); assert.equal(d.templateId, "custom-rules"); assert.deepEqual(d.params, btc.params);
  assert.deepEqual(d.risk, { mode: "percent", amount: 20, leverage: 2, tpPct: 0, slPct: 8, maxOpen: 1, side: "both", dailyLossLimitUsd: 8, maxTradesPerDay: 6 });
  assert.deepEqual(did(api, "stop"), [["stop", passed.id, false]]); assert.deepEqual(did(api, "start")[0], ["start", "real", "live"]); assert.equal(report.wentLive.length, 1);
});

test("with real money on, the top of the tab gives the day the first bot that can pass gets judged, and doesn't count tuned trials", () => {
  const head = (bots) => words(V.sections(state({ bots, account: { equity: 100 }, money: { paperOnly: false } })).fHead), two = [tuned("a", "BTCUSD", 1020), tuned("b", "SOLUSD", 990)];
  assert.match(head([...two, fixed(gold)]), /3 bots on paper trial, none live yet The first can go live [^.]+ at the earliest, if it has made 40 trades and a profit by then\./);
  assert.match(head(two), /None of these can go live, because tuned ideas only practise now\./); assert.doesNotMatch(head(two) + head([...two, fixed(gold)]), /has done its time/);
  assert.match(head([...two, fixed(gold, { startedAt: NOW - 60 * DAY })]), /At least one has done its time\. The next nightly run decides on it\./);
});

test("with real money on, a tuned trial doesn't say what keeps it from going live, and the rules read properly", () => {
  const old = Array.from({ length: 19 }, (_, i) => ({ id: "x" + i, name: "Old", status: "stopped" })), tab = (bots) => { const s = V.sections(state({ bots: [...old, ...bots], account: { equity: 100 }, money: { paperOnly: false } })); return words(s.fHead + s.fBots + s.fRules); };
  const two = [tuned("a", "BTCUSD", 1020), tuned("b", "SOLUSD", 990)]; assert.doesNotMatch(tab(two), /As things stand/);
  assert.match(tab([...two, fixed(gold)]), /As things stand, it couldn't go live: Vembit's bot list is nearly full\./); assert.equal(tab([...two, fixed(gold)]).match(/As things stand/g).length, 1, "said once");
  assert.match(tab([fixed(btc), fixed(gold)]), /As things stand, neither could go live: Vembit's bot list is nearly full\./); assert.match(tab(two), /a slow bot at 2x with its stop 8% away, the others at 3x with theirs 5% away/);
});
