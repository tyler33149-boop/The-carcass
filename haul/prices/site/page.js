/*
 * The real-time price window. feed.js reads the prices and knows what they mean; this puts them on the page.
 * It asks for prices and for the time, and nothing else. Nothing here can see an account or place an order.
 */
"use strict";
(() => {
  const F = window.Feed, $ = (id) => document.getElementById(id), put = (e, t) => { if (e.textContent !== t) e.textContent = t; };
  const calm = matchMedia("(prefers-reduced-motion:reduce)"), mouse = matchMedia("(hover:hover)");
  const SRC = { vembit: "Vembit", binance: "Binance", coinbase: "Coinbase" }, IDS = Object.keys(SRC), KINDS = { coin: "Coins", metal: "Metals and oil", index: "Indexes", money: "Currencies" };
  const ALL = new Set(Object.values(F.Names).flat().map((x) => x[0])), QUICK = F.Names.coin.slice(0, 11).map((x) => x[0]).concat("XAUUSD");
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
  let sym = "", who = "vembit", show = "vembit", awake = false, tired = false, dirty = true;
  const vembit = new Map(), S = {}, more = []; // Vembit is asked for the ticker's markets and the last few others you picked, and each one's last few minutes are kept
  const book = (s) => { let b = vembit.get(s); if (!b) vembit.set(s, (b = { k: F.track(), at: 0, ch: 0, dir: 0, lit: 0 })); return b; };
  function got(s, k, p, at, live) {
    const here = Date.now(), dir = k.add(+p.toFixed(F.places(p)), at); // only changes you can see
    if (clock.off() === null) guess = Math.max(guess === null ? -Infinity : guess, at - here);
    if (live && k === s.k) { const late = clock.late(at, here); if (late !== null) { s.late.push([here, late]); if (s.late.length > 60) s.late.shift(); } }
    dirty = true; return dir;
  }
  function source(id, quiet, tracks, dial, data) {
    const s = { id, k: F.track(), late: [], state: "calling", down: Date.now(), link: null }; // down: since when it's said nothing
    s.link = F.link({ quiet, dial, data: (t) => data(s, t), say: (state, heard) => { s.state = state; if (state === "live") s.down = 0; else { if (!s.down) s.down = heard; for (const k of tracks(s)) k.cut(heard + off()); } dirty = true; } });
    return s;
  }
  const dialer = (url, hello) => (on) => { const w = new WebSocket(url); w.onopen = () => { if (hello) w.send(JSON.stringify(hello)); }; w.onmessage = (e) => on.data(e.data); w.onclose = w.onerror = () => on.drop(); return () => { w.onclose = w.onerror = w.onmessage = null; w.close(); }; };
  let snap = false; // the first message is every market as it stands, so its times aren't delays
  S.vembit = source("vembit", 3000, () => [...vembit.values()].map((b) => b.k),
    (on) => { const es = new EventSource("/stream?s=" + QUICK.concat(more).join(",")); es.addEventListener("snap", (e) => { snap = true; on.data(e.data); snap = false; }); es.onmessage = (e) => on.data(e.data); es.onerror = () => on.drop(); return () => es.close(); },
    (s, text) => { const L = F.read.vembit(text); for (const x of L) { const b = book(x.s), d = got(s, b.k, x.p, x.at, !snap && x.at > b.at); b.at = Math.max(b.at, x.at); b.ch = x.ch; if (d) { b.dir = d; b.lit = Date.now(); } } return L.length > 0; });
  const nobody = (id) => ({ id, k: F.track(), late: [], state: "none", down: 0, link: null });
  function exchanges(p) {
    for (const id of ["binance", "coinbase"]) { if (S[id] && S[id].link) S[id].link.rest(); S[id] = nobody(id); }
    if (!p) return;
    // Bitcoin trades several times a second, so hearing it is how we know Binance's line is up while a quieter coin says nothing.
    const low = [...new Set(["btcusdt", p.binance.toLowerCase()])].map((x) => x + "@aggTrade").join("/");
    S.binance = source("binance", 5000, (s) => [s.k], dialer("wss://data-stream.binance.vision/stream?streams=" + low), (s, t) => { const x = F.read.binance(t); if (x && x.s === p.binance) got(s, s.k, x.p * p.x, x.at, true); return !!x; });
    S.coinbase = source("coinbase", 5000, (s) => [s.k], dialer("wss://ws-feed.exchange.coinbase.com", { type: "subscribe", product_ids: [p.coinbase], channels: ["matches", "heartbeat"] }),
      (s, t) => { const x = F.read.coinbase(t); if (!x) return false; if (x.none) return "none"; if (x.p) got(s, s.k, x.p * p.x, x.at, !x.old); return true; });
    if (awake) for (const id of ["binance", "coinbase"]) S[id].link.wake();
  }
  const isUp = (id) => S[id].state === "live" && S[id].k.last(), isDown = (id) => S[id].down > 0 && Date.now() - S[id].down > GRACE;
  // Whose price is the big one: the one you picked, or the next one that's working while that's down.
  function choose() {
    if (S[who].state === "none") { who = "vembit"; for (const e of $("from").querySelectorAll("input")) e.checked = e.value === who; }
    const next = isUp(who) || !isDown(who) ? who : IDS.find(isUp) || who; if (next === show) return; show = next; dirty = true;
  }
  const delay = (s) => { const t = Date.now() - 5000, L = s.late.filter((x) => x[0] > t).map((x) => x[1]).sort((a, b) => a - b); return L.length ? L[L.length >> 1] : s.late.length ? s.late[s.late.length - 1][1] : null; };

  // ---------------------------------------------------------------- the market
  function go(s) {
    if (s === sym) return; sym = s; if (!F.coin(s)) who = "vembit"; show = who; held = null; big.text = ""; view.on = false; tape.unit = 0; dirty = true;
    S.vembit.k = book(s).k; S.vembit.late = []; if (!QUICK.includes(s) && !more.includes(s)) { more.push(s); if (more.length > 8) more.shift(); if (awake) { S.vembit.link.rest(); S.vembit.link.wake(); } }
    exchanges(F.pair(s)); history.replaceState(null, "", "#" + s); $("pick").value = s; $("hold").setAttribute("aria-pressed", "false");
    for (const b of $("strip").children) { const on = b.dataset.s === s; b.setAttribute("aria-pressed", String(on)); if (on) $("strip").scrollTo({ left: b.offsetLeft - ($("strip").clientWidth - b.offsetWidth) / 2, behavior: calm.matches ? "auto" : "smooth" }); }
    for (const e of $("from").querySelectorAll("input")) e.checked = e.value === who;
  }

  // ---------------------------------------------------------------- the big price, the ticker and the stamp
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
    if (tired) h = `<b>Paused.</b> Nobody has touched this page for an hour, so it stopped using your data. Tap anywhere to carry on.`;
    else if (!l) h = dead ? "No prices are getting through. Check your connection. This page keeps trying by itself." : `Connecting to ${mine}…`;
    else {
      const old = now() - l.at > 600000, d = delay(s), when = `<time>${old ? new Date(l.at).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" }) + ", " : ""}${time(l.at)}</time>`, took = d === null || old ? "" : `Took ${d.toLocaleString("en-US")} ms to get here.`;
      if (dead) h = `<b>No prices are getting through.</b> The last one came at ${when}<br>This page keeps trying by itself.`;
      else h = `<b>${SRC[show]}'s price</b> at ${when}<br>${show !== who ? `${took} ${cut}, so this is ${SRC[show]} until it's back.` : old && !F.coin(sym) ? "It hasn't changed since, so this market looks closed." : took || "&nbsp;"}`;
    }
    if (box.said !== h) { box.said = h; box.innerHTML = h; }
  }

  // ---------------------------------------------------------------- the tape measure
  const GAP = 10, tape = { v: 0, from: 0, to: 0, at: 0, unit: 0, sig: "" }, face = (g, w, s) => { g.font = `${w} ${s}px Archivo,system-ui,sans-serif`; g.font = `${w} condensed ${s}px Archivo,system-ui,sans-serif`; };
  const dec = (step) => Math.max(0, -Math.floor(Math.log10(step) + 1e-9)); // how many decimals a round step needs
  function sheet(cv) { const W = cv.clientWidth, H = cv.clientHeight, D = Math.min(3, devicePixelRatio || 1); if (cv.width !== Math.round(W * D) || cv.height !== Math.round(H * D)) { cv.width = Math.round(W * D); cv.height = Math.round(H * D); } const g = cv.getContext("2d"); g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, W, H); return { g, W, H, D }; }
  function blade() {
    const l = S[show].k.last(), t = Date.now(); if (!l) { if (tape.sig) { sheet($("ticks")); tape.sig = ""; } return; }
    if (!tape.unit) { tape.unit = F.step(F.fee(l.p) * 2, 40); tape.v = tape.from = tape.to = l.p; } // about the fee from one edge of a phone to the other
    if (l.p !== tape.to) { tape.from = tape.v; tape.to = l.p; tape.at = t; }
    const k = calm.matches ? 1 : Math.min(1, (t - tape.at) / 260); tape.v = k < 1 ? tape.from + (tape.to - tape.from) * (1 - (1 - k) ** 3) : tape.to;
    const cv = $("ticks"), sig = [cv.clientWidth, tape.v, tape.unit].join(); if (sig === tape.sig) return; tape.sig = sig;
    const { g, W, H } = sheet(cv), u = tape.unit, mid = W / 2, far = (mid + 60) / GAP; g.fillStyle = "#fff"; g.textAlign = "center"; face(g, 700, 15);
    for (let i = Math.ceil(tape.v / u - far); i <= tape.v / u + far; i++) { const x = mid + (i - tape.v / u) * GAP, ten = i % 10 === 0, h = ten ? 24 : i % 5 === 0 ? 16 : 10; g.fillRect(x - (ten ? 1 : 0.5), H - h, ten ? 2 : 1, h); if (ten) g.fillText(F.px(i * u, dec(u * 10)), x, H - 30); }
  }

  // ---------------------------------------------------------------- the chart
  // Real changes only: the price stands until the next one, and time without a connection is left empty.
  let span = 60000, held = null, froze = null, finger = null; const NOW = 0.84, view = { on: false, lo: 0, hi: 0, tlo: 0, thi: 0, at: 0 }, C = {};
  const MARKS = { 15000: [[15, "15 s"], [10, "10 s"], [5, "5 s"]], 60000: [[60, "60 s"], [45, "45 s"], [30, "30 s"], [15, "15 s"]], 300000: [[300, "5 min"], [240, "4"], [180, "3"], [120, "2"], [60, "1 min"]] };
  // What's being looked at: the live track, or a copy that stands still while you hold it or have a finger on it.
  const live = () => ({ at: now(), k: S[show].k }), seen = () => held || froze || live();
  function grab() { const v = live(), k = F.track(); for (const [at, p] of v.k.list(v.at - F.LONG, v.at)) if (p === null) k.cut(at); else k.add(p, at); return { at: v.at, k }; }
  function colours() { const c = getComputedStyle(document.documentElement), e = document.createElement("i"); document.body.append(e); for (const n of ["bg", "ink", "mute", "rule", "line", "stripe", "edge", "act"]) { e.style.color = `var(--${n})`; C[n] = getComputedStyle(e).color; } e.remove(); return c; }
  function chart() {
    const cv = $("chart"); if (!cv.clientWidth) return; const { at: end, k } = seen(), from = end - span, L = k.list(from, end), { g, W, H } = sheet(cv); $("read").hidden = true;
    let p = null, lo = Infinity, hi = -Infinity; for (const [, v] of L) { p = v; if (v !== null) { if (v < lo) lo = v; if (v > hi) hi = v; } } if (hi < lo) return;
    const f = F.coin(sym) ? F.fee(p || hi) : 0, mid = p || (lo + hi) / 2; if (f) { lo = Math.min(lo, mid - f * 1.12); hi = Math.max(hi, mid + f * 1.12); } else if (hi - lo < mid * 2e-4) { lo = mid * (1 - 1e-4); hi = mid * (1 + 1e-4); }
    const pad = (hi - lo) * 0.07, t = Date.now(), key = sym + show; // the scale stays put until the price needs more room, or far less
    if (!view.on || view.key !== key) Object.assign(view, { on: true, key, lo: lo - pad, hi: hi + pad, tlo: lo - pad, thi: hi + pad }); else if (lo < view.tlo || hi > view.thi || view.thi - view.tlo > 1.5 * (hi - lo + 2 * pad)) { view.tlo = lo - pad; view.thi = hi + pad; }
    const e = calm.matches ? 1 : 1 - Math.exp(-(t - view.at) / 90); view.at = t; view.lo += (view.tlo - view.lo) * e; view.hi += (view.thi - view.hi) * e;
    const st = F.step(view.hi - view.lo, 6), d = dec(st), top = 6, foot = H - 28; g.textBaseline = "middle"; face(g, 700, 15); const tail = F.px(mid), side = Math.ceil(g.measureText(tail).width) + 18, plot = W - side, X = (at) => plot * NOW * (1 - (end - at) / span), Y = (v) => top + ((view.hi - v) / (view.hi - view.lo)) * (foot - top), y = Y(mid);
    // the scale
    face(g, 500, 14); g.textAlign = "left"; for (let i = Math.ceil(view.lo / st); i * st <= view.hi; i++) { const v = i * st, q = Y(v); g.fillStyle = C.rule; g.fillRect(0, Math.round(q), plot, 1); if (Math.abs(q - y) > 19 && q > 9) { g.fillStyle = C.mute; g.fillText(F.px(v, d), plot + 9, q); } }
    g.textAlign = "center"; g.fillStyle = C.mute; for (const [s, n] of MARKS[span]) { const x = X(end - s * 1000); g.textAlign = x < 14 ? "left" : "center"; g.fillText(n, Math.max(0, x), foot + 17); } g.textAlign = "center"; g.fillText(held ? "held" : "now", plot * NOW, foot + 17);
    // as far as the fee reaches
    if (f && p) {
      const a = Y(p + f), b = Y(p - f), x0 = plot * NOW; g.save(); g.beginPath(); g.rect(x0, a, plot - x0, b - a); g.clip(); g.strokeStyle = C.stripe; g.lineWidth = 6; for (let x = x0 - (b - a) - 20; x < plot + 20; x += 15) { g.beginPath(); g.moveTo(x, b + 2); g.lineTo(x + (b - a) + 4, a - 2); g.stroke(); } g.restore();
      g.strokeStyle = C.edge; g.lineWidth = 1; g.setLineDash([5, 4]); for (const q of [a, b]) { g.beginPath(); g.moveTo(0, Math.round(q) + 0.5); g.lineTo(plot, Math.round(q) + 0.5); g.stroke(); } g.setLineDash([]);
      const say = p >= 100 ? "$" + F.px(f, 2) : "0.04%"; face(g, 600, 14); g.textAlign = "left"; g.lineWidth = 5; g.lineJoin = "round"; g.strokeStyle = C.bg; g.fillStyle = C.mute; for (const [n, q] of [[`Up ${say} covers the fee`, a - 11], [`Down ${say} covers the fee`, b + 13]]) { g.strokeText(n, 1, q); g.fillText(n, 1, q); }
    }
    // the price
    g.beginPath(); let pen = false, y0 = 0; for (const [at, v] of L) { const x = X(Math.max(at, from)); if (v === null) { if (pen) g.lineTo(x, y0); pen = false; continue; } const q = Y(v); if (pen) { g.lineTo(x, y0); g.lineTo(x, q); } else g.moveTo(x, q); pen = true; y0 = q; } if (pen) g.lineTo(X(end), y0);
    g.strokeStyle = C.line; g.lineWidth = 2; g.lineJoin = "round"; g.stroke();
    if (p) { g.fillStyle = C.bg; g.beginPath(); g.arc(X(end), y, 7, 0, 7); g.fill(); g.fillStyle = C.line; g.beginPath(); g.arc(X(end), y, 5, 0, 7); g.fill(); g.fillStyle = "#12294b"; g.beginPath(); g.moveTo(plot, y); g.lineTo(plot + 7, y - 13); g.lineTo(W, y - 13); g.lineTo(W, y + 13); g.lineTo(plot + 7, y + 13); g.fill(); face(g, 700, 15); g.fillStyle = "#fff"; g.textAlign = "left"; g.fillText(tail, plot + 11, y + 1); }
    // your finger
    if (finger === null) return; const x = Math.max(0, Math.min(finger, plot * NOW)), at = end - (1 - x / (plot * NOW)) * span; let hit = null; for (const r of L) if (r[0] <= at) hit = r; if (!hit || hit[1] === null) return;
    g.fillStyle = C.ink; g.fillRect(Math.round(x), top, 1, foot - top); g.fillStyle = C.bg; g.beginPath(); g.arc(x, Y(hit[1]), 7, 0, 7); g.fill(); g.fillStyle = C.ink; g.beginPath(); g.arc(x, Y(hit[1]), 5, 0, 7); g.fill();
    const r = $("read"); r.hidden = false; put(r, `${F.px(hit[1])} since ${time(hit[0])}`); r.style.left = `${Math.max(0, Math.min(W - r.offsetWidth, x - r.offsetWidth / 2))}px`;
  }

  // ---------------------------------------------------------------- the sources, the changes, and what it's worth
  const rows = {};
  for (const id of IDS) { const l = document.createElement("label"); l.dataset.s = id; l.innerHTML = `<span><input type="radio" name="from" value="${id}">${SRC[id]}</span><span class="p"></span><span class="d"></span><span class="r"></span><span class="say" hidden></span>`; $("from").append(l); const c = l.children; rows[id] = { l, i: c[0].firstChild, p: c[1], d: c[2], r: c[3], say: c[4] }; }
  function table() {
    for (const id of IDS) {
      const s = S[id], r = rows[id], l = s.k.last(), none = s.state === "none", w = none ? "Not sold there" : isDown(id) ? (l || s.state === "lost" ? "Trying again…" : "Connecting…") : !l ? (s.state === "live" ? "No trades heard yet" : "Connecting…") : "";
      r.i.disabled = none; r.l.classList.toggle("off", none); r.say.hidden = !w; r.p.hidden = r.d.hidden = r.r.hidden = !!w; if (w) { put(r.say, w); continue; } const d = delay(s); put(r.p, F.px(l.p)); put(r.d, d === null ? "–" : `${d.toLocaleString("en-US")} ms`); put(r.r, s.k.rate(now()).toFixed(1));
    }
  }
  const fresh = () => { for (const id of IDS) { const l = S[id].k.last(), r = rows[id]; if (l && !r.p.hidden) put(r.p, F.px(l.p)); } }; // each row's price goes up with the big one, so the two never disagree
  function log() {
    const { at: end, k } = held || live(), want = held ? 200 : 12, out = [], box = $("log"); let L = [];
    for (const w of [8000, 60000, F.LONG]) { L = k.list(end - w, end); if (L.length > want + 1) break; }
    for (let i = L.length - 1; i > 0 && out.length < want; i--) { const [at, p] = L[i], was = L[i - 1][1]; if (p === null || was === null) continue; const up = p > was; out.push(`<li><time>${time(at)}</time><b>${F.px(p)}</b><span class="${up ? "up" : "dn"}">${up ? "▲" : "▼"} ${F.px(Math.abs(p - was), F.places(p))}</span></li>`); }
    const h = out.join("") || `<li class="none">No change yet</li>`; if (box.said !== h) { box.said = h; box.innerHTML = h; } box.classList.toggle("held", !!held);
  }
  function worth() {
    const { at: end, k } = held || live(), l = k.last(), r = k.range(end - span, end); put($("room"), !l ? "" : r ? F.room(sym, l.p, r, end) : "Nothing to measure until the price is back.");
    const n = span === 300000 ? "5 minutes" : span === 60000 ? "minute" : "15 seconds"; $("chart").setAttribute("aria-label", r ? `${F.name(sym)} over the last ${n}: lowest ${F.px(r.lo)}, highest ${F.px(r.hi)}` : `${F.name(sym)} over the last ${n}`);
  }

  // ---------------------------------------------------------------- one loop draws it all, and only while you're looking
  let slow = 0, drawn = 0, listed = 0;
  function frame() {
    if (!awake) return; const t = Date.now(), was = dirty; if (t - touched > 3600000) { tired = true; stamp(); return look(); } requestAnimationFrame(frame);
    if (t - slow >= 250 || t < slow) { slow = t; choose(); table(); worth(); strip(); stamp(); }
    if (dirty) { dirty = false; price(); fresh(); strip(); stamp(); }
    blade(); if (was || finger !== null || t - drawn >= Math.max(32, span / 2000) || t < drawn) { drawn = t; chart(); }
    if (t - listed >= 120 || t < listed) { listed = t; log(); }
  }
  // A phone hangs up when its screen goes off. A computer left on would go on using data, so after an hour with no touch this stops by itself.
  let again = 0, touched = Date.now();
  function look() {
    const on = document.visibilityState !== "hidden" && !tired; if (on === awake) return; awake = on; clearInterval(again);
    for (const id of IDS) if (S[id].link) S[id].link[on ? "wake" : "rest"]();
    if (on) { for (const id of IDS) if (S[id].down) S[id].down = Date.now(); setClock(4); again = setInterval(() => setClock(noClock ? 4 : 1), 60000); dirty = true; requestAnimationFrame(frame); }
  }

  // ---------------------------------------------------------------- what you can touch
  $("pick").innerHTML = Object.keys(KINDS).map((k) => `<optgroup label="${KINDS[k]}">${F.Names[k].map(([s, n]) => `<option value="${esc(s)}">${esc(n)}${k === "coin" ? ` (${esc(F.short(s))})` : ""}</option>`).join("")}</optgroup>`).join("");
  $("pick").onchange = (e) => go(e.target.value);
  $("span").onchange = (e) => { span = +e.target.value; view.on = false; dirty = true; worth(); };
  const loose = () => { held = null; $("hold").setAttribute("aria-pressed", "false"); };
  $("from").onchange = (e) => { who = show = e.target.value; loose(); view.on = false; dirty = true; };
  $("hold").onclick = () => { if (held) loose(); else { held = grab(); $("hold").setAttribute("aria-pressed", "true"); } dirty = true; listed = 0; };
  const cv = $("chart"), at = (e) => { finger = e.clientX - cv.getBoundingClientRect().left; dirty = true; }, lift = () => { finger = null; froze = null; dirty = true; };
  cv.onpointerdown = (e) => { froze = grab(); at(e); try { cv.setPointerCapture(e.pointerId); } catch (x) { /* it's gone already */ } }; cv.onpointermove = (e) => { if (froze || (mouse.matches && e.pointerType === "mouse")) at(e); };
  cv.onpointerup = cv.onpointercancel = lift; cv.onpointerleave = () => { if (!froze) lift(); };
  const wanted = () => { const s = decodeURIComponent(location.hash.slice(1)).toUpperCase(); return ALL.has(s) ? s : "BTCUSD"; };
  const here = () => { touched = Date.now(); if (tired) { tired = false; look(); } };
  for (const e of ["pointerdown", "keydown", "wheel", "touchmove"]) addEventListener(e, here, { passive: true, capture: true });
  addEventListener("hashchange", () => go(wanted())); document.addEventListener("visibilitychange", () => { if (document.visibilityState !== "hidden") here(); look(); });
  const paint = () => { colours(); tape.sig = ""; dirty = true; }; matchMedia("(prefers-color-scheme:dark)").addEventListener("change", paint); addEventListener("resize", paint); if (document.fonts && document.fonts.ready) document.fonts.ready.then(paint);
  colours(); go(wanted()); look();
})();
