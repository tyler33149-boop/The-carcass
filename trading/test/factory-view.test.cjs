"use strict";
const test = require("node:test");
const assert = require("node:assert");
const F = require("../factory.js");
const V = require("../factory-view.js");
const R = F.RULES, DAY = 86400000, HOUR = 3600000, NOW = Date.UTC(2026, 11, 28, 15);
F.RULES.tunedBots = true; // these are about trials for tuned ideas, which are off by default now (slow.test.cjs tests that)
const TZ = "America/New_York", schedule = { time: "20:15", tz: TZ, since: NOW - 10 * DAY };

const bot = (o = {}) => Object.assign({ id: "p1", name: "Factory · psar-trend · BTCUSD 1h", templateId: "psar-trend", slug: "BTCUSD", timeframe: "1h", params: { a: 1 },
  status: "paper", mode: "paper", startedAt: NOW - 4.2 * DAY, paper: { cash: 1000, startCash: 1000, positions: [], totals: { trades: 0 } }, live: { equity: 1000, unrealised: 0, trades: 0 } }, o);
const live = (o = {}) => bot(Object.assign({ id: "l1", name: "Factory LIVE · psar-trend · BTCUSD 1h", status: "live", mode: "live", live: { realised: -0.5, unrealised: 0.1, trades: 3 } }, o));
const own = (o = {}) => Object.assign({ id: "o1", name: "My bot", slug: "BTCUSD", status: "live", mode: "live", live: {} }, o);
const trades = (pnls) => pnls.map((pnl, i) => ({ side: "long", openTime: NOW - (pnls.length - i) * 9 * HOUR, closeTime: NOW - (pnls.length - i) * 9 * HOUR + HOUR, pnl, gross: pnl + 0.1, reason: "sl" }));
const traded = (pnls, o = {}) => { const sum = pnls.reduce((a, b) => a + b, 0); return bot(Object.assign({ paper: { startCash: 1000, cash: 1000 + sum, totals: { trades: pnls.length } }, live: { equity: 1000 + sum, unrealised: 0, trades: pnls.length } }, o)); };
const stat = (returnPct, o = {}) => Object.assign({ returnPct, trades: 60, maxDrawdownPct: 7, profitFactor: 1.4 }, o);
const idea = (o = {}) => Object.assign({ templateId: "psar-trend", symbol: "BTCUSD", timeframe: "1h", params: { a: 1 }, unseen: stat(20), unseenDays: 54, nudgeWins: 1, score: 2, status: "trial", vembit: stat(15, { trades: 90 }) }, o);
const run = (o = {}) => Object.assign({ at: V.nextRun(NOW - DAY, schedule), mode: "live", tested: 72, heldUp: 1, checked: 1, passed: 1, skipped: [], started: [], wentLive: [], stopped: [], board: [idea()], log: ["Tuned and tested 72."], error: null }, o);
const state = (o = {}) => Object.assign({ now: NOW, account: { equity: 50 }, bots: [bot()], details: {}, detailError: null, readAt: NOW, error: null, runs: [run()], runsNote: "", schedule, money: { paperOnly: false } }, o);
const detail = (b, history) => ({ [b.id]: { bot: b, positions: [], history } });

// every section as plain words, after checking nothing broken leaked into it
function read(s) {
  const html = Object.values(V.sections(s)).join("\n");
  assert.doesNotMatch(html, /undefined|NaN|\[object|Infinity|couldn't be shown/);
  return html.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ");
}

test("before Vembit or the database answer, the tab says so", () => {
  const t = read(state({ bots: null, account: null, runs: null, runsNote: "Reading the nightly results…" }));
  assert.match(t, /Reading your factory bots/); assert.match(t, /Reading the nightly results/);
  assert.match(read(state({ bots: null, account: null, error: "Vembit isn't connected" })), /Can't read your Vembit bots right now Vembit isn't connected\./);
});

test("no factory bots and no runs yet", () => {
  const t = read(state({ bots: [own()], runs: [] }));
  assert.match(t, /No factory bots running/); assert.match(t, /No trials running/); assert.match(t, /No results yet/); assert.doesNotMatch(t, /Nightly log/);
});

test("a new trial shows its progress, how often to expect trades, and what blocks it", () => {
  const t = read(state({ bots: [bot(), own()] }));
  assert.match(t, /1 bot on paper trial, none live yet/);
  assert.match(t, /Days 4 of 14/); assert.match(t, /Trades 0 of 15/);
  assert.match(t, /It hasn't traded yet\. In Vembit's test it traded about once a day\./);
  assert.match(t, /it couldn't go live: one of your own bots is live on BTC\/USD\./);
  assert.equal(t.match(/one of your own bots is live on/g).length, 1, "said once, not on the card as well");
});

test("gold and the indexes close from Friday 17:00 to Sunday 18:00 in New York; coins never close", () => {
  const at = (month, d, h, min = 0) => Date.UTC(2026, month, d, h, min), opens = at(11, 27, 23);
  assert.equal(V.opensAt("XAUUSD", at(11, 25, 21, 59)), null); assert.equal(V.opensAt("XAUUSD", at(11, 25, 22)), opens);
  assert.equal(V.opensAt("NAS100", at(11, 27, 22, 59)), opens); assert.equal(V.opensAt("NAS100", opens), null);
  assert.equal(V.opensAt("BTCUSD", at(11, 26, 12)), null);
  assert.equal(V.opensAt("XAUUSD", at(6, 18, 12)), at(6, 19, 22), "an hour earlier by UTC in summer");
});

test("a trial says it's running or when its market opens, and that the far-off date is only for judging it", () => {
  const SAT = Date.UTC(2026, 11, 27, 3, 5), card = (slug, now) => read(state({ now, runs: [], bots: [bot({ slug, startedAt: now - HOUR })] }));
  const shut = card("XAUUSD", SAT), coin = card("BTCUSD", SAT);
  assert.match(shut, /Market closed/); assert.match(shut, /Gold is closed for the weekend\. The bot looks for trades once it opens, \w+ at [^.]+\./);
  assert.match(coin, /Running/); assert.match(card("XAUUSD", NOW), /Running/); for (const t of [coin, card("XAUUSD", NOW)]) assert.doesNotMatch(t, /Market closed|for the weekend/);
  assert.match(coin, /It keeps trading all along\. Its results get judged on \w+, Jan \d+ at the earliest\./); assert.doesNotMatch(coin, /Earliest decision/);
  assert.match(read(state({ bots: [bot({ startedAt: NOW - 13.9 * DAY })] })), /Its results get judged (today|tomorrow) at [^.]+ at the earliest\./);
});

test("a reason that only holds for one of the trials sits on that card", () => {
  const V1 = V.sections(state({ bots: [bot(), bot({ id: "p2", slug: "SOLUSD" }), own()] }));
  assert.doesNotMatch(V1.fHead, /one of your own bots/); assert.match(V1.fBots, /one of your own bots/);
});

test("a trial is judged by the factory's own rules", () => {
  const good = traded([30, -10, 12]), bad = traded([5, -10, 4]);
  assert.match(read(state({ bots: [good], details: detail(good, trades([30, -10, 12])) })), /Passing so far \+3\.20%.*Won \$ ?4\.20 for each \$1/);
  assert.match(read(state({ bots: [bad], details: detail(bad, trades([5, -10, 4])) })), /Not passing so far -0\.10%.*Won \$ ?0\.90/);
  const clean = traded([5]);
  assert.match(read(state({ bots: [clean], details: detail(clean, trades([5])) })), /No losing trades yet/);
  // without the trade list there's nothing to judge on, so no verdict is shown
  const t = read(state({ bots: [good], detailError: "That needs your OK." }));
  assert.match(t, /On trial \+3\.20%/); assert.match(t, /Couldn't read every bot's trade list: That needs your OK\./);
  // Vembit may keep a paper bot's trades inside the bot instead of beside it
  const inside = Object.assign({}, good, { paper: Object.assign({}, good.paper, { history: trades([30, -10, 12]) }) });
  assert.match(read(state({ bots: [good], details: { p1: { bot: inside, positions: [], history: [] } } })), /3 closed trades/);
});

// An open trade the way Vembit lists it for a bot. What it's up or down is only there when the bot is read by itself.
const held = (o) => Object.assign({ id: "t1", slug: "BTCUSD", side: "short", margin: 200, leverage: 3, entry: 50000, openTime: NOW - 40 * 60000, sl: 52500, fee: 0.12, halfSpread: 0 }, o);
const holds = (p, o) => bot(Object.assign({ paper: { cash: 799.88, startCash: 1000, positions: [p], totals: { trades: 0 } } }, o)), looked = (b, p) => ({ bots: [b], details: { [b.id]: { bot: b, positions: [p], history: [] } } });

test("a bot in a trade says which way, from where, and what that would come to after fees", () => {
  const said = (o) => read(state(looked(holds(held()), held(o)))).match(/In a trade now[^.]*(\.\d[^.]*)*\./)[0];
  assert.match(said({ upnl: -1.37 }), /^In a trade now: short from 50,000\.00, since today at [^,]+, down \$1\.61 after fees\.$/, "the fee it paid, and the same again to get out");
  assert.match(said({ upnl: 3 }), /, up \$2\.76 after fees\.$/); assert.match(said({ upnl: 3, halfSpread: 0.1, fee: 0 }), /, up \$3\.00 after fees\.$/, "a gap between the prices is in Vembit's figure already");
  assert.match(said({ unrealisedPnl: 3, lockedFeeRate: 0.0005 }), /, up \$2\.58 after fees\.$/, "a real one goes by another name"); assert.match(said({}), /^In a trade now: short from 50,000\.00, since today at [^,]+\.$/);
  assert.match(read(state({ bots: [holds(held())] })), /In a trade now: short from 50,000\.00, since today at [^,]+\. /, "the list alone doesn't say");
});

test("a bot in a trade links to its market in the price window, and one that's waiting doesn't", () => {
  const links = (o) => [...Object.values(V.sections(state(o))).join("").matchAll(/<a [^>]*class="beside"[^>]*>/g)].map((m) => m[0]), prices = (slug) => `https://prices.example/#${slug}"~1`;
  const [a, ...more] = links(Object.assign({ prices }, looked(holds(held({ slug: "XAUUSD" }), { slug: "XAUUSD" }), held()))); assert.equal(more.length, 0);
  assert.match(a, /href="https:\/\/prices\.example\/#XAUUSD&quot;~1"/); assert.match(a, /target="_blank" rel="noopener"/);
  assert.match(read(state(Object.assign({ prices }, looked(holds(held()), held())))), /Watch it live/);
  const on = live({ live: { realised: 0, unrealised: 0, trades: 1, openCount: 1 } }); assert.equal(links({ prices, bots: [on] }).length, 1, "one on real money too");
  assert.deepEqual(links({ prices }), []); assert.deepEqual(links(looked(holds(held()), held())), [], "no address, no link"); assert.deepEqual(links(Object.assign({ prices: () => "" }, looked(holds(held()), held()))), []);
});

test("a trial past its two weeks says what it is waiting for", () => {
  const few = traded([5, 5], { startedAt: NOW - 16 * DAY });
  assert.match(read(state({ bots: [few] })), /needs 14.*It needs 13 more trades\./);
  const done = traded(Array(16).fill(2), { startedAt: NOW - 16 * DAY });
  assert.match(read(state({ bots: [done] })), /The next nightly run decides on this one/);
});

test("the balance line starts at the start and ends at the balance now", () => {
  const all = V.curve(trades([10, -4]), 1000, 1006, NOW, 1009, NOW - DAY);
  assert.deepEqual(all.map((p) => Math.round(p[1])), [1000, 1010, 1006, 1009]); assert.equal(all[0][0], NOW - DAY);
  // only the latest trades kept: the line starts from what the balance was then
  assert.deepEqual(V.curve(trades([-4]), 1000, 1006, NOW, 1006, NOW - DAY).map((p) => Math.round(p[1])), [1010, 1006, 1006]);
});

test("a live bot shows its result and how close it is to the loss limit", () => {
  const t = read(state({ bots: [live(), bot({ id: "p2", slug: "SOLUSD" })] }));
  assert.match(t, /Parabolic SAR is trading real money/); assert.match(t, /-\$0\.40 after fees, over 3 trades/); assert.match(t, /Loss limit \$0\.40 of \$5\.00/);
});

test("on paper only, the tab says so and never talks of going live", () => {
  for (const money of [null, {}, { paperOnly: true, at: NOW }]) { // until the owner has said otherwise, it's paper
    const t = read(state({ money, bots: [bot(), own()] }));
    assert.match(t, /1 bot running on pretend money It trades whenever its market is open\. A bot that passes its trial stays on pretend money until you ask Claude for real money\./);
    assert.match(t, /The first can pass \w+, Jan \d+ at [^.]+ at the earliest, with 15 trades and a profit\./);
    assert.match(t, /How a bot passes its trial/); assert.match(t, /Off for now, because you asked for paper only/);
    assert.doesNotMatch(t, /go live|goes live|none live yet|earns real money|One bot at a time/i);
  }
});

test("on paper only, the total is what the trials made or lost on paper", () => {
  const two = [traded([30, -10, 12]), traded([5, -10, 4], { id: "p2", slug: "SOLUSD" })], t = (paperOnly) => read(state({ money: { paperOnly }, bots: two }));
  assert.match(t(true), /\+\$31\.00 made or lost on paper/); assert.doesNotMatch(t(true), /made or lost with real money/); assert.match(t(false), /\$0\.00 made or lost with real money/);
});

test("on paper only, a bot that has passed stays on pretend money", () => {
  const pnls = Array.from({ length: 16 }, (_, i) => (i % 4 ? 3 : -2)), b = traded(pnls, { startedAt: NOW - 16 * DAY }), s = { bots: [b], details: detail(b, trades(pnls)) };
  assert.match(read(state(Object.assign({ money: { paperOnly: true } }, s))), /It has passed, and stays on pretend money for now\./);
  assert.match(read(state(s)), /The next nightly run decides on this one/);
});

test("on paper only, a factory bot that uses real money anyway is pointed out", () => {
  const t = read(state({ money: { paperOnly: true }, bots: [live(), bot({ id: "p2", slug: "SOLUSD" })] }));
  assert.match(t, /Parabolic SAR is trading real money/); assert.match(t, /You asked for everything to run on paper, and this bot doesn't\. Stop it at vembit\.com\/bots\./);
});

test("with an empty account the tab says the balance is too small, and doesn't blame the factory", () => {
  const broke = { account: { equity: 0 } }, over = live({ id: "old", status: "stopped", live: { realised: -0.1, trades: 4 } });
  const t = read(state(Object.assign({ bots: [bot(), over] }, broke))); assert.doesNotMatch(t, /stopped using real money/); assert.match(t, /it couldn't go live: the balance is too small for a 20% trade\./);
  const on = read(state(Object.assign({ bots: [live()] }, broke))); assert.match(on, /Your balance is too small for its next trade\. It needs \$25\.00 or more\./); assert.match(on, /Loss limit \$0\.40 of \$3\.00/);
  assert.doesNotMatch(read(state({ account: { equity: 25 }, bots: [live()] })), /too small/); assert.match(t, /Both limits count from at least \$30\.00\./);
});

test("past the total loss limit the tab says real money is off", () => {
  assert.match(read(state({ bots: [live({ status: "paused", live: { realised: -20, trades: 9 } }), bot()] })), /The factory has stopped using real money/);
});

test("finished bots say why they stopped", () => {
  const t = read(state({ bots: [bot({ id: "a", status: "paused", pausedReason: "Paused by you" }), bot({ id: "b", status: "paused" }), bot({ id: "c", status: "draft", mode: undefined })], runs: [run({ stopped: [{ id: "b", why: "-10.5% over 9 trades in 6 days" }] })] }));
  assert.match(t, /3 finished bots/); assert.match(t, /Paused by you/); assert.match(t, /-10\.5% over 9 trades in 6 days/); assert.match(t, /Never started/);
});

test("the leaderboard puts passes first, then the weaker of the two results", () => {
  const names = (list, bots = []) => [...V.sections(state({ bots, runs: [run({ board: list })] })).fBoard.matchAll(/class="who"[^>]*><b>([^<]+)/g)].map((m) => m[1]);
  assert.deepEqual(names([idea({ templateId: "supertrend", status: "failed", unseen: stat(40), vembit: stat(9) }), idea({ templateId: "rsi-reversal", status: "queued", vembit: undefined, unseen: stat(50) }),
    idea({ templateId: "breakout", status: "failed", unseen: stat(12), vembit: stat(11) }), idea({ status: "passed", unseen: stat(4), vembit: stat(6) })]),
  ["Parabolic SAR", "Channel Breakout", "Supertrend Flip", "RSI Reversal"]);
});

test("the leaderboard follows what is running now, not just what the run said", () => {
  const status = (st, b) => V.sections(state({ bots: b, runs: [run({ board: [idea({ status: st })] })] })).fBoard.match(/class="tag[^>]*>([^<]+)/)[1];
  assert.equal(status("trial", [bot()]), "On trial"); assert.equal(status("trial", [bot({ status: "paused" })]), "Tried before");
  assert.equal(status("trial", [live()]), "Live"); assert.equal(status("passed", [own()]), "Passed");
});

test("a test run is labelled as one and stays out of the nightly log", () => {
  const V1 = V.sections(state({ runs: [run({ mode: "dry", at: NOW - HOUR, board: [idea({ status: "passed", templateId: "breakout" })] }), run()] }));
  assert.match(V1.fBoard, /Test run today/); assert.match(V1.fBoard, /Test run, so not started/);
  assert.equal(V1.fNights.match(/<details/g).length, 1);
});

test("runs that failed, skipped a market or found nothing are said plainly", () => {
  const t = read(state({ runs: [run({ error: "Vembit said no", skipped: [{ symbol: "SPX500", timeframe: "15m" }, { symbol: "SPX500", timeframe: "1h" }], board: [], heldUp: 0, checked: 0, passed: 0 })] }));
  assert.match(t, /The last run stopped early: Vembit said no\./); assert.match(t, /S&P 500 had to be skipped/); assert.match(t, /Nothing held up this time/);
  assert.match(read(state({ runs: [run({ skipped: [{ symbol: "SPX500", timeframe: "15m" }] })] })), /S&P 500 on 15-minute candles had to be skipped/, "only what was skipped");
});

test("a night that never reported is flagged, but not a late one or one before the schedule began", () => {
  const due = V.nextRun(NOW - DAY, schedule), at = (now, runs, since = 0) => V.missedRun({ now, runs, schedule: Object.assign({}, schedule, { since }) });
  assert.equal(at(due + 3 * HOUR, []), due);
  assert.equal(at(due + 3 * HOUR, [run({ at: due + 60000 })]), null);
  assert.equal(at(due + 3 * HOUR, [run({ at: due + 60000, mode: "dry" })]), due, "a test run isn't the nightly run");
  assert.equal(at(due + 30 * 60000, []), null); assert.equal(at(due + 3 * HOUR, [], due + 1), null); assert.equal(at(due + 3 * HOUR, null), null);
});

test("the next run lands on the right hour in winter, in summer and across the clock change", () => {
  const next = (...d) => new Date(V.nextRun(Date.UTC(...d), schedule)).toISOString().slice(0, 16);
  assert.equal(next(2027, 0, 6, 12), "2027-01-07T01:15"); assert.equal(next(2027, 6, 6, 12), "2027-07-07T00:15");
  assert.equal(next(2027, 2, 14, 3), "2027-03-15T00:15"); assert.equal(next(2027, 0, 7, 1, 15), "2027-01-08T01:15");
  assert.equal(V.nextRun(NOW, null), null); assert.equal(V.nextRun(NOW, { time: "20:15", tz: "Not/AZone" }), null);
});

test("text from Vembit or the database can't inject markup", () => {
  const evil = '<img src=x onerror="alert(1)">';
  const html = Object.values(V.sections(state({ error: evil, detailError: evil, bots: [bot({ id: evil, templateId: evil, slug: evil, timeframe: evil }), bot({ id: "z", status: "paused", pausedReason: evil })],
    runs: [run({ log: [evil], error: evil, board: [idea({ templateId: evil, symbol: evil, timeframe: evil, status: evil, why: evil, params: { [evil]: evil } })] })] }))).join("");
  assert.doesNotMatch(html, /<img/); assert.match(html, /&lt;img/);
});

test("one broken record doesn't blank the rest of the tab", () => {
  const V1 = V.sections(state({ runs: [run({ board: [{ status: "failed" }] })] }));
  assert.match(V1.fBoard, /This part couldn't be shown/); assert.match(V1.fHead, /on paper trial/); assert.match(V1.fNights, /Nightly log/);
});

test("the rules on the page come from the factory's rules", () => {
  const t = V.sections(state()).fRules.replace(/<[^>]+>/g, " ");
  for (const x of [`${R.paperDays} days`, `${R.paperTrades} trades`, `${R.pct}% of your balance`, `${R.leverage}x`, `lost ${R.liveMaxLossPct}%`, `lose ${R.factoryMaxLossPct}%`]) assert.ok(t.includes(x), x);
});

test("nothing on the page paints a background on the leaderboard table", () => {
  const css = require("node:fs").readFileSync(require("node:path").join(__dirname, "../index.html"), "utf8").match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.ok(!/(^|[}\s,])\.lb\{[^}]*background/.test(css));
});

test("a Canadian phone writes p.m. with dots, and no sentence ends with two", () => {
  const was = Date.prototype.toLocaleTimeString; Date.prototype.toLocaleTimeString = () => "10:11 p.m.";
  try {
    for (const at of [NOW - HOUR / 2, NOW - 9 * HOUR]) assert.doesNotMatch(read(state({ watch: { at, live: 0, paper: 1, events: [], practice: [] } })), /\.\./);
    assert.doesNotMatch(read(state({ bots: [], runs: [], error: "Vembit didn't answer" })), /\.\./);
  } finally { Date.prototype.toLocaleTimeString = was; }
});
