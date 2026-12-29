/* Crash Test: the page. Rules are in engine.js, prices in prices.js. What's kept between visits (your design, the coins whose sealed
   year you've opened, your practice runs) goes in your own private document, or on this phone only when that can't be reached. */
{
  const C = window.Crash, P = window.Prices, L = window.LINKS || {}, $ = (id) => document.getElementById(id);
  // What's different when customers have the page (carcass/static/practice-runtime.js sets this). The private page has none of it.
  const SITE = window.CRASH_SITE || {}, VIEWS = SITE.views || ["brain", "test", "practice", "trade", "vembit"];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const NAMES = { BTC: "Bitcoin", ETH: "Ether", SOL: "Solana", XRP: "XRP", DOGE: "Dogecoin", ADA: "Cardano", LINK: "Chainlink", LTC: "Litecoin", AVAX: "Avalanche", BNB: "BNB", SUI: "Sui", NEAR: "Near" };
  const pc = (x, dp = 0) => (x >= 0 ? "+" : "−") + Math.abs(x * 100).toFixed(dp) + "%";
  const usd = (x) => (x < 0 ? "−$" : "$") + Math.abs(x).toLocaleString("en", { maximumFractionDigits: x < 100 && x > -100 ? 2 : 0 });
  const day = (t) => new Date(t).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const use = (n) => Promise.resolve().then(() => window.claude?.use?.(n)).catch(() => null) ?? null;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const state = { v: 1, design: C.tidy({ bot: "slow", coin: "BTC", stake: 20, lev: 2, stop: 8 }), seen: {}, runs: [], tab: "test" };
  let mcp = null, db = null, doc = null, loaded = false, saving = Promise.resolve(), unsaved = null, live = {}, liveTimer = 0;
  const bars = {}, asking = {};

  // ---- keeping things
  const local = { get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* full or off */ } } };
  function keep() {
    window.claude?.hot?.snapshot?.(() => state);
    if (!loaded) return; // never save over what's stored before it has been read
    const body = { v: 1, design: state.design, seen: state.seen, runs: state.runs.slice(0, 20), desk: state.desk || null, real: state.real || null, live: state.live || [], brain: state.brain || null };
    local.set("crash-state", body);
    if (!doc) return;
    // One save at a time, always of the latest: a dragged slider changes things faster than they can be saved.
    if (!unsaved) saving = saving.then(() => { const b = unsaved; unsaved = null; return doc.set(b); }).catch(() => { $("liveAt").textContent = "Couldn't save just now. It'll try again on your next change."; });
    unsaved = body;
  }
  function take(x) {
    if (!x || typeof x !== "object") return;
    if (x.design) state.design = C.tidy(x.design);
    if (x.seen && typeof x.seen === "object") for (const k of Object.keys(x.seen)) if (P.COINS.includes(k) && x.seen[k] && typeof x.seen[k].key === "string") state.seen[k] = x.seen[k];
    if (x.real && typeof x.real === "object" && window.Real) state.real = window.Real.tidy(x.real);
    if (Array.isArray(x.live)) state.live = x.live.slice(0, 20);
    if (x.brain && typeof x.brain === "object") state.brain = { mute: Array.isArray(x.brain.mute) ? x.brain.mute.map(String).slice(0, 14) : [], need: +x.brain.need || 4, locks: Array.isArray(x.brain.locks) ? x.brain.locks.slice(-60) : [], follow: !!x.brain.follow,
      mine: x.brain.mine && typeof x.brain.mine === "object" ? x.brain.mine : undefined, neurons: Array.isArray(x.brain.neurons) ? x.brain.neurons.slice(0, 8) : undefined, w: x.brain.w && typeof x.brain.w === "object" ? x.brain.w : undefined, cut: Array.isArray(x.brain.cut) ? x.brain.cut.slice(0, 200) : undefined }; // brain.js checks each of these
    if (x.desk && typeof x.desk === "object" && window.Desk) { state.desk = window.Desk.tidy(x.desk); window.CrashTrade?.load(state.desk); }
    if (Array.isArray(x.runs)) state.runs = x.runs.filter((r) => r && r.design && Number.isFinite(+r.at)).map((r) => ({ id: String(r.id), design: C.tidy(r.design), at: +r.at, cash: +r.cash || 1000 }));
  }

  // ---- prices
  // Every Vembit call this page makes is written down for the Brain's Inside view: when, which tool, how long, and whether it worked.
  const calls = [];
  async function call(tool, input) {
    const c = { t: Date.now(), tool, ms: 0, ok: false }; calls.push(c); if (calls.length > 300) calls.shift();
    try { const r = await mcp.callTool("Vembit", tool, input); c.ok = true; return r && r.payload; } finally { c.ms = Date.now() - c.t; }
  }
  function days(coin, say) {
    if (bars[coin]) return Promise.resolve(bars[coin]);
    if (!asking[coin]) asking[coin] = P.daily(call, coin, Object.assign({ store: local, onStep: (n) => say && say(`Loading ${NAMES[coin]}'s days since 2018… ${n.toLocaleString("en")} so far`) }, SITE.daily))
      .then((r) => (bars[coin] = r.bars)).finally(() => { delete asking[coin]; });
    return asking[coin];
  }

  // ---- the form
  const form = $("form");
  function buildForm() {
    const d = state.design, B = C.BOTS[d.bot];
    $("bot").innerHTML = Object.entries(C.BOTS).map(([k, b]) => `<option value="${k}"${k === d.bot ? " selected" : ""}>${esc(b.name)}</option>`).join("");
    $("botSay").textContent = B.say;
    $("coins").innerHTML = P.COINS.map((c) => `<button type="button" data-c="${c}" aria-pressed="${c === d.coin}">${c}</button>`).join("");
    $("sets").innerHTML = Object.entries(B.set).map(([k, s]) => `<label class="row" for="s-${k}">${esc(s.label)} <span id="s-${k}V"></span></label><input type="range" id="s-${k}" data-k="${k}" min="${s.min}" max="${s.max}" step="${s.step}" value="${d.set[k]}">`).join("");
    $("lev").innerHTML = C.LEVS.map((l) => `<button type="button" data-l="${l}" aria-pressed="${l === d.lev}">${l}x</button>`).join("");
    $("stake").value = d.stake; $("stop").value = d.stop; $("cost").value = d.cost;
    $("stopBox").hidden = !!B.nostop; $("sideBox").hidden = !!B.up;
    for (const b of $("side").children) b.setAttribute("aria-pressed", b.dataset.v === d.side);
    labels();
  }
  function labels() {
    const d = state.design, B = C.BOTS[d.bot];
    for (const k in B.set) { const el = $("s-" + k + "V"); if (el) el.textContent = `${d.set[k]} ${B.set[k].unit}`.trim(); }
    $("stakeV").textContent = d.stake + "%"; $("stopV").textContent = d.stop ? d.stop + "%" : "none"; $("costV").textContent = d.cost.toFixed(2) + "%";
  }
  function change(x) { state.design = C.tidy(Object.assign({}, state.design, x)); labels(); keep(); test(); }
  $("bot").addEventListener("change", (e) => { const b = e.target.value; state.design = C.tidy(Object.assign({}, state.design, { bot: b, set: {}, side: C.BOTS[b].up ? "up" : state.design.side === "up" ? "up" : "both", stop: C.BOTS[b].nostop ? 0 : state.design.stop || 8 })); buildForm(); keep(); test(); });
  $("coins").addEventListener("click", (e) => { const b = e.target.closest("button[data-c]"); if (!b) return; for (const x of $("coins").children) x.setAttribute("aria-pressed", x === b); change({ coin: b.dataset.c }); });
  $("lev").addEventListener("click", (e) => { const b = e.target.closest("button[data-l]"); if (!b) return; for (const x of $("lev").children) x.setAttribute("aria-pressed", x === b); change({ lev: +b.dataset.l }); });
  $("side").addEventListener("click", (e) => { const b = e.target.closest("button[data-v]"); if (!b) return; for (const x of $("side").children) x.setAttribute("aria-pressed", x === b); change({ side: b.dataset.v }); });
  form.addEventListener("input", (e) => {
    const t = e.target; if (t.type !== "range") return;
    if (t.dataset.k) change({ set: Object.assign({}, state.design.set, { [t.dataset.k]: +t.value }) });
    else change({ [t.id]: +t.value });
  });
  form.addEventListener("submit", (e) => e.preventDefault());

  // ---- the test car: drawn against the wall, its front crumpled by the worst fall.
  function car(drop, coin, crashes) {
    const k = Math.min(1, drop), front = 300 - 120 * k, dent = 14 * k, bag = drop >= 0.3;
    const cracks = k > 0.15 ? `<path d="M332 60 l-14 18 l10 10 l-12 22 M332 120 l-10 8 l8 14" fill="none" stroke="#3b2814" stroke-width="2"/>` : "";
    return `<svg viewBox="0 0 360 170" role="img" aria-label="A test car against a wall, crumpled by a ${Math.round(drop * 100)}% fall">
      <rect x="332" y="10" width="28" height="150" fill="#3b2814"/>
      ${[20, 50, 80, 110, 140].map((y, i) => `<rect x="${i % 2 ? 340 : 332}" y="${y}" width="${i % 2 ? 20 : 28}" height="14" fill="#efe2c4" opacity=".55"/>`).join("")}
      ${cracks}
      <line x1="0" y1="152" x2="332" y2="152" stroke="#3b2814" stroke-width="3"/>
      <path d="M30 120 L40 92 L90 88 L120 58 L${front - 70 + dent} 56 L${front - 34} 88 L${front - dent * 0.6} 92 L${front} ${104 + dent} L${front} 128 L30 128 Z" fill="#f7ecd3" stroke="#3b2814" stroke-width="3" stroke-linejoin="round"/>
      <path d="M126 64 L${front - 74 + dent} 62 L${front - 44} 88 L126 88 Z" fill="#3b2814" opacity=".85"/>
      <circle cx="78" cy="132" r="18" fill="#3b2814"/><circle cx="78" cy="132" r="7" fill="#b8742f"/>
      <circle cx="${front - 58}" cy="132" r="18" fill="#3b2814"/><circle cx="${front - 58}" cy="132" r="7" fill="#b8742f"/>
      <g transform="translate(150 72)"><circle r="8" fill="#b8742f" stroke="#3b2814" stroke-width="2"/><path d="M-8 0h16M0 -8v16" stroke="#3b2814" stroke-width="2"/></g>
      ${bag ? `<circle cx="${front - 82}" cy="80" r="13" fill="#f7ecd3" stroke="#3b2814" stroke-width="2"/>` : ""}
      <text x="96" y="114" font-family="Sofia Sans Extra Condensed, Arial Narrow, sans-serif" font-weight="900" font-size="22" fill="#3b2814">${esc(coin)}</text>
      <text x="12" y="30" font-family="Sofia Sans Extra Condensed, Arial Narrow, sans-serif" font-weight="900" font-size="30" fill="#3b2814">−${Math.round(drop * 100)}%</text>
      <text x="12" y="48" font-family="Sofia Sans, sans-serif" font-size="13" fill="#3b2814">worst fall · ${crashes} crash${crashes === 1 ? "" : "es"}</text>
    </svg>`;
  }
  const target = (ok) => `<svg viewBox="0 0 28 28" width="28" height="28" aria-hidden="true" style="color:${ok === true ? "var(--volt)" : ok === null ? "var(--mute)" : "var(--red)"}"><circle cx="14" cy="14" r="12" fill="${ok === true ? "rgba(111,227,255,.15)" : "none"}" stroke="currentColor" stroke-width="2"/>${ok === true ? `<path d="M8 14.5l4 4 8-9" stroke="currentColor" stroke-width="2.5" fill="none"/>` : ok === null ? `<path d="M9 14h10" stroke="currentColor" stroke-width="2.5"/>` : `<path d="M9 9l10 10M19 9L9 19" stroke="currentColor" stroke-width="2.5"/>`}</svg>`;

  // A chart of the bot against just holding, on a log scale, drawn at its own width.
  function chart(svg, r, upto) {
    const w = svg.clientWidth || 600, h = 220, pad = 34, n = r.days.length, m = Math.max(2, Math.round(n * upto));
    const vals = r.days.flatMap((x) => [x.eq, x.hold]).filter((v) => v > 0), lo = Math.log(Math.min(...vals) * 0.9), hi = Math.log(Math.max(...vals) * 1.1);
    const X = (i) => pad + (w - pad - 8) * i / (n - 1), Y = (v) => h - 20 - (h - 36) * (Math.log(Math.max(v, 1e-6)) - lo) / (hi - lo);
    const line = (f) => r.days.slice(0, m).map((x, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(f(x)).toFixed(1)).join("");
    const ticks = [100, 300, 1000, 3000, 10000, 30000].filter((v) => Math.log(v) > lo && Math.log(v) < hi);
    const yrs = r.years.map((y) => { const i = r.days.findIndex((d) => new Date(d.t).getUTCFullYear() === y.year); return `<text x="${X(i) + 2}" y="${h - 4}" font-size="13" fill="currentColor" opacity=".6">${y.year}</text>`; }).join("");
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.innerHTML = ticks.map((v) => `<line x1="${pad}" x2="${w - 8}" y1="${Y(v)}" y2="${Y(v)}" stroke="currentColor" opacity=".12"/><text x="0" y="${Y(v) + 4}" font-size="13" fill="currentColor" opacity=".6">$${v >= 1000 ? v / 1000 + "k" : v}</text>`).join("") + yrs +
      `<path d="${line((x) => x.hold)}" fill="none" stroke="currentColor" stroke-width="1.5" opacity=".35"/><path d="${line((x) => x.eq)}" fill="none" stroke="currentColor" stroke-width="2.5"/>`;
  }

  // ---- the test itself
  let last = null, timer = 0, gen = 0;
  function test() { clearTimeout(timer); timer = setTimeout(go, 120); }
  async function go() {
    const d = state.design, my = ++gen, out = $("out");
    if (!mcp) { out.innerHTML = `<p class="load">This page loads its prices through your Vembit connector, and it can't reach it here. Open it in Claude while signed in, and allow Vembit when it asks.</p>`; return; }
    const say = (t) => { if (my === gen) out.innerHTML = `<p class="load">${esc(t)}</p>`; };
    if (!bars[d.coin] || !bars.BTC) say(`Loading ${NAMES[d.coin]}'s days since 2018…`);
    let b, btc;
    try { btc = await days("BTC", say); b = d.coin === "BTC" ? btc : await days(d.coin, say); }
    catch (e) { if (my === gen) out.innerHTML = `<p class="load">${e && e.plain ? esc(e.message) : `Vembit didn't send the prices${e && e.retryable ? " (it's busy)" : ""}.`} <button type="button" id="again">Try again</button></p>`; const a = $("again"); if (a) a.onclick = go; return; }
    if (my !== gen) return;
    const now = Date.now(), seen = state.seen[d.coin] || null, k = C.key(d), pr = state.runs.find((x) => C.key(x.design) === k);
    let prac = null; if (pr && b.length) prac = C.practice(b, pr.design, pr, { now, price: live[d.coin] && live[d.coin].price });
    const r = C.report(b, d, { now, crashBars: btc, seen, days: prac ? prac.days : 0, live: prac ? prac.change : 0 });
    if (!r) { out.innerHTML = `<p class="load">${NAMES[d.coin]} hasn't enough history before its sealed year to test.</p>`; return; }
    last = r; draw(r, C.ladder(b, d, { now, crashBars: btc }), seen, b, d.bot === "learn" ? C.report(b, d, { now, crashBars: btc, plain: true }) : null);
  }

  function draw(r, lad, seen, b, plainR) {
    const d = r.design, s = C.score(r.marks), hold = C.HOLD, out = $("out");
    const yrMax = Math.max(0.01, ...r.years.flatMap((y) => [Math.abs(y.bot), Math.abs(y.coin)]));
    const bar = (x) => `<span class="t"><i class="${x < 0 ? "neg" : ""}" style="width:${Math.max(2, 70 * Math.abs(x) / yrMax).toFixed(1)}%"></i><span class="${x < 0 ? "bad" : ""}">${pc(x)}</span></span>`;
    const k = C.key(d), mine = seen && seen.key === k;
    out.innerHTML = `
      <div class="hero"><div class="stage" id="stage">${car(still ? r.worst.drop : 0, d.coin, r.crashes.length)}</div>
      <div><div class="score">${s}<small> of 5</small></div><ul class="marks">${r.marks.map((m) => `<li>${target(m.ok)}<div><b>${esc(m.name)}</b><em>${esc(m.rule)}</em></div></li>`).join("")}</ul></div></div>
      <p style="font-size:18px;margin:14px 0 0">${esc(r.plain)}</p>
      <div class="figs">
        <div><b class="big ${r.perYear < 0 ? "bad" : ""}">${pc(r.perYear)}</b><span>a year after costs</span></div>
        <div><b class="big">${r.trades}</b><span>trades, ${r.wins} won</span></div>
        <div><b class="big">${r.streak}</b><span>losses in a row at worst</span></div>
        <div><b class="big">${usd(r.paid)}</b><span>paid in costs</span></div>
      </div>
      <p><b>What hurt it:</b> ${esc(r.hint)}</p>
      ${plainR ? `<p class="cmp"><b>Did flipping pay?</b> The same bot without ever flipping (always with the trend): ${pc(plainR.perYear)} a year, worst ${Math.round(plainR.worst.drop * 100)}% under, ${plainR.trades} trades. With flipping: ${pc(r.perYear)} a year. ${r.perYear > plainR.perYear ? "Flipping did better here, costs included." : "Flipping did worse here, costs included."}</p>` : ""}
      <section class="chart"><h3>$1,000 from ${new Date(r.from).getUTCFullYear()}: the bot in bold, just holding in grey</h3><svg id="eq" role="img" aria-label="The bot's money over time against just holding"></svg></section>
      <section><h3>Year by year</h3><div class="bars"><div class="r h"><span></span><span>${esc(C.BOTS[d.bot].name)}</span><span>${esc(hold.name)}</span></div>
        ${r.years.map((y) => `<div class="r"><b>${y.year}</b>${bar(y.bot)}${bar(y.coin)}</div>`).join("")}</div></section>
      <section><h3>The crashes</h3><p class="note">Every time Bitcoin fell a third or more within 45 days. Passing means losing no more than 10%.</p><div class="bars"><div class="r h"><span></span><span>Bot</span><span>${esc(d.coin)}</span></div>
        ${r.crashes.map((c) => `<div class="r"><b>${esc(c.name)}</b>${bar(c.bot)}${bar(c.coin)}</div>`).join("") || `<p class="note">None in this stretch.</p>`}</div></section>
      <section><h3>The same bot at each leverage</h3><div class="lad">${lad.map((x) => `<div class="${x.lev === d.lev ? "on" : ""}"><b>${x.lev}x</b>${x.dead ? "wiped out" : pc(x.perYear) + " a yr"}<br>${Math.round(x.drop * 100)}% worst<br>${x.marks} of 5</div>`).join("")}</div></section>
      <div class="seal" id="seal"></div>
      <div class="acts"><button type="button" class="go" id="toPractice">Run in practice with $1,000</button></div>`;
    const svg = $("eq");
    sealPanel(seen, mine, b);
    $("toPractice").onclick = () => startRun(d);
    const ro = new ResizeObserver(() => chart(svg, r, 1)); ro.observe(svg);
    if (!still) replay(r, svg);
  }

  // One replay of the years: the line draws from 2018 on while the car's damage grows. About 2.4 seconds.
  let anim = 0;
  function replay(r, svg) {
    cancelAnimationFrame(anim); const t0 = performance.now(), stage = $("stage");
    const step = (t) => {
      const f = Math.min(1, (t - t0) / 2400), m = Math.max(2, Math.round(r.days.length * f));
      chart(svg, r, f); const dd = C.worstDrop(r.days.slice(0, m).map((x) => x.eq)).drop;
      if (stage) stage.innerHTML = car(dd, r.design.coin, r.crashes.filter((c) => c.to <= r.days[m - 1].t).length);
      if (f < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  function sealPanel(seen, mine, b) {
    const el = $("seal"), d = state.design, S = C.sealed(Date.now());
    if (!seen) {
      el.innerHTML = `<h3>The sealed year: ${day(S.from)} to ${day(S.to - C.DAY)}</h3><p>This bot hasn't seen ${NAMES[d.coin]}'s last year, and neither have you. Pick your settings first, then open it once: that first look is the only fair one for this coin.</p><button type="button" class="go" id="open">Open the sealed year with these settings</button>`;
      $("open").onclick = () => { const u = C.unseal(b, d, { now: Date.now() }); if (!u) return; const u2 = d.bot === "learn" ? C.unseal(b, d, { now: Date.now(), plain: true }) : null; state.seen[d.coin] = { key: C.key(d), ok: u.bot > 0, bot: u.bot, coin: u.coin, drop: u.drop, trades: u.trades, at: Date.now(), name: C.BOTS[d.bot].name, plain: u2 ? u2.bot : null }; keep(); go(); };
      return;
    }
    const line = `${esc(seen.name || "A bot")} made ${pc(seen.bot)} (${NAMES[d.coin]} itself ${pc(seen.coin)}), ${seen.trades} trades, worst ${Math.round(seen.drop * 100)}% under its best.${Number.isFinite(seen.plain) ? ` Without flipping it would have made ${pc(seen.plain)}.` : ""} Opened ${day(seen.at)}.`;
    el.innerHTML = mine ? `<h3>The sealed year, opened with these settings</h3><p class="${seen.bot < 0 ? "bad" : ""}">${line}</p>`
      : `<h3>${NAMES[d.coin]}'s sealed year is already open</h3><p>Its first look was with other settings: ${line}</p><p class="note">Any new settings on ${d.coin} have seen that year now, so only 90 days of practice in profit can earn the fifth mark.</p>`;
  }

  // ---- practice
  function startRun(d) {
    const k = C.key(d);
    if (!state.runs.some((x) => C.key(x.design) === k)) state.runs.unshift({ id: Date.now().toString(36), design: C.tidy(d), at: Date.now(), cash: 1000 });
    keep(); location.hash = "#practice";
  }
  async function drawRuns() {
    const el = $("runs");
    if (!state.runs.length) { el.innerHTML = `<p>Nothing in practice yet. Test a bot, then tap <b>Run in practice</b>.</p>`; return; }
    if (!mcp) { el.innerHTML = `<p class="load">Practice needs your Vembit connector for prices.</p>`; return; }
    const coins = [...new Set(state.runs.map((x) => x.design.coin))];
    for (const c of coins) { try { await days(c); } catch (e) { /* shown per run */ } }
    el.innerHTML = state.runs.map((x) => {
      const d = x.design, b = bars[d.coin];
      if (!b) return `<div class="run"><b>${esc(C.BOTS[d.bot].name)} on ${d.coin}</b><p class="bad">Couldn't load ${d.coin}'s prices just now.</p></div>`;
      const p = C.practice(b, d, x, { now: Date.now(), price: live[d.coin] && live[d.coin].price });
      const pos = !p.eq.length ? "It starts trading at the next day's open" : p.pos ? `${p.pos.side > 0 ? "Up" : "Down"} on ${d.coin} since ${day(p.pos.from)}, from ${usd(p.pos.entry)}${p.pos.buys > 1 ? ` (${p.pos.buys} pieces)` : ""}` : "No trade open";
      const want = p.next === null || SITE.signals === false ? "" : ` The rule wants to be ${p.next > 0 ? "up" : p.next < 0 ? "down" : "out"} at the next open.`;
      const trial = p.days >= C.TRIAL ? (p.change > 0 ? "90 days in profit: this earns the sealed-year mark." : "90 days done, not in profit.") : `${C.TRIAL - p.days} days to go for the sealed-year mark.`;
      return `<div class="run"><header><h3>${esc(C.BOTS[d.bot].name)} on ${NAMES[d.coin]}</h3><span class="note">${d.lev}x, ${d.stake}% a trade${d.stop ? `, ${d.stop}% stop` : ""}</span></header>
        <p><span class="big ${p.change < 0 ? "bad" : ""}">${usd(p.value)}</span> <b class="${p.change < 0 ? "bad" : ""}">${pc(p.change, 1)}</b> since ${day(x.at)} (${p.days} day${p.days === 1 ? "" : "s"})</p>
        <p>${esc(pos)}.${want} ${p.trades.length} trade${p.trades.length === 1 ? "" : "s"} finished. ${trial}</p>
        <div class="acts"><button type="button" data-test="${esc(x.id)}">Open in Test</button><button type="button" data-stop="${esc(x.id)}">Stop practice</button></div></div>`;
    }).join("");
  }
  $("runs").addEventListener("click", (e) => {
    const s = e.target.closest("[data-stop]"), t = e.target.closest("[data-test]");
    if (s) { state.runs = state.runs.filter((x) => x.id !== s.dataset.stop); keep(); drawRuns(); }
    if (t) { const r = state.runs.find((x) => x.id === t.dataset.test); if (r) { state.design = C.tidy(r.design); buildForm(); keep(); location.hash = "#test"; test(); } }
  });
  async function tick() {
    clearTimeout(liveTimer);
    if (state.tab !== "practice" || !mcp || !state.runs.length) return;
    try { live = Object.assign(live, await P.live(call, [...new Set(state.runs.map((x) => x.design.coin))])); $("liveAt").textContent = "Live prices checked " + new Date().toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" }) + ", every 30 seconds while this tab is open."; drawRuns(); }
    catch (e) { $("liveAt").textContent = (e && e.plain ? "Live prices aren't coming through." : "Vembit didn't answer with live prices.") + " Trying again in 30 seconds."; }
    liveTimer = setTimeout(tick, 30000);
  }



  // ---- tabs
  function show() {
    const t = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : VIEWS[0];
    state.tab = t;
    window.CrashTrade?.show(t === "trade"); window.CrashBrain?.show(t === "brain"); window.CrashVembit?.show(t === "vembit");
    for (const v of VIEWS) { $("view-" + v).hidden = v !== t; const a = $("t-" + v); if (v === t) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
    if (t === "practice") { drawRuns(); tick(); }
  }
  addEventListener("hashchange", show);
  window.__crash = { state, keep, calls: () => calls, call: () => (mcp ? call : null), days: (c) => days(c), bars: (c) => bars[c],
    pickCoin: (c) => { if (!P.COINS.includes(c)) return; state.design = C.tidy(Object.assign({}, state.design, { coin: c })); buildForm(); keep(); test(); } };
  // The look: pulse (the default), space (the terminal on a starfield) or the workshop. Kept on this phone only.
  const LOOKS = ["pulse", "space", "workshop"];
  const look = (v) => { v = LOOKS.includes(v) ? v : "pulse"; document.body.classList.toggle("pulse", v === "pulse"); document.body.classList.toggle("space", v === "space"); $("lookBtn").textContent = "Look: " + v; return v; };
  let lookNow = look(local.get("crash-look2")); $("lookBtn").addEventListener("click", () => { lookNow = look(LOOKS[(LOOKS.indexOf(lookNow) + 1) % LOOKS.length]); local.set("crash-look2", lookNow); });

  // ---- start
  async function start(hot) {
    take(hot); buildForm(); show();
    mcp = await use("mcp");
    db = await use("db");
    const user = await use("user");
    let stored = null;
    try {
      if (db && user) {
        const id = await user.id(); doc = db.doc("data/users/" + id + "/crash");
        const snap = await Promise.race([doc.get(), new Promise((_, no) => setTimeout(() => no(new Error("slow")), 10000))]);
        if (snap.exists) stored = snap.data();
      }
    } catch (e) { doc = null; }
    if (!doc) { stored = local.get("crash-state"); $("liveAt").textContent = "Saved on this phone only, because your own space couldn't be reached."; }
    if (stored && !hot?.design) take(stored); else if (stored) { const d = state.design; take(stored); state.design = d; }
    loaded = true; buildForm(); show(); test();
  }
  window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
}
