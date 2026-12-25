/* The team: one to four traders who spend the owner's one bank, and thirty-six helpers who find, check and guard their trades.
   They trade the old Turtle way: when an hour (or four) closes beyond every price of the last few days, go with it, then let a
   stop follow the best price until it's hit. These rules came out of a year of 5-minute prices on 45 markets, tested in four
   separate quarters. Pure rules, play money only, and every trade pays Vembit's fee both ways. */
(function (root) {
  "use strict";
  const H = 36e5, FEE = 0.0004, r6 = (x) => Math.round(x * 1e6) / 1e6;
  const SC = "Finch Rook Lark Thorne Wren Ash Birch Cole Dane Ember Flint Gale Hawke Iris Jett Keane Lowell Marlow Nash Onyx Pike Quincy Reeve Slate".split(" ");
  const UNI = "BTC ETH SOL XRP DOGE ADA AVAX LINK SUI NEAR APT ARB OP INJ TIA SEI WIF PEPE BONK ENA JTO STRK ZEC AERO PENDLE LDO UNI AAVE FIL ATOM DOT LTC BCH TRX TAO RENDER FET WLD ONDO ORDI JUP PYTH USUAL SUPER NIGHT".split(" ").map((s) => (s === "PEPE" || s === "BONK" ? "1000" : "") + s + "USD");
  // tf: hours in the candle it reads. n: how many candles back price has to beat. k: how many normal candles' travel the stop sits behind.
  const DESK = [["Mercer", "Buys new 2-day highs, sells new 2-day lows", { tf: 1, n: 55, k: 3 }], ["Vale", "Waits for a 5-day high or low", { tf: 1, n: 120, k: 3 }], ["Quill", "Waits for a 20-day high or low", { tf: 4, n: 120, k: 5 }], ["Harrow", "Waits for a 9-day high or low", { tf: 4, n: 55, k: 3 }]];
  const LIM = { risk: 0.004, slots: 5, same: 8, heat: 0.05, lev: 10, far: 6, hold: 240, drop: 0.1, last: 30, bad: -10, sit: 48 };
  const scouts = () => SC.map((name, i) => ({ id: i, name }));
  const covers = (i, list) => list.filter((_, k) => k % SC.length === i);
  const traders = () => DESK.map(([name, style, p], i) => ({ id: i, name, style, p, n: 0, w: 0, made: 0, rs: [], sit: 0 }));
  // Whole four-hour candles out of hourly ones.
  function four(a) { const o = []; for (const b of a) { const t = Math.floor(b.t / (4 * H)) * 4 * H, l = o[o.length - 1]; if (l && l.t === t) { l.h = Math.max(l.h, b.h); l.l = Math.min(l.l, b.l); l.c = b.c; l.v += b.v || 0; l.k++; } else o.push({ t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v || 0, k: 1 }); } const e = o[o.length - 1], z = a[a.length - 1]; if (e && z.t + H < e.t + 4 * H) o.pop(); return o; }
  // Normal travel: the average distance a candle covers, gaps included, over about the last twenty.
  function atr(a) { let x = a[0].h - a[0].l; for (let i = 1; i < a.length; i++) x += (Math.max(a[i].h, a[i - 1].c) - Math.min(a[i].l, a[i - 1].c) - x) / 20; return x; }
  // What one trader sees on finished candles: the highest and lowest of its last n, before the newest one.
  function look(p, a) {
    if (a.length < Math.min(p.n, 100) + 2) return null; const z = a[a.length - 1], b = a.slice(Math.max(0, a.length - 1 - p.n), -1); let hi = -Infinity, lo = Infinity, v = 0; for (const x of b) { if (x.h > hi) hi = x.h; if (x.l < lo) lo = x.l; } const m = b.slice(-20); for (const x of m) v += x.v || 0;
    return { hi, lo, atr: atr(a), c: z.c, t: z.t, side: z.c > hi ? 1 : z.c < lo ? -1 : 0, vol: v > 0 ? (z.v || 0) / (v / m.length) : 0, up: hi / z.c - 1, dn: 1 - lo / z.c };
  }
  const stopFor = (p, s, price) => (p.k * s.atr) / price;
  // Where the stop goes after a candle closes: k normal candles behind the best price. It only ever moves the winning way.
  function trail(o, p, b, a1) { o.best = o.side > 0 ? Math.max(o.best || o.entry, b.h) : Math.min(o.best || o.entry, b.l); const to = o.best - o.side * p.k * a1; if (o.side * (b.c - to) <= 0) return { out: b.c }; if (o.side * (to - o.sl) > 0) { o.sl = to; o.moved = (o.moved || 0) + 1; } return {}; }
  // Size from the loss we can live with: if the stop is hit, about the same small share of the bank goes each time.
  function size(bank, avail, stop, mult, peak) {
    if (!(stop >= 0.004 && stop <= 0.4)) return null; const half = peak && bank < peak * (1 - LIM.drop) ? 0.5 : 1, risk = bank * LIM.risk * mult * half, full = risk / stop, max = Math.max(1, Math.min(LIM.lev, Math.floor(0.7 / stop))); let lev = max, stake = full / max; if (stake < 1) { stake = 1; lev = Math.max(1, Math.min(max, Math.floor(full))); } stake = Math.ceil(stake * 100) / 100;
    return stake > avail || stake > bank * 0.35 ? null : { stake, lev, risk, half: half < 1 };
  }
  const heatOf = (l) => l.reduce((s, o) => s + Math.max(0, o.side * (1 - o.sl / o.entry)) * o.stake * o.lev, 0);
  // Why a trade can't go on, or nothing. all: every open team trade.
  function refuse(t, side, all, bank, risk, mult) {
    if (all.filter((o) => o.tr === t.id).length >= LIM.slots) return "slots"; if (all.filter((o) => o.side === side).length >= LIM.same) return "same"; if (heatOf(all) + risk > bank * LIM.heat * Math.max(1, mult)) return "heat"; return "";
  }
  // The off switch: a trader who loses ten bets' worth over its last thirty trades sits out two days.
  function score(t, r, now) { t.rs = (t.rs || []).concat(r6(r)).slice(-LIM.last); if (t.rs.length >= LIM.last && t.rs.reduce((a, b) => a + b, 0) <= LIM.bad) { t.sit = now + LIM.sit * H; t.rs = t.rs.slice(-15); return true; } return false; }
  const Team = { H, FEE, UNI, DESK, LIM, SC, scouts, covers, traders, four, atr, look, stopFor, trail, size, heatOf, refuse, score };
  if (typeof module !== "undefined" && module.exports) module.exports = Team; else root.Team = Team;
})(typeof self !== "undefined" ? self : this);
