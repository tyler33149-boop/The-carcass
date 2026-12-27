/* Crash Test: the Trade tab. A live chart you trade by holding it, a slide, the bots' suggestions and the bots trading by
   themselves, on a pretend $1,000 (desk.js). Real money is off: nothing in this file can place an order anywhere. */
{
  const K = window.Desk, P = window.Prices, $ = (id) => document.getElementById(id), X = () => window.__crash;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const usd = (x) => (x < 0 ? "−$" : "$") + Math.abs(x).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const px = (x) => (x >= 100 ? x.toLocaleString("en", { maximumFractionDigits: 2 }) : x >= 1 ? x.toFixed(4) : x.toPrecision(4));
  const HOLD_MS = 220, WINDOW = 120000;
  let coin = "BTC", acct = K.fresh(), ticks = {}, timer = 0, on = false, held = null, sug = null, raf = 0, note = "";

  const save = () => { const x = X(); if (x) { x.state.desk = acct; x.keep(); } };
  const price = (c) => { const t = ticks[c]; return t && t.length ? t[t.length - 1].p : null; };
  const buzz = () => { try { navigator.vibrate(12); } catch (e) { /* no buzz here */ } };

  // ---- live prices, about once a second while this tab is open (Vembit answers 120 times a minute for the whole account).
  async function poll() {
    clearTimeout(timer); if (!on) return;
    const x = X(), call = x && x.call(); if (!call) { say("This tab needs your Vembit connector for live prices."); return; }
    const want = [...new Set([coin, ...acct.open.map((p) => p.coin)])];
    try {
      const got = await P.live(call, want), now = Date.now();
      for (const c of Object.keys(got)) {
        const l = (ticks[c] = ticks[c] || []), p = got[c].price;
        if (!l.length || l[l.length - 1].p !== p || now - l[l.length - 1].t > 900) l.push({ t: now, p });
        while (l.length && l[0].t < now - 10 * 60000) l.shift();
        let r = K.tick(acct, c, p, now); acct = r.a; for (const d of r.closed) told(d);
        if (r.closed.length) save();
      }
      const bars = x.bars(coin); if (bars) sug = K.suggest(coin, bars, ticks[coin]);
      if (acct.auto && sug) { const r = K.auto(acct, sug, price(coin), now); if (r.did) { acct = r.a; save(); note = r.did.pnl !== undefined ? `The bots closed ${r.did.coin}: ${usd(r.did.pnl)}.` : `The bots went ${r.did.side > 0 ? "long" : "short"} on ${r.did.coin} at ${px(r.did.entry)}.`; } }
      if (held && !acct.open.some((p) => p.id === held.id)) held = null;
      draw();
    } catch (e) { say("Vembit didn't answer just now; trying again."); }
    timer = setTimeout(poll, held || acct.open.length ? 1000 : 1500);
  }
  const say = (t) => { $("trSay").textContent = t; };
  const told = (d) => { note = `${d.coin} ${d.side > 0 ? "long" : "short"} closed${d.why === "stop" ? " at its stop" : d.why === "target" ? " at its target" : d.why === "wiped" ? ": wiped out" : ""}: ${usd(d.pnl)}.`; };

  // ---- opening and closing
  function go(side, how, why) {
    const p = price(coin); const r = K.open(acct, { coin, side, price: p, how, why });
    if (r.err) { note = r.err; draw(); return null; }
    acct = r.a; save(); buzz(); note = `${side > 0 ? "Long" : "Short"} ${coin} at ${px(p)}, ${usd(r.p.put)} at ${r.p.lev}x.`; draw(); poll(); return r.p;
  }
  function shut(id, why) {
    const p = acct.open.find((x) => x.id === id); if (!p) return;
    const r = K.close(acct, id, price(p.coin) || p.entry, why); acct = r.a; save(); told(r.d); draw();
  }

  // ---- the chart: the last two minutes, eased from one reading to the next so it moves smoothly.
  function frame() {
    raf = 0; if (!on) return;
    const cv = $("trChart"), w = cv.clientWidth, h = cv.clientHeight, dpr = devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext && cv.getContext("2d"); if (!g || !w) { raf = requestAnimationFrame(frame); return; } g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const ink = getComputedStyle(document.body).color, l = ticks[coin] || [], now = Date.now();
    g.fillStyle = "rgba(255,212,0,.16)"; g.fillRect(0, 0, w, h / 2);
    g.fillStyle = "rgba(200,32,26,.07)"; g.fillRect(0, h / 2, w, h / 2);
    g.font = "600 14px 'Sofia Sans', sans-serif"; g.fillStyle = ink; g.globalAlpha = 0.55;
    g.fillText(held ? "" : "Hold here to go long", 12, 22); g.fillText(held ? "" : "Hold here to go short", 12, h - 12); g.globalAlpha = 1;
    if (l.length) {
      const last = l[l.length - 1], pts = l.concat([{ t: now, p: last.p }]).filter((x) => x.t >= now - WINDOW);
      const mine = acct.open.filter((p) => p.coin === coin), vals = pts.map((x) => x.p).concat(mine.map((p) => p.entry));
      let lo = Math.min(...vals), hi = Math.max(...vals); const pad = Math.max((hi - lo) * 0.25, last.p * 0.0008); lo -= pad; hi += pad;
      const Xp = (t) => 8 + (w - 72) * (1 - (now - t) / WINDOW), Y = (v) => 30 + (h - 60) * (1 - (v - lo) / (hi - lo));
      for (const p of mine) { g.strokeStyle = p.side > 0 ? "#1f9d55" : "#c8201a"; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(0, Y(p.entry)); g.lineTo(w, Y(p.entry)); g.stroke(); g.setLineDash([]); }
      g.strokeStyle = ink; g.lineWidth = 2.5; g.beginPath();
      pts.forEach((x, i) => { const yy = Y(x.p); if (i) g.lineTo(Xp(x.t), yy); else g.moveTo(Math.max(0, Xp(x.t)), yy); }); g.stroke();
      const lx = Xp(now), ly = Y(last.p); g.fillStyle = "#ffd400"; g.strokeStyle = "#111"; g.lineWidth = 2; g.beginPath(); g.arc(lx, ly, 6, 0, 7); g.fill(); g.stroke();
      g.fillStyle = ink; g.font = "700 15px 'Sofia Sans Extra Condensed', sans-serif"; g.fillText(px(last.p), lx + 10, ly + 5);
      if (held) {
        const p = acct.open.find((x) => x.id === held.id);
        if (p) { const v = K.pnlOf(p, last.p); g.font = "900 28px 'Sofia Sans Extra Condensed', sans-serif"; g.fillStyle = v < 0 ? "#c8201a" : ink; g.fillText((v >= 0 ? "+" : "") + usd(v) + "  let go to close", 12, p.side > 0 ? 34 : h - 14); }
      }
    } else { g.fillStyle = ink; g.fillText("Waiting for the first price…", 12, h / 2 + 5); }
    raf = requestAnimationFrame(frame);
  }

  // ---- the rest of the tab
  function draw() {
    const x = X(); if (!x) return;
    const p = price(coin), l = ticks[coin] || [], m = l.filter((t) => t.t >= Date.now() - 60000), ch = m.length > 1 ? m[m.length - 1].p / m[0].p - 1 : 0;
    $("trPrice").textContent = p ? px(p) : "…"; $("trMove").textContent = m.length > 1 ? `${ch >= 0 ? "+" : "−"}${Math.abs(ch * 100).toFixed(2)}% in the last minute` : "";
    $("trMove").className = ch < 0 ? "bad" : "";
    for (const b of $("trCoins").children) b.setAttribute("aria-pressed", b.dataset.c === coin);
    for (const b of $("trMode").children) b.setAttribute("aria-pressed", b.dataset.m === acct.mode);
    $("trModeSay").textContent = K.MODES[acct.mode].say;
    const prices = {}; for (const c in ticks) prices[c] = price(c);
    const eq = K.equity(acct, prices), st = K.stats(acct);
    $("trEq").textContent = usd(eq); $("trEq").className = "big" + (eq < K.START ? " bad" : "");
    $("trStats").textContent = `${st.trades} trade${st.trades === 1 ? "" : "s"} closed, ${st.wins} won, ${usd(st.sum)} in all. Free to bet: ${usd(acct.cash)}.`;
    $("trNote").textContent = note;
    $("trAuto").checked = acct.auto;
    if (!sug) $("trSug").innerHTML = `<p class="note">Suggestions come once ${coin}'s daily prices have loaded.</p>`;
    else $("trSug").innerHTML = `<p><b>${sug.side ? (sug.side > 0 ? "Up" : "Down") + (sug.strong ? ", all three bots agree" : ", two of three bots agree") : "No suggestion"}.</b> ${esc(sug.say)}</p>` +
      (sug.side ? `<button type="button" id="trTake" class="go">Take it: ${sug.side > 0 ? "long" : "short"} ${coin}</button>` : "");
    const t = $("trTake"); if (t) t.onclick = () => go(sug.side, "slide", sug.say);
    $("trOpen").innerHTML = acct.open.length ? acct.open.map((o) => {
      const v = K.pnlOf(o, price(o.coin) || o.entry);
      return `<div class="run"><header><b>${o.side > 0 ? "Long" : "Short"} ${o.coin} at ${px(o.entry)}</b><span class="${v < 0 ? "bad" : ""}"><b>${v >= 0 ? "+" : ""}${usd(v)}</b></span></header>
        <p class="note">${usd(o.put)} at ${o.lev}x, ${o.how === "hold" ? "held" : o.how === "bot" ? "the bots' trade" : "slid"}${o.stop ? `, stop ${px(o.stop)}, target ${px(o.take)}` : ""}</p>${o.how === "hold" ? "" : `<button type="button" data-close="${esc(o.id)}">Close</button>`}</div>`;
    }).join("") + (acct.open.length > 1 ? `<button type="button" id="trAll">Close all</button>` : "") : `<p class="note">No trades open.</p>`;
    const all = $("trAll"); if (all) all.onclick = () => { for (const o of acct.open.slice()) shut(o.id, "you"); };
    $("trDone").innerHTML = acct.done.slice(-8).reverse().map((d) => `<div class="bars"><div class="r"><b>${d.coin}</b><span>${d.side > 0 ? "Long" : "Short"} ${px(d.entry)} to ${px(d.exit)}</span><span class="${d.pnl < 0 ? "bad" : ""}">${d.pnl >= 0 ? "+" : ""}${usd(d.pnl)}</span></div></div>`).join("");
    if (!raf && on) raf = requestAnimationFrame(frame);
  }

  function wire() {
    $("trCoins").innerHTML = P.COINS.map((c) => `<button type="button" data-c="${c}">${c}</button>`).join("");
    $("trCoins").addEventListener("click", (e) => { const b = e.target.closest("[data-c]"); if (!b || held) return; coin = b.dataset.c; sug = null; X().days(coin).then(() => { sug = K.suggest(coin, X().bars(coin), ticks[coin]); draw(); }).catch(() => {}); draw(); poll(); });
    $("trMode").addEventListener("click", (e) => { const b = e.target.closest("[data-m]"); if (!b) return; acct = Object.assign({}, acct, { mode: b.dataset.m }); save(); draw(); });
    $("trAuto").addEventListener("change", (e) => { acct = Object.assign({}, acct, { auto: e.target.checked }); note = e.target.checked ? "The bots will trade by themselves while this tab is open." : "The bots have stopped trading by themselves. Their open trades stay until you close them."; save(); draw(); });
    $("trOpen").addEventListener("click", (e) => { const b = e.target.closest("[data-close]"); if (b) shut(b.dataset.close, "you"); });
    $("trReset").addEventListener("click", (e) => {
      const b = e.target; if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Tap again to start over with $1,000"; setTimeout(() => { delete b.dataset.sure; b.textContent = "Start over"; }, 4000); return; }
      delete b.dataset.sure; b.textContent = "Start over"; acct = Object.assign(K.fresh(), { mode: acct.mode }); held = null; note = "A fresh pretend $1,000."; save(); draw();
    });
    // Hold the chart: top half long, bottom half short; let go to close. A quick tap does nothing.
    const cv = $("trChart"); let down = null;
    const start = (side) => { if (held) return; const p = go(side, "hold", "Held on the chart"); if (p) held = { id: p.id }; };
    const end = () => { if (held) { shut(held.id, "you"); held = null; } };
    cv.addEventListener("pointerdown", (e) => {
      const r = cv.getBoundingClientRect(), side = e.clientY - r.top < r.height / 2 ? 1 : -1;
      try { cv.setPointerCapture(e.pointerId); } catch (x) { /* gone */ }
      down = setTimeout(() => { down = null; start(side); }, HOLD_MS);
    });
    const up = () => { if (down) { clearTimeout(down); down = null; } end(); };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up); cv.addEventListener("lostpointercapture", up);
    cv.addEventListener("contextmenu", (e) => e.preventDefault());
    cv.addEventListener("keydown", (e) => { const s = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0; if (s) { e.preventDefault(); if (!e.repeat) start(s); } });
    cv.addEventListener("keyup", (e) => { if (e.key === "ArrowUp" || e.key === "ArrowDown") end(); });
    // The slide: up to buy, down to sell; the trade stays open with the mode's stop and target.
    const g = $("trGrab"), ROOM = 56; let s = null;
    const look = (by) => { const d = by <= -14 ? 1 : by >= 14 ? -1 : 0, ready = Math.abs(by) >= ROOM; g.classList.toggle("buy", d > 0); g.classList.toggle("sell", d < 0); $("trGrabT").textContent = d ? (ready ? `Let go to ${d > 0 ? "buy" : "sell"}` : "Keep sliding") : "Slide up to buy, down to sell"; return ready ? d : 0; };
    g.addEventListener("pointerdown", (e) => { s = { y: e.clientY, r: 0 }; try { g.setPointerCapture(e.pointerId); } catch (x) { /* gone */ } });
    g.addEventListener("pointermove", (e) => { if (!s) return; const by = Math.max(-64, Math.min(64, e.clientY - s.y)), r = look(by); if (r && !s.r) buzz(); s.r = r; g.style.transform = `translateY(${by}px)`; });
    const drop = (fire) => () => { if (!s) return; const d = fire ? s.r : 0; s = null; g.style.transform = ""; look(0); if (d) go(d, "slide", "Slid"); };
    g.addEventListener("pointerup", drop(true)); g.addEventListener("pointercancel", drop(false));
    g.addEventListener("keydown", (e) => { const d = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0; if (d) { e.preventDefault(); if (!e.repeat) go(d, "slide", "Slid"); } });
    const L = window.LINKS || {}; if (L.PRICES && /^https:\/\//.test(L.PRICES)) { $("trWin").href = L.PRICES; $("trWin").hidden = false; }
  }

  // Called by app.js when the tab opens or closes, and once the stored account has been read.
  let wired = false;
  window.CrashTrade = {
    show(yes) {
      if (!wired) { wired = true; wire(); }
      on = yes; if (!yes) { clearTimeout(timer); end0(); return; }
      const x = X(); if (x && x.state.desk) acct = K.tidy(x.state.desk);
      x.days(coin).then(() => { sug = K.suggest(coin, x.bars(coin), ticks[coin]); draw(); }).catch(() => {});
      draw(); poll();
    },
    load(a) { acct = K.tidy(a); if (on) draw(); },
  };
  // Leaving the tab while holding closes the hold, as letting go would.
  function end0() { if (held) { shut(held.id, "you"); held = null; } }
}
