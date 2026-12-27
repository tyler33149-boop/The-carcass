// The window opened from Haul: your trades and your balance come with it, and a trade sized up here goes back. Stand-ins for Vembit and Binance.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { on, fits, open, from, ID, SNAP, T0 } = require("./window.cjs");
const Link = require("../site/link.js"), F = require("../site/feed.js"), M = require("../site/sums.js");
const MINE = { group: "a", who: "me", sym: "BTCUSD", side: 1, lev: 50, stake: 20.5, entry: 49400, sl: 49200, tp: 49800, gone: 0, cost: 0.0002 };
const PIECE = (tp) => ({ group: "f1", who: "Finch", sym: "GALAUSD", side: -1, lev: 10, stake: 2, entry: 0.0165, sl: 0.018, tp, gone: 0, cost: 0.0006 }), THREE = [0.016, 0.0155, 0.015].map(PIECE);
const usd = (v) => `${v < -0.005 ? "−" : v > 0.005 ? "+" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, now = (l, p) => usd(l.reduce((a, t) => a + Link.worth(t, p), 0));
const live = async (o, more) => { const p = await open(from(o), more); await p.vembit(SNAP, 100, 0.5, true); await p.run(300); return p; };
const see = async (p, k) => { await p.tile(k).scrollIntoViewIfNeeded(); await p.run(400); };
const has = (t, l) => { for (const w of l) assert.ok(t.includes(w), `${w} is in: ${t}`); }, urls = (p) => p.v(() => new URLSearchParams(window.__net.es.filter((x) => !x.shut).pop().url.split("?")[1]).get("s").split(","));

// What's open on the Trading Desk: a bot's trade, and one of your own from its Trade tab.
const BOT = { group: "p1", who: "EMA Trend Cross", sym: "BTCUSD", side: -1, lev: 3, stake: 198.16, entry: 49600, sl: 51670.18, tp: 0, gone: 0, cost: 0.0004 }, OWN = { group: "t1", who: "me", sym: "ETHUSD", side: 1, lev: 5, stake: 100, entry: 1570, sl: 1412.5, tp: 0, gone: 0, cost: 0.0004 }, DESK = "z9Y8x7W6v5U4t3S2r1Q0po";
const desk = (o) => from(Object.assign({ desk: true, id: DESK }, o));

test.describe("Opened from the Trading Desk", { concurrency: 4 }, () => {
  test("what's open there is in a tile of its own at the front, each bot by its name, with what it's worth right now and whose money it is", on, async () => {
    const p = await open(desk({ sym: "ETHUSD", trades: [BOT, OWN] })); await p.vembit(SNAP, 100, 0.5, true); await p.run(300); const say = () => p.say("desk"); assert.equal((await p.kinds())[0], "desk"); assert.equal(await p.v(() => location.hash), "#ETHUSD"); assert.ok(!(await p.kinds()).includes("trades"), "Haul hasn't said anything");
    has(await say(), ["Trading Desk", "EMA Trend Cross: short 3x, $198.16 in at 49,600.00", now([BOT], SNAP.BTCUSD), "Stop 51,670.18", now([BOT], 51670.18), "No target", "Your paper trade: long 5x, $100.00 in at 1,570.00", now([OWN], SNAP.ETHUSD), "2 trades", usd(Link.worth(BOT, SNAP.BTCUSD) + Link.worth(OWN, SNAP.ETHUSD)), "Pretend money", "As of 3:11 p.m. on the Trading Desk", "by its own rule"]); assert.doesNotMatch(await say(), /Balance|Play money|Haul/);
    await p.vembit({ BTCUSD: 49300 }); await p.run(300); has(await say(), [now([BOT], 49300)]); assert.equal(await p.tile("desk").locator(".foot a").getAttribute("href"), `https://claude.ai/artifact/${DESK}#factory`); assert.equal(await p.tile("desk").locator(".foot a").innerText(), "Open the Trading Desk");
    await see(p, "plan"); assert.equal(await p.tile("plan").locator("input[name=bal]").inputValue(), "100", "there's no balance in it"); await p.page.reload(); await p.run(400); await p.vembit(SNAP, 100, 0.5, true); await p.run(1500); await see(p, "desk"); has(await say(), ["EMA Trend Cross", "2 trades"]); await p.done();
  });

  test("Haul's trades and the Desk's never mix, and a trade sized up here goes back to the app that opened this page last", on, async () => {
    const p = await live({ trades: [MINE] }), go = async (h) => { await p.v((x) => { location.hash = x; }, h); await p.run(500); await see(p, "trades"); }, to = async () => { await see(p, "plan"); return p.tile("plan").locator("a.send").getAttribute("href"); }; assert.match(await to(), new RegExp(`/${ID}#fill-btcusd-`));
    await go(desk({ at: T0 - 9000, trades: [BOT] })); assert.deepEqual((await p.kinds()).slice(0, 2), ["desk", "trades"]); has(await p.say("trades"), ["Long 50x", `Balance now $${(100 + Link.worth(MINE, SNAP.BTCUSD)).toFixed(2)}`]); assert.doesNotMatch(await p.say("trades"), /EMA/); has(await p.say("desk"), ["EMA Trend Cross", "Pretend money"]); assert.doesNotMatch(await p.say("desk"), /Long 50x/);
    assert.match(await to(), new RegExp(`/${DESK}#fill-btcusd-long-20-10-`)); has(await p.say("plan"), ["Balance, from Haul"]); await see(p, "trades"); assert.match(await p.tile("trades").locator(".foot a").getAttribute("href"), new RegExp(`/${DESK}#coin-btcusd$`), "Haul is in there too"); await p.run(2000);
    await go(from({ at: T0 - 5000, trades: [] })); assert.match(await to(), new RegExp(`/${ID}#fill-btcusd-`)); await see(p, "trades"); has(await p.say("trades"), ["Nothing was open in Haul at 3:11 p.m."]); has(await p.say("desk"), ["EMA Trend Cross"]); assert.match(await p.tile("trades").locator(".foot a").getAttribute("href"), new RegExp(`/${ID}#coin-btcusd$`)); await p.done();
  });

  test("the charts show a bot's way in and its stop by its name, and your own paper trade as that", on, async () => {
    const own = Object.assign({}, OWN, { sym: "BTCUSD", entry: 49420, sl: 24900 }), p = await live({ trades: [MINE] }); await p.v((h) => { location.hash = h; }, desk({ at: T0 - 9000, trades: [BOT, own] })); await p.run(800); for (const k of ["chart", "candles"]) { await see(p, k); has(await p.tile(k).locator("canvas").getAttribute("aria-label"), ["You're in at 49,400.00", "EMA Trend Cross is in at 49,600.00, stop 51,670.18", "Your paper trade is in at 49,420.00"]); } await p.done();
  });

  test("a bot on real money says so, and real and pretend are never added up", on, async () => {
    const real = Object.assign({}, BOT, { group: "p9", who: "Supertrend Flip", sym: "ETHUSD", entry: 1590, sl: 1650, real: true }), p = await open(desk({ trades: [BOT, real] })); await p.vembit(SNAP, 100, 0.5, true); await p.run(300); has(await p.say("desk"), ["Supertrend Flip, real money: short 3x", now([real], SNAP.ETHUSD), "Real and pretend money"]); assert.doesNotMatch(await p.say("desk"), /2 trades/);
    const q = await open(desk({ trades: [real] })); await q.vembit(SNAP, 100, 0.5, true); await q.run(300); assert.match(await q.say("desk"), /Real money As of/); await q.done(); await p.done();
  });

  test("when a bot's trade gets to its stop it says whose, once, and only the tile you asked rings", on, async () => {
    const p = await live({ trades: [MINE] }); await p.v((h) => { location.hash = h; }, desk({ at: T0 - 9000, trades: [BOT] })); await p.run(500); await p.tap(p.tile("trades").locator(".ring")); const rang = () => p.v(() => window.__net.rang), one = await rang(); await p.vembit({ ETHUSD: 1577 }); await p.vembit({ BTCUSD: 51671 }); await p.run(300);
    has(await p.say("desk"), ["Got to its stop by 3:12 p.m.", now([BOT], 51670.18)]); has(await p.say("trades"), ["Got to its target"]); const two = await rang(); assert.equal(two - one, 8, "Haul's did, and that's the one that was asked to"); await p.done();
    const q = await open(desk({ trades: [BOT] })); await q.vembit(SNAP, 100, 0.5, true); await q.run(300); await q.vembit({ BTCUSD: 51671 }); await q.run(300); assert.match(await q.text("#toast"), /Bitcoin got to EMA Trend Cross's stop, 51,670\.18/); assert.equal(await q.v(() => window.__net.rang), 0); await q.done();
  });

  test("with nothing open there it says so, taken off it stays off, and another tab of this page hears about it", on, async () => {
    const p = await open(desk({ trades: [] })); await p.vembit(SNAP, 100, 0.5, true); await p.run(300); assert.ok(!(await p.kinds()).includes("desk")); await p.tap("#more"); await p.tap("#sheet [data-add=desk]", 300); has(await p.say("desk"), ["Nothing was open on the Trading Desk at 3:11 p.m."]);
    const q = await p.tab(desk({ at: T0 - 2000, trades: [BOT] })); await q.vembit(SNAP, 100, 0.5, true); await q.run(400); has(await p.say("desk"), ["EMA Trend Cross"]); await p.tap(p.tile("desk").locator(".dots")); await p.tap("#sheet [data-do=off]", 300); await p.v((h) => { location.hash = h; }, desk({ at: T0 - 1000, trades: [BOT, OWN] })); await p.run(400); assert.ok(!(await p.kinds()).includes("desk")); await p.done();
    const n = await open("", { grid: ["desk", "chart"] }); await n.vembit(SNAP, 100, 0.5, true); await n.run(300); has(await n.say("desk"), ["Open this page from the Trading Desk", "tap Prices"]); assert.ok(!(await n.tile("desk").locator(".foot a").isVisible())); await n.done();
  });

  test("it all fits and can be read and tapped with both on the page", on, async () => {
    const more = ["Bollinger Mean Reversion", "Liquidation Sweep Reclaim", "Learner machine learning"].map((who, i) => Object.assign({}, BOT, { group: "b" + i, who, sym: ["XAUUSD", "NAS100", "SOLUSD"][i], entry: [3630, 21000, 60][i], sl: [3700, 22000, 63][i], real: i === 2 }));
    for (const [w, h, scheme] of [[360, 900, "light"], [390, 844, "dark"], [1280, 800, "light"]]) {
      const p = await open(from({ trades: [MINE, ...THREE] }), { size: { width: w, height: h }, scheme }); await p.vembit(SNAP, 117, 0.5, true); await p.v((x) => { location.hash = x; }, desk({ at: T0 - 9000, trades: [BOT, OWN, ...more] })); await p.vembit(Object.assign({}, SNAP, { GALAUSD: 0.0162 }), 117, 0.5, true); await p.run(900); await fits(p, `${w} wide, ${scheme}`);
      const cut = await p.v(() => { const t = document.querySelector("[data-kind=desk]"), b = t.getBoundingClientRect(); return [...t.querySelectorAll(".sum,.say,a,li:first-child")].filter((e) => e.getClientRects().length && (e.getBoundingClientRect().bottom > b.bottom + 1 || e.scrollWidth > e.clientWidth + 1)).map((e) => e.className || e.tagName); }); assert.deepEqual(cut, [], `${w} wide`); if (process.env.SHOTS) await p.page.screenshot({ path: `${process.env.SHOTS}/desk-tile-${w}-${scheme}.png` }); await p.done();
    }
  });
});

test.describe("Opened from Haul", { concurrency: 4 }, () => {
  test("your trade is at the top of the grid with what it's worth right now, and the address keeps none of it", on, async () => {
    const p = await live({ trades: [MINE] }), say = () => p.say("trades"); assert.equal((await p.kinds())[0], "trades"); assert.equal(await p.v(() => location.hash), "#BTCUSD");
    has(await say(), ["Bitcoin", "Long 50x, $20.50 in at 49,400.00", now([MINE], SNAP.BTCUSD), "Stop 49,200.00", now([MINE], 49200), "$230.12 away", "Target 49,800.00", now([MINE], 49800), "$369.88 away", "As of 3:11 p.m. in Haul", `Balance now $${(100 + Link.worth(MINE, SNAP.BTCUSD)).toFixed(2)}`]);
    await p.vembit({ BTCUSD: 49510 }); has(await say(), [now([MINE], 49510)]); await p.run(300); has(await say(), ["$310.00 away", "$290.00 away"]); const at = await p.v(() => { const r = document.querySelector(".rope"); return [r.style.getPropertyValue("--e"), r.querySelector(".now").style.left]; }); assert.deepEqual(at.map((x) => Math.round(parseFloat(x) * 10) / 10), [33.3, 51.7], "the way in, and where it is between the stop and the target");
    assert.deepEqual(await p.asked(/20\.5|49400|104/), [], "none of it goes anywhere"); await p.done();
  });

  test("a reload, or a visit without Haul, still has them, and says how old they are", on, async () => {
    const p = await live({ trades: [MINE] }); await p.page.reload(); await p.run(400); await p.vembit(SNAP, 100, 0.5, true); await p.run(1500); has(await p.say("trades"), ["Bitcoin", now([MINE], SNAP.BTCUSD), "As of 3:11 p.m."]); assert.deepEqual((await p.kinds()).filter((k) => k === "trades").length, 1);
    await p.skip(3600000 * 26); await p.page.reload(); await p.run(400); await p.vembit(SNAP, 100, 0.5, true); await p.run(1500); assert.match(await p.say("trades"), /As of Saturday, 3:11 p\.m\./); assert.match(await p.say("trades"), /may have closed/); await p.done();
  });

  test("the pieces of one idea are one row, with a mark for each price it buys back at, and one that's been reached is counted", on, async () => {
    const p = await live({ trades: [MINE, ...THREE] }), row = () => p.tile("trades").locator("li").nth(1).innerText().then((x) => x.replace(/\s+/g, " ")); await p.vembit({ GALAUSD: 0.0162 }); await p.run(300); assert.equal(await p.tile("trades").locator("li").count(), 2);
    has(await row(), ["Gala", "Finch: short 10x, $6.00 in 3 pieces at 0.016500", now(THREE, 0.0162), "Stop 0.018000", "Last target 0.015000"]); assert.equal(await p.tile("trades").locator("li").nth(1).locator(".rope .t").count(), 2, "the two before the last"); has(await p.say("trades"), ["2 trades", usd(Link.worth(MINE, SNAP.BTCUSD) + THREE.reduce((a, t) => a + Link.worth(t, 0.0162), 0))]);
    await p.vembit({ GALAUSD: 0.0159 }); await p.vembit({ GALAUSD: 0.0162 }); await p.run(300); has(await row(), ["2 of 3 pieces left", usd(Link.worth(THREE[0], 0.016) + 2 * Link.worth(THREE[0], 0.0162))]); assert.match(await p.text("#toast"), /Gala got to Finch's target, 0\.016000/); await p.done();
  });

  test("once the price gets to its stop it's over: it says so, its result stands still, and it's still so after a reload", on, async () => {
    const p = await live({ trades: [MINE] }), say = () => p.say("trades"); await p.vembit({ BTCUSD: 49199 }); await p.run(300); has(await say(), ["Got to its stop by 3:12 p.m., so it should be closed", now([MINE], 49200)]); assert.match(await p.text("#toast"), /Bitcoin got to your stop, 49,200\.00/); assert.equal(await p.v(() => window.__net.rang), 0, "it only rings if you asked");
    await p.vembit({ BTCUSD: 49600 }); await p.run(300); has(await say(), [now([MINE], 49200)]); assert.equal(await p.tile("trades").locator(".rope").count(), 0); await p.page.reload(); await p.run(400); await p.vembit({ BTCUSD: 49600 }, 100, 0.5, true); await p.run(300); has(await say(), ["Got to its stop by 3:12 p.m.", now([MINE], 49200)]); await p.done();
  });

  test("it rings when one gets to its stop or its target if you asked it to, even in a tab you can't see", on, async () => {
    const p = await live({ trades: [MINE] }), rang = () => p.v(() => window.__net.rang), ring = p.tile("trades").locator(".ring"); assert.equal(await ring.getAttribute("aria-pressed"), "false"); await p.tap(ring); await p.run(300); assert.equal(await ring.getAttribute("aria-pressed"), "true"); const one = await rang(); assert.ok(one > 0, "you hear what it sounds like"); assert.equal(await p.v(() => window.__net.lit), 1, "the screen stays on");
    await p.v(() => window.__hide(true)); await p.run(200); assert.equal(await p.v(() => window.__net.es.filter((x) => !x.shut).length), 1, "it goes on listening"); await p.vembit({ BTCUSD: 49801 }); assert.ok((await rang()) > one); await p.v(() => window.__hide(false)); await p.run(300); assert.match(await p.text("#toast"), /Bitcoin got to your target, 49,800\.00/); assert.equal(await p.v(() => window.__net.lit), 0, "nothing's left to wait for"); await p.done();
  });

  test("a trade with no stop says where it's wiped out, and one opened outside Haul says so", on, async () => {
    const p = await live({ trades: [Object.assign({}, MINE, { sl: 0, gone: 48000, tp: 0 }), Object.assign({}, MINE, { group: "b", who: "out", sym: "ETHUSD", entry: 1570, sl: 0, tp: 1600 })] }), l = await p.tile("trades").locator("li").allInnerTexts(); has(l[0].replace(/\s+/g, " "), ["No stop. Wiped out at 48,000.00", "$1,430 away", "No target"]); has(l[1].replace(/\s+/g, " "), ["Ethereum", "Outside Haul: long 50x", "No stop", "Target 1,600.00"]); assert.equal(await p.tile("trades").locator(".rope").count(), 0, "nothing to stretch it between"); await p.done();
  });

  test("play money says it's play money, and a loss there stops at what went in", on, async () => {
    const p = await live({ real: false, trades: [Object.assign({}, MINE, { sl: 0, gone: 0, tp: 0, cost: 0.0004 })] }); assert.match(await p.say("trades"), /Play money/); await p.vembit({ BTCUSD: 40000 }); await p.run(300); has(await p.say("trades"), ["−$20.50"]); await p.done();
  });

  test("the live chart and the candles show your way in, your stop and your target", on, async () => {
    const say = async (k) => { await see(p, k); return p.tile(k).locator("canvas").getAttribute("aria-label"); }, orange = (k) => p.v((k) => { const c = document.querySelector(`[data-kind=${k}] canvas`), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] === 184 && d[i + 1] === 90 && d[i + 2] === 0 && d[i + 3] === 255) n++; return n; }, k);
    let p = await live({ trades: [Object.assign({}, MINE, { sl: 49425 })] }); await p.run(800); for (const k of ["chart", "candles"]) has(await say(k), ["You're in at 49,400.00", "stop 49,425.00", "target 49,800.00"]); assert.ok((await orange("chart")) > 60, "the stop is in view, so there's a line at it"); await p.tap("#strip [data-s=ETHUSD]", 600); assert.doesNotMatch(await say("chart"), /You're in/); await p.done();
    p = await live({ trades: [MINE] }); await p.run(800); assert.equal(await orange("chart"), 0, "the scale isn't stretched to fit one that's far away"); await p.vembit({ BTCUSD: 49801 }); await p.run(800); assert.doesNotMatch(await say("chart"), /You're in/, "it's over"); await p.done();
  });

  test("Trade size takes your balance from Haul, and one tap fills in Haul's ticket", on, async () => {
    const p = await live({ trades: [MINE] }), t = p.tile("plan"), a = t.locator("a.send"); await see(p, "plan"); assert.equal(await t.locator("input[name=bal]").inputValue(), "104.5"); has(await p.say("plan"), ["Balance, from Haul", "$20.90"]); const x = M.plan({ bal: 104.5, share: 20, lev: 10, side: 1, risk: 50, p: SNAP.BTCUSD });
    const u = await a.getAttribute("href"); assert.ok(u.startsWith(`https://claude.ai/artifact/${ID}#fill-btcusd-long-20-10-`), u); assert.ok(Math.abs(Link.read(u).stop - x.stop) < 0.01); assert.equal(await a.getAttribute("rel"), "noopener"); assert.equal(await a.getAttribute("target"), "_blank"); assert.equal(await a.innerText(), "Fill in Haul's ticket");
    await p.tap(t.locator("label", { hasText: "Short" }), 300); assert.match(await a.getAttribute("href"), /#fill-btcusd-short-20-10-/); await t.locator("input[name=bal]").fill("250"); await p.run(300); has(await p.say("plan"), ["Your balance"]); await t.locator("input[name=bal]").fill("5"); await p.run(300); assert.ok(!(await a.isVisible()), "too small for Vembit, so there's nothing to hand over");
    const q = await live({ bal: 0, rest: 0 }); await see(q, "plan"); assert.equal(await q.tile("plan").locator("input[name=bal]").inputValue(), "100", "an empty account leaves what's there to plan with"); await q.done(); const n = await open(""); await n.vembit(SNAP, 100, 0.5, true); await see(n, "plan"); assert.ok(!(await n.tile("plan").locator("a.send").isVisible()), "it doesn't know where Haul is"); await n.done(); await p.done();
  });

  test("if Haul opens without the trade, the same thing can be copied and pasted there", on, async () => {
    const p = await live({}), a = p.tile("plan").locator("a.send"); await see(p, "plan"); await p.v(() => { window.__copied = []; Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { window.__copied.push(t); } }, configurable: true }); document.addEventListener("click", (e) => { if (e.target.closest("a.send")) e.preventDefault(); }); }); const u = await a.getAttribute("href"); await p.tap(a, 200); assert.match(await p.text("#toast"), /If Haul opens without it, paste it in Haul's amount box/); await p.tap("#toast button", 200); assert.deepEqual(await p.v(() => window.__copied), [u]); assert.match(await p.text("#toast"), /Copied/); await p.done();
  });

  test("a coin whose gap Haul has seen is counted at what it really costs, everywhere", on, async () => {
    const p = await open(from({ sym: "DYMUSD", gaps: { DYMUSD: 0.00002 } }), { cfg: { base: { BTCUSDT: 49430, DYMUSDT: 0.02 } } }); await p.vembit(Object.assign({}, SNAP, { DYMUSD: 0.02 }), 100, 0.5, true); for (let i = 1; i < 8; i++) { await p.run(900); await p.vembit({ DYMUSD: 0.02 + i * 1e-6 }); } await p.run(300); assert.match(await p.say("room"), /Vembit's gap takes 0\.200%/); await see(p, "plan"); await p.vembit({ DYMUSD: 0.02 }); await p.run(300); has(await p.say("plan"), ["Gap, in and out", `$${(209 * 0.002).toFixed(2)}`, "Covers the gap"]); await see(p, "book"); assert.match(await p.say("book"), /before the gap's covered/); await see(p, "chart"); assert.match(await p.tile("chart").locator("canvas").getAttribute("aria-label"), /0\.2% covers the gap/);
    const q = await open("#DYMUSD", { cfg: { base: { BTCUSDT: 49430, DYMUSDT: 0.02 } } }); await q.vembit(Object.assign({}, SNAP, { DYMUSD: 0.02 }), 100, 0.5, true); await see(q, "plan"); has(await q.say("plan"), ["Fee, in and out", "may cost more to trade"]); await q.tap("#strip [data-s=BTCUSD]", 400); assert.doesNotMatch(await q.say("plan"), /may cost more/); await q.done(); await p.done();
  });

  test("take the tile off and it stays off: the next link only brings the numbers", on, async () => {
    const p = await live({ trades: [MINE] }), again = async (o) => { await p.v((h) => { location.hash = h; }, from(o)); await p.run(400); }; await p.tap(p.tile("trades").locator(".dots")); await p.tap("#sheet [data-do=off]", 300); assert.ok(!(await p.kinds()).includes("trades")); await again({ sym: "SOLUSD", at: T0 - 5000, bal: 300, trades: [MINE] }); assert.ok(!(await p.kinds()).includes("trades")); assert.equal(await p.v(() => location.hash), "#SOLUSD"); assert.equal(await p.text("#price"), "60.180"); assert.equal(await p.tile("plan").locator("input[name=bal]").inputValue(), "300");
    await p.tap("#more"); await p.tap("#sheet [data-add=trades]", 300); has(await p.say("trades"), ["Bitcoin"]); await again({ sym: "SOLUSD", at: T0 - 1000, bal: 301, trades: [] }); assert.equal(await p.v(() => location.hash), "#SOLUSD", "the address is cleaned even when the market is already the one on top"); has(await p.say("trades"), ["Nothing was open in Haul at 3:11 p.m."]); await p.done();
  });

  test("with nothing open there's no tile for it, and added by hand it says how to fill it", on, async () => {
    const p = await live({}); assert.ok(!(await p.kinds()).includes("trades")); await p.done(); const q = await open("", { grid: ["trades", "chart"] }); await q.vembit(SNAP, 100, 0.5, true); await q.run(300); assert.match(await q.say("trades"), /Open this page from Haul/); assert.ok(!(await q.tile("trades").locator(".ring").isVisible())); assert.ok(!(await q.tile("trades").locator("a").isVisible())); await q.done();
  });

  test("the markets you're in are followed whatever else is on the page, and never more than Vembit allows", on, async () => {
    const far = ["GALAUSD", "WLDUSD", "ETCUSD", "JUPUSD", "ARBUSD"], pins = ["AXSUSD", "SANDUSD", "APEUSD", "GMTUSD", "OPUSD", "INJUSD", "SEIUSD", "TIAUSD", "LDOUSD"], t = far.map((sym, i) => Object.assign({}, PIECE(0.01), { sym, group: i })), grid = ["chart", ...pins.map((sym) => ({ kind: "price", sym }))];
    const p = await open(from({ sym: "FILUSD", trades: t }), { grid }), l = await urls(p); assert.equal(l.length, 24); assert.ok(l.includes("FILUSD") && far.every((s) => l.includes(s)), l.join()); const n = await p.v(() => window.__net.es.length); await p.run(5000); assert.equal(await p.v(() => window.__net.es.length), n, "it isn't calling again and again for what doesn't fit"); await p.vembit({ GALAUSD: 0.0162 }, 100, 0.5, true); await p.run(300); has(await p.say("trades"), ["Gala"]); await p.done();
  });

  test("a second tab from Haul brings the first one up to date, and neither undoes the other", on, async () => {
    const p = await live({ trades: [MINE] }), q = await p.tab(from({ at: T0 - 2000, bal: 222, trades: [Object.assign({}, MINE, { sym: "ETHUSD", entry: 1570, sl: 1500, tp: 1700 })] })); await q.vembit(SNAP, 100, 0.5, true); await q.run(400); has(await q.say("trades"), ["Ethereum"]); has(await p.say("trades"), ["Ethereum"]); assert.equal(await p.tile("plan").locator("input[name=bal]").inputValue(), "222");
    await q.tap("#more"); await q.tap("#sheet [data-add=notes]", 300); await q.tile("notes").locator("textarea").fill("Stop first."); await q.run(700); assert.equal((await p.kinds()).pop(), "notes"); assert.equal(await p.tile("notes").locator("textarea").inputValue(), "Stop first."); await p.tap(p.tile("chart").locator("label", { hasText: "15 s" }), 300); assert.deepEqual((await p.saved()).tiles.map((t) => t.kind), await q.kinds(), "nothing was lost"); await p.done();
  });

  test("a link that's broken or made up does no harm", on, async () => {
    for (const h of ["#%", "#%E0%A4%A", "#<img src=x onerror=window.__bad=1>", "#NOSUCHUSD", "#BTCUSD~1~r~5~5~zzzz~0~x_y_z"]) { const p = await open(h); await p.vembit(SNAP, 100, 0.5, true); assert.equal(await p.text("#price"), "49,430.12", h); assert.equal(await p.v(() => location.hash), "#BTCUSD"); assert.equal(await p.v(() => window.__bad), undefined); await p.done(); }
    const p = await live({ trades: [Object.assign({}, MINE, { sym: "MADEUPMARKETUSD" }), MINE] }); assert.ok(!(await urls(p)).includes("MADEUPMARKETUSD"), "Vembit would turn down the whole line for it"); has(await p.say("trades"), ["MADEUPMARKET", "no live price"]); await p.done();
  });

  test("when Vembit's prices stop, so do the results, and it says so", on, async () => {
    const p = await live({ trades: [MINE] }); for (let i = 0; i < 9; i++) { await p.run(1000); await p.v(() => window.__net.es.filter((x) => !x.shut).forEach((x) => x.emit("error"))); } assert.match(await p.say("trades"), /No prices from Vembit right now/); await p.done();
  });

  test("it all fits and can be read and tapped, with one trade or many, on phones and a computer", on, async () => {
    const big = Object.assign({}, MINE, { stake: 12345.67, lev: 1000, entry: 149400, sl: 149200, tp: 149800, who: "out" }), many = [MINE, ...THREE, big, ...["DOGEUSD", "1000PEPEUSD", "XAUUSD", "SOLUSD", "XRPUSD"].map((sym, i) => Object.assign({}, MINE, { group: "m" + i, who: ["Rook", "Quincy", "Lowell", "Marlow", "Thorne"][i], sym, entry: { DOGEUSD: 0.049, "1000PEPEUSD": 0.00386, XAUUSD: 3630, SOLUSD: 60, XRPUSD: 0.8 }[sym], sl: 0, tp: 0 }))];
    for (const [w, h, scheme, trades] of [[360, 900, "light", [MINE]], [390, 844, "dark", [MINE, ...THREE]], [360, 900, "dark", [big, MINE, ...THREE]], [390, 844, "light", many], [1280, 800, "light", many]]) {
      const p = await open(from({ trades, bal: 123456.78, rest: 120000 }), { size: { width: w, height: h }, scheme }); await p.vembit(Object.assign({}, SNAP, { GALAUSD: 0.0162, "1000PEPEUSD": 0.0038688, BTCUSD: 149430.12 }), 117, 0.5, true); await p.run(900); await fits(p, `${w} wide, ${scheme}, ${trades.length} trades`);
      const cut = await p.v(() => { const t = document.querySelector("[data-kind=trades]"), b = t.getBoundingClientRect(); return [...t.querySelectorAll(".sum,.say,a,li:first-child")].filter((e) => e.getClientRects().length && (e.getBoundingClientRect().bottom > b.bottom + 1 || e.scrollWidth > e.clientWidth + 1)).map((e) => e.className || e.tagName); }); assert.deepEqual(cut, [], `${w} wide, ${trades.length} trades`); await p.done();
    }
  });
});
