/*
 * Bot Lab for the Desk tab: paper-trades the sweep and trend builds on the prices the page has
 * loaded, compares leverage, and shows Vembit's own simulator results for the matching Vembit
 * templates. Nothing here places an order, starts a bot or changes the Vembit account.
 */
(function (root) {
  "use strict";
  const Desk = root.Desk;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const fmt = (x, d = 1) => Number(x).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
  const pct = (x, d = 1) => (x > 0 ? "+" : x < 0 ? "−" : "") + fmt(Math.abs(x), d) + "%";
  const money = (x) => (x < 0 ? "−$" : "$") + Math.abs(x).toLocaleString(undefined, { maximumFractionDigits: 0 });
  const cls = (x) => (x > 0 ? "long" : x < 0 ? "short" : "flat");

  const BOTS = Object.keys(Desk.AGENTS).filter((id) => Desk.AGENTS[id].lab);
  const LEVS = [3, 5, 10, 25, 50];
  const BANK = 1000;
  // Paper rules: 10% of the account as margin per trade, fills 0.03% worse than the price, stops a
  // further 0.05% worse, 0.02% fee a side, liquidation at the cross-margin point. An 8% backstop
  // stop only matters if a bot loses track of its own stop.
  const risk = (lev, side) => ({ startCash: BANK, pct: 10, leverage: lev, slPct: 8, tpPct: 0, dailyLossLimitUsd: 0, maxTradesPerDay: 20,
    side, margin: "cross", vembitRules: false, slippageBps: 3, stopSlippageBps: 5 });

  // ---- Vembit's simulator, run Dec 24, 2026 (fees in, no slippage). $1,000, 10% margin a trade, 5x,
  // $50 daily loss limit. 15m tests: Vembit kept the last 104 days (Sep 11 to Dec 24). 1h and 4h: 180 days (Jun 27 to Dec 24).
  const VEMBIT = [
    { key: "sweep-prevday", name: "Sweep Hunter, previous day", tpl: "liquidity-sweep", tf: "15m", side: "both", sl: 2,
      params: { range: "prevday", target: "structure", rr: 2 },
      runs: { BTCUSD: [-2.43, 14, 7.1, 5.3], ETHUSD: [-2.61, 12, 8.3, 2.9], SOLUSD: [2.95, 10, 40, 1.6] } },
    { key: "sweep-asia", name: "Sweep Hunter, Asian range", tpl: "liquidity-sweep", tf: "15m", side: "both", sl: 2,
      params: { range: "asia", target: "structure", rr: 2 },
      runs: { BTCUSD: [-3.57, 51, 19.6, 4.3], ETHUSD: [-4.59, 41, 19.5, 6.0], SOLUSD: [0.35, 44, 22.7, 3.9] } },
    { key: "sweep-shift", name: "Sweep, structure shift and gap", tpl: "bos-fvg", tf: "1h", side: "both", sl: 4,
      params: { swing: 3, setup: 20, wait: 20, entryAt: "edge", target: "r", rr: 2.5, kzFilter: "any" },
      runs: { BTCUSD: [8.56, 66, 42.4, 6.7], ETHUSD: [-14.54, 65, 30.8, 17.3], SOLUSD: [-4.13, 67, 37.3, 13.5] } },
    { key: "squeeze", name: "Bollinger squeeze breakout", tpl: "bb-squeeze", tf: "1h", side: "both", sl: 3,
      params: { period: 20, mult: 2, lookback: 100, window: 12 },
      runs: { BTCUSD: [-4.2, 45, 24.4, 7.4], ETHUSD: [-10.33, 48, 35.4, 13.9], SOLUSD: [-1.89, 42, 33.3, 6.0] } },
    { key: "breakout", name: "4-hour channel breakout", tpl: "breakout", tf: "4h", side: "both", sl: 6,
      params: { entry: 20, exit: 10 },
      runs: { BTCUSD: [-12.97, 36, 22.2, 16.0], ETHUSD: [-10.67, 31, 25.8, 20.5], SOLUSD: [8.54, 24, 33.3, 11.7] } },
    { key: "thrust", name: "ATR thrust, both ways", tpl: "atr-breakout", tf: "1h", side: "both", sl: 3,
      params: { period: 14, mult: 2, trail: 3, hold: 0 },
      runs: { BTCUSD: [2.73, 66, 39.4, 5.6], ETHUSD: [6.39, 69, 44.9, 9.8], SOLUSD: [-2.0, 59, 32.2, 13.6] } },
    { key: "thrust-long", name: "ATR thrust, longs only", tpl: "atr-breakout", tf: "1h", side: "long", sl: 3,
      params: { period: 14, mult: 2, trail: 3, hold: 0 },
      runs: { BTCUSD: [5.86, 31, 48.4, 6.1], ETHUSD: [12.56, 33, 48.5, 6.7], SOLUSD: [7.91, 26, 34.6, 8.5] } },
  ];
  // Slippage Vembit's simulator leaves out: 0.05% a side on a position of 10% x leverage of $1,000.
  const slipCut = (trades, lev) => trades * lev * 0.01;
  const VLEV = [[3, 7.58, 4.07], [5, 12.56, 6.71], [10, 24.57, 13.01], [25, 55.83, 29.72]];

  let opts = { lev: 5, side: "both" }, lastKey = "", hooks = {}, fresh = {};

  function read() {
    try { const v = JSON.parse(localStorage.getItem("desk-lab") || "{}"); if (LEVS.includes(v.lev)) opts.lev = v.lev; if (v.side === "long" || v.side === "both") opts.side = v.side; } catch (e) { /* defaults */ }
  }
  function keep() { try { localStorage.setItem("desk-lab", JSON.stringify(opts)); } catch (e) { /* not kept */ } }

  function runOne(bars, id, lev) {
    const res = Desk.backtest(bars, { mode: "solo", members: [{ id }], risk: risk(lev, opts.side) });
    return res;
  }

  function split(res, bars) {
    const cut = bars[Math.floor(bars.length * 0.6)].t;
    let a = 0, b = 0;
    for (const t of res.trades) if (t.entryT < cut) a += t.pnl; else b += t.pnl;
    return { older: (a / BANK) * 100, newer: (b / BANK) * 100 };
  }

  function card(id, res, sp, rank) {
    const A = Desk.AGENTS[id], s = res.stats, made = s.endEquity - BANK;
    const verdict = s.liquidated ? ["Wiped", "bad"] : s.trades < 4 ? ["Too few trades", ""] : sp.older > 0 && sp.newer > 0 && s.profitFactor >= 1.2 ? ["Holding up", "good"]
      : sp.newer <= 0 && sp.older > 0 ? ["Fading lately", "bad"] : made > 0 ? ["Mixed", ""] : ["Losing", "bad"];
    const bar = (v, max) => Math.max(2, Math.min(100, (Math.abs(v) / max) * 100));
    return `<article class="bot lab-${esc(id)}"><header><div><h3>${esc(A.name)}</h3><p class="mute">#${rank} on these prices</p></div><span class="tag ${verdict[1]}">${esc(verdict[0])}</span></header>
      <p class="res"><b class="${cls(made)}">${esc(money(made))}</b><span>on $1,000 · ${esc(pct(s.returnPct))}</span></p>
      <div class="meters">
        <div class="meter"><span>Won</span><i><b style="width:${bar(s.winRate, 100)}%"></b></i><span>${esc(fmt(s.winRate, 0))}% of ${s.trades}</span></div>
        <div class="meter"><span>Worst drop</span><i class="hot"><b style="width:${bar(s.maxDrawdownPct, 40)}%"></b></i><span>${esc(fmt(s.maxDrawdownPct))}%</span></div>
        <div class="meter"><span>Older 60%</span><i><b style="width:${bar(sp.older, 20)}%;background:var(--${sp.older >= 0 ? "up" : "dn"})"></b></i><span class="${cls(sp.older)}">${esc(pct(sp.older))}</span></div>
        <div class="meter"><span>Newer 40%</span><i><b style="width:${bar(sp.newer, 20)}%;background:var(--${sp.newer >= 0 ? "up" : "dn"})"></b></i><span class="${cls(sp.newer)}">${esc(pct(sp.newer))}</span></div>
      </div>
      <p class="mute">${esc(A.blurb)}</p>
      <p class="mute">Profit factor ${esc(String(s.profitFactor))} · fees ${esc("$" + fmt(s.fees, 2))}${s.liquidations ? ` · ${s.liquidations} liquidated` : ""}</p>
      <div class="row"><button class="ghost lab-use" data-id="${esc(id)}">Put it on the desk</button></div></article>`;
  }

  function draw(bars, sym, tf, force) {
    const box = $("labCards");
    if (!box) return;
    if (!bars || bars.length < 300) {
      box.innerHTML = `<p class="mute">Load prices on the Desk to paper-trade the bots. 1,000 or more candles works best.</p>`;
      $("labLevT").querySelector("tbody").innerHTML = ""; return;
    }
    const key = `${sym}|${tf}|${bars.length}|${bars[bars.length - 1].t}|${opts.lev}|${opts.side}`;
    if (key === lastKey && !force) return;
    lastKey = key;
    const days = Math.round((bars[bars.length - 1].t - bars[0].t) / 864e5);
    $("labInfo").textContent = `Each bot paper-trades ${days} days of ${sym} ${tf} with $1,000 of play money, 10% of it as margin on each trade at ${opts.lev}x, ${opts.side === "long" ? "longs only" : "longs and shorts"}. Fills are 0.03% worse than the price, stops another 0.05%, and fees are 0.02% a side.`;
    const rows = BOTS.map((id) => { const res = runOne(bars, id, opts.lev); return { id, res, sp: split(res, bars) }; });
    rows.sort((a, b) => (b.res.stats.liquidated ? -1e9 : b.res.stats.returnPct) - (a.res.stats.liquidated ? -1e9 : a.res.stats.returnPct));
    box.innerHTML = rows.map((r, k) => card(r.id, r.res, r.sp, k + 1)).join("");
    for (const b of box.querySelectorAll(".lab-use")) b.addEventListener("click", () => hooks.onUse && hooks.onUse(b.dataset.id, risk(opts.lev, opts.side)));
    // leverage table, a moment later so the cards paint first
    setTimeout(() => {
      $("labLevT").querySelector("tbody").innerHTML = rows.map((r) => `<tr><td class="name">${esc(Desk.AGENTS[r.id].name)}</td>` + LEVS.map((L) => {
        const s = L === opts.lev ? r.res.stats : runOne(bars, r.id, L).stats;
        return `<td>${s.liquidated ? `<b class="short">Wiped</b>` : `<b class="${cls(s.returnPct)}">${esc(pct(s.returnPct, 0))}</b>`}<small>drop ${esc(fmt(s.maxDrawdownPct, 0))}%</small></td>`;
      }).join("") + `</tr>`).join("");
    }, 40);
  }

  function vCell(run, lev) {
    if (!run) return `<td>–</td>`;
    const [ret, trades, win, dd] = run, adj = ret - slipCut(trades, lev);
    return `<td><b class="${cls(adj)}">${esc(pct(adj))}</b><small>Vembit ${esc(pct(ret))} · ${trades} trades</small><small>won ${esc(fmt(win, 0))}% · drop ${esc(fmt(dd))}%</small></td>`;
  }

  function drawVembit() {
    const t = $("labV"); if (!t) return;
    const syms = ["BTCUSD", "ETHUSD", "SOLUSD"];
    const extra = Object.keys(fresh).filter((s) => !syms.includes(s));
    const all = syms.concat(extra);
    t.querySelector("thead").innerHTML = `<tr><th>Build</th>${all.map((s) => `<th>${esc(s)}${fresh[s] ? " now" : ""}</th>`).join("")}</tr>`;
    t.querySelector("tbody").innerHTML = VEMBIT.map((v) => `<tr><td class="name"><b>${esc(v.name)}</b><small>${esc(v.tpl)} · ${esc(v.tf)}</small></td>` +
      all.map((s) => (fresh[s] && fresh[s][v.key] ? (fresh[s][v.key].error ? `<td><small>${esc(fresh[s][v.key].error)}</small></td>` : vCell(fresh[s][v.key].run, fresh[s][v.key].lev)) : vCell(v.runs[s], 5))).join("") + `</tr>`).join("");
    const top = Math.max(...VLEV.map((r) => r[1]));
    $("labVLev").innerHTML = VLEV.map(([L, ret, dd]) => `<li><span>${L}x</span><i><b style="width:${(ret / top) * 100}%"></b></i><span><b class="long">${esc(pct(ret))}</b> · drop ${esc(fmt(dd))}%</span></li>`).join("");
  }

  async function rerun() {
    const sym = hooks.symbol ? hooks.symbol() : "BTCUSD", btn = $("labRerun"), note = $("labVNote");
    if (!hooks.call) { note.textContent = "Open this page in the Claude app with Vembit connected to rerun."; return; }
    btn.disabled = true; fresh[sym] = {};
    const lev = opts.lev, wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      for (const [k, v] of VEMBIT.entries()) {
        note.textContent = `Vembit is testing ${v.name} on ${sym} (${k + 1} of ${VEMBIT.length})…`;
        const sl = Math.min(v.sl, Math.floor((90 / lev) * 0.95 * 100) / 100);
        const input = { templateId: v.tpl, symbol: sym, timeframe: v.tf, days: 180, params: v.params,
          risk: { mode: "percent", amount: 10, leverage: lev, slPct: sl, tpPct: 0, maxOpen: 1, dailyLossLimitUsd: 50, side: v.side } };
        let p = null;
        for (let tries = 0; tries < 2 && !p; tries++) {
          try { p = await hooks.call("backtest_bot", input); }
          catch (e) { if (e && /rate/i.test(String(e.code || e.message)) && tries === 0) { note.textContent = "Vembit asked for a short pause. Waiting a minute…"; await wait(61000); } else throw e; }
        }
        const s = (p && p.stats) || {};
        fresh[sym][v.key] = { lev, run: [+s.returnPct || 0, +s.trades || 0, +s.winRate || 0, +s.maxDrawdownPct || 0] };
        drawVembit();
        await wait(1500);
      }
      note.textContent = `Rerun on ${sym} at ${lev}x, read at ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. The first figure takes off 0.05% slippage a side.`;
    } catch (e) { note.textContent = hooks.explain ? hooks.explain(e) : "Vembit didn't answer."; }
    finally { btn.disabled = false; }
  }

  function wire(h) {
    hooks = h || {};
    read();
    for (const L of LEVS) { const el = $("labLev-" + L); if (el) { el.checked = L === opts.lev; el.addEventListener("change", () => { opts.lev = L; keep(); hooks.redraw && hooks.redraw(); }); } }
    for (const s of ["both", "long"]) { const el = $("labSide-" + s); if (el) { el.checked = s === opts.side; el.addEventListener("change", () => { opts.side = s; keep(); hooks.redraw && hooks.redraw(); }); } }
    $("labRerun").addEventListener("click", rerun);
    drawVembit();
  }

  root.BotLab = { BOTS, VEMBIT, risk, draw, wire, drawVembit };
})(self);
