// What every test of the app itself needs: a phone-sized browser, a clock moved by hand, an account the way the app keeps it, and a check
// that a page fits the screen. The Trading Desk's own browser tests (../../trading/test) start here too. Needs Playwright; without it those tests are skipped.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { START, Q, T, G } = require("./world.cjs");
const Desk = require("../desk.js");
let pw = null; try { pw = require("playwright"); } catch (e) { /* not on this machine */ }
const on = { skip: pw ? false : "needs Playwright", timeout: 120000 };
const APP = path.join(__dirname, ".."), MIME = { ".html": "text/html", ".js": "text/javascript", ".webp": "image/webp", ".css": "text/css" };
let browser, server, base;

test.before(async () => {
  if (!pw) return;
  server = http.createServer((q, r) => { const at = new URL(q.url, "http://x").pathname, f = path.join(APP, at.startsWith("/trading/") ? ".." : "", at); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { "content-type": MIME[path.extname(f)] || "text/plain" }); r.end(e ? "" : b); }); });
  await new Promise((go) => server.listen(0, "127.0.0.1", go));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await pw.chromium.launch();
});
test.after(async () => { if (browser) await browser.close(); if (server) server.close(); });

// A phone with nothing open on it yet. It can reach the files in haul/ and trading/ and nothing else.
async function phone(size = { width: 390, height: 844 }, o) {
  const ctx = await browser.newContext(Object.assign({ viewport: size, hasTouch: true, isMobile: true, locale: "en-CA", timezoneId: "America/New_York" }, o)), page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  await page.route((u) => !u.href.startsWith(base), (r) => r.abort());
  return { ctx, page, base };
}
async function open(cfg, size) {
  const { ctx, page } = await phone(size);
  if (cfg.prices || cfg.desk) await page.route("**/prices-url.js", (r) => r.fulfill({ contentType: "text/javascript", body: `window.PRICES = ${JSON.stringify(cfg.prices || "")}; window.HAUL = ${JSON.stringify(cfg.haul || "")}; window.DESK = ${JSON.stringify(cfg.desk || "")};` }));
  await page.addInitScript((c) => { window.__cfg = c; }, Object.assign({ now: START * Q + 5000, list: T.ALL }, cfg));
  await page.addInitScript({ path: path.join(__dirname, "vembit.js") });
  await page.addInitScript({ path: path.join(__dirname, "stub.js") });
  await page.goto(`${base}/index.html${cfg.hash ? "#" + cfg.hash : ""}`);
  const p = { page, run: (ms) => page.evaluate((x) => window.__run(x), ms), saved: () => page.evaluate(() => window.__saved()), stored: () => page.evaluate(() => window.__stored()), text: (sel) => page.locator(sel).innerText(), errors: () => page.evaluate(() => window.__errors), calls: () => page.evaluate(() => window.__calls) };
  p.to = async (t) => p.run(t - (await page.evaluate(() => window.__now())));
  p.go = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await p.run(300); };
  p.price = (x) => page.evaluate((v) => v.toLocaleString(undefined, { minimumFractionDigits: v >= 1000 ? 2 : v >= 10 ? 3 : 4, maximumFractionDigits: v >= 1000 ? 2 : v >= 10 ? 3 : 4 }), x);
  p.done = async () => { assert.deepEqual([...new Set(await p.errors())].slice(0, 3), []); await ctx.close(); };
  return p;
}
const dollars = (t) => +t.replace(/[^0-9.−-]/g, "").replace("−", "-");

// An account the way the app keeps it. The older kind has the team that traded one-minute candles.
const GOALS = [{ id: "g1", name: "Track saw", price: 640, pot: -3, cat: "tools" }, { id: "g2", name: "Trip to the coast", price: 900, pot: 0 }];
const account = (now, o) => Object.assign(G.blank(), { at: now - 60000, cash: 84.2, goals: GOALS, active: "g1", look: { main: "#ffd60a", pop: "#14130e", cand: "sky", mode: "auto" }, hot: null, over: { ema20: true, vol: true, crew: true, vbp: true }, cmp: "", how: "slide", follow: true, brief: null, past: null, plans: [], reads: { d: "", n: 0 }, peak: 0, day: null, tied: 0, bot: Object.assign(G.hatch("Sprout & Partners"), { risk: 1, limit: 50 }), team: Desk.fresh(4, Math.floor(now / Q) - 1) }, o);
function older(now) {
  const six = [["LDOUSD", 1], ["WIFUSD", -1], ["TIAUSD", 1], ["STRKUSD", -1], ["CELOUSD", 1], ["ORDIUSD", -1]].map(([s, side], i) => ({ id: `old${i}`, symbol: s, tf: "1m", goal: "", side, entry: 100, stake: 9, lev: 10, sl: 100 * (1 - side * 0.006), tp: 100 * (1 + side * 0.009), sl0: 100 * (1 - side * 0.006), wiped: false, kind: "market", live: true, from: 0, at: now - 4 * 36e5, seen: now - 3.9 * 36e5, till: now - 3.5 * 36e5, tr: i % 4, cs: "", move: "", r: { b: ["Finch", "Rook"], bn: 2, k: ["a push up"], ag: 0, sc: 2.1, vol: 1.2, tr: 1, r12: 0.004, tt: 6, hit: 0.5 } }));
  const team = { v: 6, size: 4, hour: 0, traders: T.traders().map((t) => Object.assign(t, { p: { tf: 1, n: 55, k: 3 } })), scouts: T.scouts() };
  return account(now, { at: now - 3.8 * 36e5, day: { d: new Date(now).toDateString(), from: 100, put: 0 }, tied: 54, team, bot: Object.assign(G.hatch("Sprout & Partners"), { risk: 2, limit: 50, n: 12, wins: 5, open: six }) });
}

async function slide(p, by) {
  const b = await p.page.locator("#grab").evaluate((e) => { e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.page.mouse.move(b.x, b.y); await p.page.mouse.down(); await p.page.mouse.move(b.x, b.y + by / 2); await p.page.mouse.move(b.x, b.y + by); await p.page.mouse.up();
}

// Nothing wider than the phone, too small to read or too small to tap on the page as it stands.
async function fits(p, where) {
  const bad = await p.page.evaluate(() => {
    const W = innerWidth, out = [], name = (e) => `${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""}${e.className && e.className.baseVal === undefined ? "." + e.className : ""} "${(e.innerText || e.value || "").trim().slice(0, 30)}"`;
    const seen = (e) => { const r = e.getBoundingClientRect(); return e.checkVisibility({ opacityProperty: false, visibilityProperty: true }) && r.width > 0 && r.height > 0 && !e.closest(".sr"); };
    const scrolls = (e) => { for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(x).overflowX)) return true; return false; };
    if (document.documentElement.scrollWidth > W) out.push(`the page is ${document.documentElement.scrollWidth} wide`);
    for (const e of document.querySelectorAll("body *")) {
      if (!seen(e)) continue; const r = e.getBoundingClientRect(), own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (r.right > W + 1 && !scrolls(e) && getComputedStyle(e).position !== "fixed") out.push(`sticks out to ${Math.round(r.right)}: ${name(e)}`);
      if (own && parseFloat(getComputedStyle(e).fontSize) < 13) out.push(`${getComputedStyle(e).fontSize}: ${name(e)}`);
      if (e.matches("button,select,summary,a[href],input:not([type=range]):not([type=radio]):not([type=checkbox])") && r.height < 43.5 && !e.closest("p")) out.push(`${Math.round(r.height)} tall: ${name(e)}`);
      if (e.matches("input,select") && !/radio|checkbox|range|color|file/.test(e.type) && parseFloat(getComputedStyle(e).fontSize) < 16) out.push(`typing in ${getComputedStyle(e).fontSize} makes a phone zoom in: ${name(e)}`);
    }
    const twice = document.body.innerText.match(/.{0,30}[ap]\.m\.\..{0,5}/); if (twice) out.push(`two full stops: ${twice[0]}`);
    return [...new Set(out)].slice(0, 12);
  });
  assert.deepEqual(bad, [], where);
}

// ---- real money, on the stand-in Vembit account from vembit.js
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

module.exports = { on, phone, open, dollars, GOALS, account, older, slide, fits, real, sheet, turnOn, onAlready, START, Q, T, G, Desk };
