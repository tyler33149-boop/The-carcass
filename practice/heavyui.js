/* Crash Test: the Heavy hitter's panel on the Test tab. Loads short candles from Vembit (one call per 500, one at a time), runs
   heavy.js on them with pretend money, and shows plainly how often 1000x gets wiped out next to lower leverage. Nothing here trades. */
{
  const H = window.Heavy, P = window.Prices, $ = (id) => document.getElementById(id), X = () => window.__crash;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const usd = (x) => (x < 0 ? "−$" : "$") + Math.abs(x).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const MARKETS = P.COINS.map((c) => [c + "USD", c]).concat([["XAUUSD", "Gold"], ["XAGUSD", "Silver"]]);
  const LEN = { "1m": 60000, "5m": 3e5, "15m": 9e5, "1h": 36e5 };
  const WORD = { wiped: "wiped out", tired: "move tired", "gave back": "gave back half", time: "held too long", stopped: "chart stop", "still open": "still open" };
  let set = { sym: "BTCUSD", iv: "5m", pages: 2, lev: 1000, put: 50, cost: 0.01, stop: "liq", side: "both" }, cache = {}, busy = false;
  const keepSet = () => { try { localStorage.setItem("crash-heavy", JSON.stringify(set)); } catch (e) { /* not kept */ } };
  try { set = Object.assign(set, JSON.parse(localStorage.getItem("crash-heavy") || "{}")); } catch (e) { /* defaults */ }

  function wire() {
    $("hvSym").innerHTML = MARKETS.map(([s, n]) => `<option value="${s}">${esc(n)}</option>`).join("");
    $("hvLev").innerHTML = H.LEVS.map((l) => `<button type="button" data-l="${l}">${l}x</button>`).join("");
    const pick = (id, k, num) => $(id).addEventListener("change", (e) => { set[k] = num ? +e.target.value : e.target.value; keepSet(); paint(); });
    pick("hvSym", "sym"); pick("hvIv", "iv"); pick("hvPages", "pages", true); pick("hvPut", "put", true); pick("hvCost", "cost", true); pick("hvStop", "stop"); pick("hvSide", "side");
    $("hvLev").addEventListener("click", (e) => { const b = e.target.closest("[data-l]"); if (b) { set.lev = +b.dataset.l; keepSet(); paint(); } });
    $("hvGo").addEventListener("click", go);
    paint();
  }
  function paint() {
    $("hvSym").value = set.sym; $("hvIv").value = set.iv; $("hvPages").value = String(set.pages); $("hvPut").value = set.put; $("hvCost").value = set.cost; $("hvStop").value = set.stop; $("hvSide").value = set.side;
    for (const b of $("hvLev").children) b.setAttribute("aria-pressed", +b.dataset.l === set.lev);
    const room = 100 / set.lev, fee = set.put * set.lev * set.cost / 100 * 2;
    $("hvMath").textContent = `$${set.put} at ${set.lev}x moves like ${usd(set.put * set.lev)}. A ${room < 0.1 ? room.toFixed(2) : room.toFixed(1)}% move against it wipes the $${set.put}. The spread in and out costs about ${usd(fee)} a trade${fee >= set.put * 0.1 ? `, ${Math.round(fee / set.put * 100)}% of the stake` : ""}.`;
  }
  async function go() {
    if (busy) return; const x = X(), call = x && x.call(); if (!call) { $("hvOut").innerHTML = `<p class="note">This needs your Vembit connector.</p>`; return; }
    busy = true; $("hvGo").disabled = true; const k = `${set.sym}-${set.iv}-${set.pages}`;
    try {
      let bars = cache[k] && Date.now() - cache[k].at < 120000 ? cache[k].bars : null;
      if (!bars) { $("hvOut").innerHTML = `<p class="load">Loading ${esc(set.sym)} ${set.iv} candles…</p>`; bars = await P.intraday(call, set.sym, set.iv, set.pages, { onStep: (n) => { $("hvOut").innerHTML = `<p class="load">Loading ${n} candles…</p>`; } }); cache[k] = { bars, at: Date.now() }; }
      if (bars.length < 60) { $("hvOut").innerHTML = `<p class="note">Vembit sent only ${bars.length} candles for that, too few to test.</p>`; return; }
      show(bars);
    } catch (e) { $("hvOut").innerHTML = `<p class="bad">Vembit didn't answer just now. Try again in a minute.</p>`; }
    finally { busy = false; $("hvGo").disabled = false; }
  }
  function show(bars) {
    const o = { put: set.put, lev: set.lev, cost: set.cost / 100, stop: set.stop, side: set.side }, r = H.run(bars, o), lad = H.ladder(bars, o);
    const hrs = (r.to - r.from + (LEN[set.iv] || 0)) / 36e5, span = hrs >= 48 ? `${(hrs / 24).toFixed(1)} days` : `${hrs.toFixed(0)} hours`;
    const n = r.trades.length, pc = (a) => (n ? Math.round(a / n * 100) + "%" : "–"), name = (MARKETS.find((m) => m[0] === set.sym) || [0, set.sym])[1];
    const big = Math.round(r.rangeMed * 10000) / 100;
    const head = !n ? `No bursts big enough in these ${span} of ${esc(name)}, so no trades.` :
      `${n} trade${n === 1 ? "" : "s"} in ${span} of ${esc(name)} ${set.iv} candles: ${r.wiped} wiped out (${pc(r.wiped)}), ${r.wins} won, ${usd(r.sum)} in all on a pretend $1,000.${r.bust ? ` The $1,000 couldn't cover another $${set.put} after trade ${r.bust}.` : ""}`;
    $("hvOut").innerHTML = `<p><b>${head}</b></p>
      <div class="figs"><div><b class="big">${pc(r.wiped)}</b><span>wiped out</span></div><div><b class="big">${usd(r.best)}</b><span>best trade</span></div><div><b class="big">${usd(r.worst)}</b><span>worst trade</span></div><div><b class="big">${big}%</b><span>a typical candle, high to low</span></div></div>
      <p class="note">A typical ${set.iv} candle here moves ${big}% from high to low${big > 100 / set.lev ? `, more than the ${(100 / set.lev).toFixed(2)}% that wipes a ${set.lev}x trade` : ""}.${set.stop === "chart" ? ` With the chart stop, leverage was cut to about ${Math.round(r.levMed)}x so the stop came first.` : ""}</p>
      <h4>Same rules, each leverage</h4>
      <div class="bars">${lad.map((l) => `<div class="r"><b>${l.lev}x</b><span>${l.n} trades, ${l.wiped} wiped${set.stop === "chart" ? `, ${l.stopped} stopped` : ""}, ${l.wins} won</span><span class="${l.sum < 0 ? "bad" : "good"}">${usd(l.sum)}</span></div>`).join("")}</div>
      <h4>Its last trades</h4>
      <div class="bars">${r.trades.slice(-10).reverse().map((t) => `<div class="r"><b>${t.side > 0 ? "▲ Long" : "▼ Short"}</b><span>${new Date(t.from).toLocaleString("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · ${t.lev}x · ${t.held} candle${t.held === 1 ? "" : "s"} · ${WORD[t.why] || t.why}</span><span class="${t.pnl < 0 ? "bad" : "good"}">${t.pnl >= 0 ? "+" : ""}${usd(t.pnl)}</span></div>`).join("") || `<p class="note">None.</p>`}</div>
      <p class="note">Pretend money on Vembit's own past candles. Wiped out is checked before anything else in each candle, since a candle doesn't say whether its low or its high came first. Real orders go only through the Trade tab's switch, at most $100 each.</p>`;
  }
  let wired = false;
  window.CrashHeavy = { show() { if (!wired && $("hvGo")) { wired = true; wire(); } } };
  if (document.readyState !== "loading") window.CrashHeavy.show(); else document.addEventListener("DOMContentLoaded", () => window.CrashHeavy.show());
}
