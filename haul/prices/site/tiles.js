/*
 * What each tile shows. board.js gives a tile its place on the page (x), page.js gives it the prices (E).
 *
 * x: { id, t: its entry in the grid, box: where to draw, head: room for a button beside its name, s(): its market, set(o): keep a setting }
 * A kind's function runs once for each tile and hands back any of these, all of them optional:
 *   slow()        four times a second while it's on the screen, for figures and words
 *   draw(t, news) every frame while it's on the screen. news: a price came in since the last one
 *   heard(s, p)   every price from Vembit the moment it lands, on the screen or not
 *   beat()        once a second or so for as long as the page is awake, on the screen or not
 *   met(l, from)  trades that have just got to their stop or their target. from: which app they're open in, E.haul or E.desk
 *   rows(h)       how many rows it needs, if that depends on what's in it
 *   armed()       true if the page has to stay awake for it
 *   gone()        it was taken off
 */
(function (root) {
  "use strict";
  const F = root.Feed, M = root.Sums, J = root.Jumps, Link = root.Link, Haul = root.Haul;
  const put = (e, t) => { if (e.textContent !== t) e.textContent = t; }, html = (e, h) => { if (e.said !== h) { e.said = h; e.innerHTML = h; } }, show = (e, on) => { if (e.hidden === on) e.hidden = !on; };
  const cash = (n) => "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), round = (n) => (Math.abs(n % 1) < 0.005 ? "$" + Math.round(n).toLocaleString("en-US") : cash(n));
  const part = (share) => { const p = share * 100; return `${p >= 9.95 ? Math.round(p) : p >= 0.095 ? +p.toFixed(1) : +p.toFixed(2)}%`; };
  const gap = (p, by) => (p >= 100 ? (by < 1000 ? cash(by) : "$" + Math.round(by).toLocaleString("en-US")) : `${((by / p) * 100).toFixed(2)}%`), GAP = "Vembit charges for this one in the gap between its buy and sell prices, which this page can't see.";
  const button = (text, cls) => { const b = document.createElement("button"); b.type = "button"; b.className = cls; b.textContent = text; return b; };
  const clock = (E, at) => E.time(at).replace(/\.\d{3}/, ""), hm = (E, at) => clock(E, at).replace(/ .*/, ""), brief = (E, at) => clock(E, at).replace(/:\d\d(?= )/, ""), signed = (v) => `${v < 0 ? "−" : "+"}${Math.abs(v * 100).toFixed(1)}%`, won = (v) => `${v < -0.005 ? "−" : v > 0.005 ? "+" : ""}${cash(Math.abs(v))}`;

  // A row of choices. What you pick is kept with the tile.
  function seg(x, into, key, label, list) {
    const f = document.createElement("fieldset"); f.className = "seg"; f.innerHTML = `<legend class="sr">${label}</legend>` + list.map(([v, t]) => `<label><input type="radio" name="t${x.id}-${key}" value="${v}"><span>${t}</span></label>`).join("");
    for (const i of f.querySelectorAll("input")) i.checked = i.value === String(x.t.o[key]);
    f.onchange = (e) => x.set({ [key]: list.find((l) => String(l[0]) === e.target.value)[0] }); into.append(f); return f;
  }
  // Stops what a tile shows, so you can read it. The price at the top never stops.
  function holder(into, take) { const b = button("Hold still", "hold"); let v = null; b.setAttribute("aria-pressed", "false"); b.onclick = () => { v = v ? null : take(); b.setAttribute("aria-pressed", String(!!v)); }; into.append(b); return { get: () => v, loose: () => { if (v) b.click(); } }; }
  // A finger, or a mouse, on a drawing. down() runs when it's put down, up() when it's lifted; x is where it is, or null.
  function touch(cv, E, down, up) {
    let x = null, held = false; const at = (e) => { x = e.clientX - cv.getBoundingClientRect().left; }, lift = () => { x = null; held = false; up(); };
    cv.classList.add("touch"); cv.onpointerdown = (e) => { held = true; down(); at(e); try { cv.setPointerCapture(e.pointerId); } catch (y) { /* it's gone already */ } }; cv.onpointermove = (e) => { if (held || (E.mouse.matches && e.pointerType === "mouse")) at(e); };
    cv.onpointerup = cv.onpointercancel = lift; cv.onpointerleave = () => { if (!held) lift(); }; return () => x;
  }

  // ---------------------------------------------------------------- pieces both charts share
  function tip(g, E, W, plot, y, text) { const C = E.C; g.fillStyle = "#12294b"; g.beginPath(); g.moveTo(plot, y); g.lineTo(plot + 7, y - 13); g.lineTo(W, y - 13); g.lineTo(W, y + 13); g.lineTo(plot + 7, y + 13); g.fill(); E.face(g, 700, 15); g.fillStyle = "#fff"; g.textAlign = "left"; g.fillText(text, plot + 11, y + 1); g.fillStyle = C.ink; }
  // Stripes from x0 to x1 as far as the fee reaches, a to b.
  function stripes(g, C, x0, x1, a, b) {
    g.save(); g.beginPath(); g.rect(x0, a, x1 - x0, b - a); g.clip(); g.strokeStyle = C.stripe; g.lineWidth = 6; for (let x = x0 - (b - a) - 20; x < x1 + 20; x += 15) { g.beginPath(); g.moveTo(x, b + 2); g.lineTo(x + (b - a) + 4, a - 2); g.stroke(); } g.restore();
  }
  function dashes(g, C, x0, x1, ys) { g.strokeStyle = C.edge; g.lineWidth = 1; g.setLineDash([5, 4]); for (const y of ys) { g.beginPath(); g.moveTo(x0, Math.round(y) + 0.5); g.lineTo(x1, Math.round(y) + 0.5); g.stroke(); } g.setLineDash([]); }
  const OWN = "Your paper trade"; // the one you slid open yourself, on the Desk's Trade tab
  // What's open on this market, in Haul and on the Trading Desk, and the lines it puts on a chart. Y(v): how far down a price is.
  const open = (E, s) => E.haul.groups().concat(E.desk.groups().map((t) => (t.who === "me" ? Object.assign(t, { who: OWN }) : t))).filter((t) => t.sym === s && t.open.length), told = (t) => t.who !== "me" && t.who !== "out"; // told: it has a name, like one of the team's
  const said = (l) => l.map((t) => `. ${told(t) ? `${t.who} is` : "You're"} in at ${F.px(t.entry)}, ${t.sl ? `stop ${F.px(t.sl)}` : "no stop"}${t.tps.length ? `, target ${t.tps.map((v) => F.px(v)).join(" then ")}` : ""}`).join("");
  function lines(l, Y) {
    const out = []; l.slice(0, 3).forEach((t, i) => {
      const his = told(t), add = (v, kind, rank, mine, theirs) => { if (v) out.push({ y: Y(v), kind, rank: i * 10 + rank, text: `${his ? theirs : mine} ${F.px(v)}` }); };
      if (t.sl) add(t.sl, "stop", 0, "Stop", `${t.who}'s stop`); else add(t.gone, "stop", 0, "Wiped out at", `${t.who} wiped out at`); add(t.entry, "in", 1, "In at", `${t.who} in at`); t.tps.forEach((v, k) => add(v, "target", 2 + k, "Target", `${t.who}'s target`)); if (!i) add(Haul.even(t), "even", 8, "Breaks even at", `${t.who} breaks even at`);
    }); return out;
  }
  // The words for them. Where it breaks even is only worth saying while it's in sight.
  const named = (l, top, foot) => M.words(l.filter((y) => y.kind !== "even" || (y.y >= top && y.y <= foot)), top, foot);
  // The lines themselves, and stripes from x0 to x1 between the way in and where it breaks even. A dashed line needs its words, so without room for them it's left out.
  function rule(g, C, l, w, x0, x1, top, foot) {
    const at = (k) => (l.find((y) => y.kind === k) || {}).y, a = Math.max(top, Math.min(at("in"), at("even"))), b = Math.min(foot, Math.max(at("in"), at("even"))); if (b - a > 2) stripes(g, C, x0, x1, a, b);
    for (const y of l) if (y.y >= top && y.y <= foot) { if (y.kind === "even") { if (w.some((z) => z.kind === "even")) dashes(g, C, 0, x1, [y.y]); } else { g.fillStyle = { stop: C.dn, target: C.up, in: C.ink }[y.kind]; g.fillRect(0, Math.round(y.y) - (y.kind === "in" ? 0 : 1), x1, y.kind === "in" ? 1 : 2); } }
  }
  function words(g, E, w) { E.face(g, 600, 14); g.textAlign = "left"; g.lineWidth = 6; g.lineJoin = "round"; g.strokeStyle = E.C.bg; g.fillStyle = E.C.ink; for (const y of w) { g.strokeText(y.text, 1, y.y); g.fillText(y.text, 1, y.y); } }
  const note = (r, W, x, text) => { show(r, true); put(r, text); r.style.left = `${Math.max(0, Math.min(W - r.offsetWidth, x - r.offsetWidth / 2))}px`; };

  // ---------------------------------------------------------------- open trades, for Haul's tile and the Trading Desk's
  // haul.js keeps what each app handed over. What it's worth is worked out here, again with every price from Vembit. from: which app's
  // trades these are. W: the words for that app.
  function deals(x, E, from, W) {
    x.box.innerHTML = `<ol class="deals"></ol><p class="sum"><span></span><span></span></p><div class="foot"><p class="say"></p><a target="_blank" rel="noopener">${W.open}</a></div>`; const [list, sum, foot] = x.box.children, [say, home] = foot.children, ring = button("Ring me", "ring"); x.head.append(ring);
    const price = (s) => { const l = E.has(s) && E.book(s).k.last(); return l ? l.p : 0; }, whose = (t) => (t.who === "me" ? "your" : t.who === "out" ? "its" : `${t.who}'s`), ends = { stop: "stop", gone: "wipe-out price", target: "target" }; let L = [], rows = [], sig = "";
    ring.onclick = () => { const on = !x.t.o.ring; x.set({ ring: on }); E.lamp(); if (on) { E.bell.ring(1); E.toast("It rings when a trade gets to its stop or its target. Keep this page open, with the sound up."); } };
    list.onclick = (e) => { const b = e.target.closest("[data-s]"); if (b && E.has(b.dataset.s)) { E.go(b.dataset.s); scrollTo({ top: 0, behavior: E.calm.matches ? "auto" : "smooth" }); } };
    // One trade. Only what the price changes is touched after this.
    function one(t) {
      const n = t.all.length, left = t.open.length, way = `${t.side > 0 ? "long" : "short"} ${+t.lev.toFixed(1)}x, ${cash(t.stake)} in${n > 1 ? ` ${n} pieces` : ""} at ${F.px(t.entry)}`, name = t.who === "me" ? W.me : t.who === "out" ? W.out : t.who, how = name ? `${name}${W.each && t.real ? ", real money" : ""}: ${way}` : way[0].toUpperCase() + way.slice(1), far = t.tps[t.tps.length - 1], last = t.all.find((y) => y.done);
      const end = (b, at) => `<span><b>${b}</b><span data-at="${at}"></span></span>`, part = (v) => `${Math.max(0, Math.min(100, ((v - t.sl) / (far - t.sl)) * 100)).toFixed(2)}%`;
      const rest = left ? `${t.sl && far ? `<span class="rope" aria-hidden="true">${t.tps.slice(0, -1).map((v) => `<i class="t" data-x="${part(v)}"></i>`).join("")}<i class="now"></i></span>` : ""}<span class="ends">${t.sl ? end(`Stop ${F.px(t.sl)}`, "sl") : end(t.gone ? `No stop. Wiped out at ${F.px(t.gone)}` : "No stop", "gone")}${end(far ? `${n > 1 && t.tps.length > 1 ? "Last target" : "Target"} ${F.px(far)}` : "No target", "tp")}</span>` : `<span class="what">Got to its ${ends[last.done.how]} by ${brief(E, Math.max(...t.all.map((y) => y.done.at)))}, so it should be closed.</span>`;
      const li = document.createElement("li"); li.innerHTML = `<button type="button" data-s="${t.sym}"><b>${F.name(t.sym)}</b><b class="won"></b><span class="what">${how}${left && left < n ? `. ${left} of ${n} pieces left` : ""}</span>${rest}</button>`; list.append(li);
      const rope = li.querySelector(".rope"), now = li.querySelector(".now"); if (rope) { rope.style.setProperty("--e", part(t.entry)); for (const i of rope.querySelectorAll(".t")) i.style.left = i.dataset.x; }
      return { t, won: li.querySelector(".won"), now, part, at: [...li.querySelectorAll("[data-at]")].map((e) => [e, e.dataset.at, { sl: t.sl, gone: t.gone, tp: far }[e.dataset.at]]) };
    }
    function live() {
      let all = 0, whole = true; for (const { t, won: e } of rows) { const p = price(t.sym), done = !t.open.length, v = p || done ? Haul.worth(t, p) : null; if (v === null) whole = false; else all += v; put(e, v !== null ? won(v) : E.has(t.sym) ? "…" : "no live price"); const c = `won${v === null ? " none" : v < -0.005 ? " dn" : v > 0.005 ? " up" : ""}`; if (e.className !== c) e.className = c; }
      // Haul says what your balance is. On the Trading Desk each trade is on real or pretend money of its own, so the two are never added up.
      const n = rows.length, d = from.get(), kinds = [...new Set(L.map((t) => t.real))]; if (W.each) { const word = kinds.length > 1 ? "Real and pretend money" : kinds[0] ? "Real money" : "Pretend money"; html(sum.firstChild, n > 1 && kinds.length < 2 ? `${n} trades <b class="${all < 0 ? "dn" : "up"}">${whole ? won(all) : "…"}</b>` : word); return html(sum.lastChild, n > 1 && kinds.length < 2 ? word : ""); }
      const v = from.total(price), word = `${d && d.real ? "Balance" : "Play money"} now`, money = v === null ? "" : `<b>${cash(Math.max(0, v))}</b>`;
      html(sum.firstChild, n > 1 ? `${n} trades <b class="${all < 0 ? "dn" : "up"}">${whole ? won(all) : "…"}</b>` : money && word); html(sum.lastChild, n > 1 ? money && `${word} ${money}` : money);
    }
    return {
      slow() {
        const d = from.get(), key = d ? JSON.stringify([d.at, d.trades]) : "none"; if (key !== sig) { sig = key; L = from.groups().sort((a, b) => !a.open.length - !b.open.length); list.textContent = ""; rows = L.map(one); list.classList.toggle("solo", L.length === 1); }
        const any = L.some((t) => t.open.length), at = d && new Date(d.at), today = d && at.toDateString() === new Date().toDateString(), week = d && Date.now() - d.at < 6 * 864e5, when = d && `${today ? "" : `${at.toLocaleDateString("en-CA", week ? { weekday: "long" } : { month: "long", day: "numeric" })}, `}${brief(E, d.at).replace(" ", "\u00a0")}`, link = W.to(L);
        show(list, !!L.length); show(sum, !!L.length); show(ring, any); ring.setAttribute("aria-pressed", String(x.t.o.ring)); show(home, !!link); if (link && home.href !== link) home.href = link;
        put(say, !d ? W.none : !L.length ? `Nothing was open ${W.at} at ${when}` : any && E.isDown("vembit") ? `No prices from Vembit right now, so these figures are standing still${x.t.o.ring ? " and it can't ring" : ""}.` : `As of ${when} ${W.at}.${any && d.away ? ` This page wasn't open the whole time since, so one may have closed. Open it ${W.again} again to be sure.` : any ? W.more : ""}`);
        for (const { t, now, part, at } of rows) { const p = price(t.sym); if (now && p) now.style.left = part(p); for (const [e, end, v] of at) put(e, v ? [end === "gone" ? "" : won(Haul.at(t, end)), p ? `${gap(p, Math.abs(v - p))} away` : ""].filter(Boolean).join(", ") : ""); } live();
      },
      draw(t, news) { if (news) live(); },
      met(l, app) {
        if (app !== from) return;
        const [t] = l, others = new Set(l.filter((y) => y.g !== t.g || y.sym !== t.sym).map((y) => y.sym + y.g)).size, at = { stop: t.sl, gone: t.gone, target: t.tp }[t.done.how]; if (x.t.o.ring) E.bell.ring(4);
        E.toast(`${F.name(t.sym)} got to ${whose(t)} ${ends[t.done.how]}, ${F.px(at)}.${others ? ` ${others} more did too.` : ""}`, 60000);
      },
      armed: () => x.t.o.ring && from.markets().length > 0, rows: () => { const n = from.groups().length; return n > 1 ? Math.min(8, Math.ceil((n * 124 + 130) / 86)) : n ? 3 : 2; },
    };
  }

  const Tiles = {
    // ---------------------------------------------------------------- one market's price
    price(x, E) {
      x.box.innerHTML = `<button type="button" class="go"><b></b><span></span><span class="fill"><canvas></canvas></span></button>`; const go = x.box.firstChild, [b, ch, f] = go.children; let drawn = 0;
      go.onclick = () => { E.go(x.s()); scrollTo({ top: 0, behavior: E.calm.matches ? "auto" : "smooth" }); };
      return {
        slow() { const s = x.s(), k = E.book(s), l = E.k(s).last(); go.setAttribute("aria-label", l ? `${F.name(s)}, ${F.px(l.p)}. Put it at the top.` : `${F.name(s)}. Put it at the top.`); if (l) html(ch, `<i class="${k.ch < 0 ? "dn" : "up"}">${k.ch < 0 ? "▼" : "▲"}${Math.abs(k.ch).toFixed(1)}%</i> in 24 hours`); },
        draw(t, news) {
          const s = x.s(), l = E.k(s).last(), k = E.book(s); if (!l) return put(b, "…"); put(b, F.px(l.p)); const c = t - k.lit < 700 ? (k.dir > 0 ? "up" : "dn") : ""; if (b.className !== c) b.className = c;
          const { L } = E.ask.bars(s, "1m"); if (!(news && t - drawn > 500) && t - drawn < 2000) return; drawn = t; const { g, W, H } = E.sheet(f.firstChild), P = L.slice(-60).map((y) => y.c); if (P.length < 2 || H < 12) return;
          const lo = Math.min(...P), hi = Math.max(...P), X = (i) => 1 + (i / (P.length - 1)) * (W - 7), Y = (v) => H - 5 - ((v - lo) / (hi - lo || 1)) * (H - 10); g.beginPath(); P.forEach((v, i) => (i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v)))); g.strokeStyle = E.C.line; g.lineWidth = 2; g.lineJoin = "round"; g.stroke(); g.fillStyle = E.C.line; g.beginPath(); g.arc(X(P.length - 1), Y(P[P.length - 1]), 4, 0, 7); g.fill();
        },
      };
    },

    // ---------------------------------------------------------------- every change, as a line
    // Real changes only: the price stands until the next one, and time without a connection is left empty.
    chart(x, E) {
      x.box.innerHTML = `<div class="fill"><canvas role="img"></canvas><div class="read" hidden></div></div><div class="row"></div>`; const cv = x.box.querySelector("canvas"), read = x.box.querySelector(".read"), row = x.box.lastChild, NOW = 0.84, view = { on: false }, C = E.C;
      const MARKS = { 15000: [[15, "15 s"], [10, "10 s"], [5, "5 s"]], 60000: [[60, "60 s"], [45, "45 s"], [30, "30 s"], [15, "15 s"]], 300000: [[300, "5 min"], [240, "4"], [180, "3"], [120, "2"], [60, "1 min"]] };
      // What's being looked at: the live track, or a copy that stands still while you hold it or have a finger on it.
      let froze = null, drawn = 0, was = ""; const live = () => ({ at: E.now(), k: E.k(x.s()) }), seen = () => hold.get() || froze || live();
      function grab() { const v = live(), k = F.track(); for (const [at, p] of v.k.list(v.at - F.LONG, v.at)) if (p === null) k.cut(at); else k.add(p, at); return { at: v.at, k }; }
      seg(x, row, "span", "How far back", [[15000, "15 s"], [60000, "1 min"], [300000, "5 min"]]); const hold = holder(row, grab), finger = touch(cv, E, () => { froze = grab(); }, () => { froze = null; });
      function chart() {
        const s = x.s(), span = x.t.o.span, { at: end, k } = seen(), from = end - span, L = k.list(from, end), { g, W, H } = E.sheet(cv); show(read, false);
        let p = null, lo = Infinity, hi = -Infinity; for (const [, v] of L) { p = v; if (v !== null) { if (v < lo) lo = v; if (v > hi) hi = v; } } if (hi < lo) return;
        const f = E.toll(s, p || hi), on = open(E, s), mid = p || (lo + hi) / 2; if (f) { lo = Math.min(lo, mid - f * 1.12); hi = Math.max(hi, mid + f * 1.12); } else if (hi - lo < mid * 2e-4) { lo = mid * (1 - 1e-4); hi = mid * (1 + 1e-4); }
        const pad = (hi - lo) * 0.07, t = Date.now(), key = [s, E.show(s), span].join(); // the scale stays put until the price needs more room, or far less
        if (!view.on || view.key !== key) Object.assign(view, { on: true, key, at: 0, lo: lo - pad, hi: hi + pad, tlo: lo - pad, thi: hi + pad }); else if (lo < view.tlo || hi > view.thi || view.thi - view.tlo > 1.5 * (hi - lo + 2 * pad)) { view.tlo = lo - pad; view.thi = hi + pad; }
        const e = E.calm.matches ? 1 : 1 - Math.exp(-(t - view.at) / 90); view.at = t; view.lo += (view.tlo - view.lo) * e; view.hi += (view.thi - view.hi) * e;
        const st = F.step(view.hi - view.lo, 6), d = E.dec(st), top = 6, foot = H - 28; g.textBaseline = "middle"; E.face(g, 700, 15); const tail = F.px(mid), side = Math.ceil(g.measureText(tail).width) + 18, plot = W - side, X = (at) => plot * NOW * (1 - (end - at) / span), Y = (v) => top + ((view.hi - v) / (view.hi - view.lo)) * (foot - top), y = Y(mid);
        // the scale
        E.face(g, 500, 14); g.textAlign = "left"; for (let i = Math.ceil(view.lo / st); i * st <= view.hi; i++) { const v = i * st, q = Y(v); g.fillStyle = C.rule; g.fillRect(0, Math.round(q), plot, 1); if (Math.abs(q - y) > 19 && q > 9) { g.fillStyle = C.mute; g.fillText(F.px(v, d), plot + 9, q); } }
        g.fillStyle = C.mute; g.textAlign = "left"; const last = hold.get() ? "held" : "now", ends = plot * NOW - g.measureText(last).width / 2; g.fillText(last, ends, foot + 17); let used = -12; for (const [n, w] of MARKS[span]) { const wide = g.measureText(w).width, at = Math.max(0, X(end - n * 1000) - wide / 2); if (at < used + 12 || at + wide > ends - 12) continue; g.fillText(w, at, foot + 17); used = at + wide; } // only the ones with room around them
        // your trade, or as far as the fee reaches
        const mine = lines(on, Y), told = named(mine, top, foot); if (on.length) rule(g, C, mine, told, plot * NOW, plot, top, foot); else if (f && p) { const a = Y(p + f), b = Y(p - f); stripes(g, C, plot * NOW, plot, a, b); dashes(g, C, 0, plot, [a, b]); }
        // the price
        g.beginPath(); let pen = false, y0 = 0; for (const [at, v] of L) { const h = X(Math.max(at, from)); if (v === null) { if (pen) g.lineTo(h, y0); pen = false; continue; } const q = Y(v); if (pen) { g.lineTo(h, y0); g.lineTo(h, q); } else g.moveTo(h, q); pen = true; y0 = q; } if (pen) g.lineTo(X(end), y0);
        g.strokeStyle = C.line; g.lineWidth = 2; g.lineJoin = "round"; g.stroke();
        if (on.length) words(g, E, told); else if (f && p) { const say = `${p >= 100 ? cash(f) : part(f / p)} covers the ${E.its(s)}`; E.face(g, 600, 14); g.textAlign = "left"; g.lineWidth = 6; g.lineJoin = "round"; g.strokeStyle = C.bg; g.fillStyle = C.mute; for (const [n, q] of [[`Up ${say}`, Y(p + f) - 11], [`Down ${say}`, Y(p - f) + 13]]) { g.strokeText(n, 1, q); g.fillText(n, 1, q); } }
        if (p) { g.fillStyle = C.bg; g.beginPath(); g.arc(X(end), y, 7, 0, 7); g.fill(); g.fillStyle = C.line; g.beginPath(); g.arc(X(end), y, 5, 0, 7); g.fill(); tip(g, E, W, plot, y, tail); }
        // your finger
        if (finger() === null) return; const h = Math.max(0, Math.min(finger(), plot * NOW)), at = end - (1 - h / (plot * NOW)) * span; let hit = null; for (const r of L) if (r[0] <= at) hit = r; if (!hit || hit[1] === null) return;
        g.fillStyle = C.ink; g.fillRect(Math.round(h), top, 1, foot - top); g.fillStyle = C.bg; g.beginPath(); g.arc(h, Y(hit[1]), 7, 0, 7); g.fill(); g.fillStyle = C.ink; g.beginPath(); g.arc(h, Y(hit[1]), 5, 0, 7); g.fill(); note(read, W, h, `${F.px(hit[1])} since ${E.time(hit[0])}`);
      }
      return {
        slow() {
          const s = x.s(), now = s + E.who(s), span = x.t.o.span; if (now !== was) { was = now; froze = null; hold.loose(); }
          const { at, k } = seen(), r = k.range(at - span, at), n = `${F.name(s)} over the last ${span === 300000 ? "5 minutes" : span === 60000 ? "minute" : "15 seconds"}`; const on = open(E, s), l = k.last(), f = l ? E.toll(s, l.p) : 0; cv.setAttribute("aria-label", (r ? `${n}: lowest ${F.px(r.lo)}, highest ${F.px(r.hi)}` : n) + (on.length ? said(on) : f ? `. ${l.p >= 100 ? cash(f) : part(f / l.p)} covers the ${E.its(s)}` : ""));
        },
        draw(t, news) { if (news || finger() !== null || t - drawn >= Math.max(32, x.t.o.span / 2000) || t < drawn) { drawn = t; chart(); } },
      };
    },

    // ---------------------------------------------------------------- bars
    // Hollow when it closed higher than it opened, solid when it closed lower, so they can be told apart without the colours.
    candles(x, E) {
      x.box.innerHTML = `<div class="fill"><canvas role="img"></canvas><div class="read" hidden></div></div><div class="row"></div>`; const cv = x.box.querySelector("canvas"), read = x.box.querySelector(".read"), row = x.box.lastChild, C = E.C, NAME = { "1m": "1-minute", "5m": "5-minute", "15m": "15-minute", "1h": "1-hour" };
      seg(x, row, "tf", "How long each bar is", [["1m", "1m"], ["5m", "5m"], ["15m", "15m"], ["1h", "1h"]]); const left = document.createElement("p"); left.className = "say"; row.append(left); let drawn = 0, sig = ""; const finger = touch(cv, E, () => {}, () => { sig = ""; });
      function chart() {
        const s = x.s(), tf = x.t.o.tf, step = M.STEP[tf], { L, state } = E.ask.bars(s, tf), { g, W, H } = E.sheet(cv), n0 = L.length, what = `${F.name(s)} in ${NAME[tf]} bars`; show(read, false); if (!n0) return cv.setAttribute("aria-label", what);
        const last = L[n0 - 1], p = last.c; g.textBaseline = "middle"; E.face(g, 700, 15); const tail = F.px(p), side = Math.ceil(g.measureText(tail).width) + 18, plot = W - side, WIDE = W > 480 ? 9 : 8, top = 22, foot = H - 26, n = Math.min(n0, Math.floor((plot * 0.92) / WIDE)), V = L.slice(-n), a = M.average(L, 9).slice(-n), b = M.average(L, 21).slice(-n);
        let lo = Infinity, hi = -Infinity; for (const k of V) { if (k.l < lo) lo = k.l; if (k.h > hi) hi = k.h; } const real = [lo, hi]; if (hi - lo < p * 2e-4) { lo = p * (1 - 1e-4); hi = p * (1 + 1e-4); } const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
        const X = (i) => plot * 0.92 - (n - i - 0.5) * WIDE, Y = (v) => top + ((hi - v) / (hi - lo)) * (foot - top), st = F.step(hi - lo, 5), d = E.dec(st), y = Y(p); E.face(g, 500, 14); g.textAlign = "left";
        for (let i = Math.ceil(lo / st); i * st <= hi; i++) { const v = i * st, q = Y(v); g.fillStyle = C.rule; g.fillRect(0, Math.round(q), plot, 1); if (Math.abs(q - y) > 19 && q > 9) { g.fillStyle = C.mute; g.fillText(F.px(v, d), plot + 9, q); } }
        // the time along the bottom, at round times far enough apart to read
        const every = [5, 10, 15, 30, 60, 120, 240, 480, 1440, 2880, 5760].find((m) => ((m * 6e4) / step) * WIDE >= 66) || 5760; g.textAlign = "center"; g.fillStyle = C.mute;
        V.forEach((k, i) => { const D = new Date(k.t), day = D.getHours() * 60 + D.getMinutes(), h = X(i); if (every >= 1440 ? day || Math.round((k.t - D.getTimezoneOffset() * 6e4) / 864e5) % (every / 1440) : day % every) return; if (h > 18 && h < plot - 14) g.fillText(day ? hm(E, k.t).slice(0, -3) : D.toLocaleDateString("en-CA", { weekday: "short" }), h, foot + 15); });
        const on = open(E, s), mine = lines(on, Y), told = named(mine, top, foot), f = E.toll(s, p); if (on.length) rule(g, C, mine, told, plot * 0.92 + 3, plot, top, foot); else if (f) { const u = Y(p + f), w = Y(p - f); if (w - u > 3) { stripes(g, C, plot * 0.92 + 3, plot, u, w); dashes(g, C, plot * 0.92 + 3, plot, [u, w]); } }
        V.forEach((k, i) => { const h = X(i), up = k.c >= k.o, u = Y(Math.max(k.o, k.c)), w = Math.max(1, Y(Math.min(k.o, k.c)) - u), m = WIDE - 3; g.fillStyle = up ? C.up : C.dn; g.fillRect(Math.round(h), Y(k.h), 1, Math.max(1, Y(k.l) - Y(k.h))); g.fillRect(Math.round(h - m / 2) + 0.5, u, m, w); if (up && w > 3) { g.fillStyle = C.bg; g.fillRect(Math.round(h - m / 2) + 1.5, u + 1, m - 2, w - 2); } });
        if (x.t.o.avg) {
          for (const [l, c, dash] of [[a, C.line, []], [b, C.mute, [5, 3]]]) { g.beginPath(); let pen = false; l.forEach((v, i) => { if (v === null || v < lo || v > hi) { pen = false; return; } if (pen) g.lineTo(X(i), Y(v)); else g.moveTo(X(i), Y(v)); pen = true; }); g.setLineDash(dash); g.strokeStyle = c; g.lineWidth = 1.6; g.stroke(); g.setLineDash([]); }
          E.face(g, 600, 13); g.textAlign = "left"; let h = 0; for (const [t, c, dash] of [["9-bar average", C.line, []], ["21-bar average", C.mute, [5, 3]]]) { g.strokeStyle = c; g.setLineDash(dash); g.lineWidth = 2; g.beginPath(); g.moveTo(h, 8); g.lineTo(h + 16, 8); g.stroke(); g.setLineDash([]); g.fillStyle = C.mute; g.fillText(t, h + 21, 9); h += 33 + g.measureText(t).width; }
        }
        words(g, E, told); tip(g, E, W, plot, y, tail); const hrs = (n * step) / 36e5; cv.setAttribute("aria-label", `${what}${state === "own" ? "" : `, the last ${hrs < 48 ? `${+hrs.toFixed(1)} hours` : `${Math.round(hrs / 24)} days`}`}: lowest ${F.px(real[0])}, highest ${F.px(real[1])}${said(on)}`);
        if (finger() === null) return; const i = Math.max(0, Math.min(n - 1, Math.round(n - 0.5 - (plot * 0.92 - finger()) / WIDE))), k = V[i]; g.fillStyle = C.ink; g.globalAlpha = 0.5; g.fillRect(Math.round(X(i)), top, 1, foot - top); g.globalAlpha = 1; note(read, W, X(i), `${step >= 36e5 ? new Date(k.t).toLocaleDateString("en-CA", { weekday: "short" }) + " " : ""}${hm(E, k.t).slice(0, -3)}  Open ${F.px(k.o)}\nHigh ${F.px(k.h)}  Low ${F.px(k.l)}\nClose ${F.px(k.c)}`);
      }
      return {
        slow() {
          const { L, state } = E.ask.bars(x.s(), x.t.o.tf), step = M.STEP[x.t.o.tf], s = Math.max(0, Math.ceil((step - (E.now() % step)) / 1000)), when = s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
          put(left, state === "own" ? "Binance doesn't have this one, so its bars start from when you opened the page." : state === "lost" || state === "old" ? "Can't reach Binance. Trying again." : !L.length ? "Getting the bars…" : `Closes in ${when}`);
        },
        draw(t, news) { const { L } = E.ask.bars(x.s(), x.t.o.tf), now = [x.s(), x.t.o.tf, x.t.o.avg, cv.clientWidth, cv.clientHeight, E.shade(), L.length, L.length && L[0].t].join(); if (now === sig && finger() === null && !(news && t - drawn > 60) && t - drawn < 1000) return; sig = now; drawn = t; if (cv.clientWidth) chart(); },
      };
    },

    // ---------------------------------------------------------------- what moved
    movers(x, E) {
      x.box.innerHTML = `<div class="cols"><div><h4>Up most</h4><ol></ol></div><div><h4>Down most</h4><ol></ol></div></div><p class="say"></p>`; const cols = x.box.firstChild, say = x.box.lastChild, [up, dn] = cols.querySelectorAll("ol"), top = document.createElement("div"); top.className = "row"; x.box.prepend(top);
      seg(x, top, "win", "How far back", [["15m", "15 min"], ["1h", "1 hour"], ["1d", "1 day"]]); x.box.onclick = (e) => { const b = e.target.closest("[data-s]"); if (b) { E.go(b.dataset.s); scrollTo({ top: 0, behavior: E.calm.matches ? "auto" : "smooth" }); } };
      return {
        slow() {
          const { list, state } = E.ask.movers(x.t.o.win), H = x.el.clientHeight - 108, n = Math.max(2, Math.floor(((x.box.clientWidth < 264 ? H / 2 : H) - 22) / 44)), row = (m) => `<li><button type="button" data-s="${m.s}"><b>${F.short(m.s)}</b><span class="${m.ch < 0 ? "dn" : "up"}">${m.ch < 0 ? "−" : "+"}${Math.abs(m.ch).toFixed(1)}%</span></button></li>`;
          show(cols, !!list.length); show(say, !list.length || state === "old"); put(say, state === "lost" || state === "old" ? "Can't reach Binance. Trying again." : "Looking through every coin…"); html(up, list.slice(0, n).map(row).join("")); html(dn, list.slice(-n).reverse().map(row).join(""));
        },
      };
    },

    // ---------------------------------------------------------------- the orders waiting
    book(x, E) {
      const ROWS = 5, li = "<li><i></i><b></b><span></span></li>".repeat(ROWS); x.box.innerHTML = `<div class="rungs"><ol class="asks">${li}</ol><p class="mid"><b></b><span><i>on </i>Binance</span></p><ol class="bids">${li}</ol></div><p class="need"></p><p class="say"></p>`; const [rungs, need, say] = x.box.children, [asks, mid, bids] = rungs.children; let short = false, was = "";
      const fill = (ol, l, d, most, flip) => { const e = ol.children; for (let i = 0; i < ROWS; i++) { const r = l[i], c = e[flip ? ROWS - 1 - i : i]; c.children[0].style.width = `${Math.min(100, (r.usd / most) * 100).toFixed(1)}%`; put(c.children[1], F.px(r.p, d)); put(c.children[2], r.usd ? M.brief(r.usd) : "–"); c.className = r.fee ? "fee" : ""; } };
      return {
        slow() {
          const s = x.s(); if (s !== was) { was = s; short = false; } const d = E.ask.depth(s, short), r = d.at ? M.ladder(d, 1, ROWS, (p) => E.toll(s, p)) : null; show(rungs, !!r); show(need, !!r); show(say, !r || d.state === "old");
          put(say, d.state === "none" ? "Binance doesn't trade this one, so there's no order book to show." : d.state === "lost" || d.state === "old" ? "Can't reach Binance. Trying again." : "Getting the orders…"); if (!r) return; short = r.short;
          const most = Math.max(...r.asks.concat(r.bids).map((y) => y.usd), 1), dp = E.dec(r.step); fill(asks, r.asks, dp, most, true); fill(bids, r.bids, dp, most, false); put(mid.firstChild, F.px(r.mid)); html(need, `<b class="up">▲ ${M.brief(r.up)}</b> and <b class="dn">▼ ${M.brief(r.down)}</b> to trade through before the ${E.its(s)}'s covered, at the dashed lines.`);
        },
      };
    },

    // ---------------------------------------------------------------- who's trading
    flow(x, E) {
      x.box.innerHTML = `<div class="row"></div><div class="tug" role="img"><i></i></div><p class="sums"><span></span><span></span></p><div class="fill"><ol class="big"></ol></div><p class="say"></p>`; const [row, tug, sums, list, say] = x.box.children; seg(x, row, "win", "How far back", [[60000, "1 min"], [300000, "5 min"]]);
      return {
        slow() {
          const f = E.flow(x.s()), end = E.now(), win = x.t.o.win, on = !!f; for (const e of [row, tug, sums, list]) show(e, on); if (!on) return put(say, "Binance doesn't trade this one, so there's nothing to count."); const since = f.since(), t = f.sum(end - win), all = t.buy + t.sell, share = all ? t.buy / all : 0.5;
          tug.firstChild.style.width = `${(share * 100).toFixed(1)}%`; tug.classList.toggle("none", !all); tug.setAttribute("aria-label", all ? `${Math.round(share * 100)}% bought` : "Nothing yet"); html(sums.firstChild, all ? `<b>${Math.round(share * 100)}%</b> ${M.brief(t.buy)} bought` : ""); html(sums.lastChild, all ? `<b>${100 - Math.round(share * 100)}%</b> ${M.brief(t.sell)} sold` : "");
          html(list.firstChild, f.top(end - win, Math.max(1, Math.floor(list.clientHeight / 28))).map((y) => `<li><b class="${y.buy ? "up" : "dn"}">${y.buy ? "▲" : "▼"} ${M.brief(y.usd)}</b><span>${hm(E, y.at)}</span></li>`).join(""));
          put(say, since === null ? "Connecting to Binance…" : !all ? "No trades yet." : end - since < win ? `Counting since ${hm(E, since)}` : "Biggest first."); if (!all) html(list.firstChild, "");
        },
      };
    },

    // ---------------------------------------------------------------- is it moving enough?
    room(x, E) {
      x.box.innerHTML = `<p class="say"></p><p class="times"><b></b><span></span></p><div class="lanes">${["1 min", "5 min", "15 min", "1 hour"].map((n) => `<div class="lane"><span>${n}</span><div class="rail"><i class="bar"></i><i class="mark"></i></div><b></b></div>`).join("")}</div>`; const [say, times, lanes] = x.box.children;
      return {
        slow() {
          const s = x.s(), k = E.k(s), l = k.last(), end = E.now(); if (!l) return; const small = x.t.size === "small", bars = E.ask.bars(s, "1m").L, r = k.range(end - 60000, end), fee = E.toll(s, l.p), W = [r, ...[5, 15, 60].map((m) => M.reach(bars, end - m * 6e4, 6e4))].map((y) => (y ? y.hi - y.lo : null)); show(say, !small); show(lanes, !small); show(times, small);
          if (small) { put(times.firstChild, W[2] === null ? "…" : fee ? `${(W[2] / fee).toFixed(1)}×` : gap(l.p, W[2])); return put(times.lastChild, fee ? `the ${E.its(s)}, in the last 15 minutes` : "in the last 15 minutes"); }
          put(say, r ? F.room(s, l.p, r, end, E.haul.half(s)) : "Nothing to measure until the price is back."); const most = Math.max(fee * 2, ...W.map((y) => y || 0)) || 1;
          W.forEach((y, i) => { const [, rail, b] = lanes.children[i].children; rail.firstChild.style.width = `${((y || 0) / most) * 100}%`; rail.firstChild.classList.toggle("under", !!fee && (y || 0) <= fee); show(rail.lastChild, !!fee); rail.lastChild.style.left = `${(fee / most) * 100}%`; put(b, y === null ? "–" : gap(l.p, y)); });
        },
      };
    },

    // ---------------------------------------------------------------- what to put in
    plan(x, E) {
      const LEV = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000], o = x.t.o; x.box.innerHTML = `<div class="two"><label class="f"><span>Your balance, in dollars</span><input name="bal" type="text" inputmode="decimal" autocomplete="off" maxlength="12"></label><label class="f"><span>Leverage</span><select>${LEV.map((v) => `<option value="${v}">${v === 1 ? "None (1x)" : v + "x"}</option>`).join("")}</select></label></div><div class="f"><span>How much of it to put in</span></div><div class="two"><div class="f"><span>Which way</span></div><div class="f"><span>Most you'd lose of that</span></div></div><dl class="out"></dl><p class="say"></p><a class="send" target="_blank" rel="noopener" hidden>Fill in Haul's ticket</a>`;
      const [one, share, two, out, say, send] = x.box.children, whose = one.querySelector("span"), bal = one.querySelector("input"), lev = one.querySelector("select"); bal.value = String(o.bal); lev.value = String(o.lev); let bad = false;
      seg(x, share, "share", "How much of it to put in", [[5, "5%"], [10, "10%"], [20, "20%"], [50, "50%"], [100, "All"]]); seg(x, two.firstChild, "side", "Which way", [[1, "Long"], [-1, "Short"]]); seg(x, two.lastChild, "risk", "Most you'd lose of that", [[25, "25%"], [50, "50%"], [100, "All"]]);
      bal.oninput = () => { const v = +bal.value.replace(/[$,\s]/g, ""); bad = !(v > 0 && v <= 1e7); if (!bad) x.set({ bal: v }); }; lev.onchange = () => x.set({ lev: +lev.value });
      // The link carries the whole ticket. If an app on the way drops it, the same link can be pasted into Haul.
      send.onclick = () => { const url = send.href; E.toast("If Haul opens without it, paste it in Haul's amount box.", 60000, async () => { try { await navigator.clipboard.writeText(url); E.toast("Copied. Paste it in Haul's amount box."); } catch (e) { E.toast("This browser won't copy it. Hold your finger on the button and copy its link."); } }, "Copy"); };
      return {
        slow() {
          const o = x.t.o, s = x.s(), l = E.k(s).last(), by = l ? E.toll(s, l.p) : 0, its = E.its(s), r = l && !bad ? M.plan(Object.assign({ p: l.p, rate: l && by / l.p }, o)) : null, to = r && r.stop && !r.small ? E.home(Link.fill({ sym: s, side: o.side, share: o.share, lev: o.lev, stop: r.stop })) : "";
          put(whose, o.bal === E.haul.bal() && !bad ? "Balance, from Haul" : "Your balance, in dollars"); show(send, !!to); if (to && send.href !== to) send.href = to; show(out, !!r); if (!r) return put(say, bad ? "Type in your balance to see the numbers." : "Waiting for a price…");
          const row = (n, v, w) => `<div><dt>${n}</dt><dd><b>${v}</b><span>${w}</span></dd></div>`, all = round(o.bal), far = l.p * (1 - o.side * r.gone), rows = [row("Put in", cash(r.stake), `${round(r.size)} trade`)];
          if (by) rows.push(row(`${its === "gap" ? "Gap" : "Fee"}, in and out`, cash(r.fee), `${part(r.bite)} of what you put in`), row(`Covers the ${its}`, F.px(r.even), `${o.side > 0 ? "up" : "down"} ${gap(l.p, Math.abs(r.even - l.p))}`));
          rows.push(r.stop ? row("Set your stop at", F.px(r.stop), `lose ${cash(r.lose)} there${by ? `, ${its} and all` : ""}`) : row("Set your stop at", "Nowhere", `The ${its} alone takes more than that. Use less leverage.`), row("With no stop", isFinite(r.gone) ? F.px(far) : "No wipe-out", isFinite(r.gone) ? `your whole ${all} is gone there` : `the most you can lose is ${cash(r.stake)}`)); html(out, rows.join(""));
          const B = E.ask.bars(s, "1m").L.slice(-60), n = r.stop && B.length > 9 ? M.often(B, r.away) : 0, dear = its === "fee" && by && !Link.FEED.includes(s) ? `${F.short(s)} may cost more to trade than this. Once you've had a trade on it, Haul knows. ` : ""; put(say, r.small ? `Vembit's smallest trade is $${M.LEAST}. ${part(o.share / 100)} of ${all} is ${cash(r.stake)}.` : !by ? GAP : r.stop && B.length > 9 ? `${dear}${n ? n : "None"} of the last ${B.length} minutes went that far, low to high.` : dear);
        },
      };
    },

    // ---------------------------------------------------------------- lone coins that jumped
    // The rule is Haul's own (jumps.js). This shows what it found and what became of it, and never trades.
    jumps(x, E) {
      x.box.innerHTML = `<p class="say"></p><div class="fill"><ol class="hops"></ol></div><p class="fine">In tests, $100 ended three separate years at $85, $226 and $683, after fees.</p>`; const [say, fill, fine] = x.box.children, list = fill.firstChild, ring = button("Ring me", "ring"); x.head.append(ring);
      const NOTE = `<li class="note">What it looks for: a coin up 5% or more, far more than it usually moves, while the rest of the market is calm. Those often give some of it back within 8 hours.</li><li class="note">It goes in right after the jump. Going in later wasn't tested. Each result is for the whole trade with no leverage, after Vembit's fee.</li><li class="note">The three years are with a fifth of the balance on each trade and no leverage. Some of those prices helped pick the rule, so expect less. This tile places nothing.</li>`;
      let known = null; const key = (j) => j.s + j.id + j.q, up = (j) => `${(j.move * 100).toFixed(1)}% in ${j.say}`;
      ring.onclick = () => { const on = !x.t.o.ring; x.set({ ring: on }); E.lamp(); if (on) { E.bell.ring(1); E.toast("It rings when a coin jumps alone. Keep this page open, with the sound up."); } };
      x.box.onclick = (e) => { const b = e.target.closest("[data-s]"); if (b) { E.go(b.dataset.s); scrollTo({ top: 0, behavior: E.calm.matches ? "auto" : "smooth" }); } };
      // Rings once for each new one, and only while it's still new: after a sleep, old news stays quiet.
      function check() {
        const r = E.ask.jumps(), l = r.found && r.found.list; if (!l) return r; const fresh = known && x.t.o.ring ? l.filter((j) => !known.has(key(j)) && E.now() - j.at < J.Q) : []; known = new Set(l.map(key));
        if (fresh.length) { E.bell.ring(4); E.toast(`${F.short(fresh[0].s)} jumped ${up(fresh[0])}.${fresh.length > 1 ? ` ${fresh.length - 1} more did too.` : ""}`, 60000); } return r;
      }
      function one(j, f) {
        const left = j.tps.slice(f.parts).map((p) => F.px(p)), and = left.length > 1 ? `${left.slice(0, -1).join(", ")} and ${left[left.length - 1]}` : left[0], won = `<b class="${f.got < 0 ? "dn" : "up"}">${signed(f.got)}</b>`, now = f.open && E.now() - j.at < J.Q;
        const what = now ? `Sell short near ${F.px(j.entry)}, stop at ${F.px(j.sl)}. Buy back a third at ${and}.` : f.open ? `Sold at ${F.px(j.entry)}, stop at ${F.px(j.sl)}. ${f.parts ? `${f.parts} of 3 bought back, the rest` : "Buys back"} at ${and}. ${won} so far` : `${{ target: "All bought back", stop: "Hit its stop", time: "Ran out of time" }[f.how]} ${won}`;
        return `<li><button type="button" data-s="${j.s}"${f.open ? ` class="live"` : ""}><span><b>${F.short(j.s)}</b> up ${up(j)}</span> <time>${brief(E, j.at)}</time> <span class="what">${what}</span></button></li>`;
      }
      return {
        slow() {
          const r = check(), d = r.found; ring.setAttribute("aria-pressed", String(x.t.o.ring)); show(fine, !!d); show(fill, !!d);
          if (!d) return put(say, r.state === "lost" ? "Can't reach Binance. Trying again." : `Reading the last few days of ${r.of} coins. ${r.n} so far.`);
          const n = d.list.length, how = d.calm ? "The market is calm, so a coin that jumps alone counts." : d.calm === null ? "Too few coins answered to tell if the market is calm." : `The whole market is ${d.way > 0 ? "rising" : "falling"}, so fewer jumps count right now.`, fates = new Map(d.list.map((j) => [j, J.fate(j, r.coins.get(j.s))])), open = (j) => (fates.get(j).open ? 1 : 0), each = [...fates.values()].reduce((a, f) => a + f.got, 0) / n;
          put(say, `${how} ${n || "No jumps"} in the last 24 hours${n > 1 ? `, averaging ${signed(each)} each` : ""}. ${r.state === "old" ? "Can't reach Binance. Trying again." : `Next look at ${brief(E, (d.L + 2) * J.Q).replace(/ .*/, "")}.`}`);
          html(list, d.list.slice().sort((a, b) => open(b) - open(a)).map((j) => one(j, fates.get(j))).join("") + NOTE);
        },
        beat() { if (x.t.o.ring) check(); }, armed: () => x.t.o.ring,
      };
    },

    // ---------------------------------------------------------------- what's open in Haul, and what's open on the Trading Desk
    trades: (x, E) => deals(x, E, E.haul, {
      open: "Open Haul", to: (l) => E.home(Link.coin(l.length ? l[0].sym : E.top())), me: "", out: "Outside Haul", at: "in Haul", again: "from Haul", more: "",
      none: "Open this page from Haul to see your open trades here, with what each one is worth right now. In Haul, tap Real-time prices under a market's name.",
    }),
    desk: (x, E) => deals(x, E, E.desk, {
      open: "Open the Trading Desk", to: () => { const u = Link.page((E.desk.get() || {}).id); return u && `${u}#factory`; }, me: OWN, out: "Opened elsewhere", each: true, at: "on the Trading Desk", again: "from there", more: " A bot can also get out by its own rule, which this page can't see.",
      none: "Open this page from the Trading Desk to see what your bots have open, with what each trade is worth right now. There, tap Prices at the top.",
    }),

    // ---------------------------------------------------------------- ring me
    alert(x, E) {
      x.box.innerHTML = `<div class="ask"><input type="text" inputmode="decimal" autocomplete="off" maxlength="14" aria-label="Ring at this price"><button type="button" class="set">Set alert</button></div><p class="on"><b></b><span></span></p>`; const [ask, on] = x.box.children, box = ask.firstChild, set = ask.lastChild; let off = button("Turn off", "off2"); x.box.append(off);
      const listening = () => !E.isDown("vembit"), arm = (v) => { x.set(v); E.lamp(); say(); };
      set.onclick = () => { const s = x.s(), to = +box.value.replace(/[$,\s]/g, ""), l = E.k(s).last(); if (!(to > 0 && to < 1e9)) { E.toast("Type the price you want to hear about."); return box.focus(); } if (!l) return E.toast("Wait for a price first, so it knows which way to watch."); if (to === l.p) return E.toast("It's at that price now."); E.bell.ring(1); x.pin(s); arm({ to, up: to > l.p, set: true, hit: 0 }); box.value = ""; };
      off.onclick = () => arm({ set: false, hit: 0 });
      function say() {
        const o = x.t.o, s = x.s(), l = E.k(s).last(); const wide = x.t.size === "wide"; show(ask, !o.set); show(off, o.set); show(on, o.set || !!o.hit || wide); if (!o.set && box.placeholder !== (l ? F.px(l.p) : "")) box.placeholder = l ? F.px(l.p) : ""; x.el.classList.toggle("hit", !o.set && !!o.hit);
        if (o.set) { put(on.firstChild, `Rings at ${F.px(o.to)}`); put(on.lastChild, !listening() ? "No prices from Vembit right now, so it can't ring until they're back." : l ? `${gap(l.p, Math.abs(o.to - l.p))} to go. Keep this page open.` : ""); } else if (o.hit) { put(on.firstChild, `${F.px(o.to)}`); put(on.lastChild, `Got there at ${clock(E, o.hit)}`); } else if (wide) { put(on.firstChild, ""); put(on.lastChild, "It rings once, when the price gets there. This page has to be open, with the sound up."); }
      }
      return {
        slow: say, armed: () => x.t.o.set,
        heard(s, p) { const o = x.t.o; if (!o.set || s !== x.s() || (o.up ? p < o.to : p > o.to)) return; arm({ set: false, hit: E.now() }); E.bell.ring(4); E.toast(`${F.name(s)} got to ${F.px(o.to)}.`, 60000); },
      };
    },

    // ---------------------------------------------------------------- your own words
    notes(x) {
      x.box.innerHTML = `<textarea maxlength="4000" aria-label="Your notes" placeholder="What are you waiting for? When do you stop?"></textarea>`; const t = x.box.firstChild; let wait = 0; t.value = x.t.o.text; const keep = () => { clearTimeout(wait); wait = 0; x.set({ text: t.value }); }; t.oninput = () => { clearTimeout(wait); wait = setTimeout(keep, 400); }; t.onblur = () => { if (wait) keep(); };
      return { gone() { clearTimeout(wait); } };
    },

    // ---------------------------------------------------------------- the three sources
    from(x, E) {
      x.box.innerHTML = `<div class="th" aria-hidden="true"><span>Tap to switch</span><span>Price</span><span>Delay</span><span>Changes a second</span></div><fieldset id="from"><legend class="sr">Whose price to show</legend></fieldset>`; const box = x.box.lastChild, rows = {};
      for (const id of E.IDS) { const l = document.createElement("label"); l.dataset.s = id; l.innerHTML = `<span><input type="radio" name="from" value="${id}">${E.SRC[id]}</span><span class="p"></span><span class="d"></span><span class="r"></span><span class="say" hidden></span>`; box.append(l); const c = l.children; rows[id] = { l, i: c[0].firstChild, p: c[1], d: c[2], r: c[3], say: c[4] }; }
      box.onchange = (e) => E.from(e.target.value);
      return {
        slow() {
          for (const id of E.IDS) {
            const s = E.S[id], r = rows[id], l = s.k.last(), none = s.state === "none", w = none ? "Not sold there" : E.isDown(id) ? (l || s.state === "lost" ? "Trying again…" : "Connecting…") : !l ? (s.state === "live" ? "No trades heard yet" : "Connecting…") : "";
            r.i.checked = id === E.who(); r.i.disabled = none; r.l.classList.toggle("off", none); r.say.hidden = !w; r.p.hidden = r.d.hidden = r.r.hidden = !!w; if (w) { put(r.say, w); continue; } const d = E.delay(s); put(r.p, F.px(l.p)); put(r.d, d === null ? "–" : `${d.toLocaleString("en-US")} ms`); put(r.r, s.k.rate(E.now()).toFixed(1));
          }
        },
        draw(t, news) { if (news) for (const id of E.IDS) { const l = E.S[id].k.last(), r = rows[id]; if (l && !r.p.hidden) put(r.p, F.px(l.p)); } }, // each row goes up with the big price, so the two never disagree
        gone() { E.from("vembit"); }, // nothing else on the page could switch it back
      };
    },

    // ---------------------------------------------------------------- every change
    log(x, E) {
      x.box.innerHTML = `<div class="fill"><ol class="log"></ol></div>`; const box = x.box.querySelector("ol"), live = () => ({ at: E.now(), k: E.k(x.s()) }); let listed = 0, mine = "";
      const hold = holder(x.head, () => { const v = live(), k = F.track(); for (const [at, p] of v.k.list(v.at - F.LONG, v.at)) if (p === null) k.cut(at); else k.add(p, at); listed = 0; return { at: v.at, k }; });
      return {
        slow() { const now = x.s() + E.who(x.s()); if (now !== mine) { mine = now; hold.loose(); } },
        draw(t) {
          if (t - listed < 120 && t >= listed) return; listed = t; const h = hold.get(), { at: end, k } = h || live(), want = h ? 200 : Math.max(1, Math.floor(box.clientHeight / 34)), out = []; let L = []; for (const w of [8000, 60000, F.LONG]) { L = k.list(end - w, end); if (L.length > want + 1) break; }
          for (let i = L.length - 1; i > 0 && out.length < want; i--) { const [at, p] = L[i], was = L[i - 1][1]; if (p === null || was === null) continue; const up = p > was, [c, m] = E.time(at).split(/ (?=[ap]\.)/); out.push(`<li><time>${c}<i> ${m}</i></time><b>${F.px(p)}</b><span class="${up ? "up" : "dn"}">${up ? "▲" : "▼"} ${F.px(Math.abs(p - was), F.places(p))}</span></li>`); }
          html(box, out.join("") || `<li class="none">No change yet</li>`); box.classList.toggle("held", !!h);
        },
      };
    },
  };
  root.Tiles = Tiles;
})(self);
