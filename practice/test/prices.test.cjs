// Daily prices: paged back from today, kept between visits, topped up, and asked for one call at a time.
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../prices.js");

const DAY = P.DAY, T0 = Date.UTC(2017, 11, 1), N = 3300, NOW = T0 + N * DAY + 5 * 36e5;
// A stand-in for the connector: N+1 days (the last one unfinished), answering the way Vembit does, oldest first.
function fake() {
  const all = Array.from({ length: N + 1 }, (_, i) => ({ t: T0 + i * DAY, o: 100 + i, h: 101 + i, l: 99 + i, c: 100.5 + i, v: 1 }));
  const f = { calls: [], busy: 0, most: 0 };
  f.call = async (tool, input) => {
    f.calls.push([tool, input]); f.busy++; f.most = Math.max(f.most, f.busy);
    await new Promise((r) => setTimeout(r, 2)); f.busy--;
    if (tool === "get_ticker") return { tickers: [{ symbol: "BTCUSD", price: 123.4, at: NOW }, { symbol: "ETHUSD", price: "x" }] };
    const got = all.filter((b) => (input.end == null || b.t < input.end)), lim = input.limit || 100;
    return { candles: got.slice(-lim) };
  };
  return f;
}
const mem = () => { const m = new Map(); return { get: (k) => m.get(k), set: (k, v) => m.set(k, JSON.parse(JSON.stringify(v))), m }; };

test("the whole history back to 2018 is paged in, without today's unfinished day", async () => {
  const f = fake(), r = await P.daily(f.call, "BTC", { now: NOW, gap: 0 });
  assert.ok(r.bars[0].t <= P.FIRST); assert.equal(r.bars[r.bars.length - 1].t, T0 + (N - 1) * DAY);
  assert.equal(r.today.t, T0 + N * DAY);
  assert.ok(f.calls.every(([t, i]) => t === "get_candles" && i.symbol === "BTCUSD" && i.interval === "1d" && i.limit <= 500));
  assert.ok(f.calls.length <= 8, `${f.calls.length} calls`);
  for (let i = 1; i < r.bars.length; i++) assert.equal(r.bars[i].t - r.bars[i - 1].t, DAY);
});

test("a second visit asks only for the days since the first", async () => {
  const f = fake(), store = mem();
  await P.daily(f.call, "BTC", { now: NOW - 10 * DAY, store, gap: 0 });
  const n = f.calls.length, r = await P.daily(f.call, "BTC", { now: NOW, store, gap: 0 });
  assert.equal(f.calls.length, n + 1); assert.ok(f.calls[n][1].limit <= 15 && f.calls[n][1].end == null);
  assert.equal(r.bars[r.bars.length - 1].t, T0 + (N - 1) * DAY);
});

test("a source that sends more days at once is asked for one big page, from the day its history starts", async () => {
  const f = fake(), r = await P.daily(f.call, "BTC", { now: NOW, gap: 0, page: 4000, from: T0 });
  assert.deepEqual(f.calls.map(([, i]) => i.limit), [4000]);
  assert.deepEqual([r.bars[0].t, r.bars.length], [T0, N]);
});

test("two coins asked for at once still go to the connector one call at a time", async () => {
  const f = fake();
  await Promise.all([P.daily(f.call, "BTC", { now: NOW, gap: 0 }), P.daily(f.call, "ETH", { now: NOW, gap: 0 }), P.live(f.call, ["BTC", "ETH"])]);
  assert.equal(f.most, 1);
});

test("live prices skip anything that isn't a price", async () => {
  const f = fake(), l = await P.live(f.call, ["BTC", "ETH"]);
  assert.deepEqual(Object.keys(l), ["BTC"]); assert.equal(l.BTC.price, 123.4);
});

test("a broken store is ignored, not trusted", async () => {
  const f = fake(), r = await P.daily(f.call, "BTC", { now: NOW, gap: 0, store: { get: () => [[1, "x"], "junk"], set: () => { throw new Error("full"); } } });
  assert.ok(r.bars.length > 3000);
});
