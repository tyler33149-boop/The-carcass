// The page in a phone-sized browser, with a stand-in for the Vembit connector on made-up prices and a private store in memory.
// Needs Playwright; without it these are skipped. SHOTS=folder saves pictures of each view in both themes.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
let pw = null; try { pw = require("playwright"); } catch (e) { /* not on this machine */ }
const has = (() => { try { return pw && fs.existsSync(pw.chromium.executablePath()); } catch (e) { return false; } })();
const on = { skip: has ? false : "needs Playwright and its browser", timeout: 120000 };
const APP = path.join(__dirname, ".."), MIME = { ".html": "text/html", ".js": "text/javascript" };
let browser, server, base;

test.before(async () => {
  if (!has) return;
  server = http.createServer((q, r) => { const f = path.join(APP, new URL(q.url, "http://x").pathname); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { "content-type": MIME[path.extname(f)] || "text/plain" }); r.end(e ? "" : b); }); });
  await new Promise((go) => server.listen(0, "127.0.0.1", go));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await pw.chromium.launch();
});
test.after(async () => { if (browser) await browser.close(); if (server) server.close(); });

const world = require("./world.cjs");

async function open(cfg = {}, o = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: o.dark ? "dark" : "light", reducedMotion: "reduce" });
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  await page.route((u) => !u.href.startsWith(base), (r) => r.abort());
  await page.addInitScript(world, cfg);
  await page.goto(`${base}/index.html${cfg.hash ? "#" + cfg.hash : ""}`);
  return { ctx, page, done: () => ctx.close(), fits: () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1) };
}
const shot = async (p, name) => { if (process.env.SHOTS) await p.page.screenshot({ path: path.join(process.env.SHOTS, name + ".png"), fullPage: true }); };

test.describe("Crash Test on a phone", { concurrency: 3 }, () => {
  test("it opens on Slow trend for Bitcoin already tested, with five marks, the years, the crashes and the ladder", on, async () => {
    for (const dark of [false, true]) {
      const p = await open({ hash: "test" }, { dark });
      await p.page.locator(".score").waitFor();
      assert.equal(await p.page.locator(".marks li").count(), 5);
      assert.match(await p.page.locator("#out").innerText(), /Slow trend on BTC turned \$1,000 into/);
      assert.ok(await p.page.locator(".bars .r:not(.h)").count() >= 12);
      assert.equal(await p.page.locator(".lad > div").count(), 5);
      assert.match(await p.page.locator("#seal").innerText(), /sealed year/i);
      assert.ok(await p.fits(), "nothing wider than the phone");
      assert.equal(await p.page.evaluate(() => window.__most), 1, "one call at a time");
      assert.deepEqual(await p.page.evaluate(() => [...new Set(window.__calls.map((c) => c[1]))]), ["get_candles"]);
      assert.deepEqual(await p.page.evaluate(() => window.__errors), []);
      await shot(p, dark ? "test-dark" : "test-light");
      await p.done();
    }
  });

  test("changing the coin and leverage tests again, and the design is kept in the private store", on, async () => {
    const p = await open({ hash: "test" });
    await p.page.locator(".score").waitFor();
    await p.page.locator('#coins [data-c="ETH"]').click(); await p.page.locator('#lev [data-l="5"]').click();
    await p.page.waitForFunction(() => /on ETH/.test(document.getElementById("out").innerText));
    await p.page.waitForFunction(() => (window.__store.get("data/users/u_test/crash") || {}).design?.lev === 5);
    const st = await p.page.evaluate(() => window.__store.get("data/users/u_test/crash"));
    assert.deepEqual([st.design.coin, st.design.lev], ["ETH", 5]);
    assert.deepEqual(await p.page.evaluate(() => window.__errors), []);
    await p.done();
  });

  test("a slider dragged along saves where it stopped, not every step on the way", on, async () => {
    const p = await open({ hash: "test" });
    await p.page.locator(".score").waitFor();
    const saves = await p.page.evaluate(async () => {
      const was = window.__saves, el = document.getElementById("stake");
      for (let i = 1; i <= 60; i++) { el.value = i; el.dispatchEvent(new Event("input", { bubbles: true })); }
      await new Promise((r) => setTimeout(r, 400)); return window.__saves - was;
    });
    assert.equal((await p.page.evaluate(() => window.__store.get("data/users/u_test/crash"))).design.stake, 60);
    assert.ok(saves <= 3, `${saves} saves for one drag`);
    await p.done();
  });

  test("the sealed year opens once per coin; other settings then need 90 days of practice", on, async () => {
    const p = await open({ hash: "test" });
    await p.page.locator("#open").click();
    await p.page.waitForFunction(() => /opened with these settings/.test(document.getElementById("seal").innerText));
    const seen = await p.page.evaluate(() => window.__store.get("data/users/u_test/crash").seen.BTC);
    assert.ok(seen && typeof seen.bot === "number");
    assert.notEqual(await p.page.locator(".marks li").nth(4).innerText(), "");
    await p.page.locator('#lev [data-l="3"]').click();
    await p.page.waitForFunction(() => /already open/.test(document.getElementById("seal").innerText));
    assert.equal(await p.page.locator("#open").count(), 0);
    await p.done();
  });

  test("Run in practice starts a pretend $1,000 and Practice shows it on live prices", on, async () => {
    const p = await open({ hash: "test" });
    await p.page.locator("#toPractice").click();
    await p.page.waitForFunction(() => location.hash === "#practice");
    await p.page.locator(".run").waitFor();
    await p.page.waitForFunction(() => /Live prices checked/.test(document.getElementById("liveAt").innerText));
    assert.match(await p.page.locator(".run").innerText(), /\$1,000|0\.0%|since/);
    assert.ok(await p.page.evaluate(() => window.__calls.some((c) => c[1] === "get_ticker")));
    assert.equal((await p.page.evaluate(() => window.__store.get("data/users/u_test/crash"))).runs.length, 1);
    assert.ok(await p.fits());
    await shot(p, "practice-light");
    await p.page.locator("[data-stop]").click();
    await p.page.waitForFunction(() => window.__store.get("data/users/u_test/crash").runs.length === 0);
    await p.done();
  });

  test("on Trade, holding the top half goes long and letting go closes it; a quick tap does nothing", on, async () => {
    const p = await open({ hash: "trade" });
    await p.page.waitForFunction(() => /\d/.test(document.getElementById("trPrice").textContent));
    const box = await p.page.locator("#trChart").boundingBox();
    await p.page.mouse.move(box.x + box.width / 2, box.y + 40); await p.page.mouse.down(); await p.page.waitForTimeout(500);
    assert.match(await p.page.locator("#trNote").innerText(), /^Long BTC/);
    await p.page.mouse.up(); await p.page.waitForTimeout(100);
    assert.match(await p.page.locator("#trNote").innerText(), /BTC long closed/);
    await p.page.mouse.move(box.x + box.width / 2, box.y + box.height - 40); await p.page.mouse.down(); await p.page.waitForTimeout(60); await p.page.mouse.up();
    assert.equal(await p.page.locator("#trOpen .run").count(), 0);
    assert.ok(await p.fits()); await shot(p, "trade-light");
    assert.deepEqual(await p.page.evaluate(() => window.__errors), []);
    await p.done();
  });

  test("the Brain opens first, reads every coin one call at a time, and lists what the bots say", on, async () => {
    const p = await open();
    await p.page.waitForFunction(() => /12 OF 12 READ/.test(document.getElementById("brCount").textContent), null, { timeout: 60000 });
    assert.equal(await p.page.locator("#brList .brrow").count(), 12);
    assert.equal(await p.page.evaluate(() => window.__most), 1);
    assert.ok(await p.fits()); await shot(p, "brain");
    assert.deepEqual(await p.page.evaluate(() => window.__errors), []);
    await p.done();
  });

  test("without the connector it says why", on, async () => {
    const p = await open({ noMcp: true, hash: "test" });
    await p.page.waitForFunction(() => /Vembit connector/.test(document.getElementById("out").innerText));
    assert.deepEqual(await p.page.evaluate(() => window.__errors), []);
    await p.done();
  });

  test("in every look the tab bar sits at the bottom of the screen, clear of the title and the Look button", on, async () => {
    const p = await open({ hash: "test" }), seen = [];
    for (let i = 0; i < 3; i++) {
      const at = await p.page.evaluate(() => {
        const box = (e) => e.getBoundingClientRect(), nav = box(document.querySelector("nav.tabs")), look = document.getElementById("lookBtn"), l = box(look);
        return { look: look.textContent, navTop: nav.top, navBottom: nav.bottom, high: innerHeight, title: box(document.querySelector("h1")).bottom, tap: document.elementFromPoint(l.x + l.width / 2, l.y + l.height / 2).id };
      });
      seen.push(at.look);
      assert.ok(at.navTop > at.high * 0.8 && at.navBottom <= at.high + 1, `${at.look}: the bar is at ${Math.round(at.navTop)} of ${at.high}`);
      assert.ok(at.title < at.navTop); assert.equal(at.tap, "lookBtn", `${at.look}: a tap on the Look button reaches it`);
      await p.page.locator("#lookBtn").click();
    }
    assert.equal(new Set(seen).size, 3);
    await p.done();
  });

  test("Trade opened first: its line about the connector goes once prices arrive, and the order button reads as a sentence", on, async () => {
    const p = await open({ hash: "trade" });
    await p.page.waitForFunction(() => /\d/.test(document.getElementById("trPrice").textContent));
    await p.page.waitForFunction(() => !/needs your Vembit connector|trying again/.test(document.getElementById("trSay").textContent), null, { timeout: 4000 });
    assert.match(await p.page.locator("#trSay").innerText(), /once a second/);
    assert.match(await p.page.locator("#tkGo").innerText(), /^Long BTC at 2x$/);
    await p.page.locator('#tkSide [data-side="-1"]').click(); assert.match(await p.page.locator("#tkGo").innerText(), /^Short BTC at 2x$/);
    await p.done();
  });

  test("no button's words are cut off on the Brain", on, async () => {
    const p = await open();
    const cut = await p.page.evaluate(() => [...document.querySelectorAll("#view-brain button, nav.tabs a")].filter((b) => b.offsetParent && b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent.trim()));
    assert.deepEqual(cut, []);
    // Scrolled down, the Brain's own tabs stay in reach instead of sliding under the header.
    await p.page.waitForFunction(() => /12 OF 12 READ/.test(document.getElementById("brCount").textContent), null, { timeout: 60000 });
    await p.page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await p.page.waitForTimeout(100);
    assert.equal(await p.page.evaluate(() => { const b = document.querySelector('#brTabs [data-pane="live"]').getBoundingClientRect(); const e = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return e && e.dataset.pane; }), "live");
    await p.done();
  });
});
