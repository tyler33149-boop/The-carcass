/*
 * The live feed behind live.html: Binance's public prices and order book, streamed as they happen.
 *
 * Public market data only. There is no key and no account here, and nothing that could place an order.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const L = inNode ? require("./ladder.js") : root.Ladder;
  const READ = "https://data-api.binance.vision/api/v3/", STREAM = "wss://data-stream.binance.vision/stream?streams=";
  const MARKETS = L.MARKETS.filter((m) => m.book);
  const LEVELS = 1000; // a side in one full read of the book: several times what the ladder shows
  const SILENT = 8000, FRESH = 2000; // a working line says something every second
  const wait = (n) => Math.min(15000, 500 * 2 ** n);

  // ---------------------------------------------------------------- the order book
  // One side is a list of [price, size], best price first. dir: 1 for sellers, -1 for buyers.
  function put(list, dir, price, size) {
    let i = 0, end = list.length;
    while (i < end) { const mid = (i + end) >> 1; if (dir * (list[mid][0] - price) < 0) i = mid + 1; else end = mid; }
    const there = i < list.length && list[i][0] === price;
    if (size > 0) list.splice(i, there ? 1 : 0, [price, size]); else if (there) list.splice(i, 1);
  }

  // The book is kept the way Binance describes: one full read, then every change in turn. The changes are
  // numbered, so a missed one shows, and the book is then thrown away until the next full read.
  function keeper() {
    let book = null, id = 0, edge = null, start = 0, held = [];
    const room = () => Math.min(book.bids[0][0] - edge[0], edge[1] - book.asks[0][0]); // how far the known part reaches past the price
    function apply(e) {
      for (const [p, q] of e.b) if (+p >= edge[0]) put(book.bids, -1, +p, +q);
      for (const [p, q] of e.a) if (+p <= edge[1]) put(book.asks, 1, +p, +q);
      id = e.u;
      if (!book.bids.length || !book.asks.length || book.bids[0][0] >= book.asks[0][0]) book = null;
    }
    return {
      book: () => book,
      change(e) {
        if (held.length && e.U !== held[held.length - 1].u + 1) held = [];
        held.push(e); if (held.length > 100) held.shift(); // ten seconds, for a full read to join up with
        if (!book || e.u <= id) return;
        if (e.U > id + 1) book = null; else apply(e);
      },
      // b: a full read, as L.readBook gives it. False if it doesn't join up with the changes held.
      full(b) {
        if (!held.length || held[0].U > b.id + 1) return false;
        book = { bids: b.bids, asks: b.asks }; id = b.id; edge = [b.bids[b.bids.length - 1][0], b.asks[b.asks.length - 1][0]];
        for (const e of held) if (book && e.u > id) apply(e);
        if (book) start = room();
        return !!book;
      },
      // Has the price used up most of the known part?
      thin: () => !!book && room() < Math.min(start / 2, 0.002 * book.bids[0][0]),
    };
  }

  // ---------------------------------------------------------------- the connection
  async function get(url) {
    const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.text();
  }

  // push: where every change goes (Trade.push). It carries on until rest() is called, and comes back with wake().
  function feed({ push, connect = (url) => new WebSocket(url), read = get }) {
    const last = {}; // the newest of each market: { price, change, at }
    let sym = null, line = null, resting = false, worked = false, tries = 0, timer = 0, said = "";

    const say = (text) => { if (text !== said) push({ symbol: sym, line: (said = text) }); };
    function stop() { clearTimeout(timer); const old = line; line = null; if (old) old.ws.close(); }
    function open() {
      stop();
      if (resting || !sym) return;
      const names = MARKETS.map((m) => m.book.toLowerCase() + "@miniTicker").concat(L.market(sym).book.toLowerCase() + "@depth@100ms");
      const me = line = { ws: connect(STREAM + names.join("/")), keep: keeper(), heard: Date.now(), busy: false, fails: 0, next: 0 };
      me.ws.onmessage = (m) => { if (me === line) hear(me, m.data); };
      me.ws.onclose = () => { if (me === line) lost(); };
    }
    function lost() {
      stop(); tries += 1;
      say(worked ? "The live feed dropped. Getting it back…" : tries > 1 ? "The live feed can't be reached from this network. Trying again…" : "");
      timer = setTimeout(open, wait(tries - 1));
    }
    setInterval(() => { if (line && Date.now() - line.heard > SILENT) lost(); }, 1000);

    function hear(me, text) {
      let d; try { d = JSON.parse(text).data; } catch (e) { return; }
      const m = d && MARKETS.find((x) => x.book === d.s), mine = !!m && m.symbol === sym, now = Date.now();
      if (!m) return;
      me.heard = now; worked = true; tries = 0; say("");
      if (d.e === "24hrMiniTicker" && +d.c > 0) {
        const change = (d.c / d.o - 1) * 100;
        if (mine && me.keep.book()) last[sym].change = change; // the middle of the book is a steadier price than the last trade
        else push(Object.assign({ symbol: m.symbol }, (last[m.symbol] = { price: +d.c, change, at: now })));
      } else if (d.e === "depthUpdate" && mine) {
        me.keep.change(d);
        const book = me.keep.book();
        if (book) {
          last[sym] = { price: (book.bids[0][0] + book.asks[0][0]) / 2, change: (last[sym] || {}).change, at: now };
          push({ symbol: sym, price: last[sym].price, change: last[sym].change, book: { bids: book.bids.slice(), asks: book.asks.slice() } }); // a copy: this one keeps changing
        }
        if (!book || me.keep.thin()) whole(me);
      }
    }
    async function whole(me) { // one full read of the book
      if (me.busy || Date.now() < me.next) return;
      me.busy = true;
      let ok = false;
      try { const b = L.readBook({ results: [{ text: await read(`${READ}depth?symbol=${L.market(sym).book}&limit=${LEVELS}`) }] }); ok = !!b && me.keep.full(b); } catch (e) { /* asked for again below */ }
      me.busy = false; me.fails = ok ? 0 : me.fails + 1; me.next = Date.now() + wait(me.fails);
    }

    // What the Trade tab asks Vembit for inside Claude, answered from the feed instead.
    async function call(tool, input) {
      if (tool === "get_candles") {
        const list = JSON.parse(await read(`${READ}klines?symbol=${L.market(input.symbol).book}&interval=${input.interval}&limit=${input.limit}`));
        return { candles: list.map(([t, o, h, l, c, v]) => ({ t, o: +o, h: +h, l: +l, c: +c, v: +v })) };
      }
      const want = input.symbols.split(",").map(L.market), now = Date.now();
      if (want.every((m) => last[m.symbol] && now - last[m.symbol].at < FRESH)) return { tickers: want.map((m) => ({ symbol: m.symbol, price: last[m.symbol].price, change24h: last[m.symbol].change })) };
      const list = JSON.parse(await read(`${READ}ticker/24hr?type=MINI&symbols=${encodeURIComponent(JSON.stringify(want.map((m) => m.book)))}`));
      return { tickers: list.map((x) => ({ symbol: MARKETS.find((m) => m.book === x.symbol).symbol, price: +x.lastPrice, change24h: (x.lastPrice / x.openPrice - 1) * 100 })) };
    }

    return {
      call,
      watch(symbol) { sym = symbol; open(); },
      rest() { resting = true; stop(); },
      wake() { resting = false; if (!line || Date.now() - line.heard > FRESH) { tries = 0; open(); } },
    };
  }

  // ---------------------------------------------------------------- paper trades, kept in this browser
  // Answers the few calls Trade.openStore() makes of the Trading Desk's database. Every save starts from what is
  // there now, so two tabs never undo each other's trades.
  function store(box) {
    if (!box) return null;
    const KEY = "paper", told = [], tell = () => told.forEach((f) => f()), follow = (f) => { told.push(f); f(); };
    const all = () => { try { return JSON.parse(box.getItem(KEY)) || {}; } catch (e) { return {}; } };
    const snap = (v) => ({ exists: v !== undefined, data: () => v, metadata: { fromCache: false } });
    if (root.addEventListener) root.addEventListener("storage", tell); // another tab saved something
    return {
      collection(name) {
        const q = { orderBy: () => q, limit: () => q, onSnapshot: (cb) => follow(() => cb({ docs: Object.entries(all()).filter(([k]) => k.startsWith(name + "/")).map(([, v]) => snap(v)), metadata: { fromCache: false } })) };
        return q;
      },
      doc: (path) => ({
        onSnapshot: (cb) => follow(() => cb(snap(all()[path]))),
        async set(v) { box.setItem(KEY, JSON.stringify(Object.assign(all(), { [path]: v }))); tell(); },
      }),
    };
  }

  const Live = { keeper, feed, store };
  if (inNode) module.exports = Live;
  else root.Live = Live;
})(typeof self !== "undefined" ? self : this);
