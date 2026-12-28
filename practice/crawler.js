/* Crash Test: the crawler. One call to Vembit's ticker returns every market it lists (coins, gold, silver, indices, currencies),
   so the crawler asks once every 30 seconds and keeps the last 20 minutes of readings. From them it finds where prices are moving:
   the change over 1, 5 and 15 minutes, the day's change, and prices at the day's high or low. Pure functions on plain data. */
(function (root) {
  "use strict";
  const KEEP = 20 * 60000;
  const FX = ["USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD", "SEK", "NOK", "DKK", "SGD", "HKD", "MXN", "ZAR", "TRY", "PLN", "CNH"];
  function kind(s) {
    s = String(s || "").toUpperCase();
    if (/^(XAU|XAG|XPT|XPD|GOLD|SILVER|COPPER|XCU)/.test(s)) return "metal";
    if (/(OIL|BRENT|WTI|NGAS|NATGAS|GAS)/.test(s)) return "energy";
    if (/^(NAS|SPX|US\d|GER|DE\d|UK\d|JPN|JP\d|HK\d|AUS|FRA|EU\d|ESP|ITA|CHN|IND|DJ|DOW|RUS)\w*\d/.test(s) || /\d{2,4}$/.test(s)) return "index";
    if (s.length === 6 && FX.includes(s.slice(0, 3)) && FX.includes(s.slice(3))) return "fx";
    return "crypto";
  }
  const KINDS = { crypto: "Crypto", metal: "Metals", energy: "Energy", index: "Indices", fx: "Currencies" };
  const name = (s) => { const u = String(s || "").toUpperCase(); return kind(u) === "fx" ? u : u.replace(/USD$/, "") || u; };

  const fresh = () => ({ snaps: {}, at: 0, info: {} });
  // Adds one ticker reading for every market. tickers: [{symbol, price, change24h, high24h, low24h}].
  function add(st, tickers, now) {
    for (const t of tickers || []) {
      const s = String(t.symbol || ""), p = +t.price; if (!s || !(p > 0)) continue;
      const l = (st.snaps[s] = st.snaps[s] || []); if (!l.length || now - l[l.length - 1].t >= 5000) l.push({ t: now, p });
      while (l.length && l[0].t < now - KEEP) l.shift();
      st.info[s] = { ch24: Number.isFinite(+t.change24h) ? +t.change24h / 100 : null, hi: +t.high24h || null, lo: +t.low24h || null, p };
    }
    st.at = now; return st;
  }
  // The change over the last `ms`, from the reading closest to that long ago, or null if there isn't one old enough.
  function since(l, ms, now) {
    if (!l || l.length < 2) return null; const want = now - ms; let a = null;
    for (const x of l) { if (x.t <= want + 15000) a = x; else break; }
    if (!a || now - a.t < ms * 0.6) return null;
    return l[l.length - 1].p / a.p - 1;
  }
  /* Every market, with what it's doing. score puts the fastest movers first: the last 5 minutes count most, then 15 minutes,
     then the day. top: at or within 0.1% of the day's high; bottom: the same at the low. */
  function movers(st, now) {
    return Object.keys(st.snaps).map((s) => {
      const l = st.snaps[s], i = st.info[s] || {}, p = l[l.length - 1].p, m1 = since(l, 60000, now), m5 = since(l, 300000, now), m15 = since(l, 900000, now);
      const top = i.hi ? p >= i.hi * 0.999 : false, bottom = i.lo ? p <= i.lo * 1.001 : false;
      const score = Math.abs(m5 || 0) * 400 + Math.abs(m15 || 0) * 150 + Math.abs(i.ch24 || 0) * 30 + (top || bottom ? 1 : 0);
      return { symbol: s, name: name(s), kind: kind(s), price: p, m1, m5, m15, ch24: i.ch24, top, bottom, score };
    }).sort((a, b) => b.score - a.score);
  }
  // Moves worth a line in the log: 0.5% or more in 5 minutes, or a new day's high or low. Each market at most once in 10 minutes.
  function alerts(list, said, now) {
    const out = [];
    for (const m of list) {
      const big = m.m5 !== null && Math.abs(m.m5) >= 0.005, edge = m.top || m.bottom;
      if (!big && !edge) continue;
      const k = m.symbol + (big ? (m.m5 > 0 ? "+" : "-") : m.top ? "^" : "v"); if (k in said && now - said[k] < 600000) continue;
      said[k] = now; out.push(Object.assign({ why: big ? `${m.m5 > 0 ? "+" : "−"}${Math.abs(m.m5 * 100).toFixed(2)}% IN 5 MIN` : m.top ? "AT THE DAY'S HIGH" : "AT THE DAY'S LOW" }, m));
    }
    return out;
  }

  const Crawl = { kind, KINDS, name, fresh, add, since, movers, alerts };
  if (typeof module === "object" && module.exports) module.exports = Crawl; else root.Crawl = Crawl;
})(typeof self !== "undefined" ? self : this);
