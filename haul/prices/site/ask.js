/*
 * What the tiles ask Binance for: candles, the order book, which coins moved, and which ones jumped. It's Binance's open data, straight to this phone.
 *
 * A tile says what it's showing four times a second. While it keeps saying so, this keeps that up to date. When the tile is
 * off the screen it says nothing, so nothing is asked for. It asks, and never sends anything about you.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const F = inNode ? require("./feed.js") : root.Feed, M = inNode ? require("./sums.js") : root.Sums, J = inNode ? require("./jumps.js") : root.Jumps;
  const REST = "https://data-api.binance.vision/api/v3/", STEP = M.STEP;
  const FIRST = 150, MANY = 4, LOOK = 2500, KEEP = 80; // bars to start with, questions at once, how long a look lasts, things remembered
  const SETTLE = 2500, WATCH = 30000; // how long after a quarter-hour its bar is final, and how often a jump that's still on is looked at

  // get: fetch. now: a good clock. changed(): something new came in.
  function start({ get, now, changed }) {
    const things = new Map(); let busy = 0, quiet = 0, coins = null, checked = false;

    async function call(path) {
      const r = await get(REST + path);
      if (r.status === 429 || r.status === 418) { quiet = now() + 1000 * Math.min(3600, +r.headers.get("retry-after") || 60); throw new Error("Binance said slow down"); }
      if (!r.ok) throw new Error(`Binance answered ${r.status}`);
      return r.json();
    }
    // One thing worth asking about. state: asking (nothing yet), ok, old (it had an answer, and can't get a newer one), lost (never had one),
    // own (Binance doesn't have it, so it's built from live prices), none (Binance doesn't have it, and nothing else does).
    function look(key, make) {
      let x = things.get(key);
      if (!x) {
        x = Object.assign({ used: 0, due: 0, tries: 0, at: 0, asking: false, state: "asking" }, make());
        if (things.size >= KEEP) things.delete([...things].reduce((a, b) => (b[1].used < a[1].used ? b : a))[0]);
        things.set(key, x);
      }
      x.used = now(); return x;
    }
    async function send(x) {
      x.asking = true; busy++;
      try { await x.run(x); x.state = "ok"; x.tries = 0; x.at = now(); x.due = x.next(); }
      catch (e) { x.state = x.at ? "old" : "lost"; x.due = Math.max(quiet, now() + Math.min(60000, 2000 * 2 ** x.tries++)); }
      x.asking = false; busy--; changed();
    }

    const at = (s) => { const p = F.pair(s); return p && p.binance ? p : null; }, open = (step) => Math.floor(now() / step) * step;
    const inUse = (kind) => [...things.values()].filter((x) => x.kind === kind && x.used > now() - LOOK).length;
    return {
      // One market's bars at one length: { L, state }.
      bars: (s, tf) => look(`${s} ${tf}`, () => {
        const p = at(s), step = STEP[tf]; if (!p) return { L: [], state: "own" };
        return { L: [], had: 0, next: () => open(step) + step + 1500, run: async (x) => { const o = open(step), n = x.had ? Math.min(FIRST, Math.round((o - x.had) / step) + 2) : FIRST, rows = await call(`klines?symbol=${p.binance}&interval=${tf}&limit=${n}`); x.L = M.join(x.L, M.candles(rows, p.x), o); x.had = o; } };
      }),
      // A live price, for every length of bar that's kept of that market.
      price(s, p, when) { for (const tf in STEP) { const x = things.get(`${s} ${tf}`); if (x) M.live(x.L, STEP[tf], when, p); } },
      // The orders waiting: { bids, asks, at, state }. short: the last answer didn't reach far enough.
      depth(s, short) {
        const x = look(`${s} book`, () => {
          const p = at(s), size = (l) => l.map(([q, n]) => [q * p.x, n / p.x]); if (!p) return { bids: [], asks: [], state: "none" };
          return { kind: "book", bids: [], asks: [], n: 100, got: 0, next() { return now() + 1000 * Math.max(1, this.got / 200, inUse("book")); }, run: async (y) => { const n = y.n, d = await call(`depth?symbol=${p.binance}&limit=${n}`); y.bids = size(d.bids); y.asks = size(d.asks); y.got = n; } };
        });
        if (short && x.got === x.n && x.n < 1000) { x.n = x.n === 100 ? 500 : 1000; x.due = 0; }
        return x;
      },
      // Every coin that's on both, by how far it moved: { list, state }.
      movers: (win) => look(`moved ${win}`, () => ({
        list: [], next: () => now() + 30000,
        run: async (x) => {
          if (!coins) coins = new Map(F.Names.coin.map(([s]) => [s, at(s)]).filter((c) => c[1]).map(([s, p]) => [p.binance, { s, x: p.x }]));
          if (x.tries && !checked) { const on = new Set((await call("ticker/price")).map((r) => r.symbol)); checked = true; for (const c of [...coins.keys()]) if (!on.has(c)) coins.delete(c); } // one coin it's dropped spoils the whole question
          const all = [...coins.keys()], ask = []; for (let i = 0; i < all.length; i += 100) ask.push(call(`ticker?windowSize=${win}&type=MINI&symbols=${encodeURIComponent(JSON.stringify(all.slice(i, i + 100)))}`));
          x.list = M.movers((await Promise.all(ask)).flat(), coins);
        },
      })),
      // The last few days of every coin Haul's team trades, in quarter-hours, and the jumps in them: { n, of, coins, found, state }. n: how many are read so far.
      jumps: () => look("jumps", () => {
        const on = (x) => (x.found ? x.found.list.filter((j) => J.fate(j, x.coins.get(j.s)).open).map((j) => j.s) : []);
        return {
          coins: new Map(), n: 0, of: J.ALL.length, found: null,
          next() { return Math.min((this.L + 2) * J.Q + SETTLE, on(this).length ? now() + WATCH : Infinity); },
          async run(x) {
            const L = Math.floor((now() - SETTLE) / J.Q) - 1, late = J.ALL.filter((s) => !x.coins.has(s) || J.end(x.coins.get(s)) < L), need = [...new Set(late.concat(on(x)))]; let i = 0, good = 0, bad = 0; x.n = J.ALL.length - late.length;
            const one = async () => {
              while (i < need.length) {
                const s = need[i++], p = at(s), had = x.coins.get(s), c = had && L - J.end(had) < J.FIRST - 2 ? had : null;
                try { const got = J.join(c, J.rows(await call(`klines?symbol=${p.binance}&interval=15m&limit=${c ? L - J.end(c) + 2 : J.FIRST}`), p.x), L); if (got) x.coins.set(s, got); good++; x.n++; changed(); } catch (e) { bad++; if (now() < quiet || (bad > 5 && bad > good)) { i = need.length; throw e; } }
              }
            };
            await Promise.all(Array.from({ length: MANY }, one)); x.L = L; if (late.length) x.found = J.find(x.coins, L);
          },
        };
      }),
      step() { const t = now(); if (t < quiet) return; for (const x of things.values()) { if (busy >= MANY) return; if (x.run && !x.asking && x.used > t - LOOK && t >= x.due) send(x); } },
      stale() { for (const x of things.values()) x.due = 0; },
      hush: () => (quiet > now() ? quiet : 0), // when it can ask again, if Binance told it to wait
    };
  }

  const Ask = { STEP, start };
  if (inNode) module.exports = Ask;
  else root.Ask = Ask;
})(typeof self !== "undefined" ? self : this);
