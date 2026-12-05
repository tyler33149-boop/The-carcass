// 85-command.js: the Command center (v38). One page that shows what the whole operation is doing.
// Modelled on the operator views of the leading agent platforms (Mission Control-style boards, LangSmith,
// AgentOps, Langfuse): a live pulse, a "needs you" queue (human in the loop), a status board
// (queued, running, done, failed), failures grouped by cause with one-tap retry, every team at a glance,
// per-agent stats, an append-only activity log with filters, and a finance panel that keeps real
// dollars apart from the crew's points. Reads the page's own state (S, ORG); writes only when the
// owner presses Retry (a fresh copy of the failed job, via the page's addTask).
const CX = window.CX = window.CX || {};
const C = CX.cmd = CX.cmd || {};
const H = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const NOW = () => Date.now(), DAY = 864e5;
const ago = t => { if (!t) return ""; const s = Math.max(0, (NOW() - t) / 1000); return s < 60 ? Math.round(s) + "s" : s < 3600 ? Math.round(s / 60) + "m" : s < 86400 ? Math.round(s / 3600) + "h" : Math.round(s / 86400) + "d"; };
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const money = n => "$" + (Math.round(n * 100) / 100).toLocaleString("en-CA", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const g = () => { try { return { S, db }; } catch { return { S: null, db: null }; } };
const STATE = { team: "", status: "", q: "", pipe: null, pipeAt: 0, built: false };

/* ---------- who is on which team: walk each agent's boss chain up to a manager ---------- */
function teams(S) {
  const by = new Map(), byName = new Map(S.agents.map(a => [a.name, a]));
  const managerOf = a => { let x = a, guard = 0; while (x && guard++ < 8) { if (x.rank === "manager") return x; if (x.rank === "overseer" || x.tier === "apex") return null; x = byName.get(x.boss); } return null; };
  for (const a of S.agents) {
    if (a.retired) continue;
    const m = a.rank === "manager" ? a : managerOf(a);
    const key = m ? m.name : (a.rank === "overseer" || a.tier === "apex" || a.support) ? "Command" : "Unassigned";   // the support crew (Floater, Wrench) sits with Command
    if (!by.has(key)) by.set(key, { key, manager: m, area: m?.orgArea || (key === "Command" ? "Atlas, the overseers and the support crew" : "No manager yet"), division: m?.orgDivision || (key === "Command" ? "command" : ""), agents: [] });
    by.get(key).agents.push(a);
  }
  const divName = id => { try { return (ORG.find(d => d.id === id) || {}).name || (id === "command" ? "Command" : "Other"); } catch { return id || "Other"; } };
  const list = [...by.values()].sort((x, y) => (x.key === "Command" ? -1 : y.key === "Command" ? 1 : 0) || String(x.division).localeCompare(String(y.division)) || x.key.localeCompare(y.key));
  for (const t of list) t.divisionName = divName(t.division);
  return list;
}
const teamOfAgent = (list, name) => (list.find(t => t.agents.some(a => a.name === name)) || {}).key || "";

/* ---------- what needs the owner (human in the loop) ---------- */
function needsYou(S) {
  const out = [];
  try { for (const a of S.approvals.filter(a => a.status === "pending")) out.push({ kind: "Approval", who: a.agent || "", text: a.title || a.what || a.summary || a.action || "Approval needed", at: a.createdAt, go: "approvals" }); } catch {}
  try { for (const r of S.reports) for (const q of r.questions || []) if (qOpen(q) && forOwner(q) && !(q.heldUntil > NOW())) out.push({ kind: "Question", who: r.agent || "", text: q.q || q.text || q.question || String(q), at: r.createdAt, go: "inbox" }); } catch {}
  try { for (const o of S.orders.filter(o => o.status === "awaiting_owner")) out.push({ kind: "Trade order", who: o.agent || "", text: `${o.side || ""} ${o.symbol || ""}`.trim() || "Order waiting", at: o.createdAt, go: "money" }); } catch {}
  return out.sort((a, b) => (b.at || 0) - (a.at || 0));
}

/* ---------- failures grouped by cause ---------- */
const cause = t => clip(String(t.result || t.error || "Unknown").replace(/^\[?Something went wrong\. Try again\.\s*\(?/i, "").replace(/tools\[\d+\]/g, "tools[n]").replace(/\d{3,}/g, "#").replace(/[\])]+$/, ""), 110);

/* ---------- the sales pipeline file, if Sterling or the crew keeps one ---------- */
async function loadPipe(S) {
  if (NOW() - STATE.pipeAt < 60000) return; STATE.pipeAt = NOW();
  try {
    const f = (S.files || []).find(x => /^sales-pipeline\.md$/i.test(x.name || "")); if (!f) { STATE.pipe = null; return; }
    const body = await fileBody(f), text = typeof body === "string" ? body : (body?.content || "");
    const rows = text.split("\n").filter(l => /^\s*\|/.test(l) && !/^\s*\|\s*[-:| ]+\|\s*$/.test(l)).slice(1);
    let total = 0, deals = 0, won = 0;
    for (const r of rows) { const m = r.match(/\$\s?([\d,]+(?:\.\d+)?)|([\d,]{3,})\s?CAD/i); if (m) { total += Number((m[1] || m[2]).replace(/,/g, "")) || 0; deals++; } if (/deposit paid|signed|won/i.test(r)) won++; }
    STATE.pipe = { deals: deals || rows.length, total, won, at: f.createdAt, by: f.agent };
  } catch { STATE.pipe = null; }
}

/* ---------- the page ---------- */
function shell(root) {
  root.innerHTML = `<div class="cmd">
  <div class="cmd-head"><div><h2>Command center</h2><p>Everything the crew is doing, live. Tap any agent or job to open it.</p></div><div class="cmd-live"><i></i>Live</div></div>
  <div class="cmd-pulse" id="cmdPulse"></div>
  <div class="cmd-grid2"><div class="cmd-card" id="cmdNeeds"></div><div class="cmd-card" id="cmdMoney"></div></div>
  <div class="cmd-card"><div class="cmd-ch"><h3>Job board</h3><span class="cmd-sub">Queued and running now, plus the last 24 hours</span></div><div class="cmd-board" id="cmdBoard"></div></div>
  <div class="cmd-card"><div class="cmd-ch"><h3>Teams</h3><span class="cmd-sub">Who is on what, by division</span></div><div class="cmd-teams" id="cmdTeams"></div></div>
  <div class="cmd-grid2"><div class="cmd-card" id="cmdFails"></div><div class="cmd-card" id="cmdAgents"></div></div>
  <div class="cmd-card"><div class="cmd-ch"><h3>Activity log</h3><div class="cmd-filters">
    <select id="cmdFTeam" aria-label="Team"><option value="">All teams</option></select>
    <select id="cmdFStatus" aria-label="Status"><option value="">All events</option><option value="queued">Queued</option><option value="started">Started</option><option value="done">Finished</option><option value="error">Failed</option></select>
    <input id="cmdFQ" type="search" placeholder="Search jobs and agents" aria-label="Search"></div></div><div class="cmd-log" id="cmdLog"></div></div>
</div>`;
  root.querySelector("#cmdFTeam").addEventListener("change", e => { STATE.team = e.target.value; C.render(true); });
  root.querySelector("#cmdFStatus").addEventListener("change", e => { STATE.status = e.target.value; C.render(true); });
  root.querySelector("#cmdFQ").addEventListener("input", e => { STATE.q = e.target.value.trim().toLowerCase(); C.render(true); });
  root.addEventListener("click", async e => {
    const ag = e.target.closest("[data-cagent]"); if (ag) { try { selectAgent(ag.dataset.cagent, true); document.querySelector('#nav button[data-tab="city"]')?.click(); } catch {} return; }
    const go = e.target.closest("[data-cgo]"); if (go) { document.querySelector(`#nav button[data-tab="${go.dataset.cgo}"]`)?.click(); return; }
    const rt = e.target.closest("[data-cretry]"); if (rt) {
      const { S } = g(); const t = S.tasks.find(x => x.id === rt.dataset.cretry), a = t && S.agents.find(x => x.id === t.agentId || x.name === t.agent);
      if (!t || !a) return; rt.disabled = true; rt.textContent = "Queued";
      try { await addTask(a, t.prompt, "owner", 0); try { toast(`Re-queued for ${a.name}.`); } catch {} } catch (err) { rt.disabled = false; rt.textContent = "Retry"; try { toast("Couldn't re-queue: " + (err?.message || err)); } catch {} }
    }
  });
  STATE.built = true;
}

const card = (t, S, extra = "") => `<div class="cmd-job st-${H(t.status)}"><div class="cmd-job-top"><button class="cmd-who" data-cagent="${H(t.agentId || "")}">${H(t.agent || "?")}</button><span>${ago(t.finishedAt || t.startedAt || t.createdAt)}</span></div>
  <div class="cmd-job-txt">${H(clip(t.status === "error" ? cause(t) : t.status === "done" ? (t.result || t.prompt) : t.prompt, 140))}</div>${extra}</div>`;

C.render = function render(force) {
  const root = document.getElementById("command"); if (!root || root.hidden) return;
  const { S } = g(); if (!S || !S.agents) { root.innerHTML = `<p class="muted">Loading the crew…</p>`; return; }
  if (!STATE.built || !root.querySelector(".cmd")) shell(root);
  const T = S.tasks || [], since = NOW() - DAY, list = teams(S);
  const running = T.filter(t => t.status === "running"), queued = T.filter(t => t.status === "queued");
  const done24 = T.filter(t => t.status === "done" && (t.finishedAt || t.createdAt) > since), fail24 = T.filter(t => t.status === "error" && (t.finishedAt || t.createdAt) > since);
  const durs = done24.filter(t => t.startedAt && t.finishedAt).map(t => (t.finishedAt - t.startedAt) / 1000);
  const avg = durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : 0, rate = done24.length + fail24.length ? Math.round(100 * done24.length / (done24.length + fail24.length)) : null;
  const needs = needsYou(S);
  const files24 = (S.files || []).filter(f => (f.createdAt || 0) > since).length;
  let auto = ""; try { auto = AUTO.on ? `Autopilot on · ${AUTO.left} runs left` : "Autopilot off"; } catch {}
  const pulse = [["Running now", running.length, "run"], ["Queued", queued.length, ""], ["Needs you", needs.length, needs.length ? "warn" : ""], ["Done (24h)", done24.length, "ok"],
    ["Failed (24h)", fail24.length, fail24.length ? "bad" : ""], ["Success rate", rate == null ? "–" : rate + "%", rate != null && rate < 80 ? "bad" : "ok"], ["Avg run", avg ? (avg < 90 ? avg + "s" : Math.round(avg / 60) + "m") : "–", ""], ["Files (24h)", files24, ""]];
  document.getElementById("cmdPulse").innerHTML = pulse.map(([l, v, c]) => `<div class="cmd-kpi ${c}"><b>${H(v)}</b><span>${H(l)}</span></div>`).join("") + `<div class="cmd-auto">${H(auto)}</div>`;
  // needs you
  document.getElementById("cmdNeeds").innerHTML = `<div class="cmd-ch"><h3>Needs you</h3><span class="cmd-sub">${needs.length ? needs.length + " waiting" : "Nothing waiting"}</span></div>` +
    (needs.length ? `<ul class="cmd-needs">${needs.slice(0, 8).map(n => `<li><span class="cmd-tag">${H(n.kind)}</span><div><b>${H(clip(n.text, 110))}</b><small>${H(n.who)} · ${ago(n.at)} ago</small></div><button class="ghost tiny" data-cgo="${n.go}">Open</button></li>`).join("")}</ul>` : `<p class="cmd-empty">The crew isn't waiting on you. Approvals, questions and trade orders land here first.</p>`);
  // money: real dollars kept apart from points
  if (STATE.built) loadPipe(S);
  const sales = S.sales || [], monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const allIn = sales.reduce((n, x) => n + (Number(x.amount) || 0), 0), monthIn = sales.filter(x => x.createdAt >= monthStart).reduce((n, x) => n + (Number(x.amount) || 0), 0);
  const points = S.agents.reduce((n, a) => n + (Number(a.wallet) || 0), 0), P = STATE.pipe;
  document.getElementById("cmdMoney").innerHTML = `<div class="cmd-ch"><h3>Money</h3><span class="cmd-sub">Real dollars only, unless marked</span></div>
  <div class="cmd-money"><div><span>Collected this month</span><b>${money(monthIn)}</b></div><div><span>Collected all time</span><b>${money(allIn)}</b><small>${sales.length} sale${sales.length === 1 ? "" : "s"} logged</small></div>
  <div><span>Sales pipeline</span><b>${P ? money(P.total) : "–"}</b><small>${P ? `${P.deals} deals${P.won ? `, ${P.won} won` : ""} · sales-pipeline.md, ${ago(P.at)} ago` : "No sales-pipeline.md yet (Sterling builds it)"}</small></div>
  <div class="pts"><span>Crew points (not money)</span><b>${points.toLocaleString("en-CA")}</b><small>The crew's internal economy</small></div></div>
  <div class="cmd-row"><button class="ghost tiny" data-cgo="money">Log a sale</button><button class="ghost tiny" data-cgo="economy">Crew economy</button></div>`;
  // job board
  const col = (name, items, cls, extraFn) => `<div class="cmd-col ${cls}"><div class="cmd-colh"><b>${name}</b><span>${items.length}</span></div>${items.slice(0, 10).map(t => card(t, S, extraFn ? extraFn(t) : "")).join("") || `<p class="cmd-empty">None</p>`}${items.length > 10 ? `<p class="cmd-more">+${items.length - 10} more</p>` : ""}</div>`;
  document.getElementById("cmdBoard").innerHTML = col("Queued", queued, "q") + col("Running", running, "r") + col("Done", done24.sort((a, b) => (b.finishedAt || 0) - (a.finishedAt || 0)), "d") +
    col("Failed", fail24.sort((a, b) => (b.finishedAt || 0) - (a.finishedAt || 0)), "f", t => `<button class="ghost tiny" data-cretry="${H(t.id)}">Retry</button>`);
  // teams
  const busy = a => S.running?.[a.id] ? "run" : queued.some(t => t.agentId === a.id) ? "q" : "";
  let lastDiv = "";
  document.getElementById("cmdTeams").innerHTML = list.map(t => {
    const ids = new Set(t.agents.map(a => a.id)), tt = T.filter(x => ids.has(x.agentId));
    const r = tt.filter(x => x.status === "running").length, q = tt.filter(x => x.status === "queued").length, d = tt.filter(x => x.status === "done" && (x.finishedAt || 0) > since).length, f = tt.filter(x => x.status === "error" && (x.finishedAt || 0) > since).length;
    const now = tt.filter(x => x.status === "running").map(x => `<div class="cmd-now"><b>${H(x.agent)}</b> ${H(clip(x.prompt, 90))}</div>`).join("");
    const lastF = (S.files || []).filter(fl => t.agents.some(a => a.name === fl.agent)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
    const div = t.divisionName !== lastDiv ? `<div class="cmd-div">${H(t.divisionName)}</div>` : ""; lastDiv = t.divisionName;
    return div + `<div class="cmd-team"><div class="cmd-team-h"><div><b>${H(t.key === "Command" ? "Command" : t.area)}</b><small>${t.manager ? "Manager: " + H(t.manager.name) : H(t.area)}</small></div>
      <div class="cmd-mini"><span class="r" title="running">${r}</span><span title="queued">${q}</span><span class="ok" title="done 24h">${d}</span><span class="${f ? "bad" : ""}" title="failed 24h">${f}</span></div></div>
      <div class="cmd-people">${t.agents.map(a => `<button class="cmd-p ${busy(a)}" data-cagent="${H(a.id)}" title="${H(a.listing || "")}"><i></i>${H(a.name)}</button>`).join("")}</div>
      ${now || `<div class="cmd-now idle">${q ? q + " job" + (q === 1 ? "" : "s") + " waiting" : "Idle"}</div>`}
      ${lastF ? `<div class="cmd-file">Latest file: <b>${H(lastF.name)}</b> · ${H(lastF.agent)} · ${ago(lastF.createdAt)} ago</div>` : ""}</div>`;
  }).join("");
  // failures grouped by cause
  const groups = new Map(); for (const t of fail24) { const k = cause(t); groups.set(k, (groups.get(k) || []).concat(t)); }
  document.getElementById("cmdFails").innerHTML = `<div class="cmd-ch"><h3>Failures by cause</h3><span class="cmd-sub">Last 24 hours</span></div>` +
    (groups.size ? `<ul class="cmd-causes">${[...groups.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 6).map(([k, v]) => `<li><b>${v.length}×</b><div>${H(k)}<small>${H([...new Set(v.map(x => x.agent))].slice(0, 5).join(", "))}</small></div></li>`).join("")}</ul>` : `<p class="cmd-empty">No failures in the last 24 hours.</p>`);
  // per-agent stats (7 days)
  const wk = NOW() - 7 * DAY, stats = new Map();
  for (const t of T) { if ((t.createdAt || 0) < wk || !["done", "error"].includes(t.status)) continue; const s = stats.get(t.agent) || { runs: 0, fail: 0, secs: 0, n: 0, last: 0, id: t.agentId }; s.runs++; if (t.status === "error") s.fail++; if (t.startedAt && t.finishedAt) { s.secs += (t.finishedAt - t.startedAt) / 1000; s.n++; } s.last = Math.max(s.last, t.finishedAt || 0); stats.set(t.agent, s); }
  const rows = [...stats.entries()].sort((a, b) => b[1].runs - a[1].runs).slice(0, 12);
  document.getElementById("cmdAgents").innerHTML = `<div class="cmd-ch"><h3>Agents this week</h3><span class="cmd-sub">Runs, failures, speed</span></div>` + (rows.length ? `<table class="cmd-tbl"><thead><tr><th>Agent</th><th>Runs</th><th>Failed</th><th>Avg</th><th>Last</th></tr></thead><tbody>${rows.map(([n, s]) => `<tr><td><button class="cmd-who" data-cagent="${H(s.id)}">${H(n)}</button></td><td>${s.runs}</td><td class="${s.fail ? "bad" : ""}">${s.fail}</td><td>${s.n ? Math.round(s.secs / s.n) + "s" : "–"}</td><td>${ago(s.last)}</td></tr>`).join("")}</tbody></table>` : `<p class="cmd-empty">No finished runs this week.</p>`);
  // activity log: events from the jobs, newest first
  const sel = document.getElementById("cmdFTeam"), opts = ["", ...list.map(t => t.key)];
  if (sel.options.length !== opts.length) sel.innerHTML = opts.map(k => `<option value="${H(k)}">${k ? H(k === "Command" ? "Command" : (list.find(t => t.key === k)?.area || k)) : "All teams"}</option>`).join(""), sel.value = STATE.team;
  const ev = [];
  for (const t of T) {
    if ((t.createdAt || 0) < NOW() - 3 * DAY) continue;
    ev.push({ at: t.createdAt, kind: "queued", t }); if (t.startedAt) ev.push({ at: t.startedAt, kind: "started", t });
    if (t.finishedAt && ["done", "error"].includes(t.status)) ev.push({ at: t.finishedAt, kind: t.status, t });
  }
  const want = ev.filter(e => (!STATE.status || e.kind === STATE.status) && (!STATE.team || teamOfAgent(list, e.t.agent) === STATE.team) &&
    (!STATE.q || (e.t.agent + " " + e.t.prompt + " " + (e.t.result || "")).toLowerCase().includes(STATE.q))).sort((a, b) => b.at - a.at).slice(0, 80);
  const label = { queued: "queued", started: "started", done: "finished", error: "failed" };
  document.getElementById("cmdLog").innerHTML = want.length ? want.map(e => `<div class="cmd-ev ${e.kind}"><time>${new Date(e.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time><span class="cmd-dot"></span>
    <button class="cmd-who" data-cagent="${H(e.t.agentId || "")}">${H(e.t.agent)}</button><em>${label[e.kind]}</em><span class="cmd-evt">${H(clip(e.kind === "error" ? cause(e.t) : e.kind === "done" ? (e.t.result || e.t.prompt) : e.t.prompt, 150))}</span><small>${H(e.t.source || "")}</small></div>`).join("") : `<p class="cmd-empty">No events match.</p>`;
};

C.init = function init() {
  if (C._inited) return; C._inited = true;
  setInterval(() => C.render(), 3000);
  document.getElementById("nav")?.addEventListener("click", e => { if (e.target.closest('button[data-tab="command"]')) setTimeout(() => C.render(true), 0); });
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => C.init()); else C.init();
(CX.features = CX.features || {}).extraActions = (CX.features.extraActions || []).concat([
  () => ({ kind: "Action", label: "Command center: everything the crew is doing", run: () => document.querySelector('#nav button[data-tab="command"]')?.click() }),
]);
