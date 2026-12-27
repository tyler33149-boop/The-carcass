// The Trading Desk with Haul inside it and the real-time price window beside it: what goes to each of them, what comes back, and all three
// at once in a browser. What the window makes of the link is tested in haul/prices/test, and what Haul does with what it's handed in
// haul/test/join.test.cjs.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Together = require("../together.js");
const Link = require("../link.js");
const Ladder = require("../ladder.js");
const Desk = require("../desk.js");
const Fast = require("../fast.js");
const Real = require("../../haul/real.js");
const path = require("node:path");
const { on, phone, account, onAlready, dollars, START, Q, T } = require("../../haul/test/phone.cjs");
const Prices = require("../../haul/prices/test/window.cjs");

const HAUL = "a1B2c3D4e5F6g7H8j9K0mn", DESK = "z9Y8x7W6v5U4t3S2r1Q0po", PRICES = "https://prices.example", NOW = Date.UTC(2026, 11, 28, 15), MIN = 60000;
const near = (a, b, by, why) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}${why ? ": " + why : ""}`);

// ---- bots the way Vembit lists them
const pos = (o) => Object.assign({ id: "t1", slug: "BTCUSD", side: "short", margin: 200, leverage: 3, entry: 50000, openTime: NOW - 40 * MIN, sl: 52500, fee: 0.12, halfSpread: 0 }, o);
const bot = (o) => Object.assign({ id: "b1", name: "Factory · trend-ema · BTCUSD 15m", templateId: "trend-ema", slug: "BTCUSD", timeframe: "15m", params: {}, status: "paper", mode: "paper", startedAt: NOW - 2 * 864e5, risk: { leverage: 3 },
  live: { mode: "paper", openCount: 1, realised: 0, unrealised: 0, trades: 0, equity: 1000, startCash: 1000 }, paper: { cash: 799.88, startCash: 1000, positions: [pos()], history: [], totals: { trades: 0 } } }, o);
const RIDER = Fast.RECIPES.find((r) => r.symbol === "XAUUSD"), gold = (o) => bot(Object.assign({ id: "b2", name: "Factory · run-rider · XAUUSD 5m", templateId: "custom-rules", slug: "XAUUSD", timeframe: "5m", params: RIDER.params,
  paper: { cash: 800, startCash: 1000, positions: [pos({ id: "t2", slug: "XAUUSD", side: "long", entry: 4000, sl: 3980, tp: 4100, fee: 0, halfSpread: 0.1 })] } }, o));
const state = (o) => Object.assign({ prices: PRICES, desk: DESK, sym: "ETHUSD", at: NOW, bots: [bot()], details: {}, mine: [] }, o);
const sent = (o) => { const [page, rest] = Together.address(state(o)).split("#"); assert.equal(page, PRICES + "/"); return Link.open(rest); };

test("each running bot's open trade goes over under the bot's own name, and is worth what Vembit would say", () => {
  const d = sent({ bots: [bot(), gold()] }); assert.deepEqual([d.sym, d.desk, d.real, d.id, d.at], ["ETHUSD", true, false, DESK, NOW]);
  assert.deepEqual(d.trades.map((t) => [t.g, t.who, t.sym, t.side, t.lev, t.stake, t.entry, t.sl, t.tp, t.real]), [[0, "EMA Trend Cross", "BTCUSD", -1, 3, 200, 50000, 52500, 0, false], [1, "Run rider", "XAUUSD", 1, 3, 200, 4000, 3980, 4100, false]]);
  near(Link.worth(d.trades[0], 49000), 12 - 0.24, 1e-6, "600 dollars of it moved 2%, less the fee both ways"); near(Link.worth(d.trades[1], 4010), 600 * (9.9 / 4000), 1e-6, "the gap is paid once more on the way out");
});

test("a bot that isn't running has nothing to show, whatever its last record says", () => {
  assert.deepEqual(sent({ bots: [bot({ status: "paused" }), bot({ status: "draft" }), gold({ status: "stopped" })] }).trades, []);
  for (const b of [bot({ paper: undefined }), bot({ paper: { positions: null } }), bot({ paper: { positions: [] } })]) assert.deepEqual(sent({ bots: [b] }).trades, []);
});

test("a bot on real money says so, from what Vembit said about that bot, and only while it says a trade is open", () => {
  const p = { id: "r1", symbol: "SOLUSD", slug: "SOLUSD", side: "long", margin: 5, leverage: 10, entry: 60, liq: 54.5, fee: 0.01, lockedFeeRate: 0.0002, halfSpread: 0, unrealisedPnl: 0 };
  const real = (n) => bot({ id: "b3", templateId: "supertrend", slug: "SOLUSD", status: "live", mode: "live", live: { openCount: n, realised: 0, unrealised: 0, trades: 2 }, paper: undefined }), details = { b3: { bot: {}, positions: [p] } };
  const [t] = sent({ bots: [real(1)], details }).trades; assert.deepEqual([t.who, t.real, t.side, t.sl, t.gone], ["Supertrend Flip", true, 1, 0, 54.5], "with no stop it says where it's wiped out");
  near(t.cost, Real.cost(p).left, 1e-6, "the same sum as Haul's"); assert.deepEqual(sent({ bots: [real(0)], details }).trades, []); assert.deepEqual(sent({ bots: [real(1)] }).trades, []);
});

test("your own trade on the Trade tab goes first, and is worth there what it's worth here", () => {
  for (const [symbol, side, price] of [["BTCUSD", 1, 50000], ["XRPUSD", -1, 0.8], ["XAUUSD", 1, 4000]]) {
    const own = Object.assign(Ladder.open({ market: Ladder.market(symbol), side, price, stake: 100, lever: 10, free: 1000, now: NOW }), { id: "mine" }), d = sent({ sym: symbol, mine: [own] }), [t] = d.trades;
    assert.deepEqual([d.trades.length, t.who, t.sym, t.side, t.stake, t.lev, t.real], [2, "me", symbol, side, 100, 10, false]);
    for (const x of [0.99, 1, 1.004, 1.03]) near(Link.worth(t, price * x), Ladder.worth(own, price * x).pnl, 0.002, `${symbol} at ${x}`);
    assert.equal(Link.met(t, own.stop * (1 - side * 0.0001)), "stop");
  }
});

test("until the bots have been read only the market goes, and with no address for the window there's no link", () => {
  assert.equal(Together.address(state({ at: 0 })), PRICES + "/#ETHUSD"); assert.equal(Together.address(state({ prices: PRICES + "///", at: 0 })), PRICES + "/#ETHUSD");
  for (const prices of ["", undefined, "http://prices.example", "javascript:alert(1)"]) assert.equal(Together.address(state({ prices })), "");
});

test("whatever kind of bot it is, its name comes through", () => {
  const kinds = [...Object.keys(Desk.AGENTS), ...Object.keys(Fast.KINDS), "custom-rules"]; assert.ok(kinds.length > 18);
  for (const templateId of kinds) { const [t] = sent({ bots: [bot({ templateId })] }).trades; assert.equal(t.who, Desk.AGENTS[templateId].name.replace(/[^A-Za-z ]/g, ""), templateId); }
  assert.equal(sent({ bots: [bot({ templateId: "something-new-9" })] }).trades[0].who, "somethingnew");
});

// ---------------------------------------------------------------- in a browser. Each page is the real one, and what's around them is made up
// (stand.js here, stub.js and vembit.js in haul/test).
const BEHIND = { haul: HAUL, prices: PRICES, desk: DESK }, SMALL = { width: 360, height: 740 }, YES = "live", NO = { status: "fallback", reason: "unsupported", cause: "shell" };
// cfg: { now, bots, docs, embed, stored: Haul's account, kicks, base, vembit, at: the addresses }. both: Haul is open on its own as well, in the same tab.
async function desk(cfg = {}, { size, hash = "", scheme = "light", both } = {}) {
  const { ctx, page, base } = await phone(size, { colorScheme: scheme }), wrong = [], now = cfg.now || START * Q + 5000, to = cfg.at || BEHIND; page.on("pageerror", (e) => wrong.push(String(e)));
  for (const f of ["**/apps-url.js", "**/prices-url.js"]) await page.route(f, (r) => r.fulfill({ contentType: "text/javascript", body: `window.HAUL = ${JSON.stringify(to.haul)}; window.PRICES = ${JSON.stringify(to.prices)}; window.DESK = ${JSON.stringify(to.desk)};` }));
  if (both) await page.route("**/both", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><title>Two at once</title><body style="margin:0"><iframe src="${base}/trading/index.html${hash}" style="width:390px;height:800px"></iframe><iframe src="${base}/index.html" style="width:390px;height:800px"></iframe>` }));
  await page.addInitScript((c) => {
    const at = location.pathname, inside = window.frameElement, up = window.parent !== window && window.parent.__now ? { now: window.parent.__now() } : {}; // one that's opened later starts at the time it is by then
    window.__cfg = Object.assign({}, c.all, up, at === "/trading/index.html" ? c.desk : at === "/index.html" ? { inside: (inside && inside.__given) || undefined } : {});
  }, { all: { now, list: T.ALL, stored: cfg.stored || account(now), kicks: cfg.kicks, base: cfg.base, vembit: cfg.vembit, share: !!both }, desk: { desk: true, vembit: undefined, bots: cfg.bots, docs: cfg.docs, embed: cfg.embed, haulAt: `${base}/index.html` } });
  for (const f of ["../../haul/test/vembit.js", "../../haul/test/stub.js", "stand.js"]) await page.addInitScript({ path: path.join(__dirname, f) });
  await page.goto(both ? `${base}/both` : `${base}/trading/index.html${hash}`);
  const p = { page, base, run: (ms) => page.evaluate((x) => window.__all(x), ms), v: (f, a) => page.evaluate(f, a), now: () => page.evaluate(() => window.__now()) };
  const frames = (at) => page.frames().filter((f) => new URL(f.url()).pathname === at);
  p.desk = () => frames("/trading/index.html")[0]; p.hauls = () => frames("/index.html"); p.haul = () => p.hauls().find((f) => new URL(f.parentFrame() ? f.parentFrame().url() : "http://x/").pathname === "/trading/index.html");
  p.tabs = () => p.desk().locator(".tabs a").evaluateAll((l) => l.filter((a) => a.checkVisibility()).map((a) => a.textContent.trim())); p.tab = async (name, ms = 300) => { await p.desk().locator(".tabs a", { hasText: new RegExp(`^${name}$`) }).click(); await p.run(ms); };
  p.link = async () => (await p.desk().locator("#toPrices").evaluate((e) => e.href)).split("#")[1]; p.sent = async () => Link.open(await p.link()); p.to = async (hash, ms = 300) => { await p.desk().evaluate((h) => { location.hash = h; }, hash); await p.run(ms); };
  p.shown = () => p.desk().evaluate(() => [document.body.dataset.view, location.hash, (document.querySelector(".tabs a[aria-current]") || {}).textContent]); p.passed = () => p.desk().evaluate(() => (window.__calls_in || []).map((c) => c.input));
  p.done = async () => { for (const f of page.frames()) wrong.push(...((await f.evaluate(() => window.__errors || [])))); assert.deepEqual([...new Set(wrong)].slice(0, 3), []); await ctx.close(); };
  return p;
}
// What's on Haul's ticket.
const ticket = async (h) => ({ sym: await h.locator("#sym").inputValue(), open: await h.locator("#ticket").isVisible(), side: (await h.locator("#sideB").isChecked()) ? 1 : -1, amt: dollars(await h.locator("#amt").inputValue()), lev: await h.locator("#levN").inputValue(), stop: dollars(await h.locator("#iS").inputValue()) });
const placed = (h) => h.evaluate(() => { const s = window.__stored(); return s.open.length + s.done.length; }), page = (id) => "https://claude.ai/artifact/" + id, FILL = "fill-ethusd-short-20-25-101d5", FILLED = { sym: "ETHUSD", open: true, side: -1, amt: 16.84, lev: "25x", stop: 101.5 };

test.describe("Haul inside the Trading Desk", { concurrency: 4 }, () => {
  test("it has a tab of its own: it starts when you first go there, fills the screen under the tabs, and carries on while you're on another", on, async () => {
    const p = await desk(); await p.run(3000); assert.deepEqual(await p.tabs(), ["Trade", "Haul", "Prices", "Play", "City", "Groups", "Desk", "Factory"]); assert.equal(p.haul(), undefined, "not before you ask for it"); assert.deepEqual(await p.passed(), []);
    await p.tab("Haul", 12000); const h = p.haul(); assert.match(await h.locator("#cash").innerText(), /84\.20/); assert.deepEqual(await p.passed(), [{ slug: page(HAUL), input: { from: "desk" } }]); assert.deepEqual(await p.shown(), ["haul", "#haul", "Haul"]);
    const at = await p.v(() => { const b = document.getElementById("haulBox").getBoundingClientRect(), n = document.querySelector(".tabs").getBoundingClientRect(); return [n.top, b.top - n.bottom, innerHeight - b.bottom, b.left, innerWidth - b.right, document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth]; }); assert.ok(at.every((x) => Math.abs(x) <= 1), String(at));
    assert.equal(await h.locator("#dkL").isVisible(), false, "no way to the page it's already in"); await h.evaluate(() => { window.__same = 1; }); const was = await h.evaluate(() => window.__calls.length);
    await p.tab("Factory", 40000); assert.ok((await h.evaluate(() => window.__calls.length)) > was, "it keeps up with the market"); await p.tab("Haul"); assert.equal(await p.haul().evaluate(() => window.__same), 1, "it's the same one, where you left it"); assert.equal(p.hauls().length, 1); await p.done();
  });

  test("a trade sized up in the price window opens that tab with the ticket filled in, once, and nothing goes in until you place it", on, async () => {
    const p = await desk({}, { hash: "#" + FILL }); await p.run(14000); const h = p.haul(); assert.deepEqual(await p.shown(), ["haul", "#haul", "Haul"]); assert.deepEqual(await ticket(h), FILLED); assert.match(await h.locator("#toast").textContent(), /Your Ethereum trade from the price window.*Check it, then place it/);
    await h.locator("#amt").fill("5"); await h.locator("#amt").blur(); await p.tab("Trade", 2000); await p.tab("Haul", 2000); assert.equal((await ticket(h)).amt, 5, "what you changed stays changed");
    await p.tab("Trade", 1000); await p.to("fill-dogeusd-long-10-4-97", 4000); assert.deepEqual(await p.shown(), ["haul", "#haul", "Haul"]); assert.deepEqual(await ticket(h), { sym: "DOGEUSD", open: true, side: 1, amt: 8.42, lev: "4x", stop: 97 }); assert.equal(p.hauls().length, 1);
    await p.to("coin-xrpusd", 4000); assert.equal((await ticket(h)).sym, "XRPUSD"); assert.equal(await placed(h), 0); await p.done();
  });

  test("a trade that comes while Haul is still starting isn't lost", on, async () => {
    for (const ms of [20, 70, 400]) { const p = await desk(); await p.run(2000); await p.tab("Haul", ms); await p.to(FILL, 14000); assert.deepEqual(await ticket(p.haul()), FILLED, `${ms} ms in`); assert.equal(p.hauls().length, 1); await p.done(); }
  });

  test("where Haul can't run inside a page there's a link to it instead, and it takes the trade along", on, async () => {
    for (const embed of [NO, null]) {
      const p = await desk({ embed }, { hash: "#" + FILL, size: SMALL }); await p.run(3000); const d = p.desk(), go = d.locator("#haulGo"); assert.equal(p.haul(), undefined); assert.equal(await go.getAttribute("href"), `${page(HAUL)}#${FILL}`);
      assert.deepEqual([await go.innerText(), await go.getAttribute("target"), await go.getAttribute("rel")], ["Open Haul", "_blank", "noopener"]); assert.match(await d.locator("#haulBox").innerText(), /Haul can't run inside this page here, so it opens on its own\. The trade you sized up goes with it\./); assert.equal(await d.locator("#haulTry").isVisible(), false);
      await d.evaluate(() => document.getElementById("haulGo").addEventListener("click", (e) => e.preventDefault())); await go.click(); await p.run(2000); assert.equal(await go.getAttribute("href"), page(HAUL), "only the once"); assert.doesNotMatch(await d.locator("#haulBox").innerText(), /sized up/); await p.done();
    }
  });

  test("if Haul doesn't answer you can try again, and the trade you brought is still the one that's filled in", on, async () => {
    const p = await desk({ embed: [{ status: "fallback", reason: "unsupported", cause: "no_answer" }, { status: "fallback", reason: "failed" }, YES] }, { hash: "#" + FILL }), d = p.desk(); await p.run(3000);
    for (let i = 0; i < 2; i++) { assert.match(await d.locator("#haulBox").innerText(), /Haul didn't load\. Check your connection, then try again or open it on its own\./); await p.run(80000); await d.locator("#haulTry").click(); await p.run(3000); }
    await p.run(12000); assert.deepEqual(await ticket(p.haul()), FILLED, "even though it took a while"); await p.done();
  });

  test("without their addresses neither one is on the tab bar, and a link made for them opens the page as usual", on, async () => {
    const p = await desk({ at: { haul: "", prices: "", desk: "" } }, { hash: "#" + FILL }); await p.run(1500); assert.deepEqual(await p.tabs(), ["Trade", "Play", "City", "Groups", "Desk", "Factory"]); assert.equal((await p.shown())[0], "trade"); await p.to("haul"); assert.equal((await p.shown())[0], "trade"); assert.deepEqual(await p.passed(), []); await p.done();
  });

  test("the tab you're on is always in view on the bar, however narrow the phone", on, async () => {
    const p = await desk({}, { size: { width: 320, height: 640 }, hash: "#factory" }); await p.run(1000); const seen = () => p.v(() => { const a = document.querySelector(".tabs a[aria-current]").getBoundingClientRect(); return a.left >= 0 && a.right <= innerWidth; });
    for (const t of ["", "Trade", "City", "Desk", "Haul"]) { if (t) await p.tab(t); assert.ok(await seen(), t || "Factory, straight from its address"); } await p.done();
  });
});

const short = bot({ paper: { cash: 799.88, startCash: 1000, positions: [pos({ entry: 101, sl: 106, openTime: START * Q - 40 * MIN })], history: [], totals: { trades: 0 } } }); // a bot in a trade at this market's prices
test.describe("The Trading Desk to the price window", { concurrency: 4 }, () => {
  test("Prices opens beside the page on the Trade tab's market, with your bots' trades and your own, and keeps up with them", on, async () => {
    const p = await desk({ bots: [short, gold()] }); assert.equal(await p.link(), "BTCUSD", "before anything's been read"); await p.run(6000); const a = p.desk().locator("#toPrices"), who = async () => (await p.sent()).trades.map((t) => [t.who, t.sym]), BOTS = [["EMA Trend Cross", "BTCUSD"], ["Run rider", "XAUUSD"]];
    assert.deepEqual([await a.getAttribute("target"), await a.getAttribute("rel"), await a.getAttribute("aria-label")], ["_blank", "noopener", "Prices, opens beside this page"]); assert.deepEqual(await who(), BOTS); assert.equal((await p.sent()).id, DESK);
    await p.desk().locator("#tPick label", { hasText: "SOL" }).click(); await p.run(4000); assert.equal((await p.sent()).sym, "SOLUSD"); await p.desk().locator("#tLong").click(); await p.run(4000); assert.deepEqual(await who(), [["me", "SOLUSD"], ...BOTS]);
    await p.desk().locator("#tClose").click(); await p.run(4000); assert.deepEqual(await who(), BOTS);
    await p.tab("Groups"); const [w] = await Promise.all([p.page.context().waitForEvent("page"), a.click()]); await w.close(); await p.run(500); assert.deepEqual(await p.shown(), ["groups", "#groups", "Groups"], "this page stays where it is"); await p.done();
  });

  test("the bots are read again every few minutes on any tab, so a trade that's over doesn't go along", on, async () => {
    const p = await desk({ bots: [short] }), reads = () => p.desk().evaluate(() => window.__calls.filter((c) => c.tool === "list_bots").length); await p.run(5000); assert.equal(await reads(), 1); assert.equal((await p.sent()).trades.length, 1);
    await p.v(() => { window.__bots[0].paper.positions = []; }); for (const t of ["Groups", "Desk", "Trade"]) await p.tab(t, 1000); assert.equal(await reads(), 1, "not each time you change tabs"); await p.run(5 * MIN); const d = await p.sent(); assert.deepEqual(d.trades, []); assert.ok((await p.now()) - d.at < 5 * MIN); assert.ok((await reads()) <= 3, String(await reads())); await p.done();
  });

  test("a bot's card in the Factory links to its market there while it's in a trade", on, async () => {
    const p = await desk({ bots: [short, gold({ live: { mode: "paper", openCount: 0, realised: 0, unrealised: 0, trades: 0, equity: 1000 }, paper: { cash: 1000, startCash: 1000, positions: [], history: [], totals: { trades: 0 } } })] }, { hash: "#factory", size: SMALL }); await p.run(6000); const l = p.desk().locator("#fBots a.beside"); assert.equal(await l.count(), 1); assert.equal(await l.innerText(), "Watch it live");
    const d = Link.open((await l.getAttribute("href")).split("#")[1]); assert.deepEqual([d.sym, d.trades.map((t) => t.who)], ["BTCUSD", ["EMA Trend Cross"]]); assert.ok((await l.boundingBox()).height >= 43.5); await p.done();
  });
});

test.describe("All three at once", { concurrency: 3 }, () => {
  test("from the Desk to the price window with your bots' trades, and back into Haul's ticket with one you sized up there", on, async () => {
    const now = Prices.T0 - 30000, base = { BTCUSD: 49430 }, one = bot({ paper: { cash: 799.88, startCash: 1000, positions: [pos({ entry: 49600, sl: 51670, openTime: now - 40 * MIN })], history: [], totals: { trades: 0 } } }), p = await desk({ now, base, bots: [one] }); await p.run(5000); await p.tab("Haul", 12000);
    const w = await Prices.open("#" + (await p.link())); await w.vembit(Prices.SNAP, 100, 0.5, true); await w.run(300); assert.match(await w.say("desk"), /EMA Trend Cross: short 3x, \$200\.00 in at 49,600\.00/);
    const mine = (await p.haul().locator("#pxL").evaluate((e) => e.href)).split("#")[1]; assert.equal(Link.open(mine).id, DESK, "from in here, Haul's own link leads back here too"); await w.v((h) => { location.hash = h; }, mine); await w.run(500);
    await w.tile("plan").scrollIntoViewIfNeeded(); await w.run(300); const back = await w.tile("plan").locator("a.send").getAttribute("href"); assert.ok(back.startsWith(`${page(DESK)}#fill-btcusd-long-20-10-`), back); await w.done(); await p.done();

    const q = await desk({ now, base, bots: [one] }, { hash: "#" + back.split("#")[1] }); await q.run(14000); const t = await ticket(q.haul()), x = Link.read(back); assert.deepEqual([t.sym, t.open, t.side, t.lev, t.amt], ["BTCUSD", true, 1, "10x", 16.84]); near(t.stop, x.stop, 0.011); assert.equal(await placed(q.haul()), 0, "it waits for you"); await q.done();
  });

  test("with Haul open twice on real money, inside the Desk and on its own, each of the team's trades goes in once and comes out once", { ...on, timeout: 240000 }, async () => {
    const now = (START + 2) * Q - 60000, p = await desk({ now, stored: onAlready(now), vembit: { cash: 100 }, kicks: { GALAUSD: [[START + 1, 1.08], [START + 2.4, 1.12]] } }, { both: true, hash: "#haul" }); await p.run(4 * MIN); assert.equal(p.hauls().length, 2);
    const v = () => p.v(() => { const a = window.__v; return { open: a.open.map((x) => x.clientOrderId), done: a.done.map((x) => x.clientOrderId), asked: a.calls.filter((c) => c.tool === "open_position").map((c) => c.input.clientOrderId) }; }), team = (l) => l.filter((x) => /^haul-/.test(x)), a = await v(), all = team([...a.open, ...a.done]);
    assert.ok(all.length >= 3, "the team traded: " + all); assert.equal(new Set(all).size, all.length, "no order went in twice"); assert.ok(a.asked.length > new Set(a.asked).size, "both copies sent it, so it's Vembit's order names that stopped the second one: " + a.asked); await p.done();
  });

  // It's 120 for everything on the account together. Haul's team stops at 100, so there's always room for an order, your own taps and the Desk.
  test("with the Desk reading prices and Haul running inside it, Vembit is asked well under its 120 times in any minute", { ...on, timeout: 240000 }, async () => {
    const now = (START + 2) * Q - 60000, p = await desk({ now, stored: onAlready(now), vembit: { cash: 100 }, kicks: { GALAUSD: [[START + 1, 1.08]] }, bots: [short] }); await p.run(3000); await p.tab("Haul", 15000); await p.tab("Trade", 4 * MIN);
    const l = (await Promise.all([p.desk(), p.haul()].map((f) => f.evaluate(() => window.__calls.filter((c) => !["fetch_content", "get-crypto-news"].includes(c.tool)).map((c) => c.at))))), most = (x) => Math.max(...x.map((t) => x.filter((y) => y > t - MIN && y <= t).length)); assert.ok(l[0].length > 5 && l[1].length > 60, l.map((x) => x.length).join()); assert.ok(most(l[1]) <= 106, `Haul asked ${most(l[1])} times in one minute`); assert.ok(most(l.flat()) <= 114, `${most(l.flat())} in one minute`); await p.done();
  });
});
