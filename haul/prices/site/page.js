/*
 * The real-time price window: the clock, the lines to each source, and the top of the page.
 * feed.js reads the prices, tiles.js draws what's on your grid, and board.js lets you change it. haul.js keeps what Haul and the Trading
 * Desk hand over.
 * It asks for prices and for the time, and nothing else. Nothing here can see an account or place an order.
 */
"use strict";
(() => {
  const F = window.Feed, M = window.Sums, L = window.Link, $ = (id) => document.getElementById(id), put = (e, t) => { if (e.textContent !== t) e.textContent = t; };
  const calm = matchMedia("(prefers-reduced-motion:reduce)"), mouse = matchMedia("(hover:hover)");
  const SRC = { vembit: "Vembit", binance: "Binance", coinbase: "Coinbase" }, IDS = Object.keys(SRC), KINDS = { coin: "Coins", metal: "Metals and oil", index: "Indexes", money: "Currencies" };
  const ALL = new Set(Object.values(F.Names).flat().map((x) => x[0])), QUICK = F.Names.coin.slice(0, 11).map((x) => x[0]).concat("XAUUSD"), MOST = 24; // Vembit takes 24 markets on one line
  const GRACE = 3000; // a dropped line gets this long to come back before the page says anything
  const tag = (s) => (F.coin(s) ? F.short(s) : F.name(s)), two = (n) => String(n).padStart(2, "0"), esc = (t) => String(t).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const time = (at) => { const d = new Date(at), h = d.getHours(); return `${h % 12 || 12}:${two(d.getMinutes())}:${two(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, "0")} ${h < 12 ? "a.m." : "p.m."}`; };

  // ---------------------------------------------------------------- the clock
  // Every time on the page is a good clock's. If none can be reached, Vembit's own stamps put the page about right, and no delay is claimed.
  const clock = F.clock(), CLOCKS = [["/clock", (t) => +t], ["https://data-api.binance.vision/api/v3/time", (t) => JSON.parse(t).serverTime]]; let guess = null, noClock = false;
  const off = () => { const o = clock.off(); return o === null ? guess || 0 : o; }, now = () => Date.now() + off();
  async function setClock(times) {
    for (const [url, read] of CLOCKS) try {
      for (let i = 0; i < times; i++) { const sent = Date.now(), r = await fetch(url, { cache: "no-store" }); if (!r.ok) throw new Error("no time"); const said = read(await r.text()), back = Date.now(); if (!(said > 1e12)) throw new Error("no time"); clock.add(sent, said, back); }
      break;
    } catch (e) { /* try the next one */ }
    noClock = clock.off() === null; $("noclock").hidden = !noClock;
  }

  // ---------------------------------------------------------------- the sources
  let sym = "", who = "vembit", show = "vembit", awake = false, hears = false, tired = false, dirty = true, board = null;
  const vembit = new Map(), S = {}; // each market's last few minutes are kept, on the page or not
  const book = (s) => { let b = vembit.get(s); if (!b) vembit.set(s, (b = { k: F.track(), at: 0, ch: 0, dir: 0, lit: 0 })); return b; };
  const ask = window.Ask.start({ get: (u) => fetch(u, { cache: "no-store" }), now, changed: () => soon() });
  function got(s, k, p, at, live) {
    const here = Date.now(), dir = k.add(+p.toFixed(F.places(p)), at); // only changes you can see
    if (clock.off() === null) guess = Math.max(guess === null ? -Infinity : guess, at - here);
    if (live && k === s.k) { const late = clock.late(at, here); if (late !== null) { s.late.push([here, late]); if (s.late.length > 60) s.late.shift(); } }
    dirty = true; return dir;
  }
  function source(id, quiet, tracks, dial, data, told = () => {}) {
    const s = { id, k: F.track(), late: [], state: "calling", down: Date.now(), link: null, coins: [] }; // down: since when it's said nothing
    s.link = F.link({ quiet, dial, data: (t) => data(s, t), say: (state, heard) => { s.state = state; if (state === "live") s.down = 0; else { if (!s.down) s.down = heard; for (const k of tracks(s)) k.cut(heard + off()); } told(state === "live"); dirty = true; } });
    return s;
  }
  const dialer = (url, hello) => (on) => { const w = new WebSocket(url); w.onopen = () => { if (hello) w.send(JSON.stringify(hello)); }; w.onmessage = (e) => on.data(e.data); w.onclose = w.onerror = () => on.drop(); return () => { w.onclose = w.onerror = w.onmessage = null; w.close(); }; };
  // What Haul opened this page with, if it did, and what the Trading Desk did. Each is kept in this browser and sent nowhere.
  const kept = (key) => window.Haul.start({ keep: { get: () => localStorage.getItem(key), set: (t) => localStorage.setItem(key, t) }, now: () => Date.now(), known: (s) => ALL.has(s) }), haul = kept("haul.v1"), desk = kept("desk.v1"), half = (s) => haul.half(s) || desk.half(s);
  // Vembit is asked for the ticker's markets, then the one at the top, the ones you have a trade in, the ones on your tiles, and the last few others you picked.
  let pins = [], more = [], asked = [], snap = false; // snap: the first message is every market as it stands, so its times aren't delays
  const need = () => QUICK.concat(sym, haul.markets(), desk.markets(), pins), wanted = () => [...new Set(need().concat(more.slice().reverse()))].filter(Boolean).slice(0, MOST);
  S.vembit = source("vembit", 3000, () => [...vembit.values()].map((b) => b.k),
    (on) => { asked = wanted(); const es = new EventSource("/stream?s=" + asked.join(",")); es.addEventListener("snap", (e) => { snap = true; on.data(e.data); snap = false; }); es.onmessage = (e) => on.data(e.data); es.onerror = () => on.drop(); return () => es.close(); },
    (s, text) => { const L = F.read.vembit(text); for (const x of L) { const b = book(x.s), d = got(s, b.k, x.p, x.at, !snap && x.at > b.at); b.at = Math.max(b.at, x.at); b.ch = x.ch; if (d) { b.dir = d; b.lit = Date.now(); } ask.price(x.s, x.p, x.at); board.heard(x.s, x.p); for (const from of [haul, desk]) { const over = from.heard(x.s, x.p); if (over.length) board.met(over, from); } } if (!awake) beat(); return L.length > 0; });
  function hear() { const n = need(); if (hears && wanted().some((s) => n.includes(s) && !asked.includes(s))) { S.vembit.link.rest(); S.vembit.link.wake(); } }

  // Who's buying and selling, for every coin a line to Binance is bringing in.
  const flows = new Map(), flow = (s) => { let f = flows.get(s); if (!f) flows.set(s, (f = M.flow())); return f; }, sold = new Map(F.Names.coin.map(([s]) => [F.pair(s).binance, s]));
  // One line to Binance for some coins' trades. Even Bitcoin can go fifteen seconds without one on a slow evening, so Bitcoin's ticker comes
  // along too: that speaks every second or two whatever happens, so when it goes silent the line has dropped.
  function trades(id, coins, heard, tracks) {
    const names = coins.map((s) => F.pair(s).binance), low = ["btcusdt@miniTicker", ...names.map((n) => n.toLowerCase() + "@aggTrade")].join("/");
    const s = source(id, 5000, tracks, dialer("wss://data-stream.binance.vision/stream?streams=" + low), (me, t) => { const x = F.read.binance(t), m = x && sold.get(x.s); if (m) { flow(m).add(x.at, x.usd, x.buy); heard(me, m, x); } return !!x || t.includes("@miniTicker"); }, (on) => { for (const c of s.coins) if (on) flow(c).open(now()); else flow(c).shut(); });
    s.coins = coins; return s;
  }
  const nobody = (id) => ({ id, k: F.track(), late: [], state: "none", down: 0, link: null, coins: [] }), drop = (s) => { if (s && s.link) s.link.rest(); };
  function exchanges(s) {
    for (const id of ["binance", "coinbase"]) { drop(S[id]); S[id] = nobody(id); } const p = F.pair(s); if (!p) return;
    if (p.binance) S.binance = trades("binance", [s], (me, m, x) => got(me, me.k, x.p * p.x, x.at, true), (me) => [me.k]);
    S.coinbase = source("coinbase", 5000, (me) => [me.k], dialer("wss://ws-feed.exchange.coinbase.com", { type: "subscribe", product_ids: [p.coinbase], channels: ["matches", "heartbeat"] }),
      (me, t) => { const x = F.read.coinbase(t); if (!x) return false; if (x.none) return "none"; if (x.p) got(me, me.k, x.p * p.x, x.at, !x.old); return true; });
    if (awake) for (const id of ["binance", "coinbase"]) if (S[id].link) S[id].link.wake();
  }
  // A second line, for tiles that count another market's trades. It stays a little while after the last one is out of sight.
  let extra = null; const looked = new Map();
  function extras() {
    const t = Date.now(), need = [...looked].filter(([s, at]) => t - at < 15000 && !S.binance.coins.includes(s)).map((x) => x[0]).sort(); if (need.join() === (extra ? extra.coins.join() : "")) return;
    drop(extra); extra = need.length ? trades("extra", need, () => {}, () => []) : null; if (extra && awake) extra.link.wake();
  }

  const isUp = (id) => S[id].state === "live" && S[id].k.last(), isDown = (id) => S[id].down > 0 && Date.now() - S[id].down > GRACE;
  // Whose price is the big one: the one you picked, or the next one that's working while that's down.
  function choose() { if (S[who].state === "none") who = "vembit"; const next = isUp(who) || !isDown(who) ? who : IDS.find(isUp) || who; if (next === show) return; show = next; dirty = true; }
  const delay = (s) => { const t = Date.now() - 5000, L = s.late.filter((x) => x[0] > t).map((x) => x[1]).sort((a, b) => a - b); return L.length ? L[L.length >> 1] : s.late.length ? s.late[s.late.length - 1][1] : null; };

  // ---------------------------------------------------------------- the market at the top
  function go(s) {
    if (s === sym) return; sym = s; if (!F.coin(s)) who = "vembit"; show = who; big.text = ""; tape.unit = 0; dirty = true;
    S.vembit.k = book(s).k; S.vembit.late = []; if (!QUICK.includes(s)) more = more.filter((x) => x !== s).concat(s).slice(-8); hear(); exchanges(s); history.replaceState(null, "", "#" + s); $("pick").value = s;
    for (const b of $("strip").children) { const on = b.dataset.s === s; b.setAttribute("aria-pressed", String(on)); if (on) $("strip").scrollTo({ left: b.offsetLeft - ($("strip").clientWidth - b.offsetWidth) / 2, behavior: calm.matches ? "auto" : "smooth" }); }
    if (board) board.retop();
  }
  const big = { text: "", p: 0, from: "" };
  function price() {
    const l = S[show].k.last(), box = $("price"); if (!l) { put(box, ""); big.text = ""; return; }
    const t = F.px(l.p); if (t === big.text && big.from === show) return;
    const [same, part] = big.text && big.from === show ? F.split(big.text, t) : [t, ""]; box.innerHTML = same + (part ? `<span class="${l.p > big.p ? "up" : "dn"}">${part}</span>` : ""); big.text = t; big.p = l.p; big.from = show;
  }
  const picks = QUICK.map((s) => { const b = document.createElement("button"); b.type = "button"; b.dataset.s = s; b.innerHTML = `<b>${esc(tag(s))}</b><span></span><i></i>`; b.onclick = () => go(s); $("strip").append(b); return { s, p: b.children[1], c: b.children[2] }; });
  function strip() {
    const t = Date.now();
    for (const x of picks) { const b = vembit.get(x.s), l = b && b.k.last(); if (!l) continue; put(x.p, F.px(l.p)); const c = t - b.lit < 700 ? (b.dir > 0 ? "up" : "dn") : ""; if (x.p.className !== c) x.p.className = c; put(x.c, `${b.ch < 0 ? "▼" : "▲"}${Math.abs(b.ch).toFixed(1)}%`); x.c.className = b.ch < 0 ? "dn" : "up"; }
  }
  function stamp() {
    const s = S[show], l = s.k.last(), box = $("stamp"), mine = SRC[who]; let h;
    const cut = S[who].k.last() ? `${mine}'s stream dropped` : `${mine}'s stream isn't answering`, dead = IDS.every((id) => S[id].state === "none" || isDown(id));
    if (tired) h = `<b>Paused.</b> Nobody has touched this page for ${board.armed() ? "12 hours" : "an hour"}, so it stopped using your data${board.armed() ? ", and your alert can't ring" : ""}. Tap anywhere to carry on.`;
    else if (!l) h = dead ? "No prices are getting through. Check your connection. This page keeps trying by itself." : `Connecting to ${mine}…`;
    else {
      const old = now() - l.at > 600000, d = delay(s), when = `<time>${old ? new Date(l.at).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" }) + ", " : ""}${time(l.at)}</time>`, took = d === null || old ? "" : `Took ${d.toLocaleString("en-US")} ms to get here.`;
      if (dead) h = `<b>No prices are getting through.</b> The last one came at ${when}<br>This page keeps trying by itself.`;
      else h = `<b>${SRC[show]}'s price</b> at ${when}<br>${show !== who ? `${took} ${cut}, so this is ${SRC[show]} until it's back.` : old && !F.coin(sym) ? "It hasn't changed since, so this market looks closed." : took || "&nbsp;"}`;
    }
    if (box.said !== h) { box.said = h; box.innerHTML = h; }
  }

  // ---------------------------------------------------------------- drawing, and the tape measure under the price
  const C = {}, GAP = 10, tape = { v: 0, from: 0, to: 0, at: 0, unit: 0, sig: "" }, face = (g, w, s) => { g.font = `${w} ${s}px Archivo,system-ui,sans-serif`; g.font = `${w} condensed ${s}px Archivo,system-ui,sans-serif`; };
  const dec = (step) => Math.max(0, -Math.floor(Math.log10(step) + 1e-9)); // how many decimals a round step needs
  function sheet(cv) { const W = cv.clientWidth, H = cv.clientHeight, D = Math.min(3, devicePixelRatio || 1); if (cv.width !== Math.round(W * D) || cv.height !== Math.round(H * D)) { cv.width = Math.round(W * D); cv.height = Math.round(H * D); } const g = cv.getContext("2d"); g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, W, H); return { g, W, H, D }; }
  function colours() { const e = document.createElement("i"); document.body.append(e); for (const n of ["bg", "ink", "mute", "rule", "line", "stripe", "edge", "act", "up", "dn"]) { e.style.color = `var(--${n})`; C[n] = getComputedStyle(e).color; } e.remove(); }
  function blade() {
    const l = S[show].k.last(), t = Date.now(); if (!l) { if (tape.sig) { sheet($("ticks")); tape.sig = ""; } return; }
    if (!tape.unit) { tape.unit = F.step((E.toll(sym, l.p) || F.fee(l.p)) * 2, 40); tape.v = tape.from = tape.to = l.p; } // about the fee from one edge of a phone to the other
    if (l.p !== tape.to) { tape.from = tape.v; tape.to = l.p; tape.at = t; }
    const k = calm.matches ? 1 : Math.min(1, (t - tape.at) / 260); tape.v = k < 1 ? tape.from + (tape.to - tape.from) * (1 - (1 - k) ** 3) : tape.to;
    const cv = $("ticks"), sig = [cv.clientWidth, tape.v, tape.unit].join(); if (sig === tape.sig) return; tape.sig = sig;
    const { g, W, H } = sheet(cv), u = tape.unit, mid = W / 2, far = (mid + 60) / GAP; g.fillStyle = "#fff"; g.textAlign = "center"; face(g, 700, 15);
    for (let i = Math.ceil(tape.v / u - far); i <= tape.v / u + far; i++) { const x = mid + (i - tape.v / u) * GAP, ten = i % 10 === 0, h = ten ? 24 : i % 5 === 0 ? 16 : 10; g.fillRect(x - (ten ? 1 : 0.5), H - h, ten ? 2 : 1, h); if (ten) g.fillText(F.px(i * u, dec(u * 10)), x, H - 30); }
  }

  // ---------------------------------------------------------------- a word at the bottom of the screen, a bell, and a lamp
  let fade = 0, unseen = null; // unseen: starts the countdown on one that came while nobody was looking
  function toast(text, ms = 5000, act, label = "Undo") {
    const box = $("toast"), shut = () => { clearTimeout(fade); unseen = null; box.hidden = true; }; clearTimeout(fade); box.innerHTML = "<span></span>"; put(box.firstChild, text); const b = document.createElement("button"); b.type = "button"; put(b, act ? label : "OK"); b.onclick = () => { shut(); if (act) act(); }; box.append(b); box.hidden = false; unseen = () => { unseen = null; fade = setTimeout(shut, ms); }; if (document.visibilityState !== "hidden") unseen();
  }
  // Made here, not played from a file. A browser only allows sound once you've touched the page.
  let air = null; const bell = {
    ready() { const A = window.AudioContext || window.webkitAudioContext; if (!air && A) air = new A(); if (air && air.state === "suspended") air.resume().catch(() => {}); },
    ring(times) { this.ready(); if (!air) return; for (let i = 0; i < times; i++) for (const [hz, at] of [[880, 0], [1175, 0.16]]) { const o = air.createOscillator(), g = air.createGain(), t = air.currentTime + i * 0.7 + at; o.frequency.value = hz; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4); o.connect(g).connect(air.destination); o.start(t); o.stop(t + 0.45); } },
  };
  // Keeps the screen on while an alert is waiting, where the browser allows it.
  let lit = null, asking = false;
  async function lamp() {
    if (!board || asking || !navigator.wakeLock) return; const want = board.armed() && document.visibilityState !== "hidden"; if (want === !!lit) return; asking = true;
    try { if (want) { const l = (lit = await navigator.wakeLock.request("screen")); l.addEventListener("release", () => { if (lit === l) lit = null; }); } else { const l = lit; lit = null; await l.release(); } } catch (e) { lit = null; asking = false; return; } asking = false; lamp();
  }

  // ---------------------------------------------------------------- one loop draws it all, and only while you're looking
  let slow = 0, touched = Date.now(), again = 0, pulse = 0, beaten = 0; const soon = () => { slow = 0; dirty = true; }, patience = () => (board.armed() ? 12 : 1) * 3600000;
  const nod = () => { if (!tired && Date.now() - touched > patience()) { tired = true; stamp(); look(); } return tired; };
  // What goes on in a tab you can't see, when something has to ring: a timer drives it, and so does every price from Vembit, because a browser slows timers down in there.
  function beat() { const t = Date.now(); if (t - beaten < 1000 && t >= beaten) return; beaten = t; for (const from of [haul, desk]) from.beat(isUp("vembit") && !isDown("vembit")); board.beat(); ask.step(); }
  function frame() {
    if (!awake || nod()) return; const t = Date.now(), news = dirty; requestAnimationFrame(frame);
    if (t - slow >= 250 || t < slow) { slow = t; choose(); strip(); stamp(); board.slow(); beat(); extras(); ask.step(); }
    if (dirty) { dirty = false; price(); strip(); stamp(); }
    blade(); board.draw(t, news);
  }
  // A phone hangs up when its screen goes off. A computer left on would go on using data, so after an hour with no touch this stops
  // by itself. An alert gets twelve, and goes on listening to Vembit in a tab you can't see.
  function look() {
    if (!board) return; const on = document.visibilityState !== "hidden" && !tired, ear = on || (!tired && board.armed()); if (on === awake && ear === hears) return; const back = on && !awake;
    if (on !== awake) { awake = on; for (const s of [S.binance, S.coinbase, extra]) if (s && s.link) { if (on && s.down) s.down = Date.now(); s.link[on ? "wake" : "rest"](); } }
    if (ear !== hears) { hears = ear; if (ear && S.vembit.down) S.vembit.down = Date.now(); S.vembit.link[ear ? "wake" : "rest"](); clearInterval(again); clearInterval(pulse); if (ear) { again = setInterval(() => { if (!nod()) setClock(noClock ? 4 : 1); }, 60000); pulse = setInterval(() => { if (!awake && !nod()) beat(); }, 5000); } }
    if (back) { setClock(4); ask.stale(); dirty = true; requestAnimationFrame(frame); }
  }

  // ---------------------------------------------------------------- what the tiles are handed
  const E = {
    C, face, sheet, dec, time, tag, now, ask, go, soon, toast, bell, lamp: () => { look(); lamp(); }, calm, mouse, IDS, SRC, S, isDown, delay, book, top: () => sym, shade: () => C.ink,
    k: (s) => (s === sym ? S[show].k : book(s).k), show: (s) => (s === sym ? show : ""), who: (s = sym) => (s === sym ? who : ""), from(id) { who = show = id; dirty = true; },
    flow(s) { const p = F.pair(s); if (!p || !p.binance) return null; looked.set(s, Date.now()); return flow(s); }, follow(l) { pins = l.filter((s) => !QUICK.includes(s)); hear(); },
    has: (s) => ALL.has(s), haul, desk, toll: (s, p) => F.toll(s, p, half(s)), its: (s) => (half(s) ? "gap" : "fee"),
    // Where Haul is, with something for it to do: its own page, or the Trading Desk, which has Haul inside it. It's whichever opened this page last.
    home(text) { const [d] = [haul.get(), desk.get()].filter((x) => x && x.id).sort((a, b) => b.came - a.came), u = d ? L.page(d.id) : ""; return u && `${u}#${text}`; },
  };

  // ---------------------------------------------------------------- what you can touch
  $("pick").innerHTML = Object.keys(KINDS).map((k) => `<optgroup label="${KINDS[k]}">${F.Names[k].map(([s, n]) => `<option value="${esc(s)}">${esc(n)}${k === "coin" ? ` (${esc(F.short(s))})` : ""}</option>`).join("")}</optgroup>`).join("");
  $("pick").onchange = (e) => go(e.target.value);
  // The address is a market, or it's what Haul or the Desk opened this page with. That's read once, and then it's only the market again. True if there's something new.
  function arrive() { const t = location.hash.slice(1), o = L.open(t), { sym: s, news } = (o && o.desk ? desk : haul).take(t); go(s || "BTCUSD"); history.replaceState(null, "", "#" + sym); return news; }
  // Haul opens a new tab each time, so there may be several of this page. What one of them hears, or what you change in it, the others pick up.
  const catchUp = () => { haul.sync(); desk.sync(); board.sync(); dirty = true; };
  const here = () => { touched = Date.now(); if (board.armed()) bell.ready(); if (tired) { tired = false; look(); } };
  colours(); const news = arrive(); board = window.Board.start(E, QUICK); if (news) board.arrived();
  for (const e of ["pointerdown", "keydown", "wheel", "touchmove"]) addEventListener(e, here, { passive: true, capture: true });
  addEventListener("hashchange", () => { if (arrive()) { tape.unit = 0; board.arrived(); } }); addEventListener("storage", (e) => { if (["haul.v1", "desk.v1", "grid.v1"].includes(e.key)) catchUp(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState !== "hidden") { catchUp(); here(); if (unseen) unseen(); } look(); lamp(); });
  const paint = () => { colours(); tape.sig = ""; dirty = true; }; matchMedia("(prefers-color-scheme:dark)").addEventListener("change", paint); addEventListener("resize", paint); if (document.fonts && document.fonts.ready) document.fonts.ready.then(paint);
  look();
})();
