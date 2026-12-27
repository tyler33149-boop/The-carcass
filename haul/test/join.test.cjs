// Haul and the price window, joined up: what the link to the window carries, and what Haul does with a trade that was sized up there. And
// Haul inside the Trading Desk, which hands it those trades. What the window makes of the link is tested in prices/test, and all three at once
// in trading/test/together.test.cjs.
const test = require("node:test");
const assert = require("node:assert/strict");
const Link = require("../link.js");
const Real = require("../real.js");
const Window = require("../prices/site/haul.js");
const { on, open, dollars, account, slide, fits, real, onAlready, START, Q } = require("./phone.cjs");

const ID = "a1B2c3D4e5F6g7H8j9K0mn", DESK = "z9Y8x7W6v5U4t3S2r1Q0po", AT = { prices: "https://prices.example", haul: ID, desk: DESK }, JUMP = { GALAUSD: [[START + 1, 1.08]] }, SMALL = { width: 360, height: 740 };
const hash = async (p, id = "#pxL") => (await p.page.locator(id).evaluate((e) => e.href)).split("#")[1], went = async (p, id) => Link.open(await hash(p, id));
// The same link, opened in the price window.
const there = async (p) => { const w = Window.start({ keep: { get: () => "", set() {} }, now: () => 9e15, known: () => true }), s = await hash(p); assert.ok(w.take(s).news); return w; };
const price = (p, s) => p.page.evaluate((x) => window.__price(x), s), near = (a, b, by, why) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}${why ? ": " + why : ""}`);
const box = async (p) => ({ sym: await p.page.locator("#sym").inputValue(), ticket: await p.page.locator("#ticket").isVisible(), side: (await p.page.locator("#sideB").isChecked()) ? 1 : -1, amt: dollars(await p.page.locator("#amt").inputValue()), lev: await p.page.locator("#levN").inputValue(), stop: dollars(await p.page.locator("#iS").inputValue()), at: await p.page.evaluate(() => location.hash) });
const toast = (p) => p.page.locator("#toast").textContent(), fifth = (p) => p.page.locator("#pcs [data-p='20%']").getAttribute("aria-pressed");

test.describe("Haul to the price window", { concurrency: 4 }, () => {
  test("with play money the link carries the market, your bank and every open trade, yours first, and keeps up as they change", on, async () => {
    const now = (START + 2) * Q - 90000, was = account(now), p = await open(Object.assign({ now, stored: was, local: was, kicks: JUMP }, AT));
    await p.run(9000); await slide(p, -64); await p.run(3000); await p.to((START + 2) * Q + 60000);
    const st = await p.stored(), [me] = st.open, team = st.bot.open, d = await went(p); assert.equal(team.length, 3);
    assert.deepEqual([d.sym, d.real, d.id, d.gaps], ["BTCUSD", false, ID, {}]); near(d.bal, dollars(await p.text("#cash")), 0.01); near(d.at, await p.page.evaluate(() => window.__now()), 2000);
    assert.deepEqual(d.trades.map((t) => [t.who, t.sym, t.side, t.stake, t.lev, t.sl, t.tp].map((x) => (x > 0 ? +x.toPrecision(9) : x))), [["me", me], ...team.map((t) => [st.team.traders[t.tr].name, t])].map(([w, t]) => [w, t.symbol, t.side, t.stake, t.lev, +t.sl.toPrecision(9), +t.tp.toPrecision(9)]));
    assert.deepEqual(d.trades.map((t) => t.g), [0, 1, 1, 1], "the pieces of one jump are one trade");
    const now2 = { BTCUSD: dollars(await p.text("#px")), GALAUSD: await price(p, "GALAUSD") }, w = await there(p); near(w.total((s) => now2[s]), d.bal, 0.02, "the window's balance is Haul's"); assert.equal(w.groups().length, 2);

    await p.page.locator("#sym").selectOption("SOLUSD"); await p.run(2000); assert.equal((await went(p)).sym, "SOLUSD", "it opens on the market you're looking at");
    await p.page.locator("#list [data-end]").first().click(); await p.run(3000); const e = await went(p); assert.deepEqual([e.trades.length, e.trades.some((t) => t.who === "me")], [3, false]); near(e.bal, dollars(await p.text("#cash")), 0.01);
    await p.done();
  });

  test("until your account is known the link carries only the market, and without Haul's own address it still works", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await open({ now, stored: was, dbDelay: 6000, prices: "https://prices.example" });
    await p.run(4000); assert.equal(await p.page.locator("#pxL").evaluate((e) => e.href), "https://prices.example/#BTCUSD");
    await p.run(6000); const d = await went(p); near(d.bal, 84.2, 0.005); assert.deepEqual([d.id, d.trades, d.rest], ["", [], d.bal]); await p.done();
  });

  test("an order that's still waiting isn't an open trade, and one with no room left says where it's wiped out", on, async () => {
    const now = START * Q + 5000, t = (o) => Object.assign({ id: "m1", symbol: "SOLUSD", tf: "5m", goal: "g1", side: 1, entry: 100, stake: 5, lev: 10, sl: 98, tp: 104, sl0: 98, wiped: false, kind: "market", live: true, from: 0, at: now - 6e4, seen: now - 6e4 }, o);
    const was = account(now, { open: [t({}), t({ id: "m2", kind: "limit", live: false, entry: 95, sl: 93, from: 100 }), t({ id: "m3", symbol: "XRPUSD", lev: 50, sl: 98.24, wiped: true })] }), p = await open(Object.assign({ now, stored: was, local: was }, AT)); await p.run(9000);
    assert.deepEqual((await went(p)).trades.map((x) => [x.sym, x.sl, x.gone]), [["SOLUSD", 98, 0], ["XRPUSD", 0, 98.24]]); await p.done();
  });

  test("with real money it carries your trades, the ones opened outside Haul and what each market costs, and each is worth what Vembit says", on, async () => {
    const now = START * Q + 5000, was = onAlready(now, { rm: { lev: 0, gaps: { DYMUSD: 0.05 } } }), p = await real(Object.assign({ now, stored: was, local: was, vembit: { cash: 100, fees: ["BTCUSD"], gap: { ETHUSD: 0.0011 } } }, AT));
    await p.run(12000); await p.page.locator("#pcs [data-p='20%']").click(); await slide(p, -64); await p.run(5000); await p.v(() => { const x = window.__v.site({ symbol: "ETHUSD", side: "short", margin: 5, leverage: 20 }); x.liq = 119; }); await p.run(40000);
    const d = await went(p), P = await p.v(() => window.__v.tools.list_positions().positions), px = { BTCUSD: await price(p, "BTCUSD"), ETHUSD: await price(p, "ETHUSD") };
    assert.deepEqual([d.real, d.trades.map((t) => [t.who, t.sym, t.side, t.stake, t.lev])], [true, [["me", "BTCUSD", 1, 20, 10], ["out", "ETHUSD", -1, 5, 20]]]); assert.deepEqual([d.trades[0].gone, d.trades[1].sl, d.trades[1].gone], [0, 0, 119]); assert.ok(d.trades[0].sl > 90 && d.trades[0].tp > 100);
    for (const t of d.trades) near(Link.worth(t, px[t.sym]), Real.made(P.find((x) => x.symbol === t.sym)), 0.011, t.sym);
    near(d.gaps.ETHUSD, 0.11, 0.001); assert.equal(d.gaps.DYMUSD, 0.05); assert.ok(!d.gaps.BTCUSD); near((await there(p)).total((s) => px[s]), dollars(await p.text("#cash")), 0.02);
    assert.ok((await p.v(() => window.__now())) - d.at < 35000 && d.at > now, "it says when Vembit was last read"); await p.done();
  });

  test("a real trade on its way in isn't in the link until Vembit has it", on, async () => {
    const now = START * Q + 5000, was = onAlready(now), p = await real(Object.assign({ now, stored: was, local: was, slow: { open_position: 6000 } }, AT)); await p.run(12000); await slide(p, -64); await p.run(3500);
    assert.equal(await p.page.locator("#list li[data-t]").count(), 1); const d = await went(p); assert.deepEqual([d.trades, d.rest], [[], d.bal]); await p.run(8000); assert.equal((await went(p)).trades.length, 1); await p.done();
  });

  test("the Live page has the link too, as long as something's open, and it opens on the first trade there", on, async () => {
    const now = (START + 2) * Q - 90000, was = account(now), p = await open(Object.assign({ now, stored: was, local: was, kicks: JUMP }, AT), SMALL); await p.run(9000); await p.go("live"); assert.equal(await p.page.locator("#lvL").isVisible(), false);
    await p.to((START + 2) * Q + 60000); await p.go("live"); assert.ok(await p.page.locator("#lvL").isVisible()); const d = await went(p, "#lvL"); assert.deepEqual([d.sym, d.trades.length], ["GALAUSD", 3]); await fits(p, "the Live page with the link"); await p.done();
    const q = await open({ now, stored: was, local: was, kicks: JUMP }); await q.to((START + 2) * Q + 60000); await q.go("live"); assert.equal(await q.page.locator("#lvL").isVisible(), false, "there's nowhere to go without an address"); await q.done();
  });
});

test.describe("the price window to Haul", { concurrency: 4 }, () => {
  test("a trade sized up in the window opens on the ticket, and nothing goes in until you place it", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await open(Object.assign({ now, stored: was, local: was, hash: "fill-ethusd-short-20-25-101d5" }, AT)); assert.equal(was.how, "slide");
    await p.run(12000); assert.deepEqual(await box(p), { sym: "ETHUSD", ticket: true, side: -1, amt: 16.84, lev: "25x", stop: 101.5, at: "#trade" }); assert.equal(await fifth(p), "true");
    assert.match(await toast(p), /Your Ethereum trade from the price window.*Check it, then place it/); const top = await p.page.locator("#ticket").evaluate((e) => e.getBoundingClientRect().top); assert.ok(top > 0 && top < 500, `the ticket is on the screen, ${top} down`);
    await p.run(60000); assert.deepEqual([(await p.stored()).open.length, (await box(p)).stop, (await box(p)).sym], [0, 101.5, "ETHUSD"], "it stays there, and nothing was placed");
    await p.page.locator("#place").click(); await p.run(3000); const [t] = (await p.stored()).open; assert.deepEqual([t.symbol, t.side, t.stake, t.lev], ["ETHUSD", -1, 16.84, 25]); near(t.sl, 101.5, 1e-6); await p.done();
  });

  test("with real money it waits for the account, keeps to your leverage limit and says so, and the order is what was on the ticket", on, async () => {
    const now = START * Q + 5000, was = onAlready(now, { rm: { lev: 10 } }), p = await real(Object.assign({ now, stored: was, local: was, slow: { get_account: 7000 }, hash: "fill-btcusd-long-20-50-99" }, AT));
    await p.run(5000); assert.equal((await box(p)).ticket, false, "nothing's filled in from figures that haven't been checked"); await p.run(8000);
    const b = await box(p); assert.deepEqual([b.sym, b.ticket, b.side, b.amt, b.lev, b.stop, b.at], ["BTCUSD", true, 1, 20, "10x", 99, "#trade"]); assert.match(await toast(p), /Your limit is 10x/); await p.run(30000); assert.deepEqual(await p.sent("open_position"), []);
    await p.page.locator("#place").click(); await p.run(5000); const l = await p.sent("open_position"); assert.equal(l.length, 1); assert.deepEqual([l[0].input.symbol, l[0].input.side, l[0].input.margin, l[0].input.leverage, l[0].input.sl], ["BTCUSD", "long", 20, 10, 99]); await p.done();
  });

  test("the target goes twice as far away as the stop that came over, the same as in Haul's own suggestions", on, async () => {
    const now = START * Q + 5000, was = account(now), go = async (h) => { const p = await open(Object.assign({ now, stored: was, local: was, hash: h }, AT)); await p.run(8000); const [at, stop, tp] = await Promise.all(["#iE", "#iS", "#iT"].map((i) => p.page.locator(i).inputValue().then(dollars))), said = await toast(p), ready = await p.page.locator("#place").isEnabled(); await p.done(); return { at, stop, tp, times: (tp - at) / (at - stop), said, ready }; };
    const [a, short, past] = await Promise.all(["fill-btcusd-long-20-10-95", "fill-ethusd-short-20-1-150", "fill-btcusd-long-20-10-103"].map(go));
    assert.equal(a.stop, 95); near(a.times, 2, 0.15); assert.match(a.said, /is on the ticket, with a target twice as far away as its stop\. Check it, then place it\.$/);
    assert.ok(short.stop === 150 && short.tp > 0 && short.tp < 12 && short.ready, "a price can't fall further than to nothing"); assert.doesNotMatch(short.said, /twice/);
    assert.ok(past.stop < past.at); near(past.times, 2, 0.15); assert.doesNotMatch(past.said, /twice/);
  });

  test("a market that isn't on the short list waits for Vembit's whole list, and one Vembit doesn't have is turned down", on, async () => {
    const now = START * Q + 5000, was = account(now), go = async (h) => { const p = await open(Object.assign({ now, stored: was, local: was, hash: h }, AT)); await p.run(12000); return p; };
    const p = await go("fill-galausd-long-20-5-97"); assert.deepEqual(await box(p), { sym: "GALAUSD", ticket: true, side: 1, amt: 16.84, lev: "5x", stop: 97, at: "#trade" }); await p.done();
    const q = await go("fill-nosuchusd-long-50-5-97"), b = await box(q); assert.deepEqual([b.sym, b.ticket, b.amt, b.at], ["BTCUSD", false, 1, "#trade"]); assert.match(await toast(q), /NOSUCH/); await q.done();
  });

  test("if the price has already gone past its stop, it says so and Haul suggests another", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await open(Object.assign({ now, stored: was, local: was, hash: "fill-btcusd-long-20-10-103" }, AT)); await p.run(12000);
    const b = await box(p); assert.deepEqual([b.sym, b.side, b.amt], ["BTCUSD", 1, 16.84]); assert.ok(b.stop > 90 && b.stop < (await price(p, "BTCUSD")), `${b.stop}`); assert.match(await toast(p), /gone past/); await p.done();
  });

  test("a trade pasted into the amount box fills in the ticket, and an amount typed there is still an amount", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await open(Object.assign({ now, stored: was, local: was }, AT)); await p.run(9000);
    await p.page.locator("#amt").fill(`https://claude.ai/artifact/${ID}#fill-solusd-long-50-3-98`); await p.run(4000);
    assert.deepEqual(await box(p), { sym: "SOLUSD", ticket: true, side: 1, amt: 42.1, lev: "3x", stop: 98, at: "" }); assert.equal(await fifth(p), "false", "it's half, not a fifth"); assert.match(await p.text("#amtT"), /^50% of your \$84\.20/);
    await p.page.locator("#amt").fill("25"); await p.page.locator("#amt").blur(); await p.run(500); assert.deepEqual([(await box(p)).amt, (await box(p)).sym], [25, "SOLUSD"]); assert.equal((await p.stored()).open.length, 0); await p.done();
  });

  test("a share of any size is shown as a plain number, and keeps to your balance", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await open(Object.assign({ now, stored: was, local: was, hash: "fill-btcusd-long-7-10-98" }, AT)); await p.run(12000); assert.match(await p.text("#amtT"), /^7% of your \$84\.20/); assert.equal((await box(p)).amt, 5.89); await p.done();
  });

  test("it works while Haul is open, from any page, and a plain market only changes the market", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await open(Object.assign({ now, stored: was, local: was, hash: "coin-xrpusd" }, AT)); await p.run(12000);
    let b = await box(p); assert.deepEqual([b.sym, b.ticket, b.amt, b.at], ["XRPUSD", false, 1, "#trade"]);
    await p.go("live"); await p.go("fill-dogeusd-short-10-4-103"); await p.run(3000); b = await box(p); assert.deepEqual([b.sym, b.ticket, b.side, b.amt, b.lev, b.stop, b.at], ["DOGEUSD", true, -1, 8.42, "4x", 103, "#trade"]);
    assert.ok(await p.page.locator("#view-trade").isVisible()); await p.go("fill-dogeusd-short-10-0-103"); assert.equal((await box(p)).lev, "4x", "one that makes no sense changes nothing"); await p.done();
  });

  test("if your account turns up late, the trade goes on the ticket again with the right money, and your stop is still there", on, async () => {
    const now = START * Q + 5000, p = await real(Object.assign({ now, stored: onAlready(now, { rm: { lev: 25 } }), dbDelay: 14000, hash: "fill-ethusd-long-20-50-99" }, AT));
    await p.run(12000); let b = await box(p); assert.deepEqual([b.sym, b.ticket, b.lev, b.stop], ["ETHUSD", true, "50x", 99]); assert.equal(await p.page.locator("#rStrip").isVisible(), false);
    await p.run(14000); b = await box(p); assert.ok(await p.page.locator("#rStrip").isVisible()); assert.deepEqual([b.sym, b.ticket, b.side, b.amt, b.lev, b.stop], ["ETHUSD", true, 1, 20, "25x", 99]); assert.deepEqual(await p.sent("open_position"), []); await p.done();
  });

  test("what you change on the ticket before your account turns up isn't changed back", on, async () => {
    const now = START * Q + 5000, late = async (f) => { const p = await real(Object.assign({ now, stored: onAlready(now, { rm: { lev: 25 } }), dbDelay: 14000, hash: "fill-ethusd-long-20-50-99" }, AT)); await p.run(12000); assert.equal((await box(p)).sym, "ETHUSD"); await f(p); await p.run(14000); assert.ok(await p.page.locator("#rStrip").isVisible()); const b = await box(p); await p.done(); return b; };
    const [a, m] = await Promise.all([late(async (p) => { await p.page.locator("#amt").fill("5"); await p.page.locator("#amt").blur(); }), late((p) => p.page.locator("#sym").selectOption("SOLUSD"))]);
    assert.deepEqual([a.sym, a.amt], ["ETHUSD", 5]); assert.deepEqual([m.sym, m.stop !== 99], ["SOLUSD", true]);
  });

  test("on practice prices the trade still goes on the ticket, with a stop of Haul's own", on, async () => {
    const p = await open(Object.assign({ now: START * Q + 5000, noMcp: true, noDb: true, hash: "fill-solusd-long-20-10-46d5" }, AT)); await p.run(5000);
    const b = await box(p); assert.deepEqual([b.sym, b.ticket, b.side, b.lev], ["SOLUSD", true, 1, "10x"]); assert.ok(b.stop > 0 && b.stop !== 46.5, `the stop is ${b.stop}`);
    assert.match(await toast(p), /Check it, then place it\. These prices are made up, so the stop is Haul's own\.$/); await p.done();
  });

  test("a market you pick or an amount you type while it's still loading wins", on, async () => {
    const now = START * Q + 5000, was = onAlready(now), slow = async (f) => { const p = await real(Object.assign({ now, stored: was, local: was, slow: { get_account: 7000 }, hash: "fill-ethusd-long-20-10-99" }, AT)); await p.run(4000); await f(p); await p.run(12000); const b = await box(p); await p.done(); return b; };
    const [m, a] = await Promise.all([slow((p) => p.page.locator("#sym").selectOption("SOLUSD")), slow(async (p) => { await p.page.locator("#amt").fill("5"); await p.page.locator("#amt").blur(); })]);
    assert.deepEqual([m.sym, m.ticket, m.amt], ["SOLUSD", false, 2]); assert.deepEqual([a.ticket, a.amt], [false, 5]);
  });
});

test.describe("Haul inside the Trading Desk", { concurrency: 4 }, () => {
  const told = (open, n) => ({ from: "desk", open, n }), into = (p, v) => p.page.evaluate((x) => window.__into(x), v), clock = (p) => p.page.evaluate(() => window.__now());
  test("a trade the Desk hands on goes on the ticket, once, and nothing goes in until you place it", on, async () => {
    const now = START * Q + 5000, was = account(now), first = told("fill-ethusd-short-20-25-101d5", now - 4000), p = await open(Object.assign({ now, stored: was, local: was, inside: first }, AT)); await p.run(12000);
    assert.deepEqual(await box(p), { sym: "ETHUSD", ticket: true, side: -1, amt: 16.84, lev: "25x", stop: 101.5, at: "#trade" }); assert.match(await toast(p), /Your Ethereum trade from the price window.*Check it, then place it/);
    await p.page.locator("#amt").fill("5"); await p.page.locator("#amt").blur(); await into(p, first); await p.run(800); assert.equal((await box(p)).amt, 5, "the same one again changes nothing");
    await p.go("live"); await into(p, told("fill-dogeusd-long-10-4-97", await clock(p))); await p.run(3000); assert.ok(await p.page.locator("#view-trade").isVisible()); assert.deepEqual(await box(p), { sym: "DOGEUSD", ticket: true, side: 1, amt: 8.42, lev: "4x", stop: 97, at: "#trade" });
    await into(p, told("coin-xrpusd", await clock(p))); await p.run(3000); assert.equal((await box(p)).sym, "XRPUSD"); assert.equal((await p.stored()).open.length, 0); assert.deepEqual(await p.page.evaluate(() => window.__emitted), [], "it tells the page around it nothing"); await p.done();
  });

  test("with real money on it's only typed in there too, and the order is what was on the ticket when you placed it", on, async () => {
    const now = START * Q + 5000, was = onAlready(now, { rm: { lev: 10 } }), p = await real(Object.assign({ now, stored: was, local: was, inside: told("fill-btcusd-long-20-50-99", now) }, AT)); await p.run(12000);
    const b = await box(p); assert.deepEqual([b.sym, b.ticket, b.side, b.amt, b.lev, b.stop], ["BTCUSD", true, 1, 20, "10x", 99]); await p.run(60000); assert.deepEqual(await p.sent("open_position"), []); await p.page.locator("#place").click(); await p.run(5000); assert.equal((await p.sent("open_position")).length, 1); await p.done();
  });

  test("anything else it's handed changes nothing", on, async () => {
    const now = START * Q + 5000, was = account(now), go = "fill-ethusd-long-20-25", p = await open(Object.assign({ now, stored: was, local: was, inside: told(go, now - 6e5) }, AT)); await p.run(9000); const b = await box(p); assert.deepEqual([b.sym, b.ticket, b.at], ["BTCUSD", false, ""], "one from ten minutes ago isn't for now"); const t = await clock(p);
    for (const v of [null, go, 7, [], {}, { open: go, n: t }, { from: "another page", open: go, n: t }, told("firm", t), told("", t), told({ open: go }, t), told(go), told(go, "soon"), told(go, t + 6e5)]) await into(p, v); await p.run(3000); assert.deepEqual(await box(p), b); await p.done();
  });

  test("its links bring you back to the Desk while it's in there. On its own they come back to Haul, and there's a way over", on, async () => {
    const now = START * Q + 5000, was = account(now), go = async (o, size) => { const p = await open(Object.assign({ now, stored: was, local: was }, AT, o), size); await p.run(9000); return p; }, over = (p) => p.page.locator("#dkL");
    const p = await go({ inside: { from: "desk" } }); assert.equal((await went(p)).id, DESK); assert.equal(await over(p).isVisible(), false); await p.done();
    for (const width of [360, 390]) { const q = await go({}, { width, height: 740 }); assert.equal((await went(q)).id, ID); assert.equal(await over(q).innerText(), "Trading Desk"); assert.equal(await over(q).evaluate((e) => e.href), `https://claude.ai/artifact/${DESK}`); await fits(q, `${width} wide`); await q.done(); }
    const r = await go({ noEmbed: true }); assert.ok(await over(r).isVisible(), "an older Claude app"); await r.done(); const n = await go({ desk: "" }); assert.equal(await over(n).isVisible(), false, "without the Desk's address there's nowhere to go"); await n.done();
  });
});
