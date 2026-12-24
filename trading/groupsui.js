/*
 * The Groups tab. cards() and editor() are pure (state in, HTML text out, everything outside goes through esc);
 * the rest wires them to the page. It saves settings/groups and reads what the hourly watch did with them.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const Desk = inNode ? require("./desk.js") : root.Desk;
  const G = inNode ? require("./groups.js") : root.Groups;
  const V = inNode ? require("./factory-view.js") : root.FactoryView;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const pct = (x) => (x > 0 ? "+" : "") + (Math.round((x || 0) * 10) / 10 || 0).toFixed(1) + "%";
  const tone = (x) => (x > 0.04 ? "long" : x < -0.04 ? "short" : "flat");
  const many = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
  const and = (l) => (l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " and " + l[l.length - 1]);
  const short = (l, n = 3) => (l.length > n + 1 ? l.slice(0, n).join(", ") + ` and ${l.length - n} more` : and(l));
  const btn = (act, text, kind = "ghost", id = "") => `<button type="button" class="${kind}" data-g="${act}"${id !== "" ? ` data-id="${esc(id)}"` : ""}>${esc(text)}</button>`;

  // ---------------------------------------------------------------- the list
  const size = (f) => G.FRAMES[f][0].replace(/ (\w+?)s?$/, "-$1").replace("-min", "-minute");
  const job = (g) => `${short(g.markets.map((m) => G.MARKETS[m]))}, on ${and(g.frames.map(size))} candles`;
  const how = (g) => (g.mode === "council" ? `${g.agents.length} strategies vote and ${g.quorum} must agree` : g.mode === "regime" ? "Switches between trend and reversal" : many(g.agents.length, "strategy").replace("strategys", "strategies"))
    + `. ${g.pct}% a trade at ${g.leverage}x, ${g.slPct}% stop${g.tpPct ? `, ${g.tpPct}% target` : ""}${g.side === "both" ? "" : g.side === "long" ? ", only up" : ", only down"}. Goal: ${G.GOALS[g.goal].toLowerCase()}.`;
  const rows = (g, list) => `<div class="scroll"><table><thead><tr><th>Idea</th><th>Result</th><th>Trades</th><th>Worst fall</th></tr></thead><tbody>${list.map((t) =>
    `<tr><td>${esc(G.nameOf(g, t))}<br><span class="mute">${esc(G.MARKETS[t.symbol] || t.symbol)}, ${esc((G.FRAMES[t.timeframe] || [t.timeframe])[0])}</span></td><td class="${tone(t.returnPct)}">${esc(pct(t.returnPct))}</td><td>${esc(t.trades)}</td><td>${esc((+t.maxDrawdownPct || 0).toFixed(1))}%</td></tr>`).join("")}</tbody></table></div>`;

  function card(g, w, s) {
    const stale = !w || w.key !== G.keyOf(g), trials = stale ? [] : G.ranked(g, w.trials), traded = trials.filter((t) => t.trades), sum = G.total(trials);
    const days = stale ? 0 : Math.floor((s.now - w.since) / 86400000);
    return `<article class="bot"><header><div><h3>${esc(g.name)}</h3><p class="mute">${esc(job(g))}</p></div><span class="tag${g.on ? " good" : ""}">${g.on ? "Working" : "Paused"}</span></header>
      ${stale ? `<p>${g.on ? "Starts at the next hourly check." : "Paused before it started."}</p>` : `<p class="res"><b class="${tone(sum)}">${esc(pct(sum))}</b> <span>average of ${esc(many(trials.length, "idea"))}, ${days ? esc(many(days, "day")) + " in" : "started today"}</span></p>
      <p>${traded.length ? `In front: <b>${esc(G.nameOf(g, trials[0]))}</b> on ${esc(G.MARKETS[trials[0].symbol])}, ${esc(pct(trials[0].returnPct))} over ${esc(many(trials[0].trades, "trade"))}.` : "No idea has finished a trade yet."}</p>`}
      <p class="mute">${esc(how(g))}</p>
      ${traded.length ? `<details data-k="i-${esc(g.id)}"><summary>All ideas</summary>${rows(g, trials)}</details>` : ""}
      ${stale || !w.log.length ? "" : `<details data-k="l-${esc(g.id)}"><summary>What it has been doing</summary><ul>${w.log.map((l) => `<li>${esc(l.text)} <span class="mute">${esc(V.when(l.at, s.now))}</span></li>`).join("")}</ul></details>`}
      ${s.removing === g.id ? `<p>Remove ${esc(g.name)} and its results?</p><div class="row">${btn("remove", "Remove it", "", g.id)}${btn("keep", "Keep it")}</div>`
        : `<div class="row">${btn("edit", "Tweak", "", g.id)}${btn("pause", g.on ? "Pause" : "Resume", "ghost", g.id)}${s.list.length < G.MAX_GROUPS ? btn("copy", "Copy", "ghost", g.id) : ""}${btn("ask", "Remove", "ghost", g.id)}</div>`}</article>`;
  }

  function cards(s) {
    if (!s.list) return `<p class="mute">${esc(s.note || "Reading your groups…")}</p>`;
    const by = new Map(((s.watch && s.watch.groups) || []).map((w) => [w.id, w]));
    const result = (g) => { const w = by.get(g.id); return w && w.key === G.keyOf(g) && w.trials.some((t) => t.trades) ? G.total(w.trials) : -Infinity; };
    const list = s.list.slice().sort((a, b) => result(b) - result(a)), full = s.list.length >= G.MAX_GROUPS;
    const late = s.watch && s.now - s.watch.at > 150 * 60000;
    return `<p class="mute">${s.watch ? `Last worked ${esc(V.when(s.watch.at, s.now))}.${late ? " That's overdue. Ask Claude to look at it." : " They work every hour, best first."}` : "The hourly check hasn't reported yet."}</p>
      ${s.note ? `<p class="warn">${esc(s.note)}</p>` : ""}<div class="glist">${list.map((g) => card(g, by.get(g.id), s)).join("")}</div>
      <section><h2>Add a group</h2>${full ? `<p>You have ${G.MAX_GROUPS} groups, the most the hourly check can work. Remove one to add another.</p>` : `<p class="mute">Start from a ready-made one and change anything, or build your own.</p>
      <div class="picks gpick">${G.PRESETS.map(([name, what], i) => `<button type="button" class="ghost" data-g="preset" data-id="${i}"><span><b>${esc(name)}</b><small>${esc(what)}</small></span></button>`).join("")}<button type="button" class="ghost" data-g="blank"><span><b>Your own</b><small>Start from nothing</small></span></button></div>`}</section>`;
  }

  // ---------------------------------------------------------------- the editor
  const chips = (name, legend, all, on, type = "checkbox") => `<fieldset class="seg"><legend>${esc(legend)}</legend>${Object.entries(all).map(([v, t]) =>
    `<label><input type="${type}" name="${name}" id="g-${name}-${esc(v)}" value="${esc(v)}"${on.includes(v) ? " checked" : ""}><span>${esc(t)}</span></label>`).join("")}</fieldset>`;
  const field = (id, spec, v, unit = "") => `<label>${esc(spec[0])}${unit ? ` (${esc(unit)})` : ""}<input type="number" inputmode="decimal" id="g-${esc(id)}" data-n="${esc(id)}" min="${spec[1]}" max="${spec[2]}" step="${spec[3] < 1 ? "any" : spec[3]}" value="${esc(v)}"></label>`;
  const nums = (g, ...ids) => `<div class="gnums">${ids.map((k) => field(k, G.NUMS[k], g[k], G.NUMS[k][4])).join("")}</div>`;
  const part = (k, title, sum, body, open) => `<details data-k="e-${k}"${open ? " open" : ""}><summary>${esc(title)} <span class="mute">${esc(sum)}</span></summary>${body}</details>`;

  function editor(d, s) {
    const g = d.group, roles = { trend: "Follow the trend", revert: "Bet on a turn", learner: "Learn as they go" };
    const byRole = (r) => Object.fromEntries(Object.entries(Desk.AGENTS).filter(([, a]) => a.role === r).map(([id, a]) => [id, a.name]));
    const tuned = Object.keys(g.params).length;
    const tune = g.agents.map((id) => { const p = G.paramsOf(g, id); return `<h4>${esc(Desk.AGENTS[id].name)}</h4><div class="gnums">${Object.entries(p).map(([k, v]) => (typeof v === "boolean"
      ? `<label class="gchk"><input type="checkbox" data-p="${esc(id)}.${esc(k)}" id="g-${esc(id)}-${esc(k)}"${v ? " checked" : ""}>${esc(G.PARAMS[k][0])}</label>` : field(`${id}.${k}`, G.PARAMS[k], v).replace("data-n=", "data-p="))).join("")}</div>`; }).join("");
    const t = d.tried;
    return `<h2>${d.isNew ? "New group" : `Tweak ${esc(d.was)}`}</h2><form id="gForm" novalidate>
      <label class="gname">Name<input type="text" id="g-name" maxlength="40" autocomplete="off" value="${esc(g.name)}"></label>
      ${part("what", "Markets", g.markets.length ? short(g.markets.map((m) => G.MARKETS[m]), 2) : "none yet", Object.entries(G.CLASSES).map(([c, all]) => chips("markets", c, all, g.markets)).join("") + `<p class="note">Up to 8.</p>`, true)}
      ${part("time", "Candles and direction", `${and(g.frames.map((f) => G.FRAMES[f][0])) || "none yet"}, ${G.SIDES[g.side].toLowerCase()}`, chips("frames", "Candle size, up to 3", Object.fromEntries(Object.entries(G.FRAMES).map(([k, v]) => [k, v[0]])), g.frames) + chips("side", "Direction", G.SIDES, [g.side], "radio"))}
      ${part("who", "Strategies", many(g.agents.length, "pick").replace("picks", "picked").replace(/pick$/, "picked"), Object.entries(roles).map(([r, l]) => chips("agents", l, byRole(r), g.agents)).join("") + chips("mode", "How they work together", G.MODES, [g.mode], "radio") + (g.mode === "solo" && g.agents.some((id) => Desk.AGENTS[id].lab) ? `<p class="note">Bot Lab strategies place their own stop on each trade. Your stop loss is only a backstop for them.</p>` : "") + (g.mode === "council" ? nums(g, "quorum") : g.mode === "regime" ? nums(g, "adxLine") : ""), true)}
      ${part("tune", "Fine-tune each strategy", tuned ? `${tuned} changed` : "usual settings", tune || `<p class="mute">Pick a strategy first.</p>`)}
      ${part("money", "Money and risk", `${g.pct}% at ${g.leverage}x, ${g.slPct}% stop`, nums(g, "cash", "pct", "leverage", "slPct", "tpPct", "maxTradesPerDay", "dailyLossPct", "maxDrawdownPct", "lossStreak", ...(g.lossStreak ? ["cooldownBars"] : [])))}
      ${part("grow", "Goal and how it improves", G.GOALS[g.goal].toLowerCase(), chips("goal", "Goal", G.GOALS, [g.goal], "radio") + nums(g, "ideas", "reviewDays") + `<label class="gchk"><input type="checkbox" id="g-tweak"${g.tweak ? " checked" : ""}>Replace weak ideas with tweaked copies of the leader</label><p class="note">At each review the weakest quarter is dropped. An idea needs three finished trades before it can be judged.</p>`)}
      <div id="gSay" role="status">${d.notes.map((n) => `<p>${esc(n)}</p>`).join("")}${d.problems.map((n) => `<p class="warn">${esc(n)}</p>`).join("")}${s.note ? `<p class="warn">${esc(s.note)}</p>` : ""}</div>
      <div class="row">${btn("save", d.isNew ? "Add the group" : "Save changes", "")}${btn("try", t && t.busy ? "Trying…" : "Try it on recent prices")}${btn("close", "Cancel")}</div>
      ${!d.isNew && d.key !== G.keyOf(g) ? `<p class="note">These changes alter how it trades, so saving starts its results again from zero.</p>` : ""}</form>
      <div id="gTry" aria-live="polite">${!t ? "" : t.busy ? `<p class="mute">${esc(t.busy)}</p>` : t.error ? `<p class="warn">${esc(t.error)}</p>` : `<h3>On recent prices: <span class="${tone(G.total(t.rows))}">${esc(pct(G.total(t.rows)))}</span> on average</h3>
      <p class="mute">${esc(t.text)} Past prices only: a good result here can still be luck.</p>${rows(g, t.rows)}${t.old ? `<p class="note">You've changed something since, so try again for new numbers.</p>` : ""}`}</div>`;
  }

  const GroupsUI = { cards, editor };
  if (inNode) { module.exports = GroupsUI; return; }

  // ---------------------------------------------------------------- the page
  const $ = (id) => document.getElementById(id);
  const s = { list: null, watch: null, note: "Reading your groups…", removing: null, get now() { return Date.now(); } };
  let db = null, call = null, explain = String, draft = null, shown = false, last = null, turn = 0;
  const newId = () => "g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

  function draw(focus) {
    if (!shown) return;
    const el = $("gBody"), html = draft ? editor(draft, s) : cards(s);
    if (html === last) return;
    const open = new Map([...el.querySelectorAll("details")].map((d) => [d.dataset.k, d.open])), at = focus || (el.contains(document.activeElement) && document.activeElement.id);
    el.innerHTML = last = html;
    for (const d of el.querySelectorAll("details")) if (open.has(d.dataset.k)) d.open = open.get(d.dataset.k);
    if (at && $(at)) $(at).focus({ preventScroll: true });
  }
  function read() { // the form as a group
    const f = $("gForm"), all = (n) => [...f.querySelectorAll(`[name=${n}]:checked`)].map((x) => x.value), g = Object.assign({}, draft.group, { name: $("g-name").value });
    for (const n of ["markets", "frames", "agents"]) g[n] = all(n);
    for (const n of ["mode", "side", "goal"]) g[n] = all(n)[0];
    for (const x of f.querySelectorAll("[data-n]")) g[x.dataset.n] = x.value;
    g.tweak = $("g-tweak").checked; g.params = JSON.parse(JSON.stringify(g.params));
    for (const x of f.querySelectorAll("[data-p]")) { const [id, k] = x.dataset.p.split("."); (g.params[id] = g.params[id] || {})[k] = x.type === "checkbox" ? x.checked : x.value; }
    return g;
  }
  function take(raw) {
    const c = G.clean(raw), notes = c.notes.slice();
    if (raw.markets.length > c.group.markets.length) notes.push("A group can work up to 8 markets.");
    if (raw.frames.length > c.group.frames.length) notes.push("A group can use up to 3 candle sizes.");
    const tried = draft.tried && !draft.tried.busy ? Object.assign({}, draft.tried, { old: draft.tried.key !== G.keyOf(c.group) }) : draft.tried;
    Object.assign(draft, { group: c.group, problems: c.problems, notes, tried });
  }
  function edit(group, isNew) {
    turn++; s.note = "";
    draft = { group, isNew, was: group.name, key: G.keyOf(group), problems: [], notes: [], tried: null };
    draw(); $("gBody").scrollIntoView({ block: "start" });
  }
  async function save(list) {
    if (!db) { s.note = "This view can't save. Open the page in the Claude app."; return false; }
    try { await db.doc("settings/groups").set({ list, at: Date.now() }); s.list = list; s.note = ""; return true; } catch (e) { s.note = "That wasn't saved, so nothing has changed. Try again."; return false; }
  }
  async function tryIt() {
    const mine = ++turn, d = draft, g = d.group, spots = [...new Map(G.combos(g).map((c) => [c.symbol + c.timeframe, c])).values()].slice(0, 6), rowsOut = [], failed = [];
    const say = (x) => { d.tried = x; if (mine === turn && draft === d) draw(); };
    if (!call) return say({ error: "Open this page in the Claude app with Vembit connected to try a group." });
    let why = "";
    for (const [i, c] of spots.entries()) { // one at a time: Vembit asks for no parallel history reads
      say({ busy: `Reading ${G.MARKETS[c.symbol]}, ${G.FRAMES[c.timeframe][0]} (${i + 1} of ${spots.length})…` });
      if (mine !== turn || draft !== d) return;
      try {
        const bars = (await call("get_candles", { symbol: c.symbol, interval: c.timeframe, limit: 500 })).candles.filter((b) => b.t + G.FRAMES[c.timeframe][1] <= Date.now());
        if (bars.length < 300) throw new Error("not enough prices");
        for (const t of G.combos(g).filter((x) => x.symbol === c.symbol && x.timeframe === c.timeframe)) rowsOut.push(Object.assign({}, t, G.test(g, t, bars)));
      } catch (e) { failed.push(G.MARKETS[c.symbol]); why = explain(e); }
      await new Promise((r) => setTimeout(r, 0));
    }
    if (mine !== turn || draft !== d) return;
    if (!rowsOut.length) return say({ error: why || "Vembit gave no prices just now. Try again in a minute." });
    say({ key: G.keyOf(g), old: draft.key !== undefined && G.keyOf(draft.group) !== G.keyOf(g), rows: G.ranked(g, rowsOut), text: `${many(rowsOut.length, "idea")} on the last 500 candles of ${short(spots.map((c) => `${G.MARKETS[c.symbol]} ${G.FRAMES[c.timeframe][0]}`), 2)}.${failed.length ? ` No prices for ${and([...new Set(failed)])}.` : ""}` });
  }

  async function click(e) {
    const b = e.target.closest("[data-g]"); if (!b) return;
    const act = b.dataset.g, id = b.dataset.id, find = () => s.list.find((g) => g.id === id);
    if (act === "preset") return edit(G.preset(+id, newId()), true);
    if (act === "blank") return edit(G.clean({ id: newId(), name: "My group" }).group, true);
    if (act === "edit") return edit(G.clean(find()).group, false);
    if (act === "copy") return edit(G.clean(Object.assign({}, find(), { id: newId(), name: `${find().name} copy`, on: true })).group, true);
    if (act === "ask" || act === "keep") { s.removing = act === "ask" ? id : null; return draw(); }
    if (act === "close") { draft = null; turn++; s.note = ""; return draw(); }
    if (act === "try" || act === "save") {
      take(read());
      if (draft.problems.length) return draw();
      if (act === "try") return tryIt();
    }
    b.disabled = true; last = null;
    if (act === "pause") await save(s.list.map((g) => (g.id === id ? Object.assign({}, g, { on: !g.on }) : g)));
    if (act === "remove") { await save(s.list.filter((g) => g.id !== id)); s.removing = null; }
    if (act === "save") {
      const g = draft.group, now = s.list || [], has = now.some((x) => x.id === g.id);
      if (!s.list) s.note = "Your saved groups haven't loaded yet, so nothing was saved. Try again in a moment.";
      else if (!has && now.length >= G.MAX_GROUPS) s.note = `You already have ${G.MAX_GROUPS} groups. Remove one first.`;
      else if (await save(has ? now.map((x) => (x.id === g.id ? g : x)) : now.concat(g))) { draft = null; turn++; }
    }
    draw();
  }

  Object.assign(GroupsUI, {
    wire() {
      $("gBody").addEventListener("click", click);
      $("gBody").addEventListener("submit", (e) => e.preventDefault());
      $("gBody").addEventListener("change", (e) => { if (draft && e.target.closest("#gForm")) { take(read()); draw(e.target.id); } });
    },
    show(on) { shown = on; draw(); },
    setWatch(w) { s.watch = w; if (!draft) draw(); },
    start(o) { call = o.call; explain = o.explain; },
    openStore(store) {
      db = store;
      if (!db) { s.note = "Open this page in the Claude app to see your groups."; return draw(); }
      db.doc("settings/groups").onSnapshot((d) => {
        s.list = ((d.exists && d.data().list) || []).map((g) => G.clean(g).group).filter((g) => g.id); s.note = "";
        if (!draft) draw();
      }, () => { s.note = "Your groups can't be read right now. Reload the page to try again."; draw(); });
    },
  });
  root.GroupsUI = GroupsUI;
})(typeof self !== "undefined" ? self : this);
