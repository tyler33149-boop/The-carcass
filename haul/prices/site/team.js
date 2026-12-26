/* The team: one to four traders who spend the owner's one bank, and thirty-six helpers who find, check and guard their trades.
   They know two things. A lone coin that jumps while the rest of the market is calm usually gives some of it back, so two of
   them sell those jumps and buy back in three small pieces. And a price that breaks every high or low of the last few days
   sometimes keeps going, so the other two go with it and let a stop follow. The rules came out of three years of
   fifteen-minute prices on 150 markets; the jump rule was then checked on 458 coins it had never seen.
   Pure rules: nothing here places an order. Every trade pays Vembit's fee both ways. */
(function (root) {
  "use strict";
  const Q = 9e5, H = 36e5, FEE = 0.0004, DAY = 96; // Q: a quarter-hour, the step everything here works in
  const SC = "Finch Rook Lark Thorne Wren Ash Birch Cole Dane Ember Flint Gale Hawke Iris Jett Keane Lowell Marlow Nash Onyx Pike Quincy Reeve Slate".split(" ");
  const list = (s) => s.split(" ").map((x) => x + "USD");
  // The main markets, which the breakout traders use, then the rest, busiest first.
  const UNI = list("BTC ETH SOL XRP DOGE ADA AVAX LINK SUI NEAR APT ARB OP INJ TIA SEI WIF 1000PEPE 1000BONK ENA JTO STRK ZEC AERO PENDLE LDO UNI AAVE FIL ATOM DOT LTC BCH TRX TAO RENDER FET WLD ONDO ORDI JUP PYTH USUAL SUPER NIGHT");
  const MORE = list("BNB HYPE PUMP XLM GRAM GALA DASH HBAR TRUMP MON ALGO XPL SKY ZRO QNT BABY ICP ASTER RAY WLFI ETHFI CHIP POL HMSTR 1000SHIB EIGEN MORPHO VIRTUAL PENGU ETC CRV POLYX STX MEME AR MEGA CAKE NOT SAND RESOLV SAGA CELO FOGO RUNE 1000LUNC BOME MET S APE 1000FLOKI TRB SYRUP BERA ZK ZEN NIL ACE MINA XAI ENS LINEA W IO NEO COMP BLUR TNSR 0G KAITO AXS IMX ALT NEIRO 2Z LAYER BIO RSR CFX IOTA SUSHI DYM AVNT TURBO PROVE ME AIXBT REZ MANTA HEMI WCT SNX SOPH PEOPLE YGG GMX BIGTIME NXPC BANANA DYDX GAS ANIME MOVE HYPER GMT UMA");
  const ALL = UNI.concat(MORE);
  // Whether the market is calm is judged from the main markets and thirty others spread evenly through the rest.
  const CALM = UNI.concat(MORE.filter((_, i) => Math.floor(((i + 1) * 30) / MORE.length) > Math.floor((i * 30) / MORE.length)));

  // w: how many quarter-hours a jump is measured over. k: quarter-hours in a candle; n: how many candles back price has to
  // beat; m: how many candles' normal travel the stop sits behind the best price.
  const RULES = {
    j2: { fam: "jump", w: 2, say: "30 minutes" }, j4: { fam: "jump", w: 4, say: "an hour" }, j8: { fam: "jump", w: 8, say: "2 hours" }, j16: { fam: "jump", w: 16, say: "4 hours" },
    b1: { fam: "break", k: 1, n: 240, m: 5, say: "2 and a half days", tf: "15 minutes" }, b2: { fam: "break", k: 2, n: 120, m: 3, say: "2 and a half days", tf: "30 minutes" }, b4: { fam: "break", k: 4, n: 55, m: 3, say: "2 days", tf: "an hour" }, b16: { fam: "break", k: 16, n: 120, m: 5, say: "20 days", tf: "4 hours" },
  };
  const ORDER = ["j2", "j4", "j8", "j16", "b1", "b2", "b4", "b16"];
  const DESK = [
    ["Mercer", "Sells sudden jumps, buys back lower", ["j2", "j4"]],
    ["Vale", "Sells run-ups of a few hours, buys back lower", ["j8", "j16"]],
    ["Quill", "Goes with fresh 2 and a half day highs and lows", ["b1", "b2"]],
    ["Harrow", "Goes with 2-day and 20-day highs and lows", ["b4", "b16"]],
  ];
  // jump: share of the bank put to work on one jump. risk: share of the bank a breakout loses if its first stop is hit.
  const LIM = { odd: 5, least: 0.05, calm: 2, quiet: 1e7, back: [0.33, 0.66, 1], wide: 3, cap: 0.4, hold: 32, rest: 16, jump: 0.1, risk: 0.001, far: 6, long: 960, lev: 10, drop: 0.1, share: 0.35, most: 90, last: 30, bad: -10, sit: 192, coins: 20 };
  const HALF = 1 - Math.pow(0.5, 1 / DAY), WARM = 192; // yesterday counts half as much as today; two days before a coin is judged

  const scouts = () => SC.map((name, i) => ({ id: i, name }));
  const covers = (i, l) => l.filter((_, k) => k % SC.length === i);
  const traders = () => DESK.map(([name, style, rules], i) => ({ id: i, name, style, rules, n: 0, w: 0, made: 0 }));
  const owner = (id) => DESK.findIndex((d) => d[2].includes(id));

  // How far a coin has moved over w quarter-hours, and how unusual that is for this coin lately.
  function moves(c, w) {
    const n = c.length, r = new Float64Array(n), z = new Float64Array(n);
    let v = 0, seen = 0;
    for (let i = w; i < n; i++) {
      const x = c[i] / c[i - w] - 1, warm = v > 0 && seen > WARM;
      z[i] = warm ? x / Math.sqrt(v) : 0;
      r[i] = x;
      v += HALF * (Math.min(x * x, warm ? 25 * v : x * x) - v); // one wild move can't hide the next
      seen++;
    }
    return { r, z };
  }
  // The middle coin's move, judged the same way. Is it one coin, or everything at once? all: one list of moves for each coin,
  // lined up so the same place is the same quarter-hour.
  function middle(all) {
    const n = Math.max(0, ...all.map((r) => r.length)), z = new Float64Array(n).fill(NaN), buf = [];
    let v = 0, seen = 0;
    for (let i = 0; i < n; i++) {
      buf.length = 0;
      for (const r of all) if (r[i]) buf.push(r[i]);
      if (buf.length < LIM.coins) continue;
      buf.sort((a, b) => a - b);
      const x = buf[buf.length >> 1];
      if (v > 0 && seen > WARM) z[i] = x / Math.sqrt(v);
      v += HALF * (Math.min(x * x, v > 0 ? 25 * v : x * x) - v);
      seen++;
    }
    return z;
  }
  // A jump worth selling: big, unusual for the coin, in a calm market, on a coin that isn't among the busiest.
  function jump({ r, z, mz, usd }) {
    if (!(z >= LIM.odd && r >= LIM.least && Math.abs(mz) < LIM.calm && usd < LIM.quiet)) return null;
    return { side: -1, move: r, stop: Math.min(LIM.cap, LIM.wide * r), tgs: LIM.back.map((x) => x * r), w: z, mz };
  }

  // Whole candles of k quarter-hours, on the clock, with each one's normal travel (a). Part candles at the ends are left out.
  function frames(s, k) {
    const i0 = Math.ceil(s.q0 / k), n = Math.max(0, Math.floor((s.q0 + s.c.length) / k) - i0), f = { i0, h: [], l: [], c: [], v: [], a: [] };
    let a = 0;
    for (let i = 0; i < n; i++) {
      const j = (i0 + i) * k - s.q0;
      let h = -Infinity, l = Infinity, v = 0;
      for (let x = j; x < j + k; x++) { h = Math.max(h, s.h[x]); l = Math.min(l, s.l[x]); v += s.v[x] || 0; }
      const p = i ? f.c[i - 1] : NaN, reach = i ? Math.max(h, p) - Math.min(l, p) : h - l;
      a = i ? a + (reach - a) / 20 : reach;
      f.h.push(h); f.l.push(l); f.c.push(s.c[j + k - 1]); f.v.push(v); f.a.push(a);
    }
    return f;
  }
  // What a breakout trader sees when candle i closes: the highest and lowest of the n before it, and whether it closed past them.
  function broke(R, f, i) {
    if (!(i + 1 > Math.min(R.n, 100) + 2) || i >= f.c.length) return null;
    let hi = -Infinity, lo = Infinity, v = 0;
    for (let x = Math.max(0, i - R.n); x < i; x++) { if (f.h[x] > hi) hi = f.h[x]; if (f.l[x] < lo) lo = f.l[x]; }
    for (let x = Math.max(0, i - 20); x < i; x++) v += f.v[x];
    const c = f.c[i], side = c > hi ? 1 : c < lo ? -1 : 0;
    return { side, hi, lo, lvl: side > 0 ? hi : lo, atr: f.a[i], vol: i >= 20 && v > 0 ? f.v[i] / (v / 20) : 0 };
  }
  // Where a breakout's stop goes after a candle closes: m candles' travel behind the best price. It only moves the winning way.
  function trail(o, m, b, a) {
    o.best = o.side > 0 ? Math.max(o.best || o.entry, b.h) : Math.min(o.best || o.entry, b.l);
    const to = o.best - o.side * m * a;
    if (o.side * (b.c - to) <= 0) return { out: b.c };
    if (o.side * (to - o.sl) > 0) { o.sl = to; o.moved = (o.moved || 0) + 1; }
    return {};
  }

  // How much to put in each piece. A jump puts a share of the bank to work; a breakout is sized from what its stop would lose.
  // lev: the owner's own leverage limit, when it's lower than the team's. min: the smallest trade there is.
  function size({ cash, free, peak, mult, lev: top, min = 1 }, stop, R) {
    const jumps = R.fam === "jump", parts = jumps ? LIM.back.length : 1;
    if (!(stop > 0) || (jumps && stop < 0.004)) return null;
    const half = cash < peak * (1 - LIM.drop), full = ((jumps ? cash * LIM.jump : (cash * LIM.risk) / stop) * mult * (half ? 0.5 : 1)) / parts;
    const max = Math.max(1, Math.min(LIM.lev, top || LIM.lev, Math.floor(0.7 / stop)));
    let lev = max, stake = full / max;
    if (stake < min) { stake = min; lev = Math.max(1, Math.min(max, Math.floor(full / min))); }
    stake = Math.ceil(stake * 100) / 100;
    if (stake * parts > free + 1e-9 || stake * parts > cash * LIM.share) return null;
    return { stake, lev, parts, half, risk: stake * lev * stop };
  }
  // The off switch: a rule that loses ten bets' worth over its last thirty trades sits out two days.
  function score(b, r, q) {
    b.rs = (b.rs || []).concat(Math.round(r * 1e6) / 1e6).slice(-LIM.last);
    if (b.rs.length < LIM.last || b.rs.reduce((x, y) => x + y, 0) > LIM.bad) return false;
    b.sit = q + LIM.sit;
    b.rs = b.rs.slice(-15);
    return true;
  }
  // What would go if every stop were hit now.
  const heatOf = (l) => l.reduce((s, o) => s + Math.max(0, o.side * (1 - o.sl / o.entry)) * o.stake * o.lev, 0);

  const Team = { Q, H, FEE, DAY, WARM, UNI, MORE, ALL, CALM, RULES, ORDER, DESK, LIM, SC, scouts, covers, traders, owner, moves, middle, jump, frames, broke, trail, size, score, heatOf };
  if (typeof module !== "undefined" && module.exports) module.exports = Team; else root.Team = Team;
})(typeof self !== "undefined" ? self : this);
