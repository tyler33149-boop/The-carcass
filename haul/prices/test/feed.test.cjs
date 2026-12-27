// The price window's sums and its connections, away from the page: what each source's messages say, how late they are, and what a move is worth.
"use strict";
const t = require("node:test"), a = require("node:assert/strict");
const F = require("../site/feed.js");
const T0 = 1798315920000;

// ---- which market is which
t("each Vembit coin has its name on Binance and Coinbase, and the ones sold by the thousand are scaled", () => {
  a.deepEqual(F.pair("BTCUSD"), { binance: "BTCUSDT", coinbase: "BTC-USD", x: 1 });
  a.deepEqual(F.pair("1000PEPEUSD"), { binance: "PEPEUSDT", coinbase: "PEPE-USD", x: 1000 });
  a.deepEqual(F.pair("0GUSD"), { binance: "0GUSDT", coinbase: "0G-USD", x: 1 });
  a.deepEqual(F.pair("XMRUSD"), { binance: null, coinbase: "XMR-USD", x: 1 }, "Binance doesn't trade this one"); for (const s of F.ALONE) a.ok(F.coin(s), s);
});
t("gold, currencies and indexes aren't on the coin exchanges", () => {
  for (const s of ["XAUUSD", "EURUSD", "USDJPY", "SPX500", "USOIL"]) a.equal(F.pair(s), null, s);
  a.equal(F.coin("SOLUSD"), true); a.equal(F.coin("XAGUSD"), false);
});
t("a market is called what people call it, and one that's new to the list goes by its letters", () => {
  a.equal(F.name("BTCUSD"), "Bitcoin"); a.equal(F.name("XAUUSD"), "Gold"); a.equal(F.name("NEWCOINUSD"), "NEWCOIN"); a.equal(F.short("1000PEPEUSD"), "1000PEPE"); a.equal(F.short("SPX500"), "SPX500");
});

// ---- what the messages say
t("Vembit's stream: every market that changed, with its time and this minute's range", () => {
  const q = F.read.vembit('{"q":{"BTCUSD":[49388.90909,0.0595,1798316074640,50299,48688,1798316040000,49348.95118,49391.61324,49348.93646,49388.90909],"XAUUSD":[3636.395,-0.2,1798316074000,3640,3600]}}');
  a.deepEqual(q[0], { s: "BTCUSD", p: 49388.90909, ch: 0.0595, at: 1798316074640 });
  a.deepEqual(q.map((x) => x.s), ["BTCUSD", "XAUUSD"]);
});
t("Binance's and Coinbase's trades: the price, when it happened, and nothing made up", () => {
  a.deepEqual(F.read.binance('{"stream":"btcusdt@aggTrade","data":{"e":"aggTrade","E":1798315897383,"s":"BTCUSDT","p":"49430.00000000","q":"0.00012000","T":1798315897380,"m":true}}'), { s: "BTCUSDT", p: 49430, at: 1798315897380, usd: 49430 * 0.00012, buy: false }, "m: the one who was waiting was the buyer, so somebody sold into it");
  a.deepEqual(F.read.coinbase('{"type":"match","side":"sell","size":"0.00020564","price":"49379.85","product_id":"BTC-USD","time":"2026-12-26T20:11:36.396670Z"}'), { s: "BTC-USD", p: 49379.85, at: 1798315896396 });
  a.deepEqual(F.read.coinbase('{"type":"last_match","size":"1","price":"49379.85","product_id":"BTC-USD","time":"2026-12-26T20:11:36.396670Z"}'), { s: "BTC-USD", p: 49379.85, at: 1798315896396, old: true });
});
t("a sign of life isn't a price, and a market the exchange doesn't have is said so", () => {
  a.deepEqual(F.read.coinbase('{"type":"heartbeat","product_id":"BTC-USD","time":"2026-12-26T20:11:36Z"}'), { beat: true });
  a.deepEqual(F.read.coinbase('{"type":"error","message":"Failed to subscribe","reason":"ZZZZ-USD is not a valid product"}'), { none: true });
});
t("anything that isn't a proper price is thrown away", () => {
  for (const x of ["", "nonsense", "null", "[]", "{}", '{"q":null}', '{"q":{"BTCUSD":["x",0,0]}}', '{"q":{"BTCUSD":[-5,0,1798316074640]}}', '{"q":{"BTCUSD":[5,0,"soon"]}}']) a.deepEqual(F.read.vembit(x), [], x);
  for (const x of ["", "nonsense", "null", '{"data":{"e":"aggTrade","s":"BTCUSDT","p":"abc","T":1}}', '{"data":{"e":"aggTrade","s":"BTCUSDT","p":"0","T":1}}']) a.equal(F.read.binance(x), null, x);
  for (const x of ["", "null", '{"type":"match","price":"5","product_id":"BTC-USD","time":"soon"}']) a.equal(F.read.coinbase(x), null, x);
});

// ---- the clock
t("the phone's clock is set by the quickest round trip, because that one leaves the least room for error", () => {
  const c = F.clock();
  a.equal(c.off(), null, "nothing known yet"); a.equal(c.late(T0, T0 + 50), null);
  c.add(1000, 5400, 1800); // 800 ms there and back: the middle is 1400
  a.equal(c.off(), 4000);
  c.add(2000, 6020, 2040); // 40 ms there and back
  a.equal(c.off(), 4000); a.equal(c.give(), 20);
  c.add(3000, 9500, 4000); // slow again: ignored
  a.equal(c.off(), 4000);
  a.equal(c.late(10000, 6117), 117, "stamped 10:00.000, here at 10:00.117 once the phone's clock is put right");
  a.equal(c.late(10000, 5990), 0, "never before it was sent");
});
t("an old reading is dropped, so a phone clock that gets corrected is followed", () => {
  const c = F.clock();
  c.add(1000, 5000, 1002);
  for (let i = 0; i < 6; i++) c.add(100000 + i * 100, 100020 + i * 100, 100040 + i * 100);
  a.equal(c.off(), 0);
});

// ---- the last few minutes of one price
t("a price stands until the next one, and only changes are kept", () => {
  const k = F.track();
  a.equal(k.last(), null);
  a.equal(k.add(100, T0), 0, "the first price isn't a change"); a.equal(k.add(100, T0 + 100), 0); a.equal(k.add(101, T0 + 200), 1); a.equal(k.add(99, T0 + 300), -1);
  a.deepEqual(k.last(), { p: 99, at: T0 + 300, was: 101 });
  a.deepEqual(k.list(T0 + 250, T0 + 400), [[T0 + 200, 101], [T0 + 300, 99]], "from the price that stood at the start");
  a.deepEqual(k.list(T0 - 500, T0 + 150), [[T0, 100]]);
});
t("the range counts the price that was already standing, not only the changes since", () => {
  const k = F.track();
  k.add(105, T0); k.add(100, T0 + 60000); k.add(101, T0 + 70000);
  a.deepEqual(k.range(T0 + 30000, T0 + 90000), { hi: 105, lo: 100, from: T0 + 30000 });
  a.deepEqual(k.range(T0 + 65000, T0 + 90000), { hi: 101, lo: 100, from: T0 + 65000 });
  a.deepEqual(k.range(T0 - 60000, T0 + 1000), { hi: 105, lo: 105, from: T0 }, "it says how far back it really goes");
  a.equal(F.track().range(T0, T0 + 1000), null);
});
t("a price stamped a little before the last one keeps its place in line", () => {
  const k = F.track();
  k.add(100, T0 + 50); k.add(101, T0 + 20);
  a.deepEqual(k.list(T0, T0 + 100), [[T0 + 50, 100], [T0 + 50, 101]]);
});
t("changes a second, over the last ten seconds or since it started", () => {
  const k = F.track();
  for (let i = 0; i <= 40; i++) k.add(100 + (i % 2), T0 + i * 250);
  a.equal(k.rate(T0 + 10000), 4);
  a.equal(k.rate(T0 + 30000), 0, "quiet since");
  const j = F.track(); j.add(1, T0); j.add(2, T0 + 500); j.add(3, T0 + 1000);
  a.equal(j.rate(T0 + 2000), 1, "two changes in two seconds");
});
t("a stretch with no connection is a gap, not a flat line, and only what was seen is counted", () => {
  const k = F.track();
  k.add(105, T0); k.add(100, T0 + 500); k.cut(T0 + 1000); k.cut(T0 + 2000);
  a.deepEqual(k.last(), { p: 100, at: T0 + 500, was: 105 }, "the last price is still known");
  a.equal(k.add(100, T0 + 60000), 0, "nobody knows if it moved in between");
  a.deepEqual(k.list(T0, T0 + 70000), [[T0, 105], [T0 + 500, 100], [T0 + 1000, null], [T0 + 60000, 100]]);
  a.deepEqual(k.range(T0, T0 + 70000), { hi: 100, lo: 100, from: T0 + 60000 });
  k.add(101, T0 + 61000); a.equal(k.rate(T0 + 62000), 0.5, "one change in the two seconds since it came back");
  k.cut(T0 + 63000); a.equal(k.range(T0 + 62000, T0 + 64000), null); a.equal(F.track().cut(T0), undefined);
});
t("it keeps what the longest view needs and lets the rest go", () => {
  const k = F.track();
  for (let i = 0; i < 8000; i++) k.add(100 + (i % 7), T0 + i * 100);
  const end = T0 + 799900, all = k.list(0, end);
  a.ok(all[0][0] <= end - 300000 && all[0][0] > end - 330000, "five minutes and a bit");
});

// ---- the fee
t("what a trade has to move before it makes a cent, whatever the leverage", () => {
  a.equal(F.fee(49450).toFixed(2), "19.78");
  a.equal(F.fee(1576.5).toFixed(4), "0.6306");
});
t("it says plainly whether the last minute moved enough to beat the fee", () => {
  a.equal(F.room("BTCUSD", 49450, { hi: 49460, lo: 49445.8, from: T0 }, T0 + 60000), "It moved $14.20 in the last minute. Vembit's fee takes $19.78, so no trade inside that minute could have made money.");
  a.equal(F.room("BTCUSD", 49450, { hi: 49481.4, lo: 49450, from: T0 }, T0 + 60000), "It moved $31.40 in the last minute, lowest to highest. Vembit's fee takes the first $19.78 of any trade.");
  a.equal(F.room("BTCUSD", 49450, { hi: 49460, lo: 49445.8, from: T0 }, T0 + 300000), "It moved $14.20 in the last 5 minutes. Vembit's fee takes $19.78, so no trade inside that time could have made money.");
});
t("a coin worth cents is told in percent, because its moves in dollars are too small to read", () => {
  a.equal(F.room("DOGEUSD", 0.05, { hi: 0.05001, lo: 0.05, from: T0 }, T0 + 60000), "It moved 0.020% in the last minute. Vembit's fee takes 0.040%, so no trade inside that minute could have made money.");
  a.equal(F.room("DOGEUSD", 0.05, { hi: 0.0501, lo: 0.05, from: T0 }, T0 + 60000), "It moved 0.200% in the last minute, lowest to highest. Vembit's fee takes the first 0.040% of any trade.");
});
t("until there's a full minute it says how long it has been watching", () => {
  a.equal(F.room("BTCUSD", 49450, { hi: 49452, lo: 49450, from: T0 }, T0 + 23400), "It moved $2.00 in the last 23 seconds. Vembit's fee takes $19.78, so no trade inside that time could have made money.");
  a.equal(F.room("BTCUSD", 49450, { hi: 49452, lo: 49450, from: T0 }, T0 + 3000), "Watching the price. Vembit's fee takes $19.78 of any trade's move.");
  a.equal(F.room("BTCUSD", 49450, null, T0), "");
});
t("a market with no fee doesn't get a fee it hasn't got", () => {
  a.equal(F.room("XAUUSD", 3636.4, { hi: 3637.4, lo: 3636.4, from: T0 }, T0 + 60000), "It moved $1.00 in the last minute. Vembit charges for this one in the gap between its buy and sell prices, which this stream doesn't show.");
});

t("a market Haul knows the gap of is counted at what it really costs", () => {
  a.equal(F.toll("BTCUSD", 50000), 20); a.equal(F.toll("XAUUSD", 3600), 0); a.equal(F.toll("DYMUSD", 0.02, 0.00002), 0.00004); a.equal(F.toll("XAUUSD", 3600, 0.4), 0.8); a.equal(F.toll("DYMUSD", 0.02), 0.02 * F.FEE);
  a.equal(F.room("DYMUSD", 0.02, { hi: 0.02003, lo: 0.02, from: T0 }, T0 + 60000, 0.00002), "It moved 0.150% in the last minute. Vembit's gap takes 0.200%, so no trade inside that minute could have made money.");
  a.equal(F.room("DYMUSD", 0.02, { hi: 0.0201, lo: 0.02, from: T0 }, T0 + 60000, 0.00002), "It moved 0.500% in the last minute, lowest to highest. Vembit's gap takes the first 0.200% of any trade.");
  a.equal(F.room("XAUUSD", 3636.4, { hi: 3637.4, lo: 3636.4, from: T0 }, T0 + 60000, 0.4), "It moved $1.00 in the last minute, lowest to highest. Vembit's gap takes the first $0.80 of any trade.");
});

// ---- how it's written
t("a price has as many decimals as its size needs, and always the same number", () => {
  a.equal(F.px(49388.90909), "49,388.91"); a.equal(F.px(1576.5), "1,576.50"); a.equal(F.px(60.18758283), "60.188"); a.equal(F.px(1.071), "1.0710"); a.equal(F.px(0.8057), "0.80570");
  a.equal(F.px(0.04911), "0.049110"); a.equal(F.px(0.0038688), "0.0038688"); a.equal(F.px(3.952e-5), "0.000039520");
});
t("decimals don't flicker when a price crosses 10 or 100", () => {
  const d = F.places(9.9999); a.equal(F.px(10.0001, d), "10.0001"); a.equal(F.px(9.9999, d), "9.9999");
});
t("only the digits that changed are lit", () => {
  a.deepEqual(F.split("49,388.91", "49,389.05"), ["49,38", "9.05"]);
  a.deepEqual(F.split("49,388.91", "49,388.91"), ["49,388.91", ""]);
  a.deepEqual(F.split("999.50", "1,000.10"), ["", "1,000.10"], "a new digit in front lights the lot");
});
t("the marks on the tape are round numbers that suit how close it's looking", () => {
  a.equal(F.step(100, 5), 20); a.equal(F.step(73, 5), 20); a.equal(F.step(0.0004, 5), 0.0001); a.equal(F.step(7, 5), 2); a.equal(F.step(0, 5), 0);
});

// ---- a connection that looks after itself
function rig(tt, o = {}) {
  tt.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: T0 });
  const net = { calls: [], said: [], got: [] };
  net.link = F.link(Object.assign({
    dial: (on) => { const c = { on, shut: false }; net.calls.push(c); return () => { c.shut = true; }; },
    data: (x) => { net.got.push(x); return x !== "junk"; },
    say: (s) => net.said.push(s),
  }, o));
  net.now = () => net.calls[net.calls.length - 1];
  return net;
}
t("it's live once something is heard, and says so once", (tt) => {
  const n = rig(tt); n.link.wake();
  a.deepEqual(n.said, ["calling"]); n.now().on.data("junk"); a.deepEqual(n.said, ["calling"], "junk isn't a price");
  n.now().on.data("a"); n.now().on.data("b"); a.deepEqual(n.said, ["calling", "live"]); a.deepEqual(n.got, ["junk", "a", "b"]);
});
t("a dropped line is called again, a little later each time, up to fifteen seconds", (tt) => {
  const n = rig(tt), gaps = []; n.link.wake(); let at = Date.now();
  for (let i = 0; i < 8; i++) { const c = n.calls.length; n.now().on.drop(); while (n.calls.length === c) tt.mock.timers.tick(100); gaps.push(Date.now() - at); at = Date.now(); }
  a.deepEqual(gaps, [500, 1000, 2000, 4000, 8000, 15000, 15000, 15000]); a.ok(n.said.includes("lost"));
});
t("once it's heard from again the waiting starts over", (tt) => {
  const n = rig(tt); n.link.wake(); for (let i = 0; i < 4; i++) { n.now().on.drop(); tt.mock.timers.tick(15000); }
  n.now().on.data("a"); const c = n.calls.length; n.now().on.drop(); tt.mock.timers.tick(499); a.equal(n.calls.length, c); tt.mock.timers.tick(1); a.equal(n.calls.length, c + 1);
});
t("eight silent seconds is a dropped line, even if nobody says so", (tt) => {
  const n = rig(tt); n.link.wake(); n.now().on.data("a"); const first = n.now();
  tt.mock.timers.tick(7000); a.equal(first.shut, false); tt.mock.timers.tick(2000); a.equal(first.shut, true); a.equal(n.said[n.said.length - 1], "lost");
});
t("a line that's been talking gets its own quiet time; one that's still connecting gets ten seconds", (tt) => {
  const said = [], n = rig(tt, { quiet: 3000, say: (s, heard) => said.push([s, heard - T0]) }); n.link.wake();
  tt.mock.timers.tick(9500); a.equal(n.calls.length, 1, "a slow phone connection is still connecting"); n.now().on.data("a");
  tt.mock.timers.tick(2900); a.equal(n.calls[0].shut, false); tt.mock.timers.tick(700); a.equal(n.calls[0].shut, true);
  a.deepEqual(said[said.length - 1], ["lost", 9500], "it says when it was last heard from, so the page knows how old the price is");
});
t("an old line that wakes up late is ignored", (tt) => {
  const n = rig(tt); n.link.wake(); const old = n.now(); old.on.drop(); tt.mock.timers.tick(500); a.equal(n.calls.length, 2);
  old.on.data("late"); old.on.drop(); a.deepEqual(n.got, []); tt.mock.timers.tick(400); a.equal(n.calls.length, 2, "its second goodbye doesn't start another call");
});
t("out of sight it hangs up and stays quiet; back in sight it calls at once", (tt) => {
  const n = rig(tt); n.link.wake(); n.now().on.data("a"); n.link.rest();
  a.equal(n.now().shut, true); tt.mock.timers.tick(60000); a.equal(n.calls.length, 1); a.equal(n.said[n.said.length - 1], "off");
  n.link.wake(); a.equal(n.calls.length, 2); n.link.wake(); a.equal(n.calls.length, 2, "already calling");
});
t("told the market isn't there, it stops asking", (tt) => {
  const n = rig(tt, { data: (x) => (x === "none" ? "none" : true) }); n.link.wake(); n.now().on.data("none");
  a.equal(n.now().shut, true); a.equal(n.said[n.said.length - 1], "none"); tt.mock.timers.tick(60000); a.equal(n.calls.length, 1); n.link.rest(); n.link.wake(); a.equal(n.calls.length, 1);
});
