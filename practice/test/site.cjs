// The customers' page on a phone-sized screen, on the real server. tests/test_practice.py starts that server with made-up prices
// and runs this; on its own it has nothing to open. SHOTS=folder saves pictures.
"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { BASE, OWNER, SUB, CUSTOMER, SECOND, SHOTS } = process.env;
const PRIVATE = /vembit|claude|real.money|connector|brain|wants to be/i;

async function phone(browser, width = 390) {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  const errors = [], hosts = new Set(), asked = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); // anything the page's own rules (CSP) refuse shows up here too
  page.on("request", (r) => { const u = new URL(r.url()); if (r.url().startsWith(BASE)) asked.push(r.method() + " " + u.pathname + u.search); else if (/^http/.test(u.protocol)) hosts.add(u.host); });
  await page.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
  const p = { page, errors, hosts, asked, box: page.getByRole("dialog"),
    says: (where, re) => where.filter({ hasText: re }).waitFor(),
    words: () => page.evaluate(() => document.body.innerText),
    store: () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage))),
    shot: async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: true }); },
    async done() {
      assert.deepEqual(errors, []);
      assert.deepEqual([...hosts].filter((h) => !/^fonts\.(googleapis|gstatic)\.com$/.test(h)), [], "it talks to nobody else");
      await ctx.close();
    },
    fits: async (what) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), what + ": nothing wider than the phone") };
  return p;
}
const hold = async (on) => { const r = await fetch(`${BASE}/api/subscriptions/${SUB}/hold`, { method: "POST", headers: { "x-token": OWNER, "content-type": "application/json" }, body: JSON.stringify({ on }) }); assert.equal(r.status, 200); };

async function stranger(browser) {
  const p = await phone(browser, 360), key = p.box.getByLabel("Your key"), go = p.box.getByRole("button", { name: "Sign in" });
  await p.page.goto("/practice");
  await p.says(p.box, /Sign in to Crash Test/);
  await p.shot("1-sign-in"); await p.fits("the sign-in box");
  assert.ok(!p.asked.some((a) => /candles|ticker/.test(a)), "no prices before signing in");
  for (let i = 0; i < 12; i++) { // the page behind the box can't be reached with the keyboard
    await p.page.keyboard.press("Tab");
    assert.ok(await p.page.evaluate(() => document.activeElement === document.body || !!document.activeElement.closest("[role=dialog]")));
  }
  await key.fill("nope"); await go.click();
  await p.says(p.box, /doesn't work/);
  await key.fill(` ${BASE}/practice#key=${CUSTOMER} `); await go.click(); // the whole link, pasted into the box
  await p.page.locator(".score").waitFor();
  assert.equal(await p.box.count(), 0);
  await p.fits("Test at 360");
  await p.done();
}

async function customer(browser) {
  const p = await phone(browser);
  await p.page.goto(`/practice#key=${CUSTOMER}`);
  await p.page.locator(".score").waitFor();
  assert.equal(new URL(p.page.url()).hash, "", "the key leaves the address bar");
  assert.equal(await p.page.locator(".marks li").count(), 5);
  assert.deepEqual((await p.page.locator("nav a:visible").allInnerTexts()).map((s) => s.trim()), ["Test", "Practice"]);
  assert.match(await p.words(), /Data provided by\s+CoinGecko/);
  assert.match(await p.words(), /Signed in as sam/);
  assert.doesNotMatch(await p.words(), /\$\d{4}/, "big amounts have their commas");
  assert.doesNotMatch(await p.words(), PRIVATE);
  assert.ok(p.asked.filter((a) => /candles/.test(a)).length <= 2, "a coin's whole history in a call or two");
  await p.fits("Test"); await p.shot("2-test");

  // A slider dragged across its range saves where it ended up, not every step on the way.
  const puts = () => p.asked.filter((a) => a.startsWith("PUT")).length;
  const was = puts();
  await p.page.evaluate(() => { const el = document.getElementById("stake"); for (let i = 1; i <= 60; i++) { el.value = i; el.dispatchEvent(new Event("input", { bubbles: true })); } });
  await p.page.waitForFunction(async (key) => (await (await fetch("/api/practice/saved", { headers: { "X-Token": key } })).json()).data?.design.stake === 60, CUSTOMER);
  assert.ok(puts() - was <= 3, `${puts() - was} saves for one drag`);

  await p.page.locator('#coins [data-c="ETH"]').click();
  await p.page.waitForFunction(() => /on ETH/.test(document.getElementById("out").innerText));
  await p.page.locator("#toPractice").click();
  await p.says(p.page.locator("#liveAt"), /Live prices checked/);
  assert.equal(await p.page.locator(".run").count(), 1);
  assert.doesNotMatch(await p.words(), PRIVATE);
  await p.fits("Practice"); await p.shot("3-practice");
  await p.page.reload();
  await p.page.locator(".run").waitFor();
  assert.equal(await p.page.locator(".run").count(), 1, "still in practice after a reload");
  for (const [k, v] of Object.entries(await p.store())) assert.ok(!/days/.test(k) && v.length < 5000, `prices stay on the server, not on the phone (${k})`);

  // The owner pauses the plan while the page is open. The box comes up as soon as the page next asks the server, so it may take either click.
  await hold(true);
  for (const tab of ["#t-test", "#t-practice"]) {
    if (!(await p.box.count())) await p.page.locator(tab).click({ timeout: 5000 }).catch(async (e) => { if (!(await p.box.count())) throw e; });
  }
  await p.says(p.box, /plan is paused.*Paused by the owner/s);
  await p.shot("4-paused"); await p.fits("the paused box");
  const again = p.box.getByRole("button", { name: "Check again" });
  await again.click(); await p.says(p.box, /still paused/i);
  await hold(false);
  const afresh = p.page.waitForEvent("load");
  await again.click(); await afresh; // it reloads by itself, on whichever tab it was
  await p.page.locator("#t-practice").click();
  await p.says(p.page.locator("#liveAt"), /Live prices checked/);
  assert.equal(await p.box.count(), 0);
  assert.equal(await p.page.locator(".run").count(), 1, "a pause loses nothing");

  // Another customer on another phone has their own page, and signing out leaves nothing of the first one behind.
  const q = await phone(browser);
  await q.page.goto(`/practice#key=${SECOND}`);
  await q.page.locator(".score").waitFor();
  await q.page.locator("#t-practice").click();
  await q.says(q.page.locator("#runs"), /Nothing in practice yet/);
  await q.done();
  await p.page.getByRole("button", { name: "Sign out" }).click();
  await p.says(p.box, /Sign in to Crash Test/);
  assert.deepEqual(Object.keys(await p.store()).filter((k) => /token|state|days/.test(k)), []);

  // A sign-in link opened in a tab that already shows the page still signs in.
  await p.page.evaluate((key) => { location.hash = "#key=" + key; }, SECOND);
  await p.page.locator(".score").waitFor();
  assert.equal(new URL(p.page.url()).hash, "");
  assert.match(await p.words(), /Signed in as lee/);
  await p.done();
}

(async () => {
  const browser = await chromium.launch();
  try { await stranger(browser); await customer(browser); } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
