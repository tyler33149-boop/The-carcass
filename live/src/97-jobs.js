// 97-jobs.js: the Jobs list (v61), under Work. Every job in one place: working, waiting, finished, stopped. Open one to
// see its brief, what the check found, its steps, its report and its files. "Try again" and "Take out of line" are the
// only things it writes.
const CX = window.CX = window.CX || {};
const J = CX.jobs = CX.jobs || {};
const H = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const FILTERS = [["all", "All"], ["running", "Working"], ["queued", "Waiting"], ["done", "Finished"], ["stopped", "Stopped"]];
const V = { filter: "all", open: "", n: 40, html: "" };
J.kind = t => ["running", "queued", "done"].includes(t.status) ? t.status : "stopped";
J.list = function list(tasks, filter, n) {
  const at = t => t.finishedAt || t.startedAt || t.createdAt || 0, rank = { running: 0, queued: 1, done: 2, stopped: 2 };
  const all = (tasks || []).filter(t => t && (filter === "all" || J.kind(t) === filter));
  return { total: all.length, rows: all.sort((a, b) => rank[J.kind(a)] - rank[J.kind(b)] || at(b) - at(a)).slice(0, n) };
};
J.state = t => t.status === "running" ? "Working" : t.status === "queued" ? (t.note ? `Waiting: ${t.note}` : "Waiting") : t.status === "done" ? "Finished" : t.status === "skipped" ? "Skipped" : t.status === "stopped" ? "Stopped by you" : "Couldn't finish";
J.canRetry = t => !["running", "queued", "done"].includes(t.status);
const G = () => { try { return { S, db }; } catch { return {}; } };
function row(t) {
  const T = CX.today, open = V.open === t.id, c = T.checked(t), b = t.brief || null, k = t.check || {};
  const when = t.finishedAt || t.startedAt || t.createdAt, dis = S.canWrite === false ? "disabled" : "";
  return `<li class="jb-${J.kind(t)}"><button class="jb-top" data-jbopen="${H(t.id)}" aria-expanded="${open}"><b>${H(T.title(t))}</b><small>${H(t.agent || "")}, ${H(new Date(when).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }))}</small><em class="${c ? c.cls : t.status === "done" ? "" : J.kind(t) === "stopped" ? "bad" : "warn"}">${H(c && t.status === "done" ? c.text : J.state(t).slice(0, 90))}</em></button>
    ${open ? `<div class="jb-in">
      ${t.ask ? `<h4>You asked</h4><p>${H(t.ask)}</p>` : ""}
      ${b && b.done.length ? `<h4>Done when</h4><ul class="jb-ck">${b.done.map((x, i) => `<li class="${k.met ? (k.met[i] ? "yes" : "no") : ""}">${H(x)}</li>`).join("")}</ul>` : ""}
      ${(k.missing || []).length ? `<h4>Still missing</h4><ul>${k.missing.map(x => `<li>${H(x)}</li>`).join("")}</ul>` : ""}
      ${(t.files || []).length ? `<h4>Files</h4><p>${t.files.map(H).join(", ")} <button class="linkish" data-goto="files">Open Downloads</button></p>` : ""}
      ${(t.trail || []).length ? `<h4>Steps</h4><ol>${t.trail.map(x => `<li>${H(x)}</li>`).join("")}</ol>` : ""}
      ${t.result ? `<h4>Report</h4><div class="jb-rep">${H(String(t.result).slice(0, 6000))}</div>` : ""}
      ${!t.ask ? `<h4>The job</h4><div class="jb-rep">${H(String(t.prompt || "").slice(0, 3000))}</div>` : ""}
      <div class="jb-btns">${J.canRetry(t) ? `<button class="act tiny" data-jbretry="${H(t.id)}" ${dis}>Try again</button>` : ""}${t.status === "queued" ? `<button class="ghost tiny" data-jbdrop="${H(t.id)}" ${dis}>Take out of line</button>` : ""}${t.status === "running" && S.running[t.agentId] ? `<button class="ghost tiny" data-stop="${H(t.agentId)}">Stop</button>` : ""}</div></div>` : ""}</li>`;
}
J.render = function render(force) {
  const root = document.getElementById("jobs"), { S: st } = G(); if (!root || root.hidden || !st || !st.loaded) return;
  const { total, rows } = J.list(st.tasks, V.filter, V.n);
  if (V.open && !rows.some(t => t.id === V.open)) { const t = st.tasks.find(x => x.id === V.open); if (t) rows.unshift(t); }
  const html = `<div class="jb"><div class="jb-f" role="group" aria-label="Show">${FILTERS.map(([id, l]) => `<button data-jbf="${id}" aria-pressed="${V.filter === id}">${l}</button>`).join("")}</div>
    ${rows.length ? `<ul class="jb-l">${rows.map(row).join("")}</ul>` : `<p class="td-empty">${V.filter === "all" ? "No jobs yet. Give the crew one on Home." : "None right now."}</p>`}
    ${total > V.n ? `<button class="ghost" data-jbmore>Show more (${total - V.n})</button>` : ""}</div>`;
  if (!force && html === V.html) return;
  const a = document.activeElement, key = root.contains(a) ? a.getAttribute("data-jbopen") : null, y = root.querySelector(".jb-rep")?.scrollTop || 0;
  V.html = html; root.innerHTML = html;
  if (y) { const r = root.querySelector(".jb-rep"); if (r) r.scrollTop = y; }
  if (key) root.querySelector(`[data-jbopen="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
};
J.open = function open(id) {
  V.open = id; V.filter = "all"; document.querySelector('#nav button[data-tab="jobs"]')?.click(); J.render(true);
  document.querySelector(`[data-jbopen="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center" });
};
J.retry = async function retry(id) {
  const t = S.tasks.find(x => x.id === id); if (!t || !J.canRetry(t) || S.canWrite === false) return false;
  await db.doc("tasks/" + id).update({ status: "queued", createdAt: Date.now(), notBefore: 0, retries: 0, retried: false, resumeN: (t.trail || []).length ? 1 : 0, cuts: 0, check: null, finishedAt: null, boost: true, forOwner: true, note: "you asked to try again" });
  return true;
};
J.init = function init() {
  const root = document.getElementById("jobs"), nav = document.getElementById("nav"); if (J._inited || !root || !nav) return; J._inited = true;
  root.addEventListener("click", async e => {
    const on = s => e.target.closest(s); let b;
    if ((b = on("[data-jbf]"))) { V.filter = b.dataset.jbf; V.n = 40; V.open = ""; return J.render(true); }
    if ((b = on("[data-jbopen]"))) { V.open = V.open === b.dataset.jbopen ? "" : b.dataset.jbopen; return J.render(true); }
    if (on("[data-jbmore]")) { V.n += 60; return J.render(true); }
    try {
      if ((b = on("[data-jbretry]"))) { b.disabled = true; if (await J.retry(b.dataset.jbretry)) { toast("Back in line."); if (!RUN.active && !RUN.paused) setTimeout(() => flow(1), 500); } }
      if ((b = on("[data-jbdrop]"))) { b.disabled = true; const t = S.tasks.find(x => x.id === b.dataset.jbdrop); if (t && t.status === "queued") { await db.doc("tasks/" + t.id).update({ status: "stopped", finishedAt: Date.now(), result: "You took this out of line." }); toast("Taken out of line."); } }
    } catch { toast("That didn't save. Try again."); b.disabled = false; }
  });
  nav.addEventListener("click", e => { if (e.target.closest('button[data-tab="jobs"]')) setTimeout(() => J.render(true), 0); });
  setInterval(() => J.render(), 3000);
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => J.init(), { once: true }); else J.init();
