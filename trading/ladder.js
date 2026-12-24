/*
 * The rules behind the Trade tab: the order-book ladder, the slide, and paper trades.
 *
 * Pure functions, no screen and no network, so every rule here is tested. Paper money only: nothing in
 * this file, or in the tab that uses it, can place a real order.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const MIN = 6e4;

  // Prices come from Vembit. The order books are Binance's public ones: Vembit has none to read, and its
  // crypto prices follow Binance's to within a few hundredths of a percent. Gold has no free public book.
  // fee: Vembit's charge each way, as a share of the position. half: half its spread, in dollars.
  const MARKETS = [
    { symbol: "BTCUSD", name: "Bitcoin", digits: 2, tick: 0.01, book: "BTCUSDT", levels: 500, fee: 0.0002, half: 0 },
    { symbol: "ETHUSD", name: "Ethereum", digits: 2, tick: 0.01, book: "ETHUSDT", levels: 500, fee: 0.0002, half: 0 },
    { symbol: "SOLUSD", name: "Solana", digits: 2, tick: 0.01, book: "SOLUSDT", levels: 100, fee: 0.0002, half: 0 },
    { symbol: "XRPUSD", name: "XRP", digits: 4, tick: 0.0001, book: "XRPUSDT", levels: 100, fee: 0.0002, half: 0 },
    { symbol: "XAUUSD", name: "Gold", digits: 2, tick: 0.01, book: null, levels: 0, fee: 0, half: 0.1 },
  ];
  const START = 1000, STAKES = [50, 100, 250], LEVERS = [1, 3, 10, 25];
  const CUT = 0.5; // a trade closes itself once it has lost this share of what was put in
  const DAILY = 800; // Level 2 reads a day: the free allowance is 1,000, and other Claude chats read with it too

  const market = (symbol) => MARKETS.find((m) => m.symbol === symbol);
  const cents = (x) => Math.round(x * 100) / 100 || 0;
  const usd = (x) => "$" + cents(x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // ---------------------------------------------------------------- Level 2
  const bookUrl = (m) => (m.book ? `https://data-api.binance.vision/api/v3/depth?symbol=${m.book}&limit=${m.levels}` : null);

  // The order book inside a web-read answer, or null if it isn't a whole one.
  function readBook(answer) {
    try {
      const b = JSON.parse(answer.results[0].text), side = (list) => list.map(([price, size]) => [+price, +size]);
      const bids = side(b.bids), asks = side(b.asks);
      if (![...bids, ...asks].every(([price, size]) => price > 0 && size >= 0) || !(bids[0][0] < asks[0][0])) return null;
      return { id: b.lastUpdateId, bids, asks };
    } catch (e) { return null; }
  }

  // The largest of 1, 2, 5, 10, 20, 50... that isn't more than x, and never finer than the market's own.
  function sizeUnder(x, tick) {
    if (!(x > tick)) return tick;
    const p = 10 ** Math.floor(Math.log10(x) + 1e-9), n = x / p + 1e-9;
    return Math.max(tick, +((n >= 5 ? 5 : n >= 2 ? 2 : 1) * p).toPrecision(1));
  }
  const digits = (step) => Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));

  // The book as n rows a side at round prices, nearest first. A sellers' row holds everything offered up to
  // its price, a buyers' row everything bid down to its price. A row the data doesn't reach is null, not zero.
  // hold: the row size on screen, kept while a small change in the price would still give it.
  function rows(book, m, n, hold) {
    const { bids, asks } = book, bid = bids[0][0], ask = asks[0][0];
    const deep = Math.min(bid - bids[bids.length - 1][0], asks[asks.length - 1][0] - ask);
    const room = Math.min(deep, 0.0015 * (bid + ask) / 2) / n;
    const fits = [room, room * 1.25, room / 1.25].map((x) => sizeUnder(x, m.tick)), step = fits.includes(hold) ? hold : fits[0];
    const side = (levels, dir) => {
      const first = dir > 0 ? Math.ceil(levels[0][0] / step - 1e-6) : Math.floor(levels[0][0] / step + 1e-6), end = levels[levels.length - 1][0];
      const out = Array.from({ length: n }, (_, i) => {
        const price = +((first + dir * i) * step).toFixed(digits(step));
        return { price, usd: dir * (end - price) >= -step * 1e-6 ? 0 : null };
      });
      for (const [price, size] of levels) {
        const i = Math.ceil(dir * (price / step - first) - 1e-6);
        if (i < n && out[i].usd !== null) out[i].usd += price * size;
      }
      return out;
    };
    const a = side(asks, 1), b = side(bids, -1), sum = (list, other) => list.reduce((s, r, i) => s + (other[i].usd === null ? 0 : r.usd || 0), 0);
    const selling = sum(a, b), buying = sum(b, a);
    return { step, asks: a, bids: b, top: Math.max(...a.concat(b).map((r) => r.usd || 0)), buyers: buying + selling ? Math.round((buying / (buying + selling)) * 100) : null };
  }
  // Has the live price gone through this row since the book was read? dir: 1 for a sellers' row, -1 for a buyers' one.
  const passed = (row, dir, price) => price > 0 && dir * (price - row.price) > 0;
  function short(x) {
    const [n, unit] = x >= 999500 ? [x / 1e6, "M"] : x >= 1000 ? [x / 1e3, "K"] : [x, ""];
    return "$" + (unit && n < 9.95 ? n.toFixed(1) : Math.round(n)) + unit;
  }

  // ---------------------------------------------------------------- the slide
  // by: how far the handle has moved, up is plus. room: how far it can go. side: 1 long, -1 short, 0 not in a trade.
  function slide(by, room, side) {
    const dir = Math.abs(by) < 8 ? 0 : Math.sign(by);
    if (!dir) return { dir: 0, does: null, part: 0, ready: false };
    const part = Math.min(1, Math.abs(by) / Math.min(72, room * 0.8));
    const does = !side ? (dir > 0 ? "long" : "short") : dir === -side ? "close" : null;
    return { dir, does, part, ready: !!does && part === 1 };
  }

  // ---------------------------------------------------------------- paper trades
  function open({ market: m, side, price, stake, lever, free, now }) {
    if (!(price > 0)) throw new Error("There's no live price right now, so nothing was opened.");
    if (stake > free + 0.004) throw new Error(`You have ${usd(free)} of paper money free, so ${usd(stake)} is too much.`);
    const notional = stake * lever, entry = price + side * m.half, fees = 2 * notional * m.fee;
    const stop = entry * (1 + (side * (fees - stake * CUT)) / notional) + side * m.half;
    return { symbol: m.symbol, side, stake, lever, notional, entry, stop, openedAt: now, open: true };
  }
  // What a trade would come to if it closed at this price, after costs.
  function worth(p, price) {
    const m = market(p.symbol), exit = price - p.side * m.half, fees = 2 * p.notional * m.fee;
    const pnl = Math.max(-p.stake, (p.notional * p.side * (exit - p.entry)) / p.entry - fees);
    return { pnl, fees, exit, pct: (pnl / p.stake) * 100 };
  }
  const hit = (p, price) => p.side * (price - p.stop) <= 0;
  function close(p, price, now, why) {
    const w = worth(p, price);
    return Object.assign({}, p, { open: false, exit: w.exit, pnl: cents(w.pnl), fees: cents(w.fees), closedAt: now, why });
  }

  // ---------------------------------------------------------------- while the page was closed
  // Which candles reach back this far in one read of at most 500.
  const FRAMES = [["1m", MIN], ["5m", 5 * MIN], ["15m", 15 * MIN], ["1h", 60 * MIN], ["4h", 240 * MIN], ["1d", 1440 * MIN]];
  function frame(age) {
    const [interval, ms] = FRAMES.find((f) => f[1] * 498 >= age) || FRAMES[FRAMES.length - 1];
    return { interval, ms, limit: Math.min(500, Math.ceil(age / ms) + 2) };
  }
  // The trade closed by its safety stop, if the price got there. Otherwise null.
  function catchUp(p, candles, ms, now) {
    for (const c of candles) {
      if (c.t + ms <= p.openedAt) continue;
      const first = c.t < p.openedAt; // this one also holds prices from before the trade, so only its close counts
      const worst = first ? c.c : p.side > 0 ? c.l : c.h, start = first ? c.c : c.o;
      if (hit(p, worst)) return close(p, p.side > 0 ? Math.min(p.stop, start) : Math.max(p.stop, start), Math.min(c.t + ms, now), "safety stop");
    }
    return null;
  }

  // ---------------------------------------------------------------- the paper account
  function account(trades, since) {
    const mine = trades.filter((p) => p.openedAt >= (since || 0)), done = mine.filter((p) => !p.open);
    const sum = (list, f) => cents(list.reduce((s, p) => s + f(p), 0));
    const cash = cents(START + sum(done, (p) => p.pnl));
    return { cash, free: cents(cash - sum(mine.filter((p) => p.open), (p) => p.stake)), count: done.length, won: done.filter((p) => p.pnl > 0).length, fees: sum(done, (p) => p.fees) };
  }

  // ---------------------------------------------------------------- when to read and when to rest
  // Vembit calls a closed market open and keeps restamping its last price, so the 1-minute candles have to tell.
  function shut(candles, now) {
    const last = candles.slice(-10);
    return last.length === 10 && (last.every((c) => c.h === c.l && c.c === last[0].c) || now - last[9].t > 15 * MIN);
  }
  // Claude lets a page refresh itself about every 30 seconds and no faster. Touching the screen is a request of
  // its own, so it reads at once. pace: the wait before the next Level 2 read, by how long the screen has been
  // left alone. null: rest.
  const AUTO = 30000, pace = (idle) => (idle < 20 * MIN ? AUTO : null);
  const utcDay = (now) => new Date(now).toISOString().slice(0, 10); // the allowance starts over at midnight UTC
  const spend = (used, now) => ({ day: utcDay(now), n: used && used.day === utcDay(now) ? used.n + 1 : 1 });
  const left = (used, now) => (used && used.day === utcDay(now) ? Math.max(0, DAILY - used.n) : DAILY);

  const Ladder = { MARKETS, START, STAKES, LEVERS, CUT, DAILY, AUTO, market, cents, usd, bookUrl, readBook, digits, rows, passed, short, slide, open, worth, hit, close, frame, catchUp, account, shut, pace, spend, left };
  if (inNode) module.exports = Ladder;
  else root.Ladder = Ladder;
})(typeof self !== "undefined" ? self : this);
