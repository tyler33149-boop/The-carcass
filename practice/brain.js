/* Crash Test: the Brain, the home screen. Each coin's daily prices are read one coin at a time, each bot votes on it (up, down or
   out, from the same rules as the Test tab), and the votes are drawn flowing from the coins on the left into the brain and out to
   the groups of coins on the right. The yellow log along the bottom says what the brain just read. Nothing here trades. */
{
  const C = window.Crash, P = window.Prices, $ = (id) => document.getElementById(id), X = () => window.__crash;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const BASE = ["slow", "flip", "cross", "breakout", "dip", "learn"];
  const SHORT = { slow: "SLOW", flip: "FLIP", cross: "CROSS", breakout: "BREAK", dip: "DIP", learn: "LEARN", mine: "YOURS" };
  // Neurons are bots the owner makes: a rule from KINDS, a name, and a weight. They vote beside the six.
  const nOf = (b) => (cfg.neurons || []).find((x) => x.id === b);
  const botName = (b) => (nOf(b) ? nOf(b).name : b === "mine" ? "Your bot" : C.BOTS[b] ? C.BOTS[b].name : b);
  const short = (b) => SHORT[b] || (nOf(b) ? (nOf(b).name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5) || "NEUR") : "?");
  const wOf = (b) => (cfg.w && cfg.w[b]) || 1;
  // Your bot: a rule you set yourself, which votes beside the others when it's on.
  const KINDS = {
    avg: { say: "Price against its average", n: [10, 300, 50, "days"], x: null },
    rsi: { say: "RSI low or high", n: null, x: [10, 45, 30, "RSI under (and over 100 minus it)"] },
    brk: { say: "Breaks a high or low", n: [5, 120, 20, "days"], x: null },
    mom: { say: "Momentum", n: [3, 90, 14, "days"], x: [1, 50, 10, "% move"] },
  };
  function mineWant(bars, m) {
    const c = bars.map((x) => x.c), i = c.length - 1, w = new Array(c.length).fill(0);
    if (m.kind === "avg") { const a = C.sma(c, m.n); for (let j = 0; j < c.length; j++) w[j] = a[j] === null ? 0 : Math.sign(c[j] - a[j]); }
    else if (m.kind === "rsi") { const r = C.rsi(c, 14); for (let j = 0; j < c.length; j++) w[j] = r[j] === null ? 0 : r[j] < m.x ? 1 : r[j] > 100 - m.x ? -1 : 0; }
    else if (m.kind === "brk") { for (let j = m.n; j < c.length; j++) { let hi = -Infinity, lo = Infinity; for (let k = j - m.n; k < j; k++) { hi = Math.max(hi, bars[k].h); lo = Math.min(lo, bars[k].l); } w[j] = c[j] > hi ? 1 : c[j] < lo ? -1 : w[j - 1] && Math.sign(c[j] - c[j - m.n]) === w[j - 1] ? w[j - 1] : 0; } }
    else if (m.kind === "mom") { for (let j = m.n; j < c.length; j++) { const ch = (c[j] / c[j - m.n] - 1) * 100; w[j] = ch > m.x ? 1 : ch < -m.x ? -1 : 0; } }
    if (m.side === "up") for (let j = 0; j < w.length; j++) if (w[j] < 0) w[j] = 0;
    void i; return w;
  }
  const mineSay = (m) => m.kind === "avg" ? `up above its ${m.n}-day average, down below it` : m.kind === "rsi" ? `up when RSI is under ${m.x}${m.side === "up" ? "" : `, down over ${100 - m.x}`}` : m.kind === "brk" ? `up on a new ${m.n}-day high, down on a new ${m.n}-day low` : `up when ${m.n} days moved more than +${m.x}%, down under −${m.x}%`;
  const GROUPS = [
    { id: "sov", name: "STORE OF VALUE", coins: ["BTC", "LTC"] },
    { id: "sc", name: "SMART CONTRACTS", coins: ["ETH", "SOL", "ADA", "AVAX", "NEAR", "SUI"] },
    { id: "pay", name: "PAYMENTS", coins: ["XRP", "BNB"] },
    { id: "data", name: "DATA", coins: ["LINK"] },
    { id: "meme", name: "MEMES", coins: ["DOGE"] },
    { id: "mov", name: "MOVERS", coins: [] },
  ];
  const votes = {}, log = [], moverBars = {}, kindOf = {}, symOf = {};
  // The id the Trade tab knows a market by: a coin's short name, or Vembit's symbol for anything else (XAU on the wheel is XAUUSD there).
  const tradeId = (c) => (P.COINS.includes(c) ? c : P.idOf(symOf[c] || c));
  const W = window.Crawl, CW = W.fresh(), said = {};
  let crawlTimer = 0, eyes = [], moverAt = {};
  const barsOf = (c) => (X() && X().bars(c)) || moverBars[c] || null;
  let scanCoin = null, scanAt = -9, locked = null, shown = null;
  // Moves the sweep to the next coin every 1.6 seconds of the wheel's own time (Pause stops it).
  function scan(t) {
    if (t - scanAt < 1.6) return;
    const read = P.COINS.filter((c) => votes[c]).concat(GROUPS[5].coins.filter((c) => votes[c])); if (!read.length) { scanCoin = null; return; }
    scanAt = t; const i = read.indexOf(scanCoin); scanCoin = read[(i + 1) % read.length];
    const n = net(votes[scanCoin], scanCoin);
    if (active().length && Math.abs(n) >= need() && !(locked && locked.coin === scanCoin && t - locked.at < 20)) {
      locked = { coin: scanCoin, side: Math.sign(n), at: t, n };
      say(`LOCKED ON ${scanCoin} ${n > 0 ? "UP" : "DOWN"} · ${Math.abs(n)} OF ${total()} VOTES AGREE`);
      pickShow(scanCoin, Math.sign(n));
      const bars = barsOf(scanCoin);
      if (bars && bars.length) { const x = X(), br = Object.assign({}, x.state.brain || {}), ls = Array.isArray(br.locks) ? br.locks : [];
        br.locks = window.Desk.addLock(ls, { coin: scanCoin, side: Math.sign(n), price: bars[bars.length - 1].c, at: Date.now(), n: Math.abs(n), of: active().length });
        if (br.locks !== ls) { x.state.brain = Object.assign(br, cfg); x.keep(); drawScore(); }
        followLock(scanCoin, Math.sign(n)); }
    }
  }
  // Why each bot voted the way it did, in plain words with its own numbers. The same rules as the Test tab.
  const fmt = (x) => (x >= 100 ? Math.round(x).toLocaleString("en") : x >= 1 ? x.toFixed(2) : x.toPrecision(3));
  function why(c, bars, b) {
    const d = C.tidy({ bot: b, coin: c }), s = d.set, cl = bars.map((x) => x.c), last = cl[cl.length - 1], i = cl.length - 1, v = votes[c] && votes[c][b];
    const word = v > 0 ? "up" : v < 0 ? "down" : "out";
    if (b === "slow") { const m = C.sma(cl, s.len)[i]; return `${fmt(last)} is ${Math.abs((last / m - 1) * 100).toFixed(1)}% ${last > m ? "above" : "below"} its ${s.len}-day average of ${fmt(m)}, so ${word}.`; }
    if (b === "cross") { const f = C.sma(cl, s.fast)[i], l = C.sma(cl, s.slow)[i]; return `The ${s.fast}-day average (${fmt(f)}) is ${f > l ? "above" : "below"} the ${s.slow}-day one (${fmt(l)}), so ${word}.`; }
    if (b === "flip") return `Its swing line has the price on its ${v > 0 ? "rising" : "falling"} side, so ${word}. The line sits ${s.mult} swings of the last ${s.len} days away.`;
    if (b === "breakout") { let hi = -Infinity, lo = Infinity; for (let j = i - s.inn; j < i; j++) { hi = Math.max(hi, bars[j].h); lo = Math.min(lo, bars[j].l); } return v ? `It broke ${v > 0 ? `above the ${s.inn}-day high` : `below the ${s.inn}-day low`} and hasn't fallen back past the ${s.out}-day range, so ${word}.` : `It's inside the last ${s.inn} days' range (${fmt(lo)} to ${fmt(hi)}), so out.`; }
    if (b === "dip") { const r = C.rsi(cl, 14)[i]; return `RSI is ${r.toFixed(0)}. It buys under ${s.low}${d.side === "up" ? "" : ` and sells short over ${100 - s.low}`}, and leaves at ${s.high}, so ${word}.`; }
    if (nOf(b)) return `${nOf(b).name}: ${mineSay(nOf(b))}. So ${word}.`;
    if (b === "learn") return v ? `Its last trade from this pattern ${v > 0 ? "went up" : "went down"} after learning from earlier results, so ${word}.` : "No trade open from its pattern right now, so out.";
    return "";
  }

  // The coin it locked on: its last 90 days as candles, with where Trend flip went in and out.
  function pickShow(c, side) {
    const bars = barsOf(c); if (!bars) return;
    shown = { c, side, bars: bars.slice(-90), trades: C.run(bars, C.tidy({ bot: "flip", coin: c }), { from: bars[Math.max(0, bars.length - 90)].t }).trades.slice(-12) };
    $("brPick").hidden = false; $("brPickGo").hidden = false; $("brPickT").textContent = `${c} · ${side > 0 ? "UP" : "DOWN"} · ${Math.abs(locked.n)} OF ${total()} VOTES`;
    candles();
    $("brWhy").innerHTML = VOTERS.map((b) => { const v = votes[c][b], m = cfg.mute.includes(b); return `<div class="brwhy${m ? " muted" : ""}"><b class="${v > 0 ? "good" : v < 0 ? "bad" : ""}">${v > 0 ? "▲" : v < 0 ? "▼" : "·"} ${esc(botName(b))}${m ? " (not voting)" : ""}</b><span>${esc(why(c, bars, b))}</span></div>`; }).join("");
  }
  function candles() {
    const cv = $("brCandles"); if (!shown || !cv) return;
    const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1), g = cv.getContext && cv.getContext("2d"); if (!g || !w) return;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const b = shown.bars, lo = Math.min(...b.map((x) => x.l)), hi = Math.max(...b.map((x) => x.h)), cw = (w - 50) / b.length;
    const Y = (v) => 10 + (h - 24) * (1 - (v - lo) / (hi - lo)), X0 = (i) => 4 + i * cw + cw / 2, G = css("--gain", "#5fe08a"), Rd = css("--red", "#ff5c7a");
    g.strokeStyle = "rgba(255,255,255,.06)"; for (let k = 0; k < 5; k++) { const y = 10 + (h - 24) * k / 4; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    b.forEach((x, i) => { const up = x.c >= x.o; g.strokeStyle = g.fillStyle = up ? G : Rd; g.beginPath(); g.moveTo(X0(i), Y(x.h)); g.lineTo(X0(i), Y(x.l)); g.stroke(); const y0 = Y(Math.max(x.o, x.c)), y1 = Y(Math.min(x.o, x.c)); g.fillRect(X0(i) - cw * 0.35, y0, Math.max(1, cw * 0.7), Math.max(1, y1 - y0)); });
    const cs = b.map((x) => x.c), m = C.sma(shown.bars.map((x) => x.c), 20); g.strokeStyle = css("--volt", "#ffe14d"); g.lineWidth = 1.2; g.beginPath(); m.forEach((v, i) => { if (v === null) return; if (i && m[i - 1] !== null) g.lineTo(X0(i), Y(v)); else g.moveTo(X0(i), Y(v)); }); g.stroke(); void cs;
    g.font = "700 9px " + css("--mono", "monospace");
    for (const t of shown.trades) for (const [when, p, word] of [[t.from, t.entry, t.side > 0 ? "BUY" : "SELL"], [t.to, t.exit, "EXIT"]]) {
      const i = b.findIndex((x) => x.t === when); if (i < 0) continue; const y = Y(p), tw = g.measureText(word).width + 6;
      g.fillStyle = word === "EXIT" ? "rgba(160,165,175,.85)" : word === "BUY" ? G : Rd; g.fillRect(Math.min(w - tw - 46, X0(i) - tw / 2), y - 16, tw, 12); g.fillStyle = "#000"; g.fillText(word, Math.min(w - tw - 46, X0(i) - tw / 2) + 3, y - 7);
    }
    g.fillStyle = css("--ink", "#ddd"); g.font = "600 10px " + css("--mono", "monospace"); const last = b[b.length - 1].c; g.fillText(last >= 100 ? last.toFixed(0) : last.toPrecision(4), w - 44, Y(last) + 3);
  }
  let on = false, raf = 0, speed = 1, t0 = performance.now(), clock = 0, crawling = false, stars = null, layout = null, flashes = [];

  const css = (n, d) => (getComputedStyle(document.documentElement).getPropertyValue(n) || "").trim() || d;
  const col = (v) => (v > 0 ? css("--gain", "#5fe08a") : v < 0 ? css("--red", "#ff5c7a") : "rgba(160,165,175,.35)");
  const hh = () => new Date().toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit", hour12: false });
  const say = (s) => { log.unshift(`${hh()}  ${s}`); log.length = Math.min(log.length, 30); drawLog(); };

  function vote(coin, bars) {
    const out = {};
    for (const n of cfg.neurons || []) { const w = mineWant(bars, n); out[n.id] = w[w.length - 1] || 0; }
    for (const b of BASE) {
      const d = C.tidy({ bot: b, coin });
      if (b === "learn") { const r = C.run(bars.slice(-500), d); out[b] = r.pos ? r.pos.side : 0; }
      else { const w = C.want(bars, d); out[b] = w[w.length - 1] || 0; }
    }
    return out;
  }
  // Which bots vote and how many must agree: yours to set, kept with the rest of your page.
  let cfg = { mute: [], need: 4, follow: false, mine: { on: true, kind: "avg", n: 50, x: 10, side: "both", name: "", w: 1 }, neurons: [], w: {}, cut: [] };
  let VOTERS = BASE.slice();
  const setVoters = () => { VOTERS = BASE.concat((cfg.neurons || []).filter((n) => n.on).map((n) => n.id)); };
  const active = () => VOTERS.filter((b) => !cfg.mute.includes(b));
  // A bot's weight counts its vote that many times; a cut line (coin and bot) doesn't count at all.
  const total = () => active().reduce((a, b) => a + wOf(b), 0);
  const need = () => Math.max(1, Math.min(cfg.need, total()));
  const isCut = (c, b) => !!c && (cfg.cut || []).includes(c + ":" + b);
  const net = (v, c) => active().reduce((a, b) => a + (isCut(c, b) ? 0 : (v[b] || 0) * wOf(b)), 0);
  const keepCfg = () => { const x = X(); if (x) { x.state.brain = Object.assign({}, x.state.brain || {}, cfg); x.keep(); } };
  function loadCfg() {
    const b = (X() && X().state.brain) || {};
    const m = b.mine && typeof b.mine === "object" ? b.mine : {}, k = KINDS[m.kind] ? m.kind : "avg", K = KINDS[k];
    const clampN = (v, r) => (r ? Math.min(r[1], Math.max(r[0], Math.round(+v || r[2]))) : null);
    const tidyN = (x, i) => { const kk = KINDS[x && x.kind] ? x.kind : "avg", KK = KINDS[kk]; return { id: /^n\d{1,3}$/.test(x && x.id) ? x.id : "n" + (i + 1), name: String((x && x.name) || "Neuron " + (i + 1)).replace(/[<>]/g, "").slice(0, 20), on: x && x.on !== false, kind: kk, n: clampN(x && x.n, KK.n) || 50, x: clampN(x && x.x, KK.x) || 10, side: x && x.side === "up" ? "up" : "both" }; };
    let neurons = Array.isArray(b.neurons) ? b.neurons.slice(0, 8).map(tidyN) : [];
    if (!Array.isArray(b.neurons) && m.on) neurons = [tidyN(Object.assign({}, m, { id: "n1", name: "Your bot" }), 0)]; // the old single "Your bot"
    const w = {}; if (b.w && typeof b.w === "object") for (const key of Object.keys(b.w)) { const v = Math.round(+b.w[key]); if (v >= 1 && v <= 3) w[key] = v; }
    cfg = { mute: [], need: Number.isInteger(b.need) && b.need >= 1 && b.need <= 40 ? b.need : 4, follow: !!b.follow,
      mine: { on: true, kind: k, n: clampN(m.n, K.n) || 50, x: clampN(m.x, K.x) || 10, side: m.side === "up" ? "up" : "both", name: "" },
      neurons, w, cut: Array.isArray(b.cut) ? b.cut.filter((x) => /^[A-Z0-9]{1,12}:[a-z0-9]{1,10}$/.test(x)).slice(0, 200) : [] };
    setVoters(); cfg.mute = Array.isArray(b.mute) ? b.mute.filter((x) => VOTERS.includes(x)).slice(0, VOTERS.length - 1) : [];
  }

  // Reads each coin in turn, the way a crawler would, so Vembit is asked one thing at a time.
  async function crawl() {
    if (crawling) return; crawling = true;
    const x = X(); if (!x || !x.call()) { say("WAITING FOR YOUR VEMBIT CONNECTOR"); crawling = false; return; }
    for (const c of P.COINS) {
      if (!on && Object.keys(votes).length) break;
      try {
        const bars = await x.days(c);
        if (!bars || bars.length < 260) { say(`${c}  NOT ENOUGH HISTORY`); continue; }
        const was = votes[c], v = vote(c, bars); votes[c] = v;
        const n = net(v, c); flashes.push({ coin: c, at: clock });
        if (!was) say(`${c}  READ ${bars.length.toLocaleString("en")} DAYS · ${VOTERS.map((b) => short(b) + (v[b] > 0 ? "▲" : v[b] < 0 ? "▼" : "·")).join(" ")}`);
        else if (net(was, c) !== n) say(`${c}  VOTES CHANGED TO ${n > 0 ? "+" : ""}${n}`);
        $("brCount").textContent = `${Object.keys(votes).length} OF ${P.COINS.length} READ`;
        drawList(); drawScore(); if (c === "BTC") drawMine();
      } catch (e) { say(`${c}  VEMBIT DIDN'T ANSWER`); }
    }
    crawling = false;
  }

  // ---- the picture
  function place(w, h) {
    const left = Math.min(150, w * 0.3), bx = left + (w - left) * 0.34, by = h * 0.47, rows = P.COINS.length;
    const rowY = (i) => 44 + (h - 96) * (i + 0.5) / rows;
    const gx = w - Math.min(118, w * 0.27), gs = GROUPS.map((g, i) => ({ g, x: gx - (i % 2 ? 24 : 0), y: 54 + (h - 120) * (i + 0.5) / GROUPS.length }));
    return { w, h, left, bx, by, rowY, gs };
  }
  function bez(g, x0, y0, x1, y1, bend) { g.moveTo(x0, y0); g.bezierCurveTo(x0 + (x1 - x0) * bend, y0, x1 - (x1 - x0) * bend, y1, x1, y1); }
  function at(t, x0, y0, x1, y1, bend) {
    const c1x = x0 + (x1 - x0) * bend, c2x = x1 - (x1 - x0) * bend, u = 1 - t;
    return [u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x1, u * u * u * y0 + 3 * u * u * t * y0 + 3 * u * t * t * y1 + t * t * t * y1];
  }

  function frame(now) {
    raf = 0; if (!on) return;
    clock += (now - t0) * speed / 1000; t0 = now;
    const cv = $("brCanvas"), w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    const g = cv.getContext && cv.getContext("2d"); if (!g || !w) { raf = requestAnimationFrame(frame); return; }
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); stars = null; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const L = (layout = place(w, h)), acc = css("--cu", "#ffb000"), hi = css("--volt", "#ffe14d"), ink = css("--ink", "#e8e8e8"), mono = "600 11px " + css("--mono", "monospace");
    // stars
    if (!stars) { let s = 9; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647); stars = Array.from({ length: Math.round(w * h / 2200) }, () => [r() * w, r() * h, r() * 1.2 + 0.2, r() * 6]); }
    for (const [x, y, z, p] of stars) { g.globalAlpha = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(clock * 0.8 + p)); g.fillStyle = "#fff"; g.fillRect(x, y, z, z); }
    g.globalAlpha = 1;
    // coins on the left, one curve per bot into the brain
    P.COINS.forEach((c, i) => {
      const y = L.rowY(i), v = votes[c];
      g.font = mono; g.fillStyle = v ? ink : "rgba(160,165,175,.5)"; g.fillText(c.padEnd(5, " "), 8, y + 4);
      if (!v) { g.fillStyle = "rgba(160,165,175,.4)"; g.fillText("…", 52, y + 4); return; }
      const n = net(v, c); g.fillStyle = col(n); g.fillText((n > 0 ? "+" : "") + n, 52, y + 4);
      VOTERS.forEach((b, k) => {
        const y0 = y + (k - (VOTERS.length - 1) / 2) * 1.6, flash = flashes.find((f) => f.coin === c && clock - f.at < 1.5);
        if (cfg.mute.includes(b)) { g.strokeStyle = "rgba(160,165,175,.12)"; g.lineWidth = 1; g.globalAlpha = 1; g.beginPath(); bez(g, L.left - 50, y0, L.bx, L.by, 0.55); g.stroke(); return; }
        if (isCut(c, b)) { g.strokeStyle = "rgba(160,165,175,.25)"; g.setLineDash([2, 4]); g.lineWidth = 1; g.globalAlpha = 1; g.beginPath(); bez(g, L.left - 50, y0, L.bx, L.by, 0.55); g.stroke(); g.setLineDash([]); return; }
        const hot = pickLine && pickLine.c === c && pickLine.b === b;
        g.strokeStyle = hot ? css("--volt", "#ffe14d") : col(v[b]); g.globalAlpha = hot || flash ? 0.95 : 0.55; g.lineWidth = (hot ? 2.4 : flash ? 1.6 : 1) * (0.7 + 0.3 * wOf(b)); g.beginPath(); bez(g, L.left - 50, y0, L.bx, L.by, 0.55); g.stroke();
        if (v[b]) { const t = ((clock * 0.35 + i * 0.13 + k * 0.07) % 1); const [px, py] = at(t, L.left - 50, y0, L.bx, L.by, 0.55); g.globalAlpha = 1; g.fillStyle = col(v[b]); g.beginPath(); g.arc(px, py, 1.6, 0, 7); g.fill(); }
      });
      g.globalAlpha = 1;
    });
    // out from the brain to each group, and each group's coins as a cluster of bot votes
    for (const s of L.gs) {
      const cs0 = s.g.coins.filter((c) => votes[c]), vs = cs0.map((c) => votes[c]), n = cs0.reduce((a, c) => a + net(votes[c], c), 0);
      g.strokeStyle = vs.length ? col(n) : "rgba(160,165,175,.25)"; g.lineWidth = 1.2; g.globalAlpha = 0.7; g.beginPath(); bez(g, L.bx, L.by, s.x - 10, s.y, 0.5); g.stroke();
      for (let q = 0; q < 3 && vs.length; q++) { const [px, py] = at((clock * 0.25 + q / 3) % 1, L.bx, L.by, s.x - 10, s.y, 0.5); g.globalAlpha = 1; g.fillStyle = hi; g.beginPath(); g.arc(px, py, 1.8, 0, 7); g.fill(); }
      s.g.coins.forEach((c, ci) => {
        const v = votes[c]; if (!v) return;
        const a0 = (ci / s.g.coins.length) * Math.PI * 2 + clock * 0.05, cx = s.x + 18 * Math.cos(a0), cy = s.y + 22 + 12 * Math.sin(a0);
        const pts = VOTERS.map((b, k) => [cx + 7 * Math.cos(k * 2 * Math.PI / VOTERS.length + ci), cy + 7 * Math.sin(k * 2 * Math.PI / VOTERS.length + ci), v[b]]);
        g.strokeStyle = "rgba(255,255,255,.18)"; g.lineWidth = 0.6; g.beginPath(); pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.stroke();
        for (const [x, y, z] of pts) { g.fillStyle = col(z); g.globalAlpha = 1; g.beginPath(); g.arc(x, y, z ? 2.2 : 1.4, 0, 7); g.fill(); }
      });
      g.globalAlpha = 1;
      const label = `${s.g.name} ${s.g.coins.length}`; g.font = "700 10px " + css("--mono", "monospace");
      const tw = g.measureText(label).width + 10, lx = Math.min(w - tw - 4, s.x - tw / 2);
      g.strokeStyle = acc; g.lineWidth = 1; g.strokeRect(lx, s.y - 9, tw, 15); g.fillStyle = "rgba(0,0,0,.6)"; g.fillRect(lx + 0.5, s.y - 8.5, tw - 1, 14); g.fillStyle = acc; g.fillText(label, lx + 5, s.y + 2);
    }
    // the brain: a wheel of the six bots round a glowing core. It sweeps from coin to coin; the coin it's on lights up on the left,
    // and each bot on the wheel shows that bot's vote. When four bots or more agree, it locks on.
    scan(clock);
    const sc = scanCoin, sv = sc && votes[sc], R = Math.max(30, Math.min(50, L.w * 0.1)); L.R = R;
    if (sc) { const i = P.COINS.indexOf(sc), y = L.rowY(i); g.fillStyle = hi; g.globalAlpha = 0.18; g.fillRect(0, y - 8, L.left - 46, 15); g.globalAlpha = 1;
      if (sv) VOTERS.forEach((b, k) => { if (cfg.mute.includes(b)) return; g.strokeStyle = col(sv[b]); g.lineWidth = 2; g.shadowColor = col(sv[b]); g.shadowBlur = 8; g.beginPath(); bez(g, L.left - 50, y + (k - (VOTERS.length - 1) / 2) * 1.6, L.bx, L.by, 0.55); g.stroke(); g.shadowBlur = 0; }); }
    g.save(); g.translate(L.bx, L.by);
    g.rotate(clock * 0.6); g.strokeStyle = acc; g.globalAlpha = 0.65; for (let k = 0; k < 60; k++) { const a = k * Math.PI / 30, r0 = R + 6, r1 = R + (k % 5 ? 10 : 14); g.lineWidth = k % 5 ? 1 : 2; g.beginPath(); g.moveTo(r0 * Math.cos(a), r0 * Math.sin(a)); g.lineTo(r1 * Math.cos(a), r1 * Math.sin(a)); g.stroke(); }
    g.rotate(-clock * 0.6); g.globalAlpha = 1;
    const sweep = clock * 1.4; g.strokeStyle = locked && clock - locked.at < 3 ? css("--gain", "#5fe08a") : hi; g.lineWidth = 3; g.shadowColor = g.strokeStyle; g.shadowBlur = 10; g.beginPath(); g.arc(0, 0, R + 18, sweep, sweep + 1.3); g.stroke(); g.shadowBlur = 0;
    VOTERS.forEach((b, k) => {
      const a = -Math.PI / 2 + k * 2 * Math.PI / VOTERS.length, x = R * Math.cos(a), y = R * Math.sin(a), v = sv ? sv[b] : 0; g.globalAlpha = cfg.mute.includes(b) ? 0.25 : 1;
      g.fillStyle = "#05060a"; g.strokeStyle = sv ? col(v) : "rgba(160,165,175,.4)"; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); g.stroke();
      g.fillStyle = sv ? col(v) : "rgba(160,165,175,.6)"; g.font = "800 9px " + css("--mono", "monospace"); g.fillText(short(b)[0] + (b === "learn" ? "" : ""), x - 3, y + 3);
    });
    g.globalAlpha = 1;
    const pulse = 0.5 + 0.5 * Math.sin(clock * 2.2), rg = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.62 + 4 * pulse);
    rg.addColorStop(0, "rgba(255,240,190,1)"); rg.addColorStop(0.35, acc); rg.addColorStop(1, "rgba(255,170,0,0)"); g.fillStyle = rg; g.beginPath(); g.arc(0, 0, R * 0.7, 0, 7); g.fill();
    g.fillStyle = "#05060a"; g.beginPath(); g.arc(0, 0, R * 0.22, 0, 7); g.fill(); g.fillStyle = hi; g.beginPath(); g.arc(R * 0.06 * Math.cos(clock), R * 0.06 * Math.sin(clock * 1.3), R * 0.09, 0, 7); g.fill();
    g.restore();
    g.font = "700 10px " + css("--mono", "monospace"); const lab = sc ? (sv ? `SCANNING ${sc}` : `READING ${sc}`) : "BRAIN", bw = g.measureText(lab).width + 10;
    g.fillStyle = hi; g.fillRect(L.bx - bw / 2, L.by + R + 24, bw, 15); g.fillStyle = "#000"; g.fillText(lab, L.bx - bw / 2 + 5, L.by + R + 35);
    if (locked && clock - locked.at < 3.2) {
      const txt = `LOCKED ON ${locked.coin} ${locked.side > 0 ? "▲ UP" : "▼ DOWN"}`; g.font = "800 15px " + css("--mono", "monospace"); const tw = g.measureText(txt).width + 18, y = L.by - R - 40;
      g.globalAlpha = Math.min(1, (3.2 - (clock - locked.at)) * 2); g.fillStyle = "rgba(0,0,0,.75)"; g.fillRect(L.bx - tw / 2, y - 16, tw, 24); g.strokeStyle = locked.side > 0 ? css("--gain", "#5fe08a") : css("--red", "#ff5c7a"); g.lineWidth = 2; g.strokeRect(L.bx - tw / 2, y - 16, tw, 24);
      g.fillStyle = g.strokeStyle; g.fillText(txt, L.bx - tw / 2 + 9, y + 1); g.globalAlpha = 1;
    }
    flashes = flashes.filter((f) => clock - f.at < 2);
    raf = requestAnimationFrame(frame);
  }

  function drawLog() { const el = $("brLog"); if (el) el.innerHTML = log.slice(0, 5).map((l) => `<div>${esc(l)}</div>`).join("") || "<div>READING…</div>"; }
  function drawList() {
    const rows = Object.keys(votes).map((c) => ({ c, v: votes[c], n: net(votes[c], c) })).sort((a, b) => Math.abs(b.n) - Math.abs(a.n));
    $("brList").innerHTML = rows.map((r) => `<div class="brrow"><b>${esc(r.c)}</b><span class="${r.n > 0 ? "good" : r.n < 0 ? "bad" : ""}">${r.n > 0 ? "UP" : r.n < 0 ? "DOWN" : "SPLIT"} ${r.n > 0 ? "+" : ""}${r.n}</span>
      <span class="brdots">${VOTERS.map((b) => `<i title="${esc(botName(b))}" class="${r.v[b] > 0 ? "up" : r.v[b] < 0 ? "dn" : ""}"></i>`).join("")}</span>
      <span class="bracts"><button type="button" data-trade="${esc(tradeId(r.c))}">Trade</button>${P.COINS.includes(r.c) ? `<button type="button" data-test="${r.c}">Test</button>` : `<span class="note">${esc(W.KINDS[kindOf[r.c]] || "Mover")}</span>`}</span></div>`).join("");
  }

  function drawScore() {
    const x = X(), ls = (x && x.state.brain && x.state.brain.locks) || [], s = window.Desk.lockScore(ls, barsOf), pc = (v) => (v >= 0 ? "+" : "−") + Math.abs(v * 100).toFixed(2) + "%";
    $("brScore").innerHTML = !ls.length ? `<p class="note">No locks yet. Each one is written down here and checked a day later.</p>` :
      `<div class="figs"><div><b class="big">${s.n}</b><span>locks so far</span></div><div><b class="big">${s.checked}</b><span>a day old, checked</span></div><div><b class="big">${s.checked ? Math.round(s.right / s.checked * 100) + "%" : "–"}</b><span>went the right way</span></div><div><b class="big ${s.avg < 0 ? "bad" : ""}">${s.checked ? pc(s.avg) : "–"}</b><span>average move a day on</span></div></div>
       <div class="bars">${s.rows.slice(-8).reverse().map((r) => `<div class="r"><b>${esc(r.coin)}</b><span>${r.side > 0 ? "▲ UP" : "▼ DOWN"} · ${r.n || "?"} of ${r.of || 6} · ${new Date(r.at).toLocaleDateString("en", { month: "short", day: "numeric" })}</span><span class="${r.move === null ? "" : r.move > 0 ? "good" : "bad"}">${r.move === null ? "checks in a day" : pc(r.move)}</span></div>`).join("")}</div>
       <p class="note">Moves are before costs, a day after each lock. A short record says little; it gets more telling as locks add up.</p>`;
  }
  // Following locks: each new lock opens a trade on the Trade tab at the live price, sized by its Steady or Big bets mode. Pretend
  // money, unless real money is switched on there (it's off each time the page opens). Never a second trade on the same coin.
  async function followLock(c, side) {
    if (!cfg.follow) return; const x = X(), call = x && x.call(); if (!call || !window.CrashTrade) return;
    const id = tradeId(c);
    try { const l = await P.live(call, [id]); const p = l[id] && l[id].price; if (!p) return; const r = window.CrashTrade.follow(id, side, `The brain locked on ${c}: ${Math.abs(net(votes[c], c))} of ${active().length} bots agreed.`, p); say(r); }
    catch (e) { say(`${c}  NO LIVE PRICE, SO NO TRADE`); }
  }
  function drawMine() {
    const m = cfg.mine, K = KINDS[m.kind];
    $("myOn").checked = m.on; $("myKind").value = m.kind;
    $("myNBox").hidden = !K.n; $("myXBox").hidden = !K.x;
    if (K.n) { $("myN").min = K.n[0]; $("myN").max = K.n[1]; $("myN").value = m.n; $("myNV").textContent = `${m.n} ${K.n[3]}`; }
    if (K.x) { $("myX").min = K.x[0]; $("myX").max = K.x[1]; $("myX").value = m.x; $("myXV").textContent = `${m.x}${K.x[3].startsWith("%") ? "" : ""} ${K.x[3]}`; }
    for (const b of $("mySide").children) b.setAttribute("aria-pressed", b.dataset.v === m.side);
    $("mySay").textContent = `It votes ${mineSay(m)}.`;
    // How the rule would have done on Bitcoin since 2018, after costs, 20% a trade, no leverage, an 8% stop.
    const bars = X() && X().bars("BTC");
    if (bars && bars.length > 400) {
      const w = mineWant(bars, m), r = C.follow(bars, w, C.tidy({ coin: "BTC", stake: 20, lev: 1, stop: 8 }), { from: C.FIRST, cash: 1000 }), yrs = (r.to - r.from) / (365 * 864e5);
      const py = Math.pow(Math.max(0.0001, r.end / 1000), 1 / yrs) - 1, dd = C.worstDrop(r.eq.map((x) => x.v)).drop;
      $("myTest").textContent = `On Bitcoin since 2018 (20% a trade, no leverage, 8% stop, costs in): ${py >= 0 ? "+" : "−"}${Math.abs(py * 100).toFixed(1)}% a year, worst ${Math.round(dd * 100)}% under its best, ${r.trades.length} trades. The Test tab's sealed year is the fairer check.`;
    } else $("myTest").textContent = "A quick check on Bitcoin's history shows here once Bitcoin has been read.";
  }
  function mineChanged() { drawMine(); drawNeurons(); $("nuSay").textContent = edit ? "Save changes to put this into the brain." : ""; }
  function drawCfg() {
    $("brBots").innerHTML = VOTERS.map((b) => `<button type="button" data-bot="${b}" aria-pressed="${!cfg.mute.includes(b)}">${esc(botName(b))}</button>`).join("");
    const n = total(); $("brNeed").innerHTML = Array.from({ length: n }, (_, k) => k + 1).filter((k) => k >= Math.min(2, n)).map((k) => `<button type="button" data-need="${k}" aria-pressed="${k === need()}">${k}</button>`).join("");
    $("brNeedSay").textContent = `It locks on when the votes add up to ${need()} of ${n}. A bot at 2x weight counts twice. Tap a bot on the wheel to change its weight.`;
    $("brFollow").checked = cfg.follow;
  }
  // Ask Claude: the question goes to Claude with what the brain knows right now (each coin's votes and why, the lock, the scoreboard).
  // It uses your Claude plan, nothing else. The answer is shown as plain text.
  let asking = null;
  async function ask(q) {
    q = String(q || "").trim().slice(0, 500); if (!q) return;
    const sample = await Promise.resolve().then(() => window.claude?.use?.("sample")).catch(() => null), out = $("brAnswer");
    if (!sample) { out.textContent = "Ask Claude isn't available in this view."; return; }
    if (asking) asking.abort(); asking = new AbortController();
    const x = X(), score = window.Desk.lockScore((x.state.brain && x.state.brain.locks) || [], barsOf);
    const coins = Object.keys(votes).map((c) => { const b = barsOf(c); return `${c}: net ${net(votes[c], c)} of ${active().length}; ` + VOTERS.map((k) => `${botName(k)} ${votes[c][k] > 0 ? "up" : votes[c][k] < 0 ? "down" : "out"}${cfg.mute.includes(k) ? " (muted)" : ""}${b ? " - " + why(c, b, k) : ""}`).join("; "); });
    const lockLine = shown ? `The brain is locked on ${shown.c} ${shown.side > 0 ? "UP" : "DOWN"}.` : "The brain hasn't locked on anything yet.";
    const prompt = `You are the assistant inside Crash Test, a phone app where six rule-based trading bots vote on 12 crypto coins from daily prices. Answer the owner's question in plain, friendly words, in under 120 words. Use only the data below. Don't promise profits or tell them what to buy; say what the numbers show, what could go wrong, and what in the app they could try (muting bots, the lock threshold, the Test tab's sealed year, Steady or Big bets). Costs are 0.1% each way plus borrowing at leverage.

${lockLine} It locks when ${need()} of ${active().length} voting bots agree.
Scoreboard: ${score.n} locks, ${score.checked} checked a day later, ${score.right} went the right way, average move ${(score.avg * 100).toFixed(2)}% before costs.
Votes:
${coins.join("\n")}

Question: ${q}`;
    out.textContent = "Thinking…"; $("brAsk").disabled = true;
    try { const r = await sample(prompt, { modelTier: "default", signal: asking.signal, onText: ({ text }) => { out.textContent = text; } }); out.textContent = r.text + (r.truncated ? " …" : ""); }
    catch (e) { out.textContent = e && e.code === "not_granted" ? "Ask Claude needs your OK. Tap Ask again and allow it when Claude asks." : e && e.code === "rate_limited" ? "Claude is busy. Try again in a minute." : e && e.name === "AbortError" ? "" : "Claude didn't answer just now. Try again."; }
    finally { $("brAsk").disabled = false; }
  }


  // ---- Neurons: the owner's own bots. The editor works on a draft (cfg.mine) until Save puts it in the brain.
  let edit = null, pickLine = null, sheet = null;
  function revote() { setVoters(); cfg.mute = cfg.mute.filter((x) => VOTERS.includes(x)); for (const c of Object.keys(votes)) { const b = barsOf(c); if (b) votes[c] = vote(c, b); } keepCfg(); drawMine(); drawCfg(); drawList(); drawNeurons(); }
  function drawNeurons() {
    const ns = cfg.neurons || [];
    $("nuList").innerHTML = ns.length ? ns.map((n) => `<div class="nurow${edit === n.id ? " on" : ""}"><button type="button" data-nedit="${n.id}"><b>${esc(n.name)}</b><span class="note">${esc(KINDS[n.kind].say)} · weight ${wOf(n.id)} · ${n.on ? "voting" : "resting"}</span></button></div>`).join("")
      : `<p class="note">No neurons yet. Build one below and it joins the wheel.</p>`;
    $("nuName").value = cfg.mine.name || ""; $("nuSave").textContent = edit ? "Save changes" : "Add to the brain"; $("nuDel").hidden = !edit;
    for (const b of $("nuW").children) b.setAttribute("aria-pressed", +b.dataset.w === (cfg.mine.w || 1));
    $("nuHead").textContent = edit ? `Editing ${botName(edit)}` : "New neuron";
  }
  function saveNeuron() {
    const ns = (cfg.neurons || []).slice(), d = cfg.mine, name = String($("nuName").value || "").replace(/[<>]/g, "").trim().slice(0, 20);
    if (!edit && ns.length >= 8) { $("nuSay").textContent = "The brain holds up to 8 neurons. Delete one to add another."; return; }
    const id = edit || "n" + (Math.max(0, ...ns.map((n) => +n.id.slice(1))) + 1);
    const n = { id, name: name || `Neuron ${id.slice(1)}`, on: d.on !== false, kind: d.kind, n: d.n, x: d.x, side: d.side };
    const i = ns.findIndex((x) => x.id === id); if (i >= 0) ns[i] = n; else ns.push(n);
    cfg.neurons = ns; cfg.w = Object.assign({}, cfg.w, { [id]: d.w || 1 }); edit = id;
    say(`NEURON ${short(id)} ${i >= 0 ? "CHANGED" : "WIRED IN"}: ${mineSay(n).toUpperCase()}`); $("nuSay").textContent = `${n.name} ${i >= 0 ? "is changed" : "is in the brain"}.`; revote();
  }
  function editNeuron(id) {
    const n = nOf(id); if (!n) return; edit = id; cfg.mine = { on: n.on, kind: n.kind, n: n.n, x: n.x, side: n.side, name: n.name, w: wOf(id) }; drawMine(); drawNeurons();
  }
  function delNeuron() {
    if (!edit) return; const b = $("nuDel"); if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Tap again to delete"; setTimeout(() => { delete b.dataset.sure; b.textContent = "Delete"; }, 3000); return; }
    delete b.dataset.sure; b.textContent = "Delete"; const gone = edit; cfg.neurons = cfg.neurons.filter((n) => n.id !== gone); const w = Object.assign({}, cfg.w); delete w[gone]; cfg.w = w;
    cfg.cut = cfg.cut.filter((x) => !x.endsWith(":" + gone)); for (const c of Object.keys(votes)) delete votes[c][gone]; say(`NEURON ${short(gone)} REMOVED`); edit = null; revote();
  }

  // ---- The inspector: tap a coin, a line or a bot on the wheel and this sheet shows what flows there and lets you change it.
  function openSheet(o) { sheet = o; pickLine = o.c && o.b ? { c: o.c, b: o.b } : null; drawSheet(); $("brSheet").hidden = false; }
  function closeSheet() { sheet = null; pickLine = null; $("brSheet").hidden = true; }
  function drawSheet() {
    if (!sheet) return; const el = $("brSheetIn");
    const wSeg = (b) => `<div class="seg" role="group" aria-label="Weight">${[0, 1, 2, 3].map((k) => `<button type="button" data-sw="${b}:${k}" aria-pressed="${k === 0 ? cfg.mute.includes(b) : !cfg.mute.includes(b) && wOf(b) === k}">${k === 0 ? "Off" : k + "x"}</button>`).join("")}</div>`;
    if (sheet.b && !sheet.c) {
      const b = sheet.b, rows = Object.keys(votes);
      el.innerHTML = `<h3>${esc(botName(b))}</h3><p class="note">${nOf(b) ? esc(mineSay(nOf(b))) : esc((C.BOTS[b] && C.BOTS[b].say) || "")}</p>
        <div class="row" style="font-weight:600;margin-top:10px">Weight in the vote</div>${wSeg(b)}
        <div class="row" style="font-weight:600;margin-top:12px">Lines it feeds (tap to cut or join)</div>
        <div class="coins">${rows.map((c) => `<button type="button" data-link="${esc(c)}:${b}" aria-pressed="${!isCut(c, b)}">${esc(c)} ${votes[c][b] > 0 ? "▲" : votes[c][b] < 0 ? "▼" : "·"}</button>`).join("")}</div>
        ${nOf(b) ? `<div class="acts"><button type="button" data-nedit="${b}">Edit this neuron</button></div>` : ""}`;
      return;
    }
    const c = sheet.c, v = votes[c], bars = barsOf(c); if (!v) { el.innerHTML = `<p class="note">${esc(c)} hasn't been read yet.</p>`; return; }
    const n = net(v, c), gap = need() - Math.abs(n);
    el.innerHTML = `<h3>${esc(c)} · net ${n > 0 ? "+" : ""}${n} of ${total()}</h3><p class="note">${gap <= 0 ? `Enough to lock ${n > 0 ? "up" : "down"}.` : `${gap} more ${gap === 1 ? "vote" : "votes"} to lock.`} Each line below is one bot's vote flowing into the brain. Cut a line to leave that bot out for ${esc(c)} only.</p>
      ${VOTERS.map((b) => `<div class="brline${pickLine && pickLine.b === b ? " hot" : ""}${isCut(c, b) ? " cut" : ""}"><div class="brlhead"><b class="${v[b] > 0 ? "good" : v[b] < 0 ? "bad" : ""}">${v[b] > 0 ? "▲" : v[b] < 0 ? "▼" : "·"} ${esc(botName(b))}</b><span class="note">${cfg.mute.includes(b) ? "off" : wOf(b) + "x"}</span>
        <label class="tog"><input type="checkbox" data-link="${esc(c)}:${b}" ${isCut(c, b) ? "" : "checked"}> Line on</label></div>
        <span class="note">${bars ? esc(why(c, bars, b)) : ""}</span><button type="button" class="lnk" data-sbot="${b}">Open ${esc(botName(b))}</button></div>`).join("")}
      <div class="acts"><button type="button" data-trade="${esc(tradeId(c))}">Trade ${esc(c)}</button>${P.COINS.includes(c) ? `<button type="button" data-test="${esc(c)}">Test ${esc(c)}</button>` : ""}<button type="button" data-inside="${esc(c)}">See it in Inside</button></div>`;
  }
  function sheetClick(e) {
    const t = e.target;
    if (t.closest("[data-close]") || t === $("brSheet")) { closeSheet(); return; }
    const sw = t.closest("[data-sw]"); if (sw) { const [b, k] = sw.dataset.sw.split(":"), kk = +k;
      if (kk === 0) { if (!cfg.mute.includes(b) && active().length <= 1) return; cfg.mute = cfg.mute.includes(b) ? cfg.mute : cfg.mute.concat([b]); }
      else { cfg.mute = cfg.mute.filter((x) => x !== b); cfg.w = Object.assign({}, cfg.w, { [b]: kk }); }
      say(`${short(b)} WEIGHT ${kk ? kk + "X" : "OFF"}`); keepCfg(); drawCfg(); drawList(); drawSheet(); return; }
    const ln = t.closest("[data-link]"); if (ln && ln.tagName !== "INPUT") { toggleLink(ln.dataset.link); return; }
    const sb = t.closest("[data-sbot]"); if (sb) { openSheet({ b: sb.dataset.sbot }); return; }
    const ne = t.closest("[data-nedit]"); if (ne) { closeSheet(); editNeuron(ne.dataset.nedit); setPane("bots"); return; }
    const ins = t.closest("[data-inside]"); if (ins) { openRow = ins.dataset.inside; closeSheet(); setPane("inside"); return; }
    const tr = t.closest("[data-trade]"), ts = t.closest("[data-test]"), x = X();
    if (tr) { closeSheet(); window.CrashTrade?.pick?.(tr.dataset.trade); location.hash = "#trade"; }
    if (ts && x) { closeSheet(); x.pickCoin(ts.dataset.test); location.hash = "#test"; }
  }
  function toggleLink(key) {
    const on = (cfg.cut || []).includes(key); cfg.cut = on ? cfg.cut.filter((x) => x !== key) : (cfg.cut || []).concat([key]).slice(-200);
    const [c, b] = key.split(":"); say(`LINE ${c} ← ${short(b)} ${on ? "JOINED" : "CUT"}`); keepCfg(); drawList(); drawSheet();
  }
  // ---- the crawler: every market, every 30 seconds while the Brain is open, in one call. Then bots on the biggest movers.
  async function crawlMarkets() {
    clearTimeout(crawlTimer); if (!on) return;
    const x = X(), call = x && x.call();
    if (call) {
      try {
        const now = Date.now(); W.add(CW, await P.all(call), now);
        eyes = W.movers(CW, now);
        for (const m of eyes) { kindOf[m.name] = m.kind; symOf[m.name] = m.symbol; }
        for (const a of W.alerts(eyes.slice(0, 40), said, now)) say(`CRAWLER  ${a.name}  ${a.why}`);
        drawCrawl();
        await agents(call, now);
      } catch (e) { $("brEyes").textContent = "The crawler couldn't read Vembit just now. It tries again in 30 seconds."; }
    }
    crawlTimer = setTimeout(crawlMarkets, 30000); nextCrawl = Date.now() + 30000;
  }
  // Puts the six bots on the six biggest movers outside the twelve coins: one market's daily prices per sweep, each kept for an hour.
  async function agents(call, now) {
    const top = eyes.filter((m) => !P.COINS.includes(m.name) && m.kind !== "fx" || (m.kind === "fx" && Math.abs(m.ch24 || 0) > 0.01)).filter((m) => !P.COINS.includes(m.name)).slice(0, 6);
    GROUPS[5].coins = top.map((m) => m.name).filter((n) => votes[n]);
    const due = top.find((m) => !moverAt[m.name] || now - moverAt[m.name] > 3600000);
    if (!due) return;
    moverAt[due.name] = now;
    try {
      const b = await P.recent(call, due.symbol, 300);
      if (b.length >= 120) { moverBars[due.name] = b; votes[due.name] = vote(due.name, b); GROUPS[5].coins = top.map((m) => m.name).filter((n) => votes[n]); const n = net(votes[due.name], due.name);
        say(`AGENTS ON ${due.name}  ${(W.KINDS[due.kind] || "").toUpperCase()} · ${active().map((k) => short(k) + (votes[due.name][k] > 0 ? "▲" : votes[due.name][k] < 0 ? "▼" : "·")).join(" ")} · NET ${n > 0 ? "+" : ""}${n}`); drawList(); }
    } catch (e) { /* next sweep */ }
  }
  function drawCrawl() {
    const moving = eyes.filter((m) => (m.m5 !== null && Math.abs(m.m5) >= 0.002) || Math.abs(m.ch24 || 0) >= 0.03).length, pc = (v) => (v === null || v === undefined ? "–" : (v >= 0 ? "+" : "−") + Math.abs(v * 100).toFixed(2) + "%");
    const kinds = {}; for (const m of eyes) kinds[m.kind] = (kinds[m.kind] || 0) + 1;
    $("brEyes").textContent = `Eyes on ${eyes.length} markets (${Object.keys(kinds).map((k) => `${kinds[k]} ${(W.KINDS[k] || k).toLowerCase()}`).join(", ")}). ${moving} moving now. Read once every 30 seconds while the Brain is open.`;
    const f = $("brKind").value;
    $("brCrawl").innerHTML = eyes.filter((m) => f === "all" || m.kind === f).slice(0, 12).map((m) => `<div class="brrow crawl"><b>${esc(m.name)}</b><span class="${(m.m5 || 0) < 0 ? "bad" : (m.m5 || 0) > 0 ? "good" : ""}">${pc(m.m5)} 5m</span><span class="note">${pc(m.m15)} 15m · ${pc(m.ch24)} 24h${m.top ? " · day's high" : m.bottom ? " · day's low" : ""}</span><span class="note">${esc(W.KINDS[m.kind])}</span></div>`).join("") || `<p class="note">Reading every market…</p>`;
  }


  // ---- the Brain's views: Live, Inside, Movers, Ask and Bots, one at a time under the wheel. The last one used is remembered.
  let pane = "live", openRow = null, inTimer = 0, nextCrawl = 0;
  const PANES = ["live", "inside", "movers", "ask", "bots"];
  function setPane(n) {
    pane = PANES.includes(n) ? n : "live"; try { localStorage.setItem("crash-brpane", pane); } catch (e) { /* not kept */ }
    for (const b of $("brTabs").children) b.setAttribute("aria-selected", b.dataset.pane === pane);
    for (const d of document.querySelectorAll("#view-brain > div[data-pane]")) d.hidden = d.dataset.pane !== pane;
    if (pane === "live" && shown) candles();
    if (pane === "movers") drawCrawl();
    clearInterval(inTimer); if (pane === "inside" && on) { drawInside(); inTimer = setInterval(drawInside, 1000); }
  }
  // Inside: what the brain is doing this second, every vote it holds, every Vembit call this page made, and everything it said.
  function drawInside() {
    if (!on || pane !== "inside") return;
    const x = X(), calls = (x && x.calls && x.calls()) || [], now = Date.now(), min = calls.filter((c) => now - c.t < 60000);
    const read = P.COINS.filter((c) => votes[c]).length, movers = GROUPS[5].coins.length, wait = Math.max(0, Math.round((nextCrawl - now) / 1000));
    const doing = !x || !x.call() ? "Waiting for Vembit" : crawling && read < P.COINS.length ? `Reading ${P.COINS.find((c) => !votes[c]) || "coins"}` : scanCoin ? `Scanning ${scanCoin}` : "Starting";
    const fig = (v, l) => `<div><b class="big">${esc(v)}</b><span>${esc(l)}</span></div>`;
    $("inNow").innerHTML = fig(doing, "doing now") + fig(`${read} of ${P.COINS.length}`, "coins read") + fig(movers, "movers voted on") + fig(eyes.length, "markets watched")
      + fig(`${min.length}`, "Vembit calls in the last minute") + fig(on ? `${wait}s` : "–", "next crawl") + fig(`${need()} of ${active().length}`, "bots must agree") + fig(speed ? speed + "x" : "Paused", "wheel speed");
    const lk = locked ? `It last locked on ${locked.coin} ${locked.side > 0 ? "up" : "down"} with ${Math.abs(locked.n)} of ${active().length} bots.` : "It hasn't locked on anything yet.";
    $("inDoing").textContent = `${lk} The wheel moves to the next coin every 1.6 seconds. Daily prices for each coin are kept for the visit; a mover's are read again after an hour. ${cfg.follow ? "Each lock opens a trade on the Trade tab." : "Locks don't trade: following is off in Bots."}`;
    const rows = Object.keys(votes).map((c) => ({ c, v: votes[c], n: net(votes[c], c) })).sort((a, b) => Math.abs(b.n) - Math.abs(a.n) || a.c.localeCompare(b.c));
    const cell = (v, m) => `<td class="${m ? "note" : v > 0 ? "good" : v < 0 ? "bad" : "note"}">${m ? "–" : v > 0 ? "▲" : v < 0 ? "▼" : "·"}</td>`;
    $("inGrid").innerHTML = !rows.length ? `<p class="note">No votes yet. They come in as each coin's daily prices are read.</p>` :
      `<table class="ingrid"><thead><tr><th>Coin</th>${VOTERS.map((b) => `<th title="${esc(botName(b))}">${short(b)}</th>`).join("")}<th>Net</th><th>Rule</th></tr></thead><tbody>` +
      rows.map((r) => {
        const gap = need() - Math.abs(r.n), st = gap <= 0 ? `<span class="lock">LOCK ${r.n > 0 ? "▲" : "▼"}</span>` : `${gap} more`, isOpen = openRow === r.c, b = isOpen && barsOf(r.c);
        return `<tr data-c="${esc(r.c)}" class="${isOpen ? "open" : ""}"><td><b>${esc(r.c)}</b>${P.COINS.includes(r.c) ? "" : " <span class=\"note\">mover</span>"}</td>${VOTERS.map((k) => cell(r.v[k], cfg.mute.includes(k))).join("")}<td class="${r.n > 0 ? "good" : r.n < 0 ? "bad" : ""}">${r.n > 0 ? "+" : ""}${r.n}</td><td>${st}</td></tr>`
          + (b ? `<tr class="why"><td colspan="${VOTERS.length + 3}">${VOTERS.map((k) => `<div class="brwhy${cfg.mute.includes(k) ? " muted" : ""}"><b class="${r.v[k] > 0 ? "good" : r.v[k] < 0 ? "bad" : ""}">${r.v[k] > 0 ? "▲" : r.v[k] < 0 ? "▼" : "·"} ${esc(botName(k))}${cfg.mute.includes(k) ? " (not voting)" : ""}</b><span>${esc(why(r.c, b, k))}</span></div>`).join("")}<p class="note">From ${b.length.toLocaleString("en")} daily candles; last close ${fmt(b[b.length - 1].c)}.</p></td></tr>` : "");
      }).join("") + `</tbody></table>`;
    const by = {}; for (const c of min) by[c.tool] = (by[c.tool] || 0) + 1;
    const bad = min.filter((c) => !c.ok && c.ms).length, avg = min.length ? Math.round(min.reduce((a, c) => a + c.ms, 0) / min.length) : 0;
    $("inCallsSay").textContent = min.length ? `${min.length} in the last minute from this page (${Object.keys(by).map((k) => `${by[k]} ${k.replace(/_/g, " ")}`).join(", ")}), about ${avg} ms each${bad ? `, ${bad} failed` : ""}. Vembit allows about 120 a minute for your whole account, bots included.` : "No Vembit calls in the last minute.";
    const tm = (t) => new Date(t).toLocaleTimeString("en", { hour12: false });
    $("inCalls").innerHTML = calls.slice(-12).reverse().map((c) => `<div class="incall"><span>${tm(c.t)}</span><span>${esc(c.tool)}</span><span>${c.ms ? c.ms + " ms" : "…"}</span><span class="${c.ok ? "good" : c.ms ? "bad" : ""}">${c.ok ? "✓" : c.ms ? "✕" : "…"}</span></div>`).join("");
    $("inLog").innerHTML = log.map((l) => `<div>${esc(l)}</div>`).join("") || "<div>NOTHING YET</div>";
  }
  // Tapping a coin on the wheel's left side opens Inside on that coin; tapping the wheel itself opens Inside.
  function tapCanvas(e) {
    const L = layout; if (!L) return; const r = $("brCanvas").getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const R = L.R || 40;
    for (let k = 0; k < VOTERS.length; k++) { const a = -Math.PI / 2 + k * 2 * Math.PI / VOTERS.length; if (Math.hypot(x - (L.bx + R * Math.cos(a)), y - (L.by + R * Math.sin(a))) < 16) { openSheet({ b: VOTERS[k] }); return; } }
    if (Math.hypot(x - L.bx, y - L.by) < R * 0.7) { setPane("inside"); return; }
    if (x < L.left - 50) { let best = null, d = 1e9; P.COINS.forEach((c, i) => { const dy = Math.abs(L.rowY(i) - y); if (dy < d) { d = dy; best = c; } }); if (best && d < 20) openSheet({ c: best }); return; }
    if (x < L.bx) { // the nearest line between a coin and the brain
      let best = null, d = 14;
      P.COINS.forEach((c, i) => { if (!votes[c]) return; const yy = L.rowY(i); VOTERS.forEach((b, k) => { const y0 = yy + (k - (VOTERS.length - 1) / 2) * 1.6; for (let q = 1; q <= 24; q++) { const [px, py] = at(q / 25, L.left - 50, y0, L.bx, L.by, 0.55), dd = Math.hypot(px - x, py - y); if (dd < d) { d = dd; best = { c, b }; } } }); });
      if (best) openSheet(best);
    }
  }
  let wired = false;
  function wire() {
    $("brKind").addEventListener("change", drawCrawl);
    $("brTabs").addEventListener("click", (e) => { const b = e.target.closest("[data-pane]"); if (b) setPane(b.dataset.pane); });
    $("brCanvas").addEventListener("click", tapCanvas);
    $("brSheet").addEventListener("click", sheetClick);
    $("brSheet").addEventListener("change", (e) => { const t = e.target.closest("input[data-link]"); if (t) toggleLink(t.dataset.link); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && sheet) closeSheet(); });
    $("nuSave").addEventListener("click", saveNeuron); $("nuDel").addEventListener("click", delNeuron);
    $("nuNew").addEventListener("click", () => { edit = null; cfg.mine = { on: true, kind: "avg", n: 50, x: 10, side: "both", name: "", w: 1 }; $("nuSay").textContent = ""; drawMine(); drawNeurons(); });
    $("nuList").addEventListener("click", (e) => { const b = e.target.closest("[data-nedit]"); if (b) editNeuron(b.dataset.nedit); });
    $("nuW").addEventListener("click", (e) => { const b = e.target.closest("[data-w]"); if (b) { cfg.mine = Object.assign({}, cfg.mine, { w: +b.dataset.w }); drawNeurons(); } });
    $("nuName").addEventListener("input", (e) => { cfg.mine = Object.assign({}, cfg.mine, { name: e.target.value }); });
    $("brLog").addEventListener("click", () => setPane("inside"));
    $("brLog").addEventListener("keydown", (e) => { if (e.key === "Enter") setPane("inside"); });
    $("inGrid").addEventListener("click", (e) => { const t = e.target.closest("tr[data-c]"); if (!t) return; openRow = openRow === t.dataset.c ? null : t.dataset.c; drawInside(); });
    $("myOn").addEventListener("change", (e) => { cfg.mine = Object.assign({}, cfg.mine, { on: e.target.checked }); mineChanged(); });
    $("myKind").addEventListener("change", (e) => { const K = KINDS[e.target.value]; cfg.mine = Object.assign({}, cfg.mine, { kind: e.target.value, n: K.n ? K.n[2] : cfg.mine.n, x: K.x ? K.x[2] : cfg.mine.x }); mineChanged(); });
    for (const id of ["myN", "myX"]) $(id).addEventListener("input", (e) => { cfg.mine = Object.assign({}, cfg.mine, { [id === "myN" ? "n" : "x"]: +e.target.value }); mineChanged(); });
    $("mySide").addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (b) { cfg.mine = Object.assign({}, cfg.mine, { side: b.dataset.v }); mineChanged(); } });
    $("brAskForm").addEventListener("submit", (e) => { e.preventDefault(); ask($("brQ").value); });
    $("brQuick").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { $("brQ").value = b.textContent; ask(b.textContent); } });
    $("brBots").addEventListener("click", (e) => { const b = e.target.closest("[data-bot]"); if (!b) return; const k = b.dataset.bot, m = cfg.mute.includes(k); if (!m && active().length <= 1) return; cfg.mute = m ? cfg.mute.filter((x) => x !== k) : cfg.mute.concat([k]); keepCfg(); drawCfg(); drawList(); });
    $("brFollow").addEventListener("change", (e) => { cfg.follow = e.target.checked; keepCfg(); say(cfg.follow ? "FOLLOWING LOCKS INTO THE TRADE TAB" : "STOPPED FOLLOWING LOCKS"); });
    $("brNeed").addEventListener("click", (e) => { const b = e.target.closest("[data-need]"); if (!b) return; cfg.need = +b.dataset.need; keepCfg(); drawCfg(); });
    $("brSpeed").addEventListener("click", (e) => { const b = e.target.closest("[data-s]"); if (!b) return; speed = +b.dataset.s; for (const x of $("brSpeed").children) x.setAttribute("aria-pressed", x === b); });
    $("brPickGo").addEventListener("click", () => { if (shown) { window.CrashTrade?.pick?.(tradeId(shown.c)); location.hash = "#trade"; } });
    $("brList").addEventListener("click", (e) => {
      const t = e.target.closest("[data-trade]"), s = e.target.closest("[data-test]"), x = X();
      if (t) { window.CrashTrade?.pick?.(t.dataset.trade); location.hash = "#trade"; }
      if (s && x) { x.pickCoin(s.dataset.test); location.hash = "#test"; }
    });
  }
  window.CrashBrain = {
    show(yes) {
      if (!wired) { wired = true; wire(); drawLog(); }
      if (yes) { loadCfg(); drawCfg(); drawScore(); drawMine(); drawNeurons(); }
      on = yes; if (!yes) { clearInterval(inTimer); return; }
      let p0 = "live"; try { p0 = localStorage.getItem("crash-brpane") || "live"; } catch (e) { /* none kept */ } setPane(p0);
      t0 = performance.now(); if (!raf) raf = requestAnimationFrame(frame);
      const x = X(); if (x && x.state.desk && window.Desk) { const eq = window.Desk.equity(window.Desk.tidy(x.state.desk), {}); $("brBal").textContent = "$" + eq.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " PRETEND"; }
      crawl(); crawlMarkets();
    },
    votes: () => votes,
  };
}
