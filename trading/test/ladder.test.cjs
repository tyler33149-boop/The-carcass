"use strict";
const t = require("node:test"), a = require("node:assert/strict"), L = require("../ladder.js");
const MIN = 6e4, T0 = 1798149000000;
const BTC = L.market("BTCUSD"), SOL = L.market("SOLUSD"), GOLD = L.market("XAUUSD");
// n price levels a side, one tick apart, one coin on each
const book = (bid, tick, n) => ({ bids: Array.from({ length: n }, (_, i) => [+(bid - i * tick).toFixed(6), 1]), asks: Array.from({ length: n }, (_, i) => [+(bid + (i + 1) * tick).toFixed(6), 1]) });
const answer = (b) => ({ results: [{ url: "x", text: JSON.stringify(b) }], errors: [] });
const near = (x, y, by = 0.011) => a.ok(Math.abs(x - y) <= by, `${x} is not close to ${y}`);

// ---- Level 2
t("each crypto market has a public order book to read, gold has none", () => {
  a.equal(L.bookUrl(BTC), "https://data-api.binance.vision/api/v3/depth?symbol=BTCUSDT&limit=500");
  a.equal(L.bookUrl(GOLD), null);
});
t("reads the order book out of a web-read answer", () => {
  const b = L.readBook(answer({ lastUpdateId: 1, bids: [["100.10", "2.5"], ["100.00", "1"]], asks: [["100.20", "3"], ["100.30", "4"]] }));
  a.deepEqual(b, { id: 1, bids: [[100.1, 2.5], [100, 1]], asks: [[100.2, 3], [100.3, 4]] });
});
t("a missing, broken or crossed book is no book", () => {
  const bad = [undefined, null, {}, { results: [], errors: [{ url: "x", error: "timeout" }] }, { results: [{ text: "<html>busy</html>" }] },
    answer({ code: -1003, msg: "Too many requests" }), answer({ bids: [], asks: [] }), answer({ bids: [["1", "1"]], asks: [] }),
    answer({ bids: [["101", "1"]], asks: [["100", "1"]] }), answer({ bids: [["x", "1"]], asks: [["100", "1"]] })];
  for (const p of bad) a.equal(L.readBook(p), null, JSON.stringify(p));
});
t("rows are round prices: sellers rounded up, buyers rounded down, nearest first", () => {
  const b = { bids: [[199.98, 1], [199.91, 2], [199.89, 4], [199.5, 1]], asks: [[200.01, 1], [200.1, 2], [200.11, 4], [200.6, 1]] };
  const r = L.rows(b, { tick: 0.01 }, 2);
  a.equal(r.step, 0.1);
  a.deepEqual(r.asks.map((x) => x.price), [200.1, 200.2]);
  a.deepEqual(r.bids.map((x) => x.price), [199.9, 199.8]);
  near(r.asks[0].usd, 200.01 + 400.2); near(r.asks[1].usd, 800.44);
  near(r.bids[0].usd, 199.98 + 399.82); near(r.bids[1].usd, 799.56);
  near(r.top, 800.44);
});
t("a row past the end of the data is unknown, not empty", () => {
  const b = { bids: [[199.98, 1], [199.96, 1]], asks: [[200.01, 1], [200.03, 1]] };
  const r = L.rows(b, { tick: 0.01 }, 4);
  a.deepEqual(r.asks.map((x) => x.usd), [200.01, 0, 200.03, null]); // nobody at 200.02, no idea about 200.04
  a.deepEqual(r.bids.map((x) => x.usd), [199.98, 0, 199.96, null]);
});
t("row size suits each market and never outruns the data", () => {
  a.equal(L.rows(book(48595.72, 0.2, 500), BTC, 8).step, 5);
  a.equal(L.rows(book(60.4, 0.01, 100), SOL, 8).step, 0.01);
  a.ok(L.rows(book(48595.72, 0.01, 500), BTC, 8).step * 8 <= 5); // only $5 of prices to go on
});
t("row size holds steady while the price wobbles", () => {
  const first = L.rows(book(53300, 0.5, 500), BTC, 8), step = first.step;
  a.equal(step, 5); a.equal(L.rows(book(53400, 0.5, 500), BTC, 8).step, 10); // a fresh start would pick the next size up
  a.equal(L.rows(book(53400, 0.5, 500), BTC, 8, step).step, 5);
  a.equal(L.rows(book(53250, 0.5, 500), BTC, 8, 10).step, 10);
  a.equal(L.rows(book(80000, 0.5, 500), BTC, 8, step).step, 10); // a real move does change it
});
t("rows the live price has already gone through are marked", () => {
  const r = L.rows(book(200, 0.1, 50), { tick: 0.01 }, 3); // sellers at 200.1, 200.2, 200.3 and buyers at 200, 199.9, 199.8
  a.deepEqual(r.asks.map((x) => L.passed(x, 1, 200.15)), [true, false, false]);
  a.deepEqual(r.bids.map((x) => L.passed(x, -1, 200.15)), [false, false, false]);
  a.deepEqual(r.bids.map((x) => L.passed(x, -1, 199.85)), [true, true, false]);
  a.equal(L.passed(r.asks[0], 1, null), false);
});
t("the buyers' share counts only the rows on screen", () => {
  const b = { bids: [[100, 3], [90, 1000]], asks: [[100.1, 1], [110, 1000]] };
  a.equal(L.rows(b, { tick: 0.1 }, 1).buyers, 75);
});

t("row sizes read as short dollar amounts and row prices keep only the digits they need", () => {
  a.deepEqual([0, 950, 1840, 361594, 1234567, 25400000].map(L.short), ["$0", "$950", "$1.8K", "$362K", "$1.2M", "$25M"]);
  a.deepEqual([5, 10, 0.2, 0.01, 0.0001].map(L.digits), [0, 0, 1, 2, 4]);
});

// ---- the slide
t("up is long, down is short, and only a real slide counts", () => {
  a.deepEqual(L.slide(4, 180, 0), { dir: 0, does: null, part: 0, ready: false });
  const half = L.slide(40, 180, 0); a.equal(half.dir, 1); a.equal(half.does, "long"); a.equal(half.ready, false); a.ok(half.part > 0 && half.part < 1);
  a.equal(L.slide(120, 180, 0).ready, true); a.equal(L.slide(120, 180, 0).does, "long");
  a.equal(L.slide(-120, 180, 0).ready, true); a.equal(L.slide(-120, 180, 0).does, "short");
});
t("in a trade the other way closes it and the same way does nothing", () => {
  a.equal(L.slide(-120, 180, 1).does, "close"); a.equal(L.slide(-120, 180, 1).ready, true);
  a.equal(L.slide(120, 180, -1).does, "close");
  a.deepEqual([L.slide(120, 180, 1).does, L.slide(120, 180, 1).ready], [null, false]);
  a.deepEqual([L.slide(-120, 180, -1).does, L.slide(-120, 180, -1).ready], [null, false]);
});
t("a short screen still leaves room to slide far enough", () => a.equal(L.slide(70, 80, 0).ready, true));

// ---- paper trades
const buy = (o = {}) => L.open(Object.assign({ market: BTC, side: 1, price: 50000, stake: 100, lever: 3, free: 1000, now: T0 }, o));
t("a trade is the stake times the leverage, with a safety stop at half the stake", () => {
  for (const side of [1, -1]) for (const lever of L.LEVERS) for (const m of [BTC, GOLD]) {
    const p = buy({ side, lever, market: m, price: m === GOLD ? 3636.395 : 50000 });
    a.equal(p.notional, 100 * lever);
    near(L.worth(p, p.stop).pnl, -50, 0.02);
    a.ok(side === 1 ? p.stop < p.entry : p.stop > p.entry);
  }
});
t("crypto pays a fee each way, gold pays a spread, as on Vembit", () => {
  const c = buy(); a.equal(c.entry, 50000); near(L.worth(c, 50000).pnl, -0.12); near(L.worth(c, 50000).fees, 0.12);
  const g = buy({ market: GOLD, price: 3636.4 }); near(g.entry, 3636.5, 1e-6); a.equal(L.worth(g, 3636.4).fees, 0); near(L.worth(g, 3636.4).pnl, -300 * 0.2 / 3636.5);
  const s = buy({ market: GOLD, price: 3636.4, side: -1 }); near(s.entry, 3636.3, 1e-6);
});
t("a long gains when the price rises, a short when it falls", () => {
  near(L.worth(buy(), 50500).pnl, 3 - 0.12); near(L.worth(buy({ side: -1 }), 49500).pnl, 3 - 0.12);
  near(L.worth(buy(), 50500).pct, 2.88);
});
t("a loss is never more than the stake", () => a.equal(L.worth(buy({ lever: 25 }), 25000).pnl, -100));
t("no trade without a real price or enough paper money", () => {
  a.throws(() => buy({ price: NaN }), /price/); a.throws(() => buy({ price: 0 }), /price/);
  a.throws(() => buy({ free: 60 }), /\$60\.00/);
});
t("closing keeps the result, the reason and the time", () => {
  const p = buy(), c = L.close(p, 50500, T0 + 5 * MIN, "slide");
  a.equal(c.open, false); a.equal(c.exit, 50500); a.equal(c.why, "slide"); a.equal(c.closedAt, T0 + 5 * MIN); near(c.pnl, 2.88); a.equal(p.open, true);
});

t("the safety stop goes off at its price and not before", () => {
  const p = buy(), q = buy({ side: -1 });
  a.deepEqual([L.hit(p, p.stop + 1), L.hit(p, p.stop), L.hit(p, p.stop - 1)], [false, true, true]);
  a.deepEqual([L.hit(q, q.stop - 1), L.hit(q, q.stop), L.hit(q, q.stop + 1)], [false, true, true]);
});

// ---- while the page was closed
const bar = (k, o, h, l, c) => ({ t: T0 + k * MIN, o, h, l, c });
t("a safety stop hit while the page was shut still counts", () => {
  const p = buy({ now: T0 + 10e3 }), c = L.catchUp(p, [bar(0, 50000, 50010, 49990, 50000), bar(1, 50000, 50020, p.stop - 1, 49990), bar(2, 49990, 60000, 49980, 60000)], MIN, T0 + 3 * MIN);
  a.equal(c.open, false); a.equal(c.why, "safety stop"); near(c.pnl, -50, 0.02); a.equal(c.closedAt, T0 + 2 * MIN);
});
t("a price that jumps past the stop fills at the worse price", () => {
  const p = buy({ now: T0 + 10e3 }), gap = p.stop * 0.95, c = L.catchUp(p, [bar(1, gap, gap, gap, gap)], MIN, T0 + 2 * MIN);
  a.ok(c.pnl < -55);
});
t("a low from before the trade opened doesn't stop it out", () => {
  const p = buy({ now: T0 + 50e3 });
  a.equal(L.catchUp(p, [bar(0, 50000, 50000, p.stop - 100, 50000), bar(1, 50000, 50100, 49900, 50050)], MIN, T0 + 2 * MIN), null);
});
t("a short is stopped by a high", () => {
  const p = buy({ side: -1, now: T0 }), c = L.catchUp(p, [bar(1, 50000, p.stop + 1, 50000, 50000)], MIN, T0 + 2 * MIN);
  a.equal(c.why, "safety stop"); near(c.pnl, -50, 0.02);
});
t("older trades are checked on longer candles that still reach back far enough", () => {
  for (const hours of [0.1, 7, 30, 200, 1500]) { const f = L.frame(hours * 36e5); a.ok(f.ms * 500 >= hours * 36e5, `${hours}h`); a.ok(f.limit <= 500 && f.limit * f.ms >= Math.min(hours * 36e5, f.ms * 500)); }
  a.equal(L.frame(6e4).interval, "1m");
  for (const age of [1, 30, 100, 400, 1900, 9000]) a.ok(["1m", "5m", "15m", "1h", "4h", "1d"].includes(L.frame(age * 36e5).interval)); // sizes Vembit has
});

// ---- the paper account
t("the account adds up closed trades and holds back what's in open ones", () => {
  const won = L.close(buy(), 50500, T0 + MIN, "slide"), lost = L.close(buy({ now: T0 + MIN }), 49500, T0 + 2 * MIN, "slide"), open = buy({ now: T0 + 3 * MIN, stake: 250 });
  const s = L.account([open, lost, won], 0);
  near(s.cash, 1000 + won.pnl + lost.pnl); near(s.free, s.cash - 250); a.equal(s.count, 2); a.equal(s.won, 1); near(s.fees, 0.24);
});
t("starting again leaves older trades out", () => {
  const old = L.close(buy(), 49000, T0 + MIN, "slide");
  a.equal(L.account([old], T0 + 5 * MIN).cash, 1000); a.equal(L.account([old], T0 + 5 * MIN).count, 0);
});

// ---- when to read and when to rest
t("ten minutes without a move means the market is shut", () => {
  const flat = Array.from({ length: 10 }, (_, k) => bar(k, 5, 5, 5, 5));
  a.equal(L.shut(flat), true); a.equal(L.shut(flat.slice(1)), false); a.equal(L.shut(flat.slice(0, 9).concat(bar(9, 5, 6, 5, 6))), false); a.equal(L.shut([]), false);
});
t("no new candle for ten minutes means the market is shut too", () => {
  const live = Array.from({ length: 10 }, (_, k) => bar(k, 5, 6, 5, 6));
  a.equal(L.shut(live, T0 + 11 * MIN), false); a.equal(L.shut(live, T0 + 40 * MIN), true);
});
t("Level 2 refreshes itself every 30 seconds and no faster, and rests once the screen is left alone", () => {
  a.equal(L.AUTO, 30000); // Claude's own floor for a page that refreshes itself
  for (const idle of [0, 1000, 3 * MIN, 19 * MIN]) a.equal(L.pace(idle), L.AUTO);
  a.equal(L.pace(21 * MIN), null);
});
t("a day's Level 2 reads are counted, so the free allowance isn't used up", () => {
  const day = Date.UTC(2026, 11, 24, 21), one = L.spend(null, day); a.deepEqual(one, { day: "2026-12-24", n: 1 });
  a.equal(L.left(one, day), L.DAILY - 1); a.equal(L.left({ day: "2026-12-24", n: L.DAILY }, day), 0);
  a.equal(L.left({ day: "2026-12-24", n: L.DAILY }, day + 4 * 36e5), L.DAILY); a.ok(L.DAILY <= 800);
});
