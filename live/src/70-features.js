// 70-features.js: owner features for the live station (v31).
//   1 Briefing: "while you were away", shown when you come back after 30+ minutes.
//   2 Playbooks: one tap queues a chain of jobs across departments; each step reads the files the steps before it saved.
//   3 Schedules: repeat a job every day, every weekday or once a week (queued while the station is open, or caught up on
//     the next visit within a day).
//   4 Search palette: Ctrl/Cmd+K, "/" or the magnifier in the header jumps to sections, agents, files and actions.
//   5 Sky: day and night follow your clock (or pin day or night); see 20-render-atmosphere.js.
//   6 Follow cam: tap an agent in the city, then "Follow" keeps the camera on them as they walk.
//   7 Backup and restore: the whole station as one JSON file (secrets removed), and back.
//   8 Welcome tour: a short first-visit guide (again any time from the palette).
// It uses the page's own globals at call time (S, db, addTask, post, toast, downloads, selectAgent, scanCollection,
// deptOf, isLead, DEPTS, HQ) and never throws into the page.
const CX = window.CX = window.CX || {};
const F = CX.features = CX.features || {};

const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const H = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const P = () => { try { return { st: S, db, can: !!(S && S.canWrite) }; } catch { return { st: null, db: null, can: false }; } };
const hq = () => { try { return HQ; } catch { return null; } };
const say = m => { try { toast(m); } catch { console.log(m); } };
const tab = id => document.querySelector(`#nav button[data-tab="${id}"]`)?.click();
const agentsArr = () => { try { return S.agents || []; } catch { return []; } };
const tasksArr = () => { try { return S.tasks || []; } catch { return []; } };
const deptOfA = a => { try { return deptOf(a); } catch { return a.department || "command"; } };
const leadOf = a => { try { return isLead(a); } catch { return false; } };
const deptName = d => { try { return DEPTS[d][0]; } catch { return d; } };
const atlas = () => agentsArr().find(a => a.tier === "apex") || agentsArr()[0];
const up = a => { try { return !(typeof unavailable === "function" && unavailable(a)); } catch { return true; } };
const pickAgent = dept => { const all = agentsArr(), A = all.filter(up).length ? all.filter(up) : all; return A.find(a => deptOfA(a) === dept && leadOf(a)) || A.find(a => deptOfA(a) === dept) || atlas(); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- a small modal used by every feature ---------- */
function modal(title, html, { wide = false, onClose = null, cls = "" } = {}) {
  closeModal(true);
  const wrap = document.createElement("div");
  wrap.className = "cxf-scrim" + (cls ? " " + cls : ""); wrap.id = "cxfModal";
  wrap.innerHTML = `<div class="cxf-modal${wide ? " wide" : ""}" role="dialog" aria-modal="true" aria-label="${H(title)}"><div class="cxf-head"><h3>${H(title)}</h3><button class="ghost tiny cxf-x" type="button" aria-label="Close">✕</button></div><div class="cxf-body">${html}</div></div>`;
  wrap.addEventListener("click", e => { if (e.target === wrap || e.target.closest(".cxf-x")) closeModal(); });
  document.body.appendChild(wrap); F._onClose = onClose;
  return wrap.querySelector(".cxf-body");
}
function closeModal(silent) {
  const m = document.getElementById("cxfModal"); if (!m) return;
  m.remove(); const fn = F._onClose; F._onClose = null;
  if (!silent && fn) try { fn(); } catch {}
}
F.closeModal = closeModal;

/* ---------- 1 Briefing ---------- */
const SEEN = "carcass.lastSeen";
const markSeen = () => ls.set(SEEN, Date.now());
function briefingData(since) {
  const T = tasksArr(), fin = t => t.finishedAt || t.updatedAt || 0;
  const done = T.filter(t => t.status === "done" && fin(t) > since), failed = T.filter(t => t.status === "failed" && fin(t) > since);
  const files = [], delivered = [];
  try { for (const e of Object.values(S.fileIdx || {})) { if ((e.createdAt || 0) > since) files.push(e); if ((e.deliveredAt || 0) > since) delivered.push(e); } } catch {}
  const badge = id => { const b = document.getElementById(id); return b && !b.hidden ? parseInt(b.textContent, 10) || 0 : 0; };
  const by = {}; for (const t of done) by[t.agent] = (by[t.agent] || 0) + 1;
  return { done, failed, files, delivered, inbox: badge("inBadge"), approvals: badge("apBadge"),
    queued: T.filter(t => t.status === "queued").length, top: Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3) };
}
function showBriefing(since, auto) {
  since = since || ls.get(SEEN + ".prev", Date.now() - 864e5);
  const d = briefingData(since), hrs = (Date.now() - since) / 36e5;
  const away = hrs >= 48 ? `${Math.round(hrs / 24)} days` : hrs >= 1 ? `${Math.round(hrs)} h` : `${Math.max(1, Math.round(hrs * 60))} min`;
  const quiet = !d.done.length && !d.failed.length && !d.files.length && !d.inbox && !d.approvals;
  if (auto && quiet) return false;
  const stat = (n, label) => `<div class="cxf-stat${n ? "" : " zero"}"><b>${n}</b><span>${label}</span></div>`;
  const body = modal(`While you were away · ${away}`, `
    <div class="cxf-stats">${stat(d.done.length, "jobs finished")}${stat(d.failed.length, "jobs failed")}${stat(d.files.length, "new files")}${stat(d.delivered.length, "moved to the Outbox")}${stat(d.inbox, "in your inbox")}${stat(d.approvals, "waiting for approval")}</div>
    ${d.top.length ? `<p class="muted small">Busiest: ${d.top.map(([n, c]) => `${H(n)} (${c})`).join(", ")}</p>` : ""}
    ${d.files.length ? `<h4>Newest files</h4><ul class="cxf-list">${d.files.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 5).map(f => `<li>${H(f.name)} <span class="muted small">by ${H(f.agent || "the crew")}</span></li>`).join("")}</ul>` : ""}
    ${d.failed.length ? `<h4>Needs a look</h4><ul class="cxf-list">${d.failed.slice(0, 4).map(t => `<li>${H(t.agent)}: ${H(String(t.prompt || "").slice(0, 90))}</li>`).join("")}</ul>` : ""}
    ${quiet ? `<p class="muted">It was quiet while you were gone.${d.queued ? ` ${d.queued} jobs are waiting in the queue.` : ""}</p>` : ""}
    <div class="row cxf-actions">${d.inbox ? `<button class="act" data-go="inbox">Open Inbox</button>` : ""}${d.approvals ? `<button class="ghost" data-go="approvals">Approvals</button>` : ""}${d.files.length ? `<button class="ghost" data-go="files">Downloads</button>` : ""}<button class="ghost" data-ok>Got it</button></div>`);
  body.addEventListener("click", e => { const b = e.target.closest("[data-go],[data-ok]"); if (!b) return; closeModal(); if (b.dataset.go) tab(b.dataset.go); });
  return true;
}
function waitData(fn, tries = 0) {
  const ok = (() => { try { return !!db && Array.isArray(S.agents) && Array.isArray(S.tasks); } catch { return false; } })();
  if (ok && (agentsArr().length || tries > 12)) { setTimeout(fn, 1500); return; }
  if (tries < 45) setTimeout(() => waitData(fn, tries + 1), 1000);
}
function initBriefing(skipAuto) {
  const last = ls.get(SEEN, 0);
  ls.set(SEEN + ".prev", last || Date.now()); markSeen();
  setInterval(() => { if (document.visibilityState === "visible") markSeen(); }, 60e3);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { markSeen(); return; }
    const prev = ls.get(SEEN, 0);
    if (prev && Date.now() - prev > 30 * 60e3) { ls.set(SEEN + ".prev", prev); setTimeout(() => showBriefing(prev, true), 900); }
    markSeen();
  });
  if (!skipAuto && last && Date.now() - last > 30 * 60e3) waitData(() => { if (!document.getElementById("cxfModal")) showBriefing(last, true); });
}

/* ---------- 2 Playbooks ---------- */
// [department, instruction, file type ("md" | "html" | "none" for a report to the owner)]
const PLAYBOOKS = [
  { id: "launch", name: "Launch a product", note: "Research, offer, landing page, launch plan, brief.", ask: "What are you launching?", steps: [
    ["research", "Research the market for {topic}: who buys it, the top 5 competitors with their prices, and the gap we can win. Save it as {file}.", "md"],
    ["product", "Using the research, write the offer for {topic}: who it is for, the promise, what is included, price tiers and a guarantee. Save it as {file}.", "md"],
    ["marketing", "Write a one-page landing page for {topic} from the offer (headline, sub-headline, benefits, proof, FAQ, call to action) as one complete HTML file. Save it as {file}.", "html"],
    ["marketing", "Plan the launch of {topic}: 14 days of posts (channel, hook, copy), 3 email drafts and 10 places to share it. Drafts only: post nothing. Save it as {file}.", "md"],
    ["command", "Review every file from this recipe and report to the owner: what is ready, what needs the owner, and the first 3 actions.", "none"]] },
  { id: "weekly", name: "Weekly review", note: "Money, finished work, risks and next week's plan.", ask: "Anything to focus on? (optional)", steps: [
    ["finance", "Summarise this week's money: sales, spend, wallet balances, trades and anything unusual. Focus: {topic}. Save it as {file}.", "md"],
    ["research", "Summarise what the crew finished this week (files, jobs, decisions) and what stalled. Save it as {file}.", "md"],
    ["command", "From the earlier files, report the weekly review to the owner: wins, risks, numbers and next week's plan with owners.", "none"]] },
  { id: "competitor", name: "Study a competitor", note: "Product, pricing, marketing and where we can win.", ask: "Which competitor (name or website)?", steps: [
    ["research", "Research {topic}: product, pricing, audience, positioning and reviews (good and bad). Save it as {file}.", "md"],
    ["marketing", "From the research, tear down how {topic} markets itself (channels, offers, messaging) and where we can beat it. Save it as {file}.", "md"],
    ["command", "Turn the teardown into 5 concrete moves for us, ranked by impact and effort, and report them to the owner.", "none"]] },
  { id: "content", name: "Content week", note: "7 days of posts and 2 short video scripts.", ask: "What topic or product?", steps: [
    ["research", "Find what people ask and share about {topic}: 15 questions, 10 trending angles and 5 myths. Save it as {file}.", "md"],
    ["marketing", "Write 7 days of social posts about {topic} from the research: platform, hook, caption, hashtags and an image idea for each. Drafts only. Save it as {file}.", "md"],
    ["marketing", "Write 2 short video scripts (30-45 seconds) about {topic}, with shots and on-screen text. Save it as {file}.", "md"]] },
  { id: "leads", name: "Find leads", note: "Ideal customer, 20 prospects, outreach drafts (nothing is sent).", ask: "Who do you sell to? (e.g. plumbers in Toronto)", steps: [
    ["research", "Define the ideal customer for: {topic}. Where they gather online, what they pay for and their buying triggers. Save it as {file}.", "md"],
    ["research", "List 20 real prospects that fit (business name, website, why they fit) using web research. Save it as {file}.", "md"],
    ["marketing", "Write a short, personal outreach draft for each prospect (an email and a DM). Drafts only: send nothing. Save it as {file}.", "md"]] },
  { id: "game", name: "Build a mini game", note: "Design, build and test a playable HTML game.", ask: "What kind of game?", steps: [
    ["product", "Design a small browser game: {topic}. Core loop, controls, win and lose, 3 levels, art in plain shapes. Save it as {file}.", "md"],
    ["product", "Build the game from the design as one complete HTML file with inline JS and CSS that plays on phone and desktop. Check it with run_code. Save it as {file}.", "html"],
    ["research", "Test the game from the previous step with run_code, fix every bug you find, and save the fixed game as {file}.", "html"]] },
  { id: "sprint", name: "Plan the next sprint", note: "Ideas, priorities and a 2-week plan.", ask: "The main goal for the next 2 weeks?", steps: [
    ["research", "List 12 ideas toward this goal: {topic}, each with expected impact and effort. Save it as {file}.", "md"],
    ["command", "Pick the best 5 and report a 2-week sprint plan to the owner: who does what, by when, and how we will know it worked.", "none"]] },
  { id: "fix", name: "Fix a file", note: "Review a crew file and save a fixed version.", ask: "Which file name?", steps: [
    ["research", "Read the file {topic} with read_file and list every bug, error and weak spot, with the fix for each. Save it as {file}.", "md"],
    ["product", "Apply the fixes to {topic} and save the corrected version under the same name, then save notes on what changed as {file}.", "md"]] },
];
F.PLAYBOOKS = PLAYBOOKS;
function stepPrompt(run, i) {
  const s = run.steps[i], prev = run.steps.slice(0, i).map(x => x.file).filter(Boolean), topic = run.topic || "our business";
  const line = run.line && window.CX?.lines?.byId?.(run.line);
  return `PLAYBOOK "${run.name}" (step ${i + 1} of ${run.steps.length})${run.topic ? `, topic: ${run.topic}` : ""}.\n` +
    (line ? `Money line: ${line.name} (${line.where}).\n` : "") +
    (prev.length ? `Earlier steps saved: ${prev.join(", ")}. Read them with read_file first and build on them.\n` : "") +
    (i === 0 && Array.isArray(run.already) && run.already.length ? `ALREADY MADE (don't redo any of it): ${run.already.join("; ")}. Make a NEW product for this line, unless the topic names one of these; then improve that one where it falls short.\n` : "") +
    s.text.replace(/\{topic\}/g, topic).replace(/\{file\}/g, s.file ? `"${s.file}" (use save_file)` : "a file") +
    (s.file ? `\nDone when: "${s.file}" is saved with save_file (the playbook checks it before the next step starts). End your report with its name.` : "");
}
// v54.3 root fix for the playbook repeats. The station's database hands back deep-frozen data, and this file runs in
// sloppy mode, so `st.taskId = id` on a step that came from the database did nothing at all: the run was saved with
// the step still empty, and every 8-second tick queued the same step again (about 140 copies on 9 Dec). Runs are now
// thawed into plain objects when they're loaded, and a step that has no job yet first looks for one it already has.
const thaw = v => JSON.parse(JSON.stringify(v == null ? null : v));
F.thaw = thaw;
// What to do with a step that has no job recorded: "advance" (its file is already saved), "adopt" an existing copy
// (the one running, else the oldest still waiting), or "queue" a new job. Pure, for the tests.
function stepPlan(prompt, tasks, fileThere) {
  if (fileThere) return { act: "advance" };
  const mine = (tasks || []).filter(t => t && t.source === "recipe" && String(t.prompt || "").startsWith(prompt));
  const open = mine.filter(t => t.status === "queued" || t.status === "running").sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  if (open.length) return { act: "adopt", id: open.find(t => t.status === "running")?.id || open[0].id };
  return { act: "queue" };
}
F.stepPlan = stepPlan; F.stepPrompt = stepPrompt;
// Queued copies of a playbook step that the run doesn't own: closed, so the copies the loop made don't run.
// A copy names the step's own file (unique to the run). Pure, for the tests.
function stepExtras(runs, tasks) {
  const out = [];
  for (const run of runs || []) {
    if (!run || (run.status !== "running" && run.status !== "done")) continue;
    const cur = run.status === "done" ? (run.steps || []).length : run.current;
    (run.steps || []).forEach((st, j) => {
      if (!st || !st.file) return;
      const mark = `"${st.file}"`, mine = (tasks || []).filter(t => t && t.source === "recipe" && t.status === "queued" && String(t.prompt || "").includes(mark));
      const keep = j > cur ? null : st.taskId || (j === cur ? (mine.slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))[0] || {}).id : null);
      for (const t of mine) if (t.id !== keep && j <= cur) out.push({ id: t.id, why: j < cur ? `a copy of playbook step ${j + 1} of "${run.name}", which is already done` : `a duplicate of playbook step ${j + 1} of "${run.name}"` });
    });
  }
  return out;
}
F.stepExtras = stepExtras;
async function closeExtras(runs) {
  const { db } = P(); if (!db) return 0;
  let n = 0;
  for (const x of stepExtras(runs, tasksArr()).slice(0, 25)) {
    const t = tasksArr().find(y => y.id === x.id); if (!t) continue;
    try { await db.doc("tasks/" + t.id).update({ status: "skipped", result: `[Skipped: closed by the playbook runner: ${x.why}.]`, finishedAt: Date.now(), skippedBy: "Playbooks" }); n++; } catch {}
  }
  if (n) try { await post("Playbooks", `Closed ${n} duplicate playbook job${n === 1 ? "" : "s"} that a repeat bug had queued. Each step now keeps one job.`, "status"); } catch {}
  return n;
}
async function loadRuns(force) {
  const { db } = P(); if (!db) return F.runs || [];
  if (!force && F.runs && Date.now() - (F.runsAt || 0) < 30000) return F.runs;
  try { const snap = await db.collection("playbooks").orderBy("createdAt", "desc").limit(20).get(); F.runs = snap.docs.map(d => ({ id: d.id, ...thaw(d.data()) })); F.runsAt = Date.now(); } catch {}
  return F.runs || [];
}
async function saveRun(run) {
  const { db } = P(); if (!db) return;
  run.updatedAt = Date.now(); const { id, ...rest } = run;
  try { await db.collection("playbooks").doc(id).set(rest); } catch (e) { console.warn("recipe save", e); }
}
async function startRecipe(id, topic) {
  const { db, can } = P(), R = PLAYBOOKS.find(r => r.id === id);
  if (!R) return null;
  if (!db || !can) { say("Only the owner can start a playbook."); return null; }
  if (!agentsArr().length) { say("Hire the company first, then start a playbook."); return null; }
  const ref = db.collection("playbooks").doc(), tag = String(ref.id).slice(-5).toLowerCase().replace(/[^a-z0-9]/g, "x");
  const slug = String(topic || R.id).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || R.id;
  // v60: what the line already has is written into the run once, so step 1 makes the next product instead of redoing the
  // last one (19 Dec: a gear playbook re-researched the pack that was already packed and approved). Frozen at the start
  // so the step's prompt stays the same on every tick (stepPlan matches jobs by their prompt).
  let already = []; try { already = (R.line && window.CX?.lines?.already?.(S.files, F.runs, R.line)) || []; } catch {}
  const run = { recipe: R.id, name: R.name, line: R.line || "", topic: String(topic || "").slice(0, 200), already, current: 0, status: "running", createdAt: Date.now(), updatedAt: Date.now(),
    steps: R.steps.map(([dept, text, ext], i) => ({ dept, text, file: ext === "none" ? null : `${slug}-${tag}-${i + 1}.${ext || "md"}`, taskId: null, agent: null, status: "waiting" })) };
  await ref.set(run); run.id = ref.id; F.runs = [run, ...(F.runs || [])];
  say(`Playbook started: ${R.name}. Step 1 goes to ${deptName(R.steps[0][0])}.`);
  try { await post("Playbooks", `Started "${R.name}"${run.topic ? ` for ${run.topic}` : ""}: ${R.steps.length} steps.`, "playbooks"); } catch {}
  recipeTick().catch(() => {});
  return run.id;
}
async function stopRecipe(id) {
  const run = (F.runs || []).find(r => r.id === id); if (!run) return;
  run.status = "stopped"; await saveRun(run); say(`Stopped: ${run.name}`);
}
// v53 "done when" check: a step that names a file is finished only when that file exists. One re-run with a note,
// then the playbook stops and says why, instead of moving on with nothing to build on.
async function fileSaved(name) {
  if (!name) return true;
  const key = String(name).toLowerCase();
  try { if ((S.files || []).some(f => String(f.name || "").toLowerCase() === key)) return true; } catch {}
  try { if (typeof indexEntry === "function" && await indexEntry(name)) return true; } catch {}
  return false;
}
F.fileSaved = fileSaved;
async function recipeTick() {
  const { db, can } = P(); if (!db || !can || F._rBusy) return;
  F._rBusy = true;
  try {
    for (const run of (await loadRuns()).filter(r => r.status === "running")) {
      const st = run.steps[run.current];
      if (!st) { run.status = "done"; await saveRun(run); continue; }
      if (!st.taskId) {
        const prompt = stepPrompt(run, run.current), plan = stepPlan(prompt, tasksArr(), st.file ? await fileSaved(st.file) : false);
        if (plan.act === "advance") {   // the step's own file already exists: the work is done, move on
          st.status = "done"; st.note = "file already saved"; run.current++;
          if (run.current >= run.steps.length) run.status = "done";
          await saveRun(run); continue;
        }
        if (plan.act === "adopt") { const t = tasksArr().find(x => x.id === plan.id); st.taskId = plan.id; st.agent = t?.agent || st.agent; st.status = "queued"; await saveRun(run); continue; }
        const ag = pickAgent(st.dept); if (!ag) continue;
        st.taskId = await addTask(ag, prompt, "recipe"); st.agent = ag.name; st.status = "queued";
        await saveRun(run); continue;
      }
      const t = tasksArr().find(x => x.id === st.taskId); if (!t) continue;
      if (t.status === "skipped" && !st.retried) {   // a copy closed as a duplicate: carry on with the copy that's left, if any
        const plan = stepPlan(stepPrompt(run, run.current), tasksArr().filter(x => x.id !== t.id), st.file ? await fileSaved(st.file) : false);
        if (plan.act === "advance") { st.status = "done"; st.note = "file already saved"; run.current++; if (run.current >= run.steps.length) run.status = "done"; await saveRun(run); continue; }
        if (plan.act === "adopt") { st.taskId = plan.id; await saveRun(run); continue; }
      }
      if (t.status === "done" && !(await fileSaved(st.file))) {
        if (!st.retried) {
          const ag = agentsArr().find(a => a.id === t.agentId) || pickAgent(st.dept); if (!ag) continue;
          st.retried = true; st.status = "queued";
          st.taskId = await addTask(ag, stepPrompt(run, run.current) + `\nCHECK FAILED on your last run: "${st.file}" was not saved. Save the complete file with save_file this time.`, "recipe");
          await saveRun(run); continue;
        }
        st.status = "unchecked"; run.status = "failed"; await saveRun(run);
        try { await post("Playbooks", `"${run.name}" stopped at step ${run.current + 1}: "${st.file}" was never saved, even after a second try. Open Playbooks to start it again.`, "playbooks"); } catch {}
        continue;
      }
      if (t.status === "done") {
        st.status = "done"; run.current++;
        if (run.current >= run.steps.length) {
          run.status = "done"; say(`Playbook finished: ${run.name}`);
          try { await post("Playbooks", `Finished "${run.name}"${run.topic ? ` (${run.topic})` : ""}. Files: ${run.steps.map(s => s.file).filter(Boolean).join(", ") || "see the reports"}.`, "playbooks"); } catch {}
        }
        await saveRun(run);
      } else if (["error", "failed", "cancelled", "skipped"].includes(t.status)) {
        st.status = t.status; run.status = "failed"; await saveRun(run);
        try { await post("Playbooks", `"${run.name}" stopped at step ${run.current + 1}: the job was ${t.status}. Open Playbooks to start it again.`, "playbooks"); } catch {}
      }
    }
    await closeExtras(F.runs || []);
  } catch (e) { console.warn("recipes", e); }
  finally { F._rBusy = false; }
}
async function openRecipes(pre) {
  const { can } = P(), runs = (await loadRuns(true)).filter(r => r.status === "running");
  const body = modal("Playbooks", `
    <p class="muted small">Pick one to start from. The crew can talk it through with you first and shape it to what you have in mind, or run the standard steps as they are.</p>
    ${runs.length ? `<h4>Running</h4>${runs.map(r => `<div class="cxf-run"><b>${H(r.name)}</b>${r.topic ? `<span class="muted small">${H(r.topic)}</span>` : ""}<span class="cxf-steps">${r.steps.map((s, i) => `<i class="${s.status === "done" ? "ok" : i === r.current ? "now" : ""}" title="${H(deptName(s.dept))}"></i>`).join("")}</span><span class="small muted">Step ${Math.min(r.current + 1, r.steps.length)} of ${r.steps.length}${r.steps[r.current]?.agent ? ` · ${H(r.steps[r.current].agent)}` : ""}</span>${can ? `<button class="ghost tiny" data-stop="${H(r.id)}">Stop</button>` : ""}</div>`).join("")}` : ""}
    <div class="cxf-grid">${PLAYBOOKS.map(r => `<button class="cxf-card" type="button" data-r="${r.id}"><b>${H(r.name)}</b><span>${H(r.note)}</span><small>${r.steps.length} steps · ${H([...new Set(r.steps.map(s => deptName(s[0])))].join(", "))}</small></button>`).join("")}</div>
    <div class="cxf-start" hidden><h4 class="cxf-rname"></h4><label class="cxf-ask small muted"></label><textarea class="cxf-topic" rows="3" maxlength="3000"></textarea><div class="row cxf-actions"><button class="ghost" type="button" data-back>Back</button><button class="act" type="button" data-talk ${can ? "" : "disabled"}>Talk it through first</button><button class="ghost" type="button" data-go ${can ? "" : "disabled"}>Run the standard steps</button></div></div>`, { wide: true });
  let pick = null;
  body.addEventListener("click", async e => {
    const c = e.target.closest("[data-r]"), st = e.target.closest("[data-stop]");
    if (c) {
      pick = PLAYBOOKS.find(r => r.id === c.dataset.r); body.querySelector(".cxf-grid").hidden = true;
      const s = body.querySelector(".cxf-start"); s.hidden = false; s.querySelector(".cxf-rname").textContent = pick.name; s.querySelector(".cxf-ask").textContent = pick.ask; s.querySelector(".cxf-topic").focus();
    } else if (e.target.closest("[data-back]")) { body.querySelector(".cxf-grid").hidden = false; body.querySelector(".cxf-start").hidden = true; }
    else if (e.target.closest("[data-talk]") && pick) {   // v62: the owner's idea shapes the work; the playbook's steps are only a hint
      const topic = body.querySelector(".cxf-topic").value.trim(), B = window.CX.brief, usual = pick.steps.map(s => String(s[1]).replace(/\{topic\}/g, "it").replace(/\s*Save it as \{file\}\.?/g, "")).join(" Then: ").slice(0, 2500);
      closeModal(); document.querySelector('#nav button[data-tab="today"]')?.click();
      if (B.state.phase !== "idle") B.reset();
      if (topic) B.submit(`${pick.name}: ${topic}`, undefined, { usual }); else B.open({ text: pick.name, question: pick.ask, usual });
    }
    else if (e.target.closest("[data-go]") && pick) { const topic = body.querySelector(".cxf-topic").value.trim(); closeModal(); await startRecipe(pick.id, topic); }
    else if (st) { await stopRecipe(st.dataset.stop); closeModal(); openRecipes(); }
  });
  if (typeof pre === "string") body.querySelector(`[data-r="${pre.replace(/[^\w-]/g, "")}"]`)?.click();
}

/* ---------- 3 Schedules ---------- */
const FREQ = { daily: "Every day", weekdays: "Weekdays", weekly: "Every week" }, DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const freqLabel = s => `${s.freq === "weekly" ? `Every ${DAYS[s.dow ?? 1]}` : FREQ[s.freq] || "Every day"} at ${s.time || "09:00"}`;
function lastSlot(s, now = new Date()) {   // the most recent time this schedule was due, or 0
  const [hh, mm] = String(s.time || "09:00").split(":").map(n => parseInt(n, 10) || 0), d = new Date(now);
  d.setHours(hh, mm, 0, 0);
  for (let i = 0; i < 8; i++) {
    const day = d.getDay();
    if (d <= now && (s.freq === "daily" || !FREQ[s.freq] || (s.freq === "weekdays" && day > 0 && day < 6) || (s.freq === "weekly" && day === (s.dow ?? 1)))) return d.getTime();
    d.setDate(d.getDate() - 1);
  }
  return 0;
}
async function loadSchedules(force) {
  const { db } = P(); if (!db) return [];
  if (!force && F.sched && Date.now() - (F.schedAt || 0) < 60000) return F.sched;
  try { const snap = await db.collection("schedules").orderBy("createdAt", "desc").limit(50).get(); F.sched = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(s => !s.deleted); F.schedAt = Date.now(); } catch {}
  return F.sched || [];
}
async function addSchedule(agentId, prompt, freq, time, dow) {
  const { db, can } = P();
  if (!db || !can) { say("Only the owner can add schedules."); return null; }
  const a = agentsArr().find(x => x.id === agentId);
  if (!a || !String(prompt || "").trim()) { say("Pick an agent and write the job."); return null; }
  const s = { agentId: a.id, agent: a.name, prompt: String(prompt).trim().slice(0, 4000), freq: FREQ[freq] ? freq : "daily",
    time: /^\d{1,2}:\d{2}$/.test(String(time)) ? String(time) : "09:00", dow: Number.isFinite(+dow) ? +dow : 1, on: true, createdAt: Date.now() };
  s.lastSlot = lastSlot(s);   // start with the next time, not one that already passed today
  const ref = db.collection("schedules").doc(); await ref.set(s); F.schedAt = 0;
  say(`Scheduled: ${a.name}, ${freqLabel(s)}.`);
  return ref.id;
}
async function scheduleTick() {
  const { db, can } = P(); if (!db || !can || F._sBusy) return;
  F._sBusy = true;
  try {
    for (const s of await loadSchedules()) {
      if (!s.on) continue;
      const slot = lastSlot(s);
      if (!slot || slot <= (s.lastSlot || 0) || Date.now() - slot > 26 * 36e5) continue;
      const a = agentsArr().find(x => x.id === s.agentId) || agentsArr().find(x => x.name === s.agent); if (!a) continue;
      try { await db.collection("schedules").doc(s.id).update({ lastSlot: slot, lastRunAt: Date.now() }); } catch { continue; }   // claim it first
      s.lastSlot = slot;
      try { await addTask(a, `SCHEDULED JOB (${freqLabel(s)}): ${s.prompt}`, "schedule"); } catch (e) { console.warn("schedule", e); }
    }
  } catch (e) { console.warn("schedules", e); }
  finally { F._sBusy = false; }
}
async function openSchedules() {
  const { can } = P(), list = await loadSchedules(true), A = agentsArr();
  const body = modal("Schedules", `
    <p class="muted small">Repeat a job on a timetable. It is queued at the time you pick while the station is open, or the next time you open it (within a day).</p>
    ${list.length ? `<div class="cxf-sched">${list.map(s => `<div class="cxf-srow${s.on ? "" : " off"}"><div><b>${H(freqLabel(s))}</b> · ${H(s.agent)}<div class="small muted">${H(String(s.prompt).slice(0, 140))}</div></div>${can ? `<button class="ghost tiny" type="button" data-toggle="${H(s.id)}">${s.on ? "Pause" : "Resume"}</button><button class="ghost tiny danger" type="button" data-del="${H(s.id)}">Delete</button>` : ""}</div>`).join("")}</div>` : `<p class="muted">No schedules yet.</p>`}
    ${can ? `<h4>New schedule</h4><div class="cxf-form">
      <label>Agent<select class="cxf-a">${A.map(a => `<option value="${H(a.id)}">${H(a.name)} · ${H(deptName(deptOfA(a)))}</option>`).join("")}</select></label>
      <label>How often<select class="cxf-f"><option value="daily">Every day</option><option value="weekdays">Weekdays</option><option value="weekly">Every week</option></select></label>
      <label class="cxf-dw" hidden>Day<select class="cxf-d">${DAYS.map((d, i) => `<option value="${i}"${i === 1 ? " selected" : ""}>${d}</option>`).join("")}</select></label>
      <label>Time<input type="time" class="cxf-t" value="09:00"></label>
      <label class="full">The job<textarea class="cxf-p" rows="3" placeholder="e.g. Check yesterday's sales and post a short summary to #general"></textarea></label>
      <div class="row cxf-actions full"><button class="act" type="button" data-add>Add schedule</button></div></div>` : ""}`, { wide: true });
  body.querySelector(".cxf-f")?.addEventListener("change", e => { body.querySelector(".cxf-dw").hidden = e.target.value !== "weekly"; });
  body.addEventListener("click", async e => {
    const { db } = P(), tg = e.target.closest("[data-toggle]"), dl = e.target.closest("[data-del]");
    if (e.target.closest("[data-add]")) {
      const id = await addSchedule(body.querySelector(".cxf-a").value, body.querySelector(".cxf-p").value, body.querySelector(".cxf-f").value, body.querySelector(".cxf-t").value, body.querySelector(".cxf-d").value);
      if (id) { closeModal(); openSchedules(); }
    } else if (tg && db) {
      const s = list.find(x => x.id === tg.dataset.toggle);
      if (s) try { await db.collection("schedules").doc(s.id).update({ on: !s.on }); } catch {}
      F.schedAt = 0; closeModal(); openSchedules();
    } else if (dl && db) {
      const ref = db.collection("schedules").doc(dl.dataset.del);
      try { await ref.delete(); } catch { try { await ref.update({ on: false, deleted: true }); } catch {} }
      F.schedAt = 0; closeModal(); openSchedules();
    }
  });
}

/* ---------- 4 Search palette ---------- */
const SKY_NAMES = { live: "follows your clock", day: "always day", night: "always night" };
const skyNow = () => { try { return CX.render.sky(); } catch { return "live"; } };
function cycleSky() {
  const order = ["live", "day", "night"], next = order[(order.indexOf(skyNow()) + 1) % order.length];
  try { CX.render.setSky(next); say(`Sky: ${SKY_NAMES[next]}.`); } catch { say("The sky needs the 3D city on this device."); }
}
function ACTIONS() {
  return [
    { kind: "Action", label: "Briefing: what happened while I was away", run: () => showBriefing(ls.get(SEEN + ".prev", Date.now() - 864e5), false) },
    { kind: "Action", label: "Playbooks: run a chain of jobs", run: openRecipes },
    { kind: "Action", label: "Schedules: repeat a job daily or weekly", run: openSchedules },
    { kind: "Action", label: `Sky: ${SKY_NAMES[skyNow()] || "follows your clock"}`, sub: "tap to switch: clock, day, night", run: cycleSky },
    { kind: "Action", label: "Follow the selected agent", sub: "tap someone in the city first", run: () => toggleFollow(true) },
    { kind: "Action", label: "Back up the station", sub: "one file, secrets removed", run: backup },
    { kind: "Action", label: "Restore from a backup", run: restorePick },
    { kind: "Action", label: "Start over: wipe the station", sub: "deletes the crew, work and money; saves a backup first", run: startOverPick },
    { kind: "Action", label: "Welcome tour", run: () => tour(0) },
    { kind: "Action", label: "Customize the look", run: () => document.getElementById("deskBtn")?.click() },
    { kind: "Action", label: "Alerts", run: () => document.getElementById("bellBtn")?.click() },
    { kind: "Action", label: "Display mode (TV wall)", run: () => { tab("city"); setTimeout(() => [...document.querySelectorAll(".hq-btns button")].find(b => /display/i.test(b.textContent))?.click(), 350); } },
    { kind: "Action", label: "Stop everything", sub: "autopilot off, running jobs cancelled", run: () => { const b = document.getElementById("estop"); if (b) b.click(); else say("Nothing is running."); } },
  ];
}
function showFile(name) {
  tab("files");
  setTimeout(() => {
    const el = document.querySelector(`[data-deliver="${CSS.escape(name)}"]`)?.closest(".card");
    if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.add("cxf-flash"); setTimeout(() => el.classList.remove("cxf-flash"), 2200); }
    else say(`${name} is in Downloads.`);
  }, 400);
}
function search(text) {
  const q = String(text || "").trim().toLowerCase(), all = [];
  for (const b of document.querySelectorAll("#nav button[data-tab]")) all.push({ kind: "Section", label: (b.querySelector(".lbl")?.textContent || b.textContent).trim(), run: () => b.click() });
  all.push(...ACTIONS(), ...(F.extraActions || []).map(f => { try { return f(); } catch { return null; } }).filter(Boolean));
  for (const a of agentsArr()) all.push({ kind: "Agent", label: a.name, sub: `${deptName(deptOfA(a))}${a.tier === "apex" ? " · CEO" : leadOf(a) ? " · lead" : ""}`, run: () => { tab("city"); setTimeout(() => { try { selectAgent(a.id, true); } catch {} }, 250); } });
  try { for (const f of Object.values(S.fileIdx || {}).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 400)) all.push({ kind: "File", label: f.name, sub: `${f.agent || ""}${f.delivered ? " · Outbox" : ""}`, run: () => showFile(f.name) }); } catch {}
  if (!q) return all.filter(x => x.kind !== "File").slice(0, 40);
  const score = s => { s = String(s || "").toLowerCase(); if (s.startsWith(q)) return 3; if (s.split(/[\s·._:-]+/).some(w => w.startsWith(q))) return 2; return s.includes(q) ? 1 : 0; };
  return all.map(x => ({ x, s: score(x.label) * 2 + score(x.sub) })).filter(r => r.s > 0).sort((a, b) => b.s - a.s).map(r => r.x);
}
function openPalette() {
  const body = modal("Search", `<input class="cxf-q" type="search" placeholder="Search agents, files, sections and actions…" autocomplete="off" aria-label="Search"><div class="cxf-results" role="listbox"></div><p class="muted small cxf-hint">Tip: Ctrl/⌘ K or / opens this anywhere.</p>`);
  body.closest(".cxf-modal").classList.add("palette");
  const q = body.querySelector(".cxf-q"), out = body.querySelector(".cxf-results"); let items = [], sel = 0;
  const render = () => {
    items = search(q.value); sel = Math.min(sel, Math.max(0, items.length - 1));
    out.innerHTML = items.slice(0, 40).map((it, i) => `<button class="cxf-item${i === sel ? " on" : ""}" type="button" data-i="${i}" role="option"><span class="k">${H(it.kind)}</span><span class="t">${H(it.label)}</span>${it.sub ? `<span class="s">${H(it.sub)}</span>` : ""}</button>`).join("") || `<p class="muted small">Nothing found.</p>`;
  };
  q.addEventListener("input", () => { sel = 0; render(); });
  q.addEventListener("keydown", e => {
    if (e.key === "ArrowDown") { sel = Math.min(items.length - 1, sel + 1); render(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); render(); e.preventDefault(); }
    else if (e.key === "Enter") { const it = items[sel]; if (it) { closeModal(); it.run(); } e.preventDefault(); }
  });
  out.addEventListener("click", e => { const b = e.target.closest(".cxf-item"); if (!b) return; const it = items[+b.dataset.i]; closeModal(); it?.run(); });
  render(); setTimeout(() => q.focus(), 30);
}

/* ---------- 6 Follow cam ---------- */
const FOL = { on: false, id: null };
function followTick(h) {
  if (!FOL.on || !h || !window.THREE) return;
  const o = h.offices && h.offices[FOL.id];
  if (!o) { FOL.on = false; return; }
  const p = o.av.getWorldPosition(F._fv || (F._fv = new THREE.Vector3())); p.y += 1.1;
  const d = (F._fd || (F._fd = new THREE.Vector3())).copy(p).sub(h.controls.target).multiplyScalar(0.12);
  h.controls.target.add(d); h.camera.position.add(d); h.flyTo = null;
}
function toggleFollow(force) {
  const h = hq(); if (!h || !h.offices) { say("The 3D city isn't running on this device."); return; }
  const id = h.selected || FOL.id;
  if (!FOL.on && !id) { say("Tap someone in the city first, then Follow."); return; }
  FOL.on = force === true ? true : !FOL.on; FOL.id = id;
  if (FOL.on) {
    tab("city");
    const o = h.offices[FOL.id];
    if (o && window.THREE) { const p = o.av.getWorldPosition(new THREE.Vector3()); p.y += 1.1; h.controls.target.copy(p); h.camera.position.copy(p).add(new THREE.Vector3(0, 6.5, 10)); h.flyTo = null; }
  }
  syncFollowPill();
}
function syncFollowPill() {
  const h = hq(), stage = document.querySelector(".hq-stage"); if (!h || !stage) return;
  let b = stage.querySelector(".cxf-follow");
  const id = FOL.on ? FOL.id : h.selected, a = id && agentsArr().find(x => x.id === id);
  if (!a) { if (b) b.hidden = true; return; }
  if (!b) { b = document.createElement("button"); b.type = "button"; b.className = "cxf-follow"; b.addEventListener("click", () => toggleFollow()); stage.appendChild(b); }
  b.hidden = false; b.textContent = FOL.on ? `Stop following ${a.name}` : `Follow ${a.name}`; b.classList.toggle("on", FOL.on);
}
// Ride on the atmosphere's per-frame tick (it runs just before each render).
if (CX.render && typeof CX.render.tick === "function" && !CX.render._followWrapped) {
  const base = CX.render.tick;
  CX.render.tick = function (h, t, dt) { base(h, t, dt); try { followTick(h); } catch {} };
  CX.render._followWrapped = true;
}

/* ---------- 7 Backup and restore ---------- */
const BACKUP = ["agents", "tasks", "reports", "answers", "approvals", "knowledge", "memory", "skills", "fileindex", "files", "board", "suggestions",
  "alerts", "cityplan", "market", "sales", "orders", "offers", "portfolio", "trades", "stocks", "playbooks", "schedules", "settings", "supercrew", "foreman"];
const SECRET = /(key|token|secret|password|passwd|credential|cookie|session)/i;
const REMOVED = "[removed]";
function scrub(v, depth = 0) {
  if (depth > 8 || v == null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(x => scrub(x, depth + 1));
  const o = {}; for (const [k, x] of Object.entries(v)) o[k] = SECRET.test(k) ? REMOVED : scrub(x, depth + 1);
  return o;
}
async function backup() {
  const { db, can } = P();
  if (!db) { say("The station isn't connected yet."); return; }
  if (!can) { say("Only the owner can back up the station."); return; }
  say("Backing up the station…");
  const out = { app: "carcass", kind: "backup", version: 1, at: new Date().toISOString(), note: "Fields that look like keys, tokens or passwords are removed.", collections: {} };
  for (const name of BACKUP) {
    const rows = [];
    try { await scanCollection(name, d => rows.push(scrub(d)), { max: 20000 }); } catch {}
    if (!rows.length) try { (await db.collection(name).limit(500).get()).docs.forEach(d => rows.push(scrub({ id: d.id, ...d.data() }))); } catch {}
    out.collections[name] = rows;
  }
  const n = Object.values(out.collections).reduce((s, r) => s + r.length, 0), file = `carcass-backup-${new Date().toISOString().slice(0, 10)}.json`;
  try { await downloads.save({ filename: file, data: JSON.stringify(out) }); say(`Backup saved: ${file} (${n} items).`); }
  catch (e) { say("Couldn't save the backup: " + (e?.message || e)); return null; }
  return n;
}
function restorePick() {
  const { can } = P(); if (!can) { say("Only the owner can restore a backup."); return; }
  const inp = document.createElement("input"); inp.type = "file"; inp.accept = ".json,application/json";
  inp.onchange = async () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    let data; try { data = JSON.parse(await f.text()); } catch { say("That file isn't a Carcass backup."); return; }
    if (!data || data.app !== "carcass" || !data.collections) { say("That file isn't a Carcass backup."); return; }
    const n = Object.entries(data.collections).filter(([k]) => BACKUP.includes(k)).reduce((s, [, r]) => s + (Array.isArray(r) ? r.length : 0), 0);
    const body = modal("Restore a backup", `<p>Restore <b>${n}</b> items from the backup made ${H(String(data.at || "").slice(0, 16).replace("T", " "))}?</p><p class="muted small">Items with the same id are replaced; nothing else is deleted. Removed secrets stay as they are here.</p><div class="row cxf-actions"><button class="ghost" type="button" data-no>Cancel</button><button class="act" type="button" data-yes>Restore</button></div>`);
    body.addEventListener("click", async e => {
      if (e.target.closest("[data-no]")) { closeModal(); return; }
      if (!e.target.closest("[data-yes]")) return;
      closeModal(); say("Restoring…"); const res = await restoreData(data); say(`Restored ${res.done} items${res.failed ? `, ${res.failed} failed` : ""}.`);
    });
  };
  inp.click();
}
async function restoreData(data) {
  const { db, can } = P(); let done = 0, failed = 0;
  if (!db || !can) return { done, failed };
  for (const [name, rows] of Object.entries(data.collections || {})) {
    if (!BACKUP.includes(name) || !Array.isArray(rows)) continue;
    for (let i = 0; i < rows.length; i += 10) {
      await Promise.all(rows.slice(i, i + 10).map(async r => {
        if (!r || !r.id) return;
        const { id, ...rest } = r, hadSecret = Object.values(rest).some(v => v === REMOVED);
        for (const k of Object.keys(rest)) if (rest[k] === REMOVED) delete rest[k];
        const ref = db.collection(name).doc(String(id));
        try { if (hadSecret) { try { await ref.update(rest); } catch { await ref.set(rest); } } else await ref.set(rest); done++; } catch { failed++; }
      }));
      await sleep(100);
    }
  }
  return { done, failed };
}

/* ---------- 7b Start over: wipe every collection, then a fresh crew ---------- */
const ALL_DATA = [...new Set([...BACKUP, "accounts", "deadends", "webcache", "weblog"])];
function startOverPick(fresh = "ateam") {
  const { can } = P(); if (!can) { say("Only the owner can wipe the station."); return; }
  const body = modal("Start over", `<p>This deletes <b>everything</b> in this station: the crew, jobs, reports, files, board, money, stocks, playbooks and settings. Everyone who opens this link sees the fresh station. The app, the city and your look stay.</p>
    <div class="small" style="margin:8px 0 2px"><b>Start fresh with</b></div>
    <label class="small inline"><input type="radio" name="cxf-fresh" value="ateam" ${fresh !== "company" ? "checked" : ""}> The A team: six super agents with every power-up (hire more any time)</label>
    <label class="small inline"><input type="radio" name="cxf-fresh" value="company" ${fresh === "company" ? "checked" : ""}> The general company (about 27 agents)</label>
    <label class="small inline"><input type="checkbox" data-bk checked> Save a backup file first (you can restore it later)</label>
    <label class="small">Type <b>START OVER</b> to confirm <input data-confirm autocomplete="off" autocapitalize="characters" style="width:100%;margin-top:4px"></label>
    <div class="row cxf-actions"><button class="ghost" type="button" data-no>Cancel</button><button class="act danger" type="button" data-yes disabled>Wipe and start fresh</button></div>`);
  const inp = body.querySelector("[data-confirm]"), yes = body.querySelector("[data-yes]");
  inp.addEventListener("input", () => { yes.disabled = inp.value.trim().toUpperCase() !== "START OVER"; });
  body.addEventListener("click", async e => {
    if (e.target.closest("[data-no]")) { closeModal(); return; }
    if (!e.target.closest("[data-yes]") || yes.disabled) return;
    const keep = body.querySelector("[data-bk]").checked, pick = body.querySelector('input[name="cxf-fresh"]:checked')?.value || "ateam"; closeModal();
    if (keep && (await backup()) == null) { say("The backup didn't save, so nothing was deleted."); return; }
    try { AUTO.on = false; RUN.paused = "Starting over"; localStorage.setItem("carcass.auto", "0"); } catch {}   // no new runs while it wipes
    try { document.querySelectorAll("[data-stop]").forEach(b => b.click()); } catch {}
    const n = await wipeAll(m => say(m));
    const ateam = pick === "ateam" && CX.super?.installATeam;
    say(`Wiped ${n} items. ${ateam ? "Bringing in the A team…" : "Installing a fresh crew…"}`);
    try { if (ateam) await CX.super.installATeam(); else await installCrew(); } catch (err) { console.warn("fresh crew", err); }
    try { localStorage.removeItem("carcass.tour"); } catch {}
    setTimeout(() => { try { location.reload(); } catch {} }, 1200);
  });
  setTimeout(() => inp.focus(), 30);
}
async function wipeAll(progress) {
  const { db, can } = P(); let n = 0;
  if (!db || !can) return 0;
  for (const name of ALL_DATA) {
    for (let guard = 0; guard < 400; guard++) {
      let docs = [];
      try { docs = (await db.collection(name).limit(50).get()).docs; } catch { break; }
      if (!docs.length) break;
      for (let i = 0; i < docs.length; i += 10) {
        await Promise.all(docs.slice(i, i + 10).map(d => db.collection(name).doc(d.id).delete().then(() => n++).catch(() => {})));
        await sleep(60);
      }
      progress?.(`Wiping… ${n} items so far`);
    }
  }
  return n;
}

/* ---------- 8 Welcome tour ---------- */
const TOUR = [
  { t: "Welcome to Carcass", b: "Type what you want done here. If something important is missing, the crew asks you first. A big job goes to the whole crew at once.", el: "#tdText" },
  { t: "Your yes comes first", b: "Nothing is spent, posted or sent to anyone until you approve it. Those requests wait here.", el: ".td-wait" },
  { t: "The menu", b: "Today, Crew, Work, Money and World hold every part of the station. Sections with more than one page show sub-tabs.", el: ".cx-menu, #nav" },
  { t: "The city", b: "Your crew lives and works under World. Tap a person to see what they're doing.", el: null },
  { t: "Find anything", b: "Search (the magnifier, Ctrl/⌘ K or /) jumps to agents, files and sections, and holds actions like Playbooks, Schedules and Backup.", el: "#cxfSearch" },
];
function clearSpot() { document.querySelectorAll(".cxf-spot").forEach(e => e.classList.remove("cxf-spot")); }
function tour(i = 0) {
  clearSpot();
  if (i >= TOUR.length) { ls.set("carcass.tour", 1); closeModal(true); return; }
  const s = TOUR[i], el = s.el && [...document.querySelectorAll(s.el)].find(x => x.offsetParent !== null || x.getClientRects().length);
  if (el) { el.classList.add("cxf-spot"); try { el.scrollIntoView({ block: "center", behavior: "smooth" }); } catch {} }
  const body = modal(s.t, `<p>${H(s.b)}</p><div class="row cxf-actions"><span class="muted small">${i + 1} of ${TOUR.length}</span><span class="cxf-gap"></span><button class="ghost" type="button" data-skip>Skip</button><button class="act" type="button" data-next>${i === TOUR.length - 1 ? "Done" : "Next"}</button></div>`,
    { cls: "tour", onClose: () => { clearSpot(); ls.set("carcass.tour", 1); } });
  body.addEventListener("click", e => {
    if (e.target.closest("[data-next]")) { F._onClose = null; tour(i + 1); }
    else if (e.target.closest("[data-skip]")) closeModal();
  });
}

/* ---------- start ---------- */
function addHeaderButton() {
  if (document.getElementById("cxfSearch")) return;
  const bell = document.getElementById("bellBtn"); if (!bell || !bell.parentNode) return;
  const b = document.createElement("button");
  b.className = "iconbtn"; b.id = "cxfSearch"; b.type = "button"; b.title = "Search and actions (Ctrl K)"; b.setAttribute("aria-label", "Search and actions");
  b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15zM16 16l5 5"/></svg>';
  b.addEventListener("click", openPalette);
  bell.parentNode.insertBefore(b, bell);
}
F.init = function init() {
  if (F._inited) return; F._inited = true;
  addHeaderButton();
  document.addEventListener("keydown", e => {
    const typing = /^(input|textarea|select)$/i.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable;
    if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === "k") { e.preventDefault(); openPalette(); }
    else if (e.key === "/" && !typing && !document.getElementById("cxfModal")) { e.preventDefault(); openPalette(); }
    else if (e.key === "Escape" && document.getElementById("cxfModal")) closeModal();
  });
  const first = !ls.get("carcass.tour", 0);
  initBriefing(first);
  if (first) waitData(() => { if (!document.getElementById("cxfModal")) tour(0); });
  setInterval(() => { recipeTick().catch(() => {}); }, 8000);
  setTimeout(() => scheduleTick().catch(() => {}), 7000);
  setInterval(() => { scheduleTick().catch(() => {}); }, 30000);
  setInterval(() => { addHeaderButton(); syncFollowPill(); }, 600);
};
Object.assign(F, { modal, openPalette, search, showBriefing, briefingData, openRecipes, startRecipe, stopRecipe, recipeTick, openSchedules, addSchedule,
  scheduleTick, lastSlot, cycleSky, toggleFollow, backup, restoreData, wipeAll, startOverPick, tour });
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => F.init());
else setTimeout(() => F.init(), 0);
