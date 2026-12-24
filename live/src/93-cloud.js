// 93-cloud.js: the cloud shift (v60), so the crew keeps working while this page is closed.
//
// Tyler, 19 Dec 2026: "make this bot system really thrive". The crew runs in this page, so it stopped whenever the page
// was closed: after 12 Dec it sat idle for a week with jobs waiting, and every waiting job then went stale.
// The cloud shift is a scheduled Claude session (CLOUDSHIFT.md, tools/cloudshift.py) that wakes every few hours,
// reads this page's database, does a handful of the crew's real jobs as the agent each belongs to, and writes the
// results back the way this page writes them. This module is the page's half of the deal:
//   - a heartbeat (settings/presence) so the cloud never works while the page is open and running the crew itself;
//   - jobs the cloud has claimed (status running, by "cloud") are left alone: not re-queued as interrupted, and
//     counted as in flight;
//   - work first: free time (wanders, expeditions, the studio, the wiki, curious breaks) waits while production jobs
//     are queued, so it never takes a lane from real work;
//   - a Cloud shift card on Today: on/off, how many jobs a shift may take, and what the last shifts did and left for
//     the owner.
// Pure helpers (isFree, cloudHeld, workWaiting, summary, card) take their data as arguments so
// tests/test_live_cloud.py runs them in node; the glue reads the page's globals when called.
const CX = window.CX = window.CX || {};
const K = CX.cloud = CX.cloud || {};
const H = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const G = () => { try { return { S, db }; } catch { return { S: null, db: null }; } };

K.BEAT = 2 * 60e3;              // the page's heartbeat
K.PRESENCE_MS = 12 * 60e3;      // the cloud treats a heartbeat older than this as "page closed" (tools/cloudshift.py)
K.MAX_CHOICES = [3, 6, 10];     // jobs per shift
K.FREE = /^(curiosity|wander|studio|expedition|library|wiki|gallery|webstudio|free)/i;
K.FREE_PROMPT = /^(FREE TIME|WIKI DAY)/i;

/* ---------- pure helpers ---------- */
K.isFree = t => !!t && (K.FREE.test(String(t.source || "")) || K.FREE_PROMPT.test(String(t.prompt || "")));
// a job a cloud shift is working on right now
K.cloudHeld = (t, now) => !!t && t.status === "running" && t.by === "cloud" && (t.cloudUntil || 0) > now;
// production work is waiting for a lane (so free time waits)
K.workWaiting = (tasks, now, isHeld) => (tasks || []).some(t => t && t.status === "queued" && !K.isFree(t) && (t.notBefore || 0) <= now && !(isHeld && isHeld(t)));
const agoText = (t, now) => { const s = Math.max(0, (now - t) / 1000); return s < 90 ? "just now" : s < 3600 ? Math.round(s / 60) + " min ago" : s < 86400 ? Math.round(s / 3600) + " h ago" : Math.round(s / 86400) + " d ago"; };
K.summary = function summary(cfg, now) {
  const c = cfg || {}, runs = Array.isArray(c.runs) ? c.runs : [];
  const on = c.on !== false, running = (c.runningUntil || 0) > now;
  const since = runs.filter(r => r && r.at > now - 864e5);
  const jobs = since.reduce((n, r) => n + (r.jobs || []).length, 0), files = since.reduce((n, r) => n + (r.jobs || []).reduce((m, j) => m + (j.files || []).length, 0), 0);
  const needs = [...new Set(since.flatMap(r => r.needsYou || []))];
  const line = !on ? "Off. The crew only works while this page is open."
    : running ? "A cloud shift is working right now."
    : c.lastRun ? `Last shift ${agoText(c.lastRun, now)}. In the last 24 hours: ${jobs} job${jobs === 1 ? "" : "s"}, ${files} file${files === 1 ? "" : "s"}.`
    : c.scheduled ? "Scheduled. The first shift runs within a few hours of closing this page."
    : "Not scheduled yet. Ask Claude to schedule the cloud shift, then the crew keeps working while this page is closed.";
  return { on, running, line, jobs, files, needs, max: Number(c.maxJobs) || 6, runs: runs.slice(0, 3) };
};
K.card = function card(cfg, now, canWrite) {
  const s = K.summary(cfg, now), dis = canWrite ? "" : "disabled";
  const runs = s.runs.map(r => `<li><time>${H(agoText(r.at, now))}</time><span>${(r.jobs || []).length ? (r.jobs || []).slice(0, 4).map(j => `<b>${H(j.agent || "?")}</b> ${H(clip(j.what, 70))}`).join("; ") : H(r.note || "nothing to do")}</span></li>`).join("");
  return `<section class="td-card td-cloud" aria-labelledby="tdCloudH"><div class="td-ch"><h3 id="tdCloudH">Cloud shift</h3>
      <label class="td-cs"><input type="checkbox" data-cloud="on" ${s.on ? "checked" : ""} ${dis}> ${s.on ? "On" : "Off"}</label></div>
    <p class="td-cl">${H(s.line)}</p>
    ${s.needs.length ? `<p class="td-warn">Left for you: ${H(clip(s.needs.join(" · "), 260))}</p>` : ""}
    ${runs ? `<ol class="td-ev td-cruns">${runs}</ol>` : ""}
    <p class="td-foot">Up to <select data-cloud="max" aria-label="Jobs per cloud shift" ${dis}>${K.MAX_CHOICES.map(n => `<option value="${n}"${n === s.max ? " selected" : ""}>${n}</option>`).join("")}</select> jobs a shift.
      Free time and anything that publishes, spends or contacts people still waits for you.</p></section>`;
};

/* ---------- glue ---------- */
const st8 = (K.state = K.state || { cfg: null, tab: Math.random().toString(36).slice(2, 10), timer: 0 });
K.cfg = () => st8.cfg || {};
K.workFirst = function workFirst() {   // free-time modules ask this before queuing a break
  try { return K.workWaiting(S.tasks, Date.now(), t => { try { return typeof held === "function" && held(t); } catch { return false; } }); } catch { return false; }
};
K.beat = async function beat() {
  const { S: st, db } = G(); if (!st || !db || !st.loaded || !st.canWrite) return;
  try { await db.doc("settings/presence").set({ at: Date.now(), tab: st8.tab }); } catch {}
};
async function loadCfg() {
  const { db } = G(); if (!db) return;
  try { const d = await db.doc("settings/cloudshift").get(); st8.cfg = d.exists ? { ...d.data() } : {}; } catch {}
}
K.set = async function set(patch) {
  const { db } = G(); if (!db) return;
  await loadCfg();
  st8.cfg = { ...K.cfg(), ...patch, updatedAt: Date.now() };
  await db.doc("settings/cloudshift").set(st8.cfg);
  try { CX.today?.render?.(true); } catch {}
};
K.init = function init() {
  if (K._on) return; K._on = true;
  const start = () => { const { S: st } = G(); if (!st || !st.loaded) return setTimeout(start, 3000); K.beat(); loadCfg().then(() => { try { CX.today?.render?.(true); } catch {} }); };
  setTimeout(start, 4000);
  st8.timer = setInterval(() => { K.beat(); loadCfg(); }, K.BEAT);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") K.beat(); });
  document.addEventListener("change", async e => {
    const el = e.target && e.target.closest && e.target.closest("[data-cloud]"); if (!el) return;
    try {
      if (el.dataset.cloud === "on") { await K.set({ on: !!el.checked }); toast(el.checked ? "Cloud shift on: the crew keeps working while this page is closed." : "Cloud shift off: the crew only works while this page is open."); }
      if (el.dataset.cloud === "max") { await K.set({ maxJobs: Number(el.value) || 6 }); toast(`A cloud shift takes up to ${el.value} jobs.`); }
    } catch (err) { try { toast("Couldn't save that: " + clip(err && err.message, 80)); } catch {} }
  });
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => K.init(), { once: true }); else K.init();
