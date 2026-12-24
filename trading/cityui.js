/* The City tab: what a tap opens, the builder, races, the leaderboard and the School. Drawing is in city.js, rules in town.js and learn.js. */
(function (root) {
  "use strict";
  const $ = (id) => document.getElementById(id), T = root.Town, L = root.Learn, D = root.Deck, HOUR = 36e5;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const money = (x, sign, d = 2) => (x < 0 ? "-$" : sign && x > 0 ? "+$" : "$") + Math.abs(x).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
  const perc = (x, d = 1) => (x > 0 ? "+" : "") + Number(x).toFixed(d) + "%", tone = (x) => (x > 0 ? "long" : x < 0 ? "short" : "");
  const price = (x) => Number(x).toLocaleString(undefined, x >= 1000 ? { maximumFractionDigits: 0 } : x >= 10 ? { maximumFractionDigits: 2 } : { maximumFractionDigits: 4 });
  const cap = (s) => s[0].toUpperCase() + s.slice(1), agent = (id) => (Desk.AGENTS[id] ? Desk.AGENTS[id].name : id), nameOf = (s) => D.nameOf(s) || s;
  const when = (t) => new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const COLORS = { "trend-ema": "#3b7dd8", supertrend: "#d8573b", "macd-momentum": "#7b52c7", "zscore-revert": "#22907f", "rsi-reversal": "#c98a1b", "bollinger-revert": "#b8457f", "atr-breakout": "#5a7d2a", "keltner-breakout": "#87604a", breakout: "#4b5f9e", "psar-trend": "#c24545", "adx-trend": "#2f8fb0", "triple-ema": "#8a7a28" };

  let api = null, store = null, bots = null, botsAt = 0, botErr = "", items = [], points = 0, itemsReady = false, saved = false, started = false, starting = null, shown = false, seen = false, placing = null, sheet = null, sheetBack = null, saveT, reviews = {}, old = null, oldRanks = null, ranksRead = false, pick = null, racing = false, drawn = {}, drawnItems = null;
  const st = () => root.Play.state(), toast = (t) => root.Play.toast(t);
  const status = (b) => ({ paper: "On paper", live: "Real money", running: b.mode === "live" ? "Real money" : "On paper", paused: "Paused", draft: "Stopped draft", stopped: "Stopped" })[b.status] || cap(String(b.status || "unknown"));
  const botName = (b) => (/^Factory · /.test(b.name) ? `Factory ${agent(b.templateId)}` : b.name);

  // ---------------------------------------------------------------- storage: the city and the bots' last ranks, one document each
  function openStore(db) {
    if (!db) { itemsReady = true; $("cSave").textContent = "This view can't save, so anything you build here won't be kept."; return; }
    store = db;
    db.doc("settings/city").onSnapshot((d) => { if (!d.exists && d.metadata && d.metadata.fromCache) return; saved = itemsReady = true; if (saveT || (placing && placing.moving)) return; items = T.clean(d.exists ? d.data().items : []); sync(); }, () => { itemsReady = true; $("cSave").textContent = "Your saved city can't be read right now, so changes won't be kept. Reload to try again."; });
    db.doc("settings/ranks").onSnapshot((d) => { if (!d.exists && d.metadata && d.metadata.fromCache) return; if (!ranksRead) { oldRanks = d.exists ? d.data() : { ranks: {}, log: [] }; ranksRead = true; rankBots(); } }, () => { /* no rank history */ });
  }
  function keep() { if (!store || !saved) return; clearTimeout(saveT); saveT = setTimeout(async () => { const now = items; try { await store.doc("settings/city").set({ items: now, at: Date.now() }); $("cSave").textContent = ""; } catch (e) { $("cSave").textContent = "Your last change to the city couldn't be saved. Make another change to try again."; } saveT = 0; }, 700); }
  function rankBots() {
    if (!ranksRead || !bots) return;
    const m = L.rankMoves(bots.map((b) => Object.assign({}, b, { name: botName(b) })), oldRanks.ranks || {}, Date.now()), next = { ranks: m.ranks, log: m.moves.concat(oldRanks.log || []).slice(0, 20) };
    const same = JSON.stringify(next.ranks) === JSON.stringify(oldRanks.ranks); oldRanks = next; if (same) return;
    for (const x of m.moves) { toast(x.text); if (started) City.cheer("b:" + x.id, x.dir === "up"); }
    if (store) store.doc("settings/ranks").set(next).catch(() => { /* next visit tries again */ });
  }

  // ---------------------------------------------------------------- bots from Vembit
  function setBots(list) {
    if (list) {
      if (bots) for (const b of list) { const o = bots.find((x) => x.id === b.id), a = o && o.live, c = b.live; if (a && c && c.trades > a.trades) { const made = c.realised - a.realised; toast(`${botName(b)} closed a trade: ${money(made, true)}.`); if (started) City.cheer("b:" + b.id, made > 0); } }
      bots = list; botsAt = Date.now(); botErr = ""; rankBots();
    }
    sync();
  }
  async function readBots() { if (!api || Date.now() - botsAt < 60000) return; botsAt = Date.now(); try { const r = await api.call("list_bots", {}); setBots((r && r.bots) || []); } catch (e) { botErr = api.explain(e); sync(); } }

  // ---------------------------------------------------------------- the people in town
  function crowd() {
    const s = st(), out = L.POOL.map((id) => { const on = s.crew.active.includes(id); return { id: "a:" + id, name: agent(id), kind: "agent", color: COLORS[id] || "#777", hat: s.crew.chief === id ? "chief" : on ? "" : "bench", post: on ? "hall" : "school" }; });
    for (const b of bots || []) out.push({ id: "b:" + b.id, name: botName(b), kind: "bot", color: COLORS[b.templateId] || "#777", hat: "", post: T.post(b) });
    return out;
  }
  function sync() {
    const s = st(); points = s.score.xp; $("cCoins").textContent = T.coins(points, items);
    if (started) {
      if (drawnItems !== items) City.setItems(drawnItems = items); City.setPeople(crowd());
      City.setMarkets(T.MARKETS.map((m) => { const c = s.cards.find((x) => x && x.symbol === m.id); return { id: m.id, floors: T.floors(m.id, s.plays), day: c ? c.day : NaN, open: s.dealtAt ? !!c : undefined }; }));
    }
    boards(); if (sheet && sheet.live && !$("cSheet").contains(document.activeElement && document.activeElement.closest("details,.ask"))) paint();
  }

  // ---------------------------------------------------------------- sheets
  function open(make, o = {}) { if (!sheet) sheetBack = document.activeElement; sheet = Object.assign({ make }, o); stopPlacing(); paint(); $("cSheet").scrollTop = 0; const h = $("cSheet").querySelector("h3"); if (h) h.focus({ preventScroll: true }); }
  function paint() { const el = $("cSheet"), had = el.contains(document.activeElement), was = el.querySelector("details[open]"); const out = sheet.make(); el.innerHTML = `<div class="shead"><h3 tabindex="-1">${esc(out.title)}</h3><button class="ghost x" data-x aria-label="Close">✕</button></div>${out.html}`; el.hidden = false; if (was && el.querySelector("details")) el.querySelector("details").open = true; el.querySelector("[data-x]").addEventListener("click", close); if (had) el.querySelector("h3").focus({ preventScroll: true }); for (const b of el.querySelectorAll("[data-do]")) b.addEventListener("click", () => out.on[b.dataset.do](b.dataset.v, b)); }
  function close() { $("cSheet").hidden = true; sheet = null; if (sheetBack && sheetBack.isConnected) sheetBack.focus({ preventScroll: true }); }
  const btn = (act, text, v = "", kind = "") => `<button ${kind ? `class="${kind}"` : ""} data-do="${act}" data-v="${esc(v)}">${text}</button>`;
  const tabTo = (h) => { location.hash = h; };

  function marketSheet(symbol) {
    let read = false, note = "", working = false;
    open(() => {
      const s = root.Play.spot(symbol), c = s.card, all = st(), w = D.word, act = async (v) => { if (working) return; const d = $("cSheet").querySelector("details"); read = read || !!(d && d.open); working = true; paint(); const p = await root.Play.choose(symbol, +v, read); working = false; if (p && p.id) note = p.side ? `You're ${w(p.side)} from ${price(p.entry)} in play money.` : "You're staying out of this one."; if (sheet) paint(); };
      const p = s.open, mine = p && !p.you; let html;
      if (!c) html = `<p>${all.busy ? "Reading live prices…" : all.dealtAt ? "This market is closed or has no fresh prices, so there's no card for it." : esc(all.status)}</p>`;
      else html = `<p class="res"><b>${price(c.price)}</b> <span class="${tone(c.day)}">${perc(c.day)} today</span></p><div class="pcard ${c.call === 1 ? "long" : c.call === -1 ? "short" : "flat"} mini">${root.Play.spark(c)}</div>
        <p>The desk says <b class="${c.call === 1 ? "long" : c.call === -1 ? "short" : ""}">${c.call ? w(c.call) : "stand aside"}</b>.</p>
        ${note ? `<p><b>${esc(note)}</b></p>` : ""}
        ${p && !note ? `<p>${mine ? `You're ${w(p.side)} from ${price(p.entry)} in play money.` : `You're out. The desk's ${w(p.call)} is still running.`} See it on the Play tab.</p>` : ""}
        ${s.ready && !note ? `<details><summary>Why, and why not</summary><ul>${c.pro.concat(c.con).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></details><p class="mute">${s.money}</p><div class="acts">${c.call ? btn("act", "Pass", 0, "ghost") + btn("act", `Flip to ${w(-c.call)}`, -c.call, "ghost") + btn("act", "Take it", c.call) : btn("act", "Sit out", 0) + btn("act", "Long", 1, "ghost") + btn("act", "Short", -1, "ghost")}</div><p class="note">Play money only. No real order is placed.</p>` : !p && !note && !all.busy ? `<p>You've played this market. It can come back 4 hours after your last card.</p>` : ""}`;
      return { title: nameOf(symbol), html: `<fieldset class="bare" ${working ? "disabled" : ""}>${html}</fieldset>`, on: { act } };
    }, { live: true });
  }

  const tradeRow = (r) => `<li><div class="ohead"><b class="${r.won ? "long" : "short"}">${esc(r.title)}</b><span class="mute">${esc(r.who ? r.who + ", " : "")}${when(r.t)}</span></div><p>${esc(cap(D.word(r.side)))}. ${esc(r.what)}</p><p class="mute">Next time: ${esc(r.next)}</p></li>`;
  async function reviewBot(b) { // its last five trades, against the prices around them
    const got = await api.call("get_bot", { id: b.id }), trades = L.botTrades(got).slice(0, 5), step = { "5m": 3e5, "15m": 9e5, "30m": 18e5, "1h": HOUR, "2h": 2 * HOUR, "4h": 4 * HOUR }[b.timeframe] || HOUR, out = [];
    for (const t of trades) { let bars = []; if (t.leverage <= 20 && t.why !== "liquidated") bars = await root.Play.candles(b.slug, b.timeframe, 500, t.closeT + 26 * step); const r = L.review(t, bars.filter((x) => x.t + step <= Date.now())); if (r) out.push(Object.assign(r, { who: money(t.pnl, true) })); }
    return { list: out, total: trades.length };
  }
  function botSheet(id) {
    let tune = null, note = "", ask = false;
    const load = async () => { if (reviews[id] || !api) return; reviews[id] = { busy: true }; try { reviews[id] = await reviewBot(bots.find((x) => x.id === id)); } catch (e) { reviews[id] = { error: api.explain(e) }; } if (sheet && sheet.id === id) paint(); };
    const on = {
      tune: async (v, el) => {
        const b = bots.find((x) => x.id === id); el.disabled = true; el.textContent = "Testing settings…";
        try {
          let bars = [], end; for (let i = 0; i < 3; i++) { const got = await root.Play.candles(b.slug, b.timeframe, 500, end); if (!got.length) break; bars = got.concat(bars); end = got[0].t; if (got.length < 500) break; }
          const have = new Set(); bars = bars.filter((x) => !have.has(x.t) && have.add(x.t)).slice(0, -1); await new Promise((r) => setTimeout(r, 30));
          tune = L.tuneUp(b, bars); note = tune ? "" : "There aren't enough past prices to test this bot.";
        } catch (e) { note = e.code ? api.explain(e) : e.message; } if (sheet && sheet.id === id) paint();
      },
      ask: () => { ask = true; paint(); }, no: () => { ask = false; paint(); },
      save: async (v, el) => { const b = bots.find((x) => x.id === id); el.disabled = true; try { const r = b.risk; await api.call("create_bot_draft", { name: `Tuned · ${botName(b)}`.slice(0, 60), templateId: b.templateId, symbol: b.slug, timeframe: b.timeframe, params: tune.params, risk: { mode: "percent", amount: Math.min(30, r.amount), leverage: tune.leverage, tpPct: r.tpPct || 0, slPct: tune.slPct, maxOpen: 1, side: r.side || "both", dailyLossLimitUsd: Math.min(80, r.dailyLossLimitUsd || 80), maxTradesPerDay: Math.min(20, r.maxTradesPerDay || 6) } }); note = "Saved as a stopped draft. The original bot wasn't changed. Start the new one on paper at vembit.com/bots."; botsAt = 0; readBots(); } catch (e) { note = api.explain(e) + " Check vembit.com/bots before saving again, in case it went through."; } ask = false; tune = null; if (sheet && sheet.id === id) paint(); },
    };
    open(() => {
      const b = (bots || []).find((x) => x.id === id), k = L.botRank(b), l = b.live || {}, r = reviews[id], doing = l.openCount ? "It's in a trade now." : b.status === "paused" ? "It's resting on the plaza. You paused it." : /paper|live|running/.test(b.status) ? `It's watching ${nameOf(b.slug)} for its next entry.` : "It's waiting by the Forge. It hasn't been started.";
      const html = `<p><em class="tag ${k.rank >= 3 ? "good" : k.rank < 2 ? "bad" : ""}">${k.title}</em> <span class="mute">${esc(k.why)}</span></p>
        <p>${esc(agent(b.templateId))} on ${esc(nameOf(b.slug))}, ${esc(b.timeframe)} candles, ${b.risk.leverage}x. ${esc(status(b))}.</p><p>${doing}</p>
        <div class="trio"><div><b class="${tone(l.realised)}">${money(l.realised || 0, true)}</b><span>${l.mode === "live" ? "real money" : "play money"}</span></div><div><b>${l.trades || 0}</b><span>finished trades</span></div><div><b>${l.trades ? Math.round(l.wins / l.trades * 100) + "%" : "–"}</b><span>won</span></div></div>
        <h4>What its trades taught</h4>${!r || r.busy ? `<p class="mute">Looking back at its trades…</p>` : r.error ? `<p class="warn">${esc(r.error)}</p>` : r.list.length ? `<ul class="plain">${r.list.map(tradeRow).join("")}</ul>` : `<p class="mute">${r.total ? "There aren't enough prices around its trades to judge them." : "It hasn't finished a trade yet, so there's nothing to learn from."}</p>`}
        ${note ? `<p><b>${esc(note)}</b></p>` : ""}${tune ? tuneText(tune, b) : Desk.AGENTS[b.templateId] && !note ? `<div class="row">${btn("tune", "Look for better settings", "", "ghost")}</div>` : ""}
        ${tune && tune.better ? ask ? `<div class="confirm ask"><p>Save a tuned copy to your Vembit account? It stays <b>stopped</b> until you start it, and the original stays as it is.</p><div class="row">${btn("save", "Save draft")}${btn("no", "Cancel", "", "ghost")}</div></div>` : `<div class="row">${btn("ask", "Save as a stopped draft")}</div>` : ""}`;
      return { title: botName(b), html, on };
    }, { id }); load();
  }
  const tuneText = (t, b) => `<div class="box"><p>${t.better ? "<b>Better settings found.</b>" : t.same ? "<b>Its settings are already the best I tried.</b>" : "<b>No better settings found.</b> The best change on older prices didn't hold up on newer ones."}</p><p class="mute">On ${when(t.from)} to ${when(t.to)}, prices the change wasn't picked on: now ${perc(t.now.returnPct)}, changed ${perc(t.then.returnPct)}.${b.risk.leverage > 10 ? " Tested at 10x, because nothing above that is worth tuning." : ""}</p>${t.better ? `<p class="mute">New settings: ${Object.entries(t.params).map(([k, v]) => `${esc(k)} ${esc(v)}`).join(", ")}, stop ${t.slPct}%, ${t.leverage}x. Past prices don't promise future ones.</p>` : ""}</div>`;

  function agentSheet(id) {
    let choosing = false; const on = { pick: () => { choosing = true; paint(); }, no: () => { choosing = false; paint(); }, swap: async (v) => { choosing = false; await root.Play.seat(...(st().crew.active.includes(id) ? [v, id] : [id, v])); toast("Desk changed. Today's cards were redrawn."); City.cheer && started && City.cheer("a:" + (st().crew.active.includes(id) ? id : v), true); if (sheet) paint(); }, race: () => arenaSheet() };
    open(() => {
      const s = st(), row = s.study && s.study.table.find((x) => x.id === id), on2 = s.crew.active.includes(id), place = s.study ? s.study.table.findIndex((x) => x.id === id) + 1 : 0, log = (s.crew.log || []).filter((x) => x.id === id).slice(0, 3);
      const others = L.POOL.filter((x) => s.crew.active.includes(x) !== on2);
      const html = `<p><em class="tag ${on2 ? "good" : ""}">${s.crew.chief === id ? "Chief" : on2 ? "On the desk" : "On the bench"}</em> <span class="mute">${s.crew.chief === id ? "Its vote counts twice." : on2 ? "It has a vote on every card." : "It's studying at the School until it earns a seat."}</span></p><p>${esc(ABOUT[id] || "")}</p>
        ${row ? `<div class="trio"><div><b>${place}</b><span>of ${s.study.table.length}</span></div><div><b class="${tone(row.r)}">${L.money(row.r)}</b><span>practice result</span></div><div><b>${row.trades ? Math.round(row.wins / row.trades * 100) + "%" : "–"}</b><span>of ${row.trades} won</span></div></div>` : `<p class="mute">Its results appear once live prices are in.</p>`}
        ${log.length ? `<ul class="plain">${log.map((x) => `<li>${esc(x.text)} <span class="mute">${when(x.at)}</span></li>`).join("")}</ul>` : ""}
        ${choosing ? `<h4>${on2 ? "Who takes its seat?" : "Who gives up a seat?"}</h4><div class="picks">${others.map((x) => btn("swap", esc(agent(x)), x, "ghost")).join("")}</div><div class="row">${btn("no", "Cancel", "", "ghost")}</div>` : `<div class="row">${btn("pick", on2 ? "Bench it" : "Promote to the desk", "", on2 ? "ghost" : "")}${btn("race", "Race the desk", "", "ghost")}</div><p class="note">The School can still change this at its next daily review.</p>`}`;
      return { title: agent(id), html, on };
    }, { live: true, id });
  }
  const ABOUT = { "trend-ema": "Follows the trend when a fast average crosses a slow one.", supertrend: "Rides a move until price breaks its trailing line.", "macd-momentum": "Buys when momentum turns up and sells when it turns down.", "zscore-revert": "Bets that a stretched price snaps back to normal.", "rsi-reversal": "Buys after heavy selling and sells after heavy buying.", "bollinger-revert": "Trades back inside when price leaves its usual range.", "atr-breakout": "Jumps on unusually large moves.", "keltner-breakout": "Trades when price escapes its channel.", breakout: "Buys new highs and sells new lows.", "psar-trend": "Follows a trailing stop that flips with the trend.", "adx-trend": "Only trades when the trend is strong.", "triple-ema": "Waits for three averages to line up." };

  // ---------------------------------------------------------------- arena
  function arenaSheet() {
    const s = st(), have = Object.keys(s.books); let symbol = have.includes("BTCUSD") ? "BTCUSD" : have[0]; pick = null;
    open(() => ({ title: "Arena", html: have.length ? `<p>The five agents on the desk race over the last ${Math.round(s.books[symbol].length / 24)} days of prices. Making money moves them forward. Losing it sends them backwards.</p><label>Market<select id="rMarket">${have.map((x) => `<option value="${x}" ${x === symbol ? "selected" : ""}>${esc(nameOf(x))}</option>`).join("")}</select></label><h4>Who wins?</h4><div class="picks">${s.crew.active.map((id) => `<button class="ghost" aria-pressed="${pick === id}" data-do="pick" data-v="${id}"><i style="background:${COLORS[id]}"></i>${esc(agent(id))}</button>`).join("")}</div><div class="row">${btn("go", "Start the race")}</div>` : `<p>The race needs live prices. ${esc(s.status)}</p>`,
      on: { pick: (v) => { symbol = $("rMarket").value; pick = v; paint(); }, go: () => runRace($("rMarket").value) } }));
  }
  function runRace(symbol) {
    if (!started) return; const s = st(), r = T.race(s.books[symbol], s.crew.active); close(); racing = true; bars();
    const box = $("cRace"), guess = pick; box.hidden = false; let last = 0;
    const show = (now, k, end) => { if (!end && performance.now() - last < 120) return; last = performance.now(); box.innerHTML = `<b>${esc(nameOf(symbol))}, ${end ? "final result" : when(r.from + (r.to - r.from) * k).replace(/,? \d+:.*$/, "")}</b><ol>${Object.entries(now).sort((a, b) => b[1] - a[1]).map(([id, v]) => `<li><i style="background:${COLORS[id.slice(2)]}"></i><span>${esc(agent(id.slice(2)))}</span><b class="${tone(Math.round(v))}">${money(v, true, 0)}</b></li>`).join("")}</ol>${end ? `<p>${r.winner ? `${esc(agent(r.winner))} wins.${guess ? guess === r.winner ? " You called it." : " You backed " + esc(agent(guess)) + "." : ""}` : "It's a tie."}</p><div class="row"><button id="rDone">Back to town</button><button class="ghost" id="rAgain">Race again</button></div>` : ""}`; };
    let final = {}; City.startRace(Object.assign({}, r, { winner: r.winner && "a:" + r.winner, runners: r.runners.map((x) => Object.assign({}, x, { id: "a:" + x.id })) }), (now, k) => { final = now; if (k < 1) show(now, k); }, () => { show(final, 1, true); $("rDone").addEventListener("click", endRace); $("rAgain").addEventListener("click", () => { endRace(); arenaSheet(); }); });
  }
  function endRace() { racing = false; $("cRace").hidden = true; City.stopRace(); bars(); }

  // ---------------------------------------------------------------- building
  function yardSheet() {
    if (!itemsReady) return toast("Your city is still loading. Try again in a moment.");
    open(() => { const c = T.coins(points, items); return { title: "Builder's Yard", html: `<p>You have <b>${c} coins</b>. You start with ${T.GIFT}, and every point from the Play tab is another coin. Removing something gives its coins back.</p><div class="shop">${Object.entries(T.SHOP).map(([k, s]) => `<button class="ghost" data-do="buy" data-v="${k}" ${s.cost > c ? "disabled" : ""}><b>${s.name}</b><span>${s.cost} coins</span></button>`).join("")}</div>`, on: { buy: (k) => startPlacing(k) } }; });
  }
  function startPlacing(k, moving) {
    if (!started) return; close(); const [x, z] = moving ? [moving.x, moving.z] : City.spot(); let it = T.snapTo(k, x, z, moving ? moving.r : 0);
    if (!moving && T.blocked(items, it)) { let best = null; for (let a = 0; a < 360; a += 10) for (let r = 2; r < 60; r += 4) { const [dx, dz] = T.at(a, r), t = T.snapTo(k, x + dx, z + dz, 0); if ((!best || r < best.r) && !T.blocked(items, t)) best = { r, t }; } if (best) it = best.t; }
    placing = { it, moving }; if (moving) City.setItems(items.filter((o) => o !== moving)); if (City.mode() === "walk" && !moving) City.setMode("sky"); showGhost();
  }
  function showGhost() { const why = T.blocked(items, placing.it, placing.moving); City.setGhost(placing.it, !why); $("bWhat").textContent = why || `${T.SHOP[placing.it.k].name}. Tap the ground to move it.`; $("bOk").disabled = !!why; bars(); }
  function stopPlacing() { if (!placing) return; const m = placing.moving; placing = null; City.setGhost(null); if (m) City.setItems(drawnItems = items); bars(); }
  function placeIt() {
    const { it, moving } = placing; try { items = T.add(items, it, points, moving); } catch (e) { toast(e.message); return; }
    const again = !moving && T.SHOP[it.k].cost <= 10 && T.coins(points, items) >= T.SHOP[it.k].cost; stopPlacing(); keep(); sync();
    if (again) startPlacing(it.k); else toast(`${T.SHOP[it.k].name} ${moving ? "moved" : "built"}.`);
  }
  function itemSheet(o) { const s = T.SHOP[o.k]; open(() => ({ title: s.name, html: `<div class="row">${btn("move", "Move or turn")}${btn("gone", `Remove, get ${s.cost} coins back`, "", "ghost")}</div>`, on: { move: () => startPlacing(o.k, o), gone: () => { items = items.filter((x) => x !== o); close(); keep(); sync(); } } })); }

  // ---------------------------------------------------------------- places
  const jump = (id) => { const e = $(id); e.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };
  function visit(id) {
    if (T.MARKETS.some((m) => m.id === id)) return marketSheet(id);
    const s = st();
    ({ arena: arenaSheet, yard: yardSheet,
      hall: () => open(() => { const c = st().crew, log = (c.log || []).slice(0, 4); return { title: "Town Hall", html: `<p>${c.chief ? `<b>${esc(agent(c.chief))}</b> is Chief.` : "There's no Chief right now. It takes a clear lead over at least 10 practice trades."}</p>${log.length ? `<ul class="plain">${log.map((x) => `<li>${esc(x.text)}</li>`).join("")}</ul>` : `<p class="mute">No promotions or demotions yet.</p>`}<div class="row">${btn("go", "Open the leaderboard")}</div>`, on: { go: () => { full(false); close(); jump("cBoard"); } } }; }),
      school: () => open(() => { const k = st().study, n = k && k.school ? k.school.notes : []; return { title: "The School", html: `${n.length ? `<ul class="plain">${n.map((x) => `<li><b>${esc(x.title)}</b> <em class="tag ${x.on ? "good" : ""}">${x.on ? "Rule in use" : "Not used"}</em><p class="mute">${esc(x.why)}</p></li>`).join("")}</ul>` : "<p>Class starts once live prices are in.</p>"}<div class="row">${btn("go", "See every lesson")}</div>`, on: { go: () => { full(false); close(); jump("cSchool"); } } }; }),
      trophy: () => open(() => ({ title: "Trophy Hall", html: `<p>${s.score.badges.filter((b) => b.got).length} of ${s.score.badges.length} badges earned. You're a <b>${esc(s.score.title)}</b> with ${s.score.xp} points.</p><ul class="plain">${s.score.badges.map((b) => `<li><div class="ohead"><b>${esc(b.name)}</b><span>${b.got ? "Earned" : `${b.have} of ${b.need}`}</span></div><p class="mute">${esc(b.how)}</p></li>`).join("")}</ul>`, on: {} })),
      forge: () => open(() => ({ title: "Bot Forge", html: `<p>Pick a market, a style and a temperament. Three bots race on prices they haven't seen, and you get a verdict.</p><div class="row">${btn("go", "Open the Forge")}</div>`, on: { go: () => { full(false); close(); tabTo("play"); setTimeout(() => jump("fForge"), 60); } } })),
      cards: () => open(() => { const q = D.rank(s.cards.filter((c) => root.Play.spot(c.symbol).ready)), c = q[0]; return { title: "Card Room", html: `<p>${c ? `${q.length} market${q.length === 1 ? "" : "s"} left to decide. Next up: <b>${esc(c.name)}</b>.` : esc(s.busy ? "Reading live prices…" : s.cards.length ? "You've played every card for now." : s.status)}</p><div class="row">${c ? btn("walk", `Walk to ${esc(c.name)}`) : ""}${btn("go", "Open the deck", "", "ghost")}</div>`, on: { walk: () => { close(); travel(c.symbol); }, go: () => { full(false); close(); tabTo("play"); } } }; }),
      factory: () => open(() => ({ title: "Factory", html: `<p>The Factory tests bots every night and puts the best ones on paper trial.</p><div class="row">${btn("go", "Open the Factory")}</div>`, on: { go: () => { full(false); close(); tabTo("factory"); } } })) })[id]();
  }
  function travel(id) { const p = T.place(id); if (!p) return; if (!started) return visit(id); City.goTo(p.door[0], p.door[1], () => visit(id)); }
  function tap(h) {
    if (h.type === "ground") { if (placing) { placing.it = T.snapTo(placing.it.k, h.x, h.z, placing.it.r); return showGhost(); } if (sheet) return close(); if (City.mode() === "walk") City.goTo(...T.step(items, h.x, h.z)); return; }
    if (h.type === "person") return h.id[0] === "b" ? botSheet(h.id.slice(2)) : agentSheet(h.id.slice(2));
    if (h.type === "item") return itemSheet(h.item);
    if (City.mode() === "walk") { const p = T.place(h.id), [x, z] = City.where(); if (T.gap([x, z], p.door) > 4) return travel(h.id); } visit(h.id);
  }

  // ---------------------------------------------------------------- leaderboard and School, readable without the 3D view
  function boards() {
    const s = st(), k = s.study, set = (id, html) => { if (drawn[id] !== html) { $(id).innerHTML = drawn[id] = html; } };
    set("cAgents", k && k.table.length ? `<div class="scroll"><table><thead><tr><th>Agent</th><th>Seat</th><th>Result</th><th>Won</th></tr></thead><tbody>${k.table.map((x, i) => `<tr><td><button class="link" data-agent="${x.id}"><i style="background:${COLORS[x.id]}"></i>${i + 1}. ${esc(x.name)}</button></td><td>${s.crew.chief === x.id ? "<b>Chief</b>" : s.crew.active.includes(x.id) ? "Desk" : `<span class="mute">Bench</span>`}</td><td class="${tone(x.r)}">${L.money(x.r)}</td><td>${x.trades ? Math.round(x.wins / x.trades * 100) + "%" : "–"} <span class="mute">of ${x.trades}</span></td></tr>`).join("")}</tbody></table></div>` : `<p class="mute">${esc(s.busy ? "Reading live prices…" : s.status)}</p>`);
    const log = (s.crew.log || []).concat((oldRanks && oldRanks.log) || []).sort((a, b) => b.at - a.at).slice(0, 8);
    set("cMoves", log.map((x) => `<li><span class="${x.dir === "up" || x.dir === "rule" ? "long" : "short"}">${x.dir === "up" ? "▲" : x.dir === "down" ? "▼" : x.dir === "rule" ? "+" : "–"}</span> ${esc(x.text)} <span class="mute">${when(x.at)}</span></li>`).join("") || `<li class="mute">No moves yet. The first review runs when live prices are in.</li>`);
    set("cBots", bots ? bots.length ? `<div class="scroll"><table><thead><tr><th>Bot</th><th>Rank</th><th>Made</th><th>Trades</th></tr></thead><tbody>${L.board(bots).map((x) => `<tr><td><button class="link" data-bot="${esc(x.bot.id)}"><i style="background:${COLORS[x.bot.templateId] || "#777"}"></i>${esc(botName(x.bot))}</button><small class="mute">${esc(nameOf(x.bot.slug))}, ${esc(status(x.bot).toLowerCase())}</small></td><td>${x.rank.title}</td><td class="${tone(x.made)}">${money(x.made, true)}<small class="mute">${(x.bot.live || {}).mode === "live" ? "real" : "play"}</small></td><td>${(x.bot.live || {}).trades || 0}</td></tr>`).join("")}</tbody></table></div>` : `<p class="mute">You have no bots yet. Make one in the Forge.</p>` : `<p class="mute">${esc(botErr || "Reading your bots from Vembit…")}</p>`);
    if (k && k.school) {
      const mine = s.plays.filter((p) => p.side && p.you && s.books[p.symbol]).map((p) => { const r = L.review({ side: p.side, entry: p.entry, exit: p.you.exit, openT: p.openedAt, closeT: p.you.t, won: p.you.pnl > 0, why: p.you.why === "stop" ? "stop" : p.you.why === "target" ? "target" : "time", leverage: 1 }, s.books[p.symbol]); return r && Object.assign(r, { symbol: p.symbol, who: "You, " + nameOf(p.symbol) }); }).filter(Boolean);
      const sc = k.school, bad = sc.reviews.filter((r) => !r.won), top = Object.entries(bad.reduce((o, r) => (o[r.title] = (o[r.title] || 0) + 1, o), {})).sort((a, b) => b[1] - a[1])[0];
      set("cLessons", `<p>The desk took <b>${sc.trades}</b> practice trades over the last few weeks and ${sc.r < 0 ? "lost" : "made"} <b class="${tone(sc.r)}">${L.money(Math.abs(sc.r))}</b>, risking $10 on each.${top ? ` The most common reason for a loss: <b>${esc(top[0].toLowerCase())}</b> (${top[1]} of ${bad.length}).` : ""}</p>
        <div class="fbots">${sc.notes.map((x) => `<article><header><h4>${esc(x.title)}</h4><em class="tag ${x.on ? "good" : ""}">${x.on ? "Rule in use" : "Not used"}</em></header><p>${esc(x.text)}.</p><p class="mute">${esc(x.why)}</p></article>`).join("")}</div>
        ${mine.length ? `<h3>Your own plays</h3><ul class="plain">${mine.sort((a, b) => b.t - a.t).slice(0, 5).map(tradeRow).join("")}</ul>` : ""}
        <details><summary>The desk's last 8 practice trades</summary><ul class="plain">${sc.reviews.slice(0, 8).map((r) => tradeRow(Object.assign({ who: nameOf(r.symbol) }, r))).join("")}</ul></details>`);
    } else set("cLessons", `<p class="mute">Class starts once live prices are in.</p>`);
  }
  async function lookBack() {
    const b = $("cOldGo"); if (!api) return; b.disabled = true; $("cOld").innerHTML = `<p class="mute">Reading your closed trades…</p>`;
    try {
      let list = [], before; for (let i = 0; i < 3; i++) { const r = await api.call("get_history", Object.assign({ limit: 200 }, before ? { before } : {})), got = (r && r.trades) || []; list = list.concat(got); before = r && r.nextBefore; if (!before || got.length < 200) break; }
      const g = L.ownTrades(list), worst = g.slice().sort((x, y) => x.pnl - y.pnl)[0], best = g.slice().sort((x, y) => y.pnl - x.pnl)[0], total = list.reduce((s, x) => s + (+x.pnl || 0), 0);
      $("cOld").innerHTML = !list.length ? "<p>Vembit shows no closed trades.</p>" : `<p>Your last ${list.length} closed trades ${total < 0 ? "lost" : "made"} <b class="${tone(total)}">${money(Math.abs(total))}</b> in all. ${worst.pnl < 0 ? `Most of the damage came from trades at <b>${esc(worst.name.toLowerCase())}</b>: ${money(worst.pnl)} over ${worst.trades}, with ${worst.wiped} liquidated.` : `Your best group was <b>${esc(best.name.toLowerCase())}</b>.`}</p>
        <div class="scroll"><table><thead><tr><th>Leverage</th><th>Result</th><th>Won</th><th>Liquidated</th></tr></thead><tbody>${g.map((x) => `<tr><td>${x.name}</td><td class="${tone(x.pnl)}">${money(x.pnl, true)}</td><td>${Math.round(x.wins / x.trades * 100)}% <span class="mute">of ${x.trades}</span></td><td>${x.wiped}</td></tr>`).join("")}</tbody></table></div>`;
    } catch (e) { $("cOld").innerHTML = `<p class="warn">${esc(api.explain(e))}</p>`; }
    b.disabled = false; b.textContent = "Read them again";
  }

  // ---------------------------------------------------------------- controls
  function bars() { const m = started ? City.mode() : "walk"; $("cBuildBar").hidden = !placing; $("cMain").hidden = !!placing || racing; $("cStick").hidden = m !== "walk" || !!placing || racing; $("cView").textContent = m === "sky" ? "Walk" : "Map"; $("cNight").textContent = started && City.isDark() ? "Day" : "Night"; }
  function full(on) { $("cStage").classList.toggle("full", on); document.documentElement.classList.toggle("lock", on); $("cFull").textContent = on ? "Exit full screen" : "Full screen"; $("cFull").setAttribute("aria-pressed", on); }
  function stickWire() { const el = $("cStick"), k = el.firstElementChild; let id = null; const mv = (e) => { const b = el.getBoundingClientRect(), r = b.width / 2; let x = (e.clientX - b.left - r) / r, y = (e.clientY - b.top - r) / r; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } City.stick.x = x; City.stick.y = y; k.style.transform = `translate(${x * 34}px,${y * 34}px)`; }, end = (e) => { if (e.pointerId !== id) return; id = null; City.stick.x = City.stick.y = 0; k.style.transform = ""; };
    el.addEventListener("pointerdown", (e) => { id = e.pointerId; try { el.setPointerCapture(id); } catch (x) { /* fine */ } mv(e); e.preventDefault(); }); el.addEventListener("pointermove", (e) => { if (e.pointerId === id) mv(e); }); el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end); }
  function wire() {
    $("cGo").innerHTML = `<option value="">Go to…</option><optgroup label="Places">${T.CIVIC.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</optgroup><optgroup label="Markets">${T.MARKETS.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</optgroup>`;
    $("cGo").addEventListener("change", (e) => { const v = e.target.value; e.target.value = ""; if (v) { if (sheet) close(); travel(v); } });
    $("cView").addEventListener("click", () => { City.setMode(City.mode() === "sky" ? "walk" : "sky"); bars(); }); $("cFull").addEventListener("click", () => full(!$("cStage").classList.contains("full")));
    $("cBuild").addEventListener("click", yardSheet); $("cNight").addEventListener("click", () => { City.night(City.isDark() ? "day" : "night"); bars(); });
    $("bTurn").addEventListener("click", () => { placing.it = T.snapTo(placing.it.k, placing.it.x, placing.it.z, (placing.it.r + 1) % 4); showGhost(); }); $("bOk").addEventListener("click", placeIt); $("bNo").addEventListener("click", stopPlacing); $("cOldGo").addEventListener("click", lookBack);
    document.addEventListener("keydown", (e) => { if (e.key !== "Escape" || !shown) return; if (sheet) close(); else if (placing) stopPlacing(); else full(false); });
    $("view-city").addEventListener("click", (e) => { const a = e.target.closest("[data-agent]"), b = e.target.closest("[data-bot]"); if (!a && !b) return; jump("cStage"); if (a) agentSheet(a.dataset.agent); else botSheet(b.dataset.bot); });
    addEventListener("play-finished", (e) => { if (started) City.cheer("a:" + (st().crew.chief || st().crew.active[0]), e.detail.pnl > 0); });
    new IntersectionObserver((x) => { seen = x[0].isIntersecting; go(); }).observe($("cStage")); document.addEventListener("visibilitychange", go); stickWire(); bars();
    setInterval(() => { if (shown && !document.hidden) readBots(); }, 120000); root.Play.onChange(sync);
  }
  const go = () => { if (started) City.run(shown && seen && !document.hidden); };
  async function begin() {
    if (started || starting) return starting;
    starting = (async () => {
      try {
        await City.load(); await new Promise((r) => requestAnimationFrame(r));
        City.init({ stage: $("cStage"), canvas: $("cCanvas"), labels: $("cLabels"), tap, placing: () => !!placing, lost: () => { $("cWait").textContent = "The 3D view stopped. Reload the page to bring it back. Everything below still works."; $("cWait").hidden = false; started = false; bars(); },
          tag: (p) => { if (p.type !== "market") return p.name; const c = st().cards.find((x) => x && x.symbol === p.id); return c ? `${p.name} ${perc(c.day)}` : p.name; } });
        started = true; $("cWait").hidden = true; sync(); bars(); go();
      } catch (e) { $("cWait").textContent = /couldn't load/.test(e.message) ? e.message : "This device can't show the 3D city. Everything below still works."; $("cMain").hidden = true; $("cStick").hidden = true; }
    })(); return starting;
  }
  root.CityUI = { wire, openStore, setBots, start(a) { api = a; if (shown) readBots(); }, offline(t) { botErr = t; boards(); }, show(on) { shown = on; if (on) { begin(); sync(); if (api) readBots(); } else full(false); go(); } };
})(self);
