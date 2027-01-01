// 87-today.js: the Today screen (v53), the app's home. One page that answers "what needs me, what came in, what did
// the crew do, and are the tools working", the way the leading AI-employee apps open (Lindy, Sintra, n8n agents,
// the SkillTree "company map" layouts): Waits for you, Last 24 hours, Agent log, Connected.
// Reads the page's own state (S, AUTO, CONN, openQuestions). It writes nothing itself: Approve and Deny are the page's
// own buttons (data-ap / data-d, handled by the page's click handler), and every "Open" button goes to the section
// that owns the item. The 3D city moved under World; the owner can make it the start screen again here.
const CX = window.CX = window.CX || {};
const T = CX.today = CX.today || {};
const H = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const DAY = 864e5;
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const money = n => "$" + (Math.round((Number(n) || 0) * 100) / 100).toLocaleString("en-CA", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const ago = (t, now) => { if (!t) return ""; const s = Math.max(0, (now - t) / 1000); return s < 60 ? "just now" : s < 3600 ? Math.round(s / 60) + "m ago" : s < 86400 ? Math.round(s / 3600) + "h ago" : Math.round(s / 86400) + "d ago"; };
const HOME_KEY = "carcass.home";

// Approval kinds the owner can settle with one tap here. The rest need a written answer, a price or a file, so
// "Open" takes them to Approvals, where the note box is.
const QUICK = new Set(["budget", "repeat", "checkpoint", "ability", "tool", "voiceover"]);
const KIND = { budget: "Daily job limit", repeat: "Run a job again?", checkpoint: "Autopilot check-in", listing: "Shop listing", issue: "A problem to talk through",
  tool: "Hook up a tool", ability: "Turn on a tool", trade: "Trade", voiceover: "Voiceover", web_action: "Browser action" };
T.QUICK = QUICK;

/* ---------- what is waiting on the owner: approvals, questions, trade orders, newest first ---------- */
T.waits = function waits(S, questions, now) {
  const out = [];
  for (const a of (S && S.approvals) || []) {
    if (!a || a.status !== "pending") continue;
    out.push({ type: "approval", id: a.id, label: KIND[a.kind] || (a.kind ? String(a.kind) : "Approval"), who: a.agent || "", text: a.summary || a.title || "Approval needed",
      detail: a.details || "", at: a.createdAt || 0, quick: QUICK.has(a.kind), go: "approvals" });
  }
  for (const q of questions || []) {
    if (!q) continue;
    const r = ((S && S.reports) || []).find(x => x && x.id === q.reportId);
    out.push({ type: "question", id: q.reportId + ":" + q.i, label: "Question", who: q.agent || "", text: q.q || q.text || "A question for you", detail: "", at: (r && r.createdAt) || 0, quick: false, go: "inbox" });
  }
  for (const o of (S && S.orders) || []) {
    if (!o || o.status !== "awaiting_owner") continue;
    out.push({ type: "order", id: o.id, label: "Trade order", who: o.agent || "", text: `${o.side || ""} ${o.symbol || ""}`.trim() || "Order waiting", detail: "", at: o.createdAt || 0, quick: false, go: "money" });
  }
  return out.sort((x, y) => (y.at || 0) - (x.at || 0));
};

/* ---------- the last 24 hours, in real dollars and finished work ---------- */
T.day = function day(S, now) {
  const since = now - DAY, d = new Date(now), monthStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const sales = ((S && S.sales) || []).filter(Boolean), tasks = ((S && S.tasks) || []).filter(Boolean), files = ((S && S.files) || []).filter(Boolean);
  const sum = list => list.reduce((n, x) => n + (Number(x.amount) || 0), 0);
  const fin = t => t.finishedAt || t.createdAt || 0;
  return {
    moneyIn: sum(sales.filter(x => (x.createdAt || 0) > since)),
    salesIn: sales.filter(x => (x.createdAt || 0) > since).length,
    monthIn: sum(sales.filter(x => (x.createdAt || 0) >= monthStart)),
    allIn: sum(sales), salesAll: sales.length,
    done: tasks.filter(t => t.status === "done" && fin(t) > since).length,
    failed: tasks.filter(t => t.status === "error" && fin(t) > since).length,
    files: files.filter(f => f.delivered && (f.deliveredAt || f.createdAt || 0) > since).length,
    running: tasks.filter(t => t.status === "running").length,
    queued: tasks.filter(t => t.status === "queued").length,
  };
};

/* ---------- what the crew finished, newest first ---------- */
T.log = function log(S, now, n = 8) {
  const since = now - DAY;
  return ((S && S.tasks) || []).filter(t => t && (t.status === "done" || t.status === "error") && (t.finishedAt || t.createdAt || 0) > since)
    .sort((a, b) => (b.finishedAt || b.createdAt || 0) - (a.finishedAt || a.createdAt || 0)).slice(0, n);
};

/* ---------- one sentence for the top of the page ---------- */
T.summary = function summary(nWait, d) {
  const need = nWait ? `${nWait} thing${nWait === 1 ? "" : "s"} need${nWait === 1 ? "s" : ""} you.` : "Nothing needs you right now.";
  const jobs = `${d.done} job${d.done === 1 ? "" : "s"} finished`;
  return `${need} ${money(d.moneyIn)} came in and ${jobs} in the last 24 hours.`;
};

/* ---------- start screen: Today (default) or the city ---------- */
T.home = () => { try { return window.localStorage.getItem(HOME_KEY) === "city" ? "city" : "today"; } catch { return "today"; } };
T.setHome = v => { try { window.localStorage.setItem(HOME_KEY, v === "city" ? "city" : "today"); } catch {} };

/* ---------- the page ---------- */
const P = () => { try { return { S, auto: typeof AUTO !== "undefined" ? AUTO : null }; } catch { return { S: null, auto: null }; } };
const qs = () => { try { return openQuestions(); } catch { return []; } };
const canWrite = S => !S || S.canWrite !== false;
let built = false, lastHtml = "", lastHead = "";

function connRows() {
  let status = null, hasMcp = false, web = "";
  try { hasMcp = !!mcp; } catch {}
  try { if (hasMcp) loadConnStatus(); } catch {}
  try { status = CONN.status; } catch {}
  try { web = webProblemNow() || ""; } catch {}
  if (!hasMcp) return { rows: [], note: "Tools work when this page is open in claude.ai or the desktop app.", web };
  if (!status) return { rows: [], note: "Checking your tools…", web };
  const label = v => v === "connected" ? ["Working", "ok"] : v === "needs_reauth" ? ["Sign in again", "bad"] : ["Asks the first time", "warn"];
  const rows = Object.keys(status).sort().map(k => { const [t, c] = label(status[k]); return { name: k, text: t, cls: c }; });
  return { rows, note: rows.length ? "" : "No tools are added to this page yet.", web };
}

function waitItem(w, S) {
  const dis = canWrite(S) ? "" : "disabled";
  const btns = w.type === "approval" && w.quick
    ? `<button class="act tiny" data-ap="${H(w.id)}" data-d="approved" ${dis}>Approve</button><button class="ghost tiny" data-ap="${H(w.id)}" data-d="denied" ${dis}>Deny</button>`
    : `<button class="ghost tiny" data-goto="${H(w.go)}">${w.type === "question" ? "Answer" : w.type === "approval" ? "Review" : "Open"}</button>`;
  return `<li class="td-w td-${H(w.type)}"><div class="td-wtop"><span class="td-tag">${H(w.label)}</span><small>${H(w.who)}${w.who ? " · " : ""}${H(ago(w.at, Date.now()))}</small></div>
    <b>${H(clip(w.text, 160))}</b>${w.detail ? `<p>${H(clip(w.detail, 220))}</p>` : ""}<div class="td-btns">${btns}</div></li>`;
}

T.render = function render(force) {
  const root = document.getElementById("today"); if (!root) return;
  const { S: st, auto } = P(), now = Date.now();
  const waits = st ? T.waits(st, qs(), now) : [];
  const badge = document.getElementById("todayBadge");
  if (badge) { const t = waits.length ? String(waits.length) : ""; if (badge.textContent !== t) badge.textContent = t; if (badge.hidden !== !t) badge.hidden = !t; }
  if (root.hidden) return;
  if (!st || !st.loaded) { if (!built) root.innerHTML = `<div class="td"><p class="muted">Loading your station…</p></div>`; return; }
  let fresh = false;
  if (!document.getElementById("tdMain")) {   // v64: the box and the crew card are drawn once, so a refresh never touches what the owner is typing
    root.innerHTML = `<div class="td"><div id="tdHead"></div>${T.askTop()}<div id="tdWeek"></div><div id="tdMain" class="td-main"></div></div>`; lastHtml = lastHead = ""; fresh = true;
  }
  T.askPaint(fresh); try { window.CX?.week?.paint?.(waits.length); } catch (e) { console.warn("week", e); }
  const d = T.day(st, now), log = T.log(st, now), conn = connRows();
  let lines = []; try { lines = window.CX?.lines?.stats?.(st, now) || []; } catch {}
  const date = new Date(now).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  const autoLine = auto ? (auto.on ? `Autopilot on, ${auto.left} runs left` : "Autopilot off") : "";
  const crewLine = [autoLine, d.running ? `${d.running} running` : "", d.queued ? `${d.queued} queued` : ""].filter(Boolean).join(" · ");
  const tiles = [["Money in", money(d.moneyIn), d.salesIn ? `${d.salesIn} sale${d.salesIn === 1 ? "" : "s"}` : "No sales", d.moneyIn > 0 ? "ok" : ""],
    ["Jobs finished", d.done, "", d.done ? "ok" : ""], ["Files delivered", d.files, "", ""], ["Jobs failed", d.failed, d.failed ? "See Command center" : "", d.failed ? "bad" : ""]];
  const top = `<div class="td-head"><div><p class="td-date">${H(date)}</p><h2>Today</h2><p class="td-sum">${H(T.summary(waits.length, d))}</p></div>
    <label class="td-home">Start on <select id="tdHome" aria-label="Start screen"><option value="today"${T.home() === "today" ? " selected" : ""}>Today</option><option value="city"${T.home() === "city" ? " selected" : ""}>City</option></select></label></div>`;
  const html = `${lines.length ? `<section class="td-lines" aria-label="Money lines">${lines.map(l => `<div class="td-line td-l-${H(l.id)}"><div class="td-lh"><b>${H(l.name)}</b><small>${H(l.where)}</small></div>
    <div class="td-lnum"><b>${H(money(l.monthIn))}</b><span>this month${l.sales ? ` · ${l.sales} sale${l.sales === 1 ? "" : "s"}` : ""}</span></div>
    <p>${l.jobs} job${l.jobs === 1 ? "" : "s"} done this week${l.running ? ` · ${l.running} in progress` : ""}${l.waiting ? ` · <b>${l.waiting} waiting for you</b>` : ""}</p>
    <button class="ghost tiny" data-tdplay="${H(l.playbook)}">Start a playbook</button></div>`).join("")}</section>` : ""}
  <div class="td-grid">
    <section class="td-card td-wait" aria-labelledby="tdWaitH"><div class="td-ch"><h3 id="tdWaitH">Waits for you</h3><span>${waits.length ? `${waits.length} waiting` : "All clear"}</span></div>
      ${waits.length ? `<ul class="td-ws">${waits.slice(0, 12).map(w => waitItem(w, st)).join("")}</ul>${waits.length > 12 ? `<p class="td-more">${waits.length - 12} more in <button class="linkish" data-goto="approvals">Approvals</button> and <button class="linkish" data-goto="inbox">Inbox</button></p>` : ""}`
        : `<p class="td-empty">Nothing needs you. The crew asks here before anything touches money, accounts or the public.</p>`}</section>
    <div class="td-side">
      <section class="td-card" aria-labelledby="tdDayH"><div class="td-ch"><h3 id="tdDayH">Last 24 hours</h3><button class="linkish" data-goto="money">Money</button></div>
        <div class="td-tiles">${tiles.map(([l, v, s, c]) => `<div class="td-tile ${c}"><b>${H(v)}</b><span>${H(l)}</span>${s ? `<small>${H(s)}</small>` : ""}</div>`).join("")}</div>
        <p class="td-foot">${d.salesAll ? `This month ${H(money(d.monthIn))} · all time ${H(money(d.allIn))} from ${d.salesAll} sale${d.salesAll === 1 ? "" : "s"}` : "No sales logged yet. Log one in Money when it comes in."}</p></section>
      <section class="td-card" aria-labelledby="tdConnH"><div class="td-ch"><h3 id="tdConnH">Connected</h3><button class="linkish" data-goto="armory">Armory</button></div>
        ${conn.rows.length ? `<ul class="td-conn">${conn.rows.map(r => `<li><span>${H(r.name)}</span><em class="${r.cls}">${H(r.text)}</em></li>`).join("")}</ul>` : ""}
        ${conn.note ? `<p class="td-empty">${H(conn.note)}</p>` : ""}${conn.web ? `<p class="td-warn">Web search paused: ${H(clip(conn.web, 140))}</p>` : ""}
        <p class="td-foot">The crew works while this page or the desktop app is open${window.CX?.cloud ? ", and on the cloud shift while it's closed" : ""}.</p></section>
      ${(() => { try { return window.CX?.cloud?.card?.(window.CX.cloud.cfg(), now, canWrite(st)) || ""; } catch { return ""; } })()}
    </div>
    <section class="td-card td-log" aria-labelledby="tdLogH"><div class="td-ch"><h3 id="tdLogH">Agent log</h3><span>${H(crewLine)}</span><button class="linkish" data-goto="command">Full log</button></div>
      ${log.length ? `<ol class="td-ev">${log.map(t => `<li class="${t.status === "error" ? "bad" : ""}"><time>${H(new Date(t.finishedAt || t.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }))}</time><b>${H(t.agent || "?")}</b><span>${H(clip(t.status === "error" ? "Failed: " + (t.result || t.error || t.prompt) : (t.result || t.prompt), 150))}</span></li>`).join("")}</ol>`
        : `<p class="td-empty">No finished jobs in the last 24 hours. Give the crew an order in Crew, or turn on Autopilot.</p>`}</section>
  </div>`;
  const head = document.getElementById("tdHead"), main = document.getElementById("tdMain");
  if (top !== lastHead && !head.contains(document.activeElement)) { lastHead = top; head.innerHTML = top; }
  built = true; if (!force && html === lastHtml) return;
  const i = main.contains(document.activeElement) ? [...main.querySelectorAll("button,input,select")].indexOf(document.activeElement) : -1;
  lastHtml = html; main.innerHTML = html;
  if (i >= 0) main.querySelectorAll("button,input,select")[i]?.focus({ preventScroll: true });
};

T.init = function init() {
  if (T._inited) return; T._inited = true;
  const root = document.getElementById("today"), nav = document.getElementById("nav");
  if (!root || !nav) return;
  root.addEventListener("change", e => { if (e.target.id === "tdHome") { T.setHome(e.target.value); try { toast(e.target.value === "city" ? "The app will open on the City." : "The app will open on Today."); } catch {} } });
  // Approve or Deny here: the page's own handler does the work; redraw soon after so the item leaves the list
  root.addEventListener("click", e => {
    if (e.target.closest("[data-ap]")) setTimeout(() => T.render(true), 600);
    const pb = e.target.closest("[data-tdplay]"); if (pb) { try { window.CX.features.openRecipes(pb.dataset.tdplay || undefined); } catch {} }
  });
  T.askInit(root);
  nav.addEventListener("click", e => { if (e.target.closest('button[data-tab="today"]')) setTimeout(() => T.render(true), 0); });
  setInterval(() => T.render(), 3000);
  // open on Today unless the owner picked the City, the page is a TV display, or a preview link names a world
  let world = false; try { world = new URLSearchParams(location.search).has("world"); } catch {}
  const onCity = () => { const b = nav.querySelector('button[data-tab][aria-selected="true"]'); return !b || b.dataset.tab === "city"; };
  if (T.home() === "today" && !world && !document.body.classList.contains("display") && onCity()) nav.querySelector('button[data-tab="today"]')?.click();
  T.render(true);
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => T.init(), { once: true }); else T.init();
(CX.features = CX.features || {}).extraActions = (CX.features.extraActions || []).concat([
  () => ({ kind: "Action", label: "Today: what needs you, what came in, what the crew did", run: () => document.querySelector('#nav button[data-tab="today"]')?.click() }),
]);
