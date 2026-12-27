/*
 * The sums behind the tiles: candles, averages, what to put in, buying against selling, and the order book.
 * Numbers in, numbers out. Nothing here asks for anything or touches the page.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const F = inNode ? require("./feed.js") : root.Feed;
  const STEP = { "1m": 6e4, "5m": 3e5, "15m": 9e5, "1h": 36e5 }, KEEP = 400; // bars kept of one market
  const LEAST = 2; // the smallest trade Vembit takes, in dollars

  // ---------------------------------------------------------------- candles
  // A bar is { t: when it starts, o, h, l, c }. x: Vembit sells a few coins by the thousand.
  function candles(rows, x) {
    if (!Array.isArray(rows)) return [];
    return rows.filter(Array.isArray).map((r) => ({ t: +r[0], o: r[1] * x, h: r[2] * x, l: r[3] * x, c: r[4] * x })).filter((b) => b.t > 0 && b.o > 0 && b.h > 0 && b.l > 0 && b.c > 0);
  }
  // One live price into the bar it belongs to, or the start of the next.
  function live(list, step, at, p) {
    const t = Math.floor(at / step) * step, b = list[list.length - 1];
    if (!b || t > b.t) { list.push({ t, o: p, h: p, l: p, c: p }); if (list.length > KEEP) list.splice(0, list.length - KEEP); } else if (t === b.t) { if (p > b.h) b.h = p; if (p < b.l) b.l = p; b.c = p; }
  }
  // Binance's finished bars are the right ones. The one still going may already have gone further here. open: when that one started.
  function join(list, fresh, open) {
    const by = new Map(list.map((b) => [b.t, b]));
    for (const b of fresh) { const had = by.get(b.t); by.set(b.t, had && b.t >= open ? { t: b.t, o: b.o, h: Math.max(b.h, had.h), l: Math.min(b.l, had.l), c: had.c } : b); }
    return [...by.values()].sort((a, b) => a.t - b.t).slice(-KEEP);
  }
  // An average that leans on the latest bars. Null until there are n of them.
  function average(list, n) {
    let v = 0;
    return list.map((b, i) => { if (i < n) { v += b.c / n; return i === n - 1 ? v : null; } v += (b.c - v) * (2 / (n + 1)); return v; });
  }
  function reach(list, from, step) {
    let hi = -Infinity, lo = Infinity;
    for (let i = list.length - 1; i >= 0 && list[i].t + step > from; i--) { if (list[i].h > hi) hi = list[i].h; if (list[i].l < lo) lo = list[i].l; }
    return hi < lo ? null : { hi, lo };
  }
  const often = (list, share) => list.filter((b) => (b.h - b.l) / b.l >= share).length; // bars that went at least that far, low to high

  // ---------------------------------------------------------------- what to put in
  // bal: what's in the account. share: how much of it, in %. side: 1 long, -1 short. risk: how much of what you put in you'd accept losing, in %.
  // rate: Vembit's fee, which only coins pay.
  // Distances (away, gone) are shares of the price. Vembit backs every trade with the whole balance, so without a stop that's what can go.
  function plan({ bal, share, lev, side, risk, p, rate = F.FEE }) {
    if (!(bal > 0 && p > 0)) return null;
    const stake = (bal * share) / 100, size = stake * lev, fee = size * rate, most = (stake * risk) / 100, away = (most - fee) / size, gone = (bal - fee / 2) / size;
    return { stake, size, fee, bite: fee / stake, small: stake < LEAST, even: p * (1 + side * rate), away: away > 0 ? away : 0, stop: away > 0 ? p * (1 - side * away) : null, lose: away > 0 ? most : null, gone: side > 0 && gone >= 1 ? Infinity : gone };
  }

  // ---------------------------------------------------------------- buying and selling
  // The last five minutes of trades. since() is when it started listening without a break.
  function flow() {
    const LONG = 3e5; let T = [], from = null;
    return {
      open(at) { if (from === null) from = at; }, shut() { from = null; }, since: () => from, size: () => T.length,
      add(at, usd, buy) { T.push({ at, usd, buy }); if (T.length > 1024 && T[0].at < at - LONG - 60000) T = T.filter((x) => x.at >= at - LONG); },
      sum(since) { let buy = 0, sell = 0, n = 0; for (let i = T.length - 1; i >= 0 && T[i].at >= since; i--) { n++; if (T[i].buy) buy += T[i].usd; else sell += T[i].usd; } return { buy, sell, n }; },
      top(since, n) { const l = []; for (let i = T.length - 1; i >= 0 && T[i].at >= since; i--) if (l.length < n || T[i].usd > l[l.length - 1].usd) { l.push(T[i]); l.sort((a, b) => b.usd - a.usd); if (l.length > n) l.pop(); } return l; },
    };
  }

  // ---------------------------------------------------------------- the order book
  // d: { bids, asks }, each a list of [price, how many], best first. n: rows on each side. toll(p): how far a trade has to go to pay for itself.
  // The rows are even steps, wide enough that together they reach past that, so you can see what it has to get through before it earns anything.
  function ladder(d, p, n, toll = F.fee) {
    const { asks, bids } = d; if (!(p > 0) || !asks.length || !bids.length) return null;
    const mid = (asks[0][0] + bids[0][0]) / 2, fee = toll(mid); let tick = Infinity;
    for (const l of [asks, bids]) for (let i = 1; i < l.length; i++) { const gap = Math.abs(l[i][0] - l[i - 1][0]); if (gap > mid * 1e-9 && gap < tick) tick = gap; }
    const step = Math.max(F.step(fee * 2.5, n), isFinite(tick) ? +tick.toPrecision(3) : 0), at = mid / step, up0 = Math.floor(at + 1e-7) + 1, dn0 = Math.ceil(at - 1e-7) - 1, E = 1e-6;
    const row = (k) => ({ p: +(k * step).toPrecision(12), usd: 0, fee: false }), A = Array.from({ length: n }, (_, i) => row(up0 + i)), B = Array.from({ length: n }, (_, i) => row(dn0 - i)); let up = 0, down = 0;
    for (const [q, many] of asks) { const i = Math.ceil(q / step - E) - up0, usd = q * many; if (i >= 0 && i < n) A[i].usd += usd; else if (i < 0) A[0].usd += usd; if (q <= mid + fee) up += usd; }
    for (const [q, many] of bids) { const i = dn0 - Math.floor(q / step + E), usd = q * many; if (i >= 0 && i < n) B[i].usd += usd; else if (i < 0) B[0].usd += usd; if (q >= mid - fee) down += usd; }
    const fa = Math.ceil((mid + fee) / step - E) - up0, fb = dn0 - Math.floor((mid - fee) / step + E); if (A[fa]) A[fa].fee = true; if (B[fb]) B[fb].fee = true;
    return { step, mid, asks: A, bids: B, up, down, short: asks[asks.length - 1][0] < A[n - 1].p || bids[bids.length - 1][0] > B[n - 1].p };
  }

  // ---------------------------------------------------------------- the words beside a trade's lines
  // lines: { y: where the line is, text, rank: the lower it is, the more it matters }. Words go above their line, or under it if there's no room.
  // A line that's out of sight has its words at the edge it's past, three at most. Where two would still touch, the one that matters less is left out.
  function words(lines, top, foot, tall = 17) {
    const out = [], free = (y) => y >= top + tall / 2 && y <= foot - tall / 2 && out.every((o) => Math.abs(o.y - y) >= tall), first = top + tall / 2, last = foot - tall / 2;
    for (const l of [...lines].sort((a, b) => a.rank - b.rank)) {
      const up = l.y < top, off = up || l.y > foot, spots = off ? [0, 1, 2].map((i) => (up ? first + i * tall : last - i * tall)) : [l.y - 10, l.y + 11], y = spots.find(free);
      if (y !== undefined) out.push(Object.assign({}, l, { y, off, text: off ? `${up ? "▲" : "▼"} ${l.text}` : l.text }));
    }
    return out;
  }

  // ---------------------------------------------------------------- movers
  // rows: Binance's figures. names: its symbol to { s: Vembit's, x }.
  function movers(rows, names) {
    if (!Array.isArray(rows)) return [];
    return rows.map((r) => { const m = names.get(r.symbol); return m && r.openPrice > 0 && r.lastPrice > 0 ? { s: m.s, p: r.lastPrice * m.x, ch: (r.lastPrice / r.openPrice - 1) * 100 } : null; }).filter(Boolean).sort((a, b) => b.ch - a.ch);
  }
  // $1.2M, $262K
  function brief(n) {
    for (const [of, u] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (n >= of * 0.9995) { const v = n / of; return `$${v < 9.95 ? v.toFixed(1) : Math.round(v)}${u}`; }
    return `$${Math.round(n)}`;
  }

  const Sums = { STEP, KEEP, LEAST, candles, live, join, average, reach, often, plan, flow, ladder, words, movers, brief };
  if (inNode) module.exports = Sums;
  else root.Sums = Sums;
})(typeof self !== "undefined" ? self : this);
