/* Crash Test: the Trade tab. A live chart you trade by holding it, a slide, the bots' suggestions and the bots trading by
   themselves, on a pretend $1,000 (desk.js). Real money goes through real.js, only while its switch is on. The switch takes a full
   slide to turn on, and is off again every time the page opens. */
{
  const K = window.Desk, P = window.Prices, $ = (id) => document.getElementById(id), X = () => window.__crash;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const usd = (x) => (x < 0 ? "−$" : "$") + Math.abs(x).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const px = (x) => (x >= 100 ? x.toLocaleString("en", { maximumFractionDigits: 2 }) : x >= 1 ? x.toFixed(4) : x.toPrecision(4));
  const HOLD_MS = 220, WINDOW = 120000;
  const R = window.Real;
  let real = R.fresh(), live = [], lastSync = 0;
  // Every market Vembit trades can be traded here: the twelve coins by their short names, the rest by Vembit's symbol (XAUUSD, NAS100).
  let mkts = [], other = {};
  const mk = (c) => mkts.find((m) => m.id === c) || null, nameOf = (c) => (P.COINS.includes(c) ? c : (mk(c) && mk(c).name) || c);
  const maxLev = (c) => (mk(c) ? mk(c).maxLev : 1000), isOpen = (c) => !mk(c) || mk(c).open, okId = (c) => /^[A-Z0-9]{2,12}$/.test(String(c));
  const barsOf = (c) => (P.COINS.includes(c) ? X() && X().bars(c) : other[c] && other[c].bars) || null;
  // Daily candles for suggestions: the coins' full history (kept by app.js), or a market's last 300 days in one call, kept an hour.
  function loadBars(c) {
    const x = X(); if (!x) return Promise.resolve(null);
    if (P.COINS.includes(c)) return x.days(c).then(() => x.bars(c));
    if (other[c] && Date.now() - other[c].at < 36e5) return Promise.resolve(other[c].bars);
    const call = x.call(); if (!call) return Promise.resolve(null);
    return P.recent(call, P.symbol(c), 300).then((b) => { other[c] = { at: Date.now(), bars: b }; return b; });
  }
  const loadSug = (c) => loadBars(c).then((b) => { if (c === coin && b && b.length > 60) { sug = K.suggest(c, b, ticks[c]); if (on) draw(); } }).catch(() => {});
  async function loadMarkets() {
    const x = X(), call = x && x.call(); if (!call) return;
    try { mkts = await P.markets(call); drawMarkets(); if (on) draw(); } catch (e) { /* the twelve coins still work */ }
  }
  const KIND = { crypto: "Crypto", metal: "Metals", metals: "Metals", commodity: "Energy and commodities", commodities: "Energy and commodities", energy: "Energy and commodities", index: "Indices", indices: "Indices", forex: "Currencies", fx: "Currencies", stock: "Stocks", stocks: "Stocks" };
  function drawMarkets() {
    const sel = $("trMkt"); if (!sel || !mkts.length) return;
    const groups = {}; for (const m of mkts) if (!P.COINS.includes(m.id)) (groups[KIND[m.cls.toLowerCase()] || "Other"] = groups[KIND[m.cls.toLowerCase()] || "Other"] || []).push(m);
    sel.innerHTML = `<option value="">More markets (${mkts.length - P.COINS.length > 0 ? mkts.length - P.COINS.length : 0})</option>` + Object.keys(groups).sort().map((g) => `<optgroup label="${esc(g)}">${groups[g].sort((a, b) => a.name.localeCompare(b.name)).map((m) => `<option value="${esc(m.id)}">${esc(m.name)}${m.open ? "" : " (closed)"} · up to ${m.maxLev}x</option>`).join("")}</optgroup>`).join("");
    sel.value = P.COINS.includes(coin) ? "" : coin;
  }
  function setCoin(c) { if (held || !okId(c)) return; coin = c; sug = null; loadSug(c); draw(); poll(); }
  let coin = "BTC", acct = K.fresh(), ticks = {}, timer = 0, on = false, held = null, sug = null, raf = 0, note = "", tkSide = 1;
  // The leverage slider runs 0 to 100 and reads as 1x to 1000x on a log scale, so 2x and 900x are both easy to reach.
  const levAt = (p) => Math.max(1, Math.min(K.LEV_MAX, Math.round(Math.pow(10, +p * 0.03))));
  const posOf = (lev) => Math.round(Math.log10(Math.max(1, lev)) / 0.03);

  const save = () => { const x = X(); if (x) { x.state.desk = acct; x.state.real = Object.assign({}, real, { busy: false }); x.state.live = live; x.keep(); } };
  const price = (c) => { const t = ticks[c]; return t && t.length ? t[t.length - 1].p : null; };
  const buzz = () => { try { navigator.vibrate(12); } catch (e) { /* no buzz here */ } };

  // ---- live prices, about once a second while this tab is open (Vembit answers 120 times a minute for the whole account).
  async function poll() {
    clearTimeout(timer); if (!on) return;
    const x = X(), call = x && x.call(); if (!call) { say("This tab needs your Vembit connector for live prices."); return; }
    const want = [...new Set([coin, ...acct.open.map((p) => p.coin), ...live.map((p) => p.coin)])];
    try {
      const got = await P.live(call, want), now = Date.now();
      for (const c of Object.keys(got)) {
        const l = (ticks[c] = ticks[c] || []), p = got[c].price;
        if (!l.length || l[l.length - 1].p !== p || now - l[l.length - 1].t > 900) l.push({ t: now, p });
        while (l.length && l[0].t < now - 10 * 60000) l.shift();
        let r = K.tick(acct, c, p, now); acct = r.a; for (const d of r.closed) told(d);
        if (r.closed.length) save();
      }
      const bars = barsOf(coin); if (bars && bars.length > 60) sug = K.suggest(coin, bars, ticks[coin]);
      if (live.length && now - lastSync > 10000) { lastSync = now; sync(call); }
      if (real.on && acct.auto && sug) botsReal(call, sug, now);
      else if (acct.auto && sug) { const r = K.auto(acct, sug, price(coin), now); if (r.did) { acct = r.a; save(); note = r.did.pnl !== undefined ? `The bots closed ${r.did.coin}: ${usd(r.did.pnl)}.` : `The bots went ${r.did.side > 0 ? "long" : "short"} on ${r.did.coin} at ${px(r.did.entry)}.`; } }
      if (held && !held.real && !acct.open.some((p) => p.id === held.id)) held = null;
      if (held && held.real && held.id && !live.some((p) => p.id === held.id)) held = null;
      say(); draw();
    } catch (e) { say("Vembit didn't answer just now; trying again."); }
    timer = setTimeout(poll, held || acct.open.length || live.length ? 1000 : 1500);
  }
  const LIVE = $("trSay").textContent, say = (t) => { $("trSay").textContent = t || LIVE; }; // say(): back to the line about live prices
  const told = (d) => { note = `${d.coin} ${d.side > 0 ? "long" : "short"} closed${d.why === "stop" ? " at its stop" : d.why === "target" ? " at its target" : d.why === "wiped" ? ": wiped out" : ""}: ${usd(d.pnl)}.`; };

  // ---- opening and closing
  // ---- real money: the same moves, sent to Vembit through real.js. Only when the switch is on.
  async function goReal(side, how, why) {
    const x = X(), call = x && x.call(), p = price(coin), m = K.MODES[acct.mode];
    if (!call || !p) { note = "No live price yet."; draw(); return null; }
    note = `Sending a real ${side > 0 ? "long" : "short"} on ${coin}…`; draw();
    const ticketStop = how === "bot" ? m.stop : acct.sl > 0 ? acct.sl : null, ticketTake = how === "bot" ? m.take : acct.tp > 0 ? acct.tp : null;
    if (!isOpen(coin)) { note = `${nameOf(coin)} is closed right now.`; draw(); return null; }
    const a = await R.open(call, real, { coin, symbol: P.symbol(coin), side, lev: Math.min(how === "bot" ? m.lev : acct.lev, maxLev(coin)), price: p, stop: how === "hold" ? null : ticketStop, take: how === "hold" ? null : ticketTake, now: Date.now() });
    if (a.err) { note = a.err; draw(); return null; }
    const pos = { id: "r" + Date.now().toString(36), coin, side, entry: a.entry, margin: a.margin, lev: a.lev, pid: a.pid, how, sl: a.sl, tp: a.tp, at: Date.now(), why: String(why || "").slice(0, 160) };
    live = live.concat([pos]); save(); buzz(); note = `Real ${side > 0 ? "long" : "short"} ${coin} at ${px(a.entry)}: $${a.margin} at ${a.lev}x, stop ${px(a.sl)}.`; draw(); poll(); return pos;
  }
  async function shutReal(id) {
    const p = live.find((x) => x.id === id), x = X(), call = x && x.call(); if (!p || !call || p.closing) return;
    p.closing = true; draw();
    const r = await R.close(call, real, p.pid, Date.now());
    if (r.err) { p.closing = false; note = r.err; draw(); return; }
    live = live.filter((q) => q !== p); save();
    note = r.gone ? `The real ${p.coin} trade had already closed on Vembit.` : `Real ${p.coin} ${p.side > 0 ? "long" : "short"} closed${r.pnl === null ? "." : `: ${usd(r.pnl)} after fees.`}${real.on ? "" : " Today's loss limit was reached, so real money is now off."}`;
    draw();
  }
  // Real trades Vembit closed by itself (a stop or a target) leave the list.
  async function sync(call) {
    try { const l = await call("list_positions", {}), ids = new Set(((l && l.positions) || []).map((x) => String(x.id))); const gone = live.filter((p) => !ids.has(p.pid) && !p.closing); if (gone.length) { live = live.filter((p) => !gone.includes(p)); note = `Vembit closed ${gone.map((p) => p.coin).join(", ")} at its stop or target.`; save(); draw(); } } catch (e) { /* next time */ }
  }
  let botBusy = false;
  async function botsReal(call, s, now) {
    if (botBusy) return; botBusy = true;
    try {
      const mine = live.filter((p) => p.coin === s.coin && p.how === "bot");
      for (const p of mine) if (s.side !== p.side) { await shutReal(p.id); return; }
      if (!s.side || mine.length || !s.along || live.filter((p) => p.how === "bot").length >= K.MODES[acct.mode].most) return;
      await goReal(s.side, "bot", s.say);
    } finally { botBusy = false; }
  }

  function go(side, how, why) {
    if (real.on) { goReal(side, how, why); return null; }
    if (!isOpen(coin)) { note = `${nameOf(coin)} is closed right now.`; draw(); return null; }
    const p = price(coin); const r = K.open(acct, how === "bot" ? { coin, side, price: p, how, why } : { coin, side, price: p, how, why, lev: Math.min(acct.lev, maxLev(coin)), stop: acct.sl, take: acct.tp });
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
    const cs = getComputedStyle(document.body), V = cs.getPropertyValue("--volt").trim() || "#6fe3ff", GN = cs.getPropertyValue("--gain").trim() || "#63f0c0", RD = cs.getPropertyValue("--red").trim() || "#ff6b5e";
    const ink = cs.color, l = ticks[coin] || [], now = Date.now();
    g.fillStyle = "rgba(99,240,192,.06)"; g.fillRect(0, 0, w, h / 2);
    g.fillStyle = "rgba(255,107,94,.06)"; g.fillRect(0, h / 2, w, h / 2); g.strokeStyle = "rgba(209,154,91,.35)"; g.setLineDash([3, 6]); g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke(); g.setLineDash([]);
    g.font = "600 14px 'Sofia Sans', sans-serif"; g.fillStyle = ink; g.globalAlpha = 0.55;
    g.fillText(held ? "" : "Hold here to go long", 12, 22); g.fillText(held ? "" : "Hold here to go short", 12, h - 12); g.globalAlpha = 1;
    if (l.length) {
      const last = l[l.length - 1], pts = l.concat([{ t: now, p: last.p }]).filter((x) => x.t >= now - WINDOW);
      const mine = acct.open.filter((p) => p.coin === coin).concat(live.filter((p) => p.coin === coin)), vals = pts.map((x) => x.p).concat(mine.map((p) => p.entry));
      let lo = Math.min(...vals), hi = Math.max(...vals); const pad = Math.max((hi - lo) * 0.25, last.p * 0.0008); lo -= pad; hi += pad;
      const Xp = (t) => 8 + (w - 72) * (1 - (now - t) / WINDOW), Y = (v) => 30 + (h - 60) * (1 - (v - lo) / (hi - lo));
      for (const p of mine) { g.strokeStyle = p.pid ? "#ff9a5e" : p.side > 0 ? GN : RD; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(0, Y(p.entry)); g.lineTo(w, Y(p.entry)); g.stroke(); g.setLineDash([]); }
      g.strokeStyle = V; g.shadowColor = V; g.shadowBlur = 12; g.lineWidth = 2.5; g.beginPath();
      pts.forEach((x, i) => { const yy = Y(x.p); if (i) g.lineTo(Xp(x.t), yy); else g.moveTo(Math.max(0, Xp(x.t)), yy); }); g.stroke(); g.shadowBlur = 0;
      const lx = Xp(now), ly = Y(last.p); g.fillStyle = ink; g.strokeStyle = V; g.lineWidth = 3; g.beginPath(); g.arc(lx, ly, 6, 0, 7); g.fill(); g.stroke();
      g.fillStyle = ink; g.font = "700 15px 'Sofia Sans Extra Condensed', sans-serif"; g.fillText(px(last.p), lx + 10, ly + 5);
      if (held) {
        const p = held.real ? (live.find((x) => x.id === held.id) && realAsPos(live.find((x) => x.id === held.id))) : acct.open.find((x) => x.id === held.id);
        if (p) { const v = K.pnlOf(p, last.p); g.font = "900 28px 'Sofia Sans Extra Condensed', sans-serif"; g.fillStyle = v < 0 ? RD : GN; g.fillText((v >= 0 ? "+" : "") + usd(v) + "  let go to close", 12, p.side > 0 ? 34 : h - 14); }
      }
    } else { g.fillStyle = ink; g.fillText("Waiting for the first price…", 12, h / 2 + 5); }
    raf = requestAnimationFrame(frame);
  }

  const realAsPos = (p) => ({ side: p.side, size: p.margin * p.lev / p.entry, entry: p.entry, put: p.margin });

  // ---- the rest of the tab
  function draw() {
    const x = X(); if (!x) return;
    const p = price(coin), l = ticks[coin] || [], m = l.filter((t) => t.t >= Date.now() - 60000), ch = m.length > 1 ? m[m.length - 1].p / m[0].p - 1 : 0;
    $("trPrice").textContent = p ? px(p) : "…"; $("trMove").textContent = m.length > 1 ? `${ch >= 0 ? "+" : "−"}${Math.abs(ch * 100).toFixed(2)}% in the last minute` : "";
    $("trMove").className = ch < 0 ? "bad" : "";
    for (const b of $("trCoins").children) b.setAttribute("aria-pressed", b.dataset.c === coin);
    if ($("trMkt") && document.activeElement !== $("trMkt")) $("trMkt").value = mk(coin) && !P.COINS.includes(coin) && !["XAUUSD", "XAGUSD"].includes(coin) ? coin : "";
    $("trWhich").textContent = `${nameOf(coin)}${real.on ? " · real money is on" : " · pretend money"}`;
    for (const b of $("trMode").children) b.setAttribute("aria-pressed", b.dataset.m === acct.mode);
    $("trModeSay").textContent = K.MODES[acct.mode].say;
    drawAmt(p); drawTicket(p);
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
    $("rlState").textContent = real.on ? `Real money is ON: each trade is $${real.per} of your Vembit money (the amount you picked, at most $${R.CAP}) at the leverage you picked (the bots' own trades use the mode's), always with a stop. Today's real losses: $${real.lost.toFixed(2)} of your $${real.limit} limit.` : "Real money is off. Everything on this tab is pretend.";
    $("rlState").className = real.on ? "rlon" : "note"; $("rlOff").hidden = !real.on; $("rlRail").hidden = real.on; for (const [id, v] of [["rlLimit", real.limit]]) if (document.activeElement !== $(id)) $(id).value = v;
    $("view-trade").classList.toggle("realmode", real.on);
    $("rlOpen").innerHTML = live.map((o) => { const v = price(o.coin) ? K.pnlOf(realAsPos(o), price(o.coin)) : 0; return `<div class="run real"><header><b>Real ${o.side > 0 ? "long" : "short"} ${o.coin} at ${px(o.entry)}</b><span class="${v < 0 ? "bad" : ""}"><b>about ${v >= 0 ? "+" : ""}${usd(v)}</b></span></header><p class="note">$${o.margin} at ${o.lev}x, stop ${px(o.sl)}${o.tp ? `, target ${px(o.tp)}` : ""}. ${o.how === "bot" ? "The bots' trade." : o.how === "hold" ? "Held." : o.how === "ticket" ? "Order." : "Slid."}</p><button type="button" data-rclose="${esc(o.id)}"${o.closing ? " disabled" : ""}>${o.closing ? "Closing…" : "Close for real"}</button></div>`; }).join("");
    $("trOpen").innerHTML = acct.open.length ? acct.open.map((o) => {
      const v = K.pnlOf(o, price(o.coin) || o.entry);
      return `<div class="run"><header><b>${o.side > 0 ? "Long" : "Short"} ${o.coin} at ${px(o.entry)}</b><span class="${v < 0 ? "bad" : ""}"><b>${v >= 0 ? "+" : ""}${usd(v)}</b></span></header>
        <p class="note">${usd(o.put)} at ${o.lev}x, ${o.how === "hold" ? "held" : o.how === "bot" ? "the bots' trade" : o.how === "ticket" ? "order" : "slid"}${o.stop ? `, stop ${px(o.stop)}, target ${px(o.take)}` : ""}</p>${o.how === "hold" ? "" : `<button type="button" data-close="${esc(o.id)}">Close</button>`}</div>`;
    }).join("") + (acct.open.length > 1 ? `<button type="button" id="trAll">Close all</button>` : "") : `<p class="note">No trades open.</p>`;
    const all = $("trAll"); if (all) all.onclick = () => { for (const o of acct.open.slice()) shut(o.id, "you"); };
    $("trDone").innerHTML = acct.done.slice(-8).reverse().map((d) => `<div class="bars"><div class="r"><b>${d.coin}</b><span>${d.side > 0 ? "Long" : "Short"} ${px(d.entry)} to ${px(d.exit)}</span><span class="${d.pnl < 0 ? "bad" : ""}">${d.pnl >= 0 ? "+" : ""}${usd(d.pnl)}</span></div></div>`).join("");
    if (!raf && on) raf = requestAnimationFrame(frame);
  }

  // The amount picker: one amount for pretend trades and real ones. Real trades never use more than real.js's cap.
  function drawAmt(p) {
    const z = K.sizeOf(acct, p || 1, coin), m = K.MODES[acct.mode];
    for (const b of $("trAmt").children) b.setAttribute("aria-pressed", +b.dataset.a === acct.amt || (!acct.amt && b.dataset.a === "0"));
    if (document.activeElement !== $("trAmtIn")) $("trAmtIn").value = acct.amt && ![5, 10, 25, 50, 100, 250].includes(acct.amt) ? acct.amt : "";
    $("trAmtV").textContent = usd(real.on ? Math.min(z.put, R.CAP) : z.put);
    const how = acct.amt ? "" : `${m.name} puts ${m.stake}% of the pretend account in. `;
    const realLine = real.on ? (acct.amt > R.CAP ? ` Real trades stop at $${R.CAP}, the most one real trade can use.` : ` Real trades use $${real.per}.`) : "";
    $("trAmtSay").textContent = `${how}Leverage up to 1000x, pretend or real.${realLine}`;
  }
  // The order ticket: long or short, margin, leverage, take profit and stop loss, and what they add up to.
  function drawTicket(p) {
    const cap = maxLev(coin), z0 = K.sizeOf(acct, p || 1, coin), z = z0.lev > cap ? K.sizeOf(Object.assign({}, acct, { lev: cap }), p || 1, coin) : z0, liq = p ? p * (1 - tkSide / z.lev) : null, m = K.MODES[acct.mode];
    for (const b of $("tkSide").children) b.setAttribute("aria-pressed", +b.dataset.side === tkSide);
    $("tkLevV").textContent = z.lev + "x"; $("tkCap").textContent = `${nameOf(coin)}: up to ${cap}x on Vembit${isOpen(coin) ? "" : ", closed right now"}.${z0.lev > cap ? ` Your ${z0.lev}x is cut to ${cap}x here.` : ""}`; if (document.activeElement !== $("tkLev")) $("tkLev").value = posOf(z.lev);
    for (const b of $("tkLevQ").children) b.setAttribute("aria-pressed", +b.dataset.l === z.lev);
    for (const [id, v] of [["tkTp", acct.tp], ["tkSl", acct.sl]]) if (document.activeElement !== $(id)) $(id).value = v > 0 ? v : "";
    const custom = !(z.lev === m.lev && acct.sl === m.stop && acct.tp === m.take);
    for (const b of $("trMode").children) b.setAttribute("aria-pressed", !custom && b.dataset.m === acct.mode);
    const line = (k, v, cls) => `<div class="tkline"><span>${k}</span><b${cls ? ` class="${cls}"` : ""}>${v}</b></div>`;
    $("tkSum").innerHTML = line("Position size", usd(z.controls)) + line("Liquidation", liq ? `${px(liq)} (${z.room < 1 ? z.room.toFixed(2) : z.room.toFixed(1)}% away)` : "…", z.room <= 0.5 ? "bad" : "")
      + line("Spread and fees", `about ${usd(z.fee)}`) + line("At the stop", z.stop > 0 ? (z.stop >= z.room ? "wiped out first: " : "") + "−" + usd(Math.min(z.put, z.atStop)) : "no stop: wiped at liquidation", "bad")
      + line("At the target", z.take > 0 ? "+" + usd(z.controls * z.take / 100) : "no target", "good")
      + (real.on ? line("Real orders", `$${Math.min(z.put, R.CAP)} at ${Math.min(z.lev, R.LEV_MAX)}x, your stop and target (the bots use ${Math.min(m.lev, cap)}x)`, "rlon") : "");
    const g = $("tkGo"); g.textContent = `${real.on ? (tkSide > 0 ? "Real long" : "Real short") : tkSide > 0 ? "Long" : "Short"} ${nameOf(coin)} at ${z.lev}x`; g.disabled = !isOpen(coin); g.className = "tkgo " + (tkSide > 0 ? "long" : "short");
  }
  function setTicket(o) { acct = K.tidy(Object.assign({}, acct, o)); save(); draw(); }

  function setAmt(v) {
    v = Math.max(0, Math.min(K.AMT_MAX, Math.round(+v || 0)));
    acct = Object.assign({}, acct, { amt: v });
    if (v > 0) real = R.tidy(Object.assign({}, real, { per: Math.min(v, R.CAP) }));
    note = v ? `Each trade now puts in ${usd(v)}.` : `Each trade now uses ${K.MODES[acct.mode].name}'s share of the account.`;
    save(); draw();
  }

  function wire() {
    $("trAmt").addEventListener("click", (e) => { const b = e.target.closest("[data-a]"); if (b) { buzz(); setAmt(+b.dataset.a); } });
    $("tkSide").addEventListener("click", (e) => { const b = e.target.closest("[data-side]"); if (b) { tkSide = +b.dataset.side; buzz(); draw(); } });
    $("tkLev").addEventListener("input", (e) => { acct = Object.assign({}, acct, { lev: levAt(e.target.value) }); draw(); });
    $("tkLev").addEventListener("change", () => save());
    $("tkLevQ").addEventListener("click", (e) => { const b = e.target.closest("[data-l]"); if (b) { buzz(); setTicket({ lev: +b.dataset.l }); } });
    for (const [id, k] of [["tkTp", "tp"], ["tkSl", "sl"]]) $(id).addEventListener("change", (e) => setTicket({ [k]: e.target.value === "" ? 0 : +e.target.value }));
    $("tkGo").addEventListener("click", () => { if (held) return; go(tkSide, "ticket", "Order ticket"); });
    $("tkTabs").addEventListener("click", (e) => { const b = e.target.closest("[data-pt]"); if (!b) return; for (const x of $("tkTabs").children) x.setAttribute("aria-selected", x === b); for (const d of document.querySelectorAll(".tkpos > div[data-pt]")) d.hidden = d.dataset.pt !== b.dataset.pt; });
    $("trAmtIn").addEventListener("change", (e) => { const v = +e.target.value; if (v >= 1) setAmt(v); });
    $("trCoins").innerHTML = P.COINS.concat(["XAUUSD", "XAGUSD"]).map((c) => `<button type="button" data-c="${c}">${c === "XAUUSD" ? "Gold" : c === "XAGUSD" ? "Silver" : c}</button>`).join("");
    $("trCoins").addEventListener("click", (e) => { const b = e.target.closest("[data-c]"); if (b) setCoin(b.dataset.c); });
    $("trMkt").addEventListener("change", (e) => { if (e.target.value) setCoin(e.target.value); });
    $("trMode").addEventListener("click", (e) => { const b = e.target.closest("[data-m]"); if (!b) return; const m = K.MODES[b.dataset.m]; acct = Object.assign({}, acct, { mode: b.dataset.m, lev: m.lev, sl: m.stop, tp: m.take }); note = m.say; save(); draw(); });
    $("trAuto").addEventListener("change", (e) => { acct = Object.assign({}, acct, { auto: e.target.checked }); note = e.target.checked ? "The bots will trade by themselves while this tab is open." : "The bots have stopped trading by themselves. Their open trades stay until you close them."; save(); draw(); });
    $("trOpen").addEventListener("click", (e) => { const b = e.target.closest("[data-close]"); if (b) shut(b.dataset.close, "you"); });
    $("trReset").addEventListener("click", (e) => {
      const b = e.target; if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Tap again to start over with $1,000"; setTimeout(() => { delete b.dataset.sure; b.textContent = "Start over"; }, 4000); return; }
      delete b.dataset.sure; b.textContent = "Start over"; acct = Object.assign(K.fresh(), { mode: acct.mode }); held = null; note = "A fresh pretend $1,000."; save(); draw();
    });
    // Hold the chart: top half long, bottom half short; let go to close. A quick tap does nothing.
    const cv = $("trChart"); let down = null;
    const start = (side) => {
      if (held) return;
      if (real.on) { held = { real: true, side }; goReal(side, "hold", "Held on the chart").then((p) => { if (!p) { held = null; return; } if (held && held.real && !held.id) held.id = p.id; else shutReal(p.id); }); return; }
      const p = go(side, "hold", "Held on the chart"); if (p) held = { id: p.id };
    };
    const end = () => { if (!held) return; const h = held; held = null; if (h.real) { if (h.id) shutReal(h.id); } else shut(h.id, "you"); };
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
    $("rlOpen").addEventListener("click", (e) => { const b = e.target.closest("[data-rclose]"); if (b) shutReal(b.dataset.rclose); });
    $("rlOff").addEventListener("click", () => { real = Object.assign({}, real, { on: false }); note = "Real money is off. Open real trades stay open until you close them or they reach their stop."; save(); draw(); });
    const num = (el, f) => el.addEventListener("change", () => { real = R.tidy(Object.assign({}, real, f(+el.value))); save(); draw(); });
    num($("rlLimit"), (v) => ({ limit: v }));
    // Turning real money on takes a full slide to the right, so it can't happen by a stray tap.
    const k = $("rlKnob"), rail = $("rlRail"); let sx = null;
    k.addEventListener("pointerdown", (e) => { sx = e.clientX; try { k.setPointerCapture(e.pointerId); } catch (x) { /* gone */ } });
    k.addEventListener("pointermove", (e) => { if (sx === null) return; const room = rail.clientWidth - k.offsetWidth - 8, by = Math.max(0, Math.min(room, e.clientX - sx)); k.style.transform = `translateX(${by}px)`; k.dataset.full = by >= room - 2 ? "1" : ""; });
    const let_ = () => { if (sx === null) return; sx = null; const full = k.dataset.full === "1"; k.style.transform = ""; k.dataset.full = ""; if (full) { const r2 = R.tidy(Object.assign({}, real, { on: true })), why = R.check(r2, Date.now()); if (why) { note = why; } else { real = r2; note = "Real money is on. Holds, slides, Take it and the bots now place real orders."; buzz(); } save(); draw(); } };
    k.addEventListener("pointerup", let_); k.addEventListener("pointercancel", () => { sx = null; k.style.transform = ""; });
    k.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.shiftKey) { real = R.tidy(Object.assign({}, real, { on: true })); save(); draw(); } });
    const L = window.LINKS || {}; if (L.PRICES && /^https:\/\//.test(L.PRICES)) { $("trWin").href = L.PRICES; $("trWin").hidden = false; }
  }

  // Called by app.js when the tab opens or closes, and once the stored account has been read.
  let wired = false;
  window.CrashTrade = {
    show(yes) {
      if (!wired) { wired = true; wire(); }
      on = yes; if (!yes) { clearTimeout(timer); end0(); return; }
      const x = X(); if (x && x.state.desk) acct = K.tidy(x.state.desk);
      if (x) { real = Object.assign(R.tidy(x.state.real), { on: on && real.on }); live = Array.isArray(x.state.live) ? x.state.live.filter((p) => p && p.pid && p.coin && (p.side === 1 || p.side === -1) && +p.entry > 0 && +p.margin > 0) : []; if (acct.amt > 0) real = R.tidy(Object.assign({}, real, { per: Math.min(acct.amt, R.CAP) })); }
      loadSug(coin); if (!mkts.length) loadMarkets();
      draw(); poll();
    },
    // A trade for a lock the brain made. Says in a line what happened.
    follow(c, side, why, p) {
      if (!okId(c) || !(p > 0)) return `${c}  NO TRADE: NO PRICE`;
      if (!isOpen(c)) return `${c}  NO TRADE: THE MARKET IS CLOSED`;
      if (acct.open.some((o) => o.coin === c) || live.some((o) => o.coin === c)) return `${c}  ALREADY HAS A TRADE OPEN`;
      const l = (ticks[c] = ticks[c] || []); l.push({ t: Date.now(), p }); if (held) return `${c}  NO TRADE WHILE YOU HOLD THE CHART`;
      coin = c; sug = null;
      if (real.on) { goReal(side, "bot", why); return `${c}  SENDING A REAL ${side > 0 ? "LONG" : "SHORT"}`; }
      const r = K.open(acct, { coin: c, side, price: p, how: "bot", why }); if (r.err) return `${c}  NO TRADE: ${r.err.toUpperCase()}`;
      acct = r.a; save(); note = `The brain went ${side > 0 ? "long" : "short"} on ${c} at ${px(p)}.`; if (on) draw();
      return `${c}  PRETEND ${side > 0 ? "LONG" : "SHORT"} AT ${px(p)}`;
    },
    pick(c) { if (!okId(c) || held) return; coin = c; sug = null; loadSug(c); },
    load(a) { acct = K.tidy(a); const x = X(); if (x) { real = Object.assign(R.tidy(x.state.real), { on: real.on }); live = Array.isArray(x.state.live) ? x.state.live.filter((p) => p && p.pid && p.coin && +p.entry > 0 && +p.margin > 0) : live; } if (on) draw(); },
  };
  // Leaving the tab while holding closes the hold, as letting go would.
  function end0() { if (!held) return; const h = held; held = null; if (h.real) { if (h.id) shutReal(h.id); } else shut(h.id, "you"); }
}
