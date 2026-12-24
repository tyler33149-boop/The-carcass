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

  const Learner = root.Learner;
  // the five sweep and trend builds, plus the desk's copy of Vembit's ATR thrust
  const BOTS = Object.keys(Desk.AGENTS).filter((id) => Desk.AGENTS[id].lab).concat(["atr-breakout"]);
  const NAME = (id) => (id === "atr-breakout" ? "ATR Thrust" : Desk.AGENTS[id].name);
  const BLURB = (id) => Desk.AGENTS[id].blurb || "Jumps on a candle that moves more than 2 ATRs, then trails 3 ATRs behind the best price. This is the desk's copy of Vembit's ATR breakout template.";
  const LEVS = [3, 5, 10, 25, 50];
  const BANK = 1000;
  // Paper rules: 10% of the account as margin per trade (or sized by risk to the stop), fills 0.03%
  // worse than the price, stops a further 0.05% worse, 0.02% fee a side, funding on the open
  // position every 8 hours, liquidation at the cross-margin point. An 8% backstop stop only matters
  // if a bot loses track of its own stop; ATR Thrust uses a 3% stop like its Vembit template.
  const risk = (lev, side, id) => ({ startCash: BANK, pct: 10, leverage: lev, slPct: id === "atr-breakout" ? 3 : 8, tpPct: 0, dailyLossLimitUsd: 0, maxTradesPerDay: 20,
    side, margin: "cross", vembitRules: false, slippageBps: 3, stopSlippageBps: 5,
    sizing: opts.size, riskPct: 1, maxMarginPct: 50, trendFilter: opts.trend, fundingPct8h: opts.fund,
    maxDrawdownPct: opts.dd ? 20 : 0, lossStreak: opts.streak ? 3 : 0, cooldownBars: opts.streak ? 24 : 0, reentryBars: opts.wait ? 3 : 0 });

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

  let opts = { lev: 5, side: "both", size: "margin", trend: 0, fund: 0.01, dd: false, streak: false, wait: false, auto: false };
  let lastKey = "", hooks = {}, fresh = {}, rows = [], ctx = null, learnJob = null, lastSig = null;

  function read() {
    try {
      const v = JSON.parse(localStorage.getItem("desk-lab") || "{}");
      if (LEVS.includes(v.lev)) opts.lev = v.lev;
      if (v.side === "long" || v.side === "both") opts.side = v.side;
      if (v.size === "risk" || v.size === "margin") opts.size = v.size;
      if ([0, 200, 800].includes(v.trend)) opts.trend = v.trend;
      if (Number.isFinite(v.fund) && v.fund >= 0 && v.fund <= 1) opts.fund = v.fund;
      for (const k of ["dd", "streak", "wait", "auto"]) if (typeof v[k] === "boolean") opts[k] = v[k];
    } catch (e) { /* defaults */ }
  }
  function keep() { try { localStorage.setItem("desk-lab", JSON.stringify(opts)); } catch (e) { /* not kept */ } }
  const learned = (sym, tf) => { try { return JSON.parse(localStorage.getItem(`desk-learned|${sym}|${tf}`) || "null"); } catch (e) { return null; } };
  const saveLearned = (sym, tf, v) => { try { localStorage.setItem(`desk-learned|${sym}|${tf}`, JSON.stringify(v)); } catch (e) { /* not kept */ } };

  // a bot runs with the settings the learner kept for this market, if any
  function paramsFor(id) { const L = ctx && learned(ctx.sym, ctx.tf); return L && L.bots && L.bots[id] && L.bots[id].keep ? L.bots[id].learned : undefined; }
  function runOne(bars, id, lev) {
    return Desk.backtest(bars, { mode: "solo", members: [{ id, params: paramsFor(id) }], risk: risk(lev, opts.side, id) });
  }

  function split(res, bars) {
    const cut = bars[Math.floor(bars.length * 0.6)].t;
    let a = 0, b = 0;
    for (const t of res.trades) if (t.entryT < cut) a += t.pnl; else b += t.pnl;
    return { older: (a / BANK) * 100, newer: (b / BANK) * 100 };
  }

  function card(id, res, sp, rank) {
    const s = res.stats, made = s.endEquity - BANK, L = ctx && learned(ctx.sym, ctx.tf), lb = L && L.bots && L.bots[id];
    const verdict = s.liquidated ? ["Wiped", "bad"] : lb ? (lb.keep ? ["Kept by the learner", "good"] : ["Failed unseen prices", "bad"])
      : s.trades < 4 ? ["Too few trades", ""] : sp.older > 0 && sp.newer > 0 && s.profitFactor >= 1.2 ? ["Holding up", "good"]
      : sp.newer <= 0 && sp.older > 0 ? ["Fading lately", "bad"] : made > 0 ? ["Mixed", ""] : ["Losing", "bad"];
    const bar = (v, max) => Math.max(2, Math.min(100, (Math.abs(v) / max) * 100));
    return `<article class="bot lab-${esc(id)}"><header><div><h3>${esc(NAME(id))}</h3><p class="mute">#${rank} on these prices${paramsFor(id) ? " · learned settings" : ""}</p></div><span class="tag ${verdict[1]}">${esc(verdict[0])}</span></header>
      <p class="res"><b class="${cls(made)}">${esc(money(made))}</b><span>on $1,000 · ${esc(pct(s.returnPct))}</span></p>
      <div class="meters">
        <div class="meter"><span>Won</span><i><b style="width:${bar(s.winRate, 100)}%"></b></i><span>${esc(fmt(s.winRate, 0))}% of ${s.trades}</span></div>
        <div class="meter"><span>Worst drop</span><i class="hot"><b style="width:${bar(s.maxDrawdownPct, 40)}%"></b></i><span>${esc(fmt(s.maxDrawdownPct))}%</span></div>
        <div class="meter"><span>Older 60%</span><i><b style="width:${bar(sp.older, 20)}%;background:var(--${sp.older >= 0 ? "up" : "dn"})"></b></i><span class="${cls(sp.older)}">${esc(pct(sp.older))}</span></div>
        <div class="meter"><span>Newer 40%</span><i><b style="width:${bar(sp.newer, 20)}%;background:var(--${sp.newer >= 0 ? "up" : "dn"})"></b></i><span class="${cls(sp.newer)}">${esc(pct(sp.newer))}</span></div>
      </div>
      <p class="mute">${esc(BLURB(id))}</p>
      <p class="mute">Best trade made ${esc(fmt(s.bestShare, 0))}% of the profit · fees ${esc("$" + fmt(s.fees, 2))}${s.funding ? ` · funding $${esc(fmt(s.funding, 2))}` : ""}${s.liquidations ? ` · ${s.liquidations} liquidated` : ""}</p>
      <div class="row"><button class="ghost lab-more" data-id="${esc(id)}">Full report</button><button class="ghost lab-use" data-id="${esc(id)}">Put it on the desk</button></div></article>`;
  }

  function draw(bars, sym, tf, force) {
    const box = $("labCards");
    if (!box) return;
    ctx = { bars, sym, tf };
    if (!bars || bars.length < 300) {
      box.innerHTML = `<p class="mute">Load prices on the Desk to paper-trade the bots. 1,000 or more candles works best.</p>`;
      $("labLevT").querySelector("tbody").innerHTML = ""; $("labSig").innerHTML = ""; drawLearn(); return;
    }
    const key = `${sym}|${tf}|${bars.length}|${bars[bars.length - 1].t}|${JSON.stringify(opts)}`;
    if (key === lastKey && !force) return;
    lastKey = key;
    const days = Math.round((bars[bars.length - 1].t - bars[0].t) / 864e5);
    const extras = [opts.size === "risk" ? "sized so each stop-out costs 1%" : "10% of it as margin on each trade", opts.trend ? `no trades against the ${opts.trend}-bar trend` : "", opts.fund ? `${opts.fund}% funding every 8 hours` : "",
      opts.dd ? "stops for good after a 20% drop" : "", opts.streak ? "rests 24 candles after 3 losses in a row" : "", opts.wait ? "waits 3 candles after each exit" : ""].filter(Boolean).join(", ");
    $("labInfo").textContent = `Each bot paper-trades ${days} days of ${sym} ${tf} with $1,000 of play money at ${opts.lev}x, ${opts.side === "long" ? "longs only" : "longs and shorts"}, ${extras}. Fills are 0.03% worse than the price, stops another 0.05%, and fees are 0.02% a side.`;
    rows = BOTS.map((id) => { const res = runOne(bars, id, opts.lev); return { id, res, sp: split(res, bars) }; });
    rows.sort((a, b) => (b.res.stats.liquidated ? -1e9 : b.res.stats.returnPct) - (a.res.stats.liquidated ? -1e9 : a.res.stats.returnPct));
    box.innerHTML = rows.map((r, k) => card(r.id, r.res, r.sp, k + 1)).join("");
    for (const b of box.querySelectorAll(".lab-use")) b.addEventListener("click", () => hooks.onUse && hooks.onUse(b.dataset.id, risk(opts.lev, opts.side, b.dataset.id), paramsFor(b.dataset.id)));
    for (const b of box.querySelectorAll(".lab-more")) b.addEventListener("click", () => report(b.dataset.id));
    drawSignals(bars, sym);
    drawLearn();
    const open = $("labReport").dataset.id; if (open) report(open, true);
    // leverage table, a moment later so the cards paint first
    setTimeout(() => {
      $("labLevT").querySelector("tbody").innerHTML = rows.map((r) => `<tr><td class="name">${esc(NAME(r.id))}</td>` + LEVS.map((L) => {
        const s = L === opts.lev ? r.res.stats : runOne(bars, r.id, L).stats;
        return `<td>${s.liquidated ? `<b class="short">Wiped</b>` : `<b class="${cls(s.returnPct)}">${esc(pct(s.returnPct, 0))}</b>`}<small>drop ${esc(fmt(s.maxDrawdownPct, 0))}%</small></td>`;
      }).join("") + `</tr>`).join("");
    }, 40);
  }

  // ---- full report: TradingView-style numbers, equity and drawdown, Monte Carlo, trade list
  function report(id, quiet) {
    const box = $("labReport"), r = rows.find((x) => x.id === id);
    if (!r || !ctx) return;
    box.dataset.id = id; box.hidden = false;
    const s = r.res.stats, tr = r.res.trades, curve = r.res.curve, mc = Learner.monteCarlo(tr, BANK, 500);
    const k = (v, l) => `<div class="kpi"><b>${esc(v)}</b><span>${esc(l)}</span></div>`;
    const hrs = (b) => (ctx.tf === "4h" ? b * 4 : ctx.tf === "15m" ? b / 4 : ctx.tf === "5m" ? b / 12 : b);
    box.innerHTML = `<div class="shead"><h3 tabindex="-1">${esc(NAME(id))}: full report</h3><button class="ghost x" id="labRepX" aria-label="Close the report">✕</button></div>
      <div class="grid">${[
        k(money(s.endEquity - BANK), "made on $1,000"), k(pct(s.buyHoldPct), "buy and hold, same days"), k(String(s.trades), "trades"), k(fmt(s.winRate, 0) + "%", "won"),
        k(money(s.expectancy), "average per trade"), k(money(s.avgWin) + " / " + money(s.avgLoss), "average win / loss"), k(String(s.profitFactor), "profit factor"),
        k(fmt(s.maxDrawdownPct) + "%", "worst drop"), k(String(s.sharpe), "Sharpe"), k(String(s.sortino), "Sortino"), k(fmt(s.bestShare, 0) + "%", "of the profit from the best trade"),
        k(String(s.lossRun), "losses in a row, at worst"), k(fmt(hrs(s.avgBars), 0) + " h", "average hold"), k(fmt(s.exposurePct, 0) + "%", "time in a trade"),
        k("$" + fmt(s.fees + (s.funding || 0), 2), "fees and funding"),
      ].join("")}</div>
      <h4>Money and drawdown</h4><svg id="labEq" class="labeq" role="img" aria-label="Account value and drawdown over time"></svg>
      <h4>Monte Carlo: 500 reshuffles of these ${tr.length} trades</h4>
      ${mc ? `<div class="grid">${[k(money(mc.p5 - BANK), "unlucky 1 in 20"), k(money(mc.p50 - BANK), "middle result"), k(money(mc.p95 - BANK), "lucky 1 in 20"),
        k(fmt(mc.dd95, 0) + "%", "worst drop, 1 in 20 runs"), k(fmt(mc.lose, 0) + "%", "of runs lost money"), k(fmt(mc.dd20, 0) + "%", "of runs fell 20% or more")].join("")}</div>
        <p class="note">The same trades in another order. If the unlucky end loses money, this bot's profit leans on luck.</p>` : `<p class="mute">Needs at least 5 trades.</p>`}
      <h4>Trades</h4><div class="row"><button class="ghost" id="labCsv">Copy trades as CSV</button><span class="mute" id="labCsvNote" role="status"></span></div>
      <div class="scroll"><table class="cells"><thead><tr><th class="name">Opened</th><th>Side</th><th>Entry</th><th>Exit</th><th>Result</th><th>Why</th></tr></thead><tbody>${tr.slice(-40).reverse().map((t) =>
        `<tr><td class="name">${esc(new Date(t.entryT).toLocaleString([], { month: "short", day: "numeric", hour: "numeric" }))}</td><td class="${t.side === 1 ? "long" : "short"}">${t.side === 1 ? "Long" : "Short"}</td><td>${esc(fmt(t.entry, t.entry < 10 ? 4 : 2))}</td><td>${esc(fmt(t.exit, t.exit < 10 ? 4 : 2))}</td><td class="${cls(t.pnl)}">${esc(money(t.pnl))}</td><td>${esc(t.why)}</td></tr>`).join("")}</tbody></table></div>
      ${tr.length > 40 ? `<p class="note">The latest 40 of ${tr.length} trades. The CSV has all of them.</p>` : ""}`;
    drawEq($("labEq"), curve);
    $("labRepX").addEventListener("click", () => { box.hidden = true; delete box.dataset.id; });
    $("labCsv").addEventListener("click", async () => {
      const csv = ["opened,closed,side,entry,exit,result_usd,reason"].concat(tr.map((t) => [new Date(t.entryT).toISOString(), new Date(t.exitT).toISOString(), t.side === 1 ? "long" : "short", t.entry.toFixed(6), t.exit.toFixed(6), t.pnl.toFixed(2), t.why].join(","))).join("\n");
      try { await navigator.clipboard.writeText(csv); $("labCsvNote").textContent = `Copied ${tr.length} trades.`; } catch (e) { $("labCsvNote").textContent = "This view wouldn't copy. Try the Claude app."; }
    });
    if (!quiet) box.querySelector("h3").focus({ preventScroll: true }), box.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }

  function drawEq(svg, curve) {
    const W = svg.clientWidth || 360, H = svg.clientHeight || 200, top = H * 0.64, n = curve.length;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    if (n < 2) { svg.innerHTML = ""; return; }
    let lo = Infinity, hi = -Infinity; for (const p of curve) { lo = Math.min(lo, p.eq); hi = Math.max(hi, p.eq); }
    lo = Math.min(lo, BANK); hi = Math.max(hi, BANK);
    const cols = Math.min(n, Math.max(2, Math.floor(W))), step = n / cols, x = (k) => (k / (cols - 1)) * W;
    const y = (v) => 6 + (1 - (v - lo) / (hi - lo || 1)) * (top - 12);
    let peak = -Infinity, worst = 0; const eqP = [], ddP = [];
    for (let k = 0; k < cols; k++) {
      let e = curve[Math.min(n - 1, Math.floor(k * step))].eq, dd = 0;
      for (let i = Math.floor(k * step); i < Math.min(n, Math.floor((k + 1) * step) || 1); i++) { peak = Math.max(peak, curve[i].eq); dd = Math.max(dd, (peak - curve[i].eq) / peak); }
      worst = Math.max(worst, dd); eqP.push([x(k), y(e)]); ddP.push([x(k), dd]);
    }
    const ddY = (d) => top + 8 + (d / (worst || 1)) * (H - top - 14);
    const line = eqP.map(([a, b], k) => `${k ? "L" : "M"}${a.toFixed(1)},${b.toFixed(1)}`).join("");
    const under = `M0,${top + 8}` + ddP.map(([a, d]) => `L${a.toFixed(1)},${ddY(d).toFixed(1)}`).join("") + `L${W},${top + 8}Z`;
    svg.innerHTML = `<line x1="0" x2="${W}" y1="${y(BANK).toFixed(1)}" y2="${y(BANK).toFixed(1)}" class="ref"/><path d="${line}" class="ln"/><path d="${under}" class="dd"/>
      <text x="4" y="${(top + 22).toFixed(1)}">drawdown, worst ${esc(fmt(worst * 100, 1))}%</text><text x="4" y="14">${esc(money(hi))}</text>`;
  }

  // ---- live signal board: what each bot wants on the latest closed candle
  function drawSignals(bars, sym) {
    const sig = BOTS.map((id) => Object.assign(Learner.signal(bars, id, paramsFor(id), risk(opts.lev, opts.side, id)), { name: NAME(id) }));
    const at = new Date(bars[bars.length - 1].t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    $("labSigAt").textContent = `Candle that closed ${at}${opts.auto ? ". Prices are rechecked every 5 minutes while the Desk is open." : "."}`;
    $("labSig").innerHTML = sig.map((g) => `<li><span class="dot ${g.side === 1 ? "long" : g.side === -1 ? "short" : "flat"}"></span><b>${esc(g.name)}</b><span>${g.side === 0 ? "Waiting for a setup" : `${g.fresh ? "Wants in now: " : "In a "}${g.side === 1 ? "long" : "short"}${g.fresh ? "" : ` since ${esc(new Date(g.since).toLocaleString([], { month: "short", day: "numeric", hour: "numeric" }))}`}${g.plan && g.plan.sl ? `, stop ${esc(fmt(g.plan.sl, g.plan.sl < 10 ? 4 : 0))}` : ""}`}</span></li>`).join("");
    // a bot that just turned on gets a toast, once per candle, while the page is open
    if (lastSig && lastSig.sym === sym) for (const g of sig) if (g.fresh && !(lastSig.fresh[g.id] === g.at)) toast(`${g.name} wants in ${g.side === 1 ? "long" : "short"} on ${sym}. Paper only.`);
    lastSig = { sym, fresh: Object.fromEntries(sig.filter((g) => g.fresh).map((g) => [g.id, g.at])) };
  }
  function toast(text) {
    const t = $("pToast"); if (!t) return;
    t.textContent = text; t.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 5000);
  }

  // ---- learning engine: tune on older prices, trade the pick on prices it never saw, keep what holds
  function drawLearn() {
    const t = $("labLearnT"), note = $("labLearnNote"); if (!t) return;
    const L = ctx && learned(ctx.sym, ctx.tf);
    if (!L) { t.querySelector("tbody").innerHTML = ""; if (!learnJob) note.textContent = ctx && ctx.bars && ctx.bars.length >= 600 ? "Not run on this market yet." : "Load at least 600 candles, then press Learn."; return; }
    const when = new Date(L.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    if (!learnJob) note.textContent = `Learned on ${L.sym} ${L.tf}, ${L.bars} candles, ${L.lev}x, ${when}. ${Object.values(L.bots).filter((b) => b.keep).length} of ${Object.keys(L.bots).length} bots kept.`;
    t.querySelector("tbody").innerHTML = Object.values(L.bots).sort((a, b) => b.outPct - a.outPct).map((b) => `<tr><td class="name"><b>${esc(NAME(b.id))}</b><small>${esc(b.why)}</small></td>
      <td><b class="${cls(b.inMonthPct)}">${esc(pct(b.inMonthPct))}</b><small>a month, tuned</small></td>
      <td><b class="${cls(b.outMonthPct)}">${esc(pct(b.outMonthPct))}</b><small>a month, unseen · ${esc(pct(b.outPct))} in ${b.outDays} days</small></td>
      <td><b>${b.efficiency === null ? "–" : esc(fmt(b.efficiency * 100, 0) + "%")}</b><small>kept of the tuned pace</small></td>
      <td><b>${b.foldsWon} of ${b.foldsRun}</b><small>unseen stretches paid · ${b.outTrades} trades</small></td>
      <td><b>${esc(fmt(b.robust * 100, 0))}%</b><small>of ${b.nearCount} nearby settings paid</small></td>
      <td><span class="tag ${b.keep ? "good" : "bad"}">${b.keep ? "Kept" : "Dropped"}</span>${b.keep ? `<small>${esc(Object.entries(b.learned).filter(([k2]) => k2 in (Desk.AGENTS[b.id].grid || {})).map(([k2, v]) => `${k2} ${v}`).join(", "))}</small>` : ""}</td></tr>`).join("");
  }

  function learn() {
    if (!ctx || !ctx.bars || ctx.bars.length < 600) { $("labLearnNote").textContent = "Load at least 600 candles first. 1,500 gives the learner more to work with."; return; }
    if (learnJob) return;
    const { bars, sym, tf } = ctx, jobs = [];
    const folds = Learner.plan(bars, { folds: 3, test: 0.5 });
    for (const id of BOTS) for (const f of folds) jobs.push({ id, f });
    const out = {}, btn = $("labLearn"), bar = $("labLearnBar");
    learnJob = { n: 0 }; btn.disabled = true; bar.hidden = false;
    const step = () => {
      const j = jobs[learnJob.n];
      if (!j) {
        const bots = {};
        for (const id of BOTS) {
          const s = Learner.summary(bars, id, risk(opts.lev, opts.side, id), out[id] || []);
          if (s) { delete s.outTradesList; s.folds = s.folds.map((f) => ({ k: f.k, inPct: f.train.returnPct, outPct: f.test.returnPct, trades: f.test.trades })); bots[id] = s; }
        }
        saveLearned(sym, tf, { at: Date.now(), sym, tf, bars: bars.length, lev: opts.lev, side: opts.side, bots });
        learnJob = null; btn.disabled = false; bar.hidden = true; lastKey = "";
        draw(bars, sym, tf, true);
        return;
      }
      (out[j.id] = out[j.id] || []).push(Learner.fold(bars, j.id, risk(opts.lev, opts.side, j.id), j.f));
      learnJob.n++;
      bar.querySelector("b").style.width = `${(learnJob.n / jobs.length) * 100}%`;
      $("labLearnNote").textContent = `Learning ${NAME(j.id)}: stretch ${j.f.k + 1} of ${folds.length} (${learnJob.n} of ${jobs.length})…`;
      setTimeout(step, 0);
    };
    setTimeout(step, 30);
  }

  // ---- Vembit walk-forward snapshot, Dec 24, 2026: picked on Jun 27 to Sep 25, scored on Sep 25 to Dec 24
  const WF = [{"key":"thrust-long","name":"ATR thrust, longs only","tpl":"atr-breakout","tf":"1h","tried":"3 settings","runs":{"BTCUSD":{"pickName":"picked 1.5 ATR trigger","inPct":11.89,"outPct":-6.24,"outAdj":-7.89,"outTr":33},"ETHUSD":{"pickName":"picked 1.5 ATR trigger","inPct":17.1,"outPct":3.94,"outAdj":2.69,"outTr":25},"SOLUSD":{"pickName":"picked 1.5 ATR trigger","inPct":19.76,"outPct":-3.93,"outAdj":-5.18,"outTr":25}}},{"key":"sweep-shift","name":"Sweep, structure shift and gap","tpl":"bos-fvg","tf":"1h","tried":"2 settings","runs":{"BTCUSD":{"pickName":"picked 3-bar swings, 2.5R","inPct":5.03,"outPct":3.53,"outAdj":1.93,"outTr":32},"ETHUSD":{"pickName":"picked 3-bar swings, 2.5R","inPct":-7.62,"outPct":-6.92,"outAdj":-8.42,"outTr":30},"SOLUSD":{"pickName":"picked 5-bar swings, 2.5R","inPct":4.94,"outPct":12.64,"outAdj":11.79,"outTr":17}}},{"key":"sweep1h","name":"Sweep Hunter, previous day","tpl":"liquidity-sweep","tf":"1h","tried":"2 settings","runs":{"BTCUSD":{"pickName":"picked target 3R","inPct":-2.55,"outPct":0.35,"outAdj":-0.2,"outTr":11},"ETHUSD":{"pickName":"picked target 3R","inPct":1.92,"outPct":0.48,"outAdj":0.08,"outTr":8},"SOLUSD":{"pickName":"picked target the range's far side","inPct":5.01,"outPct":-0.44,"outAdj":-0.89,"outTr":9}}},{"key":"breakout-long","name":"Channel breakout, longs only","tpl":"breakout","tf":"4h","tried":"2 settings","runs":{"BTCUSD":{"pickName":"picked 20-bar breakout","inPct":4.75,"outPct":-15.89,"outAdj":-16.39,"outTr":10},"ETHUSD":{"pickName":"picked 20-bar breakout","inPct":11.79,"outPct":-13.79,"outAdj":-14.14,"outTr":7},"SOLUSD":{"pickName":"picked 20-bar breakout","inPct":19.93,"outPct":-15.02,"outAdj":-15.32,"outTr":6}}},{"key":"squeeze","name":"Bollinger squeeze","tpl":"bb-squeeze","tf":"1h","tried":"2 settings","runs":{"BTCUSD":{"pickName":"picked 100-bar squeeze","inPct":1.89,"outPct":-6.09,"outAdj":-7.29,"outTr":24},"ETHUSD":{"pickName":"picked 100-bar squeeze","inPct":0.03,"outPct":-10.36,"outAdj":-11.71,"outTr":27},"SOLUSD":{"pickName":"picked 100-bar squeeze","inPct":1.45,"outPct":-3.34,"outAdj":-4.24,"outTr":18}}}];
  function drawWF() {
    const t = $("labWF"); if (!t) return;
    const cell = (c) => {
      if (!c) return `<td>–</td>`;
      const held = c.outAdj > 0.5 && c.outTr >= 8;
      return `<td><b class="${cls(c.outAdj)}">${esc(pct(c.outAdj))}</b><small>unseen, after slippage · ${c.outTr} trades</small><small>tuned ${esc(pct(c.inPct))} on older prices</small><small>${esc(c.pickName)}${held ? " · held up" : ""}</small></td>`;
    };
    t.querySelector("tbody").innerHTML = WF.map((w) => `<tr><td class="name"><b>${esc(w.name)}</b><small>${esc(w.tpl)} · ${esc(w.tf)} · tried ${esc(w.tried)}</small></td>${["BTCUSD", "ETHUSD", "SOLUSD"].map((sym) => cell(w.runs[sym])).join("")}</tr>`).join("");
    const held = WF.flatMap((w) => Object.entries(w.runs).filter(([, c]) => c && c.outAdj > 0.5 && c.outTr >= 8).map(([sym]) => `${w.name} on ${sym}`));
    $("labWFNote").textContent = held.length ? `Held up on prices it never saw: ${held.join("; ")}. Everything else lost money on the unseen stretch, and none held up on all three markets.` : "Nothing held up on the unseen stretch.";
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
    const redraw = () => { keep(); hooks.redraw && hooks.redraw(); };
    const radio = (pre, vals, key, cast) => { for (const v of vals) { const el = $(pre + v); if (el) { el.checked = opts[key] === v; el.addEventListener("change", () => { opts[key] = cast ? cast(v) : v; redraw(); }); } } };
    radio("labLev-", LEVS, "lev"); radio("labSide-", ["both", "long"], "side"); radio("labSize-", ["margin", "risk"], "size"); radio("labTrend-", [0, 200, 800], "trend");
    for (const k of ["dd", "streak", "wait", "auto"]) { const el = $("labOpt-" + k); if (el) { el.checked = opts[k]; el.addEventListener("change", () => { opts[k] = el.checked; redraw(); }); } }
    const f = $("labFund"); if (f) { f.value = String(opts.fund); f.addEventListener("change", () => { const v = +f.value; opts.fund = Number.isFinite(v) && v >= 0 && v <= 1 ? v : 0.01; f.value = String(opts.fund); redraw(); }); }
    $("labRerun").addEventListener("click", rerun);
    $("labLearn").addEventListener("click", learn);
    drawVembit(); drawWF();
  }
  const auto = () => opts.auto;

  root.BotLab = { BOTS, VEMBIT, WF, risk, draw, wire, drawVembit, auto, report, learn };
})(self);
