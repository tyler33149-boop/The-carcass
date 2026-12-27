// Real money in the app itself, on a stand-in Vembit account: what's asked for, what's shown, and above all what's never sent.
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../ladder.js");
const { on, open, dollars, GOALS, account, slide, fits, START, Q, T, G, Desk } = require("./phone.cjs");

const WRITES = ["open_position", "close_position", "set_tp_sl", "close_all_positions"], JUMP = { GALAUSD: [[START + 1, 1.08], [START + 3, 0.955]] };
const BOTS = [{ id: "b1", name: "Fast <one>", status: "live", risk: { leverage: 84 } }, { id: "b2", name: "Paper one", status: "paper", risk: { leverage: 3 } }];
async function real(cfg, size) {
  const p = await open(Object.assign({ vembit: { cash: 100 } }, cfg), size);
  p.sent = (...tools) => p.page.evaluate((l) => window.__money.filter((c) => !l.length || l.includes(c.tool)), tools); // everything asked about the money, or only these
  p.v = (f, a) => p.page.evaluate(f, a);
  p.book = async () => (await p.stored()).rm.book;
  p.strip = () => p.text("#rStrip");
  p.toast = () => p.page.locator("#toast").textContent();
  return p;
}
const sheet = async (p) => { await p.page.locator("#mny label", { hasText: "Real money" }).click(); await p.run(5000); };
async function turnOn(p, o = {}) {
  await sheet(p);
  if (o.use !== undefined) { await p.page.locator("#rUse").fill(String(o.use)); await p.page.locator("#rUse").blur(); }
  for (const [k, id] of [["size", "#rz"], ["day", "#rd"], ["lev", "#rl"]]) if (o[k]) await p.page.locator(`${id} label`, { hasText: new RegExp(`^${o[k]}$`) }).click();
  await p.page.locator("#rKnob").press("ArrowRight"); await p.run(5000);
}
// An account that had real money on when it was last saved: the play one, with the real one put away inside it.
function onAlready(now, o = {}) {
  const b = account(now, Object.assign({ cash: 100, start: 100, goals: GOALS.map((g) => Object.assign({}, g, { pot: 0 })) }, o.book)); b.bot.risk = 1; b.bot.limit = o.limit || 50;
  return account(now, Object.assign({}, o.play, { rm: Object.assign({ on: true, use: 100, lev: 10, base: 0, at: now - 36e5, book: Desk.pack(b) }, o.rm) }));
}
const seconds = (p) => p.page.evaluate(() => window.__now());

test.describe("Haul with real money", { concurrency: 4 }, () => {
  test("real money is off until you turn it on: nothing is read from your account and nothing is sent", on, async () => {
    const now = (START + 2) * Q - 90000, was = account(now), p = await real({ now, stored: was, local: was, kicks: JUMP });
    await p.to((START + 2) * Q + 60000);
    assert.equal((await p.stored()).bot.open.length, 3, "the team is trading, with play money"); assert.deepEqual(await p.sent(), []);
    assert.ok(await p.page.locator("#mny-play").isChecked()); assert.ok(!(await p.page.locator("#rStrip").isVisible())); assert.match(await p.text("#view-trade"), /All play money[\s\S]*unless you turn on real money/);
    assert.match(await p.text(".bar h1"), /play money/); assert.equal((await p.stored()).rm, undefined);
    await p.done();
  });

  test("before it's turned on it says what's there, what can go wrong and which bots use the same money, and it won't start with nothing", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await real({ now, stored: was, local: was, vembit: { cash: 0, bots: BOTS } });
    await p.run(9000); await sheet(p);
    const said = await p.text("#rsheet");
    for (const x of [/\$0\.00/, /lose all of it/i, /one year out of three/, /18%[\s\S]*21%[\s\S]*32%/, /isn't licensed/, /Fast <one> at 84x/, /while Haul is open/, /US dollars/]) assert.match(said, x);
    assert.doesNotMatch(said, /Paper one/); assert.ok(await p.page.locator("#rKnob").isDisabled()); assert.ok(said.indexOf("at least $1") < said.indexOf("Fast <one>") && said.indexOf("Fast <one>") < said.indexOf("lose all of it"), "why you can't start, then what's already trading the money, come first");
    assert.ok(await p.page.locator("#mny-play").isChecked(), "it isn't on yet, so it doesn't look on");
    const read = (await p.sent("get_account"))[0]; assert.equal(read.limited, false, "it waits as long as it takes you to answer Claude's question");
    await p.page.keyboard.press("Escape"); await p.run(300); assert.ok(!(await p.page.locator("#rsheet").isVisible()));
    await p.run(60000); assert.equal((await p.stored()).rm, undefined); assert.deepEqual(await p.sent(...WRITES), []);
    await p.done();
  });

  test("turning real money on shows your Vembit balance everywhere, keeps your limits, and puts the play account away untouched", on, async () => {
    const now = START * Q + 5000, was = account(now, { n: 9, wins: 4, won: 3 }), p = await real({ now, stored: was, local: was });
    await p.run(12000); await turnOn(p, { use: 40, size: "Big", day: "20%", lev: "25x" });
    assert.ok(!(await p.page.locator("#rsheet").isVisible())); assert.match(await p.strip(), /^Real money\s*Settings/); assert.match(await p.strip(), /Checked with Vembit/);
    assert.equal(dollars(await p.text("#cash")), 100); assert.match(await p.text(".bar h1"), /real money/); assert.equal(dollars(await p.text("#bAv")), 100);
    const st = await p.stored(), b = st.rm.book;
    assert.deepEqual([st.cash, st.n, st.goals.map((g) => g.pot), st.bot.risk], [84.2, 9, [-3, 0], 1]);
    assert.deepEqual([st.rm.on, st.rm.use, st.rm.lev, b.cash, b.bot.risk, b.bot.limit, b.bot.on, b.n, b.goals.map((g) => g.pot)], [true, 40, 25, 100, 2, 20, true, 0, [0, 0]]);
    assert.ok(!("look" in b) && !b.goals.some((g) => g.name), "nothing is kept twice"); assert.deepEqual(await p.sent(...WRITES), []);
    await p.done();
  });

  test("with real money, one slide sends one order: its amount, leverage, stop, target and an id, and no hurry for your OK", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await real({ now, stored: was, local: was });
    await p.run(12000); await turnOn(p); await slide(p, -64); await p.run(5000);
    const l = await p.sent("open_position"), x = l[0].input, at = await p.v(() => window.__price("BTCUSD"));
    assert.equal(l.length, 1); assert.deepEqual([l[0].server, l[0].limited, x.symbol, x.side, x.margin, x.leverage], ["Vembit", false, "BTCUSD", "long", 1, 10]);
    assert.ok(x.sl < at && x.tp > at && x.sl > at * 0.9, `${x.sl} ${at} ${x.tp}`); assert.match(x.clientOrderId, /^haul-me-/);
    const t = (await p.book()).open[0]; assert.deepEqual([t.v, t.pid, t.stake], ["open", "p1", 1]); assert.equal((await p.stored()).open.length, 0, "the play account doesn't have it");
    assert.equal(await p.page.locator("#list li[data-t]").count(), 1); assert.match(await p.toast(), /Bitcoin.*in at/);
    await p.run(60000); assert.equal((await p.sent("open_position")).length, 1); assert.equal(await p.v(() => window.__v.open.length), 1);
    await p.done();
  });

  test("a real order that's turned down, by you or by Vembit, leaves no trade behind and says why", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await real({ now, stored: was, local: was });
    await p.run(12000); await turnOn(p);
    await p.v(() => { window.__v.fail.open_position = { when: "before", code: "approval_required", times: 1 }; }); await slide(p, -64); await p.run(4000);
    assert.match(await p.toast(), /needs your OK/); assert.equal(await p.page.locator("#list li[data-t]").count(), 0);
    await p.v(() => { window.__v.fail.open_position = { when: "before", tool: "market_closed", times: 1 }; }); await slide(p, 64); await p.run(4000);
    assert.match(await p.toast(), /closed right now/); assert.deepEqual([(await p.book()).open.length, await p.v(() => window.__v.open.length), (await p.sent("open_position")).length], [0, 0, 2]);
    await p.done();
  });

  test("if you change the market, the amount or the leverage while a real order is being priced, it isn't sent", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await real({ now, stored: was, local: was });
    await p.run(12000); await turnOn(p);
    for (const change of [() => p.page.locator("#sym").selectOption("ETHUSD"), () => p.page.locator("#pcs [data-p='$5']").click(), () => p.page.locator("#levN").evaluate((e) => { e.value = "3"; e.dispatchEvent(new Event("change", { bubbles: true })); })]) {
      await slide(p, -64); await change(); await p.run(4000); assert.match(await p.toast(), /changed.*nothing was sent/); assert.deepEqual(await p.sent("open_position"), []); assert.equal(await p.page.locator("#list li[data-t]").count(), 0);
    }
    await slide(p, -64); await p.run(4000); assert.deepEqual((await p.sent("open_position")).map((c) => [c.input.symbol, c.input.margin, c.input.leverage]), [["ETHUSD", 5, 3]]);
    await p.done();
  });

  test("when the answer to a real order is lost, the trade is found again and the order isn't sent twice", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await real({ now, stored: was, local: was });
    await p.run(12000); await turnOn(p); await p.v(() => { window.__v.fail.open_position = { when: "after", times: 1 }; });
    await slide(p, -64); await p.run(1200); assert.match(await p.text("#list"), /Sending it to Vembit|Checking it with Vembit/);
    await p.run(12000); assert.doesNotMatch(await p.text("#list"), /Checking|Sending/);
    assert.deepEqual([(await p.sent("open_position")).length, await p.v(() => window.__v.open.length), (await p.book()).open.map((t) => [t.v, t.pid])], [1, 1, [["open", "p1"]]]);
    await p.done();
  });

  test("with real money the team sells a jump as three orders, each with its own target, and what it makes is what Vembit says it made", on, async () => {
    const now = (START + 2) * Q - 90000, was = account(now), p = await real({ now, stored: was, local: was, kicks: JUMP });
    await p.run(5000); await turnOn(p, { use: 100, size: "Normal" }); await p.to((START + 2) * Q + 50000);
    const l = (await p.sent("open_position")).map((c) => c.input);
    assert.deepEqual(l.map((x) => [x.symbol, x.side]), [["GALAUSD", "short"], ["GALAUSD", "short"], ["GALAUSD", "short"]]); for (const x of l) assert.ok(Math.abs(x.margin * x.leverage - 10 / 3) < 0.03 && x.leverage <= 10, `a third of a tenth of the team's money: ${x.margin} at ${x.leverage}`);
    assert.equal(new Set(l.map((x) => x.tp)).size, 3); assert.equal(new Set(l.map((x) => x.sl)).size, 1); assert.ok(l.every((x, i) => new RegExp(`^haul-j\\d+-GALAUSD-${START + 2}-${i + 1}-3$`).test(x.clientOrderId)), JSON.stringify(l));
    let b = await p.book(); assert.deepEqual(b.bot.open.map((t) => [t.v, t.pid]), [["open", "p1"], ["open", "p2"], ["open", "p3"]]); assert.equal((await p.stored()).bot.open.length, 0);
    await p.go("live"); assert.equal(await p.page.locator("#wins .wcard", { hasText: "GALA" }).count(), 1);
    await p.to((START + 4) * Q + 60000);
    b = await p.book(); const d = b.bot.done, theirs = await p.v(() => window.__v.done), left = await p.v(() => window.__v.open.reduce((a, x) => a + x.margin, window.__v.cash));
    assert.ok(d.length >= 1 && d.every((t) => t.why === "target" && t.pnl > 0), JSON.stringify(d.map((t) => [t.why, t.pnl])));
    for (const t of d) assert.equal(t.pnl, theirs.find((x) => x.id === t.pid).pnl);
    assert.ok(Math.abs(b.cash - left) < 0.006, `${b.cash} here, ${left} there`); assert.equal((await p.sent("open_position")).length, 3);
    await p.done();
  });

  test("cashing out closes the trade on Vembit: one of yours, all of yours, or every piece of the team's", on, async () => {
    const now = (START + 2) * Q - 90000, was = account(now), p = await real({ now, stored: was, local: was, kicks: { GALAUSD: [[START + 1, 1.08]] } });
    await p.run(5000); await turnOn(p, { use: 60 }); await slide(p, -64); await p.run(4000);
    await p.page.locator("#list [data-end]").first().click(); await p.run(4000);
    let b = await p.book(); assert.deepEqual([b.open.length, b.done.map((t) => t.why), (await p.sent("close_position")).length], [0, ["you"], 1]);
    assert.equal(b.done[0].pnl, await p.v(() => window.__v.done[0].pnl));
    await slide(p, -64); await p.run(4000); await slide(p, 64); await p.run(4000); assert.equal((await p.book()).open.length, 2);
    await p.page.locator("#knob").press("ArrowRight"); await p.run(6000); b = await p.book(); assert.deepEqual([b.open.length, b.done.length], [0, 3]);
    await p.to((START + 2) * Q + 60000); assert.equal((await p.book()).bot.open.length, 3);
    await p.go("live"); await p.page.locator("#wins .wcard", { hasText: "GALA" }).click(); await p.run(300); await p.page.locator("#win [data-pull]").click(); await p.run(9000);
    b = await p.book(); assert.deepEqual([b.bot.open.length, b.bot.done.map((t) => t.why), await p.v(() => window.__v.open.length)], [0, ["you", "you", "you"], 0]);
    assert.match(await p.text("#win"), /Finished/);
    await p.done();
  });

  test("moving the stop of a real trade moves it on Vembit, once, to where it ended up", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await real({ now, stored: was, local: was });
    await p.run(12000); await turnOn(p); await slide(p, -64); await p.run(4000);
    const first = (await p.book()).open[0].sl; for (let i = 0; i < 4; i++) await p.page.locator("#hS").press("ArrowUp"); await p.run(5000);
    const l = await p.sent("set_tp_sl"), t = (await p.book()).open[0], v = await p.v(() => window.__v.open[0]);
    assert.equal(l.length, 1); assert.ok(t.sl > first); assert.ok(Math.abs(v.sl / t.sl - 1) < 1e-7 && Math.abs(v.tp / t.tp - 1) < 1e-7, `${v.sl} ${t.sl}`);
    await p.done();
  });

  test("a signal that came while nobody was watching isn't traded late with real money", on, async () => {
    const now = START * Q + 5000, back = { at: now - 6 * 36e5, team: Desk.fresh(4, START - 26) }, was = onAlready(now, { play: { at: now - 6 * 36e5 }, book: back }), p = await real({ now, stored: was, local: was, kicks: { GALAUSD: [[START - 20, 1.09], [START - 17, 0.96]] } });
    await p.run(120000); assert.match(await p.strip(), /^Real money/); assert.match(await p.text("#pitH"), /Watching/); assert.deepEqual(await p.sent(...WRITES), []);
    const b = await p.book(); assert.deepEqual([b.bot.open.length, b.bot.done.length], [0, 0]);
    await p.done();
  });

  test("trades opened outside Haul are shown and can be closed, and close everything stops the team and clears the account", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await real({ now, stored: was, local: was });
    await p.run(12000); await turnOn(p); await p.v(() => { window.__v.site({ symbol: "ETHUSD", side: "long", margin: 5, leverage: 5 }); window.__v.site({ symbol: "SOLUSD", side: "short", margin: 4, leverage: 3 }); }); await slide(p, -64); await p.run(40000);
    await p.go("live"); assert.match(await p.text("#outS"), /Ethereum[\s\S]*Solana/); await p.page.locator("#outS li", { hasText: "Ethereum" }).locator("[data-oc]").click(); await p.run(5000);
    assert.doesNotMatch(await p.text("#outS"), /Ethereum/); assert.equal(await p.v(() => window.__v.open.length), 2);
    await p.page.locator("#rStrip").click(); await p.run(300); await p.page.locator("#rAll").click(); await p.run(500); assert.deepEqual(await p.sent("close_all_positions"), [], "once isn't enough");
    await p.page.locator("#rAll").click(); await p.run(6000);
    const b = await p.book(); assert.deepEqual([(await p.sent("close_all_positions")).length, await p.v(() => window.__v.open.length), b.open.length, b.bot.on], [1, 0, 0, false]);
    await p.done();
  });

  test("opened again, it catches up from what Vembit says happened, and sends nothing", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await real({ now, stored: was, local: was });
    await p.run(12000); await turnOn(p); await slide(p, -64); await p.run(5000); const kept = await p.stored(); assert.equal(kept.rm.book.open.length, 1);
    const v = await p.v(() => { window.__v.shutAt("p1", "tp"); return { cash: window.__v.cash, done: window.__v.done }; }); await p.done();
    const q = await real({ now: now + 36e5, stored: kept, local: kept, vembit: v }); await q.run(12000);
    const b = await q.book(); assert.deepEqual([b.open.length, b.done.map((t) => [t.why, t.pnl]), b.cash], [0, [["target", v.done[0].pnl]], v.cash]); assert.deepEqual(await q.sent(...WRITES), []);
    assert.match(await q.strip(), /Checked with Vembit/); await q.done();
  });

  test("when Vembit isn't connected, real money waits: no orders and no made-up prices", on, async () => {
    const now = START * Q + 5000, was = onAlready(now), p = await real({ now, stored: was, local: was, noMcp: true });
    await p.run(20000); assert.match(await p.strip(), /On hold/); assert.match(await p.text("#note"), /isn't connected/); assert.equal(await p.text("#px"), "–"); assert.doesNotMatch(await p.text("body"), /made up/);
    await slide(p, -64); await p.run(3000); assert.equal(await p.page.locator("#list li[data-t]").count(), 0);
    const st = await p.stored(); assert.deepEqual([st.rm.on, st.rm.book.cash, st.cash], [true, 100, 84.2]);
    await p.done();
  });

  test("once you've lost what you said is the most for a day, neither the team nor you can put in more", on, async () => {
    const now = (START + 2) * Q - 90000, d = new Date(now).toDateString(), was = onAlready(now, { limit: 10, book: { cash: 89, peak: 100, day: { d, from: 100, put: 0 }, led: { base: 89, at: now - 1000, ids: [] } } }), p = await real({ now, stored: was, local: was, kicks: JUMP, vembit: { cash: 89 } });
    await p.to((START + 2) * Q + 60000); assert.match(await p.strip(), /On hold[\s\S]*loss limit/); await slide(p, -64); await p.run(3000); assert.match(await p.toast(), /loss limit/);
    await p.page.locator("#how label", { hasText: "Order ticket" }).click(); await p.run(300); assert.ok(await p.page.locator("#place").isDisabled()); assert.deepEqual(await p.sent(...WRITES), []);
    await p.done();
  });

  test("with real money the leverage stops at your limit, and orders that wait for a price are left to play money", on, async () => {
    const now = START * Q + 5000, was = account(now, { how: "ticket" }), p = await real({ now, stored: was, local: was });
    await p.run(12000); await turnOn(p, { lev: "5x" }); assert.equal(await p.page.locator("#levN").inputValue(), "5x");
    await p.page.locator("#levN").fill("500"); await p.page.locator("#levN").blur(); await p.run(200); assert.equal(await p.page.locator("#levN").inputValue(), "5x"); assert.equal(G.LEVERS[+(await p.page.locator("#lever").getAttribute("max"))], 5);
    assert.ok((await p.page.locator("#ty-limit").isDisabled()) && (await p.page.locator("#ty-stop").isDisabled())); assert.match(await p.text("#typeT"), /play money only/);
    await p.page.locator("#box").evaluate((e) => e.scrollIntoView({ block: "center" })); const r = await p.page.locator("#cv").boundingBox(); await p.page.mouse.click(r.x + 150, r.y + 60); await p.run(300); assert.ok(await p.page.locator("#ty-market").isChecked(), "tapping the chart doesn't set a waiting order");
    await p.page.locator("#place").click(); await p.run(4000); assert.deepEqual((await p.sent("open_position")).map((c) => c.input.leverage), [5]);
    await p.done();
  });

  test("going back to play money brings the play account back as it was, and asks first when real trades are open", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await real({ now, stored: was, local: was });
    await p.run(12000); await turnOn(p); await slide(p, -64); await p.run(4000);
    await p.page.locator("#rStrip").click(); await p.run(300); await p.page.locator("#rOff").click(); await p.run(300); assert.match(await p.text("#rsheet"), /1 real trade/); await p.page.locator("#rLeave").click(); await p.run(3000);
    assert.equal(dollars(await p.text("#cash")), 84.2); assert.match(await p.text(".bar h1"), /play money/); assert.ok(await p.page.locator("#mny-play").isChecked()); assert.equal(await p.page.locator("#list li[data-t]").count(), 0);
    let st = await p.stored(); assert.deepEqual([st.rm.on, st.rm.book.open.length, st.cash, st.open.length, await p.v(() => window.__v.open.length)], [false, 1, 84.2, 0, 1]);
    const n = (await p.sent()).length; await p.run(90000); assert.equal((await p.sent()).length, n, "off means it leaves your account alone");
    await turnOn(p); assert.equal(await p.page.locator("#list li[data-t]").count(), 1); // the same trade is back
    await p.page.locator("#rStrip").click(); await p.run(300); await p.page.locator("#rOff").click(); await p.run(300); await p.page.locator("#rShut").click(); await p.run(9000);
    st = await p.stored(); assert.deepEqual([st.rm.on, st.rm.book.open.length, st.rm.book.done.length, await p.v(() => window.__v.open.length), (await p.sent("open_position")).length], [false, 0, 1, 0, 1]);
    await p.done();
  });

  test("going back to play money, a close that Vembit refuses is said, and you can choose again", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await real({ now, stored: was, local: was });
    await p.run(12000); await turnOn(p); await slide(p, -64); await p.run(4000); await p.v(() => { window.__v.fail.close_position = { when: "before", tool: "market_closed", times: 1 }; });
    await p.page.locator("#rStrip").click(); await p.run(300); await p.page.locator("#rOff").click(); await p.run(300); await p.page.locator("#rShut").click(); await p.run(5000);
    assert.match(await p.text("#rsheet"), /closed right now[\s\S]*1 real trade is still open|1 real trade is still open[\s\S]*closed right now/); assert.ok((await p.page.locator("#rShut").isEnabled()) && (await p.page.locator("#rLeave").isEnabled())); assert.equal((await p.stored()).rm.on, true);
    await p.run(30000); assert.equal((await p.stored()).rm.on, true, "it waits for you"); await p.page.locator("#rShut").click(); await p.run(6000);
    const st = await p.stored(); assert.deepEqual([st.rm.on, st.rm.book.open.length, await p.v(() => window.__v.open.length)], [false, 0, 0]);
    await p.done();
  });

  test("trades opened outside Haul fill the products too, since they're in the same account", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await real({ now, stored: was, local: was });
    await p.run(12000); await turnOn(p); await p.v(() => { window.__v.site({ symbol: "ETHUSD", side: "long", margin: 20, leverage: 5 }).entry *= 0.97; }); await p.run(40000);
    const up = () => p.v(() => window.__v.tools.get_account().unrealisedPnl); let x = dollars(await p.text("#rackV"));
    assert.ok(x > 2 && Math.abs(x - (await up())) < 0.3, `${x} on the shelf, ${await up()} on Vembit`); assert.match(await p.text("#rackS"), /^1 trade open/);
    await slide(p, -64); await p.run(6000); assert.match(await p.text("#rackS"), /^2 trades open/); x = dollars(await p.text("#rackV")); assert.ok(x > 2, `${x}`);
    await p.done();
  });

  test("with too little real money to trade it says so, and that it goes in at vembit.com", on, async () => {
    const now = START * Q + 5000, was = onAlready(now, { book: { cash: 0.4 } }), p = await real({ now, stored: was, local: was, vembit: { cash: 0.4 } });
    await p.run(20000); assert.match(await p.text("#rackS"), /^There's under \$1 on Vembit, so nothing can trade\. You put money in at vembit\.com\.$/); await p.go("live"); assert.match(await p.text("#liveT"), /The team has too little to trade with/);
    await p.v(() => window.__v.deposit(50)); await p.run(100000); assert.doesNotMatch(await p.text("#rackS"), /under/); assert.doesNotMatch(await p.text("#liveT"), /too little|breakouts only/);
    await p.done();
  });

  test("with real money the smallest trade is the one Vembit gives, on the ticket and in the slide", on, async () => {
    const now = START * Q + 5000, was = onAlready(now), p = await real({ now, stored: was, local: was, vembit: { cash: 100, min: 2 } }), first = p.page.locator("#pcs button").first(), sent = async () => (await p.sent("open_position")).map((c) => c.input.margin);
    await p.run(20000); assert.equal(await first.textContent(), "$2"); assert.equal(await p.page.locator("#amt").inputValue(), "$2", "a dollar was picked, and that's too small here");
    await p.page.locator("#amt").fill("1"); await p.run(500); assert.match(await p.text("#amtT"), /The smallest trade is \$2\./); assert.ok(await p.page.locator("#place").isDisabled());
    await p.page.locator("#amt").blur(); await slide(p, -90); await p.run(4000); assert.deepEqual(await sent(), []); assert.match(await p.toast(), /smallest trade is \$2\./);
    await first.click(); await slide(p, -90); await p.run(6000); assert.deepEqual(await sent(), [2]);
    await p.v(() => { window.__v.min = 3; }); await slide(p, -90); await p.run(6000); assert.deepEqual(await sent(), [2, 2]); assert.match(await p.toast(), /Minimum margin is \$3\.00/); assert.equal(await first.textContent(), "$3");
    await p.page.locator("#sym").selectOption("ETHUSD"); await p.run(8000); assert.equal(await first.textContent(), "$3", "it asked again what the smallest is, for every market");
    await p.v(() => { window.__v.listed = 3; window.__v.min = 4; }); await slide(p, -90); await p.run(8000); assert.match(await p.toast(), /Minimum margin is \$4\.00/); assert.equal(await first.textContent(), "$4", "the refusal counts for more than a list that's behind");
    await p.done();
  });

  test("20% puts a fifth of your whole balance on a trade, and keeps to it as the balance changes until you pick another amount", on, async () => {
    const now = START * Q + 5000, was = onAlready(now, { book: { cash: 48.35, start: 48.35 } }), p = await real({ now, stored: was, local: was, vembit: { cash: 48.35, min: 2 } }), amt = () => p.page.locator("#amt").inputValue(), fifth = p.page.locator("#pcs [data-p='20%']"), sent = async () => (await p.sent("open_position")).map((c) => c.input.margin);
    await p.run(20000); assert.deepEqual(await p.page.locator("#pcs button").allTextContents(), ["$2", "$5", "$10", "20%", "50%", "All"]);
    await fifth.click(); await p.run(300); assert.equal(await amt(), "$9.67", "a fifth, rounded down to the cent"); assert.match(await p.text("#amtT"), /^20% of your \$48\.35\. Controls \$96\.70 of Bitcoin\. \$48\.35 free\./); assert.equal(await fifth.getAttribute("aria-pressed"), "true");
    await slide(p, -90); await p.run(8000); assert.deepEqual(await sent(), [9.67]);
    await p.run(35000); const bank = dollars(await p.text("#cash")); assert.ok(bank > 45 && bank < 55); assert.equal(dollars(await amt()), Math.floor(bank * 20) / 100, "a fifth of everything you have, not of what the first trade left over");
    await p.v(() => { window.__v.deposit(50); }); await p.run(100000); const more = dollars(await p.text("#cash")); assert.ok(more > 95); assert.equal(dollars(await amt()), Math.floor(more * 20) / 100, "you put money in, so a fifth is more now");
    await p.page.locator("#pcs [data-p='$5']").click(); await p.run(300); assert.equal(await amt(), "$5"); assert.equal(await fifth.getAttribute("aria-pressed"), "false"); await p.v(() => { window.__v.deposit(50); }); await p.run(100000); assert.equal(await amt(), "$5"); assert.doesNotMatch(await p.text("#amtT"), /20% of/);
    await fifth.click(); await p.page.locator("#amt").fill("7"); await p.run(35000); await p.page.locator("#amt").blur(); await p.run(300); assert.equal(await amt(), "$7", "what you type wins"); assert.equal(await fifth.getAttribute("aria-pressed"), "false");
    await p.done();
  });

  test("a balance that moves while an order is on its way doesn't change what you asked for, or stop it", on, async () => {
    const now = START * Q + 5000, was = onAlready(now), p = await real({ now, stored: was, local: was, vembit: { cash: 60, min: 2 } }), sent = async () => (await p.sent("open_position")).map((c) => c.input.margin);
    await p.run(20000); await p.page.locator("#pcs [data-p='20%']").click(); await slide(p, -90); await p.run(8000); assert.equal((await sent()).length, 1);
    for (let i = 1; i < 5; i++) { await p.run(30000); const said = dollars(await p.page.locator("#amt").inputValue()); await slide(p, i % 2 ? 90 : -90); await p.run(5000); const l = await sent(); assert.equal(l.length, i + 1, `${i}: ${await p.toast()}`); assert.ok(Math.abs(l[i] - said) < 0.05, `${l[i]} went, ${said} was on the screen`); if (i > 2) break; }
    await p.done();
  });

  test("when a fifth is under Vembit's smallest trade it says how much you'd need, and won't place it", on, async () => {
    const now = START * Q + 5000, was = onAlready(now, { book: { cash: 7.4, start: 7.4 } }), p = await real({ now, stored: was, local: was, vembit: { cash: 7.4, min: 2 } });
    await p.run(20000); await p.page.locator("#pcs [data-p='20%']").click(); await p.run(300);
    assert.equal(await p.text("#amtT"), "20% of your $7.40 is $1.48. The smallest trade is $2, so you need $10 for this."); assert.ok(await p.page.locator("#place").isDisabled());
    await slide(p, -90); await p.run(5000); assert.deepEqual(await p.sent("open_position"), [], "it isn't quietly made bigger"); assert.match(await p.toast(), /smallest trade is \$2/);
    await p.v(() => { window.__v.deposit(6); }); await p.run(100000); assert.match(await p.text("#amtT"), /^20% of your \$13\.40\. Controls/); assert.ok(!(await p.page.locator("#place").isDisabled())); await p.done();
  });

  test("the ticket says what the fee is out of what you put in, and how far the price has to move to cover it", on, async () => {
    const now = START * Q + 5000, was = onAlready(now, { rm: { lev: 0 } }), p = await real({ now, stored: was, local: was, vembit: { cash: 100, min: 2 } }), lev = async (x) => { await p.page.locator("#levN").fill(String(x)); await p.page.locator("#levN").blur(); await p.run(300); return p.text("#feeT"); };
    await p.run(20000); await p.page.locator("#pcs [data-p='$10']").click();
    const need = `$${(dollars(await p.text("#px")) * 0.0004).toFixed(2)}`, ten = await lev(10), lots = await lev(1000);
    assert.ok(ten.includes(`Fees 4.0¢, in and out. Bitcoin has to move ${need} your way just to cover them.`), `${ten} | ${need}`);
    assert.ok(lots.includes(`Fees $4, in and out, which is 40% of what you're putting in. Bitcoin has to move ${need} your way just to cover them.`), lots); await p.done();
  });

  test("a coin with a wide gap says what it really costs: on the ticket once there's been a trade on it, and in the trade itself", on, async () => {
    const now = START * Q + 5000, was = onAlready(now, { rm: { lev: 0 } }), p = await real({ now, stored: was, local: was, vembit: { cash: 100, min: 2, gap: { GALAUSD: 0.0011 }, fees: ["BTCUSD"] } });
    await p.run(12000); await p.page.locator("#how label", { hasText: "Order ticket" }).click(); await p.page.locator("#amt").fill("10"); await p.page.locator("#levN").fill("200"); await p.page.locator("#levN").blur();
    await p.page.locator("#sym").selectOption("GALAUSD"); await p.run(3000); assert.match(await p.text("#feeT"), /^Fees \$0\.80, in and out, which is 8% of what you're putting in\.[\s\S]*Vembit charges some small coins more than this/);
    await p.v(() => { window.__v.shutAt(window.__v.site({ symbol: "GALAUSD", side: "long", margin: 2, leverage: 5 }).id); }); await p.run(40000);
    assert.match(await p.text("#feeT"), /gap between Vembit's buying and selling price costs \$4\.40, in and out, which is 44% of what you're putting in\. GALA has to move 0\.22% your way just to cover it\./);
    assert.equal((await p.stored()).rm.gaps.GALAUSD > 0, true, "it's still known the next time the page opens");
    assert.match(await p.text("#resT"), /Fees would eat the whole win/, "the usual target isn't far enough to pay for that"); await p.page.locator("#iT").fill("103"); await p.page.locator("#iT").blur(); await p.run(300);
    await p.page.locator("#place").click(); await p.run(6000); assert.equal((await p.v(() => window.__v.open.length)), 1); await p.go("live"); const v = dollars(await p.page.locator("#wins .wcard .wt .num").first().innerText()); assert.ok(v < -3.6 && v > -5.2, `${v} just after it went in`);
    await p.page.locator("#wins .wcard").first().click(); await p.run(300); assert.match(await p.text("#win"), /Fees, in and out\s*\$4\.4\d/); await p.page.locator("#wX").click();
    await p.done();
  });

  test("a coin with a fee shows both of them the moment you're in, and what's opened outside Haul does too", on, async () => {
    const now = START * Q + 5000, was = onAlready(now, { rm: { lev: 0 } }), p = await real({ now, stored: was, local: was, vembit: { cash: 100, min: 2, fees: ["BTCUSD", "ETHUSD"] } });
    await p.run(12000); await p.page.locator("#how label", { hasText: "Order ticket" }).click(); await p.page.locator("#amt").fill("5"); await p.page.locator("#levN").fill("200"); await p.page.locator("#levN").blur(); await p.run(300); assert.doesNotMatch(await p.text("#feeT"), /small coins/);
    await p.v(() => { const v = window.__v, ask = v.call; v.call = (t, x) => { const a = ask(t, x); if (t === "list_positions") window.__last = a.positions; return a; }; });
    await p.page.locator("#place").click(); await p.run(6000); await p.v(() => { window.__v.site({ symbol: "ETHUSD", side: "long", margin: 5, leverage: 500 }); }); await p.run(40000);
    const now2 = dollars(await p.text("#px")), [mine, eth] = await p.v((x) => { const [t, o] = window.__last; return [t.margin * t.leverage * (x / t.entry - 1) - 2 * t.fee, o.unrealisedPnl - 2 * o.fee]; }, now2), cash = (await p.book()).cash; await p.go("live");
    const said = dollars(await p.page.locator("#wins .wcard .wt .num").first().innerText()), out = dollars(await p.page.locator("#outL b.num").first().innerText());
    assert.ok(Math.abs(said - mine) < 0.03, `${said}, and it's really ${mine}`); assert.ok(Math.abs(out - eth) < 0.011, `${out}, and it's really ${eth}`); assert.equal(cash, 100, "what the trades paid to get in is in their results, not gone from the bank as well");
    assert.doesNotMatch(await p.toast(), /left your Vembit account|came into/); await p.run(100000); assert.doesNotMatch(await p.toast(), /left your Vembit account|came into/);
    await p.done();
  });

  test("the price can be watched closely before you're in a trade: every few seconds for a minute, only when you ask", on, async () => {
    const now = START * Q + 120000, was = onAlready(now), p = await real({ now, stored: was, local: was }), b = p.page.locator("#pxW"), asks = async (from) => (await p.calls()).filter((c) => c.tool === "get_ticker" && c.at >= from).length;
    await p.run(200000); assert.match(await b.innerText(), /Watch closely/); let t = await seconds(p); await p.run(60000); const slow = await asks(t); assert.ok(slow <= 3, `${slow} in a minute by itself`);
    await b.click(); t = await seconds(p); await p.run(1000); assert.match(await b.innerText(), /Watching, \d\ds/); await p.run(58000); const fast = await asks(t); assert.ok(fast >= 15 && fast <= 24, `${fast} in the minute you asked for`);
    await p.run(5000); assert.match(await b.innerText(), /Watch closely/); t = await seconds(p); await p.run(60000); assert.ok((await asks(t)) <= 3, "it goes back to normal by itself");
    await b.click(); await p.run(4000); await b.click(); await p.run(1000); assert.match(await b.innerText(), /Watch closely/, "a second tap stops it"); await p.done();
  });

  for (const [when, from] of [["over a quarter-hour", -60000], ["right after it's opened", 420000]]) test(`watching closely never takes the reads the team needs, ${when}`, on, async () => {
    const now = START * Q + from, was = onAlready(now), p = await real({ now, stored: was, local: was }), b = p.page.locator("#pxW"); await p.run(15000);
    for (let i = 0; i < 4; i++) { if (/Watch closely/.test(await b.innerText())) await b.click(); await p.run(61500); }
    const at = (await p.calls()).filter((c) => /^(get|list)_/.test(c.tool)).map((c) => c.at), most = Math.max(...at.map((x, i) => at.filter((y, j) => j >= i && y < x + 60000).length)); assert.ok(most <= 118, `${most} in a minute`); await p.done();
  });

  test("while the team is reading, watching closely waits for it and says so, then still gives you the whole minute", on, async () => {
    const now = START * Q + 420000, was = onAlready(now), p = await real({ now, stored: was, local: was }), b = p.page.locator("#pxW"); await p.run(25000);
    await b.click(); await p.run(4000); assert.equal(await b.innerText(), "Waiting for the team"); let n = 0; while (/Waiting/.test(await b.innerText()) && n++ < 60) await p.run(3000);
    assert.ok(n > 2 && n < 40, `${n * 3} seconds`); assert.match(await b.innerText(), /Watching, [56]\ds/); const t = await seconds(p); await p.run(50000); assert.match(await b.innerText(), /Watching, \ds/);
    const l = (await p.calls()).filter((c) => c.tool === "get_ticker" && c.at >= t).length; assert.ok(l >= 14, `${l} in 50 seconds`); await p.run(12000); assert.equal(await b.innerText(), "Watch closely"); await p.done();
  });

  test("with real money the team's pieces are never under Vembit's smallest trade, and it says when it has too little for jumps", on, async () => {
    const now = (START + 2) * Q - 90000, go = async (use) => {
      const was = onAlready(now, { rm: { use } }), p = await real({ now, stored: was, local: was, kicks: JUMP, vembit: { cash: 100, min: 2 } }); await p.to((START + 2) * Q + 50000); await p.go("live");
      const said = await p.text("#liveT"), l = (await p.sent("open_position")).map((c) => c.input.margin); await p.done(); return [said, l];
    };
    const [few, none] = await go(12), [all, three] = await go(20);
    assert.match(few, /breakouts only, because a jump takes about \$18/); assert.deepEqual(none, []); assert.doesNotMatch(all, /breakouts only/); assert.deepEqual(three, [2, 2, 2]);
  });

  test("the limits say what Vembit's smallest trade means for the team", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await real({ now, stored: was, local: was, vembit: { cash: 40, min: 2 } }); await p.run(5000); await sheet(p);
    const say = async (v) => { await p.page.locator("#rUse").fill(String(v)); await p.page.locator("#rUse").blur(); await p.run(300); return p.text("#rUseT"); };
    assert.match(await say(25), /each jump is three \$2 trades, the smallest Vembit takes\. That's 24% of it/); assert.match(await say(12), /only trade breakouts[\s\S]*at least \$18/); assert.match(await say(4), /can't trade[\s\S]*at least \$6/);
    await p.done();
  });

  test("the real-money sheet keeps the keyboard in it while it's open", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await real({ now, stored: was, local: was }), inside = () => p.v(() => !!document.activeElement.closest("#rsheet"));
    await p.run(12000); await sheet(p); for (let i = 0; i < 40; i++) { await p.page.keyboard.press("Tab"); assert.ok(await inside(), `after ${i + 1} tabs`); } for (let i = 0; i < 3; i++) { await p.page.keyboard.press("Shift+Tab"); assert.ok(await inside()); }
    await p.page.keyboard.press("Escape"); await p.run(300); assert.ok(!(await inside())); assert.deepEqual(await p.sent(...WRITES), []);
    await p.done();
  });

  test("if you don't let the page reach your account, prices and play money carry on", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await real({ now, stored: was, local: was, vembit: null });
    await p.run(12000); await sheet(p); assert.match(await p.text("#rsheet"), /isn't allowed/); assert.equal(await p.page.locator("#rKnob").count(), 0);
    await p.page.keyboard.press("Escape"); await p.run(60000); assert.match(await p.text("#note"), /^(Live|Every second)/); await slide(p, -64); await p.run(4000);
    const st = await p.stored(); assert.equal(st.open.length, 1); assert.equal(st.rm, undefined);
    await p.done();
  });

  test("a copy of the account from before the last real trade can't make it disappear", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await real({ now, stored: was, local: was });
    await p.run(12000); await turnOn(p); const before = await p.stored(); await p.run(5000); await slide(p, -64); await p.run(5000); assert.equal((await p.book()).open.length, 1);
    await p.page.evaluate((v) => window.__elsewhere(v), Object.assign({}, before, { at: (await seconds(p)) + 1000 })); await p.run(45000);
    assert.equal(await p.page.locator("#list li[data-t]").count(), 1); assert.equal((await p.book()).open.length, 1); assert.equal((await p.sent("open_position")).length, 1);
    await p.done();
  });

  test("the shelf fills with what the real trades have made", on, async () => {
    const now = (START + 2) * Q - 90000, was = account(now), p = await real({ now, stored: was, local: was, kicks: JUMP, vembit: { cash: 4000 } });
    await p.run(5000); await turnOn(p, { use: 4000, size: "Big" }); await p.to((START + 3) * Q + 500000);
    const x = dollars(await p.text("#rackV")), got = L.at(x, L.steps(GOALS)).got; assert.ok(x > 5 && got, `up ${x}`); assert.equal((await p.text("#rackT")).toLowerCase(), got.name.toLowerCase());
    await p.done();
  });

  for (const [width, mode] of [[360, "light"], [390, "dark"]]) test(`with real money every page fits a ${width} pixel phone on a ${mode} background, and none of them says play money`, on, async () => {
    const now = (START + 2) * Q - 90000, was = account(now, { look: { main: "#ffd60a", pop: "#14130e", cand: "sky", mode } }), p = await real({ now, stored: was, local: was, kicks: JUMP, vembit: { cash: 100, bots: BOTS.concat({ id: "b3", name: "A bot with a rather long name that goes on", status: "live", risk: { leverage: 3 } }) } }, { width, height: 780 });
    await p.run(5000); await p.page.evaluate(() => scrollTo(0, 0)); await sheet(p); await fits(p, "the sheet before it's on"); await p.page.locator("#rUse").fill("25"); await p.page.locator("#rUse").blur(); await p.run(200); await fits(p, "the sheet with a small amount");
    await p.page.locator("#rKnob").press("ArrowRight"); await p.run(5000); await slide(p, -64); await p.v(() => { window.__v.site({ symbol: "ETHUSD", side: "long", margin: 5, leverage: 5 }); }); await p.to((START + 2) * Q + 90000);
    for (const g of ["trade", "live", "firm", "shop", "haul", "style"]) { await p.go(g); await p.run(500); await fits(p, g); assert.doesNotMatch(await p.text("body"), /play money(?! only)|nothing in this app can place/i, g); }
    await p.go("firm"); const n = await p.page.locator("#depts button").count(); for (let i = 0; i < n; i++) { await p.page.locator("#depts button").nth(i).click(); await p.run(300); await fits(p, "the firm, part " + i); assert.doesNotMatch(await p.text("body"), /play money(?! only)/i, `the firm, part ${i}`); }
    await p.go("live"); await p.page.locator("#wins .wcard").first().click(); await p.run(300); await fits(p, "a trade's window"); await p.page.locator("#wX").click();
    await p.go("trade"); await p.page.locator("#how label", { hasText: "Order ticket" }).click(); await p.run(300); await fits(p, "the order ticket");
    await p.page.evaluate(() => scrollTo(0, 0)); await p.page.locator("#rStrip").click(); await p.run(300); await fits(p, "the sheet while it's on"); await p.page.locator("#rOff").click(); await p.run(300); await fits(p, "going back with trades open");
    await p.done();
  });
});
