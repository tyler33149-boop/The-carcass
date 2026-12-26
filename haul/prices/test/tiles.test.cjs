// What each tile on the grid shows, on a phone, with stand-ins for Vembit and Binance.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { on, fits, open, SNAP, T0 } = require("./window.cjs");
const G = require("../site/grid.js"), F = require("../site/feed.js"), M = require("../site/sums.js");
const ink = (p, k) => p.v((k) => { const c = document.querySelector(`[data-kind=${k}] canvas`), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; }, k);
const live = async (grid, o = {}) => { const p = await open(o.hash || "", Object.assign({ grid }, o)); await p.vembit(SNAP, 100, 0.5, true); await p.run(700); return p; };

test.describe("The tiles", { concurrency: 4 }, () => {
  test("Candles: hours of bars from Binance, the live price in the last one, and how long until it closes", on, async () => {
    const p = await live(["candles"], { cfg: { wide: 0.002 } }), say = () => p.tile("candles").locator("canvas").getAttribute("aria-label"); assert.deepEqual(await p.asked(/klines/), ["https://data-api.binance.vision/api/v3/klines?symbol=BTCUSDT&interval=5m&limit=150"]);
    assert.ok((await ink(p, "candles")) > 2000, "there are bars on it"); assert.match(await say(), /^Bitcoin in 5-minute bars/); assert.match(await say(), /highest 49,479\.43/); assert.match(await p.say("candles"), /Closes in 2:5\d/); await p.vembit({ BTCUSD: 49600 }); await p.run(400); assert.match(await say(), /highest 49,600\.00/);
    await p.tap(p.tile("candles").locator("label", { hasText: "1h" }), 700); assert.match((await p.asked(/klines/)).pop(), /interval=1h/); assert.match(await say(), /1-hour bars/); assert.equal((await p.saved()).tiles[0].o.tf, "1h"); assert.match(await p.say("candles"), /Closes in 47:5\d/);
    const b = await p.tile("candles").locator("canvas").boundingBox(); await p.page.mouse.move(b.x + b.width * 0.4, b.y + 80); await p.page.mouse.down(); await p.run(100); assert.match(await p.tile("candles").locator(".read").innerText(), /High 49,479\.43.*Low 49,380\.57/s); await p.page.mouse.up(); await p.run(100); assert.ok(!(await p.tile("candles").locator(".read").isVisible())); await p.done();
  });

  test("Candles: gold isn't on Binance, so its bars grow from the live price, and it says so", on, async () => {
    const p = await live(["candles"], { hash: "#XAUUSD" }); assert.match(await p.say("candles"), /Binance doesn't have this one, so its bars start from when you opened the page/); await p.vembit({ XAUUSD: 3640 }); await p.run(400); assert.match(await p.tile("candles").locator("canvas").getAttribute("aria-label"), /highest 3,640\.00/); assert.deepEqual(await p.asked(/klines/), []); await p.done();
    const q = await live(["candles"], { cfg: { noAsk: true } }); assert.match(await q.say("candles"), /Can't reach Binance/); await q.v(() => { window.__net.cfg.noAsk = false; }); await q.run(5000); assert.match(await q.say("candles"), /Closes in/); await q.done();
  });

  test("Order book: what's waiting on each side, in steps that reach past the fee, and what has to trade before it's covered", on, async () => {
    const p = await live(["book"]), rows = async (c) => (await p.tile("book").locator(`.${c} li`).allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim()), up = (await rows("asks")).reverse(), dn = await rows("bids"); await p.run(2000);
    assert.equal(up[0], "49,440 $20K"); assert.equal(dn[0], "49,420 $20K"); assert.equal(up.length, dn.length); assert.ok(up.length >= 5); assert.match(await p.say("book"), /49,430\.00 Binance/, "the middle is from the same moment as the rows around it"); assert.match(await p.say("book"), /▲ \$40K/); assert.match(await p.say("book"), /▼ \$40K/);
    assert.equal(await p.v(() => [...document.querySelectorAll("[data-kind=book] .asks li")].reverse().findIndex((e) => e.classList.contains("fee"))), 1, "the line is where the fee is covered"); assert.ok((await p.asked(/limit=500/)).length >= 1, "the first answer didn't reach the last row, so it asked for more"); await p.done();
    const n = await live([{ kind: "book", size: "tall" }], { size: { width: 360, height: 844 } }); assert.ok((await n.v(() => document.querySelector(".mid").offsetHeight)) < 40, "the middle fits on one line in half a phone"); assert.match(await n.say("book"), /49,430\.00 Binance/); await n.done();
    const q = await live(["book"], { hash: "#XAUUSD" }); assert.match(await q.say("book"), /Binance doesn't trade this one/); assert.deepEqual(await q.asked(/depth/), []); await q.done();
  });

  test("Buyers and sellers: who's trading right now and the biggest trades", on, async () => {
    const p = await live(["flow"]), say = () => p.say("flow"); assert.match(await say(), /Connecting to Binance/); await p.binance("BTCUSDT", 49430, 78, 2); await p.binance("BTCUSDT", 49430, 78, 1, true); await p.binance("BTCUSDT", 49430, 78, 0.1); await p.run(400);
    assert.match(await say(), /\$104K bought/); assert.match(await say(), /\$49K sold/); assert.match(await say(), /68%/); const l = (await p.tile("flow").locator("li").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim()); assert.match(l[0], /^▲ \$99K 3:12:0\d/); assert.match(l[1], /^▼ \$49K/); assert.match(await say(), /Counting since 3:12:0\d/);
    await p.skip(58000); await p.skip(5000); assert.doesNotMatch(await say(), /\$99K/, "a minute later they're not part of the last minute"); await p.tap(p.tile("flow").locator("label", { hasText: "5 min" }), 400); assert.match(await say(), /\$99K/);
    await p.tap("#strip [data-s=SOLUSD]"); await p.still(); await p.run(400); assert.match(await say(), /No trades yet/, "the ticker says the line is up, so it's Solana that's quiet"); await p.done();
  });

  test("Buyers and sellers: on a market of its own it opens one more line to Binance, and hangs up when it's gone", on, async () => {
    const talk = async (n) => { for (let i = 0; i < n; i++) { await p.skip(4000); await p.still(); } };
    const lines = () => p.v(() => window.__net.ws.filter((x) => /binance/.test(x.url) && !x.shut).map((x) => x.url.split("streams=")[1])), p = await live([{ kind: "flow", sym: "ETHUSD" }, "chart"]); assert.deepEqual(await lines(), ["btcusdt@miniTicker/btcusdt@aggTrade", "btcusdt@miniTicker/ethusdt@aggTrade"]);
    await p.binance("ETHUSDT", 1576, 78, 10, true); await p.run(400); assert.match(await p.say("flow"), /\$16K sold/); await p.tap("#strip [data-s=ETHUSD]", 400); await talk(5); assert.deepEqual(await lines(), ["btcusdt@miniTicker/ethusdt@aggTrade"], "the top is bringing it in now"); assert.match(await p.say("flow"), /\$16K/, "and nothing it heard is forgotten");
    await p.tap("#strip [data-s=SOLUSD]", 400); assert.equal((await lines()).length, 2); await p.tap(p.tile("flow").locator(".dots")); await p.tap("#sheet [data-do=off]"); await talk(5); assert.equal((await lines()).length, 1); await p.done();
  });

  test("Room for the fee: how far it moved over a minute, five, fifteen and an hour, against the fee", on, async () => {
    const p = await live(["room"], { cfg: { wide: 0.002 } }); for (let i = 0; i < 33; i++) { await p.vembit({ BTCUSD: 49430.12 + (i % 2) * 8 }); await p.skip(1920); } const t = await p.say("room"); assert.match(t, /It moved \$8\.00 in the last minute/); assert.match(t, /1 min \$8\.00 .*1 hour \$98\.86/);
    const bars = await p.v(() => [...document.querySelectorAll("[data-kind=room] .lane")].map((e) => [e.querySelector(".bar").getBoundingClientRect().width / e.querySelector(".rail").getBoundingClientRect().width, e.querySelector(".mark").getBoundingClientRect().left])); assert.ok(bars[0][0] < bars[3][0] / 8); assert.equal(new Set(bars.map((x) => Math.round(x[1]))).size, 1, "the fee is one line down all of them"); await p.done();
    const q = await live([{ kind: "room", size: "small" }], { cfg: { wide: 0.002 } }); await q.run(500); assert.match(await q.say("room"), /5\.0×.*the fee, in the last 15 minutes/); await q.done();
  });

  test("Trade size: what to put in, what the fee takes, where to stop, and what's behind it if you don't", on, async () => {
    const p = await live(["plan"]), say = () => p.say("plan"), x = M.plan({ bal: 100, share: 20, lev: 10, side: 1, risk: 50, p: SNAP.BTCUSD }); let t = await say();
    for (const w of ["$20.00", "$200", "$0.08", "0.4%", F.px(x.even), F.px(x.stop), "$10.00", F.px(SNAP.BTCUSD * (1 - x.gone)), "whole $100"]) assert.ok(t.includes(w), `${w} is in: ${t}`);
    const bal = p.page.locator("[data-kind=plan] input[name=bal]"); await bal.fill("250.50"); await p.run(300); assert.match(await say(), /\$50\.10/); assert.equal((await p.saved()).tiles[0].o.bal, 250.5); await p.tap(p.tile("plan").locator("label", { hasText: "Short" }), 300); const y = M.plan({ bal: 250.5, share: 20, lev: 10, side: -1, risk: 50, p: SNAP.BTCUSD }); assert.ok(y.stop > SNAP.BTCUSD); assert.ok((await say()).includes(F.px(y.stop)));
    await p.tile("plan").locator("select").selectOption("1000"); await p.run(300); assert.match(await say(), /40% of what you put in/); await p.tap(p.tile("plan").locator("label", { hasText: "25%" }), 300); assert.match(await say(), /The fee alone takes more than that/);
    await bal.fill("9"); await p.run(300); assert.match(await say(), /Vembit's smallest trade is \$2/); await bal.fill("abc"); await p.run(300); assert.match(await say(), /Type in your balance/); assert.ok(!(await p.asked(/250|abc/)).length, "what you type goes nowhere"); await p.done();
  });

  test("Trade size: it counts how often the price has gone as far as the stop, and knows gold has no fee to show", on, async () => {
    const p = await live([{ kind: "plan", o: { lev: 1000, risk: 100 } }], { cfg: { wide: 0.0013 } }); await p.run(400); assert.match(await p.say("plan"), /60 of the last 60 minutes went that far/); await p.tile("plan").locator("select").selectOption("10"); await p.run(300); assert.match(await p.say("plan"), /None of the last 60 minutes went that far/); await p.done();
    const q = await live(["plan"], { hash: "#XAUUSD" }); assert.match(await q.say("plan"), /gap between its buy and sell prices/); await q.done();
  });

  test("Movers: the biggest rises and falls, and a tap puts one at the top", on, async () => {
    const p = await live(["movers"], { cfg: { moved: { PEPEUSDT: 12.5, SOLUSDT: 8.2, ETHUSDT: -4.5 } } }), t = await p.say("movers"); assert.match(t, /1000PEPE \+12\.5%.*SOL \+8\.2%/); assert.match(t, /ETH −4\.5%/); assert.equal((await p.asked(/ticker\?windowSize=15m/)).length, 2);
    await p.tap(p.tile("movers").locator("label", { hasText: "1 hour" }), 500); assert.ok((await p.asked(/windowSize=1h/)).length); await p.tap(p.tile("movers").locator("[data-s=SOLUSD]")); assert.equal(await p.text("#price"), "60.180"); await p.done();
  });

  test("on a big screen the header lines up with the grid, and a narrow tile that's wide enough there uses all of its height", on, async () => {
    const rows = (p) => p.v(() => document.querySelectorAll("[data-kind=movers] .cols ol")[0].children.length), left = (p, s) => p.v((s) => { const e = document.querySelector(s), b = e.getBoundingClientRect(); return b.left + parseFloat(getComputedStyle(e).paddingLeft) * (s === "#mine" ? 1 : 0); }, s);
    const p = await live([{ kind: "movers", size: "tall" }], { size: { width: 1720, height: 900 } }); assert.equal(await rows(p), 6, "side by side"); assert.equal(await left(p, "h1"), await left(p, "#mine")); await p.done(); const q = await live([{ kind: "movers", size: "tall" }]); assert.equal(await rows(q), 3, "one above the other"); await q.done();
  });

  const MIN = 60000;
  test("Jumps: a lone coin that jumped, where to sell it, where to stop, where to buy it back, and how it's done since", on, async () => {
    const p = await live(["jumps", "chart"], { cfg: { most: 60, hops: { GALAUSDT: [[T0 - 20 * MIN, 1.09]], DYMUSDT: [[T0 - 600 * MIN, 1.08], [T0 - 500 * MIN, 0.9]] } } }); assert.match(await p.say("jumps"), /^Reading the last few days of 150 coins\. [1-9]\d* so far\.$/); await p.v(() => { window.__net.cfg.most = Infinity; }); await p.run(2000); const t = await p.say("jumps");
    assert.match(t, /2 in the last 24 hours, averaging \+2\.\d% each\./, "one hasn't moved yet and the other made 5%"); assert.match(t, /calm/i); assert.match(t, /Next look at 3:15/); assert.match(t, /GALA up 9\.\d% in 30 minutes 3:00 p\.m\./); assert.match(t, /Sell short near 0\.0175\d+, stop at 0\.0224\d+\. Buy back a third at 0\.0170\d+, 0\.0165\d+ and 0\.0159\d+\./); assert.match(t, /DYM up 8\.\d% in 30 minutes/); assert.match(t, /All bought back \+5\.\d%/);
    assert.match(t, /\$85, \$226 and \$683/, "and what it did in tests, the losing year too"); await p.tap(p.tile("jumps").locator("[data-s=GALAUSD]")); assert.equal(await p.page.locator("#pick").inputValue(), "GALAUSD"); await p.done();
  });

  test("Jumps: none is a fine answer, and when everything moves at once it says why it's sitting out", on, async () => {
    const p = await live(["jumps"], { cfg: { hops: {} } }); await p.run(4000); assert.match(await p.say("jumps"), /No jumps in the last 24 hours/); await p.done();
    const q = await live(["jumps"], { cfg: { hops: { all: [[T0 - 20 * MIN, 0.93]] } } }); await q.run(4000); assert.match(await q.say("jumps"), /The whole market is falling, so fewer jumps count right now\./); await q.done();
    const r = await live(["jumps"], { cfg: { noAsk: true } }); await r.run(1500); assert.match(await r.say("jumps"), /Can't reach Binance/); await r.done();
  });

  test("Jumps: it rings when a new one turns up, if you asked it to, even scrolled away or in a tab you can't see", on, async () => {
    const at = Date.UTC(2026, 11, 26, 20, 14), p = await live(["jumps", "chart", "log", "log"], { cfg: { hops: { DYMUSDT: [[T0 - 600 * MIN, 1.08]], GALAUSDT: [[at, 1.09]], BLURUSDT: [[at + 15 * MIN, 1.07]] } } }), rang = () => p.v(() => window.__net.rang), on = p.tile("jumps").locator(".ring"); await p.run(4000); assert.equal(await rang(), 0);
    assert.equal(await on.getAttribute("aria-pressed"), "false"); await p.tap(on); assert.equal(await on.getAttribute("aria-pressed"), "true"); assert.equal((await p.saved()).tiles[0].o.ring, true); const one = await rang(); assert.ok(one > 0, "you hear what it sounds like"); assert.equal(await p.v(() => window.__net.lit), 1, "the screen stays on"); await p.v(() => scrollTo(0, 3000)); await p.run(300);
    await p.skip(150000); await p.run(300); assert.equal(await rang(), one, "the quarter-hour isn't over"); await p.skip(26000); await p.run(5000); const two = await rang(); assert.ok(two > one); assert.match(await p.text("#toast"), /GALA jumped 9\.\d% in 30 minutes/); await p.run(40000); assert.equal(await rang(), two, "once each");
    await p.v(() => window.__hide(true)); await p.run(200); await p.skip(800000); for (let i = 0; i < 5; i++) { await p.skip(59000); await p.run(1000); await p.v(() => new Promise((r) => { const c = new MessageChannel(); let n = 0; c.port1.onmessage = () => (++n > 200 ? r() : c.port2.postMessage(0)); c.port2.postMessage(0); })); } assert.ok((await rang()) > two, "in a tab you can't see"); await p.v(() => window.__hide(false)); await p.run(300); assert.match(await p.text("#toast"), /BLUR jumped 7\.\d% in 30 minutes/); await p.done();
  });

  test("Price alert: it rings the moment the price gets there, wherever you've scrolled to", on, async () => {
    const p = await live(["alert", "chart", "log", "log", "log"]), box = p.page.locator("[data-kind=alert] input"), rang = () => p.v(() => window.__net.rang); await box.fill("49440"); await p.tap(p.tile("alert").locator(".set")); assert.match(await p.say("alert"), /Rings at 49,440\.00/); assert.match(await p.say("alert"), /\$9\.88 to go/);
    const s = (await p.saved()).tiles[0]; assert.equal(s.sym, "BTCUSD", "it stays with this market"); assert.deepEqual([s.o.set, s.o.up, s.o.to], [true, true, 49440]); assert.equal(await p.v(() => window.__net.lit), 1, "the screen stays on"); const one = await rang(); assert.ok(one > 0, "you hear what it sounds like");
    await p.tap("#strip [data-s=ETHUSD]"); await p.v(() => scrollTo(0, 2000)); await p.run(400); await p.vembit({ BTCUSD: 49439.99 }); await p.run(300); assert.equal(await rang(), one); await p.vembit({ BTCUSD: 49440.5 }); assert.ok((await rang()) > one); await p.run(300);
    assert.match(await p.text("#toast"), /Bitcoin got to 49,440\.00/); assert.match(await p.say("alert"), /Got there at 3:12:\d\d p\.m\./); assert.equal((await p.saved()).tiles[0].o.set, false, "it only rings once"); assert.equal(await p.v(() => window.__net.lit), 0); await p.done();
  });

  test("Price alert: it keeps listening in a tab you can't see and for twelve hours untouched, and says when it can't", on, async () => {
    const p = await live(["alert"]), up = () => p.v(() => [window.__net.es, window.__net.ws].map((l) => l.filter((x) => !x.shut).length)); await p.page.locator("[data-kind=alert] input").fill("49,000"); await p.tap(p.tile("alert").locator(".set")); assert.match(await p.say("alert"), /Rings at 49,000\.00/, "commas are fine"); assert.equal((await p.saved()).tiles[0].o.up, false);
    await p.v(() => window.__hide(true)); await p.run(200); assert.deepEqual(await up(), [1, 0], "only Vembit's line stays"); const n = await p.v(() => window.__net.rang); await p.vembit({ BTCUSD: 48990 }); assert.ok((await p.v(() => window.__net.rang)) > n); await p.v(() => window.__hide(false)); await p.run(300); assert.deepEqual(await up(), [1, 2]);
    await p.page.locator("[data-kind=alert] input").fill("60000"); await p.tap(p.tile("alert").locator(".set")); for (let i = 0; i < 90; i++) { await p.skip(57000); await p.skip(600); await p.vembit({ BTCUSD: 49430 + (i % 2) }); } assert.equal((await up())[0], 1, "an hour and a half untouched"); assert.doesNotMatch(await p.text("#stamp"), /Paused/);
    for (let i = 0; i < 9; i++) { await p.run(1000); await p.v(() => window.__net.es.filter((x) => !x.shut).forEach((x) => x.emit("error"))); } assert.match(await p.say("alert"), /No prices from Vembit right now, so it can't ring/); await p.done();
  });

  test("a message that came while you weren't looking waits until you are", on, async () => {
    const p = await live(["alert"]), box = p.page.locator("#toast"); await p.page.locator("[data-kind=alert] input").fill("49000"); await p.tap(p.tile("alert").locator(".set")); await p.v(() => window.__hide(true)); await p.run(200); await p.vembit({ BTCUSD: 48990 }); for (let i = 0; i < 3; i++) await p.skip(55000);
    await p.v(() => window.__hide(false)); await p.run(300); assert.match(await box.innerText(), /Bitcoin got to 49,000\.00/); await p.skip(55000); assert.ok(await box.isVisible()); await p.skip(6000); assert.ok(!(await box.isVisible())); await p.done();
  });

  test("Notes are kept as you type them", on, async () => {
    const p = await live(["notes"]); await p.tile("notes").locator("textarea").fill("No trades after 10.\nStop first."); await p.run(700); await p.page.reload(); await p.run(400); assert.equal(await p.tile("notes").locator("textarea").inputValue(), "No trades after 10.\nStop first."); await p.done();
  });

  test("taking off the tile that switches sources gives the top back to Vembit", on, async () => {
    const p = await live(["from", "log"]); await p.binance("BTCUSDT", 49400); await p.tap("#from label[data-s=binance]"); assert.equal(await p.text("#price"), "49,400.00"); await p.tap(p.tile("from").locator(".dots")); await p.tap("#sheet [data-do=off]"); await p.run(300); assert.equal(await p.text("#price"), "49,430.12"); await p.done();
  });

  // Every tile, at every size it comes in, on the smallest phone: nothing sticks out, is cut off or is too small.
  for (const size of Object.keys(G.SIZES)) test(`every tile that comes ${G.SIZES[size].toLowerCase()} holds everything it says`, on, async () => {
    const grid = Object.keys(G.KINDS).filter((k) => G.KINDS[k].sizes[size]).map((kind) => ({ kind, size, sym: kind === "price" ? "1000PEPEUSD" : "" }));
    for (const [w, scheme, big] of [[360, "light", { BTCUSD: 149430.12 }], [390, "dark", {}]]) {
      const p = await open("", { grid, size: { width: w, height: 8000 }, scheme, cfg: { wide: 0.002, moved: { PEPEUSDT: 112.5, SOLUSDT: 8.2, ETHUSDT: -14.5 }, hops: { PEPEUSDT: [[T0 - 20 * MIN, 1.12]], GALAUSDT: [[T0 - 80 * MIN, 1.09]], SUPERUSDT: [[T0 - 300 * MIN, 1.15], [T0 - 200 * MIN, 0.8]], RESOLVUSDT: [[T0 - 700 * MIN, 1.08], [T0 - 600 * MIN, 1.6]] } } }); await p.vembit(Object.assign({}, SNAP, { "1000PEPEUSD": 0.0038688 }, big), 117, 0.5, true); const at = big.BTCUSD || SNAP.BTCUSD; await p.binance("BTCUSDT", at, 78, 2); await p.binance("BTCUSDT", at, 78, 1, true); await p.vembit({ BTCUSD: at + 1234.56 }); await p.run(3500); await fits(p, `${size}, ${w} wide`);
      const out = await p.v(() => { const l = []; for (const t of document.querySelectorAll("#grid .tile")) { const b = t.getBoundingClientRect(); for (const e of t.querySelectorAll("*")) { const r = e.getBoundingClientRect(), own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()); if (!own || !r.width || e.closest(".sr") || !e.checkVisibility()) continue; const k = document.createRange(); k.selectNodeContents(e); const c = k.getBoundingClientRect(); if (c.right > b.right + 1 || (c.bottom > b.bottom + 1 && !e.closest(".hops")) || c.left < b.left - 1) l.push(`${t.dataset.kind}: "${e.textContent.trim().slice(0, 30)}" sticks out`); if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow === "hidden") l.push(`${t.dataset.kind}: "${e.textContent.trim().slice(0, 30)}" is cut off`); } } return l; }); assert.deepEqual(out, [], `${size}, ${w} wide`); await p.done();
    }
  });
});
