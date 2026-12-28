/* Crash Test: the Vembit tab. Your real account, read from your own Vembit connector: money, open positions with live profit and
   loss, closed trades, and your Vembit bots with their results. It only reads. It never opens, closes, starts or stops anything.
   It asks lightly, because Vembit answers about 120 times a minute for everything on the account together: the account and
   positions every 30 seconds while the tab is open, closed trades and bots every 2 minutes. */
{
  const $ = (id) => document.getElementById(id), X = () => window.__crash;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (x) => (Number.isFinite(+x) ? +x : 0);
  const usd = (x) => { x = num(x); return (x < 0 ? "−$" : "$") + Math.abs(x).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  const sgn = (x) => (num(x) > 0 ? "+" : "") + usd(x);
  const px = (x) => { x = num(x); return x >= 100 ? x.toLocaleString("en", { maximumFractionDigits: 2 }) : x >= 1 ? x.toFixed(4) : x.toPrecision(4); };
  const when = (t) => (Number.isFinite(+t) && +t > 0 ? new Date(+t).toLocaleString("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
  const sym = (s) => String(s || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 16);
  let on = false, fast = 0, slow = 0, acct = null, pos = [], hist = [], next = null, bots = [], at = { fast: 0, slow: 0 }, err = "";

  async function call(tool, input) { const c = X() && X().call(); if (!c) throw new Error("no connector"); return c(tool, input || {}); }

  async function readFast() {
    clearTimeout(fast); if (!on) return;
    try { const a = await call("get_account"); const p = await call("list_positions"); acct = a || null; pos = (p && Array.isArray(p.positions)) ? p.positions : []; at.fast = Date.now(); err = ""; }
    catch (e) { err = X() && X().call() ? "Vembit didn't answer just now. Trying again in 30 seconds." : "This tab needs your Vembit connector."; }
    draw(); fast = setTimeout(readFast, 30000);
  }
  async function readSlow() {
    clearTimeout(slow); if (!on) return;
    try { const h = await call("get_history", { limit: 50 }); hist = (h && Array.isArray(h.trades)) ? h.trades : []; next = h && h.nextBefore ? String(h.nextBefore) : null;
      const b = await call("list_bots"); bots = (b && Array.isArray(b.bots)) ? b.bots : []; at.slow = Date.now(); }
    catch (e) { /* the fast read says what's wrong */ }
    draw(); slow = setTimeout(readSlow, 120000);
  }
  async function more() {
    if (!next) return; $("vbMore").disabled = true;
    try { const h = await call("get_history", { limit: 50, before: next }); hist = hist.concat((h && h.trades) || []); next = h && h.nextBefore ? String(h.nextBefore) : null; } catch (e) { /* keep what we have */ }
    $("vbMore").disabled = false; draw();
  }

  function draw() {
    if (!on) return;
    $("vbErr").textContent = err; $("vbErr").hidden = !err;
    const a = acct || {};
    $("vbEq").textContent = acct ? usd(a.equity) : "…";
    $("vbFigs").innerHTML = acct ? [["Cash", usd(a.cash)], ["Free to trade", usd(a.available)], ["Open profit or loss", sgn(a.unrealisedPnl)], ["Open positions", String(num(a.openPositions))]]
      .map(([k, v]) => `<div><b class="big ${k === "Open profit or loss" && num(a.unrealisedPnl) < 0 ? "bad" : ""}">${esc(v)}</b><span>${esc(k)}</span></div>`).join("") : "";
    const notes = [];
    if (acct && num(a.equity) <= 0) notes.push("Your Vembit account has no money in it right now, so real orders from the Trade tab can't go through until you add funds on Vembit.");
    if (a.tradingHalted || a.apiTradingHalted) notes.push("Trading is paused on your Vembit account.");
    $("vbNote").textContent = notes.join(" "); $("vbNote").hidden = !notes.length;
    $("vbAt").textContent = at.fast ? `Read from Vembit at ${new Date(at.fast).toLocaleTimeString("en", { hour: "numeric", minute: "2-digit", second: "2-digit" })}. Updates every 30 seconds while this tab is open.` : "";
    $("vbPos").innerHTML = pos.length ? pos.map((p) => { const u = num(p.unrealisedPnl); return `<div class="run"><header><b>${p.side === "short" ? "Short" : "Long"} ${esc(sym(p.symbol || p.slug))} at ${esc(px(p.entry))}</b><b class="${u < 0 ? "bad" : "good"}">${esc(sgn(u))}</b></header>
      <p class="note">${esc(usd(p.margin))} at ${esc(num(p.leverage))}x · now ${esc(px(p.markPrice))}${p.sl ? ` · stop ${esc(px(p.sl))}` : " · no stop"}${p.tp ? ` · target ${esc(px(p.tp))}` : ""}${p.liq ? ` · wiped out at ${esc(px(p.liq))}` : ""}${p.bot ? " · a bot's trade" : ""}</p></div>`; }).join("") : `<p class="note">No open positions.</p>`;
    // closed trades and what they add up to
    const sum = hist.reduce((s, t) => s + num(t.pnl) - num(t.fee) - num(t.closeFee), 0), wins = hist.filter((t) => num(t.pnl) > 0).length, liq = hist.filter((t) => t.reason === "liquidated").length, hi = hist.filter((t) => num(t.leverage) >= 50).length;
    $("vbHistSum").innerHTML = hist.length ? `<div class="figs"><div><b class="big ${sum < 0 ? "bad" : ""}">${esc(sgn(sum))}</b><span>last ${hist.length} trades, after fees</span></div><div><b class="big">${wins} of ${hist.length}</b><span>won</span></div><div><b class="big ${liq ? "bad" : ""}">${liq}</b><span>wiped out (liquidated)</span></div><div><b class="big">${hi}</b><span>at 50x or more</span></div></div>` : "";
    $("vbHist").innerHTML = hist.length ? hist.map((t) => { const p = num(t.pnl) - num(t.fee) - num(t.closeFee); return `<div class="bars"><div class="r vbr"><b>${esc(sym(t.symbol || t.slug).replace(/USD$/, ""))}</b><span>${t.side === "short" ? "Short" : "Long"} ${esc(num(t.leverage))}x · ${esc(usd(t.margin))} · ${esc(t.reason === "liquidated" ? "wiped out" : t.reason === "manual" ? "closed" : t.reason || "")} · ${esc(when(t.closeTime))}</span><span class="${p < 0 ? "bad" : "good"}">${esc(sgn(p))}</span></div></div>`; }).join("") : `<p class="note">No closed trades read yet.</p>`;
    $("vbMore").hidden = !next;
    // bots
    const order = { live: 0, paper: 1, paused: 2, stopped: 3 };
    $("vbBots").innerHTML = bots.length ? bots.slice().sort((x, y) => (order[x.status] ?? 4) - (order[y.status] ?? 4)).map((b) => {
      const l = b.live || {}, paper = l.mode === "paper" || b.status === "paper", r = num(l.realised), u = num(l.unrealised);
      const state = b.status === "live" ? "Trading real money" : paper && (b.status === "paper") ? "On paper" : b.status === "paused" ? "Paused" : b.status === "stopped" ? "Stopped" : esc(b.status);
      return `<div class="run vbbot"><header><b>${esc(String(b.name || "A bot").slice(0, 60))}</b><span class="vbstate ${esc(String(b.status || ""))}">${state}</span></header>
        <p class="note">${esc(sym(b.slug))} · ${esc(String(b.timeframe || ""))} · ${esc(num(b.risk && b.risk.leverage))}x${b.risk && b.risk.slPct ? ` · ${esc(num(b.risk.slPct))}% stop` : ""}</p>
        <p>${num(l.trades)} trade${num(l.trades) === 1 ? "" : "s"}, ${num(l.wins)} won, ${num(l.losses)} lost · <b class="${r < 0 ? "bad" : ""}">${esc(sgn(r))}</b> closed${u ? ` · <b class="${u < 0 ? "bad" : "good"}">${esc(sgn(u))}</b> open` : ""}${paper ? " (paper money)" : ""}${paper && l.equity ? ` · paper account ${esc(usd(l.equity))}` : ""}</p></div>`;
    }).join("") : `<p class="note">No Vembit bots read yet.</p>`;
    const live = bots.filter((b) => b.status === "live").length, paper = bots.filter((b) => b.status === "paper").length;
    $("vbBotSum").textContent = bots.length ? `${bots.length} bots: ${live} trading real money, ${paper} on paper, the rest paused or stopped. Start, stop and change them on Vembit.` : "";
  }

  let wired = false;
  window.CrashVembit = {
    show(yes) {
      if (!wired) { wired = true; $("vbMore").addEventListener("click", more); }
      on = yes; if (!yes) { clearTimeout(fast); clearTimeout(slow); return; }
      draw(); if (Date.now() - at.fast > 25000) readFast(); else fast = setTimeout(readFast, 30000 - (Date.now() - at.fast));
      if (Date.now() - at.slow > 110000) readSlow(); else slow = setTimeout(readSlow, 120000 - (Date.now() - at.slow));
    },
  };
}
