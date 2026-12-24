/* The Play tab: the Next Moves deck, open plays, the Bot Forge and the record. Rules live in deck.js. */
(function (root) {
  "use strict";
  const $ = (id) => document.getElementById(id), D = root.Deck, L = root.Learn, HOUR = 36e5;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const money = (x, sign) => (x < 0 ? "-$" : sign && x > 0 ? "+$" : "$") + Math.abs(x).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const price = (x) => Number(x).toLocaleString(undefined, x >= 1000 ? { maximumFractionDigits: 0 } : x >= 10 ? { maximumFractionDigits: 2 } : { maximumFractionDigits: 4 });
  const perc = (x, d = 1) => (x > 0 ? "+" : "") + Number(x).toFixed(d) + "%";
  const cls = (s) => (s === 1 ? "long" : s === -1 ? "short" : "flat"), cap = (s) => s[0].toUpperCase() + s.slice(1);
  const VERDICT = { make: "Make it", tweak: "Tweak it", bin: "Bin it" };

  let api = null, plays = [], forged = [], ready = false, store = null, cards = [], skipped = [], queue = [], dealtAt = 0, busy = false, showing = false, read = false, last = {}, refreshing = false, level = null, run = null;
  let crew = L.freshCrew(), crewSaved = false, crewKnown, study = null, books = {}, tell = () => {};
  const crewRead = new Promise((r) => { crewKnown = r; });

  // ---- storage: one document per decision, so two devices never overwrite each other
  function openStore(db) {
    const slow = setTimeout(() => { if (!ready) $("pSave").textContent = "Your record is slow to load. The deck opens once it does."; }, 10000);
    const local = (why) => { clearTimeout(slow); store = null; ready = true; $("pSave").textContent = why; crewKnown(); draw(); };
    if (!db) return local("This view can't save. Open the page in the Claude app to keep your record.");
    store = db;
    db.collection("plays").orderBy("openedAt", "desc").limit(1000).onSnapshot((s) => {
      if (s.metadata.fromCache && !ready) return;
      clearTimeout(slow); if (!ready) $("pSave").textContent = "";
      ready = true; plays = s.docs.map((d) => d.data()); draw();
    }, () => local("Your saved record can't be read right now, so plays made here won't be kept. Reload to try again."));
    db.doc("settings/crew").onSnapshot((d) => {
      if (!d.exists && d.metadata && d.metadata.fromCache) return; // not answered yet
      if (d.exists && Array.isArray(d.data().active) && d.data().active.length === 5 && d.data().active.every((id) => Desk.AGENTS[id])) crew = Object.assign(L.freshCrew(), d.data());
      crewSaved = true; crewKnown(); tell();
    }, () => crewKnown());
    setTimeout(crewKnown, 12000);
    db.collection("forge").orderBy("at", "desc").limit(300).onSnapshot((s) => { forged = s.docs.map((d) => d.data()); drawScore(); }, () => { /* badges only */ });
  }
  async function save(p) {
    const old = plays;
    plays = [p].concat(plays.filter((x) => x.id !== p.id));
    if (!store) return;
    try { await store.doc("plays/" + p.id).set(p); } catch (e) { plays = old; throw new Error("That couldn't be saved. Check your connection and try again."); }
  }
  async function log(f) {
    forged = [f].concat(forged);
    if (store) try { await store.doc("forge/" + f.at + "-" + f.bot).set(f); } catch (e) { /* only the badge misses it */ }
  }

  // ---- prices
  async function candles(symbol, interval, limit, end) {
    const p = await api.call("get_candles", Object.assign({ symbol, interval, limit }, end ? { end: Math.round(end) } : {}));
    return ((p && p.candles) || []).slice().sort((a, b) => a.t - b.t);
  }
  const say = (t) => { $("pStatus").textContent = t; };
  let toastT; function toast(t) { const el = $("pToast"); el.textContent = t; el.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("on"), 3600); }

  async function deal() {
    if (busy || !api) return;
    busy = true; $("pDeal").disabled = true; await crewRead; cards = []; skipped = []; let failed = 0, err = null;
    for (const [i, m] of D.MARKETS.entries()) { // one at a time: Vembit asks for no parallel history reads
      say(`Reading ${m.name} (${i + 1} of ${D.MARKETS.length})…`);
      try {
        const now = Date.now(), bars = (await candles(m.symbol, "1h", 500)).filter((b) => b.t + HOUR <= now);
        if (bars.length) books[m.symbol] = bars;
        if (D.isClosed(bars, now) || bars.length < 60) skipped.push(m.name); else cards.push(m.symbol);
      } catch (e) { failed++; err = e; skipped.push(m.name); if (/^(no_mcp|server_not|selection|needs_|not_in|blocked)/.test(e.code || "")) break; }
    }
    // School first, so today's cards already use what it learned.
    try { study = L.study(crew, books, Date.now()); if (study.changed) await saveCrew(study.crew); } catch (e) { study = null; }
    cards = cards.map((s) => D.makeCard(s, books[s], crew)).filter(Boolean);
    busy = false; $("pDeal").disabled = false; dealtAt = Date.now();
    if (!cards.length) say(err ? api.explain(err) : "Every market is closed right now.");
    else say(`Dealt at ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} from live Vembit prices.` + (skipped.length ? ` Not dealt: ${skipped.join(", ")} (${failed ? "no answer or " : ""}closed).` : ""));
    read = false; draw();
  }

  // Keeps who sits on the desk and which rules are on. If the saved desk couldn't be read, it isn't overwritten.
  async function saveCrew(next) {
    crew = next; if (store && crewSaved) try { await store.doc("settings/crew").set(next); } catch (e) { /* today's desk still applies here */ }
  }

  // ---- deck
  const bank = () => D.score(plays, forged).you;
  const risk = () => (document.querySelector("input[name=pRisk]:checked") || { value: "normal" }).value;
  function spark(c) {
    const v = c.spark, lo = Math.min(...v), hi = Math.max(...v), y = (x) => 58 - ((x - lo) / (hi - lo || 1)) * 52;
    const d = v.map((x, i) => `${i ? "L" : "M"}${(i / (v.length - 1) * 300).toFixed(1)},${y(x).toFixed(1)}`).join("");
    return `<svg class="spark" viewBox="0 0 300 64" preserveAspectRatio="none" role="img" aria-label="${esc(c.name)} price, last 3 days, from ${price(v[0])} to ${price(v[v.length - 1])}"><path class="wash" d="${d}L300,64L0,64Z"/><path d="${d}"/></svg>`;
  }
  function moneyLine(c) {
    const s = D.size(c, risk(), bank(), plays);
    if (s.full) return "Your play money is fully used. You can still pass or sit out.";
    return `Risk <b>${money(s.loss)}</b> to make <b>${money(s.gain)}</b>. Stop ${c.slPct}% away, target ${c.tpPct}%, size ${s.lev.toFixed(1)}x your play money. Ends after 24 hours.`;
  }
  function drawDeck() {
    const now = Date.now(), box = $("pDeck");
    queue = ready ? D.rank(cards.filter((c) => D.canDeal(c.symbol, plays, now))) : [];
    const likes = queue.filter((c) => c.call).length;
    $("pLead").textContent = busy || !cards.length || !ready ? "What's your next move?" : queue.length ? likes ? `The desk likes ${likes} of ${queue.length} market${queue.length === 1 ? "" : "s"} left` : "The desk would sit out everything left" : "You've played every card for now";
    if (!queue.length) {
      const next = plays.filter((p) => cards.some((c) => c.symbol === p.symbol)).map((p) => (p.you ? p.openedAt + 4 * HOUR : p.openedAt + D.HOLD)).filter((t) => t > now).sort((a, b) => a - b)[0];
      box.innerHTML = `<div class="pcard empty"><p>${busy ? "Shuffling live prices…" : !ready ? "Loading your record…" : cards.length ? "Nothing left to decide. " + (next ? `The next market can come back by ${esc(new Date(next).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }))}, or sooner if a play finishes.` : "Deal again for fresh cards.") : "Tap Deal to read the markets."}</p></div>`;
      return;
    }
    const c = queue[0], call = c.call;
    box.innerHTML = `<article class="pcard ${cls(call)}" id="pCard" style="--left:${Math.min(2, queue.length - 1)}">
      <header><div><h3>${esc(c.name)}</h3><span>${price(c.price)} · ${perc(c.day)} today</span></div><span>${queue.length} left</span></header>
      <div class="body"><p class="say">${call ? cap(D.word(call)) : "Stand aside"}</p>${spark(c)}
      <ul class="crew">${c.votes.map((v) => `<li class="${cls(v.pos)}"><i${v.chief ? ' class="chief"' : ""}>${v.pos === 1 ? "▲" : v.pos === -1 ? "▼" : "–"}</i>${esc(v.name.split(" ")[0])}<span class="sr">${v.chief ? ", the Chief," : ""} says ${v.pos ? D.word(v.pos) : "nothing"}</span></li>`).join("")}</ul>
      <details id="pWhy" ${read ? "open" : ""}><summary>Why, and why not</summary><div class="why"><div><b>${call ? "For" : "Why sit out"}</b><ul>${c.pro.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div><div><b>Against</b><ul>${c.con.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div></div></details>
      <p class="mute" id="pMoney">${moneyLine(c)}</p></div>
      <b class="stamp yes">${call ? "Take it" : ""}</b><b class="stamp no">${call ? "Pass" : "Sit out"}</b></article>
      <div class="acts">${call ? `<button class="ghost" data-side="0">Pass</button><button class="ghost" data-side="${-call}">Flip to ${D.word(-call)}</button><button data-side="${call}">Take it</button>`
        : `<button data-side="0">Sit out</button><button class="ghost" data-side="1">Long anyway</button><button class="ghost" data-side="-1">Short anyway</button>`}</div>`;
    for (const b of box.querySelectorAll("[data-side]")) b.addEventListener("click", () => choose(c, +b.dataset.side));
    $("pWhy").addEventListener("toggle", (e) => { if (e.target.open) read = true; });
    drag(c);
  }
  function drag(c) {
    const el = $("pCard"); let x0 = null, dx = 0;
    el.addEventListener("pointerdown", (e) => { if (e.target.closest("summary") || busy) return; x0 = e.clientX; dx = 0; });
    el.addEventListener("pointermove", (e) => {
      if (x0 === null) return; dx = e.clientX - x0;
      if (Math.abs(dx) > 8) { try { el.setPointerCapture(e.pointerId); } catch (x) { /* fine without */ } el.classList.add("drag"); }
      if (!c.call) dx = Math.min(0, dx);
      el.style.transform = `translateX(${dx}px) rotate(${dx / 30}deg)`;
      el.style.setProperty("--yes", Math.max(0, Math.min(1, dx / 90))); el.style.setProperty("--no", Math.max(0, Math.min(1, -dx / 90)));
    });
    const up = (e) => { if (x0 === null) return; x0 = null; el.classList.remove("drag"); const go = e.type === "pointerup" && Math.abs(dx) > 90;
      if (go) choose(c, dx > 0 ? c.call : 0); else { el.style.transform = ""; el.style.setProperty("--yes", 0); el.style.setProperty("--no", 0); } };
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  }
  async function choose(c, side, seen = read) {
    if (busy) return "Still working on the last one.";
    busy = true; let done = null; const el = queue[0] === c ? $("pCard") : null; for (const b of $("pDeck").querySelectorAll("button")) b.disabled = true;
    try {
      const bars = await candles(c.symbol, "5m", 2), now = Date.now();
      if (!bars.length) throw new Error("No live price came back. Try again.");
      const entry = bars[bars.length - 1].c, p = D.decide(c, side, risk(), bank(), plays, entry, now, seen);
      last[c.symbol] = entry;
      await save(p);
      done = p; if (el) el.style.transform = `translateX(${side ? 120 : -120}%) rotate(${side ? 12 : -12}deg)`; if (el) el.style.opacity = 0;
      const pts = D.points(p);
      toast((side ? `${cap(D.word(side))} ${c.name} at ${price(entry)}.` : p.action === "pass" ? `Passed. We'll see what ${c.name} does.` : "Sat out.") + (pts ? ` +${pts} points` : ""));
      await new Promise((r) => setTimeout(r, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 260));
      read = false;
    } catch (e) { toast(e.code ? api.explain(e) : e.message); }
    busy = false; draw();
    const top = $("pDeck").getBoundingClientRect().top; if (el && top < 0) scrollBy({ top: top - 12, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    return done;
  }

  // ---- open plays
  async function refresh() {
    if (refreshing || !api || !ready) return;
    refreshing = true;
    for (const p of plays.filter(D.isOpen)) {
      try {
        const now = Date.now(), bars = await candles(p.symbol, "5m", 320, Math.min(now, p.openedAt + D.HOLD) + 3e5);
        if (!bars.length) continue;
        last[p.symbol] = bars[bars.length - 1].c;
        const cur = plays.find((x) => x.id === p.id); if (!cur || busy) continue;
        const q = D.settle(cur, bars, now);
        if (!!q.you === !!cur.you && !!q.desk === !!cur.desk) continue;
        await save(q); if (!cur.you) root.dispatchEvent(new CustomEvent("play-finished", { detail: { symbol: q.symbol, pnl: q.you.pnl } }));
        if (!cur.you && q.you) toast(`${D.nameOf(p.symbol)} finished: ${money(q.you.pnl, true)} (${q.you.why}).` + (D.beat(q) ? " You beat the desk. +20 points" : ""));
        else if (!D.isOpen(q) && D.beat(q)) toast(`${D.nameOf(p.symbol)}: you beat the desk by ${money(q.you.pnl - q.desk.pnl)}. +20 points`);
      } catch (e) { /* the next refresh tries again */ }
    }
    refreshing = false; if (!busy) draw(); else { drawOpen(); drawScore(); }
  }
  function drawOpen() {
    const open = plays.filter(D.isOpen), mine = open.filter((p) => !p.you);
    $("pOpenBox").hidden = !open.length;
    $("pOpen").innerHTML = open.map((p) => {
      const me = !p.you, side = me ? p.side : p.call, now = last[p.symbol], left = Math.max(0, p.openedAt + D.HOLD - Date.now());
      const move = now ? side * (now / p.entry - 1) * 100 : 0, at = Math.max(0, Math.min(100, ((move + p.slPct) / (p.slPct + p.tpPct)) * 100)), zero = (p.slPct / (p.slPct + p.tpPct)) * 100;
      const pnl = now ? D.pnlAt(p, side, now) : null;
      return `<li><div class="ohead"><b>${esc(D.nameOf(p.symbol))} <span class="${cls(side)}">${me ? cap(D.word(side)) : "Desk's " + D.word(side)}</span></b><b class="${pnl === null ? "" : pnl >= 0 ? "long" : "short"}">${pnl === null ? "…" : money(pnl, true)}</b></div>
        <div class="rope" role="img" aria-label="${Math.round(at)}% of the way from stop to target"><i style="left:${zero}%"></i><b style="left:${at}%"></b></div>
        <div class="ends"><span>Stop ${price(p.entry * (1 - side * p.slPct / 100))}</span><span>${Math.floor(left / HOUR)}h ${Math.floor(left % HOUR / 6e4)}m left</span><span>Target ${price(p.entry * (1 + side * p.tpPct / 100))}</span></div>
        ${me ? `<button class="ghost" data-close="${esc(p.id)}">Close now</button>` : `<p class="mute">${p.side ? "You're out. Watching how the desk's trade ends." : "You passed. If this loses, you beat the desk."}</p>`}</li>`;
    }).join("");
    for (const b of $("pOpen").querySelectorAll("[data-close]")) b.addEventListener("click", async () => {
      b.disabled = true;
      try {
        const id = b.dataset.close, bars = await candles(plays.find((x) => x.id === id).symbol, "5m", 320), now = Date.now(), p = D.settle(plays.find((x) => x.id === id), bars, now);
        if (!bars.length) throw new Error("No live price came back. Try again.");
        const q = p.you ? p : D.closeEarly(p, bars[bars.length - 1].c, now); await save(q); toast(`Closed ${D.nameOf(q.symbol)}: ${money(q.you.pnl, true)}.`);
      } catch (e) { toast(e.code ? api.explain(e) : e.message); }
      draw();
    });
    $("pOpenNote").textContent = mine.length ? `${mine.length} of these ${mine.length === 1 ? "is" : "are"} yours.` : "You have no trades open.";
  }

  // ---- score, badges, record
  function drawScore() {
    const s = D.score(plays, forged), end = s.path[s.path.length - 1], gap = end.you - end.desk;
    if (ready && level !== null && s.level > level) toast(`Level up: ${s.title}`);
    if (ready) level = s.level;
    $("pTitle").textContent = s.title;
    $("pXp").style.width = (s.next ? (s.xp - s.from) / (s.next.at - s.from) * 100 : 100) + "%";
    $("pXpText").textContent = s.next ? `${s.xp} points. ${s.next.title} at ${s.next.at}` : `${s.xp} points. Top level`;
    $("pBank").textContent = money(s.you); $("pBank").className = s.you > D.START ? "long" : s.you < D.START ? "short" : "";
    $("pVs").textContent = !s.settled ? "No finished cards yet" : Math.abs(gap) < 0.005 ? "Level with the desk" : `${money(Math.abs(gap))} ${gap > 0 ? "ahead of" : "behind"} the desk`;
    $("pBadges").innerHTML = s.badges.map((b) => `<li class="${b.got ? "got" : ""}"><svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="17"/><path d="${b.got ? "M12 20.5l5.5 5.5L28 15" : ""}"/>${b.got ? "" : `<text x="20" y="25" text-anchor="middle">${b.have}/${b.need}</text>`}</svg><div><b>${esc(b.name)}</b><span>${esc(b.how)}${b.got ? ". Earned" : ""}</span></div></li>`).join("");
    const svg = $("pChart"), W = svg.clientWidth || 600, H = 180; $("pRace").hidden = s.path.length < 2;
    if (s.path.length > 1) {
      const all = s.path.flatMap((p) => [p.you, p.desk]), lo = Math.min(...all, 995), hi = Math.max(...all, 1005), x = (i) => 8 + i / (s.path.length - 1) * (W - 78), y = (v) => 16 + (1 - (v - lo) / (hi - lo)) * (H - 32);
      const line = (k) => s.path.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[k]).toFixed(1)}`).join(""); let a = y(end.you), b = y(end.desk);
      if (Math.abs(a - b) < 16) { const up = a <= b; const m = (a + b) / 2; a = m + (up ? -8 : 8); b = m + (up ? 8 : -8); }
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      svg.innerHTML = `<line x1="8" x2="${W - 70}" y1="${y(1000)}" y2="${y(1000)}"/><path class="desk" d="${line("desk")}"/><path class="you" d="${line("you")}"/><text class="you" x="${W - 62}" y="${a + 5}">You</text><text class="desk" x="${W - 62}" y="${b + 5}">Desk</text>`;
    }
    const done = plays.filter((p) => !D.isOpen(p)).sort((a, b) => b.openedAt - a.openedAt).slice(0, 8);
    $("pLog").innerHTML = done.map((p) => `<li><span><b>${esc(D.nameOf(p.symbol))}</b> ${p.side ? esc(p.action === "take" ? "took" : p.action === "flip" ? "flipped" : "went") + " " + D.word(p.side) + ", " + esc(p.you.why) : p.action === "pass" ? "passed on " + D.word(p.call) : "sat out"}</span><span>You <b class="${p.you.pnl > 0 ? "long" : p.you.pnl < 0 ? "short" : ""}">${money(p.you.pnl, true)}</b> · Desk <b>${money(p.desk.pnl, true)}</b></span></li>`).join("") || `<li>Finished cards show up here, with how the desk did on the same card.</li>`;
  }

  // ---- next builds, from the Factory's own nightly tests
  function setRuns(runs) {
    run = runs && runs[0]; if (!run) return;
    const name = (c) => `${Desk.AGENTS[c.templateId] ? Desk.AGENTS[c.templateId].name : c.templateId}`;
    const pick = { passed: ["Make next", "good"], trial: ["On paper trial", "good"], live: ["Live", "good"], failed: ["Skip", "bad"] };
    const rows = (run.board || []).filter((c) => pick[c.status] && c.vembit).sort((a, b) => (a.status === "failed") - (b.status === "failed") || b.vembit.returnPct - a.vembit.returnPct).slice(0, 8);
    $("pNextBox").hidden = !rows.length;
    $("pNextNote").textContent = `From the Factory's last run, ${new Date(run.at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}. Results are Vembit's 90-day tests, not a forecast.`;
    $("pNext").innerHTML = rows.map((c) => `<li><div><b>${esc(name(c))}</b><span>${esc(D.nameOf(c.symbol))}, ${esc(c.timeframe)} candles${c.status === "failed" ? ": " + esc(c.why || "failed") : ""}</span></div><span class="${c.vembit.returnPct >= 0 ? "long" : "short"}">${perc(c.vembit.returnPct)}</span><em class="tag ${pick[c.status][1]}">${pick[c.status][0]}</em></li>`).join("");
  }

  // ---- forge
  const chosen = (n) => document.querySelector(`input[name=${n}]:checked`).value;
  function helpLine() {
    const t = D.TEMPERS[chosen("fTemper")];
    $("fHelp").textContent = `${D.STYLES[chosen("fStyle")].help} ${t.name} puts ${t.pct}% of the account on each trade at ${t.leverage}x, with a ${t.slPct}% stop.`;
  }
  async function build() {
    const symbol = $("fMarket").value, style = chosen("fStyle"), temper = chosen("fTemper"), btn = $("fGo"), note = (t) => { $("fNote").textContent = t; };
    btn.disabled = true; $("fOut").innerHTML = "";
    try {
      let bars = [], end;
      for (let i = 0; i < 3; i++) { note(`Reading ${D.nameOf(symbol)} prices (${i + 1} of 3)…`); const got = await candles(symbol, "1h", 500, end); if (!got.length) break; bars = got.concat(bars); end = got[0].t; if (got.length < 500) break; }
      const seen = new Set(), now = Date.now(); bars = bars.filter((b) => b.t + HOUR <= now && !seen.has(b.t) && seen.add(b.t)).sort((a, b) => a.t - b.t);
      if (bars.length < 600) throw new Error(`Vembit has only ${bars.length} hours of ${D.nameOf(symbol)} prices. Pick another market.`);
      note("Tuning three bots…"); await new Promise((r) => setTimeout(r, 40));
      const f = D.forge(bars, style, temper);
      showForge(f, symbol, temper, false);
      const top = f.bots[0];
      if (top.verdict !== "bin") {
        note(`Asking Vembit to test ${top.name} over 90 days…`);
        try {
          const p = await api.call("backtest_bot", { templateId: top.id, symbol, timeframe: "1h", days: 90, params: top.params, risk: D.botRisk(temper, D.START) });
          if (!p || !p.stats) throw new Error("no stats");
          f.bots[0] = D.secondOpinion(top, p.stats); f.bots[0].checked = true;
        } catch (e) { f.bots[0] = Object.assign({}, top, { verdict: "tweak", why: ["Vembit couldn't run its own test, so don't build this yet."].concat(top.why) }); }
      }
      const b = f.bots[0]; showForge(f, symbol, temper, true);
      note(b.verdict === "make" ? `${b.name} is worth making. Put it on paper first.` : b.verdict === "tweak" ? `${b.name} came closest, but isn't ready. Try another style or temperament.` : "None of these three is worth making. Binning them is the right call.");
    } catch (e) { note(e.code ? api.explain(e) : e.message); }
    btn.disabled = false;
  }
  function showForge(f, symbol, temper, final) {
    const W = Math.max(280, $("fOut").clientWidth || 600), H = 190, all = f.bots.flatMap((b) => b.path).concat(1000), lo = Math.min(...all), hi = Math.max(...all), y = (v) => 10 + (1 - (v - lo) / (hi - lo || 1)) * (H - 20);
    const day = (t) => new Date(t).toLocaleDateString([], { month: "short", day: "numeric" });
    const key = (b) => "abc"[f.bots.map((x) => x.id).sort().indexOf(b.id)];
    $("fOut").innerHTML = `<svg class="frace ${final ? "still" : ""}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Balance of each bot on unseen prices"><line x1="0" x2="${W}" y1="${y(1000)}" y2="${y(1000)}"/>${f.bots.map((b) => `<path pathLength="1" class="bot-${key(b)}" d="${b.path.map((v, i) => `${i ? "L" : "M"}${(i / (b.path.length - 1) * W).toFixed(1)},${y(v).toFixed(1)}`).join("")}"/>`).join("")}</svg>
      <p class="mute">Each bot starts with $1,000 of pretend money on ${esc(D.nameOf(symbol))} prices it wasn't tuned on, ${day(f.from)} to ${day(f.to)}.</p>
      <div class="fbots">${f.bots.map((b, i) => `<article class="v-${b.verdict}"><header><h4><i class="bot-${key(b)}"></i>${esc(b.name)}</h4><em class="tag ${b.verdict === "make" ? "good" : b.verdict === "bin" ? "bad" : ""}">${!final && !i && b.verdict !== "bin" ? "Checking…" : VERDICT[b.verdict]}</em></header>
        <p class="res"><b class="${b.test.returnPct >= 0 ? "long" : "short"}">${perc(b.test.returnPct)}</b> <span>${b.test.trades} trades, worst drop ${b.test.maxDrawdownPct.toFixed(1)}%</span></p>
        ${b.vembit ? `<p>Vembit's 90 days: <b class="${b.vembit.returnPct >= 0 ? "long" : "short"}">${perc(b.vembit.returnPct)}</b>, worst drop ${Number(b.vembit.maxDrawdownPct).toFixed(1)}%</p>` : ""}
        <p>${b.why.map(esc).join(" ")}</p>${final ? b.verdict === "make" ? `<button data-make="${i}">Save as a stopped draft</button>` : b.verdict === "bin" ? `<button class="ghost" data-bin="${i}">Bin it</button>` : "" : ""}<div class="ask"></div></article>`).join("")}</div>`;
    const style = chosen("fStyle");
    for (const el of $("fOut").querySelectorAll("[data-bin]")) el.addEventListener("click", () => { const b = f.bots[+el.dataset.bin]; el.disabled = true; el.textContent = "Binned"; el.closest("article").classList.add("gone"); const had = D.binned(forged); log({ at: Date.now(), bot: b.id, symbol, style, verdict: b.verdict, action: "bin" }); toast(D.binned(forged) > had ? "Binned. +10 points" : "Binned."); drawScore(); });
    for (const el of $("fOut").querySelectorAll("[data-make]")) el.addEventListener("click", () => {
      const b = f.bots[+el.dataset.make], ask = el.parentElement.querySelector(".ask"), cash = api.equity(), risk = D.botRisk(temper, cash || 0), t = D.TEMPERS[temper];
      el.hidden = true;
      ask.innerHTML = `<div class="confirm"><p>Save <b>${esc(b.name)}</b> for ${esc(D.nameOf(symbol))} to your Vembit account? It uses ${t.pct}% per trade at ${t.leverage}x, a ${t.slPct}% stop and a ${money(risk.dailyLossLimitUsd)} daily loss limit. It stays <b>stopped</b> until you start it on Vembit. Start it on paper.</p><div class="row"><button data-y>Save draft</button><button class="ghost" data-n>Cancel</button></div></div>`;
      ask.querySelector("[data-n]").addEventListener("click", () => { ask.innerHTML = ""; el.hidden = false; });
      ask.querySelector("[data-y]").addEventListener("click", async (e) => {
        e.target.disabled = true;
        try {
          await api.call("create_bot_draft", { name: `Forge · ${b.name} · ${symbol} 1h`.slice(0, 60), templateId: b.id, symbol, timeframe: "1h", params: b.params, risk });
          ask.innerHTML = `<p class="long">Saved as a stopped draft. Open <a href="https://vembit.com/bots" target="_blank" rel="noopener">vembit.com/bots</a> and start it on paper.</p>`;
          log({ at: Date.now(), bot: b.id, symbol, style, verdict: b.verdict, action: "make" });
        } catch (x) { ask.innerHTML = `<p class="warn">${esc(api.explain(x))} Check vembit.com/bots before saving again, in case it went through.</p>`; }
      });
    });
  }

  function draw() { drawDeck(); drawOpen(); drawScore(); tell(); }
  function wire() {
    $("fMarket").innerHTML = D.MARKETS.map((m) => `<option value="${m.symbol}">${esc(m.name)}</option>`).join("");
    $("fMarket").value = "XAUUSD";
    for (const el of document.querySelectorAll("input[name=fStyle],input[name=fTemper]")) el.addEventListener("change", helpLine);
    for (const el of document.querySelectorAll("input[name=pRisk]")) el.addEventListener("change", () => { if (queue[0] && $("pMoney")) $("pMoney").innerHTML = moneyLine(queue[0]); });
    $("pDeal").addEventListener("click", () => { deal().then(refresh); });
    $("fGo").addEventListener("click", build);
    new ResizeObserver(() => drawScore()).observe($("pRace"));
    helpLine(); draw();
    setInterval(() => { if (showing && !document.hidden) refresh(); }, 60000);
    document.addEventListener("visibilitychange", () => { if (showing && !document.hidden) wake(); });
  }
  function wake() { if (!api || busy) return; if (Date.now() - dealtAt > HOUR) deal().then(refresh); else refresh(); }
  // What the City tab needs. It uses the same cards, plays and rules as this tab.
  function state() { return { ready, busy, plays, cards, books, crew, study, score: D.score(plays, forged), status: $("pStatus").textContent, dealtAt }; }
  function spot(symbol) { const c = cards.find((x) => x.symbol === symbol) || null; return { card: c, open: plays.find((p) => p.symbol === symbol && D.isOpen(p)) || null, ready: !!c && ready && !busy && D.canDeal(symbol, plays, Date.now()), money: c ? moneyLine(c) : "" }; }
  async function seat(id, out) { // the owner's own promotion
    const name = (x) => Desk.AGENTS[x].name, now = Date.now();
    const next = Object.assign({}, crew, { active: crew.active.filter((x) => x !== out).concat(id), chief: crew.chief === out ? null : crew.chief, log: [{ at: now, id, dir: "up", text: `You put ${name(id)} on the desk.` }, { at: now, id: out, dir: "down", text: `You benched ${name(out)}.` }].concat(crew.log || []).slice(0, 30) });
    await saveCrew(next); cards = cards.map((c) => (books[c.symbol] ? D.makeCard(c.symbol, books[c.symbol], crew) || c : c));
    if (study) study = L.study(crew, books, now); draw();
  }
  const Play = { state, spot, seat, toast, spark, candles, choose(symbol, side, seen) { const c = cards.find((x) => x.symbol === symbol); return c ? choose(c, side, seen) : null; }, onChange(f) { tell = f; }, wire, openStore, setRuns, start(a) { api = a; if (showing) wake(); }, offline(t) { say(t); }, show(on) { showing = on; if (on) wake(); } };
  root.Play = Play;
})(self);
