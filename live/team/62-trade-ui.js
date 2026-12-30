// 62-trade-ui.js: the Trading screen. It is the only file that calls the plug's writing functions, and each one starts from
// a real click by a person (isTrusted) on a button that says what it does. Nothing else in the page may call them.
const CX = window.CX = window.CX || {};
const K = CX.core, TR = CX.trade, T = CX.team, { H, usd, price, ago, num } = K, U = CX.tradeUI = {};
let A, plug, $, put, uid = "", timer, S = { state: "", say: "", acct: null, pos: [], ord: [], closed: null, markets: [], sym: "", quote: null, candles: [], tf: "1h", tickets: [], limits: { ...TR.LIMITS }, from: null, at: 0, busy: "" };
U.S = S; U.plug = () => plug; U.on = () => S.state === "on" || S.state === "read";
const root = () => uid ? "data/users/" + uid : "mytrading", doc = id => A.db.doc(`${root()}/${id}`);
U.box = { limits: async () => S.limits, async addTicket(t) { const id = "t-" + K.id(); await doc(id).set({ ...t, kind: "ticket", status: "prepared", createdAt: Date.now() }); return id; } };
const PLUGS = [["vembit", "Vembit"]];

/* ---------- reading ---------- */
const val = id => $("#" + id).value, form = () => ({ symbol: S.sym, side: $("#side-sell").checked ? "sell" : "buy", margin: val("t-margin"), leverage: val("t-lev"), stop: val("t-stop"), target: val("t-target") });
const market = () => S.markets.find(m => m.symbol === S.sym), nameOf = s => S.markets.find(m => m.symbol === s)?.name || s;
const open = () => S.tickets.filter(t => ["placing", "unsure"].includes(t.status) && Date.now() - (t.sentAt || 0) > (S.busy ? 9e9 : 0));
const checked = () => TR.check(form(), { market: market(), price: S.quote?.price, account: S.acct, positions: S.pos, limits: S.limits, lostToday: TR.lostToday(S.closed, S.pos) });
U.refresh = async function refresh() {
  if (S.reading) return; S.reading = true;
  try {
    if (!U.on()) { const s = await plug.status(); if (!s.connected) throw { off: true, say: "Vembit isn't connected yet." }; S.state = s.canTrade ? "on" : "read"; S.ending = s.ending; }
    const [a, p, o, c] = await Promise.all([plug.account(), plug.positions(), plug.orders().catch(() => S.ord), plug.closed(100).catch(() => null)]);
    S.acct = a; S.pos = p; S.ord = o; S.closed = c; S.at = Date.now(); S.say = ""; if (!S.markets.length) S.markets = await plug.markets();
    if (!S.sym && S.markets.length) await U.pick((S.markets.find(m => m.open && m.symbol === "BTCUSD") || S.markets.find(m => m.open) || S.markets[0]).symbol, true);
  } catch (e) { S.say = e?.say || "Vembit didn't answer."; if (e?.off) S.state = "off"; else if (!S.state) S.state = "error"; }
  S.reading = false; if (A.view === "trading") U.draw();
};
U.pick = async function pick(sym, keep) {
  if (sym !== S.sym && !keep) for (const i of ["t-stop", "t-target"]) $("#" + i).value = "";
  S.sym = sym; S.quote = null; S.candles = []; $("#market").value = nameOf(sym); $("#found").hidden = true; U.draw(); const s = sym;
  await Promise.all([U.tick(), plug.candles(sym, S.tf, 120).then(c => { if (S.sym === s) S.candles = c; }).catch(e => { S.chartSay = e?.say; })]); U.draw();
};
U.tick = async () => { const s = S.sym; if (!s) return; try { const q = await plug.quote(s); if (S.sym === s) S.quote = { ...q, seen: Date.now() }; } catch { if (S.sym === s && S.quote && Date.now() - S.quote.seen > 60e3) S.quote = null; } };
U.enter = () => { U.refresh(); clearInterval(timer); let n = 0; timer = setInterval(async () => { if (A.view !== "trading") { clearInterval(timer); return; } if (document.hidden || !U.on() || S.busy) return; await U.tick(); if (++n % 3 === 0) await U.refresh(); else U.draw(); }, 12e3); };

/* ---------- the chart: one line, with the trade's own prices on it ---------- */
U.chart = function chart() {
  const el = $("#chart"), c = S.candles, w = el.clientWidth || 600, h = 260, R = 104, short = v => price(v).replace(/\.00$/, ""), round = v => short(v >= 1000 ? Math.round(v) : v), B = 22, t = TR.ticket(form()), q = S.quote?.price;
  if (c.length < 2) { put(el, `<p class="idle">${S.sym ? H(S.chartSay || "Loading the price history") : "Pick a market."}</p>`); put($("#bars"), ""); return; }
  const marks = [["Stop", t.stop, "bad"], ["Target", t.target, "good"]].filter(m => m[1] > 0), ys = [...c.map(x => x.c), ...(q ? [q] : [])]; let lo = Math.min(...ys), hi = Math.max(...ys); const sp = hi - lo || hi * 0.01;
  for (const m of marks) if (m[1] > lo - sp * 1.5 && m[1] < hi + sp * 1.5) { lo = Math.min(lo, m[1]); hi = Math.max(hi, m[1]); }
  lo -= sp * 0.06; hi += sp * 0.06; const X = i => i / (c.length - 1) * (w - R), Y = v => 8 + (hi - v) / (hi - lo) * (h - B - 16), grid = [0.15, 0.5, 0.85].map(f => hi - (hi - lo) * f), day = x => new Date(x).toLocaleString([], S.tf === "1d" ? { month: "short", day: "numeric" } : { weekday: "short", hour: "numeric" });
  const last = q || c[c.length - 1].c, tags = [["Now", last, "now"], ...marks.filter(m => m[1] >= lo && m[1] <= hi)].map(m => ({ n: m[0], v: m[1], k: m[2], y: Y(m[1]) })).sort((a, b) => a.y - b.y); tags.forEach((g, i) => g.ly = Math.max(12, i ? Math.max(g.y, tags[i - 1].ly + 15) : g.y));
  put(el, `<svg width="${w}" height="${h}" role="img" aria-label="${H(nameOf(S.sym))}, ${c.length} prices, from ${price(c[0].c)} to ${price(last)}">${grid.map(v => `<line class="grid" x1="0" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}"/>${tags.every(g => Math.abs(g.ly - Y(v)) > 14) ? `<text x="${w - R + 8}" y="${Y(v) + 4}">${round(v)}</text>` : ""}`).join("")}
    <path class="line" d="M${c.map((x, i) => `${X(i).toFixed(1)},${Y(x.c).toFixed(1)}`).join("L")}"/>${tags.map(g => `<line class="ref ${g.k}" x1="${g.k === "now" ? w - R - 6 : 0}" x2="${w - R}" y1="${g.y}" y2="${g.y}"/><text class="tag" x="${w - R + 8}" y="${g.ly + 4}">${g.n} ${short(g.v)}</text>`).join("")}<circle class="dot" cx="${w - R}" cy="${Y(last)}" r="4.5"/>
    <text x="0" y="${h - 4}">${H(day(c[0].t))}</text><text x="${w - R}" y="${h - 4}" text-anchor="end">${H(day(c[c.length - 1].t))}</text><g id="cross" hidden><line class="cross" y1="4" y2="${h - B}"/><circle class="dot" r="4"/></g></svg><div id="tip" hidden></div>`);
  U.hover = x => { const i = Math.max(0, Math.min(c.length - 1, Math.round(x / (w - R) * (c.length - 1)))), p = c[i], g = $("#cross"), tip = $("#tip"); if (!g) return; g.removeAttribute("hidden"); g.children[0].setAttribute("x1", X(i)); g.children[0].setAttribute("x2", X(i)); g.children[1].setAttribute("cx", X(i)); g.children[1].setAttribute("cy", Y(p.c)); tip.hidden = false; tip.textContent = `${price(p.c)}  ${day(p.t)}`; tip.style.left = Math.min(X(i) + 8, w - R - 130) + "px"; };
  put($("#bars"), `<table><thead><tr><th>Time</th><th>Open</th><th>High</th><th>Low</th><th>Close</th></tr></thead><tbody>${c.slice(-24).reverse().map(x => `<tr><td>${H(day(x.t))}</td><td>${price(x.o)}</td><td>${price(x.h)}</td><td>${price(x.l)}</td><td>${price(x.c)}</td></tr>`).join("")}</tbody></table>`);
};

/* ---------- drawing ---------- */
const sideWord = s => s === "sell" ? "Sell" : "Buy", pl = v => v == null ? "" : `<b class="${v < 0 ? "down" : "up"}">${v < 0 ? "Down" : "Up"} ${usd(Math.abs(v))}</b>`;
U.words = c => `${TR.words(c).map(x => `<p>${H(x)}</p>`).join("")}${c.warnings.map(x => `<p class="warn">${H(x)}</p>`).join("")}`;
U.draw = function draw() {
  if (!A) return; const on = U.on(); $("#desk").hidden = !on; $("#join").hidden = on;
  if (!on) return put($("#join"), S.state === "off" ? `<h2>Connect your trading account</h2><p>Carcass works through your own Vembit account. It never sees your password and it can't take money out.</p><ol><li>Open an account at Vembit if you don't have one. It has to be your own: Vembit doesn't allow shared accounts.</li><li>In claude.ai, open Settings, then Connectors, and connect Vembit.</li><li>Come back here and press the button.</li></ol><p class="small">${H(S.say)}</p><button class="go" data-do="tradeTry">I've connected it</button>` : S.state === "error" ? `<h2>Vembit didn't answer</h2><p>${H(S.say)}</p><button class="go" data-do="tradeTry">Try again</button>` : `<p class="idle" role="status">Reading your Vembit account</p>`);
  const a = S.acct, m = market(), q = S.quote, lost = TR.lostToday(S.closed, S.pos);
  put($("#acct"), `<dl><div class="big"><dt>Your account</dt><dd>${usd(a?.equity)}</dd></div><div><dt>Free to trade</dt><dd>${usd(a?.free)}</dd></div><div><dt>Open trades</dt><dd>${S.pos.length ? pl(a?.pnl ?? S.pos.reduce((n, x) => n + (x.pnl || 0), 0)) || "–" : "None"}</dd></div><div><dt>Lost today</dt><dd>${lost == null ? "–" : usd(lost)}</dd></div></dl><p class="small">${S.say ? `<b>${H(S.say)}</b> These numbers are from ${ago(S.at)}. ` : ""}Real money, in your own Vembit account. <button class="link" data-do="limits">Your limits: ${S.limits.lossPct}% a trade, ${S.limits.dayLossPct}% a day, ${S.limits.maxLeverage} times borrowed</button></p>${a && a.equity === 0 ? `<p class="note">There's no money in this account yet. Add some at Vembit before you can trade.</p>` : ""}${S.state === "read" ? `<p class="note">This connection can only look. To place trades, reconnect Vembit and allow trading.</p>` : ""}`);
  put($("#unsure"), open().map(t => `<div class="note bad" role="alert"><p><b>Your ${sideWord(t.side).toLowerCase()} of ${H(nameOf(t.symbol))} may or may not have gone through.</b> ${usd(t.margin)}, ${ago(t.sentAt)}. Don't place it again until you know.</p><div class="row"><button class="go" data-do="tradeAgain" data-id="${H(t.id)}">Check my account</button><button data-do="tradeGone" data-id="${H(t.id)}">I looked, it isn't there</button></div></div>`).join(""));
  put($("#ready"), S.tickets.filter(t => t.status === "prepared" && t.by && Date.now() - t.createdAt < 864e5).sort((x, y) => y.createdAt - x.createdAt).slice(0, 3).map(t => `<div class="note"><p><b>Trader prepared a trade: ${sideWord(t.side)} ${H(nameOf(t.symbol))}</b>, ${ago(t.createdAt)}</p><p>For it: ${H(t.why)}</p><p>Against it: ${H(t.against)}</p><div class="row"><button class="go" data-do="tradeLoad" data-id="${H(t.id)}">Put it on the ticket</button><button data-do="tradeNo" data-id="${H(t.id)}">No thanks</button></div></div>`).join(""));
  put($("#head"), m ? `<h2>${H(m.name)}</h2><p><b>${price(q?.price)}</b>${q?.change != null ? ` <span>${q.change >= 0 ? "up" : "down"} ${Math.abs(q.change).toFixed(2)}% today</span>` : ""}${m.open ? "" : " <span>closed right now</span>"}</p>` : "<h2>Pick a market</h2>"); $("#go").textContent = `Look over this ${$("#side-sell").checked ? "sell" : "buy"}`;
  U.chart(); U.ticket();
  put($("#open"), S.pos.length ? S.pos.map(x => `<li><div><b>${sideWord(x.side)} ${H(nameOf(x.symbol))}</b> ${pl(x.pnl)}</div><span>${usd(x.margin)} put up, ${x.leverage} times borrowed. In at ${price(x.entry)}${x.price ? `, now ${price(x.price)}` : ""}${x.target ? `, target ${price(x.target)}` : ""}.</span><span class="${x.stop ? "" : "warn"}">${H(TR.risk(x))}</span><div class="row"><button data-do="protect" data-id="${H(x.id)}">Change stop or target</button><button data-do="closeAsk" data-id="${H(x.id)}">Close</button></div></li>`).join("") : `<li class="idle">No open trades.</li>`);
  put($("#waiting"), S.ord.length ? `<h3>Waiting orders</h3><ul class="rows">${S.ord.map(o => `<li><div><b>${sideWord(o.side)} ${H(nameOf(o.symbol))}</b> at ${price(o.price)}</div><span>${usd(o.margin)} put up, ${o.leverage} times borrowed</span><div class="row"><button data-do="cancelAsk" data-id="${H(o.id)}">Cancel</button></div></li>`).join("")}</ul>` : "");
  put($("#past"), S.closed?.length ? S.closed.slice(0, 12).map(x => `<li><div><b>${sideWord(x.side)} ${H(nameOf(x.symbol))}</b> ${pl(x.pnl)}</div><span>${usd(x.margin)} put up, ${x.leverage} times borrowed, ${price(x.entry)} to ${price(x.exit)}, ${ago(x.closedAt)}</span></li>`).join("") : `<li class="idle">${S.closed ? "No closed trades yet." : "Past trades can't be read right now."}</li>`);
};
U.ticket = () => { const c = checked(), any = val("t-margin") || val("t-stop"); put($("#sum"), !any ? `<p class="idle">Fill this in to see what you could lose before you decide.</p>` : `${U.words(c)}${c.problems.map(p => `<p class="no">${H(p)}</p>`).join("")}`); $("#go").disabled = !!S.busy || !c.ok || S.state !== "on" || open().some(t => t.symbol === S.sym); $("#fit").hidden = !(c.most > 0 && c.loss > c.most); };

/* ---------- tapping: each of these needs a real press by a person ---------- */
const ask = (html, yes, act) => { put($("#sureBody"), html); const b = $("#sureYes"); b.textContent = yes; b.hidden = !act; b.disabled = false; U.act = act; $("#sureNo").textContent = act ? "Not now" : "Close"; if (!$("#sure").open) $("#sure").showModal(); };
U.press = async e => { if (!e.isTrusted || !U.act || S.busy) return; const act = U.act; U.act = null; $("#sureYes").disabled = true; S.busy = "1"; try { await act(); } catch (x) { ask(`<h2>That didn't go through</h2><p>${H(x?.say || x?.message || "Vembit didn't answer.")}</p>`, "", null); } S.busy = ""; await U.refresh(); U.draw(); };
const RESULT = { placed: r => `<h2>Your trade is open</h2><p>${sideWord(r.row.side)} ${H(nameOf(r.row.symbol))} at ${price(r.row.entry)}.</p><p>${H(TR.risk(r.row))}</p>`, closed: r => `<h2>It opened and closed already</h2><p>${pl(r.row.pnl)}</p>`, refused: r => `<h2>Vembit said no</h2><p>${H(r.say)}</p><p>Nothing was placed.</p>`, blocked: r => `<h2>Not placed</h2>${r.problems.map(p => `<p>${H(p)}</p>`).join("")}`,
  unsure: r => `<h2>Don't tap again yet</h2><p>Vembit didn't confirm it, and ${r.read ? "it isn't showing in your account so far" : "your account can't be read right now"}. It may still have gone through. Use Check my account, or look in Vembit itself, before you try again.</p>${r.say ? `<p class="small">Vembit's answer: ${H(r.say)}</p>` : ""}` };
U.review = function review(fresh) {
  const c = checked(); if (!c.ok) return ask(`<h2>Not yet</h2>${c.problems.map(p => `<p class="no">${H(p)}</p>`).join("")}`, "", null);
  const t = c.t, seen = c.price; ask(`${fresh ? `<p class="warn">The price moved. This is the new one.</p>` : ""}<h2>${sideWord(t.side)} ${H(c.market.name)} at about ${price(seen)}</h2>${U.words(c)}<p class="small">This uses real money. The decision is yours: Carcass and its agents don't know what the price will do.</p>`, `Place this ${t.side}`, async () => {
    ask(`<h2>Placing it</h2><p role="status">Sending it once, then checking your account. Don't close this page.</p>`, "", null);
    const id = S.from || await U.box.addTicket({ ...t, by: "" }); S.from = null; const save = p => doc(id).update({ ...p, ...(p.status === "placing" ? { ...t, by: "" } : {}) });
    const r = await TR.place({ plug, ticket: t, seen, limits: S.limits, save, wait: U.wait });
    if (r.state === "moved") { S.from = id; S.quote = { ...S.quote, price: r.price, seen: Date.now() }; return U.review(true); }
    if (r.state === "blocked") await doc(id).delete().catch(() => {}); if (["placed", "closed"].includes(r.state)) for (const i of ["t-margin", "t-stop", "t-target"]) $("#" + i).value = "";
    ask(RESULT[r.state](r), "", null);
  });
};
// Closing or changing: sent once, then the account is read to see what is true.
const once = async (send, seen, good) => { let err; try { await send(); } catch (e) { err = e; } if (err?.ran === "no") throw err; for (let i = 0; i < 3; i++) { await K.sleep(U.wait ?? 1200); try { if (await seen()) return ask(`<h2>${good}</h2>`, "", null); } catch { /* look again */ } } ask(`<h2>Not confirmed yet</h2><p>Vembit hasn't shown the change. Check your open trades below, or Vembit itself, before you do it again.</p>`, "", null); };
const posBy = id => S.pos.find(x => x.id === id), same = (a, b) => (!a && !b) || (a && b && Math.abs(a - b) <= Math.abs(b) * 1e-4);
const BTN = {
  tradeTry: () => { S.state = ""; S.say = ""; U.draw(); return U.refresh(); }, pick: s => U.pick(s), tf: async (v, el) => { S.tf = v; for (const b of el.parentElement.children) b.setAttribute("aria-pressed", b === el); await U.pick(S.sym, true); },
  review: () => U.review(), fit: () => { const c = checked(); if (c.loss > 0 && c.most > 0) { $("#t-margin").value = Math.max(0, Math.floor(c.t.margin * Math.min(1, c.most / c.loss, (S.acct?.free || 0) / c.t.margin) * 99) / 100); U.draw(); } },
  tradeLoad: id => U.load(id), tradeNo: id => doc(id).update({ status: "declined" }), tradeGone: id => doc(id).update({ status: "gone" }),
  tradeAgain: async id => { const t = S.tickets.find(x => x.id === id), r = await TR.again({ plug, saved: t, save: p => doc(id).update(p), wait: U.wait }); A.toast(r.state === "placed" ? "It did go through. It's in your open trades." : r.state === "closed" ? "It went through and has already closed." : r.read ? "It isn't in your account so far." : "Your account can't be read right now."); await U.refresh(); },
  closeAsk: id => { const x = posBy(id); if (x) ask(`<h2>Close your ${sideWord(x.side).toLowerCase()} of ${H(nameOf(x.symbol))}?</h2><p>It closes at the price right now. ${x.pnl == null ? "" : `You're ${x.pnl < 0 ? "down" : "up"} about ${usd(Math.abs(x.pnl))}.`}</p>`, "Close this trade", () => once(() => plug.close(id), async () => !(await plug.positions()).some(p => p.id === id), "Closed")); },
  cancelAsk: id => { const o = S.ord.find(x => x.id === id); if (o) ask(`<h2>Cancel the waiting ${sideWord(o.side).toLowerCase()} of ${H(nameOf(o.symbol))}?</h2>`, "Cancel this order", () => once(() => plug.cancel(id), async () => !(await plug.orders()).some(p => p.id === id), "Cancelled")); },
  protect: id => { const x = posBy(id); if (!x) return; ask(`<h2>${sideWord(x.side)} ${H(nameOf(x.symbol))}</h2><p>Now ${price(x.price || x.entry)}. Leave a box as it is to keep it.</p><div class="two"><label>Stop<input id="p-stop" inputmode="decimal" value="${x.stop || ""}"></label><label>Target<input id="p-target" inputmode="decimal" value="${x.target || ""}"></label></div>`, "Change it", async () => {
    const st = num(val("p-stop")), tg = num(val("p-target")), now = (await plug.quote(x.symbol)).price, up = x.side === "buy"; if (!(st > 0)) throw { say: "Keep a stop on every trade." }; if (up ? st >= now : st <= now) throw { say: `The stop has to be ${up ? "below" : "above"} the price now, ${price(now)}.` }; if (tg && (up ? tg <= now : tg >= now)) throw { say: `The target has to be ${up ? "above" : "below"} the price now, ${price(now)}.` };
    await once(() => plug.protect(id, st, tg), async () => { const p = (await plug.positions()).find(p => p.id === id); return p && same(p.stop, st) && (!tg || same(p.target, tg)); }, "Changed"); }); },
  limits: () => { const L = S.limits; ask(`<h2>Your limits</h2><p>Carcass won't let a trade through that breaks these. Trades you place in Vembit itself aren't stopped by them.</p><label>The most to lose on one trade, % of your account<input id="l-loss" inputmode="decimal" value="${L.lossPct}"></label><label>The most to lose in a day, % of your account<input id="l-day" inputmode="decimal" value="${L.dayLossPct}"></label><label>The most to borrow, times what you put up<input id="l-lev" inputmode="decimal" value="${L.maxLeverage}"></label>`, "Save my limits", async () => {
    const v = { lossPct: num(val("l-loss")), dayLossPct: num(val("l-day")), maxLeverage: num(val("l-lev")) }; if (Object.values(v).some(x => !(x > 0)) || v.lossPct > 100 || v.dayLossPct > 100) throw { say: "Each limit needs a number above 0, and percentages stop at 100." }; await doc("limits").set({ kind: "limits", ...v }); S.limits = TR.limits(v); $("#sure").close(); }); },
};
U.load = id => { const t = S.tickets.find(x => x.id === id); if (!t || t.status !== "prepared") return A.toast("That ticket has already been dealt with."); $("#side-sell").checked = t.side === "sell"; $("#side-buy").checked = t.side !== "sell"; for (const [i, k] of [["t-margin", "margin"], ["t-lev", "leverage"], ["t-stop", "stop"], ["t-target", "target"]]) $("#" + i).value = t[k] ?? ""; S.from = id; U.pick(t.symbol, true); $("#slip").scrollIntoView({ block: "center" }); };
U.start = async function start(app) {
  A = app; $ = A.$; put = A.put; plug = CX.plugs[PLUGS[0][0]](A.mcp); Object.assign(A.do, BTN);
  try { uid = A.user?.id ? String(await A.user.id() || "").replace(/[^\w-]/g, "") : ""; } catch { uid = ""; }
  A.db.collection(root()).onSnapshot(s => { const all = s.docs.map(d => ({ id: d.id, ...d.data() })); S.tickets = all.filter(x => x.kind === "ticket"); S.limits = TR.limits(all.find(x => x.id === "limits")); if (A.view === "trading") U.draw(); }, e => console.warn("tickets", e));
  $("#sureYes").addEventListener("click", U.press); for (const i of ["t-margin", "t-lev", "t-stop", "t-target", "side-buy", "side-sell"]) $("#" + i).addEventListener("input", () => { S.from = null; U.draw(); });
  const find = () => { const q = $("#market").value.toLowerCase().trim(), m = S.markets.filter(x => !q || `${x.symbol} ${x.name} ${x.kind}`.toLowerCase().includes(q)).slice(0, 40), el = $("#found"); el.hidden = false; put(el, m.map(x => `<button data-do="pick" data-id="${H(x.symbol)}">${H(x.name)} <span>${H(x.symbol)}${x.open ? "" : ", closed"}</span></button>`).join("") || `<p class="idle">Vembit doesn't offer that.</p>`); };
  $("#market").addEventListener("focus", e => { e.target.select(); $("#market").value = ""; find(); }); $("#market").addEventListener("input", find);
  document.addEventListener("pointerdown", e => { if (!e.target.closest("#pickbox") && !$("#found").hidden) { $("#found").hidden = true; $("#market").value = nameOf(S.sym); } });
  const ch = $("#chart"); ch.addEventListener("pointermove", e => U.hover?.(e.clientX - ch.getBoundingClientRect().left)); ch.addEventListener("pointerleave", () => { const g = $("#cross"); if (g) { g.setAttribute("hidden", ""); $("#tip").hidden = true; } });
  new ResizeObserver(() => { if (A.view === "trading" && U.on()) U.chart(); }).observe(ch); if (A.view === "trading") U.enter();
};
