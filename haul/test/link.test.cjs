// What Haul and the price window hand each other in a link: that it arrives whole, and that a broken or made-up one does no harm.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Link = require("../link.js");
const G = require("../core.js");
const T = require("../team.js");

const AT = Date.UTC(2026, 11, 27, 1), ID = "a1B2c3D4e5F6g7H8j9K0mn";
const LONG = { group: "x", who: "me", sym: "BTCUSD", side: 1, lev: 50, stake: 20.5, entry: 97234.123456, sl: 96900.1, tp: 98100, gone: 0, cost: 0.00041234 };
const SHORT = { group: "y", who: "Finch", sym: "DYMUSD", side: -1, lev: 10, stake: 3, entry: 0.0089512, sl: 0.0093, tp: 0.0084, gone: 0, cost: 0.0011172 };
const sent = (o) => Object.assign({ sym: "BTCUSD", real: true, bal: 1234.56, rest: 1230.1, at: AT, id: ID, gaps: { DYMUSD: 0.00001 }, trades: [LONG, SHORT] }, o);

test("what Haul sends is what the price window reads", () => {
  const d = Link.open(Link.pack(sent()));
  assert.deepEqual([d.sym, d.real, d.bal, d.rest, d.at, d.id, d.gaps], ["BTCUSD", true, 1234.56, 1230.1, AT, ID, { DYMUSD: 0.00001 }]);
  assert.deepEqual(d.trades[0], { g: 0, who: "me", sym: "BTCUSD", side: 1, lev: 50, stake: 20.5, entry: 97234.12346, sl: 96900.1, tp: 98100, gone: 0, cost: 0.00041234, real: true, floor: false });
  assert.deepEqual([d.trades[1].g, d.trades[1].who, d.trades[1].side, d.trades[1].sym], [1, "Finch", -1, "DYMUSD"]);
  const e = Link.open(Link.pack(sent({ real: false, bal: 0, rest: -0.004, id: "", gaps: {}, trades: [] }))); assert.deepEqual([e.real, e.bal, e.rest, e.id, e.gaps, e.trades], [false, 0, 0, "", {}, []]);
});

test("the pieces of one idea stay together, and a trade can have no stop, or a wipe-out in its place", () => {
  const p = (tp) => Object.assign({}, SHORT, { group: "v1", tp }), d = Link.open(Link.pack(sent({ trades: [p(0.0087), LONG, p(0.0085), Object.assign({}, LONG, { group: "z", who: "out", sl: 0, tp: 0, gone: 95000.5 })] })));
  assert.deepEqual(d.trades.map((t) => t.g), [0, 1, 0, 2]); assert.deepEqual([d.trades[3].who, d.trades[3].sl, d.trades[3].tp, d.trades[3].gone], ["out", 0, 0, 95000.5]);
});

test("a link is only letters, digits and four marks, however odd the numbers and names are", () => {
  const t = Object.assign({}, SHORT, { who: "Mr. O'Neil & Co", entry: 1.234e-7, sl: 1.3e-7, tp: 1e-7, stake: 1 / 3, cost: 4e-7 }), s = Link.pack(sent({ bal: 1e6 + 0.1 + 0.2, trades: [t], gaps: { "1000PEPEUSD": 1.5e-9 } }));
  assert.match(s, /^[A-Za-z0-9._~-]+$/); const d = Link.open(s); assert.equal(d.trades.length, 1); assert.deepEqual([d.trades[0].who, d.trades[0].entry, d.trades[0].cost, d.bal, d.gaps["1000PEPEUSD"]], ["Mr ONeil Co", 1.234e-7, 4e-7, 1000000.3, 1.5e-9]);
  for (const x of T.traders()) assert.equal(Link.open(Link.pack(sent({ trades: [Object.assign({}, SHORT, { who: x.name })] }))).trades[0].who, x.name, "every trader on the team keeps their name");
});

const EMA = { group: "p1", who: "EMA Trend Cross", sym: "BTCUSD", side: -1, lev: 3, stake: 198.16, entry: 49209.695, sl: 51670.17975, tp: 0, gone: 0, cost: 0.0004 };
const desk = (o) => Object.assign({ desk: true, sym: "SOLUSD", at: AT, id: ID, trades: [EMA, Object.assign({}, EMA, { group: "p2", who: "Supertrend Flip", side: 1, sl: 48000, real: true })] }, o);
test("the Trading Desk sends what's open there, each bot by its name, with no balance, and every trade says whether its money is real", () => {
  const s = Link.pack(desk()), d = Link.open(s); assert.match(s, /^[A-Za-z0-9._~-]+$/); assert.deepEqual([d.sym, d.desk, d.real, d.at, d.id, d.bal, d.rest], ["SOLUSD", true, false, AT, ID, 0, 0]);
  assert.deepEqual(d.trades.map((t) => [t.who, t.side, t.stake, t.sl, t.real, t.floor]), [["EMA Trend Cross", -1, 198.16, 51670.17975, false, false], ["Supertrend Flip", 1, 198.16, 48000, true, false]]);
  assert.deepEqual(Link.open(Link.pack(desk({ trades: [] }))).trades, []); const h = Link.open(Link.pack(sent())); assert.deepEqual([h.desk, h.trades[0].real, Link.open(Link.pack(sent({ real: false }))).trades[0].real], [false, true, false]);
  assert.equal(Link.open(s.replace("~d~", "~p~")).trades.length, 1, "only the Trading Desk can mix the two kinds of money"); for (const who of ["", "-", "a--b", "x-", "Z".repeat(31)]) assert.equal(Link.open(s.replace("EMA-Trend-Cross", who)).trades.length, 1, who);
});

test("only the market goes until the account is known, and a plain market is still a link", () => {
  assert.equal(Link.pack({ sym: "SOLUSD" }), "SOLUSD"); assert.equal(Link.pack({ sym: "SOLUSD", bal: 5, trades: [LONG] }), "SOLUSD");
  assert.deepEqual(Link.open("SOLUSD"), { sym: "SOLUSD" }); assert.deepEqual(Link.open("xauusd"), { sym: "XAUUSD" });
  for (const s of ["", "~", "<b>", "%", "%E0%A4%A", "a b", "BTC/USD", "X".repeat(40), null, undefined]) assert.equal(Link.open(s), null, String(s));
});

test("a browser that writes the marks another way changes nothing", () => {
  const s = Link.pack(sent()); assert.deepEqual(Link.open(s.replace(/~/g, "%7E").replace(/_/g, "%5F").replace(/\./g, "%2E")), Link.open(s));
});

test("a link from another version, or one that's been cut short, still picks the market and says nothing it isn't sure of", () => {
  const s = Link.pack(sent()); assert.deepEqual(Link.open(s.replace("~1~", "~2~")), { sym: "BTCUSD" });
  for (let n = 7; n < s.length; n += 3) { const d = Link.open(s.slice(0, n)); assert.equal(d.sym, "BTCUSD"); if (d.trades) for (const t of d.trades) assert.ok(t.stake > 0 && t.entry > 0 && t.lev > 0, s.slice(0, n)); }
  for (const bad of ["BTCUSD~1~x~5~5~mj2k9abc~0", "BTCUSD~1~r~-5~5~mj2k9abc~0", "BTCUSD~1~r~NaN~5~mj2k9abc~0", "BTCUSD~1~r~1e999~5~mj2k9abc~0", "BTCUSD~1~r~5~-5~mj2k9abc~0", "BTCUSD~1~r~5~x~mj2k9abc~0", "BTCUSD~1~r~5~5~1~0", "BTCUSD~1~r~5~5~zzzzzzzzzzzz~0", "BTCUSD~1~r~5~mj2k9abc~0"]) assert.deepEqual(Link.open(bad), { sym: "BTCUSD" }, bad);
});

test("a made-up link loses its bad pieces and keeps the good ones", () => {
  const good = Link.pack(sent({ gaps: {} })), head = good.split("~").slice(0, 7).join("~"), one = good.split("~")[7].split("_"), with2 = (i, v) => Link.open([head, one.map((x, j) => (j === i ? v : x)).join("_")].join("~")).trades.length;
  assert.equal(with2(0, "0"), 1);
  for (const [i, v] of [[0, "x"], [1, "<img>"], [1, ""], [2, "btc usd"], [3, "up"], [4, "0"], [4, "99999"], [5, "0"], [5, "-3"], [5, "Infinity"], [6, "0"], [6, "0x10"], [7, "-1"], [7, "99999"], [8, "1"], [10, "0.9"], [10, "-0.1"]]) assert.equal(with2(i, v), 0, `${i}: ${v}`);
  const d = Link.open(`${head}~nonsense~A_B_C~DYMUSD_0~DYMUSD_-1~${one.join("_")}~__proto___5~MOVEUSD_0.0001`); assert.equal(d.trades.length, 1); assert.deepEqual(d.gaps, { MOVEUSD: 0.0001 });
  assert.equal(Link.open(good.replace(ID, "evil.example")).id, ""); assert.equal(Link.open(good.replace(ID, "short")).id, "");
});

test("Haul's id can only ever lead to a page on claude.ai", () => {
  assert.equal(Link.page(ID), "https://claude.ai/artifact/" + ID); for (const x of ["", "a", "../../x/yzabcdefgh", "abcdefghijk?x=1", "abcdefghijk/..", "javascript:alert(1)", null]) assert.equal(Link.page(x), "", String(x));
});

test("forty trades fit, the most there can be, in a link a phone can open", () => {
  const many = Array.from({ length: 60 }, (_, i) => Object.assign({}, SHORT, { group: "g" + i, sym: "1000PEPEUSD", stake: 100 + i / 7, entry: 0.0123456789 * (1 + i / 1e4), sl: 0.0133456789, tp: 0.0113456789 })), gaps = Object.fromEntries(T.ALL.concat(T.ALL.map((s) => "X" + s)).map((s, i) => [s, 1e-5 + i / 1e9]));
  const s = Link.pack(sent({ sym: "DYMUSD", trades: many, gaps })), d = Link.open(s); assert.equal(d.trades.length, 40); assert.ok(Object.keys(d.gaps).length <= 40); assert.ok(s.length < 5000, `${s.length} characters`);
  const l = Link.pack(sent({ gaps: Object.assign({}, gaps, { ZZZUSD: 0.5 }), trades: [Object.assign({}, LONG, { sym: "ZZZUSD", entry: 900, sl: 890, tp: 930 })] })); assert.equal(Link.open(l).gaps.ZZZUSD, 0.5, "the ones you're in come first");
  assert.equal(Link.open(s + ("~" + s.split("~").pop()).repeat(30)).trades.length, 40, "and a longer link is read only so far");
});

test("a trade is worth the same in both apps, to a hundredth of a cent", () => {
  let k = 7; const r = () => ((k = (k * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 400; i++) {
    const real = i % 2 > 0, side = r() > 0.5 ? 1 : -1, entry = 10 ** (r() * 10 - 5), t = { side, entry, stake: Math.round(r() * 1e4) / 100 + 2, lev: [1, 7, 50, 200, 1000][i % 5], cost: real ? r() * 0.004 : undefined }, p = entry * (1 + (r() - 0.5) * 0.02);
    const d = Link.open(Link.pack(sent({ real, trades: [{ group: 1, who: "me", sym: "BTCUSD", side, lev: t.lev, stake: t.stake, entry, sl: 0, tp: 0, gone: 0, cost: real ? t.cost : G.FEE }] }))).trades[0];
    assert.ok(Math.abs(Link.worth(d, p) - G.worth(t, p)) < 1e-4, `${Link.worth(d, p)} is not ${G.worth(t, p)}`);
  }
});

test("it knows where a trade pays for itself, and when the price has got to its stop, its target or its end", () => {
  const [t, s] = Link.open(Link.pack(sent())).trades; assert.ok(Math.abs(Link.worth(t, Link.even(t))) < 1e-4); assert.ok(Link.even(t) > t.entry && Link.even(s) < s.entry);
  assert.deepEqual([97000, 96900.1, 96000, 98100, 99000].map((p) => Link.met(t, p)), ["", "stop", "stop", "target", "target"]); assert.deepEqual([0.009, 0.0093, 0.0084, 0.0080].map((p) => Link.met(s, p)), ["", "stop", "target", "target"]);
  const o = Object.assign({}, t, { sl: 0, tp: 0, gone: 95000 }); assert.deepEqual([96000, 95000].map((p) => Link.met(o, p)), ["", "gone"]); assert.equal(Link.met(Object.assign({}, o, { gone: 0 }), 1), "");
});

test("a play trade with no room left loses all that went in, the way Haul counts it. A real one can lose more", () => {
  const T1 = Object.assign({}, LONG, { sl: 0, gone: 95500, cost: G.FEE }), [play, real] = [false, true].map((r) => Link.open(Link.pack(sent({ real: r, trades: [T1] }))).trades[0]);
  assert.ok(Link.worth(play, 95600) > -T1.stake); assert.deepEqual([95500, 95000, 90000].map((p) => Link.worth(play, p)), [-T1.stake, -T1.stake, -T1.stake]); assert.ok(Link.worth(real, 90000) < -T1.stake * 2);
  const s = Object.assign({}, play, { side: -1, gone: 99000 }); assert.equal(Link.worth(s, 99000), -T1.stake); assert.ok(Link.worth(s, 98900) > -T1.stake);
});

test("both apps agree on which coins are known to pay the plain fee", () => {
  assert.deepEqual(Link.FEED, ["BTCUSD", "ETHUSD", "SOLUSD", "XRPUSD"]);
});

// ---------------------------------------------------------------- the way back
test("a trade sized up in the window reads back the same in Haul", () => {
  const p = { sym: "BTCUSD", side: 1, share: 20, lev: 10, stop: 46843.5 }, s = Link.fill(p); assert.equal(s, "fill-btcusd-long-20-10-46843d5"); assert.deepEqual(Link.read(s), p); assert.deepEqual(Link.read("#" + s), p);
  const q = { sym: "1000PEPEUSD", side: -1, share: 100, lev: 1000, stop: 0.0000071 }; assert.match(Link.fill(q), /^[a-z0-9-]+$/); assert.deepEqual(Link.read(Link.fill(q)), q);
  const n = { sym: "XAUUSD", side: -1, share: 5, lev: 2, stop: 0 }; assert.equal(Link.fill(n), "fill-xauusd-short-5-2"); assert.deepEqual(Link.read(Link.fill(n)), n);
  assert.deepEqual(Link.read(Link.coin("DYMUSD")), { sym: "DYMUSD" }); assert.equal(Link.coin("DYMUSD"), "coin-dymusd");
});

test("a stop survives the trip at any price a market can have", () => {
  for (const p of [0.00000012345, 0.0089512, 0.5, 1, 9.99, 97234.13, 1234567]) assert.ok(Math.abs(Link.read(Link.fill({ sym: "BTCUSD", side: 1, share: 20, lev: 10, stop: p })).stop / p - 1) < 1e-6, String(p));
});

test("a pasted link works too, with or without words around it", () => {
  const s = Link.fill({ sym: "ETHUSD", side: -1, share: 20, lev: 10, stop: 3500 }), want = Link.read(s);
  for (const x of [`${Link.page(ID)}#${s}`, ` ${Link.page(ID)}#${s} `, `Open this: ${Link.page(ID)}#${s}, then check it.`]) assert.deepEqual(Link.read(x), want, x);
});

test("anything else isn't a trade", () => {
  for (const s of ["", "trade", "25", "$50", "20%", "fill", "fill-", "fill-btcusd", "fill-btcusd-long", "fill-btcusd-long-20", "fill-btcusd-both-20-10", "fill-btcusd-long-0-10", "fill-btcusd-long-101-10", "fill-btcusd-long-20-0", "fill-btcusd-long-20-1001", "fill-btcusd-long-20-10-", "fill-btcusd-long-20-10-0", "fill-btcusd-long-20-10-x", "fill-btcusd-long-20-10-5d5d5", "fill-btcusd-long-20-10-5-6", "fill-btc_usd-long-20-10", "refill-btcusd-long-20-10", "coin-", "coin-btc usd-x", null, undefined]) assert.equal(Link.read(s), null, String(s));
});

test("Haul, the price window and the Trading Desk have the very same file", () => {
  const at = (...p) => fs.readFileSync(path.join(__dirname, "..", ...p), "utf8"); assert.equal(at("prices", "site", "link.js"), at("link.js"), "copy haul/link.js over prices/site/link.js"); assert.equal(at("..", "trading", "link.js"), at("link.js"), "copy haul/link.js over trading/link.js");
});
