/*
 * What Haul, the Trading Desk and the real-time price window hand each other, in a link. All three have this same file: change haul/link.js,
 * then copy it over haul/prices/site/link.js and trading/link.js. A test fails until they match.
 *
 * It all goes after the # of an address, which a browser keeps to itself and never sends to a site.
 *   Haul to the window:  BTCUSD~1~r~250.5~248.1~mjfx2p8g~Haul's id~then one piece for each known gap and each open trade
 *   The Desk to the window:  the same with d where Haul has r or p, and no balance
 *   The window to Haul:  fill-btcusd-long-20-10-46843d5 (market, way, % of the balance, leverage, stop), or coin-btcusd. The Desk takes
 *   these too, and hands them on to the Haul inside it.
 * Anyone can make a link up, so every piece is checked on the way in, and one that isn't right is left out.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const TRADES = 40, GAPS = 40, SYM = /^[A-Z0-9]{2,20}$/, ID = /^[A-Za-z0-9]{10,40}$/;
  const num = (x) => String(+(+x).toPrecision(10)).replace("+", ""), r6 = (x) => Math.round(x * 1e6) / 1e6;
  // A number as it was written above, if it's inside these limits. Otherwise NaN, which no check lets through.
  const got = (s, lo, hi) => { const v = /^\d+(\.\d+)?(e-?\d+)?$/.test(s) ? +s : NaN; return v >= lo && v <= hi ? v : NaN; };

  // ---------------------------------------------------------------- Haul to the window
  // d: { sym, at: when the account was read, real, bal: the whole balance, rest: what it is without the trades listed here, id: Haul's own,
  // gaps: { market: half of the gap, in its price }, trades }. Without `at` nobody has seen the account yet, so only the market goes.
  // A trade: { group: the same for the pieces of one idea, who: me, out (opened outside Haul) or a trader's name, sym, side, lev, stake,
  // entry, sl, tp, gone: where it's wiped out, if it has no stop, cost: what still comes off the price's move, as a share of its full size }
  // desk: it's from the Trading Desk. Every bot there has pretend money of its own, so no balance goes with it. Who: me, or the bot's name.
  // A trade says for itself if its money is real (real: true), and that's a capital in the link.
  const word = (who) => who.replace(/[^A-Za-z ]/g, "").trim().replace(/ +/g, "-") || "out";
  function pack(d) {
    if (!d.at) return d.sym;
    const list = d.trades.slice(0, TRADES), nos = new Map(), no = (g) => { if (!nos.has(g)) nos.set(g, nos.size); return nos.get(g); }, near = new Set([d.sym, ...list.map((t) => t.sym)]), gaps = Object.entries(d.gaps || {}).filter((x) => x[1] > 0).sort((a, b) => near.has(b[0]) - near.has(a[0])).slice(0, GAPS);
    return [d.sym, 1, d.desk ? "d" : d.real ? "r" : "p", num(d.desk ? 0 : d.bal), num(d.desk ? 0 : Math.max(0, d.rest)), Math.round(d.at).toString(36), d.id || 0]
      .concat(gaps.map(([s, half]) => `${s}_${num(half)}`), list.map((t) => [no(t.group), word(t.who), t.sym, d.desk && t.real ? (t.side > 0 ? "B" : "S") : t.side > 0 ? "b" : "s", num(t.lev), num(t.stake), num(t.entry), num(t.sl || 0), num(t.tp || 0), num(t.gone || 0), num(t.cost)].join("_"))).join("~");
  }
  // Hands back { sym }, or that with everything Haul or the Desk said, or null.
  function open(text) {
    let s = ""; try { s = decodeURIComponent(text || ""); } catch (e) { return null; }
    const [name, v, how, bal, rest, at, id, ...more] = s.split("~"), sym = name.toUpperCase(); if (!SYM.test(sym)) return null;
    const d = { sym, desk: how === "d", real: how === "r", bal: got(bal, 0, 1e12), rest: got(rest, 0, 1e12), at: /^[0-9a-z]{8}$/.test(at) ? parseInt(at, 36) : NaN, id: ID.test(id) ? id : "", gaps: {}, trades: [] };
    if (v !== "1" || !/^[rpd]$/.test(how) || !(d.bal >= 0) || !(d.rest >= 0) || !(d.at > 1.7e12)) return { sym };
    for (const x of more) {
      const p = x.split("_");
      if (p.length === 2 && SYM.test(p[0]) && got(p[1], 1e-12, 1e6) > 0 && Object.keys(d.gaps).length < GAPS) d.gaps[p[0]] = +p[1];
      const t = p.length === 11 && d.trades.length < TRADES && trade(p, how); if (t) d.trades.push(t);
    }
    return d;
  }
  function trade([g, who, sym, way, lev, stake, entry, sl, tp, gone, cost], how) {
    const t = { g: got(g, 0, 999), who: who.replace(/-/g, " "), sym, side: /b/i.test(way) ? 1 : -1, lev: got(lev, 0.001, 5000), stake: got(stake, 0.001, 1e12), entry: got(entry, 1e-12, 1e12), sl: got(sl, 0, 1e12), tp: got(tp, 0, 1e12), gone: got(gone, 0, 1e12), cost: got(cost, 0, 0.2), real: how === "r" || /[BS]/.test(way), floor: how === "p" }; // floor: a trade on Haul's play money can't lose more than went in
    const whole = Object.values(t).every((v) => v === v) && /^(?=.{2,30}$)[A-Za-z]+(-[A-Za-z]+)*$/.test(who) && SYM.test(sym) && (how === "d" ? /^[bsBS]$/ : /^[bs]$/).test(way);
    return whole && !(t.sl && t.tp && t.side * (t.tp - t.sl) <= 0) ? t : null;
  }

  // ---------------------------------------------------------------- the same sums in both apps
  const FEED = ["BTCUSD", "ETHUSD", "SOLUSD", "XRPUSD"]; // seen being charged the plain fee. Vembit can charge other coins more, through a gap between its prices
  // What a trade comes to if it closed at p, with everything Vembit takes off. It has to be what Haul says (Goal.worth in core.js). A play
  // trade that's run out of room is over, with all of what went in gone.
  function worth(t, p) { const v = t.stake * t.lev * (t.side * (p / t.entry - 1) - t.cost), out = t.floor && t.gone && t.side * (p - t.gone) <= 0; return r6(out ? -t.stake : t.floor ? Math.max(-t.stake, v) : v); }
  const even = (t) => t.entry * (1 + t.side * t.cost); // the price where it has paid for itself
  // What the price has got to, if anything: its stop, the price that wipes it out, or its target.
  const met = (t, p) => (t.sl && t.side * (p - t.sl) <= 0 ? "stop" : t.gone && t.side * (p - t.gone) <= 0 ? "gone" : t.tp && t.side * (p - t.tp) >= 0 ? "target" : "");

  // ---------------------------------------------------------------- the window to Haul
  const page = (id) => (ID.test(id || "") ? "https://claude.ai/artifact/" + id : ""); // only ever a page on claude.ai
  const plain = (x) => { const s = String(+(+x).toPrecision(8)); return (/e/.test(s) ? (+x).toFixed(18).replace(/0+$/, "") : s).replace(".", "d"); }; // no point: some apps read a name with one as a file
  const fill = (p) => `fill-${p.sym.toLowerCase()}-${p.side > 0 ? "long" : "short"}-${p.share}-${p.lev}${p.stop > 0 ? "-" + plain(p.stop) : ""}`, coin = (sym) => `coin-${sym.toLowerCase()}`;
  // Finds either one in an address or in pasted text. Hands back { sym, side, share, lev, stop }, { sym }, or null.
  function read(text) {
    const s = String(text || ""), m = /(?:^|[#\s])fill-([a-z0-9]{2,20})-(long|short)-(\d{1,3})-(\d{1,4})(?:-(\d{1,20}(?:d\d{1,20})?))?(?![\w-])/i.exec(s), c = /(?:^|#)coin-([a-z0-9]{2,20})$/i.exec(s.trim());
    if (!m) return c ? { sym: c[1].toUpperCase() } : null;
    const p = { sym: m[1].toUpperCase(), side: m[2].toLowerCase() === "long" ? 1 : -1, share: +m[3], lev: +m[4], stop: m[5] ? +m[5].toLowerCase().replace("d", ".") : 0 };
    return p.share >= 1 && p.share <= 100 && p.lev >= 1 && p.lev <= 1000 && !(m[5] && !(p.stop > 0)) ? p : null;
  }

  const Link = { FEED, MOST: TRADES, pack, open, worth, even, met, page, fill, coin, read };
  if (inNode) module.exports = Link;
  else root.Link = Link;
})(typeof self !== "undefined" ? self : this);
