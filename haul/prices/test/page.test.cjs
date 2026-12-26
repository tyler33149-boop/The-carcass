// The price window itself, on a phone, with stand-ins for Vembit, Binance and Coinbase and a clock moved by hand.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { on, phone, fits } = require("../../test/phone.cjs");
const T0 = Date.UTC(2026, 11, 26, 20, 12, 0), SKEW = 5000; // this phone's clock is five seconds slow
// The page asks a clock the time and takes the answer as right halfway through the wait, so a delay is only good to a few milliseconds.
const took = (text, want, why = "") => { const got = +(/(\d+) ms/.exec(text) || [])[1]; assert.ok(Math.abs(got - want) <= 15, `${text} should be about ${want} ms. ${why}`); };

// Runs in the page before anything else: connections that say only what the test tells them to.
function stand(cfg) {
  const N = (window.__net = { es: [], ws: [], got: [], sent: [], cfg });
  window.EventSource = class { constructor(u) { this.url = String(u); this.f = {}; N.es.push(this); } addEventListener(k, f) { (this.f[k] = this.f[k] || []).push(f); } close() { this.shut = true; } emit(k, data) { if (this.shut) return; for (const f of this.f[k] || []) f({ data }); if (this["on" + k]) this["on" + k]({ data }); } };
  window.WebSocket = class { constructor(u) { this.url = String(u); N.ws.push(this); Promise.resolve().then(() => { if (!this.shut && this.onopen) this.onopen({}); }); } send(x) { N.sent.push(x); } close() { this.shut = true; } emit(d) { if (!this.shut) this.onmessage({ data: JSON.stringify(d) }); } drop() { if (!this.shut && this.onclose) this.onclose({}); } };
  window.fetch = async (u, o) => { N.got.push([String(u), (o && o.method) || "GET"]); if (N.cfg.noClock) throw new TypeError("Failed to fetch"); return new Response(/binance/.test(u) ? JSON.stringify({ serverTime: Date.now() + N.cfg.skew }) : String(Date.now() + N.cfg.skew)); };
  window.__hide = (h) => { Object.defineProperty(document, "visibilityState", { value: h ? "hidden" : "visible", configurable: true }); Object.defineProperty(document, "hidden", { value: h, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); };
}
async function open(hash = "", { size, scheme = "light", cfg = {} } = {}) {
  const { ctx, page, base } = await phone(size, { colorScheme: scheme }), wrong = [];
  page.on("pageerror", (e) => wrong.push(String(e))); page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED/.test(m.text())) wrong.push(m.text()); });
  await page.clock.install({ time: T0 - 1000 }); await page.addInitScript(stand, Object.assign({ skew: SKEW }, cfg));
  await page.goto(`${base}/prices/site/index.html${hash}`); await page.clock.pauseAt(T0);
  // run() plays every frame. skip() jumps ahead the way a busy phone does, for the long waits.
  const p = { page, run: (ms) => page.clock.runFor(ms), skip: async (ms) => { await page.clock.fastForward(ms); await page.clock.runFor(40); }, text: (s) => page.locator(s).innerText(), v: (f, a) => page.evaluate(f, a) };
  p.now = () => p.v(() => Date.now()) ;
  // Vembit says some prices: { BTCUSD: 49430.12 }. Each is stamped `ago` ms before now, by a good clock.
  p.vembit = async (q, ago = 117, ch = 0.5, first = false) => { await p.v(([q, ago, ch, first, skew]) => { const es = window.__net.es.filter((x) => !x.shut).pop(), at = Date.now() + skew - ago, o = {}; for (const s in q) o[s] = [q[s], ch, at, q[s] * 1.01, q[s] * 0.99]; es.emit(first ? "snap" : "message", JSON.stringify({ q: o })); }, [q, ago, ch, first, SKEW]); await p.run(40); };
  p.sock = (host) => p.v((h) => { const l = window.__net.ws.filter((x) => x.url.includes(h) && !x.shut); return l.length ? { url: l[l.length - 1].url, n: l.length } : null; }, host);
  p.binance = async (s, price, ago = 78) => { await p.v(([s, price, ago, skew]) => window.__net.ws.filter((x) => x.url.includes("binance") && !x.shut).pop().emit({ stream: "x", data: { e: "aggTrade", s, p: String(price), T: Date.now() + skew - ago } }), [s, price, ago, SKEW]); await p.run(40); };
  p.coinbase = async (id, price, ago = 14) => { await p.v(([id, price, ago, skew]) => window.__net.ws.filter((x) => x.url.includes("coinbase") && !x.shut).pop().emit({ type: "match", product_id: id, price: String(price), time: new Date(Date.now() + skew - ago).toISOString() }), [id, price, ago, SKEW]); await p.run(40); };
  p.row = (s) => p.text(`#from label[data-s=${s}]`).then((x) => x.replace(/\s+/g, " ").trim());
  p.done = async () => { assert.deepEqual([...new Set(wrong)], []); await ctx.close(); };
  await p.run(300); return p;
}
const SNAP = { BTCUSD: 49430.12, ETHUSD: 1576.5, SOLUSD: 60.18, XRPUSD: 0.8057, XAUUSD: 3636.4, DOGEUSD: 0.04911 };

test.describe("The real-time price window", { concurrency: 4 }, () => {
  test("Vembit's Bitcoin price is up as soon as it speaks, stamped to the millisecond, with how long it took to arrive", on, async () => {
    const p = await open(); assert.match(await p.text("#stamp"), /Connecting to Vembit/); assert.match(await p.v(() => window.__net.es[0].url), /^\/stream\?s=BTCUSD,ETHUSD,/);
    await p.vembit(SNAP, 4117, 0.5, true);
    assert.equal(await p.text("#price"), "49,430.12"); assert.match(await p.text("#stamp"), /Vembit's price/); assert.match(await p.text("#stamp"), /3:12:01\.\d{3} p\.m\./); await p.run(1000);
    assert.doesNotMatch(await p.text("#stamp"), /\d ms/, "it changed before we were listening, so that isn't a delay");
    await p.vembit({ BTCUSD: 49431 }, 117); await p.run(300); assert.match(await p.text("#stamp"), /3:12:06\.\d{3} p\.m\./);
    assert.match(await p.text("#stamp"), /Took \d+ ms to get here/); took(await p.text("#stamp"), 117, "even though this phone's clock is five seconds slow");
    await p.done();
  });

  test("every change shows at once, and only the digits that moved light up", on, async () => {
    const p = await open(); await p.vembit(SNAP, 100, 0.5, true); await p.vembit({ BTCUSD: 49431.08 });
    assert.equal(await p.text("#price"), "49,431.08"); assert.equal(await p.text("#price .up"), "1.08");
    await p.vembit({ BTCUSD: 49430.9 }); assert.equal(await p.text("#price .dn"), "0.90"); assert.equal(await p.page.locator("#price .up").count(), 0);
    await p.done();
  });

  test("the big price and the row it comes from never disagree, and the other rows are just as fresh", on, async () => {
    const p = await open(), row = async (s) => /^\w+ ([\d,.]+) /.exec(await p.row(s))[1]; await p.vembit(SNAP, 100, 0.5, true); await p.binance("BTCUSDT", 49400); await p.run(600);
    for (let i = 1; i < 6; i++) { await p.vembit({ BTCUSD: 49430 + i }); assert.equal(await row("vembit"), `49,43${i}.00`); assert.equal(await p.text("#price"), `49,43${i}.00`); await p.binance("BTCUSDT", 49400 + i); assert.equal(await row("binance"), `49,40${i}.00`); }
    await p.done();
  });

  test("the quick picks tick live too, and one tap changes the whole window", on, async () => {
    const p = await open(); await p.vembit(SNAP, 100, 0.5, true); await p.vembit({ ETHUSD: 1577.25 }, 100, -1.2);
    const eth = p.page.locator("#strip button", { hasText: "ETH" }); assert.match(await eth.innerText(), /1,577\.25/); assert.match(await eth.innerText(), /1\.2%/);
    await eth.click(); await p.run(200);
    assert.equal(await p.text("#price"), "1,577.25"); assert.equal(await p.page.locator("#pick").inputValue(), "ETHUSD"); assert.equal(await p.v(() => location.hash), "#ETHUSD"); assert.equal(await eth.getAttribute("aria-pressed"), "true");
    const b = await p.sock("binance"); assert.match(b.url, /ethusdt@aggTrade/); assert.equal(b.n, 1, "Bitcoin's line is hung up"); assert.ok((await p.v(() => window.__net.sent)).some((x) => /ETH-USD/.test(x)));
    await p.done();
  });

  test("it opens on the market in its address, and on Bitcoin if that isn't one", on, async () => {
    const p = await open("#SOLUSD"); await p.vembit(SNAP, 100, 0.5, true); assert.equal(await p.text("#price"), "60.180"); assert.equal(await p.page.locator("#pick").inputValue(), "SOLUSD"); await p.done();
    const q = await open("#<b>x"); await q.vembit(SNAP, 100, 0.5, true); assert.equal(await q.text("#price"), "49,430.12"); await q.done();
  });

  test("each source shows its price, its delay and how often it changes, and a tap makes it the big one", on, async () => {
    const p = await open(); await p.vembit(SNAP, 117, 0.5, true);
    for (let i = 0; i < 20; i++) { await p.vembit({ BTCUSD: 49430 + (i % 2) }); await p.binance("BTCUSDT", 49431 + (i % 3)); if (i % 4 === 0) await p.coinbase("BTC-USD", 49390 + i); await p.skip(340); }
    await p.run(1000);
    const rows = [await p.row("vembit"), await p.row("binance"), await p.row("coinbase")]; assert.match(rows[0], /^Vembit 49,431\.00 \d+ ms (1\.[89]|2\.0)$/); assert.match(rows[1], /^Binance 49,432\.00 \d+ ms (1\.[89]|2\.0)$/); assert.match(rows[2], /^Coinbase 49,406\.00 \d+ ms 0\.\d/);
    took(rows[0], 117); took(rows[1], 78); took(rows[2], 14);
    await p.page.locator("#from label[data-s=binance]").click(); await p.run(100);
    assert.equal(await p.text("#price"), "49,432.00"); assert.match(await p.text("#stamp"), /Binance's price/); await p.binance("BTCUSDT", 49440); assert.equal(await p.text("#price"), "49,440.00");
    await p.vembit({ BTCUSD: 49500 }); assert.equal(await p.text("#price"), "49,440.00", "Vembit's change stays in its own row");
    await p.done();
  });

  test("a coin sold by the thousand lines up with the exchanges, and gold isn't on them", on, async () => {
    const p = await open("#1000PEPEUSD"); await p.vembit({ "1000PEPEUSD": 0.0038688, XAUUSD: 3636.4 }, 100, 0.5, true);
    assert.match((await p.sock("binance")).url, /pepeusdt@aggTrade/); await p.binance("PEPEUSDT", 0.0000038691); await p.run(1000); assert.match(await p.row("binance"), /0\.0038691/);
    await p.page.locator("#pick").selectOption("XAUUSD"); await p.run(1200);
    assert.equal(await p.text("#price"), "3,636.40"); assert.match(await p.row("binance"), /Not sold there/); assert.match(await p.row("coinbase"), /Not sold there/); assert.equal(await p.sock("binance"), null); assert.match(await p.text("#room"), /gap between its buy and sell prices/);
    assert.ok(await p.page.locator("#from input[value=binance]").isDisabled());
    await p.done();
  });

  test("a coin an exchange doesn't have is said so", on, async () => {
    const p = await open("#HYPEUSD"); await p.vembit({ HYPEUSD: 21.5 }, 100, 0.5, true);
    await p.v(() => window.__net.ws.filter((x) => x.url.includes("coinbase")).pop().emit({ type: "error", reason: "HYPE-USD is not a valid product" })); await p.run(1000);
    assert.match(await p.row("coinbase"), /Not sold there/); await p.done();
  });

  test("it tells you whether the price is moving enough to beat the fee", on, async () => {
    const p = await open(); await p.vembit(SNAP, 100, 0.5, true); await p.run(2000); assert.match(await p.text("#room"), /Watching the price\. Vembit's fee takes \$19\.77/);
    for (let i = 0; i < 31; i++) { await p.vembit({ BTCUSD: 49430.12 + (i % 2) * 8 }); await p.skip(1920); }
    assert.match(await p.text("#room"), /It moved \$8\.00 in the last minute\. Vembit's fee takes \$19\.77, so no trade inside that minute could have made money\./);
    await p.vembit({ BTCUSD: 49470.12 }); await p.run(1000); assert.match(await p.text("#room"), /It moved \$40\.00 in the last minute, lowest to highest\. Vembit's fee takes the first \$19\.79/);
    await p.page.locator("label", { hasText: "15 s" }).click(); for (let i = 0; i < 9; i++) { await p.vembit({ BTCUSD: 49470.12 + (i % 2) }); await p.skip(1920); } assert.match(await p.text("#room"), /It moved \$1\.00 in the last 15 seconds/);
    await p.done();
  });

  test("every change is listed with its time, newest first, and it holds still when you ask", on, async () => {
    const p = await open(); await p.vembit(SNAP, 100, 0.5, true); for (const x of [49431, 49430.5, 49432.25]) { await p.vembit({ BTCUSD: x }); await p.run(260); }
    const rows = async () => (await p.page.locator("#log li").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
    const l = await rows(); assert.match(l[0], /^3:12:0\d\.\d{3} p\.m\. 49,432\.25 ▲ ?1\.75$/); assert.match(l[1], /49,430\.50 ▼ ?0\.50$/); assert.equal(l.length, 3, "the first price isn't a change");
    await p.page.locator("#hold").click(); assert.equal(await p.page.locator("#hold").getAttribute("aria-pressed"), "true"); await p.vembit({ BTCUSD: 49440 }); await p.run(600);
    assert.deepEqual(await rows(), l, "the list waits"); assert.equal(await p.text("#price"), "49,440.00", "the big price never does");
    for (let i = 0; i < 200; i++) { await p.vembit({ BTCUSD: 49440 + (i % 2) }); await p.skip(1920); } assert.deepEqual(await rows(), l, "even after everything in it is too old to be kept");
    await p.page.locator("#hold").click(); await p.run(600); assert.match((await rows())[0], /49,441\.00/); assert.equal((await rows()).length, 12);
    await p.done();
  });

  test("a finger on the chart reads the price at that moment", on, async () => {
    const p = await open(); await p.vembit(SNAP, 100, 0.5, true); for (let i = 1; i <= 20; i++) { await p.vembit({ BTCUSD: 49430 + i }); await p.skip(920); }
    const b = await p.page.locator("#chart").boundingBox(); await p.page.mouse.move(b.x + b.width * 0.5, b.y + 100); await p.page.mouse.down(); await p.run(100);
    const one = await p.text("#read"); assert.match(one, /3:12:\d\d\.\d{3} p\.m\./); assert.match(one, /49,4[34]\d\.\d\d/);
    await p.vembit({ BTCUSD: 49500 }); await p.run(500); assert.equal(await p.text("#read"), one, "it holds still under your finger");
    await p.page.mouse.move(b.x + b.width * 0.6, b.y + 100); await p.run(100); assert.notEqual(await p.text("#read"), one);
    await p.page.mouse.up(); await p.run(100); assert.ok(!(await p.page.locator("#read").isVisible())); await p.done();
  });

  test("if Vembit's stream drops it says so, shows Binance in the meantime, and goes back by itself", on, async () => {
    const p = await open(); await p.vembit(SNAP, 100, 0.5, true); await p.binance("BTCUSDT", 49431); await p.v(() => window.__net.es[0].emit("error")); await p.run(100);
    assert.equal(await p.text("#price"), "49,430.12", "a hiccup doesn't change whose price it is"); await p.v(() => { window.__net.cfg.down = true; });
    for (let i = 0; i < 5; i++) { await p.run(1000); await p.v(() => window.__net.es.filter((x) => !x.shut).forEach((x) => x.emit("error"))); await p.binance("BTCUSDT", 49450 + i); }
    assert.equal(await p.text("#price"), "49,454.00"); assert.match(await p.text("#stamp"), /Binance's price/); assert.match(await p.text("#stamp"), /Vembit's stream dropped/); assert.match(await p.row("vembit"), /Trying again/);
    while (!(await p.v(() => window.__net.es.some((x) => !x.shut)))) await p.run(500);
    await p.vembit({ BTCUSD: 49461 }, 100, 0.5, true); await p.run(300); assert.equal(await p.text("#price"), "49,461.00"); assert.match(await p.text("#stamp"), /Vembit's price/); assert.doesNotMatch(await p.text("#stamp"), /dropped/);
    await p.done();
  });

  test("if Vembit goes quiet without hanging up, the page doesn't sit on an old price", on, async () => {
    const p = await open(); await p.vembit(SNAP, 100, 0.5, true); await p.vembit({ BTCUSD: 49431 }); for (let i = 0; i < 5; i++) { await p.skip(880); await p.binance("BTCUSDT", 49450 + i); }
    await p.run(300); assert.match(await p.text("#stamp"), /Binance's price/); assert.match(await p.text("#stamp"), /Vembit's stream dropped/); assert.equal(await p.v(() => window.__net.es.length), 2, "and it's calling Vembit again"); await p.done();
  });

  test("a price Vembit sends again with its old time isn't counted as a delay", on, async () => {
    const p = await open(); await p.vembit(SNAP, 100, 0.5, true); await p.vembit({ BTCUSD: 49431 }, 117); await p.run(2000); await p.vembit({ BTCUSD: 49431 }, 2157, 0.6); await p.run(600);
    took(await p.row("vembit"), 117); took(await p.text("#stamp"), 117); assert.match(await p.text("#strip button[data-s=BTCUSD]"), /0\.6%/); await p.done();
  });

  test("if nothing gets through it says that plainly", on, async () => {
    const p = await open(); for (let i = 0; i < 6; i++) { await p.v(() => { window.__net.es.filter((x) => !x.shut).forEach((x) => x.emit("error")); window.__net.ws.filter((x) => !x.shut).forEach((x) => x.drop()); }); await p.run(1000); }
    assert.match(await p.text("#stamp"), /No prices are getting through/); await p.done();
  });

  test("when the phone's clock can't be checked, no delay is made up", on, async () => {
    const p = await open("", { cfg: { noClock: true } }); await p.vembit(SNAP, 100, 0.5, true); await p.run(8000); await p.vembit({ BTCUSD: 49431 }); await p.run(1000);
    assert.equal(await p.text("#price"), "49,431.00"); assert.doesNotMatch(await p.text("#stamp"), /\d ms/); assert.match(await p.row("vembit"), /49,431\.00 –/); assert.match(await p.text("#notes"), /couldn't check this phone's clock/i);
    assert.ok((await p.v(() => window.__net.got.map((x) => x[0]))).some((x) => /data-api\.binance\.vision\/api\/v3\/time/.test(x)), "it tries a second clock first"); await p.done();
  });

  test("out of sight it hangs up everything; back in sight it calls again and leaves a gap for the time away", on, async () => {
    const p = await open(); await p.vembit(SNAP, 100, 0.5, true); await p.vembit({ BTCUSD: 49431 }); await p.v(() => window.__hide(true)); await p.run(200);
    assert.equal(await p.v(() => window.__net.es.concat(window.__net.ws).filter((x) => !x.shut).length), 0); await p.run(120000); assert.equal(await p.v(() => window.__net.es.length), 1);
    await p.v(() => window.__hide(false)); await p.run(300); assert.equal(await p.v(() => window.__net.es.filter((x) => !x.shut).length), 1); await p.vembit({ BTCUSD: 49600 }, 100, 0.5, true); for (let i = 0; i < 6; i++) { await p.skip(920); await p.vembit({ BTCUSD: 49600 + (i % 2) }); } await p.run(300);
    assert.match(await p.text("#room"), /It moved \$1\.00 in the last \d seconds\. Vembit's fee/); assert.doesNotMatch(await p.text("#room"), /\$169/, "what it did while nobody was looking isn't counted"); await p.done();
  });

  test("it only asks Vembit for what's on the page, and calls again when you pick a market that isn't", on, async () => {
    const asked = async () => (await p.v(() => window.__net.es.map((x) => [new URLSearchParams(x.url.split("?")[1]).get("s").split(","), !x.shut]))), p = await open(); await p.vembit(SNAP, 100, 0.5, true);
    const strip = await p.v(() => [...document.querySelectorAll("#strip button")].map((b) => b.dataset.s)); assert.deepEqual(await asked(), [[strip, true]]);
    const pick = async (s) => { await p.page.locator("#pick").selectOption(s); await p.run(200); };
    await pick("GALAUSD"); assert.deepEqual(await asked(), [[strip, false], [strip.concat("GALAUSD"), true]]); assert.doesNotMatch(await p.text("#stamp"), /dropped|isn't answering/);
    await p.vembit({ GALAUSD: 0.01612 }); assert.equal(await p.text("#price"), "0.016120");
    await pick("ETHUSD"); await pick("GALAUSD"); await pick("BTCUSD"); assert.equal((await asked()).length, 2, "it already hears all of these");
    for (const s of ["WLDUSD", "ETCUSD", "JUPUSD", "ARBUSD", "AXSUSD", "SANDUSD", "APEUSD", "GMTUSD"]) await pick(s);
    const l = (await asked()).pop(); assert.ok(l[1]); assert.equal(l[0].length, strip.length + 8, "it forgets the ones you picked longest ago"); assert.ok(l[0].includes("GMTUSD") && !l[0].includes("GALAUSD"));
    await pick("GALAUSD"); assert.ok((await asked()).pop()[0].includes("GALAUSD"), "and asks for one again if you go back to it"); await p.done();
  });

  test("left alone for an hour it hangs up and says so, and one touch carries on", on, async () => {
    const up = () => p.v(() => window.__net.es.concat(window.__net.ws).filter((x) => !x.shut).length), p = await open(); await p.vembit(SNAP, 100, 0.5, true);
    const wait = async (min) => { for (let i = 0; i < min; i++) { await p.skip(58000); if (await up()) await p.vembit({ BTCUSD: 49430 + (i % 2) }); } };
    await wait(40); await p.page.locator("#stamp").click(); await wait(40); assert.equal(await up(), 3, "you touched it 40 minutes ago"); assert.doesNotMatch(await p.text("#stamp"), /Paused/);
    await wait(25); assert.equal(await up(), 0); assert.match(await p.text("#stamp"), /Paused\. Nobody has touched this page for an hour, so it stopped using your data\. Tap anywhere to carry on\./); await p.run(60000); assert.equal(await up(), 0, "it stays off");
    await p.page.locator("#stamp").click(); await p.run(200); assert.equal(await up(), 3); assert.doesNotMatch(await p.text("#stamp"), /Paused/); await p.vembit({ BTCUSD: 49777 }, 100, 0.5, true); assert.equal(await p.text("#price"), "49,777.00"); await p.done();
  });

  test("it asks for prices and the time, and sends nothing else to anyone", on, async () => {
    const p = await open(); await p.vembit(SNAP, 100, 0.5, true); await p.page.locator("#strip button", { hasText: "ETH" }).click(); for (let i = 0; i < 14; i++) await p.skip(5000);
    const n = await p.v(() => ({ got: window.__net.got, sent: window.__net.sent.map((x) => JSON.parse(x)), to: [...new Set(window.__net.ws.map((x) => new URL(x.url).host))], es: [...new Set(window.__net.es.map((x) => x.url))] }));
    assert.equal(n.es.length, 1); assert.match(n.es[0], /^\/stream\?s=[A-Z0-9,]+$/); assert.deepEqual(n.to.sort(), ["data-stream.binance.vision", "ws-feed.exchange.coinbase.com"]); assert.ok(n.got.every(([u, m]) => u === "/clock" && m === "GET"));
    for (const x of n.sent) { assert.equal(x.type, "subscribe"); assert.deepEqual(Object.keys(x).sort(), ["channels", "product_ids", "type"]); }
    assert.equal(await p.page.locator("form,input[type=password],input[type=text]").count(), 0); assert.match(await p.text("#notes"), /can't place a trade/i); assert.match(await p.text("#notes"), /rules don't allow trading on/i); await p.done();
  });

  test("everything fits and can be read and tapped, on a small phone, a bigger one and a computer, light and dark", on, async () => {
    for (const [w, h, scheme] of [[360, 740, "light"], [390, 844, "dark"], [1280, 800, "light"]]) {
      const p = await open("", { size: { width: w, height: h }, scheme }); await p.vembit(Object.assign({}, SNAP, { BTCUSD: 149430.12 }), 117, 0.5, true); await p.binance("BTCUSDT", 149431); await p.vembit({ BTCUSD: 149433.5 }); await p.run(1500); await fits(p, `${w} wide, ${scheme}`);
      await p.page.locator("#pick").selectOption("DOGEUSD"); await p.run(1200); await fits(p, `${w} wide, a coin worth cents`);
      assert.ok(await p.v(() => { const h = document.querySelector("h1"), a = h.getBoundingClientRect(), b = document.querySelector("#pick").getBoundingClientRect(); return h.scrollWidth <= h.clientWidth && a.right <= b.left && b.width >= 140; }), `${w} wide: the title and the picker each have their own room`); await p.done();
    }
  });
});
