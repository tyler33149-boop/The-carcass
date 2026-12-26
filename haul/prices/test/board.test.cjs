// The grid on the page: adding tiles, pinning them to a market, sizing, moving, taking them off, and finding them all again tomorrow.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { on, fits, open, SNAP } = require("./window.cjs");
const G = require("../site/grid.js");
const START = G.start().tiles.map((t) => t.kind);

test.describe("Your grid", { concurrency: 4 }, () => {
  test("it opens with a grid ready to use, and the one you make is there when you come back", on, async () => {
    const p = await open(); await p.vembit(SNAP, 100, 0.5, true); assert.deepEqual(await p.kinds(), START); assert.match(await p.text("#mine h2"), /Your grid/);
    await p.tap("#more"); await p.tap("#sheet [data-add=notes]"); assert.deepEqual(await p.kinds(), START.concat("notes"));
    await p.page.reload(); await p.run(400); assert.deepEqual(await p.kinds(), START.concat("notes")); await p.done();
  });

  test("the list says what each tile is for, and the one you tap goes on the end of your grid", on, async () => {
    const p = await open("", { grid: ["chart", "from"] }); await p.vembit(SNAP, 100, 0.5, true); await p.tap("#more2"); const t = await p.text("#sheet");
    for (const k of Object.values(G.KINDS)) assert.ok(t.includes(k.name) && t.includes(k.why), k.name); for (const [, n] of G.GROUPS) assert.ok(t.includes(n), n); assert.match(t, /MB an hour/, "the hungry ones say what they use");
    assert.ok(await p.page.locator("#sheet [data-add=from]").isDisabled()); assert.match(await p.text("#sheet [data-add=from]"), /On your grid/); await p.tap("#sheet [data-add=candles]");
    assert.ok(!(await p.page.locator("#sheet").isVisible())); assert.deepEqual(await p.kinds(), ["chart", "from", "candles"]); assert.deepEqual((await p.saved()).tiles.map((x) => x.kind), ["chart", "from", "candles"]);
    assert.ok(await p.v(() => { const r = document.querySelector("[data-kind=candles]").getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight - 100; }), "you're taken to it"); assert.match(await p.text("#said"), /Candles added/); await p.done();
  });

  test("a price tile asks which market, stays on it, and a tap on it puts that market at the top", on, async () => {
    const p = await open("", { grid: ["chart"] }); await p.vembit(SNAP, 100, 0.5, true); await p.tap("#more"); await p.tap("#sheet [data-add=price]"); assert.match(await p.text("#sheet"), /Which market/); await p.tap("#sheet [data-mk=ETHUSD]"); await p.run(500);
    assert.match(await p.tile("price").innerText(), /Ethereum/); assert.match(await p.say("price"), /1,576\.50/); await p.vembit({ ETHUSD: 1577.75 }); assert.match(await p.say("price"), /1,577\.75/);
    await p.tap(p.tile("price").locator("button.go")); assert.equal(await p.text("#price"), "1,577.75"); assert.equal((await p.saved()).tiles[1].sym, "ETHUSD"); await p.done();
  });

  test("each tile follows the top until you give it a market of its own", on, async () => {
    const p = await open("", { grid: ["log", "room"] }); await p.vembit(SNAP, 100, 0.5, true); await p.tap(p.tile("log").locator(".dots")); const mk = p.page.locator("#sheet select.mk"); assert.match(await mk.locator("option").first().innerText(), /Same as the top/); await mk.selectOption("ETHUSD"); await p.run(60); await p.tap("#sheet .x");
    assert.match(await p.tile("log").locator("header").innerText(), /ETH/); await p.vembit({ ETHUSD: 1580, BTCUSD: 49440 }); await p.run(300); assert.match(await p.say("log"), /1,580\.00/); assert.doesNotMatch(await p.say("log"), /49,440/);
    await p.tap("#strip [data-s=SOLUSD]"); await p.vembit({ ETHUSD: 1581 }); await p.run(300); assert.match(await p.say("log"), /1,581\.00/, "changing the top doesn't move it"); assert.match(await p.tile("room").locator("header").innerText(), /^Room for the fee/);
    await p.tap(p.tile("log").locator(".dots")); await mk.selectOption(""); await p.tap("#sheet .x"); await p.vembit({ SOLUSD: 61 }); await p.run(300); assert.match(await p.say("log"), /61\.000/); await p.done();
  });

  test("a tile can be made bigger, moved and taken off from its own menu, and taking one off can be undone", on, async () => {
    const p = await open("", { grid: ["chart", "room", "book", "from"] }); await p.vembit(SNAP, 100, 0.5, true); const box = (k) => p.v((k) => { const r = document.querySelector(`[data-kind=${k}]`).getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }, k), menu = (k) => p.tap(p.tile(k).locator(".dots"));
    const [w] = await box("book"); await menu("book"); await p.tap(p.page.locator("#sheet label", { hasText: "Big" })); await p.tap("#sheet .x"); assert.ok((await box("book"))[0] > w * 1.9, "twice as wide"); assert.equal((await p.saved()).tiles[2].size, "big");
    await menu("book"); await p.tap("#sheet [data-do=up]"); assert.deepEqual(await p.kinds(), ["chart", "book", "room", "from"]); await p.tap("#sheet [data-do=down]"); await p.tap("#sheet [data-do=down]"); assert.deepEqual(await p.kinds(), ["chart", "room", "from", "book"]); assert.ok(await p.page.locator("#sheet [data-do=down]").isDisabled(), "it's last"); assert.match(await p.text("#said"), /4 of 4/);
    await p.tap("#sheet [data-do=off]"); assert.deepEqual(await p.kinds(), ["chart", "room", "from"]); assert.match(await p.text("#toast"), /Order book is off your grid/); await p.tap("#toast button"); assert.deepEqual(await p.kinds(), ["chart", "room", "from", "book"]); assert.equal((await p.saved()).tiles[3].size, "big");
    await menu("room"); await p.tap("#sheet [data-do=off]"); await p.run(9000); assert.ok(!(await p.page.locator("#toast").isVisible()), "the offer goes away by itself"); await p.done();
  });

  test("Arrange turns the grid into a plan you can drag around", on, async () => {
    const p = await open("", { grid: ["chart", "room", "book", "flow", "from"] }), at = (k) => p.v((k) => { const r = document.querySelector(`[data-kind=${k}] .grip`).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, k), mouse = p.page.mouse; await p.vembit(SNAP, 100, 0.5, true);
    const tall = await p.v(() => document.querySelector("#grid").offsetHeight); await p.tap("#arrange", 400); assert.equal(await p.text("#arrange"), "Done"); assert.ok((await p.v(() => document.querySelector("#grid").offsetHeight)) < tall * 0.6, "small enough to see most of it at once"); assert.ok(!(await p.tile("chart").locator("canvas").isVisible()));
    const drag = async (k, to, dy) => { const a = await at(k), b = await at(to); await mouse.move(a.x, a.y); await mouse.down(); for (let i = 1; i <= 8; i++) { await mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y + dy - a.y) * i) / 8); await p.run(40); } };
    await p.v(() => document.querySelector("#mine").scrollIntoView()); await p.run(60); await drag("from", "room", -55); assert.ok(await p.tile("from").evaluate((e) => e.classList.contains("held"))); await mouse.up(); await p.run(300);
    assert.deepEqual(await p.kinds(), ["chart", "from", "room", "book", "flow"]); assert.deepEqual((await p.saved()).tiles.map((t) => t.kind), ["chart", "from", "room", "book", "flow"]); assert.match(await p.text("#said"), /Where it comes from, 2 of 5/);
    await drag("chart", "room", 0); await p.page.keyboard.press("Escape"); await mouse.up(); await p.run(300); assert.deepEqual(await p.kinds(), ["chart", "from", "room", "book", "flow"], "Escape puts it back");
    await p.tile("book").locator(".grip").focus(); await p.page.keyboard.press("ArrowRight"); await p.run(60); assert.deepEqual(await p.kinds(), ["chart", "from", "room", "flow", "book"]); await p.page.keyboard.press("ArrowUp"); await p.page.keyboard.press("ArrowUp"); await p.run(60); assert.deepEqual(await p.kinds(), ["chart", "from", "book", "room", "flow"]);
    assert.ok(await p.tile("book").locator(".grip").evaluate((e) => e === document.activeElement), "and it keeps the keyboard"); await p.tap("#arrange", 400); assert.ok(await p.tile("chart").locator("canvas").isVisible()); await p.done();
  });

  test("while arranging, a tap changes a tile's size or takes it off, and you can start over and undo that too", on, async () => {
    const p = await open("", { grid: ["chart", "notes", "from"] }); await p.tap("#arrange", 300); const fit = p.tile("notes").locator(".fit"); assert.equal(await fit.innerText(), "Wide"); await p.tap(fit); assert.equal(await fit.innerText(), "Big"); assert.equal((await p.saved()).tiles[1].size, "big"); for (const w of ["Small", "Tall", "Wide"]) { await p.tap(fit); assert.equal(await fit.innerText(), w, "sizes go up, then start again"); }
    assert.ok(await p.tile("from").locator(".fit").isDisabled(), "this one has one size"); await p.tap(p.tile("chart").locator(".off")); assert.deepEqual(await p.kinds(), ["notes", "from"]);
    await p.tap("#over"); assert.deepEqual(await p.kinds(), START); assert.match(await p.text("#toast"), /back to the way it started/); await p.tap("#toast button"); assert.deepEqual(await p.kinds(), ["notes", "from"]); await p.done();
  });

  test("Vembit is asked for the markets on your tiles, and never for more than it allows", on, async () => {
    const far = ["GALAUSD", "WLDUSD", "ETCUSD", "JUPUSD", "ARBUSD", "AXSUSD", "SANDUSD", "APEUSD", "GMTUSD", "OPUSD", "INJUSD"], now = () => p.v(() => new URLSearchParams(window.__net.es.filter((x) => !x.shut).pop().url.split("?")[1]).get("s").split(","));
    const p = await open("", { grid: ["chart"].concat(far.slice(0, 10).map((sym) => ({ kind: "price", sym }))) }); assert.deepEqual((await now()).slice(12), far.slice(0, 10)); await p.vembit(SNAP, 100, 0.5, true);
    await p.tap("#more"); await p.tap("#sheet [data-add=price]"); await p.page.locator("#sheet select.mk").selectOption(far[10]); await p.run(100); await p.tap("#sheet .add"); assert.deepEqual((await now()).slice(12), far); for (const s of ["SEIUSD", "TIAUSD", "LDOUSD"]) { await p.page.locator("#pick").selectOption(s); await p.run(100); } const l = await now(); assert.equal(l.length, 24); assert.ok(l.includes("LDOUSD") && far.every((s) => l.includes(s)));
    await p.tap("#more"); await p.tap("#sheet [data-add=price]"); await p.page.locator("#sheet select.mk").selectOption("NEARUSD"); await p.run(100); await p.tap("#sheet .add"); assert.match(await p.text("#sheet"), /11 markets besides the quick picks/); assert.equal((await p.saved()).tiles.length, 12, "so it wasn't added"); await p.done();
  });

  test("only the tiles you can see ask for anything", on, async () => {
    const p = await open("", { grid: ["chart", "log", "log", "log", "book", "candles"] }); await p.vembit(SNAP, 100, 0.5, true); await p.run(3000); assert.deepEqual(await p.asked(/depth|klines/), []);
    await p.v(() => document.querySelector("[data-kind=book]").scrollIntoView()); await p.run(3000); const n = (await p.asked(/depth/)).length; assert.ok(n >= 2 && n <= 5, `${n}`); await p.v(() => scrollTo(0, 0)); await p.run(300); const m = (await p.asked(/depth/)).length; await p.run(20000); assert.ok((await p.asked(/depth/)).length <= m + 3, "it stops soon after you scroll away"); await p.done();
  });

  test("if the phone won't keep anything, the grid still works and says it won't be remembered", on, async () => {
    const p = await open("", { cfg: { noKeep: true } }); await p.tap("#more"); await p.tap("#sheet [data-add=notes]"); assert.deepEqual(await p.kinds(), START.concat("notes")); assert.match(await p.text("#toast"), /won't be here next time/); await p.done();
  });

  test("something odd in what was saved can't break the page or run in it", on, async () => {
    const p = await open("", { grid: { v: 1, tiles: [{ id: 1, kind: "chart", sym: "\"><img src=x onerror=window.__bad=1>" }, { id: 1, kind: "notes", o: { text: "</textarea><img src=x onerror=window.__bad=1>" } }, { kind: "rocket" }] } }); await p.run(500);
    assert.deepEqual(await p.kinds(), ["chart", "notes"]); assert.equal(await p.v(() => window.__bad), undefined); assert.match(await p.tile("notes").locator("textarea").inputValue(), /<\/textarea><img/); await p.done();
  });

  test("the grid, the list, a tile's menu and the plan all fit and can be tapped, on phones and a computer", on, async () => {
    for (const [w, h, scheme] of [[360, 740, "light"], [390, 844, "dark"], [1280, 800, "light"], [1720, 950, "dark"]]) {
      const p = await open("", { size: { width: w, height: h }, scheme }), where = `${w} wide, ${scheme}`; await p.vembit(SNAP, 117, 0.5, true); await p.run(600); await p.tap("#more"); await fits(p, `${where}, the list`); await p.tap("#sheet [data-add=price]"); await fits(p, `${where}, which market`); await p.tap("#sheet .x");
      await p.tap(p.tile("candles").locator(".dots")); await fits(p, `${where}, a menu`); assert.ok(await p.v(() => { const r = document.querySelector("#sheet").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1; }), `${where}: the whole sheet is on the screen`); await p.tap("#sheet .x"); await p.tap("#arrange", 400); await fits(p, `${where}, the plan`); await p.done();
    }
  });
});
