// What the tiles ask Binance for, away from the page: a stand-in answers, and the clock is moved by hand.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../site/ask.js");
const T0 = Date.UTC(2026, 11, 26, 20, 12, 10);
const kl = (from, n, step, p) => Array.from({ length: n }, (_, i) => [from + i * step, String(p), String(p + 2), String(p - 2), String(p + 1), "1", 0, "0"]);

function rig(over = {}) {
  const r = { now: T0, calls: [], busy: 0, most: 0, changed: 0 };
  const said = (body, status = 200, head = {}) => ({ status, ok: status < 300, json: async () => body, headers: { get: (k) => head[k] || null } });
  r.answer = over.answer || ((path, q) => {
    if (path === "klines") { const step = A.STEP[q.get("interval")], n = +q.get("limit"), end = Math.floor(r.now / step) * step; return said(kl(end - (n - 1) * step, n, step, 100)); }
    if (path === "depth") { const n = +q.get("limit"); return said({ bids: Array.from({ length: n }, (_, i) => [String(100 - i * 0.001), "2"]), asks: Array.from({ length: n }, (_, i) => [String(100.001 + i * 0.001), "2"]) }); }
    if (path === "ticker") return said(JSON.parse(q.get("symbols")).map((s, i) => ({ symbol: s, openPrice: "100", lastPrice: String(100 + (i % 7)) })));
    if (path === "ticker/price") return said([{ symbol: "BTCUSDT", price: "1" }, { symbol: "ETHUSDT", price: "1" }]);
    throw new Error(path);
  });
  r.said = said;
  r.a = A.start({ now: () => r.now, changed: () => r.changed++, get: async (u) => { const url = new URL(u), path = url.pathname.replace("/api/v3/", ""); assert.equal(url.host, "data-api.binance.vision"); r.calls.push(path + url.search); r.most = Math.max(r.most, ++r.busy); try { await new Promise(setImmediate); return await r.answer(path, url.searchParams); } finally { r.busy--; } } });
  // Lets ms go by, looking at the things in `see` four times a second the way tiles on the screen do.
  r.go = async (ms, see = () => {}) => { for (let t = 0; t < ms; t += 250) { r.now += 250; see(); r.a.step(); for (let i = 0; i < 8; i++) await new Promise(setImmediate); } };
  return r;
}

test("candles are asked for once, then only what's missing each time one finishes", async () => {
  const r = rig(), see = () => r.a.bars("BTCUSD", "1m"); assert.equal(see().state, "asking"); await r.go(1000, see);
  assert.deepEqual(r.calls, ["klines?symbol=BTCUSDT&interval=1m&limit=150"]); const b = see(); assert.equal(b.state, "ok"); assert.equal(b.L.length, 150); assert.equal(b.L[149].t, Date.UTC(2026, 11, 26, 20, 12)); assert.ok(r.changed > 0, "the page is told");
  await r.go(45000, see); assert.equal(r.calls.length, 1, "nothing's finished yet"); await r.go(8000, see); assert.equal(r.calls.length, 2); assert.match(r.calls[1], /limit=3$/); assert.equal(see().L.length, 151);
});

test("live prices go straight into the bar that's going, at every length being shown", async () => {
  const r = rig(), see = () => [r.a.bars("BTCUSD", "1m"), r.a.bars("BTCUSD", "1h")]; await r.go(1000, see); r.a.price("BTCUSD", 107, r.now); r.a.price("ETHUSD", 5, r.now);
  for (const b of see()) { const x = b.L[b.L.length - 1]; assert.equal(x.h, 107); assert.equal(x.c, 107); assert.equal(x.l, 98); }
});

test("a tile nobody can see stops asking", async () => {
  const r = rig(); await r.go(1000, () => r.a.bars("BTCUSD", "1m")); await r.go(200000); assert.equal(r.calls.length, 1); await r.go(500, () => r.a.bars("BTCUSD", "1m")); assert.equal(r.calls.length, 2); assert.match(r.calls[1], /limit=5$/, "back on the screen it catches up on what it missed");
});

test("gold and coins Binance doesn't have are never asked for: their candles grow from the live price", async () => {
  const r = rig(), see = () => [r.a.bars("XAUUSD", "1m"), r.a.bars("XMRUSD", "1m"), r.a.depth("XAUUSD")]; await r.go(1000, see); r.a.price("XAUUSD", 3600, r.now); r.a.price("XAUUSD", 3601, r.now); await r.go(70000, see); r.a.price("XAUUSD", 3602, r.now);
  assert.deepEqual(r.calls, []); const [g, x, d] = see(); assert.equal(g.state, "own"); assert.equal(g.L.length, 2); assert.equal(g.L[0].h, 3601); assert.equal(x.state, "own"); assert.equal(d.state, "none");
});

test("when Binance can't be reached it waits longer each time, and keeps what it had", async () => {
  const r = rig(), ok = r.answer, see = () => r.a.bars("BTCUSD", "1m"); r.answer = () => { throw new TypeError("Failed to fetch"); }; await r.go(30000, see); assert.equal(see().state, "lost"); assert.ok(r.calls.length >= 3 && r.calls.length <= 6, `${r.calls.length} tries in half a minute`);
  r.answer = ok; await r.go(20000, see); assert.equal(see().state, "ok"); r.answer = () => r.said({}, 500); await r.go(70000, see); assert.equal(see().state, "old"); assert.ok(see().L.length >= 150);
});

test("if Binance says slow down, everything waits as long as it said", async () => {
  const r = rig(), ok = r.answer, see = () => { r.a.bars("BTCUSD", "1m"); r.a.bars("ETHUSD", "1m"); }; r.answer = () => r.said({}, 429, { "retry-after": "20" }); await r.go(500, see); const n = r.calls.length; assert.ok(r.a.hush() > r.now + 15000);
  r.answer = ok; await r.go(18000, see); assert.equal(r.calls.length, n); await r.go(8000, see); assert.ok(r.calls.length > n); assert.equal(r.a.hush(), 0); assert.equal(r.a.bars("BTCUSD", "1m").state, "ok");
});

test("the order book comes about once a second, slower when there are more of them, and deeper when it doesn't reach far enough", async () => {
  const r = rig(); await r.go(10000, () => r.a.depth("BTCUSD")); const n = r.calls.length; assert.ok(n >= 7 && n <= 11, `${n} in ten seconds`); assert.ok(r.calls.every((c) => c === "depth?symbol=BTCUSDT&limit=100")); const d = r.a.depth("BTCUSD"); assert.equal(d.state, "ok"); assert.deepEqual(d.bids[0], [100, 2]); assert.equal(d.asks.length, 100); assert.ok(d.at > T0);
  r.calls.length = 0; await r.go(10000, () => { r.a.depth("BTCUSD"); r.a.depth("ETHUSD"); }); assert.ok(r.calls.length <= n + 4, `${r.calls.length} for two books`);
  r.calls.length = 0; await r.go(5000, () => r.a.depth("BTCUSD", true)); assert.match(r.calls.filter((c) => /BTC/.test(c)).pop(), /limit=1000$/); assert.ok(r.calls.some((c) => /limit=500$/.test(c))); r.calls.length = 0; await r.go(20000, () => r.a.depth("BTCUSD")); assert.ok(r.calls.length >= 3 && r.calls.length <= 5, `${r.calls.length} in twenty seconds: a deep one is a lot of data, so it comes less often`);
  const k = rig(); await k.go(1000, () => k.a.depth("1000PEPEUSD")); assert.match(k.calls[0], /PEPEUSDT/); assert.deepEqual(k.a.depth("1000PEPEUSD").bids[0], [100000, 0.002], "a thousand at a time, the way Vembit sells it");
});

test("movers asks about every coin on both, a hundred at a time, and again every half minute", async () => {
  const r = rig(), see = () => r.a.movers("15m"); await r.go(1000, see); assert.equal(r.calls.length, 2); const q = r.calls.map((c) => new URLSearchParams(c.split("?")[1])), all = q.flatMap((x) => JSON.parse(x.get("symbols"))); assert.ok(all.length > 140 && new Set(all).size === all.length); assert.ok(q.every((x) => x.get("windowSize") === "15m" && x.get("type") === "MINI" && JSON.parse(x.get("symbols")).length <= 100));
  const m = see(); assert.equal(m.state, "ok"); assert.equal(m.list.length, all.length); assert.ok(m.list[0].ch >= m.list[m.list.length - 1].ch); await r.go(25000, see); assert.equal(r.calls.length, 2); await r.go(7000, see); assert.equal(r.calls.length, 4);
});

test("if Binance has dropped a coin, movers checks the list and leaves it out", async () => {
  const r = rig(), ok = r.answer; r.answer = (path, q) => { if (path === "ticker" && JSON.parse(q.get("symbols")).length > 2) throw new TypeError("Failed to fetch"); return ok(path, q); };
  const see = () => r.a.movers("1h"); await r.go(20000, see); assert.equal(see().state, "ok"); assert.deepEqual(see().list.map((x) => x.s).sort(), ["BTCUSD", "ETHUSD"]); assert.equal(r.calls.filter((c) => /^ticker\/price/.test(c)).length, 1);
});

test("never more than four questions at once, and after being away everything is asked for again", async () => {
  const r = rig(), S = ["BTCUSD", "ETHUSD", "SOLUSD", "XRPUSD", "BNBUSD", "ADAUSD", "DOGEUSD", "LTCUSD"], see = () => S.forEach((s) => r.a.bars(s, "15m")); await r.go(3000, see); assert.equal(r.calls.length, 8); assert.ok(r.most <= 4, `${r.most} at once`);
  r.a.stale(); await r.go(3000, see); assert.equal(r.calls.length, 16);
});

// Quarter-hour bars with a little noise in them. hop: { GALAUSDT: [quarter-hour, how many times higher from then on] }.
const J = require("../site/jumps.js"), Q = J.Q;
const quarters = (r, hop = {}) => { const ok = r.answer; r.answer = (path, q) => { if (path !== "klines" || q.get("interval") !== "15m") return ok(path, q); const s = q.get("symbol"), n = +q.get("limit"), last = Math.floor(r.now / Q), id = [...s].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 9973, at = (k) => { const x = Math.sin(k * 12.9898 + id * 78.233) * 43758.5453, h = hop[s]; return 100 * (1 + (x - Math.floor(x) - 0.5) * 0.002) * (h && k >= h[0] ? h[1] : 1); }; return r.said(Array.from({ length: n }, (_, i) => { const k = last - n + 1 + i, o = at(k - 1), c = at(k); return [k * Q, String(o), String(Math.max(o, c)), String(Math.min(o, c)), String(c), "10", 0, "0"]; })); }; return r; };

test("jumps: it reads the last few days of every coin the team trades, a few at a time, then only what's new", async () => {
  const L = Math.floor(T0 / Q) - 1, r = quarters(rig(), { GALAUSDT: [L - 20, 1.09], DYMUSDT: [L - 60, 1.08] }), see = () => r.a.jumps(); assert.equal(see().state, "asking"); assert.equal(see().of, 150); await r.go(500, see); const some = see(); assert.ok(some.n > 0 && some.n < 150 && !some.found, `${some.n} so far`); await r.go(6000, see);
  assert.equal(r.calls.length, 150); assert.ok(r.calls.every((c) => /interval=15m&limit=330$/.test(c))); assert.ok(r.most <= 4, `${r.most} at once`); const d = see(); assert.equal(d.state, "ok"); assert.deepEqual(d.found.list.map((j) => j.s), ["GALAUSD", "DYMUSD"]); assert.equal(d.found.judged, 150);
  r.calls.length = 0; await r.go(65000, see); assert.equal(r.calls.length, 2, "a trade that's still on is looked at twice a minute"); assert.ok(r.calls.every((c) => /GALAUSDT&interval=15m&limit=2$/.test(c)));
  r.calls.length = 0; r.now = (L + 2) * Q - 500; await r.go(2500, see); assert.ok(r.calls.length <= 1, "not the moment a quarter-hour ends, when its bar isn't final"); await r.go(8000, see); assert.ok(r.calls.length >= 150 && r.calls.length <= 153); assert.ok(r.calls.filter((c) => /limit=3$/.test(c)).length >= 149); assert.equal(see().found.L, L + 1);
});

test("jumps: a coin Binance won't answer for doesn't spoil the rest, and with no connection it soon stops trying", async () => {
  const r = quarters(rig()), ok = r.answer, see = () => r.a.jumps(); r.answer = (p, q) => (q.get("symbol") === "NILUSDT" ? r.said({ code: -1121 }, 400) : ok(p, q)); await r.go(7000, see); assert.equal(see().state, "ok"); assert.equal(see().found.judged, 149);
  const k = rig(); k.answer = () => { throw new TypeError("Failed to fetch"); }; await k.go(3000, () => k.a.jumps()); assert.equal(k.a.jumps().state, "lost"); assert.ok(k.calls.length < 30, `${k.calls.length} tries`);
  const b = quarters(rig()), fine = b.answer; let n = 0; b.answer = (p, q) => (++n > 40 ? b.said({}, 429, { "retry-after": "30" }) : fine(p, q)); await b.go(4000, () => b.a.jumps()); assert.ok(b.calls.length <= 48, `${b.calls.length}: it stops when Binance says slow down`); b.answer = fine; await b.go(40000, () => b.a.jumps()); assert.equal(b.a.jumps().state, "ok"); assert.ok(b.calls.length < 170, `${b.calls.length}: it carries on from where it was`);
});
