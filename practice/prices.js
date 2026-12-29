/* Crash Test: daily prices. They come from whatever `call(tool, input)` the page is given (on the private page, the owner's own
   Vembit connector) and are kept in a small store between visits, so a coin's history is fetched once and then topped up.
   Calls go one after another, never side by side, as Vembit asks for history. */
(function (root) {
  "use strict";
  const DAY = 864e5, FIRST = Date.UTC(2018, 0, 1), PAGE = 500, MOST = 14;
  const COINS = ["BTC", "ETH", "SOL", "XRP", "DOGE", "ADA", "LINK", "LTC", "AVAX", "BNB", "SUI", "NEAR"];
  // A market's id: the twelve coins go by their short name (BTC), every other market by Vembit's own symbol (XAUUSD, NAS100, EURUSD).
  const symbol = (coin) => { const c = String(coin).toUpperCase(); return COINS.includes(c) ? c + "USD" : c; };
  const idOf = (sym) => { const s = String(sym || "").toUpperCase(), c = s.replace(/USD$/, ""); return COINS.includes(c) ? c : s; };

  // One call at a time across the whole page.
  let line = Promise.resolve();
  const one = (f) => { const p = line.then(f, f); line = p.catch(() => {}); return p; };

  const r6 = (x) => +(+x).toPrecision(7);
  const pack = (bars) => bars.map((b) => [b.t, r6(b.o), r6(b.h), r6(b.l), r6(b.c)]);
  const unpack = (rows) => (Array.isArray(rows) ? rows : []).filter((r) => Array.isArray(r) && r.length >= 5 && r.every(Number.isFinite)).map((r) => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4] }));
  function merge(a, b) { const m = new Map(); for (const x of a) m.set(x.t, x); for (const x of b) m.set(x.t, x); return [...m.values()].sort((x, y) => x.t - y.t); }
  const clean = (cs) => (Array.isArray(cs) ? cs : []).map((x) => ({ t: +x.t, o: +x.o, h: +x.h, l: +x.l, c: +x.c })).filter((x) => [x.t, x.o, x.h, x.l, x.c].every(Number.isFinite) && x.c > 0);

  async function fetchPage(call, coin, input) {
    const p = await one(() => call("get_candles", Object.assign({ symbol: symbol(coin), interval: "1d" }, input)));
    return clean(p && p.candles);
  }

  /* Every finished day from `from` on, and today's day so far. `store` is {get(key), set(key, value)} or nothing.
     `page` is how many days the source sends in one answer. `onStep(n)` hears how many have come in, for a progress line. */
  async function daily(call, coin, o) {
    o = o || {};
    const now = o.now != null ? o.now : Date.now(), from = o.from != null ? o.from : FIRST, page = o.page || PAGE, k = "crash-days-" + coin;
    let bars = [];
    try { bars = unpack(o.store && o.store.get(k)); } catch (e) { bars = []; }
    const gap = bars.length ? Math.ceil((now - bars[bars.length - 1].t) / DAY) + 2 : Infinity;
    if (bars.length && bars[0].t <= from + 7 * DAY && gap <= page) {
      bars = merge(bars, await fetchPage(call, coin, { limit: gap })); // just the days since the last visit
    } else {
      bars = [];
      let end = null;
      for (let i = 0; i < MOST; i++) {
        const got = await fetchPage(call, coin, Object.assign({ limit: page }, end ? { end } : {}));
        if (!got.length || (end && got[0].t >= end)) break;
        bars = merge(bars, got);
        if (o.onStep) o.onStep(bars.length);
        if (got[0].t <= from) break;
        end = got[0].t;
        await new Promise((r) => setTimeout(r, o.gap != null ? o.gap : 500)); // leaves Vembit room for Haul and the bots while history comes in
      }
    }
    const done = bars.filter((b) => b.t + DAY <= now), today = bars.find((b) => b.t + DAY > now && b.t <= now) || null;
    try { if (o.store && done.length) o.store.set(k, pack(done)); } catch (e) { /* a full store only means fetching again next time */ }
    return { bars: done, today };
  }

  async function live(call, coins) {
    const p = await one(() => call("get_ticker", { symbols: coins.map(symbol).join(",") }));
    const out = {};
    for (const x of (p && p.tickers) || []) { const c = idOf(x.symbol); if (Number.isFinite(+x.price) && +x.price > 0) out[c] = { price: +x.price, at: +x.at || Date.now() }; }
    return out;
  }

  // Every market Vembit lists, in one call: [{symbol, price, change24h, high24h, low24h}].
  async function all(call) { const p = await one(() => call("get_ticker", {})); return (p && Array.isArray(p.tickers)) ? p.tickers : []; }
  // A market's last n daily candles in one call, for markets outside the twelve coins.
  async function recent(call, sym, n) { const p = await one(() => call("get_candles", { symbol: sym, interval: "1d", limit: Math.min(500, n || 300) })); return clean(p && p.candles); }

  // The last `pages` × 500 candles of one market at a shorter interval (1m to 1h), for the Heavy hitter's test. Paged back one call at a
  // time with a pause between, like the daily history.
  async function intraday(call, sym, interval, pages, o) {
    o = o || {}; let bars = [], end = null;
    for (let i = 0; i < Math.max(1, Math.min(4, pages || 1)); i++) {
      const p = await one(() => call("get_candles", Object.assign({ symbol: sym, interval, limit: PAGE }, end ? { end } : {})));
      const got = clean(p && p.candles); if (!got.length || (end && got[0].t >= end)) break;
      bars = merge(bars, got); end = got[0].t; if (o.onStep) o.onStep(bars.length);
      await new Promise((r) => setTimeout(r, o.gap != null ? o.gap : 500));
    }
    return bars;
  }
  // Every market Vembit trades, with its name, kind, whether it's open and its most leverage. One call, kept for ten minutes.
  let mk = null;
  async function markets(call) {
    if (mk && Date.now() - mk.at < 6e5) return mk.list;
    const p = await one(() => call("list_markets", {}));
    const list = ((p && p.markets) || []).filter((m) => m && m.symbol).map((m) => ({ id: idOf(m.symbol), symbol: String(m.symbol), name: String(m.name || m.symbol).slice(0, 40), cls: String(m.class || ""), open: m.open !== false, maxLev: Math.max(1, Math.min(1000, +m.maxLeverage || 1)), minMargin: +m.minMargin || 1 }));
    mk = { at: Date.now(), list }; return list;
  }
  const Prices = { markets, idOf, intraday, all, recent, COINS, symbol, daily, live, merge, pack, unpack, DAY, FIRST };
  if (typeof module === "object" && module.exports) module.exports = Prices; else root.Prices = Prices;
})(typeof self !== "undefined" ? self : this);
