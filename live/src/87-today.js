// 87-today.js: Home (v53, rebuilt in v61). Top to bottom: one sentence on how things stand, the box where the owner says
// what they want (CX.brief turns it into a job), what needs their yes, who is working on what, what is finished, and
// this month's money. It writes nothing itself: Approve and Deny are the page's own buttons (data-ap / data-d), and the
// box hands the text to CX.brief. The box is drawn once and only the rest refreshes, so typing is never interrupted.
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
    out.push({ type: "question", id: q.reportId + ":" + q.i, label: "Question", who: q.agent || "", text: q.more?.q || q.q || q.text || "A question for you", detail: "", at: (r && r.createdAt) || 0, quick: false, go: "inbox" });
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

/* ---------- who is working, on what, and which step they are on ---------- */
T.bench = function bench(S, now, steps) {
  const list = ((S && S.tasks) || []).filter(t => t && t.status === "running").sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
  return list.map(t => { const own = (steps || {})[t.agentId] || t.trail || [];
    return { id: t.id, agentId: t.agentId, agent: t.agent || "", job: T.title(t), step: clip(own[own.length - 1] || "Reading the job", 110), mins: Math.max(0, Math.round((now - (t.startedAt || now)) / 60e3)) }; });
};
T.line = S => { const all = (S && S.tasks) || [], own = all.filter(t => t && t.status === "queued"), prio = t => (t.boost ? 0 : 1);
  return CX.first ? CX.first.order(own, all, prio) : own.sort((a, b) => prio(a) - prio(b) || (a.createdAt || 0) - (b.createdAt || 0)); };

// A job's name in a few words: the brief's goal, the owner's own words, or the first line of the job.
T.title = function title(t) {
  const first = String((t && (t.brief && t.brief.goal || t.ask)) || (t && t.prompt) || "").split("\n").map(x => x.trim()).find(x => x && !/^\[/.test(x)) || "Job";
  return clip(first.replace(/^(CONTENT|TASK|GOAL):\s*/i, "").replace(/^QUALITY CHECKS?, round (\d+)\/\d+, for (.+?)['’]s work\.?.*/i, "Test $2’s work, round $1"), 110);
};
// What the check found, in words the owner can act on. null = this job had no "done when" list.
T.checked = function checked(t) {
  const c = t && t.check; if (!c) return null;
  return c.state === "ok" ? { cls: "ok", text: "Checked, all there" } : c.state === "short" ? { cls: "bad", text: `Missing ${(c.missing || []).length || 1} thing${(c.missing || []).length > 1 ? "s" : ""}` }
    : c.state === "fixing" ? { cls: "warn", text: "Sent back to fix" } : c.state === "team" ? { cls: "", text: "With the team" } : { cls: "", text: "Not checked" };
};

/* ---------- one sentence for the top of the page ---------- */
T.summary = function summary(nWait, d) {
  const need = nWait ? `${nWait} thing${nWait === 1 ? " needs" : "s need"} you` : "Nothing needs you";
  const work = d.running ? `${d.running} ${d.running === 1 ? "agent is" : "agents are"} working` : d.done ? `${d.done} job${d.done === 1 ? "" : "s"} finished since yesterday` : "the crew is free";
  return `${need}. ${work[0].toUpperCase()}${work.slice(1)}.`;
};

/* ---------- start screen: Today (default) or the city ---------- */
T.home = () => { try { return window.localStorage.getItem(HOME_KEY) === "city" ? "city" : "today"; } catch { return "today"; } };
T.setHome = v => { try { window.localStorage.setItem(HOME_KEY, v === "city" ? "city" : "today"); } catch {} };

/* ---------- the page ---------- */
const P = () => { try { return { S, auto: typeof AUTO !== "undefined" ? AUTO : null }; } catch { return { S: null, auto: null }; } };
const qs = () => { try { return openQuestions(); } catch { return []; } };
const canWrite = S => !S || S.canWrite !== false;
let built = false, lastHtml = "";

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

const portrait = (id, name) => {   // the crew's own pixel faces, the same ones as in Live
  try { const a = S.agents.find(x => x.id === id) || S.agents.find(x => x.name === name); if (!a) return `<span class="td-face"></span>`;
    const dept = deptOf(a), M = CX.myc, col = DEPTS[dept][1];
    return `<span class="td-face" style="--who:${H(col)}">${M.sprite(M.classOf({ apex: a.tier === "apex", support: a.support, listing: a.listing, dept }), col, a.name)}</span>`;
  } catch { return `<span class="td-face"></span>`; }
};
function waitItem(w, S) {
  const dis = canWrite(S) ? "" : "disabled";
  const btns = w.type === "approval" && w.quick
    ? `<button class="act tiny" data-ap="${H(w.id)}" data-d="approved" ${dis}>Approve</button><button class="ghost tiny" data-ap="${H(w.id)}" data-d="denied" ${dis}>Deny</button>`
    : `<button class="act tiny" data-goto="${H(w.go)}">${w.type === "question" ? "Answer" : w.type === "approval" ? "Review" : "Open"}</button>`;
  return `<li class="td-w">${portrait("", w.who)}<div><b>${H(clip(w.text, 160))}</b><p>${H(w.label)}${w.who ? ` from ${H(w.who)}` : ""}, ${H(ago(w.at, Date.now()))}${w.detail ? `. ${H(clip(w.detail, 200))}` : ""}</p></div><div class="td-btns">${btns}</div></li>`;
}

/* ---------- the box where the owner says what they want ---------- */
// a starter opens the conversation; it doesn't start work: [label, the owner's request in their words, the first question, choices]
T.STARTS = [["Make something to sell", "Make something to sell", "What do you want to sell, and who would buy it? A rough idea is enough.", ["I need ideas"]],
  ["Plan a week of posts", "Plan a week of posts", "What are the posts for, and where will you post them?", []],
  ["Build a website", "Build a website", "Who is the website for, and what should people do when they land on it?", []]];
function askShell() {
  return `<form class="td-ask" id="tdAsk" aria-label="Give the crew a job"><label for="tdText">Tell the crew what you want done</label>
    <textarea id="tdText" rows="3" maxlength="4000" placeholder="Write a one-page price sheet for gutter cleaning that I can hand to customers"></textarea>
    <div class="td-askrow"><span class="td-starts">${T.STARTS.map(([l], i) => `<button type="button" class="ghost tiny" data-tdstart="${i}">${l}</button>`).join("")}<button type="button" class="linkish" data-tdplay="">All playbooks</button></span>
      <button class="act" id="tdGo">Give it to the crew</button></div><div id="tdSay" aria-live="polite"></div></form>`;
}
T.say = function say(b) {   // what the box answers: thinking, one question, sent, or what went wrong
  if (!b) return "";
  const talk = (b.talk || []).filter(x => !x.fix), said = talk.length ? `<dl class="td-talk">${talk.map(x => `<dt>${H(x.q)}</dt><dd>${H(x.a)}</dd>`).join("")}</dl>` : "";
  if (b.phase === "thinking") return `${said}<p class="td-think">${(b.talk || []).length ? "Thinking about what you said…" : "Reading your request…"}</p>`;
  const list = (h, xs) => xs && xs.length ? `<h4>${h}</h4><ul>${xs.map(x => `<li>${H(x)}</li>`).join("")}</ul>` : "", warn = b.error ? `<p class="td-warn">${H(b.error)}</p>` : "";
  if (b.phase === "ask" && b.question) return `${said}<div class="td-q"><b>${H(b.question.text)}</b>${(b.question.choices || []).length ? `<div class="td-choices">${b.question.choices.map(c => `<button type="button" class="ghost" data-tdans="${H(c)}">${H(c)}</button>`).join("")}</div>` : ""}
    <div class="td-own"><input id="tdOwn" aria-label="Your answer" placeholder="${(b.question.choices || []).length ? "Or type your answer" : "Type your answer"}"><button type="button" class="act tiny" data-tdown>Answer</button></div>
    <div class="td-own">${b.draft ? `<button type="button" class="linkish" data-tdskip>Start with what you have</button>` : ""}<button type="button" class="linkish" data-tdreset>Start over</button></div>${warn}</div>`;
  if (b.phase === "confirm" && b.draft) { const d = b.draft; return `<div class="td-q td-ok"><b>Here's what I understood</b><p>${H(d.heard || d.goal)}</p>
    <h4>First, you get</h4><p>${H(d.goal)}</p>${list("It's done when", d.done)}${list("I'm assuming", d.assumed)}
    ${d.mission ? `<h4>The whole crew will work toward</h4><p>${H(d.mission)}</p>` : ""}
    ${(d.drop || []).length ? `<label class="td-drop"><input type="checkbox" id="tdDrop" checked> Take ${d.drop.length === 1 ? "this waiting job" : `these ${d.drop.length} waiting jobs`} out of line, because this replaces ${d.drop.length === 1 ? "it" : "them"}</label><ul>${d.drop.map(x => `<li>${H(x.agent ? x.agent + ": " : "")}${H(x.title)}</li>`).join("")}</ul>` : ""}
    <div class="td-own"><button type="button" class="act" data-tdyes>Yes, start</button><button type="button" class="linkish" data-tdreset>Start over</button></div>
    <div class="td-own"><input id="tdFix" aria-label="What to change" placeholder="Not quite? Say what to change"><button type="button" class="ghost tiny" data-tdfix>Change it</button></div>${warn}</div>`; }
  if (b.error) return `<p class="td-warn">${H(b.error)}</p>`;
  if (b.sent) return `<p class="td-sent"><b>${H(b.sent.agent)} has it.</b> ${H(b.sent.goal)}${(b.sent.assumed || []).length ? ` I assumed: ${H(b.sent.assumed.join("; "))}.` : ""}</p>`;
  return "";
};
let saidKey = "";
function paintAsk() {
  const B = CX.brief, b = B && B.state, box = document.getElementById("tdSay"); if (!box || !b) return;
  const go = document.getElementById("tdGo"), key = T.say(b), text = document.getElementById("tdText");
  if (key !== saidKey) { saidKey = key; box.innerHTML = key; if (text && b.phase === "idle" && !b.error && (b.sent || !b.text)) text.value = ""; if (text && b.phase !== "idle" && b.text) text.value = b.text;
    if (b.phase === "ask" && b.talk?.length) document.getElementById("tdOwn")?.focus({ preventScroll: true }); }
  if (go) go.disabled = b.phase !== "idle" || S.canWrite === false;
  if (text) text.readOnly = b.phase !== "idle";
  const row = document.querySelector("#tdAsk .td-askrow"); if (row) row.hidden = b.phase !== "idle";   // one thing at a time
}

T.render = function render(force) {
  const root = document.getElementById("today"); if (!root) return;
  const { S: st, auto } = P(), now = Date.now();
  const waits = st ? T.waits(st, qs(), now) : [];
  const badge = document.getElementById("todayBadge");
  if (badge) { const t = waits.length ? String(waits.length) : ""; if (badge.textContent !== t) badge.textContent = t; if (badge.hidden !== !t) badge.hidden = !t; }
  if (root.hidden) return;
  if (!st || !st.loaded) { if (!built) root.innerHTML = `<div class="td"><p class="muted">Loading your crew…</p></div>`; return; }
  if (!document.getElementById("tdMain")) {   // the box is drawn once, so a refresh never touches what the owner is typing
    root.innerHTML = `<div class="td"><h2 class="td-sum" id="tdSum"></h2><div id="tdWeek"></div>${askShell()}<div id="tdMain"></div></div>`; lastHtml = saidKey = ""; built = true;
  }
  const d = T.day(st, now), conn = connRows(), bench = T.bench(st, now, st.logs), line = T.line(st), log = T.log(st, now, 40).filter(t => !t.fixOf && !/^(curiosity|wander|expedition)/.test(t.source || "")).slice(0, 6);
  const isMine = t => !CX.first || CX.first.mine(t, st.tasks), mine = line.filter(isMine).length, held = (st.tasks || []).some(t => t.status === "running" && isMine(t));
  const sum = document.getElementById("tdSum"), head = T.summary(waits.length, d); if (sum.dataset.s !== head) { sum.dataset.s = head; sum.innerHTML = head.split(/(?<=\.) /).map(x => `<span>${H(x)}</span>`).join(" "); }
  paintAsk(); CX.week?.paint?.(waits.length);
  let lines = []; try { lines = window.CX?.lines?.stats?.(st, now) || []; } catch {}
  let paused = ""; try { paused = RUN.paused || ""; } catch {}
  const live = canWrite(st) ? "" : "disabled", broken = conn.rows.filter(r => r.cls === "bad");
  const trouble = [broken.length ? `${broken.map(r => r.name).join(" and ")} need${broken.length === 1 ? "s" : ""} you to sign in again.` : "", conn.web ? `Web search is paused: ${clip(conn.web, 140)}` : ""].filter(Boolean);
  const html = `${trouble.length ? `<p class="td-trouble">${H(trouble.join(" "))} <button class="linkish" data-goto="armory">Check the tools</button></p>` : ""}
  <div class="td-grid">
    <section class="td-need${waits.length ? " has" : ""}" aria-labelledby="tdWaitH"><h3 id="tdWaitH">Needs your yes</h3>
      ${waits.length ? `<ul class="td-ws">${waits.slice(0, 5).map(w => waitItem(w, st)).join("")}</ul>${waits.length > 5 ? `<button class="linkish" data-goto="approvals">See all ${waits.length}</button>` : ""}`
        : `<p class="td-empty">Nothing right now. The crew asks here before it spends, posts, publishes or contacts anyone.</p>`}</section>
    <section class="td-bench" aria-labelledby="tdBenchH"><div class="td-ch"><h3 id="tdBenchH">On the bench</h3>
        ${auto ? `<label class="td-auto"><input type="checkbox" id="tdAuto" ${auto.on ? "checked" : ""} ${live}> Keep working on its own</label>` : ""}</div>
      ${paused ? `<p class="td-warn">${H(paused)} <button class="act tiny" id="resumeRun">Resume</button></p>` : ""}
      ${bench.length ? `<ul class="td-bs">${bench.map(b => `<li>${portrait(b.agentId, b.agent)}<div><b>${H(b.agent)}</b><p>${H(b.job)}</p><p class="td-step">${H(b.step)}${b.mins ? `, ${b.mins} min in` : ""}</p></div></li>`).join("")}</ul>`
        : `<p class="td-empty">${line.length ? "Nobody is working yet." : "Nobody is working. Type a job above to start."}</p>`}
      ${line.length ? `<p class="td-next"><b>${line.length} waiting.</b> Next: ${H(T.title(line[0]))} ${!bench.length && !(auto && auto.on) && !paused ? `<button class="act tiny" id="tdStart" ${live}>Start the line</button>` : ""} <button class="linkish" data-goto="jobs">See the line</button></p>` : ""}
      ${mine < line.length && (mine || held) ? `<p class="td-foot">Your work goes first. ${line.length - mine} of the crew's own idea${line.length - mine === 1 ? "" : "s"} wait${line.length - mine === 1 ? "s" : ""} until it's done.</p>` : ""}
      ${auto && auto.on ? `<p class="td-foot">${auto.left} runs left before it stops and asks you.</p>` : ""}</section>
    <section class="td-done" aria-labelledby="tdDoneH"><div class="td-ch"><h3 id="tdDoneH">Finished</h3><button class="linkish" data-goto="jobs">All jobs</button></div>
      ${log.length ? `<ul class="td-fs">${log.map(t => { const c = T.checked(t); return `<li class="${t.status === "error" ? "bad" : ""}"><button data-tdjob="${H(t.id)}">${portrait(t.agentId, t.agent)}<span><b>${H(T.title(t))}</b><small>${t.status === "error" ? `${H(t.agent || "")} couldn't finish it` : H(t.agent || "")}, ${H(ago(t.finishedAt || t.createdAt, now))}${(t.files || []).length ? `, ${H(t.files.slice(0, 2).join(", "))}` : ""}</small></span>${c ? `<em class="${c.cls}">${H(c.text)}</em>` : ""}</button></li>`; }).join("")}</ul>`
        : `<p class="td-empty">Nothing in the last 24 hours.</p>`}</section>
    ${lines.length ? `<section class="td-money" aria-labelledby="tdMoneyH"><div class="td-ch"><h3 id="tdMoneyH">${H(money(d.monthIn))} this month</h3><button class="linkish" data-goto="money">Open Money</button></div>
      <table><tbody>${lines.map(l => `<tr><th scope="row"><button class="linkish" data-tdplay="${H(l.playbook)}" title="Start a playbook for this">${H(l.name)}</button></th><td>${H(money(l.monthIn))}</td><td>${l.jobs ? `${l.jobs} job${l.jobs === 1 ? "" : "s"} this week` : "no jobs this week"}</td></tr>`).join("")}</tbody></table></section>` : ""}
    <div class="td-low">${(() => { try { return window.CX?.cloud?.card?.(window.CX.cloud.cfg(), now, canWrite(st)) || ""; } catch { return ""; } })()}
      <label class="td-home">Open the app on <select id="tdHome" aria-label="Start screen"><option value="today"${T.home() === "today" ? " selected" : ""}>Home</option><option value="city"${T.home() === "city" ? " selected" : ""}>City</option></select></label></div>
  </div>`;
  if (!force && html === lastHtml) return;
  const main = document.getElementById("tdMain");
  if (main.contains(document.activeElement) && document.activeElement.tagName === "SELECT") return;   // never pull a list away mid-choice
  const focus = main.contains(document.activeElement) ? [...main.querySelectorAll("button,input")].indexOf(document.activeElement) : -1;
  lastHtml = html; main.innerHTML = html;
  if (focus >= 0) main.querySelectorAll("button,input")[focus]?.focus({ preventScroll: true });
};

T.init = function init() {
  if (T._inited) return; T._inited = true;
  const root = document.getElementById("today"), nav = document.getElementById("nav");
  if (!root || !nav) return;
  const send = () => { const B = CX.brief, v = document.getElementById("tdText")?.value || ""; if (B && v.trim()) B.submit(v); };
  const answer = a => { const B = CX.brief, b = B.state; if (b.question && a.trim()) { const q = b.question.text; b.phase = "idle"; B.submit(b.text, { q, a: a.trim() }); } };
  const correct = a => { const B = CX.brief, b = B.state; if (b.phase === "confirm" && a.trim()) { b.phase = "idle"; B.submit(b.text, { q: `You played it back as: "${b.draft.heard || b.draft.goal}" Is that right?`, a: a.trim(), fix: true }); } };
  root.addEventListener("submit", e => { e.preventDefault(); if (CX.brief?.state.phase === "idle") send(); });
  root.addEventListener("keydown", e => {
    if (e.target.id === "tdOwn" && e.key === "Enter") { e.preventDefault(); answer(e.target.value); }
    if (e.target.id === "tdFix" && e.key === "Enter") { e.preventDefault(); correct(e.target.value); }
    if (e.target.id === "tdText" && e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (CX.brief?.state.phase === "idle") send(); }
  });
  root.addEventListener("change", e => {
    if (e.target.id === "tdHome") { T.setHome(e.target.value); try { toast(e.target.value === "city" ? "The app will open on the City." : "The app will open on Home."); } catch {} }
    if (e.target.id === "tdAuto") { try { AUTO.on = e.target.checked; AUTO.blockedAt = 0; if (AUTO.on && AUTO.left <= 0) AUTO.left = 25; saveAuto(); if (AUTO.on) flow(0);
      toast(AUTO.on ? "The crew keeps working while this page is open." : "Running jobs finish, then the crew stops."); } catch {} T.render(true); }
  });
  root.addEventListener("click", e => {
    const on = s => e.target.closest(s);
    if (on("[data-ap]") || on("#resumeRun")) setTimeout(() => T.render(true), 600);
    if (on("#tdStart")) { try { flow(12); } catch {} setTimeout(() => T.render(true), 400); }
    const c = on("[data-tdans]"); if (c) answer(c.dataset.tdans);
    if (on("[data-tdown]")) answer(document.getElementById("tdOwn")?.value || "");
    if (on("[data-tdskip]")) { const b = CX.brief.state; if (b.phase === "ask" && b.draft) CX.brief.send(b.text, b.draft, b.talk); }
    if (on("[data-tdfix]")) correct(document.getElementById("tdFix")?.value || "");
    if (on("[data-tdyes]")) CX.brief.confirm(document.getElementById("tdDrop")?.checked !== false);
    if (on("[data-tdreset]")) { CX.brief.reset(); document.getElementById("tdText")?.focus(); }
    const st = on("[data-tdstart]"); if (st && CX.brief.state.phase === "idle") { const [, text, question, choices] = T.STARTS[+st.dataset.tdstart]; CX.brief.open({ text, question, choices }); document.getElementById("tdOwn")?.focus(); }
    const j = on("[data-tdjob]"); if (j) CX.jobs?.open?.(j.dataset.tdjob);
    const pb = on("[data-tdplay]"); if (pb) { try { window.CX.features.openRecipes(pb.dataset.tdplay || undefined); } catch {} }
  });
  CX.brief?.restore?.();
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
  () => ({ kind: "Action", label: "Home: what needs you, who is working, what is finished", run: () => document.querySelector('#nav button[data-tab="today"]')?.click() }),
]);
