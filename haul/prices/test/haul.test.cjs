// What Haul hands the window: that it's read once, kept, checked again each time it's used, and followed until each trade is over.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Link = require("../site/link.js");
const Haul = require("../site/haul.js");
const near = (a, b, by = 1e-6, why) => assert.ok(Math.abs(a - b) <= by, `${why || ""} ${a} should be ${b}`);
const NOW = Date.UTC(2026, 11, 26, 20, 12), ID = "a1B2c3D4e5F6g7H8j9K0mn", SEEN = NOW - 4000;
const LONG = { group: "a", who: "me", sym: "BTCUSD", side: 1, lev: 50, stake: 20, entry: 50000, sl: 49800, tp: 50400, gone: 0, cost: 0.0002 };
const SHORT = { group: "b", who: "Finch", sym: "GALAUSD", side: -1, lev: 10, stake: 2, entry: 0.0165, sl: 0.018, tp: 0.016, gone: 0, cost: 0.0006 };
const sent = (o) => Link.pack(Object.assign({ sym: "BTCUSD", real: true, bal: 104.5, rest: 100, at: SEEN, id: ID, gaps: { GALAUSD: 0.00001 }, trades: [LONG, SHORT] }, o));
// A browser's drawer, and a page that's just been opened with it.
const drawer = (t = null) => ({ t, get() { return this.t; }, set(x) { this.t = x; } });
const page = (keep = drawer(), at = NOW) => { const c = { at }; return Object.assign(Haul.start({ keep, now: () => c.at, known: (s) => s !== "NEWUSD" }), { c, keep }); };

test("what Haul hands over is there now, and still there the next time the page is opened", () => {
  const h = page(); assert.equal(h.get(), null); assert.deepEqual(h.take(sent()), { sym: "BTCUSD", news: true });
  for (const x of [h, page(h.keep)]) { const d = x.get(); assert.deepEqual([d.real, d.bal, d.rest, d.at, d.id, d.trades.length], [true, 104.5, 100, SEEN, ID, 2]); assert.equal(x.half("GALAUSD"), 0.00001); assert.equal(x.half("BTCUSD"), 0); }
});

test("a plain market is only a market, one this page doesn't have is none, and nonsense is nothing", () => {
  const h = page(); h.take(sent()); assert.deepEqual(h.take("solusd"), { sym: "SOLUSD", news: false }); assert.deepEqual(h.take("NEWUSD"), { sym: "", news: false }); for (const x of ["", "%", "%E0%A4%A", "<b>", "a=b"]) assert.deepEqual(h.take(x), { sym: "", news: false }); assert.equal(h.get().trades.length, 2, "what was there stays");
  assert.deepEqual(h.take(sent({ sym: "NEWUSD", bal: 7 })), { sym: "", news: true }, "the rest of it still counts"); assert.equal(h.get().bal, 7);
});

test("an older link from the phone's history doesn't undo a newer one, and one from the future can't stand in the way of the next", () => {
  const h = page(); h.take(sent()); assert.deepEqual(h.take(sent({ sym: "ETHUSD", at: SEEN - 60000, bal: 9 })), { sym: "ETHUSD", news: false }); assert.equal(h.get().bal, 104.5);
  h.take(sent({ at: NOW + 9e9, bal: 1 })); assert.equal(h.get().at, NOW); const later = page(h.keep, NOW + 60000); assert.equal(later.get().at, NOW, "it isn't newer each time it's read"); assert.equal(later.take(sent({ at: NOW + 50000, bal: 3 })).news, true); assert.equal(later.get().bal, 3);
});

test("it knows when it was last opened, so a link back can go to whichever app that was", () => {
  const h = page(); h.take(sent()); assert.equal(h.get().came, NOW); h.c.at += 5000; h.take(sent()); assert.equal(h.get().came, NOW + 5000, "the same link again is another visit"); h.c.at += 5000; h.take(sent({ at: SEEN - 9000 })); assert.equal(h.get().came, NOW + 5000, "an old one from the phone's history isn't");
  assert.equal(page(h.keep, NOW + 9e5).get().came, NOW + 5000); const odd = page(drawer(h.keep.t.replace(/"came":\d+/, '"came":9e99')), NOW + 9e5); assert.equal(odd.get().came, NOW + 9e5, "never later than now"); assert.equal(page(drawer(h.keep.t.replace(/,?"came":\d+/, ""))).get().came, SEEN, "one kept by an older version of this page");
});

test("the Trading Desk's trades keep their names, and which ones are real money", () => {
  const bot = Object.assign({}, SHORT, { who: "EMA Trend Cross", group: "p" }), h = page(); assert.equal(h.take(sent({ desk: true, trades: [bot, Object.assign({}, bot, { group: "q", real: true }), LONG] })).news, true); assert.deepEqual(h.groups().map((g) => [g.who, g.real]), [["EMA Trend Cross", false], ["EMA Trend Cross", true], ["me", false]]); assert.deepEqual([h.bal(), h.get().desk], [0, true]);
});

test("a trade is over once the price gets to its stop or its target, and that's remembered", () => {
  const h = page(); h.take(sent()); assert.deepEqual(h.heard("BTCUSD", 50399), []); assert.deepEqual(h.heard("ETHUSD", 1), []); h.c.at += 9000; const [x] = h.heard("BTCUSD", 50400.5); assert.equal(x.sym, "BTCUSD"); assert.deepEqual(x.done, { how: "target", at: NOW + 9000 });
  assert.deepEqual(h.heard("BTCUSD", 49000), [], "it's only over once"); for (const y of [h, page(h.keep)]) assert.deepEqual(y.get().trades.map((t) => t.done && t.done.how), ["target", null]);
  h.take(sent()); assert.equal(h.get().trades[0].done.how, "target", "the same link again knows no better"); h.take(sent({ at: SEEN + 1 })); assert.equal(h.get().trades[0].done, null, "a newer one does");
});

test("the pieces of one idea are one trade: what's bought back is counted where it was, the rest where the price is", () => {
  const p = (tp) => Object.assign({}, SHORT, { group: "v", tp }), h = page(); h.take(sent({ trades: [p(0.016), LONG, p(0.0155), p(0.015)] })); let [v, l] = h.groups(); assert.deepEqual([v.who, v.all.length, v.open.length, v.stake, v.tps, v.sl], ["Finch", 3, 3, 6, [0.016, 0.0155, 0.015], 0.018]); assert.deepEqual([l.who, l.all.length], ["me", 1]); near(v.entry, 0.0165);
  near(Haul.worth(v, 0.016), 3 * Link.worth(v.all[0], 0.016)); h.heard("GALAUSD", 0.01599); [v] = h.groups(); assert.deepEqual([v.open.length, v.tps], [2, [0.0155, 0.015]]); const one = Link.worth(v.all[0], 0.016); near(Haul.worth(v, 0.0162), one + 2 * Link.worth(v.all[1], 0.0162));
  near(Haul.at(v, "sl"), one + 2 * Link.worth(v.all[1], 0.018), 1e-6, "if the rest goes at the stop"); near(Haul.at(v, "tp"), one + Link.worth(v.all[1], 0.0155) + Link.worth(v.all[2], 0.015), 1e-6, "if each gets where it's going"); near(Haul.even(v), Link.even(v.all[1]), 1e-9);
});

test("a made-up link can't pass two different trades off as one", () => {
  const h = page(); h.take(sent({ trades: [LONG, Object.assign({}, SHORT, { group: "a" }), Object.assign({}, LONG, { side: -1, sl: 50200, tp: 49000 })] })); assert.equal(h.groups().length, 3);
});

test("the whole balance, live: what isn't in these trades, and what each would come to now", () => {
  const h = page(); h.take(sent()); const [a, b] = h.groups(), at = { BTCUSD: 50100, GALAUSD: 0.0163 }; near(h.total((s) => at[s]), 100 + Haul.worth(a, 50100) + Haul.worth(b, 0.0163)); assert.equal(h.total((s) => (s === "BTCUSD" ? 50100 : null)), null, "no price, no guess");
  h.heard("BTCUSD", 49700); near(h.total((s) => ({ BTCUSD: 60000, GALAUSD: 0.0163 })[s]), 100 + Link.worth(h.get().trades[0], 49800) + Haul.worth(b, 0.0163), 1e-6, "a finished one doesn't move any more");
});

test("it says so when nobody was watching for a while, because a trade may have closed in that time", () => {
  const h = page(); h.take(sent()); h.beat(true); assert.equal(h.get().away, false); for (let i = 0; i < 9; i++) { h.c.at += 30000; h.beat(true); } assert.equal(h.get().away, false); h.c.at += 60000; h.beat(false); h.c.at += 60000; h.beat(true); assert.equal(h.get().away, true, "two minutes without a price"); h.c.at += 1000; h.beat(true); assert.equal(h.get().away, true, "it can't be taken back");
  const l = page(h.keep, NOW + 36e5); l.beat(true); assert.equal(l.get().away, true, "opened again an hour later"); l.take(sent({ at: NOW + 36e5 })); l.beat(true); assert.equal(l.get().away, false, "until Haul says where things stand");
});

test("the markets of open trades are followed, yours first, and only ones the page has", () => {
  const t = (group, who, sym) => Object.assign({}, LONG, { group, who, sym }), h = page(); h.take(sent({ trades: [t("a", "Finch", "ETHUSD"), t("b", "out", "NEWUSD"), t("c", "me", "BTCUSD"), t("d", "Rook", "ETHUSD"), t("e", "out", "SOLUSD")] })); assert.deepEqual(h.markets(), ["BTCUSD", "SOLUSD", "ETHUSD"]); h.heard("ETHUSD", 50400); assert.deepEqual(h.markets(), ["BTCUSD", "SOLUSD"]); assert.deepEqual(page().markets(), []);
});

test("its tile is put on the grid once, and that's remembered through every link after it", () => {
  const h = page(); assert.equal(h.placed(), false); h.take(sent()); h.place(); assert.equal(h.placed(), true); h.take(sent({ at: SEEN + 5 })); assert.equal(h.placed(), true); assert.equal(page(h.keep).placed(), true);
});

test("another tab's news is picked up, and this one's own watch goes on", () => {
  const keep = drawer(), a = page(keep), b = page(keep); a.take(sent()); assert.equal(b.get(), null); assert.equal(b.sync(), true); assert.equal(b.get().bal, 104.5); assert.equal(b.sync(), false, "nothing new"); for (let i = 0; i < 5; i++) { b.c.at += 60000; b.beat(true); } a.heard("BTCUSD", 49000); assert.equal(b.sync(), true); assert.equal(b.get().trades[0].done.how, "stop"); b.beat(true); assert.equal(b.get().away, false);
  keep.t = null; assert.equal(b.sync(), false, "a drawer that's been emptied doesn't take away what's on the screen"); assert.equal(b.get().bal, 104.5);
});

test("what was kept is checked before it's used", () => {
  const good = JSON.parse((() => { const h = page(); h.take(sent()); h.heard("BTCUSD", 49000); return h.keep.t; })());
  for (const t of ["", "null", "7", "[]", "{", JSON.stringify({ v: 2, text: good.text, at: good.at }), JSON.stringify({ v: 1, text: 5 }), JSON.stringify({ v: 1, text: "BTCUSD" }), JSON.stringify({ v: 1, text: "~".repeat(90000), at: NOW })]) assert.equal(page(drawer(t)).get(), null, t.slice(0, 40));
  const odd = page(drawer(JSON.stringify(Object.assign({}, good, { done: [[0, "stop", NOW - 5], [1, "sold", NOW], [9, "stop", NOW], ["__proto__", "stop", NOW], [1, "target", "x"], [1, "gone", NOW], null, 4], at: "soon" })))); assert.deepEqual(odd.get().trades.map((t) => t.done), [{ how: "stop", at: NOW - 5 }, null]); assert.ok(odd.get().at <= NOW);
});

test("a browser that keeps nothing still shows what came in", () => {
  const h = page({ get() { throw new Error("no"); }, set() { throw new Error("no"); } }); assert.equal(h.take(sent()).news, true); assert.equal(h.groups().length, 2); h.place(); assert.equal(h.placed(), true); assert.equal(h.sync(), false); assert.equal(h.get().bal, 104.5);
});
