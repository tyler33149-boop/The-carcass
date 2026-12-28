// The crawler: every market from one ticker call, what's moving and how fast, and what's worth a line in the log.
const test = require("node:test");
const assert = require("node:assert/strict");
const W = require("../crawler.js");
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);

test("markets are sorted into kinds by their symbol", () => {
  assert.deepEqual(["BTCUSD", "XAUUSD", "XAGUSD", "NAS100", "SPX500", "EURUSD", "USOIL", "DOGEUSD"].map(W.kind), ["crypto", "metal", "metal", "index", "index", "fx", "energy", "crypto"]);
  assert.equal(W.name("XAUUSD"), "XAU");
});

test("it measures 1, 5 and 15 minute moves from its own readings and puts the fastest first", () => {
  const st = W.fresh(), T = 1e12;
  for (let k = 0; k <= 30; k++) W.add(st, [{ symbol: "XAGUSD", price: 30 * (1 + 0.001 * k), change24h: 2, high24h: 40, low24h: 28 }, { symbol: "BTCUSD", price: 50000, change24h: -1, high24h: 51000, low24h: 49000 }], T + k * 30000);
  const now = T + 900000, m = W.movers(st, now);
  assert.equal(m[0].symbol, "XAGUSD");
  near(m[0].m5, 1.03 / 1.02 - 1, 1e-6); near(m[0].m15, 1.03 / 1.0 - 1, 1e-6); near(m[0].ch24, 0.02);
  assert.equal(m[1].m5, 0); assert.equal(m[0].kind, "metal");
});

test("too few readings give no move rather than a made-up one", () => {
  const st = W.fresh(); W.add(st, [{ symbol: "ETHUSD", price: 100 }], 0); W.add(st, [{ symbol: "ETHUSD", price: 101 }], 30000);
  const m = W.movers(st, 30000)[0]; assert.equal(m.m5, null); assert.equal(m.m15, null);
});

test("alerts come for big 5 minute moves and the day's highs and lows, once per market in 10 minutes", () => {
  const said = {}, list = [{ symbol: "XAUUSD", m5: 0.006, top: false, bottom: false }, { symbol: "BTCUSD", m5: 0.001, top: true }, { symbol: "ETHUSD", m5: 0.001 }];
  const a = W.alerts(list, said, 0); assert.deepEqual(a.map((x) => x.symbol), ["XAUUSD", "BTCUSD"]); assert.match(a[0].why, /\+0\.60% IN 5 MIN/);
  assert.equal(W.alerts(list, said, 300000).length, 0); assert.equal(W.alerts(list, said, 700000).length, 2);
});

test("old readings drop off after 20 minutes, and bad prices are skipped", () => {
  const st = W.fresh(); W.add(st, [{ symbol: "A", price: 1 }, { symbol: "B", price: 0 }, { symbol: "C", price: "x" }], 0); W.add(st, [{ symbol: "A", price: 2 }], 21 * 60000);
  assert.deepEqual(Object.keys(st.snaps), ["A"]); assert.equal(st.snaps.A.length, 1);
});
