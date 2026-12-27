/*
 * What the price window knows, away from the page: how to read each price source, how late a price is, what the last
 * few minutes looked like, and how far a price has to move before a trade makes a cent.
 *
 * Prices only. There is no key, no account and no order anywhere in here.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const Names = inNode ? require("./names.js") : root.Names;
  const FEE = 0.0004; // Vembit's fee to get in and out of a coin, as a share of the full size: 0.02% each way
  const LONG = 5 * 60000; // the longest view

  // ---------------------------------------------------------------- markets
  const known = new Map(); // symbol -> [name, kind]
  for (const kind of Object.keys(Names)) for (const [s, n] of Names[kind]) known.set(s, [n, kind]);
  const short = (s) => (/^(.{2,})USD$/.test(s) && (coin(s) || !known.has(s)) ? s.slice(0, -3) : s);
  const name = (s) => (known.has(s) ? known.get(s)[0] : short(s));
  const coin = (s) => (known.has(s) ? known.get(s)[1] === "coin" : false);
  // Vembit sells these and Binance doesn't. Checked on December 26, 2026.
  const ALONE = "PONS XMR ZETA VVV LIT FARTCOIN USELESS GRASS KAS STABLE PNUT SPX CC AZTEC GRIFFAIN STBL BSV POPCAT MOODENG SKR MELANIA ZORA MERL BRETT GOAT".split(" ").map((s) => s + "USD");
  // The same coin on the exchanges. Vembit sells a few by the thousand.
  function pair(s) {
    if (!coin(s)) return null;
    const big = /^1000(?=[A-Z])/.test(s), c = s.slice(big ? 4 : 0, -3);
    return { binance: ALONE.includes(s) ? null : c + "USDT", coinbase: c + "-USD", x: big ? 1000 : 1 };
  }

  // ---------------------------------------------------------------- what each source's messages say
  const json = (text) => { try { return JSON.parse(text); } catch (e) { return null; } };
  const good = (p, at) => p > 0 && isFinite(p) && at > 0 && isFinite(at);
  const read = {
    // {"q":{"BTCUSD":[price, change in 24 hours, when, ...]}}: only the markets that changed
    vembit(text) {
      const d = json(text), q = d && typeof d === "object" && d.q, out = [];
      if (q) for (const s of Object.keys(q)) { const v = q[s]; if (Array.isArray(v) && good(v[0], v[2])) out.push({ s, p: v[0], ch: +v[1] || 0, at: v[2] }); }
      return out;
    },
    binance(text) {
      const m = json(text), d = m && m.data;
      if (!d) return null;
      return d.e === "aggTrade" && good(+d.p, +d.T) ? { s: d.s, p: +d.p, at: +d.T, usd: d.p * (d.q || 0), buy: !d.m } : null; // m: the buyer was the one waiting, so somebody sold into it
    },
    coinbase(text) {
      const d = json(text);
      if (!d) return null;
      if (d.type === "heartbeat") return { beat: true };
      if (d.type === "error") return { none: true };
      if (d.type !== "match" && d.type !== "last_match") return null;
      const x = { s: d.product_id, p: +d.price, at: Date.parse(d.time) };
      return good(x.p, x.at) ? (d.type === "last_match" ? Object.assign(x, { old: true }) : x) : null; // the last trade before you connected may be minutes old
    },
  };

  // ---------------------------------------------------------------- the clock
  // A phone's clock can be seconds out. Each reading asks a good clock the time; the answer was right about halfway there and back.
  function clock() {
    const seen = [];
    const best = () => seen.reduce((a, b) => (!a || b.trip < a.trip ? b : a), null);
    return {
      add(sent, said, back) { seen.push({ trip: back - sent, off: said - (sent + back) / 2 }); if (seen.length > 5) seen.shift(); },
      off: () => (seen.length ? best().off : null),
      give: () => (seen.length ? best().trip / 2 : null), // the most it can be out by
      late(at, now) { return seen.length ? Math.max(0, Math.round(now + best().off - at)) : null; },
    };
  }

  // ---------------------------------------------------------------- the last few minutes of one price
  // Only changes are kept. A price stands until the next one, so what was standing at the start of a stretch counts too.
  // A null is a gap: nobody was listening from then until the next price.
  function track() {
    let T = [], P = [], now = null, start = 0;
    const at = (when) => { let i = 0, j = T.length; while (i < j) { const m = (i + j) >> 1; if (T[m] <= when) i = m + 1; else j = m; } return i; }; // how many came at or before then
    return {
      add(p, when) {
        const n = T.length, at0 = n ? Math.max(when, T[n - 1]) : when, old = n ? P[n - 1] : null;
        if (p === old) return 0;
        T.push(at0); P.push(p); now = { p, at: at0, was: now && now.p !== p ? now.p : now && now.was };
        if (old === null) { start = at0; return 0; }
        if (n > 512 && T[0] < when - LONG - 25000) { const k = Math.max(0, at(when - LONG - 5000) - 1); T = T.slice(k); P = P.slice(k); }
        return p > old ? 1 : -1;
      },
      cut(when) { const n = T.length; if (n && P[n - 1] !== null) { T.push(Math.max(when, T[n - 1])); P.push(null); } },
      last: () => now,
      list(from, to) { const out = []; for (let i = Math.max(0, at(from) - 1), end = at(to); i < end; i++) out.push([T[i], P[i]]); return out; },
      range(from, to) {
        const end = at(to);
        let i = Math.max(0, at(from) - 1);
        for (let j = end - 1; j >= i; j--) if (P[j] === null) { i = j + 1; break; } // only what came after the last gap
        if (i >= end) return null;
        let hi = P[i], lo = P[i];
        const since = Math.max(from, T[i]);
        for (; i < end; i++) { if (P[i] > hi) hi = P[i]; if (P[i] < lo) lo = P[i]; }
        return { hi, lo, from: since };
      },
      rate(now) { if (!T.length) return 0; const from = Math.max(now - 10000, start), n = T.length - at(from), s = (now - from) / 1000; return s > 0 ? n / s : 0; },
    };
  }

  // ---------------------------------------------------------------- the fee
  const fee = (p) => p * FEE;
  // How far the price has to go before a trade has paid for itself: the fee on a coin, or the whole gap where Haul has seen it. half: half of that gap.
  const toll = (s, p, half) => (half > 0 ? 2 * half : coin(s) ? fee(p) : 0);
  // One formatter for each number of decimals, kept, because making a new one for every price is slow.
  const nf = [], num = (x, d) => (nf[d] = nf[d] || new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })).format(x), money = (x) => "$" + num(x, 2);
  // What the last stretch was worth. r is track().range(). The most any trade could have made is from its lowest to its highest price.
  function room(s, p, r, now, half) {
    if (!r || !(p > 0)) return "";
    const say = (x) => (p >= 100 ? money(x) : ((x / p) * 100).toFixed(3) + "%"), by = toll(s, p, half), f = say(by), its = half > 0 ? "gap" : "fee", long = now - r.from, sec = Math.floor(long / 1000);
    const ours = by ? null : "Vembit charges for this one in the gap between its buy and sell prices, which this stream doesn't show.";
    if (sec < 5) return `Watching the price. ${ours || `Vembit's ${its} takes ${f} of any trade's move.`}`;
    const min = Math.round(long / 60000), when = sec < 59 ? `${sec} seconds` : min < 2 ? "minute" : `${min} minutes`, moved = r.hi - r.lo;
    if (ours) return `It moved ${say(moved)} in the last ${when}. ${ours}`;
    if (moved <= by) return `It moved ${say(moved)} in the last ${when}. Vembit's ${its} takes ${f}, so no trade inside that ${when === "minute" ? "minute" : "time"} could have made money.`;
    return `It moved ${say(moved)} in the last ${when}, lowest to highest. Vembit's ${its} takes the first ${f} of any trade.`;
  }

  // ---------------------------------------------------------------- how it's written
  const places = (p) => Math.min(12, Math.max(2, 4 - Math.floor(Math.log10(p))));
  const px = (p, d = places(p)) => num(p, d);
  // The part of a price that stayed the same, and the part that changed.
  function split(a, b) { if (a.length !== b.length) return ["", b]; let i = 0; while (i < b.length && a[i] === b[i]) i++; return [b.slice(0, i), b.slice(i)]; }
  // The gap between marks: the smallest round number that fits no more than n of them in a span.
  function step(span, n) { if (!(span > 0)) return 0; const raw = span / n, ten = 10 ** Math.floor(Math.log10(raw)), x = raw / ten - 1e-9; return +((x <= 1 ? 1 : x <= 2 ? 2 : x <= 5 ? 5 : 10) * ten).toPrecision(1); }

  // ---------------------------------------------------------------- a connection that looks after itself
  // dial(on): start a call and return how to hang up. It passes on.data(text) and on.drop().
  // data(text): true if that was worth hearing, "none" if this market isn't there at all.
  // say(state, heard): calling, live, lost (being called again), none (not there), off (you're not looking), and when it last spoke.
  // quiet: how long a line that's been talking can say nothing before it counts as dropped. A slow phone gets ten seconds to connect.
  function link({ dial, data, say, quiet = 8000 }) {
    let hang = null, line = 0, heard = 0, tries = 0, again = 0, watch = 0, awake = false, gone = false, talking = false, said = "";
    const tell = (s) => { if (s !== said) say((said = s), heard); };
    const stop = () => { clearTimeout(again); again = 0; line += 1; const h = hang; hang = null; if (h) h(); };
    function call() {
      stop();
      const me = line, mine = (f) => (x) => { if (me === line) f(x); };
      heard = Date.now(); talking = false;
      hang = dial({
        data: mine((text) => {
          const ok = data(text);
          if (ok === "none") { gone = true; stop(); tell("none"); } else if (ok) { heard = Date.now(); talking = true; tries = 0; tell("live"); }
        }),
        drop: mine(lost),
      });
    }
    function lost() { stop(); tell("lost"); again = setTimeout(call, Math.min(15000, 500 * 2 ** tries++)); }
    return {
      wake() { if (awake || gone) return; awake = true; tries = 0; watch = setInterval(() => { if (hang && Date.now() - heard > (talking ? quiet : 10000)) lost(); }, 500); tell("calling"); call(); },
      rest() { if (!awake) return; awake = false; clearInterval(watch); stop(); if (!gone) tell("off"); },
    };
  }

  const Feed = { FEE, LONG, ALONE, Names, short, name, coin, pair, read, clock, track, fee, toll, room, places, px, split, step, link };
  if (inNode) module.exports = Feed;
  else root.Feed = Feed;
})(typeof self !== "undefined" ? self : this);
