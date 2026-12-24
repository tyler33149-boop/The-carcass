"use strict";
const t = require("node:test"), a = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), V = require("../live.js"), L = require("../ladder.js");
const T0 = 1798149000000;

// ---- the order book, kept whole from a stream of changes
const change = (U, u, b = [], s = []) => ({ e: "depthUpdate", s: "BTCUSDT", U, u, b, a: s });
const whole = (id, bids = [[100, 1], [99, 2], [90, 3]], asks = [[101, 1], [102, 2], [111, 3]]) => ({ id, bids: bids.slice(), asks: asks.slice() });

t("a full read joins up with the changes that came in while it was on its way", () => {
  const k = V.keeper();
  k.change(change(5, 8, [["100", "7"]])); k.change(change(9, 12, [["99", "8"]])); k.change(change(13, 15, [], [["101", "9"]]));
  a.equal(k.book(), null);
  a.equal(k.full(whole(12)), true);
  a.deepEqual(k.book(), { bids: [[100, 1], [99, 2], [90, 3]], asks: [[101, 9], [102, 2], [111, 3]] }, "changes up to 12 are already in the full read");
});
t("a change replaces a size, adds a price in its place, and takes one away at zero", () => {
  const k = V.keeper();
  k.change(change(1, 1)); k.full(whole(1));
  k.change(change(2, 4, [["100", "5"], ["99.5", "6"], ["90", "0.000"]], [["100.5", "1.5"], ["102", "0"], ["250", "0"]]));
  a.deepEqual(k.book(), { bids: [[100, 5], [99.5, 6], [99, 2]], asks: [[100.5, 1.5], [101, 1], [111, 3]] });
});
t("a missed change throws the book away until the next full read", () => {
  const k = V.keeper();
  k.change(change(1, 1)); k.full(whole(1)); k.change(change(2, 3)); k.change(change(5, 6));
  a.equal(k.book(), null);
  a.equal(k.full(whole(3)), false, "still from before the gap");
  a.equal(k.full(whole(5)), true); a.ok(k.book());
});
t("a full read from before the first change held is no good", () => {
  const k = V.keeper();
  a.equal(k.full(whole(9)), false, "nothing held yet, so nothing says it joins up");
  k.change(change(11, 14));
  a.equal(k.full(whole(9)), false); a.equal(k.book(), null);
  a.equal(k.full(whole(10)), true);
});
t("a full read newer than every change held waits for the next one", () => {
  const k = V.keeper();
  k.change(change(1, 5)); a.equal(k.full(whole(9)), true);
  k.change(change(6, 8, [["100", "50"]])); a.equal(k.book().bids[0][1], 1, "older than the full read");
  k.change(change(9, 12, [["100", "60"]])); a.equal(k.book().bids[0][1], 60);
});
t("prices outside the part that was read are left out, because their neighbours aren't known", () => {
  const k = V.keeper();
  k.change(change(1, 1)); k.full(whole(1)); k.change(change(2, 2, [["89", "4"], ["91", "4"]], [["112", "4"], ["110", "4"]]));
  a.deepEqual(k.book().bids.map((x) => x[0]), [100, 99, 91, 90]);
  a.deepEqual(k.book().asks.map((x) => x[0]), [101, 102, 110, 111]);
});
t("a book whose buyers pay more than its sellers ask is wrong, so it goes", () => {
  const k = V.keeper();
  k.change(change(1, 1)); k.full(whole(1)); k.change(change(2, 2, [["101.5", "1"]]));
  a.equal(k.book(), null);
});
t("it wants a new full read once the price has used up most of the part it knows", () => {
  const side = (from, by) => Array.from({ length: 11 }, (_, i) => [from + i * by, 1]), k = V.keeper();
  k.change(change(1, 1)); k.full(whole(1, side(10000, -10), side(10001, 10)));
  a.equal(k.thin(), false);
  const drop = (id, top) => k.change(change(id, id, Array.from({ length: (10000 - top) / 10 }, (_, i) => [String(10000 - i * 10), "0"])));
  drop(2, 9930); a.equal(k.thin(), false, "30 below is still more than the ladder shows");
  drop(3, 9910); a.equal(k.thin(), true);
});

// ---- the connection
function rig(tt, answers = {}) {
  tt.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: T0 });
  const net = { sockets: [], reads: [], pushed: [], answers };
  const book = (id) => JSON.stringify({ lastUpdateId: id, bids: [["100.00", "1"], ["99.00", "2"]], asks: [["101.00", "1"], ["102.00", "2"]] });
  net.feed = V.feed({
    push: (u) => { net.pushed.push(u); if (net.taken) net.taken(u); },
    connect: (url) => {
      const s = { url, closed: false, close() { s.closed = true; }, say: (data) => s.onmessage({ data: JSON.stringify({ stream: "x", data }) }), drop: () => s.onclose({}) };
      net.sockets.push(s); return s;
    },
    read: async (url) => { net.reads.push(url); const f = Object.keys(net.answers).find((k) => url.includes(k)); if (!f) return book(10); const r = net.answers[f]; if (r instanceof Error) throw r; return typeof r === "function" ? r(url) : r; },
  });
  net.pass = async (ms) => { for (let left = ms; left > 0; left -= 250) { tt.mock.timers.tick(Math.min(250, left)); await settle(); } };
  net.last = () => net.sockets[net.sockets.length - 1];
  net.until = async () => { const n = net.sockets.length; let ms = 0; while (net.sockets.length === n && ms < 60000) { await net.pass(250); ms += 250; } return ms; }; // to the next connection
  net.lines = () => net.pushed.filter((u) => u.line !== undefined).map((u) => u.line);
  return net;
}
const settle = () => new Promise((r) => setImmediate(r));
const mini = (s, c, o) => ({ e: "24hrMiniTicker", s, c: String(c), o: String(o), h: "0", l: "0" });

t("one connection carries every market's price and the chosen market's order book", (tt) => {
  const net = rig(tt); net.feed.watch("ETHUSD");
  a.equal(net.sockets.length, 1);
  a.equal(net.last().url, "wss://data-stream.binance.vision/stream?streams=btcusdt@miniTicker/ethusdt@miniTicker/solusdt@miniTicker/xrpusdt@miniTicker/ethusdt@depth@100ms");
});
t("a price goes straight to the screen with its change over the day", (tt) => {
  const net = rig(tt); net.feed.watch("BTCUSD"); net.last().say(mini("SOLUSDT", 110, 100));
  a.equal(net.pushed.length, 1); a.equal(net.pushed[0].symbol, "SOLUSD"); a.equal(net.pushed[0].price, 110); a.ok(Math.abs(net.pushed[0].change - 10) < 1e-9);
});
t("the order book is read once its changes have started, and the price is then the middle of it", async (tt) => {
  const net = rig(tt); net.feed.watch("BTCUSD"); const s = net.last();
  s.say(mini("BTCUSDT", 100.2, 100)); a.equal(net.pushed.at(-1).price, 100.2, "the last trade, until there's a book");
  a.deepEqual(net.reads, []);
  s.say(change(9, 11)); await settle();
  a.deepEqual(net.reads, ["https://data-api.binance.vision/api/v3/depth?symbol=BTCUSDT&limit=1000"]);
  s.say(change(12, 13, [["100.5", "4"]]));
  const u = net.pushed.at(-1); a.equal(u.symbol, "BTCUSD"); a.equal(u.price, 100.75); a.deepEqual(u.book.bids[0], [100.5, 4]); a.ok(Math.abs(u.change - 0.2) < 1e-9);
  const n = net.pushed.length; s.say(mini("BTCUSDT", 100.5, 100)); a.equal(net.pushed.length, n, "a trade at one edge doesn't make the price jump");
  s.say(change(14, 14)); a.ok(Math.abs(net.pushed.at(-1).change - 0.5) < 1e-9); a.equal(net.reads.length, 1);
});
t("the book handed over stays as it was, whatever happens to the feed's own", async (tt) => {
  const net = rig(tt); let kept; net.taken = (u) => { if (u.book && !kept) kept = u.book; };
  net.feed.watch("BTCUSD"); net.last().say(change(9, 11)); await settle(); net.last().say(change(12, 12));
  net.last().say(change(13, 13, [["100.00", "0"], ["99.00", "0"]]));
  a.deepEqual(kept, { bids: [[100, 1], [99, 2]], asks: [[101, 1], [102, 2]] });
});
t("another market gets a connection of its own, and the old one is no longer listened to", async (tt) => {
  const net = rig(tt); net.feed.watch("BTCUSD"); const old = net.last(); old.say(change(9, 11)); net.feed.watch("XRPUSD");
  a.equal(old.closed, true); a.equal(net.sockets.length, 2); a.match(net.last().url, /xrpusdt@depth@100ms$/);
  await settle(); const n = net.pushed.length; old.say(change(12, 13)); old.say(mini("SOLUSDT", 1, 1)); old.drop(); await net.pass(2000);
  a.equal(net.pushed.length, n); a.equal(net.sockets.length, 2);
});
t("a dropped connection says so and comes back, waiting longer each time", async (tt) => {
  const net = rig(tt); net.feed.watch("BTCUSD"); net.last().say(mini("BTCUSDT", 1, 1)); net.last().drop();
  a.deepEqual(net.lines(), ["The live feed dropped. Getting it back…"]);
  const waits = [await net.until()];
  for (let i = 0; i < 6; i++) { net.last().drop(); waits.push(await net.until()); }
  a.deepEqual(waits, [500, 1000, 2000, 4000, 8000, 15000, 15000]);
  net.last().say(mini("BTCUSDT", 1, 1)); a.equal(net.lines().at(-1), "");
  net.last().drop(); a.equal(await net.until(), 500, "and quick again after it has worked");
});
t("a feed that never answers is explained, after a second try", async (tt) => {
  const net = rig(tt); net.feed.watch("BTCUSD"); net.last().drop(); a.deepEqual(net.lines(), []);
  await net.pass(600); net.last().drop(); a.match(net.lines().at(-1), /can't be reached from this network/);
});
t("eight silent seconds count as a dropped connection", async (tt) => {
  const net = rig(tt); net.feed.watch("BTCUSD"); net.last().say(mini("BTCUSDT", 1, 1));
  await net.pass(7000); a.equal(net.last().closed, false); a.equal(net.sockets.length, 1);
  await net.pass(2500); a.equal(net.sockets[0].closed, true); a.equal(net.sockets.length, 2);
});
t("out of sight nothing runs, and it's back at once when looked at again", async (tt) => {
  const net = rig(tt); net.feed.watch("BTCUSD"); net.last().say(mini("BTCUSDT", 1, 1)); net.feed.rest();
  a.equal(net.last().closed, true); await net.pass(60000); a.equal(net.sockets.length, 1); a.deepEqual(net.lines(), []);
  net.feed.watch("SOLUSD"); a.equal(net.sockets.length, 1, "still out of sight");
  net.feed.wake(); a.equal(net.sockets.length, 2); a.match(net.last().url, /solusdt@depth/);
  net.last().say(mini("BTCUSDT", 1, 1)); net.feed.wake(); a.equal(net.sockets.length, 2, "a working connection is left alone");
});
t("the phone's signal coming back ends the wait", async (tt) => {
  const net = rig(tt); net.feed.watch("BTCUSD"); net.last().say(mini("BTCUSDT", 1, 1));
  for (let i = 0; i < 6; i++) { net.last().drop(); await net.pass(15000); }
  net.last().drop(); const n = net.sockets.length; net.feed.wake(); a.equal(net.sockets.length, n + 1);
  await net.pass(500); a.equal(net.sockets.length, n + 1, "one connection, not two");
});
t("an order book that won't load is asked for again, but not in a hurry", async (tt) => {
  const net = rig(tt, { depth: new Error("busy") }); net.feed.watch("BTCUSD"); let id = 9;
  for (let s = 0; s < 60; s++) { for (let i = 0; i < 4; i++) { net.last().say(change(id, id)); id++; await net.pass(250); } }
  a.ok(net.reads.length >= 5 && net.reads.length <= 10, net.reads.length + " reads in a minute");
  net.answers.depth = () => JSON.stringify({ lastUpdateId: id - 1, bids: [["100", "1"], ["99", "1"]], asks: [["101", "1"], ["102", "1"]] });
  for (let i = 0; i < 70; i++) { net.last().say(change(id, id)); id++; await net.pass(250); }
  a.ok(net.pushed.at(-1).book);
});
t("a missed change is followed by a new full read", async (tt) => {
  let id = 10; const net = rig(tt, { depth: () => JSON.stringify({ lastUpdateId: id, bids: [["100", "1"], ["99", "1"]], asks: [["101", "1"], ["102", "1"]] }) });
  net.feed.watch("BTCUSD"); net.last().say(change(9, 11)); await settle(); net.last().say(change(12, 12)); a.ok(net.pushed.at(-1).book);
  id = 40; const n = net.pushed.length; net.last().say(change(30, 41)); a.equal(net.pushed.length, n, "nothing is shown from a book with a hole in it");
  await net.pass(6000); net.last().say(change(42, 42)); await settle(); net.last().say(change(43, 43)); a.equal(net.reads.length, 2); a.ok(net.pushed.length > n);
});
t("nonsense on the line is ignored", (tt) => {
  const net = rig(tt); net.feed.watch("BTCUSD");
  for (const data of ["", "{", "null", "[]", '{"result":null,"id":1}', '{"data":{"e":"24hrMiniTicker","s":"DOGEUSDT","c":"1","o":"1"}}', '{"data":{"e":"24hrMiniTicker","s":"BTCUSDT","c":"x","o":"1"}}', '{"data":{"e":"depthUpdate","s":"ETHUSDT","U":1,"u":2,"b":[],"a":[]}}']) net.last().onmessage({ data });
  a.deepEqual(net.pushed.filter((u) => u.price !== undefined || u.book), []);
});

// ---- what the Trade tab asks for
t("the price right now comes from the stream while it's fresh, and from the exchange when it isn't", async (tt) => {
  const net = rig(tt, { ticker: JSON.stringify([{ symbol: "BTCUSDT", openPrice: "200", lastPrice: "210.00" }]) }); net.feed.watch("BTCUSD");
  a.deepEqual(await net.feed.call("get_ticker", { symbols: "BTCUSD" }).then((r) => r.tickers.map((x) => [x.symbol, x.price, +x.change24h.toFixed(6)])), [["BTCUSD", 210, 5]]);
  a.equal(decodeURIComponent(net.reads[0]), 'https://data-api.binance.vision/api/v3/ticker/24hr?type=MINI&symbols=["BTCUSDT"]');
  net.last().say(mini("BTCUSDT", 220, 200)); const r = await net.feed.call("get_ticker", { symbols: "BTCUSD" }); a.equal(r.tickers[0].price, 220); a.equal(net.reads.length, 1);
  await net.pass(2500); await net.feed.call("get_ticker", { symbols: "BTCUSD" }); a.equal(net.reads.length, 2);
});
t("with the order book running, the price right now is the middle of it", async (tt) => {
  const net = rig(tt); net.feed.watch("BTCUSD"); net.last().say(mini("BTCUSDT", 100, 100)); net.last().say(change(9, 11)); await settle(); net.last().say(change(12, 12));
  a.equal((await net.feed.call("get_ticker", { symbols: "BTCUSD" })).tickers[0].price, 100.5);
});
t("candles come back in the page's own shape", async (tt) => {
  const net = rig(tt, { klines: JSON.stringify([[T0, "1.5", "3", "1", "2", "40", T0 + 59999, "0", 1, "0", "0", "0"]]) });
  a.deepEqual(await net.feed.call("get_candles", { symbol: "ETHUSD", interval: "5m", limit: 60 }), { candles: [{ t: T0, o: 1.5, h: 3, l: 1, c: 2, v: 40 }] });
  a.equal(net.reads[0], "https://data-api.binance.vision/api/v3/klines?symbol=ETHUSDT&interval=5m&limit=60");
});
t("a read that fails is passed on, so nothing opens at an old price", async (tt) => {
  const net = rig(tt, { ticker: new Error("offline") });
  await a.rejects(net.feed.call("get_ticker", { symbols: "BTCUSD" }));
});

// ---- paper trades kept in the browser
function box() { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; }
const seen = (s) => { let list; s.collection("trades").orderBy("openedAt", "desc").limit(1000).onSnapshot((x) => { list = x.docs.map((d) => d.data()); }); return () => list; };
t("paper trades are kept in this browser and come back the next time", async () => {
  const b = box(), s = V.store(b), now = seen(s); let since;
  s.doc("settings/trade").onSnapshot((d) => { since = d.exists ? d.data().since : "none"; });
  a.deepEqual(now(), []); a.equal(since, "none");
  await s.doc("trades/1-BTCUSD").set({ id: "1-BTCUSD", openedAt: 1 }); await s.doc("trades/2-BTCUSD").set({ id: "2-BTCUSD", openedAt: 2 }); await s.doc("settings/trade").set({ since: 5 });
  a.deepEqual(now().map((x) => x.id).sort(), ["1-BTCUSD", "2-BTCUSD"]); a.equal(since, 5);
  a.equal(seen(V.store(b))().length, 2);
});
t("two tabs never undo each other's trades", async () => {
  const b = box(), one = V.store(b), two = V.store(b), now = seen(two);
  await one.doc("trades/1").set({ id: "1", openedAt: 1 }); await two.doc("trades/2").set({ id: "2", openedAt: 2 });
  a.equal(now().length, 2);
});
t("a browser that won't save says so", async () => {
  const full = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
  await a.rejects(V.store(full).doc("trades/1").set({ id: "1" }));
  a.equal(V.store(null), null);
});
t("saved trades that can't be read start an empty account instead of a broken page", () => {
  const b = box(); b.setItem("paper", "{oops"); a.deepEqual(seen(V.store(b))(), []);
});

// ---- the page
t("live.html looks like the Trading Desk: its shared styles are the desk's own, word for word", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8"), desk = read("index.html"), page = read("live.html");
  const shared = /<style id="shared">\n([\s\S]*?)<\/style>/.exec(page)[1].split("\n").filter((x) => x.trim());
  a.ok(shared.length > 20);
  for (const rule of shared) a.ok(desk.includes(rule), "not in index.html any more: " + rule);
});
