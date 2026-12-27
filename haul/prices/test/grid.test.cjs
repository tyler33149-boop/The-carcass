// The grid's own rules, away from the page: what can go on it, adding, moving, sizing, taking off, and reading back what was saved.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const G = require("../site/grid.js");
const F = require("../site/feed.js");
const kinds = (g) => g.tiles.map((t) => t.kind), ids = (g) => g.tiles.map((t) => t.id);
const bare = (...l) => l.reduce((g, k) => G.add(g, k).g, { v: 1, tiles: [] });

test("every tile says what it is and what it's for, and fits a phone two columns wide", () => {
  for (const [k, d] of Object.entries(G.KINDS)) {
    assert.ok(d.name && d.why.endsWith("."), k); assert.ok(d.why.length <= 130, `${k}: ${d.why.length} letters is a lot to read in a list`); assert.ok(G.GROUPS.some(([id]) => id === d.in), k);
    const s = Object.values(d.sizes); assert.ok(s.length, k); for (const [w, h] of s) assert.ok(w >= 1 && w <= 2 && h >= 2 && h <= 8, `${k} ${w} by ${h}`); for (const n of Object.keys(d.sizes)) assert.ok(G.SIZES[n], `${k}: ${n} has a name you can read`);
  }
  for (const [id] of G.GROUPS) assert.ok(Object.values(G.KINDS).some((d) => d.in === id), `${id} isn't empty`);
  assert.equal(new Set(Object.values(G.KINDS).map((d) => d.name)).size, Object.keys(G.KINDS).length);
});

test("the grid you start with is a real one, and starting again gives a fresh copy", () => {
  const a = G.start(), b = G.start(); assert.deepEqual(a, b); assert.notEqual(a.tiles, b.tiles); assert.ok(a.tiles.length >= 6 && a.tiles.length <= 10);
  assert.equal(new Set(ids(a)).size, a.tiles.length); assert.deepEqual(G.read(JSON.stringify(a)), a); assert.equal(kinds(a)[0], "chart");
});

test("a new tile goes at the end with its usual size, and the grid you had isn't changed", () => {
  const g = bare("chart"), r = G.add(g, "book"); assert.deepEqual(kinds(g), ["chart"]); assert.deepEqual(kinds(r.g), ["chart", "book"]); assert.equal(r.id, r.g.tiles[1].id);
  assert.equal(r.g.tiles[1].size, Object.keys(G.KINDS.book.sizes)[0]); assert.equal(r.g.tiles[1].sym, "", "it follows the market at the top"); assert.equal(G.add(g, "nonsense").g, g);
});

test("numbers are never used twice, even after the last tile is taken off", () => {
  let g = bare("chart", "book"); const seen = new Set(ids(g)); for (let i = 0; i < 5; i++) { const r = G.add(g, "notes"); assert.ok(!seen.has(r.id)); seen.add(r.id); g = G.drop(r.g, r.id); }
});

test("there's one tile for your trades, and it can go to the front of a grid that's already there", () => {
  const g = G.start(), r = G.add(g, "trades"), to = G.move(r.g, r.id, 0); assert.deepEqual(kinds(to), ["trades", ...kinds(g)]); assert.equal(to.tiles[0].o.ring, false, "it doesn't ring until you say so"); assert.match(G.add(to, "trades").no, /already there/); assert.ok(!kinds(g).includes("trades"), "nobody has it until Haul has something to show");
});

test("one of some, up to three of the heavy one, and the page never takes on more than it can keep up with", () => {
  const one = bare("from"); assert.match(G.add(one, "from").no, /already there/); assert.equal(G.add(one, "from").g, one);
  let g = bare(); for (let i = 0; i < G.MOST; i++) g = G.add(g, "price").g; assert.equal(g.tiles.length, G.MOST); const r = G.add(g, "price"); assert.equal(r.g, g); assert.match(r.no, new RegExp(`${G.MOST} tiles`));
  const b = bare("book", "book", "book"); assert.equal(b.tiles.length, 3); assert.match(G.add(b, "book").no, /three/i);
});

test("a tile moves to where you put it, and not past either end", () => {
  const g = bare("chart", "room", "book", "flow"), [a, b, c, d] = ids(g); assert.deepEqual(ids(G.move(g, a, 2)), [b, c, a, d]); assert.deepEqual(ids(G.move(g, d, 0)), [d, a, b, c]);
  assert.deepEqual(ids(G.move(g, b, -3)), [b, a, c, d]); assert.deepEqual(ids(G.move(g, b, 99)), [a, c, d, b]); assert.equal(G.move(g, a, 0), g, "nothing changed"); assert.equal(G.move(g, 999, 1), g); assert.deepEqual(ids(g), [a, b, c, d]);
});

test("while you drag one, it goes before or after the tile under your finger, whichever side of the middle you're on", () => {
  const r = (x, y, w, h) => ({ left: x, top: y, right: x + w, bottom: y + h }), me = r(0, 0, 160, 80), under = r(0, 90, 330, 200), beside = r(170, 0, 160, 80);
  assert.equal(G.after(me, under, 300, 100), false, "one under the other: up and down decide"); assert.equal(G.after(me, under, 20, 250), true);
  assert.equal(G.after(me, beside, 190, 75), false, "side by side: left and right decide"); assert.equal(G.after(me, beside, 300, 5), true); assert.equal(G.after(beside, me, 20, 75), false); assert.equal(G.after(beside, me, 150, 5), true);
  const g = bare("chart", "room", "book", "flow"), [a, b, c, d] = ids(g); assert.deepEqual(ids(G.put(g, a, c, true)), [b, c, a, d]); assert.deepEqual(ids(G.put(g, a, c, false)), [b, a, c, d]); assert.deepEqual(ids(G.put(g, d, a, false)), [d, a, b, c]); assert.equal(G.put(g, a, a, true), g); assert.equal(G.put(g, a, b, false), g, "it's already there");
});

test("a tile can only be a size it has", () => {
  const g = bare("price"), id = ids(g)[0]; assert.equal(G.set(g, id, { size: "wide" }).tiles[0].size, "wide"); assert.equal(G.set(g, id, { size: "enormous" }).tiles[0].size, "small"); assert.equal(g.tiles[0].size, "small");
});

test("a tile follows the top market until you pin it to one, and only to one that's there", () => {
  const g = bare("book", "from", "notes"), [a, b, c] = ids(g), to = (id, sym) => G.set(g, id, { sym }).tiles.find((t) => t.id === id).sym;
  assert.equal(to(a, "ETHUSD"), "ETHUSD"); assert.equal(to(a, "NOPEUSD"), ""); assert.equal(to(b, "ETHUSD"), "", "this one is always about the top"); assert.equal(to(c, "ETHUSD"), "", "and notes aren't about any market");
  assert.equal(G.set(G.set(g, a, { sym: "ETHUSD" }), a, { sym: "" }).tiles[0].sym, "");
});

test("only so many markets beyond the quick picks can be followed at once", () => {
  const all = F.Names.coin.map((x) => x[0]), quick = all.slice(0, 11), rest = all.slice(11); let g = bare(); const pin = (s) => { const r = G.add(g, "price"); return G.pin(r.g, r.id, s, quick); };
  for (let i = 0; i < G.PINS; i++) g = pin(rest[i]).g; assert.equal(G.pins(g).length, G.PINS); const r = pin(rest[G.PINS]); assert.match(r.no, new RegExp(`${G.PINS} markets`)); assert.ok(!G.pins(r.g).includes(rest[G.PINS]));
  assert.ok(!pin(rest[0]).no, "one it already follows is fine"); assert.ok(!pin(quick[3]).no, "and so is a quick pick"); assert.deepEqual(G.pins(bare("chart")), []);
});

test("a tile's own settings are checked before they're kept", () => {
  const g = bare("candles", "plan", "alert", "notes"), [a, b, c, d] = ids(g), o = (id, v) => G.set(g, id, { o: v }).tiles.find((t) => t.id === id).o;
  assert.equal(o(a, { tf: "1m" }).tf, "1m"); assert.equal(o(a, { tf: "9m" }).tf, "5m"); assert.equal(o(a, { junk: 1 }).junk, undefined);
  assert.equal(g.tiles[1].o.share, 20, "20% of the balance to start"); assert.equal(o(b, { share: 50 }).share, 50); assert.equal(o(b, { share: 50 }).lev, g.tiles[1].o.lev, "the rest stays"); assert.equal(o(b, { bal: 250.5 }).bal, 250.5); assert.equal(o(b, { bal: -3 }).bal, 100); assert.equal(o(b, { bal: Infinity }).bal, 100); assert.equal(o(b, { side: -1 }).side, -1);
  assert.equal(o(c, { to: 50000, set: true, up: true }).set, true); assert.equal(o(c, { to: "<b>" }).to, 0); assert.equal(o(d, { text: "x".repeat(9000) }).text.length, 4000); assert.equal(o(d, { text: 7 }).text, "");
});

test("what was saved is checked before it's used", () => {
  for (const bad of ["", "null", "7", "{", "[]", '{"v":1}', '{"v":2,"tiles":[]}', '{"v":1,"tiles":{}}']) assert.equal(G.read(bad), null, bad); assert.equal(G.read(null), null);
  const g = G.read(JSON.stringify({ v: 1, next: 4, tiles: [{ id: 1, kind: "chart", size: "vast", sym: "<img>", o: { span: 7 } }, { id: 1, kind: "book" }, null, 5, { id: 2, kind: "toaster" }, { id: 3, kind: "from" }, { id: 9, kind: "from" }, { id: "x", kind: "notes", o: { text: "<b>hi</b>" } }] }));
  assert.deepEqual(kinds(g), ["chart", "book", "from", "notes"], "unknown tiles and a second of a kind that's there once are left out"); assert.equal(new Set(ids(g)).size, 4, "each has its own number"); assert.equal(g.tiles[0].size, "big"); assert.equal(g.tiles[0].sym, ""); assert.equal(g.tiles[0].o.span, 60000); assert.equal(g.tiles[3].o.text, "<b>hi</b>");
  const many = G.read(JSON.stringify({ v: 1, tiles: Array.from({ length: 80 }, (_, i) => ({ id: i, kind: "price" })) })); assert.equal(many.tiles.length, G.MOST);
  assert.deepEqual(G.read('{"v":1,"tiles":[]}').tiles, [], "an empty grid is one you emptied");
});
