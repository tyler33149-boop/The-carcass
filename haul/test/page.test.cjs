// The whole app in a phone-sized browser, on a made-up market with a clock the test moves by hand. Playing with play money: real money
// has a file of its own.
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../ladder.js");
const { on, open, dollars, GOALS, account, older, slide, fits, START, Q, T, G, Desk } = require("./phone.cjs");

// Each test has a browser window and a clock of its own, so four run side by side.
test.describe("Haul on a phone", { concurrency: 4 }, () => {
  test("an account from the older team is carried over: its stuck trades are settled, and the money, goals and settings stay", on, async () => {
    const now = START * Q + 5000, was = older(now), p = await open({ stored: was, local: was });
    await p.run(75000);
    const st = await p.stored();
    assert.equal(st.team.v, 7);
    assert.deepEqual(st.bot.open.filter((t) => !(t.r && t.r.v === 7)), []);
    assert.ok(st.bot.n >= 18, `${st.bot.n} finished`);
    assert.ok(st.cash > 68 && st.cash < 98, `$${st.cash}`);
    assert.deepEqual([st.team.size, st.bot.risk, st.bot.limit, st.look.main, st.how], [4, 2, 50, "#ffd60a", "slide"]);
    assert.deepEqual(st.goals.map((g) => g.name), GOALS.map((g) => g.name));
    assert.ok(Math.abs(dollars(await p.text("#cash")) - st.cash) < 8);
    await p.done();
  });

  test("an old copy of the app left open somewhere can't undo what the new team has done", on, async () => {
    const now = START * Q + 5000, was = account(now, { at: now - 6 * 36e5, team: Desk.fresh(4, START - 26) }), p = await open({ now, stored: was, local: was, kicks: { GALAUSD: [[START - 20, 1.09], [START - 17, 0.9]] } });
    await p.run(110000); const mine = await p.stored(); assert.ok(mine.bot.n >= 3);
    await p.page.evaluate((v) => window.__elsewhere(v), Object.assign(older(now), { at: now + 111000 })); await p.run(5000);
    const st = await p.stored(); assert.equal(st.team.v, 7); assert.equal(st.bot.n, mine.bot.n); assert.equal(st.cash, mine.cash);
    await p.done();
  });

  test("a trade the team opens never moves you off the Live page, and the chart is on that market once you go to Trade", on, async () => {
    const now = (START + 2) * Q - 90000, was = account(now), p = await open({ now, stored: was, local: was, kicks: { GALAUSD: [[START + 1, 1.08]] } });
    await p.run(9000); await p.go("live"); await p.to((START + 2) * Q + 60000);
    assert.equal((await p.stored()).bot.open.filter((t) => t.symbol === "GALAUSD").length, 3);
    assert.equal(await p.page.evaluate(() => location.hash), "#live"); assert.ok(await p.page.locator("#view-live").isVisible());
    await p.go("trade"); assert.equal(await p.page.locator("#sym").inputValue(), "GALAUSD");
    await p.done();
  });

  test("a lone jump is sold in three pieces, shown with its prices and reasons, and pays as price comes back", on, async () => {
    const now = (START + 2) * Q - 90000, was = account(now), p = await open({ now, stored: was, local: was, kicks: { GALAUSD: [[START + 1, 1.08], [START + 3, 0.955]] } });
    await p.to((START + 2) * Q + 50000);
    let st = await p.stored(), l = st.bot.open.filter((t) => t.symbol === "GALAUSD");
    assert.deepEqual(l.map((t) => [t.side, t.r.v, t.r.rule[0], t.pc, t.of]), [[-1, 7, "j", 1, 3], [-1, 7, "j", 2, 3], [-1, 7, "j", 3, 3]]);
    assert.ok(l[0].at - (START + 2) * Q < 30000, `went in ${(l[0].at - (START + 2) * Q) / 1000}s after the quarter-hour`);
    await p.go("live");
    const row = p.page.locator("#wins .wcard", { hasText: "GALA" });
    assert.equal(await row.count(), 1); // one jump, one row, whatever number of pieces it was sold in
    const said = await row.innerText();
    for (const x of [/Stop/, /Sold at/, /Buys back at/, /3 pieces/, /while the market was calm/, /left/]) assert.match(said, x);
    for (const x of [l[0].sl, l[0].entry, l[0].tp]) assert.ok(said.includes(await p.price(x)), `${x} is on the row`);
    await row.click(); await p.run(300);
    const w = await p.text("#win");
    assert.equal(await p.page.locator("#win .bit").count(), 3); // the whole trade, with each piece on a line of its own
    for (const x of [/Sold at/, /Buys back at/, /Stop loss/, /jump (7\.9|8\.\d)\d*% in (30 minutes|an hour|2 hours|4 hours)/, /3 equal pieces/, /8 hours/]) assert.match(w, x);
    await p.page.locator("#wX").click();
    await p.to((START + 4) * Q + 40000);
    st = await p.stored();
    const d = st.bot.done.filter((t) => t.symbol === "GALAUSD");
    assert.ok(d.length >= 1 && d.every((t) => t.pnl > 0 && t.why === "target"), JSON.stringify(d.map((t) => [t.why, t.pnl])));
    assert.ok(st.cash > was.cash, "the bank went up");
    const who = st.team.traders[d[0].tr];
    assert.ok(who.n >= 1 && who.made > 0);
    await p.done();
  });

  test("cashing out a jump closes every piece of it that's still open", on, async () => {
    const now = (START + 2) * Q - 90000, was = account(now), p = await open({ now, stored: was, local: was, kicks: { GALAUSD: [[START + 1, 1.08]] } });
    await p.to((START + 2) * Q + 50000); await p.go("live");
    await p.page.locator("#wins .wcard", { hasText: "GALA" }).click(); await p.run(300);
    await p.page.locator("#win [data-pull]").click(); await p.run(3000);
    const st = await p.stored(), d = st.bot.done.filter((t) => t.symbol === "GALAUSD");
    assert.deepEqual([st.bot.open.filter((t) => t.symbol === "GALAUSD").length, d.map((t) => t.why)], [0, ["you", "you", "you"]]);
    assert.match(await p.text("#win"), /Finished/);
    await p.page.locator("#wX").click(); assert.equal(await p.page.locator("#wins .wcard", { hasText: "GALA" }).count(), 0);
    await p.done();
  });

  test("while it starts up it says what it's waiting for", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await open({ now, stored: was, local: was }), said = new Set();
    for (let i = 0; i < 45; i++) { await p.run(2000); said.add((await p.text("#pitH")).trim()); }
    const l = [...said]; for (const x of l) { const m = /Reading the markets, (\d+) of (\d+)/.exec(x); assert.ok(!m || +m[1] < +m[2], `stuck on "${x}"`); }
    assert.ok(l.some((x) => /Reading the longer history/.test(x)), l.join(" | "));
    assert.match(l[l.length - 1], /Watching \d+ markets\. Next look in/);
    await p.done();
  });

  test("before the first answer comes back, coins already go by their names and the chart says it's reading", on, async () => {
    const now = START * Q + 5000, was = older(now), p = await open({ now, stored: was, local: was });
    await p.run(60);
    assert.match(await p.text("body"), /LDO|WIF|TIA/); assert.doesNotMatch(await p.text("body"), /\b[A-Z0-9]{2,}USD\b/);
    assert.ok(await p.page.locator("#cv").evaluate((cv) => cv.width > 0 && cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data.some((v, i) => i % 4 === 3 && v)), "the chart is blank");
    assert.match(await p.text("#strip"), /Track saw\s+\$643 to go/);
    await p.done();
  });

  test("hours nobody was watching are played through on their real candles, and it says what happened", on, async () => {
    const now = START * Q + 5000, was = account(now, { at: now - 6 * 36e5, team: Desk.fresh(4, START - 26) });
    const p = await open({ now, stored: was, local: was, kicks: { GALAUSD: [[START - 20, 1.09], [START - 17, 0.9]] } });
    await p.run(110000);
    const st = await p.stored(), d = st.bot.done.filter((t) => t.symbol === "GALAUSD");
    assert.equal(d.length, 3);
    assert.ok(d.every((t) => t.end < now - 3 * 36e5 && t.pnl > 0));
    await p.go("live");
    assert.match(await p.text("#liveT"), /While you were away \(6 h.*\): \d+ trades? finished, \d+ won/);
    // Finished trades are listed once on this page. The list on the Trade page is the one that says how each ended.
    assert.match(await p.text("#liveD"), /GALA/); assert.doesNotMatch(await p.text("#liveF"), /hit its|ran out of time/);
    await p.go("trade"); assert.match(await p.text("#pitF"), /'s GALA (hit its target|ran out of time)|'s \w+ (hit its stop|hit its target|ran out of time)/); await p.go("live");
    await p.run(11 * 60000);
    assert.doesNotMatch(await p.text("#liveT"), /While you were away/); // that's old news by now
    await p.done();
  });

  test("a phone with nothing saved waits for your account instead of starting a new one over it", on, async () => {
    const now = START * Q + 5000, was = account(now, { cash: 512.25, n: 9 }), p = await open({ now, stored: was, dbDelay: 6000 });
    await p.run(5000);
    assert.equal(await p.page.evaluate(() => window.__sets), 0);
    await p.run(90000);
    const st = await p.stored();
    assert.ok(st.cash > 480 && st.cash < 540, `$${st.cash}`);
    assert.equal(st.n, 9);
    assert.deepEqual(st.goals.map((g) => g.name), GOALS.map((g) => g.name));
    await p.done();
  });

  test("practising on made-up prices leaves the saved account alone", on, async () => {
    const now = START * Q + 5000, was = account(now, { cash: 512.25 }), p = await open({ now, stored: was, local: was, noMcp: true });
    await p.run(20000);
    assert.match(await p.text("#note"), /made up/);
    await slide(p, -64); await p.run(3000);
    assert.equal(await p.page.locator("#list li[data-t]").count(), 1);
    await p.go("style"); await p.page.locator("#mode label", { hasText: "Dark" }).click(); await p.run(60000);
    const st = await p.stored();
    assert.deepEqual([st.cash, st.open.length, st.bot.open.length, st.n, st.bot.n], [512.25, 0, 0, 0, 0]);
    assert.equal(st.look.mode, "dark");
    await p.done();
  });

  test("your own trades work: the slide, cashing out, and a waiting order from the ticket", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await open({ now, stored: was, local: was });
    await p.run(15000);
    await slide(p, -64); await p.run(6000);
    let st = await p.stored();
    assert.deepEqual(st.open.map((t) => [t.symbol, t.side, t.stake, t.live]), [["BTCUSD", 1, 1, true]]);
    await p.page.locator("#list [data-end]").first().click(); await p.run(4000);
    st = await p.stored();
    assert.deepEqual([st.open.length, st.done.length, st.done[0].why], [0, 1, "you"]);
    await p.page.locator("#how label", { hasText: "Order ticket" }).click(); await p.run(200);
    await p.page.locator("#ticket label.s").click(); await p.page.locator("#types label", { hasText: "Limit" }).click(); await p.run(300);
    await p.page.locator("#place").click(); await p.run(6000);
    st = await p.stored();
    assert.deepEqual(st.open.map((t) => [t.side, t.kind, t.live]), [[-1, "limit", false]]);
    await p.done();
  });

  test("once the real-time price page has an address, the market on screen links to it. Until then there's no link", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await open({ now, stored: was, local: was }); await p.run(15000);
    assert.equal(await p.page.locator("#pxL").isVisible(), false); assert.deepEqual(await p.page.evaluate(() => window.PRICES), "", "the address stays out of the repo"); await p.done();
    const q = await open({ now, stored: was, local: was, prices: "https://prices.example" }, { width: 360, height: 740 }), a = q.page.locator("#pxL"), goes = () => a.evaluate((e) => [e.href, e.target, e.rel]); await q.run(15000);
    assert.equal(await a.innerText(), "Real-time prices"); const [to, ...how] = await goes(); assert.ok(to.startsWith("https://prices.example/#BTCUSD~"), to); assert.deepEqual(how, ["_blank", "noopener"]); await fits(q, "the Trade page with the link");
    await q.page.locator("#sym").selectOption("SOLUSD"); await q.run(2000); assert.ok((await goes())[0].startsWith("https://prices.example/#SOLUSD~"), "it opens on the market you're looking at"); await q.done();
  });

  test("stopping the team stops new trades, and starting it again begins from now", on, async () => {
    const now = (START + 2) * Q - 90000, was = account(now), p = await open({ now, stored: was, local: was, kicks: { GALAUSD: [[START + 1, 1.08]] } });
    await p.run(20000);
    await p.go("firm"); await p.page.locator("#fOn").click();
    await p.to((START + 2) * Q + 60000);
    let st = await p.stored();
    assert.deepEqual([st.bot.on, st.bot.open.length], [false, 0]);
    await p.page.locator("#fOn").click(); await p.run(90000);
    st = await p.stored();
    assert.equal(st.bot.on, true);
    assert.deepEqual(st.bot.open.filter((t) => t.symbol === "GALAUSD"), []); // that jump came and went while it was off
    await p.done();
  });

  test("it asks for prices no faster than Vembit allows", on, async () => {
    const now = START * Q - 60000, was = account(now), p = await open({ now, stored: was, local: was });
    await p.to(START * Q + 90000);
    const at = (await p.calls()).filter((c) => /^get_/.test(c.tool)).map((c) => c.at), most = Math.max(...at.map((t, i) => at.filter((x, j) => j >= i && x < t + 60000).length));
    assert.ok(most <= 118, `${most} in a minute`);
    const ticks = (await p.calls()).filter((c) => c.tool === "get_ticker").map((c) => c.at);
    assert.ok(ticks.some((t) => t >= START * Q + 2500 && t < START * Q + 5000), "one lands just after the quarter-hour");
    assert.ok(ticks.length <= 7, `${ticks.length} price checks in two and a half minutes`);
    await p.done();
  });

  test("the tape in the header slides when the bank moves, stands still when it doesn't, and stays in sight", on, async () => {
    const now = (START + 2) * Q - 90000, was = account(now, { cash: 84.2587 }), p = await open({ now, stored: was, local: was, kicks: { GALAUSD: [[START + 1, 1.08], [START + 3, 0.955]] } }), tape = () => p.page.locator("#ticks").evaluate((c) => c.toDataURL());
    await p.run(30000);
    assert.equal(dollars(await p.text("#cash")), 84.2587); // to the hundredth of a cent, and not rounded up on the way
    const a = await tape(); await p.run(10000);
    assert.equal(await tape(), a, "nothing is open, so nothing moves");
    await p.to((START + 3) * Q + 200000); // a jump has been sold and is coming back down
    const b = await tape(); assert.notEqual(b, a);
    await p.run(31000); assert.notEqual(await tape(), b);
    await p.go("live"); await p.page.evaluate(() => scrollTo(0, 600)); await p.run(500);
    const r = await p.page.locator("#cash").boundingBox(); assert.ok(r.y >= 0 && r.y < 60, `the bank is at ${r.y}`);
    await p.done();
  });

  test("scrolling through a long list of trades only draws the charts that come close", on, async () => {
    const now = START * Q + 5000, was = account(now, { cash: 5000, at: now - 9 * Q, team: Desk.fresh(4, START - 10) }), coins = T.ALL.filter((x) => !T.UNI.includes(x)).slice(0, 12);
    const p = await open({ now, stored: was, local: was, kicks: Object.fromEntries(coins.map((x, i) => [x, [[START - 3 - (i % 4), 1.075]]])) });
    await p.run(120000); await p.go("live"); await p.run(1000);
    assert.equal(await p.page.locator("#wins .wcard").count(), 12);
    const drawn = (y) => p.page.evaluate(async (to) => { const P = CanvasRenderingContext2D.prototype, was = P.clearRect, seen = new Set(); P.clearRect = function (...a) { if (this.canvas.closest("#wins")) seen.add(this.canvas); return was.apply(this, a); }; scrollTo(0, to); dispatchEvent(new Event("scroll")); await window.__run(20); P.clearRect = was; return seen.size; }, y);
    let again = 1; for (let i = 0; i < 5 && again; i++) { await drawn(8); again = await drawn(0); } // a new price can land in the middle of one
    assert.equal(again, 0, "a chart that was already drawn is drawn again");
    const n = await drawn(1000), close = await p.page.evaluate(() => [...document.querySelectorAll("#wins .wcard")].filter((c) => { const r = c.getBoundingClientRect(); return r.bottom > -600 && r.top < innerHeight + 600; }).length);
    assert.ok(n >= 2 && n <= close && close < 12, `${n} charts drawn, ${close} close by`);
    assert.equal(await p.page.evaluate(() => [...document.querySelectorAll("#wins canvas")].filter((c) => { const r = c.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && !c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v); }).length), 0, "a chart on the screen is blank");
    await p.done();
  });

  test("Research shows which way each market is going, from the candles the team already has", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await open({ now, stored: was, local: was, kicks: { BTCUSD: [[START - 15, 1.1]], ETHUSD: [[START - 30, 0.9]] } });
    await p.run(130000); await p.go("firm"); await p.page.locator('[data-dept="research"]').click(); await p.run(400);
    const row = (n) => p.page.locator(".mkts tbody tr", { hasText: n }).innerText();
    assert.match(await row("Bitcoin"), /up[\s\S]*up[\s\S]*up/); assert.match(await row("Ethereum"), /down[\s\S]*down[\s\S]*down/);
    await p.done();
  });

  // ---- products that fill as the trades gain
  const money = (t) => { const v = dollars(t.replace("¢", "")); return /¢/.test(t) ? v / 100 : v; };
  const shelf = (p) => p.page.$$eval("#rack .tile:not(#strip)", (l) => l.map((e) => ({ name: e.querySelector("b").textContent, price: e.querySelector("small").textContent, bar: parseFloat(e.querySelector(".track i").style.width) })));

  test("while trades are going, products fill with what they've made so far, on the Trade page and on Live", on, async () => {
    const now = (START + 2) * Q - 90000, was = account(now, { cash: 5000, peak: 5000 }), p = await open({ now, stored: was, local: was, kicks: { GALAUSD: [[START + 1, 1.08], [START + 3, 0.975]] } });
    await p.to((START + 2) * Q + 50000);
    assert.match(await p.text("#rackT"), /behind|^Down|Filling|^A /); assert.match(await p.text("#rackS"), /^1 trade open\./);
    await p.to((START + 3) * Q); const seen = [];
    for (let i = 0; i < 6; i++) {
      await p.run(140000); await p.go("live"); await p.run(300);
      const x = money(await p.text("#rackV")), rows = (await p.page.locator("#wins .wcard .wt .num").allInnerTexts()).map(money), tiles = await shelf(p);
      assert.ok(Math.abs(x - rows.reduce((a, b) => a + b, 0)) < 0.011 * rows.length, `the shelf says ${x}, the trades say ${rows}`);
      assert.equal(tiles.length, 4);
      for (const t of tiles) assert.ok(Math.abs(t.bar - Math.min(100, (Math.max(0, x) / money(t.price)) * 100)) < 1.2, `${t.name} at ${t.price} is ${t.bar}% full with ${x}`);
      const got = L.at(x, L.steps(GOALS)).got; if (got) assert.equal((await p.text("#rackT")).toLowerCase(), got.name); seen.push(got && got.price);
      await p.go("trade"); assert.deepEqual((await shelf(p)).map((t) => t.name), tiles.map((t) => t.name));
    }
    assert.ok(seen[seen.length - 1] >= 5, `it got to ${seen}`); assert.ok(new Set(seen).size >= 3, "it went up a step at a time");
    await p.go("firm"); assert.ok(!(await p.page.locator("#rack").isVisible()));
    await p.done();
  });

  test("each open trade fills a product of its own, and a finished winner shows what it was enough for", on, async () => {
    const now = (START + 2) * Q - 90000, was = account(now, { cash: 5000, peak: 5000 }), p = await open({ now, stored: was, local: was, kicks: { GALAUSD: [[START + 1, 1.08], [START + 3, 0.975]] } });
    await p.to((START + 3) * Q + 500000); await p.go("live"); await p.run(300);
    const row = p.page.locator("#wins .wcard", { hasText: "GALA" }), x = money(await row.locator(".wt .num").innerText()), a = L.at(x, L.steps(GOALS));
    assert.ok(a.got, `it's only up ${x}`); const said = await row.locator(".rung").innerText();
    assert.ok(said.includes(`${a.got.short} so far`), said); assert.ok(said.includes(L.money(a.next.price)), said);
    assert.ok(Math.abs((await row.locator(".rung .track i").evaluate((e) => parseFloat(e.style.width))) - a.part * 100) < 1.5);
    await row.click(); await p.run(300); assert.ok((await p.text("#wB")).includes(L.words(x, L.steps(GOALS))[0]));
    await p.page.locator("#win [data-pull]").click(); await p.run(1500); await p.page.locator("#wX").click(); await p.run(300);
    const st = await p.stored(), made = st.bot.done.filter((t) => t.symbol === "GALAUSD").reduce((q, t) => q + t.pnl, 0), won = L.at(made, L.steps(GOALS)).got;
    assert.match(await p.text("#toast"), new RegExp(`GALA \\+.*${won.name}`));
    const best = st.bot.done.find((t) => t.symbol === "GALAUSD"), b = L.at(best.pnl, L.steps(GOALS)).got;
    assert.ok((await p.page.locator("#liveD li", { hasText: "GALA" }).first().locator(".sr").textContent()).includes(b.name));
    await p.done();
  });

  test("with nothing open the shelf shows how the day is going", on, async () => {
    const now = START * Q + 5000, d = new Date(now).toDateString(), up = account(now, { cash: 104.5, day: { d, from: 100, put: 0 } }), p = await open({ now, stored: up, local: up });
    await p.run(20000);
    assert.equal(await p.text("#rackT"), "A chocolate bar"); assert.equal(await p.text("#rackV"), "+$4.50"); assert.match(await p.text("#rackS"), /^Today so far\. 50¢ more is an ice cream cone\./);
    await p.done();
    const down = account(now, { cash: 97.9, day: { d, from: 100, put: 0 } }), q = await open({ now, stored: down, local: down });
    await q.run(20000);
    assert.equal(await q.text("#rackT"), "Down a cup of coffee"); assert.deepEqual((await shelf(q)).map((t) => t.bar), [0, 0, 0, 0]);
    await q.done();
  });

  test("with too little in the bank to trade it says so, and how to put some in", on, async () => {
    const now = START * Q + 5000, was = account(now, { cash: 0.01 }), p = await open({ now, stored: was, local: was });
    await p.run(20000); assert.match(await p.text("#rackS"), /^There's under \$1 in the bank, so nothing can trade\. Tap \+ up top to add play money\.$/); await p.go("live"); assert.match(await p.text("#liveT"), /The bank is too low for the team to trade/);
    const add = async (x) => { await p.page.locator("#fund").click(); await p.page.locator("#fdA").fill(String(x)); await p.page.locator("#sheet .go").click(); await p.run(2000); };
    await add(5); await p.run(70000); assert.doesNotMatch(await p.text("#rackS"), /under/); assert.match(await p.text("#liveT"), /breakouts only, because a jump takes about \$9/);
    await add(100); assert.doesNotMatch(await p.text("#liveT"), /too low|breakouts only/);
    await p.done();
  });

  test("it says what's been gained once, when the running trades first get there", on, async () => {
    const now = START * Q + 5000, was = account(now, { cash: 3000, peak: 3000, bot: Object.assign(G.hatch("Sprout & Partners"), { on: false, risk: 1, limit: 50 }) });
    const p = await open({ now, stored: was, local: was, kicks: { BTCUSD: [[START + 1, 1.012], [START + 2, 0.99], [START + 3, 1.0101], [START + 4, 1.012]] } });
    await p.run(12000);
    await p.page.locator("#how label", { hasText: "Order ticket" }).click(); await p.page.locator("#amt").fill("500"); await p.page.locator("#levN").fill("10"); await p.page.locator("#levN").blur(); await p.run(200);
    const at = await p.page.evaluate(() => window.__price("BTCUSD")); await p.page.locator("#iS").fill(String((at * 0.95).toFixed(4))); await p.page.locator("#iS").blur(); await p.page.locator("#iT").fill(String((at * 1.09).toFixed(4))); await p.page.locator("#iT").blur(); await p.run(300);
    await p.page.locator("#place").click(); await p.run(3000); assert.equal((await p.stored()).open.length, 1);
    const said = []; let was2 = ""; for (let i = 0; i < 400; i++) { await p.run(10000); const t = await p.page.locator("#toast").textContent(); if (t !== was2) { was2 = t; said.push(t); } if (i === 60 || i === 200) await p.page.evaluate(() => { document.dispatchEvent(new Event("keydown")); }); }
    const ups = said.filter((t) => /^Up /.test(t)); assert.ok(ups.length >= 2, said.join(" | "));
    const names = ups.map((t) => t.replace(/^Up [^.]*?\d\. /, "")); assert.equal(new Set(names).size, names.length, `said twice: ${names.join(" | ")}`);
    assert.match(ups[0], /^Up \$?[\d.,]+¢?\. That's an? .+\.$/);
    await p.done();
  });

  test("what you're saving for fills with what its open trades have made, on top of what's already banked", on, async () => {
    const now = (START + 2) * Q - 90000, was = account(now, { cash: 5000, peak: 5000, goals: [{ id: "g1", name: "Track saw", price: 640, pot: 64, cat: "tools" }, { id: "g2", name: "Trip to the coast", price: 900, pot: 0 }] });
    const p = await open({ now, stored: was, local: was, kicks: { GALAUSD: [[START + 1, 1.08], [START + 3, 0.975]] } });
    await p.to((START + 3) * Q + 500000);
    const st = await p.stored(), pot = st.goals[0].pot, on2 = await p.page.locator("#strip .track").evaluate((e) => [...e.children].map((i) => parseFloat(i.style.width)));
    assert.ok(Math.abs(on2[0] - (pot / 640) * 100) < 0.2, `${on2} with ${pot}`); assert.ok(on2[1] > 0.5, `${on2}`);
    await p.go("haul"); const g = p.page.locator(".goal").first();
    assert.match(await g.innerText(), /earned\. \$[\d.]+ to go\. \+\$[\d.]+ more in open trades\./); assert.ok((await g.locator(".track").evaluate((e) => parseFloat(e.children[1].style.width))) > 0.5);
    assert.equal(await p.page.locator(".goal").nth(1).locator(".track").evaluate((e) => parseFloat(e.children[1].style.width)), 0);
    await p.done();
  });

  test("a question to the firm gets an answer, with which way the markets are going among the facts it's given", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await open({ now, stored: was, local: was, answer: "It was stopped out.", kicks: { BTCUSD: [[START - 15, 1.1]] } });
    await p.run(130000); await p.go("firm"); await p.page.locator("#qIn").fill("Why did the last trade fail?"); await p.page.locator("#qGo").click(); await p.run(3000);
    assert.equal(await p.text("#qOut"), "It was stopped out.");
    const asked = (await p.page.evaluate(() => window.__asked)).join(" "); assert.match(asked, /Why did the last trade fail\?/); assert.match(asked, /"BTCUSD":\{"15m":"up"/);
    await p.done();
  });

  test("every product drawing is lit from where it really starts to where it really ends", on, async () => {
    const now = START * Q + 5000, was = account(now), p = await open({ now, stored: was, local: was });
    const off = await p.page.evaluate(() => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), e = document.createElementNS("http://www.w3.org/2000/svg", "path"); s.append(e); document.body.append(s); const o = []; for (const [k, a] of Object.entries(Ladder.ART)) { e.setAttribute("d", a.d); const b = e.getBBox(); if (Math.abs(b.y - a.top) > 1 || Math.abs(b.y + b.height - a.foot) > 1 || b.x < 0 || b.x + b.width > 100) o.push(`${k}: ${b.y} to ${b.y + b.height}`); } return o; });
    assert.deepEqual(off, []); await p.done();
  });

  for (const [width, mode] of [[360, "light"], [390, "dark"]]) test(`every page fits a ${width} pixel phone, with nothing too small to read or tap, on a ${mode} background`, on, async () => {
    const now = START * Q + 5000, was = account(now, { at: now - 6 * 36e5, team: Desk.fresh(4, START - 26), look: { main: "#ffd60a", pop: "#14130e", cand: "sky", mode } });
    const p = await open({ now, stored: was, local: was, kicks: { GALAUSD: [[START - 20, 1.09], [START - 17, 0.96]], CHIPUSD: [[START - 9, 1.07]], LINKUSD: [[START - 12, 1.02]] } }, { width, height: 780 });
    await p.run(130000);
    const look = (where) => fits(p, where);
    for (const g of ["trade", "live", "firm", "shop", "haul", "style"]) { await p.go(g); await p.run(500); await look(g); }
    await p.go("firm"); const n = await p.page.locator("#depts button").count(); for (let i = 0; i < n; i++) { await p.page.locator("#depts button").nth(i).click(); await p.run(300); await look("the firm, part " + i); }
    await p.go("live"); await p.page.locator("#wins .wcard").first().click(); await p.run(300); await look("a trade's window"); await p.page.locator("#wX").click();
    await p.go("trade"); await p.page.locator("#how label", { hasText: "Order ticket" }).click(); await p.run(300); await look("the order ticket");
    await p.page.evaluate(() => scrollTo(0, 0)); await p.page.locator("#fund").click(); await p.run(300); await look("adding play money");
    await p.done();
  });
});
