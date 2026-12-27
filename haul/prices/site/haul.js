/*
 * What Haul handed over: your balance, the trades that were open, and what each market costs to trade. It comes in the link that opens
 * this page (link.js), it's kept in this browser, and it goes nowhere else. The Trading Desk hands over what's open there the same way,
 * without a balance, and the page keeps that in a second one of these.
 *
 * From then on this page only has live prices to go by. It can tell when one has got to a trade's stop or target. It can't see a trade
 * you close yourself or a new one, so it says how old the news is. Nothing here can place or close anything.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const L = inNode ? require("./link.js") : root.Link;
  const AWAY = 90000; // no prices for longer than this, and a trade may have closed unseen
  const ENDS = { stop: "sl", gone: "gone", target: "tp" }, sum = (l, f) => l.reduce((a, x) => a + f(x), 0), size = (t) => t.stake * t.lev;

  // ---------------------------------------------------------------- one trade, in one piece or several
  // A finished piece counts for what it made where it finished, and the rest for what they'd make at p.
  const over = (t) => L.worth(t, t[ENDS[t.done.how]]), worth = (x, p) => sum(x.all, (t) => (t.done ? over(t) : L.worth(t, p)));
  const at = (x, end) => sum(x.all, (t) => (t.done ? over(t) : L.worth(t, t[end]))); // if every piece still open goes at its own stop (sl), wipe-out (gone) or target (tp)
  const even = (x) => x.entry * (1 + (x.side * sum(x.of, (t) => size(t) * t.cost)) / sum(x.of, size)); // where it has paid for itself
  function join(all) {
    const open = all.filter((t) => !t.done), of = open.length ? open : all, [t] = of;
    return { g: t.g, who: t.who, real: t.real, sym: t.sym, side: t.side, lev: t.lev, sl: t.sl, gone: t.gone, tps: [...new Set(open.map((y) => y.tp).filter(Boolean))].sort((a, b) => (a - b) * t.side), all, open, of, stake: sum(all, (y) => y.stake), entry: sum(of, (y) => size(y) * y.entry) / sum(of, size) };
  }

  // ---------------------------------------------------------------- keeping it
  // keep: { get() the text that was kept, set(text) }. now: this device's clock, the one Haul's times are from. known(s): is this market on the page?
  function start({ keep, now, known }) {
    let d = null, put = false, last = 0; // put: its tile has been on the grid. last: when there was last a price

    // Reads a link again from the start, so nothing that was lying around is ever trusted. when: it can't be news from later than that.
    // came: when a link last opened this page.
    function made(text, when, done, came) {
      const o = typeof text === "string" && text.length < 20000 ? L.open(text) : null; if (!o || !o.trades) return null;
      o.text = text; o.at = Math.min(o.at, when > 0 ? when : now(), now()); o.came = came > 0 ? Math.min(came, now()) : o.at; o.away = false; for (const t of o.trades) t.done = null;
      for (const x of Array.isArray(done) ? done : []) if (Array.isArray(x) && Number.isInteger(x[0]) && o.trades[x[0]] && Object.hasOwn(ENDS, x[1]) && o.trades[x[0]][ENDS[x[1]]] > 0 && x[2] > 0) o.trades[x[0]].done = { how: x[1], at: x[2] };
      return o;
    }
    function save() { try { keep.set(JSON.stringify({ v: 1, put, text: d ? d.text : "", at: d ? d.at : 0, came: d ? d.came : 0, done: d ? d.trades.map((t, i) => t.done && [i, t.done.how, t.done.at]).filter(Boolean) : [] })); } catch (e) { /* it's here until the page is closed */ } }
    // Picks up what another tab of this page was told or saw. True if anything's different.
    function sync() {
      let r = null; try { r = JSON.parse(keep.get()); } catch (e) { /* nothing to pick up */ } if (!r || r.v !== 1) return false;
      const n = made(r.text, r.at, r.done, r.came), was = JSON.stringify([d, put]), same = d && n && n.text === d.text; if (r.put === true) put = true; if (!n || (d && n.at < d.at)) return JSON.stringify([d, put]) !== was;
      if (same) { n.away = d.away; n.trades.forEach((t, i) => { t.done = t.done || d.trades[i].done; }); } else last = n.at; d = n; return JSON.stringify([d, put]) !== was;
    }
    sync();

    return {
      get: () => d, sync, half: (s) => (d && d.gaps[s]) || 0, placed: () => put, place() { put = true; save(); },
      bal: () => (d ? Math.round(d.bal * 100) / 100 : 0),
      // A link that opened this page. Hands back its market, if the page has it, and whether it brought anything newer than what's here.
      take(text) {
        const o = L.open(text), n = o && o.trades ? made(String(text), now(), [], now()) : null, sym = o && known(o.sym) ? o.sym : ""; if (!n || (d && n.at < d.at)) return { sym, news: false };
        if (d && d.text === n.text) n.trades.forEach((t, i) => { t.done = d.trades[i].done; }); d = n; last = n.at; save(); return { sym, news: true };
      },
      // Every price from Vembit comes past here. Hands back the trades it finished.
      heard(s, p) {
        if (!d) return []; const hit = d.trades.filter((t) => { const how = t.sym === s && !t.done ? L.met(t, p) : ""; if (how) t.done = { how, at: now() }; return how; }); if (hit.length) save(); return hit;
      },
      // Once a second or so. live: Vembit's prices are coming in.
      beat(live) { if (!d || !live) return; const t = now(); if (t - last > AWAY) d.away = true; last = t; },
      groups() { const m = new Map(); for (const t of d ? d.trades : []) { const k = [t.g, t.sym, t.side].join(); if (m.has(k)) m.get(k).push(t); else m.set(k, [t]); } return [...m.values()].map(join); },
      // The markets to follow: the ones with a trade still open.
      markets() { const rank = { me: 0, out: 1 }, l = d ? d.trades.filter((t) => !t.done && known(t.sym)) : []; return [...new Set(l.sort((a, b) => (rank[a.who] === undefined ? 2 : rank[a.who]) - (rank[b.who] === undefined ? 2 : rank[b.who])).map((t) => t.sym))]; },
      // The whole balance if everything closed now. price(s): a market's price, or null. Null if any of them is missing.
      total(price) { let v = d ? d.rest : 0; for (const t of d ? d.trades : []) { const p = t.done ? 1 : price(t.sym); if (!(p > 0)) return null; v += t.done ? over(t) : L.worth(t, p); } return v; },
    };
  }

  const Haul = { start, worth, at, even };
  if (inNode) module.exports = Haul;
  else root.Haul = Haul;
})(typeof self !== "undefined" ? self : this);
