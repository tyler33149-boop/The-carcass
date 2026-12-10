// 90-boss.js: the Foreman (v55). A boss bot that ranks above Atlas and forces production.
//
// Tyler, 9 Dec 2026: "I am sick of this stupid round and round. Make a bot higher than Atlas that forces production or
// fires the bots." The Foreman is not an AI: it is a set of plain rules that run in the owner's open page every minute,
// so it costs nothing and can never loop itself. It:
//   - scores every agent on what it SHIPPED, not on how busy it was: a finished job counts only when it saved a file,
//     gave a quality-check verdict or asked the owner for a decision. Reports and board posts alone count as nothing;
//   - gives strikes: 1 = warned, 2 = benched for 3 hours (its jobs wait), 3 = fired (out of the rota, its waiting jobs
//     go to a teammate, and a fresh agent is hired when a department would be left empty). Shipping clears strikes;
//   - closes duplicate jobs in the queue and stops new duplicates at the door (CX.boss.twinOf, called by addTask);
//   - caps work in progress: an agent can't be handed more than WIP jobs at once;
//   - orders Atlas to ship one finished deliverable when the whole crew ran jobs for hours and shipped nothing.
// Every firing, benching, hiring and closing is logged in the "foreman" collection, shown in the Live tab, and can be
// undone by the owner. It never touches approvals: publishing, prices, spending and connecting tools stay the owner's.
//
// Pure helpers (norm, outputsOf, score, verdicts, dupes, twinOf, note, orderWanted) take their data as arguments so
// tests/test_live_boss.py runs them in node. The glue (tick, undo, paint) reads the page's globals when called.
const CX = window.CX = window.CX || {};
const B = CX.boss = CX.boss || {};
const H = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const ago = (t, now) => { if (!t) return ""; const s = Math.max(0, (now - t) / 1000); return s < 60 ? "just now" : s < 3600 ? Math.round(s / 60) + "m ago" : s < 86400 ? Math.round(s / 3600) + "h ago" : Math.round(s / 86400) + "d ago"; };

B.NAME = "Foreman";
B.SHIFT = 6 * 3600e3;        // how far back a score looks
B.EMPTY_RUNS = 3;            // finished jobs with nothing shipped (since the last strike) that earn a strike
B.EMPTY_RUNS_LEAD = 5;       // leads hand work out, so they get a little more room
B.STRIKE_GAP = 2 * 3600e3;   // at most one strike per agent this often
B.BENCH = 3 * 3600e3;        // how long a bench lasts
B.BENCH_SHARE = 0.34;        // never bench or fire past a third of the crew at once
B.FIRE_GAP = 3600e3;         // at most one firing an hour
B.WIP = 6;                   // jobs one agent can have waiting from teammates' hand-offs
B.ORDER_GAP = 6 * 3600e3;    // production orders to Atlas, at most this often
B.ORDER_RUNS = 6;            // crew jobs finished with nothing shipped before an order
B.TICK = 60e3;
B.GRACE = 6 * 3600e3;        // v56: a new hire's first hours don't earn strikes (a new department starts with no work)
const SYSTEM_ASKS = /^(repeat|budget|checkpoint)$/;   // approvals the page raises by itself: not an agent's output

/* ---------- the job itself, without the wrappers the runner adds ---------- */
B.norm = p => String(p || "").replace(/^\[[^\]]{0,300}\]\n/, "").replace(/^Brief from [^\n:]{1,60}:\s*/i, "")
  .replace(/^SCHEDULED JOB \([^)]*\):\s*/i, "").replace(/\nCHECK FAILED on your last run:[^\n]*/i, "").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 900);
const ownerJob = t => /^owner/.test(String(t.source || ""));

/* ---------- what one finished job shipped ---------- */
// files: [{ name, agent, createdAt }], approvals: [{ agentId, kind, createdAt }], qa: mycelium qa records.
B.outputsOf = function outputsOf(t, d) {
  if (!t || t.status !== "done") return [];
  const from = (t.startedAt || t.createdAt || 0) - 2000, to = (t.finishedAt || t.startedAt || t.createdAt || 0) + 8000, out = [];
  for (const f of d.files || []) if (f && f.agent === t.agent && (f.createdAt || 0) >= from && (f.createdAt || 0) <= to) out.push("file " + f.name);
  for (const a of d.approvals || []) if (a && a.agentId === t.agentId && !SYSTEM_ASKS.test(a.kind || "") && (a.createdAt || 0) >= from && (a.createdAt || 0) <= to) out.push("ask " + (a.kind || "approval"));
  if (t.qaId && /^qa:/.test(String(t.source || ""))) { const q = (d.qa || []).find(x => x && x.id === t.qaId); if (q && (q.status !== "checking" || q.taskId !== t.id)) out.push("verdict"); }
  return out;
};

/* ---------- the scoreboard ---------- */
// -> one row per agent: { id, name, ran, shipped, empty, emptySince, failed, looping, score, state, strikes, until }
B.score = function score(d) {
  const now = d.now, since = now - (d.shift || B.SHIFT), rows = [];
  for (const a of d.agents || []) {
    const fm = a.foreman || {}, mine = (d.tasks || []).filter(t => t && t.agentId === a.id);
    const done = mine.filter(t => t.status === "done" && (t.finishedAt || 0) > since).sort((x, y) => (y.finishedAt || 0) - (x.finishedAt || 0));
    const shippedJobs = done.filter(t => B.outputsOf(t, d).length);
    const after = Math.max(since, fm.lastStrikeAt || 0, fm.pardonedAt || 0, fm.benchEnds || 0);
    const emptySince = done.filter(t => (t.finishedAt || 0) > after && !B.outputsOf(t, d).length).length;
    const last3 = mine.filter(t => t.status === "done" && (t.finishedAt || 0) > now - 864e5 && !ownerJob(t)).sort((x, y) => (y.finishedAt || 0) - (x.finishedAt || 0)).slice(0, 3);
    const looping = last3.length === 3 && last3.every(t => B.norm(t.prompt) === B.norm(last3[0].prompt) && !B.outputsOf(t, d).length) && (last3[0].finishedAt || 0) > after;
    const failed = mine.filter(t => /^(error|failed)$/.test(t.status || "") && (t.finishedAt || 0) > since).length;
    const state = fm.state === "fired" ? "fired" : fm.state === "benched" && (fm.until || 0) > now ? "benched" : (fm.strikes || 0) > 0 ? "warned" : "ok";
    rows.push({ id: a.id, name: a.name, apex: a.tier === "apex", lead: !!a.lead, ran: done.length, shipped: shippedJobs.length, empty: done.length - shippedJobs.length,
      emptySince, failed, looping, score: shippedJobs.length * 3 - (done.length - shippedJobs.length) - failed, state, strikes: fm.strikes || 0, until: fm.until || 0 });
  }
  return rows.sort((x, y) => y.score - x.score || y.shipped - x.shipped || x.name.localeCompare(y.name));
};

/* ---------- strikes ---------- */
// -> [{ type: "warn" | "bench" | "fire" | "clear" | "return", id, name, why, strikes, hire? }]
B.verdicts = function verdicts(rows, d) {
  const now = d.now, out = [], byId = Object.fromEntries((d.agents || []).map(a => [a.id, a]));
  const live = rows.filter(r => r.state !== "fired" && !(byId[r.id] || {}).ownerPaused);
  let outNow = rows.filter(r => r.state === "benched" || r.state === "fired").length;
  const room = () => outNow + 1 <= Math.floor(rows.length * B.BENCH_SHARE);
  const lastFire = Math.max(0, ...(d.events || []).filter(e => e && e.type === "fire" && !e.undone).map(e => e.at || 0));
  let fired = now - lastFire < B.FIRE_GAP;
  for (const r of live) {
    const a = byId[r.id] || {}, fm = a.foreman || {};
    if (r.state === "benched") continue;
    if (fm.state === "benched" && (fm.until || 0) <= now) { out.push({ type: "return", id: r.id, name: r.name, why: "the bench is over: one more empty shift and it's fired", strikes: r.strikes }); continue; }
    if (d.protect && d.protect.has && d.protect.has(r.id)) continue;   // the owner said hands off
    if (a.createdAt && now - a.createdAt < B.GRACE && !r.looping) continue;   // new hire: still settling in
    const need = r.lead ? B.EMPTY_RUNS_LEAD : B.EMPTY_RUNS;
    const bad = r.looping || r.emptySince >= need;
    if (!bad) { if (r.strikes > 0 && r.shipped >= 2) out.push({ type: "clear", id: r.id, name: r.name, why: `shipped ${r.shipped} things this shift`, strikes: 0 }); continue; }
    if (now - (fm.lastStrikeAt || 0) < B.STRIKE_GAP) continue;
    const why = r.looping ? "ran the same job 3 times and shipped nothing" : `${r.emptySince} jobs in a row with nothing shipped`;
    let s = r.strikes + 1, type = s >= 3 ? "fire" : s === 2 ? "bench" : "warn";
    if (r.apex) type = "warn";                                      // Atlas keeps the crew moving: warned, never benched
    if (type !== "warn" && !room()) type = "warn";                  // never empty the crew
    if (type === "fire" && (fired || d.noFire)) type = d.noFire ? "bench" : "warn";
    if (type === "bench" && !room()) type = "warn";
    if (type === "fire") { fired = true; outNow++; }
    else if (type === "bench") outNow++;
    const act = { type, id: r.id, name: r.name, why, strikes: type === "warn" && r.apex ? Math.min(s, 2) : s };
    if (type === "fire") {   // a department left without anyone working gets a fresh hire
      const dept = d.deptOf ? d.deptOf(a) : a.department;
      const left = live.filter(x => x.id !== r.id && x.state !== "benched" && (d.deptOf ? d.deptOf(byId[x.id] || {}) : (byId[x.id] || {}).department) === dept && !x.apex);
      if (!left.length) act.hire = { dept, listing: a.listing, boss: a.boss || null, replaces: a.name };
    }
    out.push(act);
  }
  return out;
};

/* ---------- duplicates in the queue ---------- */
// The same job for the same agent waiting twice: keep the oldest (or none, if it's already running); close the rest.
// The owner's own jobs and jobs a playbook step owns are never closed. -> [{ id, why, keep }]
B.dupes = function dupes(tasks, protect) {
  const groups = new Map(), out = [], keepSet = protect || new Set();
  for (const t of tasks || []) {
    if (!t || (t.status !== "queued" && t.status !== "running")) continue;
    const k = t.agentId + "|" + B.norm(t.prompt); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((x, y) => (x.status === "running" ? -1 : 0) - (y.status === "running" ? -1 : 0) || (x.createdAt || 0) - (y.createdAt || 0));
    const keep = list.find(t => keepSet.has(t.id)) || list[0];
    for (const t of list) if (t !== keep && t.status === "queued" && !ownerJob(t) && !keepSet.has(t.id)) out.push({ id: t.id, keep: keep.id, why: `a copy of a job ${t.agent || "this agent"} already has ${keep.status === "running" ? "running" : "waiting"}` });
  }
  return out;
};
// At the door: the same job for the same agent already waiting or running -> that task (addTask returns its id).
B.twinOf = function twinOf(tasks, agentId, prompt, source) {
  if (/^owner/.test(String(source || "")) || /^Finish your last job/i.test(String(prompt || ""))) return null;
  const k = B.norm(prompt);
  return (tasks || []).find(t => t && t.agentId === agentId && (t.status === "queued" || t.status === "running") && B.norm(t.prompt) === k) || null;
};
// Work in progress: how many jobs teammates have queued for this agent. Over the cap, hand-offs are refused.
B.wipFull = function wipFull(tasks, agentId, source) {
  if (!/^agent:/.test(String(source || ""))) return false;
  return (tasks || []).filter(t => t && t.agentId === agentId && t.status === "queued" && !ownerJob(t)).length >= B.WIP;
};

/* ---------- what each agent is told ---------- */
B.note = function note(row) {
  if (!row) return "";
  const st = row.strikes ? ` Strikes: ${row.strikes} of 3 (2 = benched for 3 hours, 3 = fired).` : "";
  return `\nTHE FOREMAN (ranks above Atlas; scores output, not activity): a run counts only when it ends with something shipped: a file saved with save_file, a quality-check verdict, or an approval request for the owner. Reports, board posts and research notes alone count as nothing. Don't redo work that's already saved: read it and build the next piece. Your shift: ${row.ran} run${row.ran === 1 ? "" : "s"}, ${row.shipped} shipped.${st}`;
};

/* ---------- production orders ---------- */
B.orderWanted = function orderWanted(rows, d) {
  const ran = rows.reduce((n, r) => n + r.ran, 0), shipped = rows.reduce((n, r) => n + r.shipped, 0);
  if (shipped > 0 || ran < B.ORDER_RUNS) return null;
  if ((d.tasks || []).some(t => t && t.source === "foreman" && (t.status === "queued" || t.status === "running"))) return null;
  const last = Math.max(0, ...(d.events || []).filter(e => e && e.type === "order").map(e => e.at || 0));
  if (d.now - last < B.ORDER_GAP) return null;
  return { ran, shipped };
};
B.orderPrompt = (o, focus) => `FOREMAN ORDER (the Foreman ranks above you and scores output, not activity).
The crew finished ${o.ran} jobs in the last 6 hours and shipped nothing: no saved file, no passed check, no decision for the owner.
Stop the round and round. In this run:
1. Pick ONE deliverable that is closest to a first sale${focus ? ` (the owner's focus: ${focus})` : ""}. Read what's already saved first: don't start over.
2. Hand it to the one agent who can finish it in a single run, with the exact file name to save. Close or skip any job that repeats work already saved.
3. Report to the owner in 3 lines: the deliverable, who finishes it, and the file name.
No new research, no status posts, no meetings. Publishing, prices, spending and connecting tools still wait for the owner's approval.`;

/* ---------- a portrait for the Live tab: a crowned, armoured boss ---------- */
const crown = () => { const h = CX.myc && CX.myc.SPRITES && CX.myc.SPRITES.HATS; if (h && !h.Warlord) h.Warlord = { 0: "..A.A..A.A..", 1: "..AAAAAAAA..", 2: "..KMMMMMMK..", 3: ".KMMMMMMMMK.", 4: "..KMSSSSMK..", 5: "..KMESSEMK..", 8: ".KKCCCCCCKK.", 9: "MKCCCAACCCKM", 10: "MKCCCAACCCKM" }; };

/* ---------- glue: reads the page's globals when called ---------- */
const G = () => { try { return { S, db }; } catch { return { S: null, db: null }; } };
const say = m => { try { toast(m); } catch {} };
const dOf = a => { try { return deptOf(a); } catch { return a.department || ""; } };
const leadOf = a => { try { return isLead(a); } catch { return false; } };
B.cfg = () => { const st = G().S; return { on: true, fire: true, ...((st && st.foremanCfg) || {}) }; };
B.rows = function rows(st, now) {
  st = st || G().S; if (!st) return [];
  const qa = (st.myc || []).filter(m => m && m.kind === "qa");
  const agents = (st.agents || []).filter(a => !a.retired).map(a => ({ ...a, lead: leadOf(a), ownerPaused: a.status === "paused" || a.status === "offline" }));
  return B.score({ now: now || Date.now(), agents, tasks: st.tasks || [], files: st.files || [], approvals: st.approvals || [], qa });
};
B.rowOf = (agent, now) => B.rows(null, now).find(r => r.id === (agent && agent.id)) || null;
// Why the Foreman keeps this agent out of the rota, or "" (the page's unavailable() asks this).
B.away = function away(a, now) {
  const fm = a && a.foreman; if (!fm || B.cfg().on === false) return "";
  now = now || Date.now();
  if (fm.state === "fired") return `fired by the Foreman (${fm.why || "no output"})`;
  if (fm.state === "benched" && (fm.until || 0) > now) return `benched by the Foreman until ${new Date(fm.until).toTimeString().slice(0, 5)} (${fm.why || "no output"})`;
  return "";
};
B.promptNote = function promptNote(agent) { try { return B.cfg().on === false ? "" : B.note(B.rowOf(agent)); } catch { return ""; } };

async function logEvent(ev) {
  const { db } = G(); if (!db) return null;
  try { const r = await db.collection("foreman").add({ ...ev, by: B.NAME, at: Date.now(), undone: false }); return r.id; } catch { return null; }
}
// owner-paused or offline agents can't take moved jobs (the page's own unavailable() knows; the Foreman's bench is checked separately)
const paused = a => { try { return typeof unavailable === "function" && !!unavailable(a); } catch { return false; } };
const boardPost = async (body) => { try { await post(B.NAME, body, "status"); } catch {} };
async function setState(a, patch) {
  const { db } = G(); if (!db) return;
  const fm = { ...(a.foreman || {}), ...patch };
  await db.doc("agents/" + a.id).update({ foreman: fm });
}
async function closeJob(t, why) {
  try { if (typeof skipJob === "function") { await skipJob(t, why, B.NAME, false); return true; } } catch {}
  try { await G().db.doc("tasks/" + t.id).update({ status: "skipped", result: `[Skipped: ${why}.]`, finishedAt: Date.now(), skippedBy: B.NAME }); return true; } catch { return false; }
}
async function hire(spec) {
  const { S: st, db } = G(); if (!st || !db || !spec || !spec.listing) return null;
  let name; try { name = freeName(); } catch { name = "Agent " + Date.now().toString(36).slice(-4); }
  let id; try { id = slugId(name); } catch { id = String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-"); }
  let tier = "worker"; try { tier = LISTINGS[spec.listing].tier; } catch {}
  await db.collection("agents").doc(id).set({ name, listing: spec.listing, tier, department: spec.dept, boss: spec.boss, custom: {}, createdAt: Date.now(), hiredBy: B.NAME, replaces: spec.replaces });
  return { id, name };
}
// A fired agent's waiting jobs go to a teammate in the same department who is working, or wait for the owner.
async function moveJobs(from, to) {
  const { S: st, db } = G(); if (!st || !db || !to) return [];
  const moved = [];
  for (const t of (st.tasks || []).filter(x => x.agentId === from.id && x.status === "queued")) {
    try { await db.doc("tasks/" + t.id).update({ agentId: to.id, agent: to.name, movedFrom: from.name }); moved.push(t.id); } catch {}
  }
  return moved;
}

const tabId = Math.random().toString(36).slice(2);
async function lease() {   // one open page acts at a time, so two tabs never fire the same agent twice
  const { db } = G(); if (!db) return false;
  try {
    const d = await db.doc("settings/foremanLease").get(), v = d.exists ? d.data() : null;
    if (v && v.tab !== tabId && (v.until || 0) > Date.now()) return false;
    await db.doc("settings/foremanLease").set({ tab: tabId, until: Date.now() + 3 * B.TICK });
    return true;
  } catch { return false; }
}

B.tick = async function tick() {
  const { S: st, db } = G(); if (!st || !db || !st.canWrite || !st.loaded || B._busy) return null;
  if (B.cfg().on === false) return null;
  B._busy = true;
  const report = { closed: 0, actions: [] };
  try {
    if (!(await lease())) return null;
    const now = Date.now();
    // 1 duplicates: close copies of a job that's already waiting or running (playbook-owned jobs are kept)
    const protect = new Set(); try { for (const r of (CX.features && CX.features.runs) || []) for (const s of r.steps || []) if (s && s.taskId) protect.add(s.taskId); } catch {}
    // the page only keeps the newest 150 jobs, so the whole waiting queue is read from the database
    let pool = st.tasks || [];
    try { const q = (await db.collection("tasks").where("status", "==", "queued").limit(400).get()).docs.map(d => ({ id: d.id, ...d.data() }));
      const seen = new Set(q.map(t => t.id)); pool = [...q, ...pool.filter(t => !seen.has(t.id))]; } catch {}
    const dup = B.dupes(pool, protect).slice(0, 40), closed = [];
    for (const x of dup) { const t = pool.find(y => y.id === x.id); if (t && await closeJob(t, "closed by the Foreman: " + x.why)) closed.push(x.id); }
    if (closed.length) { report.closed = closed.length; await logEvent({ type: "close", ids: closed, count: closed.length, why: "duplicate jobs in the queue" }); await boardPost(`Closed ${closed.length} duplicate job${closed.length === 1 ? "" : "s"} in the queue. One copy of each stays.`); }
    // 2 strikes: warn, bench, fire, hire
    const rows = B.rows(st, now), byId = Object.fromEntries((st.agents || []).map(a => [a.id, a]));
    const acts = B.verdicts(rows, { now, agents: (st.agents || []).filter(a => !a.retired).map(a => ({ ...a, lead: leadOf(a), ownerPaused: a.status === "paused" || a.status === "offline" })),
      events: st.foreman || [], deptOf: dOf, noFire: B.cfg().fire === false });
    for (const act of acts) {
      const a = byId[act.id]; if (!a) continue;
      if (act.type === "clear") { await setState(a, { strikes: 0, state: "ok", why: "", clearedAt: now }); await logEvent({ type: "clear", agentId: a.id, agent: a.name, why: act.why }); continue; }
      if (act.type === "return") { await setState(a, { state: "warned", benchEnds: now, why: act.why }); await logEvent({ type: "return", agentId: a.id, agent: a.name, why: act.why }); continue; }
      const prev = { ...(a.foreman || {}) };
      const patch = { strikes: act.strikes, lastStrikeAt: now, why: act.why, state: act.type === "fire" ? "fired" : act.type === "bench" ? "benched" : "warned" };
      if (act.type === "bench") patch.until = now + B.BENCH;
      await setState(a, patch);
      const ev = { type: act.type, agentId: a.id, agent: a.name, why: act.why, strikes: act.strikes, prev };
      if (act.type === "fire") {
        let to = null;
        if (act.hire) { const h = await hire(act.hire); if (h) { ev.hired = h; to = { id: h.id, name: h.name }; await logEvent({ type: "hire", agentId: h.id, agent: h.name, why: `replaces ${a.name} in ${act.hire.dept}` }); } }
        if (!to) { const mate = (st.agents || []).find(x => x.id !== a.id && dOf(x) === dOf(a) && !x.retired && !B.away(x, now) && x.tier !== "apex" && !paused(x)); if (mate) to = mate; }
        ev.moved = await moveJobs(a, to); ev.movedTo = to ? to.name : null;
      }
      await logEvent(ev); report.actions.push(act);
      const line = act.type === "warn" ? `Warning for ${a.name}: ${act.why}. Strike ${act.strikes} of 3. Ship a saved file next run.`
        : act.type === "bench" ? `${a.name} is benched for 3 hours: ${act.why}. Its waiting jobs hold until then. Strike 2 of 3.`
        : `${a.name} is fired: ${act.why}, after a warning and a bench.${ev.movedTo ? ` Its waiting jobs go to ${ev.movedTo}.` : ""}${ev.hired ? ` Hired ${ev.hired.name} to replace it.` : ""} The owner can undo this in the Live tab.`;
      await boardPost(line);
      if (act.type !== "warn") say(`Foreman: ${line}`);
    }
    // 3 production order: the crew is busy but shipping nothing
    const o = B.orderWanted(rows, { now, tasks: st.tasks || [], events: st.foreman || [] });
    if (o) {
      const atlas = (st.agents || []).find(a => a.tier === "apex" && !a.retired);
      if (atlas) { try { const tid = await addTask(atlas, B.orderPrompt(o, st.ops && (st.ops.objective || st.ops.mission)), "foreman"); await logEvent({ type: "order", agentId: atlas.id, agent: atlas.name, task: tid, why: `${o.ran} jobs in 6 hours, nothing shipped` }); report.order = true; } catch {} }
    }
  } catch (e) { console.warn("foreman", e); }
  finally { B._busy = false; }
  return report;
};

// Undo one of the Foreman's moves (owner only): un-fire or un-bench (strikes back to 0, jobs moved back), let a
// hire go, re-open closed jobs.
B.undo = async function undo(id) {
  const { S: st, db } = G(); if (!st || !db || !st.canWrite) return false;
  const ev = (st.foreman || []).find(e => e.id === id); if (!ev || ev.undone) return false;
  const a = (st.agents || []).find(x => x.id === ev.agentId);
  if ((ev.type === "fire" || ev.type === "bench" || ev.type === "warn") && a) {
    await db.doc("agents/" + a.id).update({ foreman: { strikes: 0, state: "ok", why: "", pardonedAt: Date.now() } });
    for (const tid of ev.moved || []) try { await db.doc("tasks/" + tid).update({ agentId: a.id, agent: a.name, movedFrom: null }); } catch {}
    if (ev.hired) try { await db.doc("agents/" + ev.hired.id).update({ retired: true, retiredBy: "owner (undid the Foreman's hire)" }); } catch {}
  }
  if (ev.type === "hire") try { await db.doc("agents/" + ev.agentId).update({ retired: true, retiredBy: "owner (undid the Foreman's hire)" }); } catch {}
  if (ev.type === "close") for (const tid of ev.ids || []) try { await db.doc("tasks/" + tid).update({ status: "queued", result: "", finishedAt: null, skippedBy: null }); } catch {}
  await db.doc("foreman/" + id).update({ undone: true, undoneAt: Date.now() });
  try { await post("owner", `Undid the Foreman: ${ev.type === "close" ? `re-opened ${ev.count} closed jobs` : `${ev.agent} is back${ev.type === "fire" ? " on the crew" : ""}`}.`, "status"); } catch {}
  say("Undone."); return true;
};
B.setCfg = async function setCfg(patch) {
  const { S: st, db } = G(); if (!st || !db || !st.canWrite) return;
  st.foremanCfg = { ...B.cfg(), ...patch };
  try { await db.doc("settings/foreman").set({ ...st.foremanCfg, updatedAt: Date.now() }); } catch {}
};
async function loadCfg() { const { S: st, db } = G(); if (!st || !db) return; try { const d = await db.doc("settings/foreman").get(); st.foremanCfg = d.exists ? d.data() : {}; } catch {} }

/* ---------- the Live tab panel ---------- */
const VERB = { warn: "warned", bench: "benched", fire: "fired", hire: "hired", close: "closed duplicates", clear: "cleared", return: "back from the bench", order: "ordered" };
B.panel = function panel(st, now) {
  crown();
  const rows = B.rows(st, now), cfg = B.cfg(), can = st.canWrite !== false;
  const ran = rows.reduce((n, r) => n + r.ran, 0), shipped = rows.reduce((n, r) => n + r.shipped, 0);
  const out = rows.filter(r => r.state === "benched" || r.state === "fired").length;
  const evs = (st.foreman || []).slice().sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 8);
  const por = CX.myc && CX.myc.sprite ? CX.myc.sprite("Warlord", "#b3261e", "Foreman") : "";
  // trouble first (fired, benched, warned), then who worked by shipped count; idle agents fold into one line
  const rank = { fired: 0, benched: 1, warned: 2 };
  const busy = rows.filter(r => r.ran || r.state in rank).sort((a, b) => ((rank[a.state] ?? 3) - (rank[b.state] ?? 3)) || (b.shipped - a.shipped) || (b.ran - a.ran));
  const shown = busy.slice(0, 12), idle = rows.length - shown.length;
  const chip = r => r.state === "fired" ? "Fired" : r.state === "benched" ? "Benched" : r.strikes ? `Strike ${r.strikes}` : r.shipped ? "Good" : r.ran ? "No output" : "Idle";
  const line = !cfg.on ? "I'm off. The crew runs without me." : out ? `${out} agent${out === 1 ? " is" : "s are"} out of the rota. Ship, or you're next.`
    : ran && !shipped ? `${ran} jobs, nothing shipped. That ends now.` : shipped ? `${shipped} shipped this shift. Keep it coming.` : "Waiting for the crew to ship something.";
  return `<div class="fm-in"><div class="fm-who"><span class="fm-por">${por}</span><div><p class="fm-kick">◆ Ranks above Atlas</p><h3>The Foreman</h3><p class="fm-line">“${H(line)}”</p>
      <p class="fm-stat">Last 6 hours: <b>${shipped}</b> shipped of <b>${ran}</b> jobs</p></div>
      <div class="fm-ctl"><button class="lv-full" data-fm="on" ${can ? "" : "disabled"} aria-pressed="${cfg.on ? "true" : "false"}">${cfg.on ? "Foreman: on" : "Foreman: off"}</button>
        <button class="lv-full" data-fm="fire" ${can && cfg.on ? "" : "disabled"} aria-pressed="${cfg.fire ? "true" : "false"}">${cfg.fire ? "Firing: on" : "Firing: off (bench only)"}</button></div></div>
    <div class="fm-cols"><div><h4>Production board</h4>${shown.length ? `<ol class="fm-board">${shown.map(r => `<li class="fm-${H(r.state)}"><b>${H(r.name)}</b><span>${r.shipped}/${r.ran} shipped${r.looping ? " · looping" : ""}</span><em>${H(chip(r))}</em></li>`).join("")}</ol>` : `<p class="lv-empty">${rows.length ? "Nobody has run a job this shift." : "No crew yet."}</p>`}${idle && shown.length ? `<p class="fm-idle">+ ${idle} idle this shift</p>` : ""}</div>
      <div><h4>Foreman's log</h4>${evs.length ? `<ol class="fm-log">${evs.map(e => `<li class="fm-e-${H(e.type)}${e.undone ? " undone" : ""}"><div><b>${e.type === "close" ? `Closed ${H(e.count)} duplicate jobs` : `${H(e.agent)} ${H(VERB[e.type] || e.type)}`}</b>${e.type === "fire" && e.hired ? ` · hired ${H(e.hired.name)}` : ""}${e.movedTo ? ` · jobs to ${H(e.movedTo)}` : ""}</div>
          <small>${H(clip(e.why, 110))} · ${H(ago(e.at, now))}${e.undone ? " · undone" : ""}</small>${can && !e.undone && /^(fire|bench|warn|hire|close)$/.test(e.type) ? `<button class="fm-undo" data-fmundo="${H(e.id)}">Undo</button>` : ""}</li>`).join("")}</ol>`
        : `<p class="lv-empty">Nothing yet. I check the crew every minute: one strike for ${B.EMPTY_RUNS} empty jobs in a row, benched at two, fired at three.</p>`}</div></div></div>`;
};
B.paint = function paint() {
  const el = document.getElementById("lvBoss"); if (!el) return;
  const { S: st } = G(); if (!st || !st.loaded) return;
  const now = Date.now(), html = B.panel(st, now), key = html.length + "|" + html.slice(0, 200) + Math.floor(now / 30e3) + JSON.stringify((st.foreman || []).map(e => e.id + e.undone));
  if (B._key === key) return; B._key = key; el.innerHTML = html;
};

B.init = function init() {
  if (B._inited) return; B._inited = true;
  document.addEventListener("click", async e => {
    const u = e.target.closest && e.target.closest("[data-fmundo]"); if (u) { u.disabled = true; await B.undo(u.dataset.fmundo); B._key = ""; B.paint(); return; }
    const c = e.target.closest && e.target.closest("[data-fm]"); if (c) { const k = c.dataset.fm, cur = B.cfg(); await B.setCfg({ [k]: !cur[k] }); B._key = ""; B.paint();
      say(k === "on" ? (cur.on ? "The Foreman is off." : "The Foreman is on: it scores output every minute.") : (cur.fire ? "Firing is off: the Foreman benches at most." : "Firing is on: three strikes and an agent is out.")); }
  });
  setTimeout(loadCfg, 3000); setInterval(loadCfg, 60000);
  setTimeout(() => B.tick().catch(() => {}), 20000); setInterval(() => B.tick().catch(() => {}), B.TICK);
};
if (typeof document !== "undefined" && document.addEventListener) {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => B.init(), { once: true }); else B.init();
}
