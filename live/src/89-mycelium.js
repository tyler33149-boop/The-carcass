// 89-mycelium.js: the Mycelium layer (v54). A shared network under the crew, like the threads under a forest floor:
// every job leaves a trail (what it did, the files, the next step), an agent that stops with work left leaves a
// handoff (a "spore") that the right teammate picks up, and every run starts by sensing what the rest of the crew is
// doing right now. Work flows from one agent to the next without waiting for Atlas to plan it again.
//
// It also narrates: every tool call becomes a present-tense line ("Reading etsy.com", "Writing pricing.md") with the
// screen that goes with it, which the Live view (the "Live" tab under Today) shows like a screen share with a
// cursor, under an org tree of the crew.
//
// Rules it keeps: a handoff never runs a job the agent already finished (the page's work log checks every pick-up),
// and a handoff whose next step is an owner step (publishing, pricing, spending, connecting a tool, contacting
// people) is never routed to an agent: it waits for the owner, and the agent is told to use request_human_approval.
//
// Pure helpers (say, needsOwner, context, pickFor, tree, live) take their data as arguments so tests can run them in
// node. The glue (tools, doing, saw, start, finish, route, render) reads the page's globals when called.
const CX = window.CX = window.CX || {};
const M = CX.myc = CX.myc || {};
const H = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const ago = (t, now) => { if (!t) return ""; const s = Math.max(0, (now - t) / 1000); return s < 60 ? "just now" : s < 3600 ? Math.round(s / 60) + "m ago" : s < 86400 ? Math.round(s / 3600) + "h ago" : Math.round(s / 86400) + "d ago"; };
const host = u => { try { return new URL(String(u)).hostname.replace(/^www\./, ""); } catch { return clip(u, 40); } };
const core = p => String(p || "").replace(/^\[[^\]]{0,300}\]\n/, "").replace(/^Finish your last job[^\n]*\nJob: /i, "").replace(/^Brief from [^\n:]{1,60}:\s*/i, "")
  .replace(/^SCHEDULED JOB \([^)]*\):\s*/i, "").replace(/^FREE TIME[^\n]*\n?/i, "");
const words = s => new Set((String(s || "").toLowerCase().match(/[a-z0-9][a-z0-9.-]{2,}/g) || []).filter(w => !STOP.has(w)));
const STOP = new Set("the and for with that this from your you are was were have has into what when then them they their about each make made more most only also just like need needs file files job jobs work brief task team agent owner".split(" "));

M.HANDOFFS_A_RUN = 2;     // handoffs one run may leave
M.TRIES = 2;              // times the router offers one handoff before it waits for Atlas or the owner
M.FRESH = 36 * 3600e3;    // trails and handoffs older than this drop out of the prompt
M.LIVE_KEEP = 25e3;       // how long a "Done with ..." bubble stays up

/* ---------- owner steps: a handoff that needs one is never routed to an agent ---------- */
const OWNER_RX = /\b(publish(es|ing)?|go(es)? live|post (it |them )?(publicly|live)|put (it |them )?on sale|list (it|them) for sale|set (the |a )?price|change (the )?price|spend(ing)?|purchase|buy (ads?|credits?|a domain)|pay for|subscribe|(connect|hook up|link)(s|ing)? ([\w.-]+ ){0,3}(tool|account|connector|store|app|wallet)|sign(ing)? ?up|open (an )?account|log ?in to|send (it |them )?to (customers?|buyers?|people|subscribers)|email (customers?|buyers?|people))\b/i;
M.needsOwner = text => OWNER_RX.test(String(text || ""));

/* ---------- narration: a tool call becomes a present-tense line and a screen ---------- */
// -> { say, app, target, body }. app is one of browser, editor, terminal, chat, mail, office, notes, think.
M.say = function say(tool, args) {
  const a = args || {}, t = String(tool || "");
  const q = s => `“${clip(s, 60)}”`, f = n => clip(n || "a file", 48);
  switch (t) {
    case "web_search": return { say: `Searching ${q(a.query)}`, app: "browser", target: "search: " + clip(a.query, 80), body: "" };
    case "web_fetch": return { say: `Reading ${host(a.url)}`, app: "browser", target: clip(a.url, 120), body: "" };
    case "deep_research": return { say: `Researching ${q(a.question || a.query || a.q)}`, app: "browser", target: "research: " + clip(a.question || a.query || a.q, 80), body: "" };
    case "web_automation": return { say: `Using ${host(a.url)}: ${clip(a.goal, 50)}`, app: "browser", target: clip(a.url, 120), body: clip(a.goal, 300) };
    case "check_site": return { say: `Checking the site ${f(a.name)}`, app: "browser", target: f(a.name), body: "" };
    case "save_file": return { say: `Writing ${f(a.name)}`, app: "editor", target: f(a.name), body: String(a.content || "").slice(0, 4000) };
    case "edit_file": return { say: `Editing ${f(a.name)}`, app: "editor", target: f(a.name), body: String(a.replace || a.new_text || a.content || "").slice(0, 4000) };
    case "read_file": return { say: `Opening ${f(a.name)}`, app: "editor", target: f(a.name), body: "" };
    case "list_files": return { say: "Looking through the files", app: "editor", target: "files", body: "" };
    case "lint_file": return { say: `Checking ${f(a.name)}`, app: "terminal", target: f(a.name), body: "" };
    case "run_code": return { say: "Running code", app: "terminal", target: "code lab", body: String(a.src || a.code || "").slice(0, 3000) };
    case "post_to_board": return { say: `Posting in #${clip(a.channel || "general", 24)}`, app: "chat", target: "#" + clip(a.channel || "general", 24), body: String(a.body || "").slice(0, 1200) };
    case "read_board": return { say: "Reading the board", app: "chat", target: "#board", body: "" };
    case "delegate_task": return { say: `Handing a job to ${clip(a.agent_name, 24)}`, app: "chat", target: "@" + clip(a.agent_name, 24), body: String(a.brief || "").slice(0, 1200) };
    case "team_status": return { say: "Checking who is free", app: "chat", target: "team", body: "" };
    case "report_to_owner": return { say: "Writing the report for you", app: "mail", target: "Report to the owner", body: String(a.summary || "").slice(0, 1200) };
    case "request_human_approval": return { say: "Asking you to approve a step", app: "mail", target: "Approval", body: String(a.summary || a.action || a.details || "").slice(0, 1200) };
    case "ask_owner": return { say: "Talking a problem through with you", app: "mail", target: "Approvals", body: String(a.problem || a.summary || "").slice(0, 1200) };
    case "report_issue": return { say: "Telling Floater about a problem", app: "mail", target: "Floater", body: String(a.problem || "").slice(0, 1200) };
    case "request_ability": return { say: "Asking for a tool", app: "mail", target: "Approvals", body: String(a.why || "").slice(0, 600) };
    case "ask_knowledge": return { say: `Checking the Knowledge Core for ${q(a.question || a.q || a.query)}`, app: "notes", target: "Knowledge Core", body: "" };
    case "save_knowledge": return { say: "Adding to the Knowledge Core", app: "notes", target: "Knowledge Core", body: String(a.answer || a.a || "").slice(0, 1200) };
    case "save_memory": return { say: "Saving a note for later", app: "notes", target: "My notes", body: String(a.note || "").slice(0, 1200) };
    case "read_memory": return { say: "Reading my notes", app: "notes", target: "My notes", body: "" };
    case "deliver": return { say: `Delivering ${f(a.name)}`, app: "editor", target: f(a.name), body: "" };
    case "calculate": return { say: "Working out the numbers", app: "terminal", target: "calculator", body: String(a.expression || a.expr || "").slice(0, 600) };
    case "mycelium": return { say: a.action === "handoff" ? `Leaving a handoff: ${clip(a.goal, 50)}` : a.action === "pick_up" ? "Picking up a handoff" : "Sensing what the crew is doing",
      app: "chat", target: "Mycelium", body: String(a.next || a.goal || "").slice(0, 800) };
    case "test_page": return { say: `Testing ${f(a.file)}`, app: "page", target: f(a.file), body: "" };
    case "propose_listing": return { say: "Drafting a shop listing for you to price", app: "office", target: "Listing", body: String(a.title || "").slice(0, 300) };
    case "city_planner": return { say: a.action === "build" ? `Building ${clip(a.name || a.kind, 30)}` : "Planning the city", app: "office", target: "City planner", body: "" };
    case "market": return { say: "At the crew market", app: "office", target: "Market", body: "" };
  }
  if (/^make_/.test(t)) { const kind = t.slice(5).replace(/_/g, " "); return { say: `Making a ${kind}${a.name || a.title ? " " + clip(a.name || a.title, 40) : ""}`, app: "office", target: clip(a.name || a.title || kind, 60), body: clip(a.title || a.outline || "", 600) }; }
  if (/trade|portfolio/.test(t)) return { say: "Looking at the markets", app: "office", target: "Trading", body: "" };
  if (/drive/.test(t)) return { say: "Working in Google Drive", app: "office", target: "Drive", body: "" };
  if (/video/.test(t)) return { say: "Researching videos", app: "browser", target: "vidIQ", body: "" };
  return { say: `Using ${t.replace(/_/g, " ") || "a tool"}`, app: "think", target: t, body: "" };
};

/* ---------- what an agent senses at the start of a run ---------- */
// d = { me: {id, name, dept}, task, tasks, myc, names: id -> {name, dept}, now, lean }
M.context = function context(d) {
  const now = d.now, me = d.me || {}, tasks = (d.tasks || []).filter(Boolean), myc = (d.myc || []).filter(Boolean), names = d.names || {};
  const mine = words(core(d.task?.prompt)), rel = text => { let n = 0; for (const w of words(text)) if (mine.has(w)) n++; return n; };
  const deptOf = id => (names[id] || {}).dept || "";
  const max = d.lean ? 2 : 4;
  // teammates working now: same department or overlapping work first
  const now1 = tasks.filter(x => x.status === "running" && x.agentId !== me.id).map(x => ({ x, s: rel(x.prompt) * 2 + (deptOf(x.agentId) === me.dept ? 1 : 0) }))
    .sort((a, b) => b.s - a.s).slice(0, max).map(({ x }) => `- ${x.agent || (names[x.agentId] || {}).name || "?"}: ${clip(core(x.prompt), 110)}`);
  const trails = myc.filter(m => m.kind === "trail" && m.agentId !== me.id && now - (m.createdAt || 0) < M.FRESH)
    .map(m => ({ m, s: rel(m.goal + " " + m.did + " " + (m.files || []).join(" ")) * 2 + (m.dept === me.dept ? 1 : 0) })).filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s || b.m.createdAt - a.m.createdAt).slice(0, max)
    .map(({ m }) => `- ${m.agent}, ${ago(m.createdAt, now)}: ${clip(m.did || m.goal, 150)}${m.files?.length ? ` (files: ${m.files.slice(0, 3).join(", ")})` : ""}${m.next ? `. Next: ${clip(m.next, 100)}` : ""}`);
  const spores = myc.filter(m => m.kind === "spore" && m.status === "open" && m.fromId !== me.id && now - (m.createdAt || 0) < M.FRESH * 2)
    .filter(m => !m.to || m.to === me.name).filter(m => !m.dept || m.dept === me.dept || m.to === me.name || rel(m.goal + " " + m.next) > 1)
    .sort((a, b) => (b.to === me.name) - (a.to === me.name) || rel(b.goal + " " + b.next) - rel(a.goal + " " + a.next)).slice(0, max)
    .map(m => `- [${m.id}] from ${m.from}${m.to ? " to you" : ""}: ${clip(m.goal, 120)}. Next step: ${clip(m.next, 140)}${m.needsOwner ? " (needs the owner's OK first: use request_human_approval)" : ""}`);
  const lines = ["MYCELIUM (the crew's shared network: who is doing what, and what teammates left for others):"];
  lines.push(now1.length ? "Working right now:\n" + now1.join("\n") : "Working right now: nobody else.");
  if (trails.length) lines.push("Fresh trails you can build on (finished work: don't redo it, take the next step):\n" + trails.join("\n"));
  if (spores.length) lines.push("Open handoffs that fit you (mycelium action pick_up with the id takes one on in this run):\n" + spores.join("\n"));
  lines.push("If a teammate is already doing your job, build on theirs and say so. If you stop with work left, leave a handoff (mycelium action handoff: what's done, the files, the exact next step) so the right teammate picks it up.");
  return lines.join("\n");
};

/* ---------- the router: who should take an open handoff ---------- */
// spore, agents = [{id, name, dept, lead, busy, queued, away}] -> the chosen agent's id, or null
M.pickFor = function pickFor(spore, agents) {
  if (!spore || spore.status !== "open" || spore.needsOwner || (spore.tries || 0) >= M.TRIES) return null;
  const ok = (agents || []).filter(a => a && !a.away && a.id !== spore.fromId);
  if (spore.to) { const a = ok.find(x => x.name.toLowerCase() === String(spore.to).toLowerCase()); return a && !a.busy && !a.queued ? a.id : null; }
  const pool = ok.filter(a => !spore.dept || a.dept === spore.dept);
  const free = pool.filter(a => !a.busy && !a.queued).sort((a, b) => (a.lead - b.lead) || a.name.localeCompare(b.name));   // workers before leads
  return free[0]?.id || null;
};

/* ---------- the org tree for the Live view ---------- */
// agents = [{id, name, bossId, dept, apex}] -> { top, groups: [{ lead, members }] }, at most one level of members per lead
M.tree = function tree(agents) {
  const list = (agents || []).filter(Boolean), byId = Object.fromEntries(list.map(a => [a.id, a]));
  const top = list.find(a => a.apex) || list.find(a => !a.bossId || !byId[a.bossId]) || null;
  if (!top) return { top: null, groups: [] };
  const kids = id => list.filter(a => a.bossId === id && a.id !== top.id);
  const groups = kids(top.id).map(lead => {
    const members = [], seen = new Set([lead.id]); let edge = kids(lead.id);
    while (edge.length && members.length < 12) { const next = []; for (const a of edge) if (!seen.has(a.id)) { seen.add(a.id); members.push(a); next.push(...kids(a.id)); } edge = next; }
    return { lead, members };
  });
  const placed = new Set([top.id, ...groups.flatMap(g => [g.lead.id, ...g.members.map(m => m.id)])]);
  const loose = list.filter(a => !placed.has(a.id));
  if (loose.length) groups.push({ lead: null, members: loose });   // agents with no boss in the tree
  return { top, groups };
};

/* ---------- state for one agent in the Live view ---------- */
// L = this page's narration, N = the shared "now" record (from another device), t = running task -> what to show
M.live = function live(L, N, t, now) {
  const src = L && (!N || (L.at || 0) >= (N.at || 0)) ? L : N;
  if (!src && !t) return null;
  const s = src || {};
  return { say: s.say || (t ? "Thinking it through" : ""), app: s.app || "think", target: s.target || "", body: s.body || "", out: s.out || "",
    step: s.step || 0, at: s.at || 0, page: s.page || null, task: t ? clip(core(t.prompt), 140) : clip(s.task || "", 140), brain: t?.brain || s.brain || "" };
};

/* ================= glue: runs inside the page ================= */
const G = () => { try { return { S, db }; } catch { return { S: null, db: null }; } };
const nowMs = () => Date.now();
M.L = M.L || {};          // agentId -> local narration { say, app, target, body, out, step, at, task }
M.done = M.done || {};    // agentId -> { text, at } the last "Done with ..." bubble
const lastWrite = {};
const dname = a => { try { return DEPTS[deptOf(a)][0]; } catch { return ""; } };

function share(agent, rec) {   // one shared "now" record per agent, at most every 4 s, so a phone can watch the desktop's crew
  const { db } = G(); if (!db) return;
  const t = nowMs(); if (t - (lastWrite[agent.id] || 0) < 4000 && !rec.final) return; lastWrite[agent.id] = t;
  db.doc("mycelium/now-" + agent.id).set({ kind: "now", agentId: agent.id, agent: agent.name, say: rec.say || "", app: rec.app || "", target: clip(rec.target, 120),
    body: String(rec.body || "").slice(0, 800), out: String(rec.out || "").slice(0, 600), step: rec.step || 0, task: clip(rec.task, 200), done: !!rec.final, at: t, createdAt: t }).catch(() => {});
}

M.start = function start(agent, t) {
  M.L[agent.id] = { say: "Reading the brief", app: "think", target: "", body: clip(core(t.prompt), 600), out: "", step: 0, at: nowMs(), task: core(t.prompt) };
  delete M.done[agent.id]; share(agent, M.L[agent.id]);
};
M.doing = function doing(agent, tool, args) {
  const n = M.say(tool, args), cur = M.L[agent.id] || {};
  M.L[agent.id] = { ...cur, ...n, out: "", step: (cur.step || 0) + 1, at: nowMs() };
  share(agent, M.L[agent.id]);
};
M.saw = function saw(agent, tool, args, out) {
  const cur = M.L[agent.id]; if (!cur || typeof out !== "string") return;
  if (/^(web_|deep_research|read_file|run_code|lint_file|ask_knowledge|read_board|read_memory|team_status|list_files|calculate|check_site)/.test(tool)) cur.out = out.slice(0, 2500);
};
M.finish = async function finish(agent, t, status, result, files) {
  const say = status === "done" ? `Done with “${clip(core(t.prompt), 60)}”` : status === "error" ? "Stopped on an error" : status === "timeout" ? "Ran out of time" : "Stopped";
  M.done[agent.id] = { text: say, at: nowMs(), status };
  const L = M.L[agent.id]; if (L) { L.say = say; L.at = nowMs(); }
  share(agent, { ...(L || {}), say, final: true });
  const { S: st, db } = G(); if (!db || !st) return;
  // the trail: what this job did, the files and the next step, so nobody redoes it
  const text = String(result || "");
  const next = (text.match(/(?:^|\n)\s*(?:\*\*)?next(?: step| steps)?(?:\*\*)?\s*[:\-–]\s*(.+)/i) || [])[1] || "";
  if (status === "done" || (files || []).length) await db.collection("mycelium").add({ kind: "trail", agentId: agent.id, agent: agent.name, dept: (() => { try { return deptOf(agent); } catch { return ""; } })(),
    taskId: t.id, goal: clip(core(t.prompt), 240), did: clip(text.replace(/\[[^\]]{0,300}\]/g, ""), 320), files: (files || []).slice(0, 6), next: clip(next, 200), status, createdAt: nowMs() }).catch(() => {});
  let unfinished = false; try { unfinished = !!needsFollowUp(status, result, t.contN); } catch {}
  // a job with a brief is checked against it first (CX.brief), and only then goes to a tester, so two fixes never run at once
  try { if (!t.brief && !t.crew) await qaAfter(agent, t, status, files, unfinished); } catch (e) { console.warn("CX mycelium quality check", e); }
  // a handoff this job took on is done, or open again if the job failed
  for (const m of (st.myc || [])) if (m && m.kind === "spore" && m.status === "taken" && m.taskId === t.id)
    await db.doc("mycelium/" + m.id).update(status === "done" ? { status: "done", doneAt: nowMs() } : { status: "open", takenBy: "", taskId: "", tries: (m.tries || 0) + 1 }).catch(() => {});
};

const testerOk = (agent, t) => { try { return CHECKERS.includes(agent.listing) || /^qa(-fix)?:/.test(String(t.source || "")) || abilityOn(agent, "code"); } catch { return false; } };
// the "mycelium" tool every agent gets
M.tools = function tools(agent, t, logStep) {
  let left = M.HANDOFFS_A_RUN;
  return [{ name: "mycelium",
    description: "The crew's shared network. In a quality-check job, action 'verdict' gives your result: pass true, or pass false with fixes (a numbered list). action 'sense': who is working on what right now, fresh trails (finished work to build on) and open handoffs. 'handoff': leave unfinished work for the right teammate (goal, done, next, files; optional to = an agent's name, or dept) and it is picked up automatically; owner steps (publishing, prices, spending, connecting tools, contacting people) wait for the owner instead. 'pick_up': take an open handoff on in this run (id). Returns what it did.",
    inputSchema: { type: "object", properties: { action: { type: "string", enum: ["sense", "handoff", "pick_up", "verdict"] }, pass: { type: "boolean" }, fixes: { type: "string" }, notes: { type: "string" }, goal: { type: "string" }, done: { type: "string", description: "what is finished so far" },
      next: { type: "string", description: "the exact next step" }, files: { type: "array", items: { type: "string" } }, to: { type: "string" }, dept: { type: "string" }, id: { type: "string" } }, required: ["action"] },
    execute: async ({ action, goal, done, next, files, to, dept, id, pass, fixes, notes }) => {
      const { S: st, db } = G(); if (!st || !db) throw new Error("The Mycelium isn't reachable in this view.");
      if (action === "sense") { logStep("sensed the Mycelium"); return M.promptFor(agent, t, false); }
      if (action === "handoff") {
        if (left <= 0) throw new Error(`That's ${M.HANDOFFS_A_RUN} handoffs this run. Finish what you can and report.`);
        const g = clip(goal, 300), nx = clip(next, 400);
        if (g.length < 10 || nx.length < 10) throw new Error("Give the goal and the exact next step (a sentence each).");
        let target = null; if (to) { try { target = agentByName(to); } catch {} if (!target) throw new Error("No agent named " + to + "."); if (target.id === agent.id) throw new Error("A handoff goes to someone else."); }
        const twin = (st.myc || []).find(m => m && m.kind === "spore" && (m.status === "open" || m.status === "taken") && words(m.goal).size && [...words(g)].filter(w => words(m.goal).has(w)).length >= Math.max(3, words(g).size * 0.7));
        if (twin) return `There is already a handoff for this (${twin.id}, ${twin.status === "taken" ? "picked up by " + twin.takenBy : "open"}). Not added again.`;
        const owner = M.needsOwner(nx);
        const dp = target ? (() => { try { return deptOf(target); } catch { return ""; } })() : String(dept || "").toLowerCase().replace(/[^a-z_]/g, "");
        const ref = await db.collection("mycelium").add({ kind: "spore", from: agent.name, fromId: agent.id, to: target ? target.name : "", dept: dp, goal: g, done: clip(done, 600), next: nx,
          files: (Array.isArray(files) ? files : files ? [files] : []).map(x => clip(x, 80)).slice(0, 6), needsOwner: owner, status: "open", tries: 0, fromTask: t.id, createdAt: nowMs() });
        left--; logStep(`left a handoff${target ? " for " + target.name : ""}`);
        return owner ? `Left handoff ${ref.id}. Its next step is an owner step, so it waits for the owner: ask with request_human_approval if you haven't.`
          : `Left handoff ${ref.id}. ${target ? target.name : "The right teammate"} picks it up when free. Carry on or report.`;
      }
      if (action === "pick_up") {
        const snap = await db.doc("mycelium/" + String(id || "")).get().catch(() => null);
        const m = snap && snap.exists ? { id: snap.id, ...snap.data() } : null;
        if (!m || m.kind !== "spore") throw new Error("No handoff with that id. mycelium action sense lists the open ones.");
        if (m.status !== "open") throw new Error(`That handoff is ${m.status === "taken" ? "already picked up by " + m.takenBy : m.status}.`);
        if (m.to && m.to !== agent.name) throw new Error(`That handoff is for ${m.to}.`);
        if (m.needsOwner) throw new Error("That handoff needs the owner's OK first. Ask with request_human_approval; don't do the owner step yourself.");
        await db.doc("mycelium/" + m.id).update({ status: "taken", takenBy: agent.name, takenById: agent.id, taskId: t.id, takenAt: nowMs() });
        logStep(`picked up ${m.from}'s handoff`);
        return `Picked up. From ${m.from}:\nGoal: ${m.goal}\nDone so far: ${m.done || "(not given)"}\nFiles: ${(m.files || []).join(", ") || "(none)"}\nNext step: ${m.next}\nDo the next step in this run, then report.`;
      }
      if (action === "verdict") { const out = await M.qaVerdict(agent, t, pass === true || pass === "true", fixes, notes); logStep(pass === true || pass === "true" ? "passed the check" : "sent fixes back"); return out; }
      throw new Error("action is sense, handoff, pick_up or verdict");
    } }, ...(testerOk(agent, t) ? [{ name: "test_page",
    description: "Test a saved .html page like a person would: it opens in a sandbox and does your steps with real clicks and typing, then tells you which steps passed, the page errors and console. The owner watches it live. steps: [{do:'click', target:'button text or CSS selector'}, {do:'type', target:'field placeholder, label or selector', text:'...'}, {do:'press', key:'Enter'}, {do:'expect', text:'words that should be on the page'}, {do:'wait', ms:500}]. inputs: saved files the page may read (readFile).",
    inputSchema: { type: "object", properties: { file: { type: "string" }, steps: { type: "array", items: { type: "object" } }, inputs: { type: "array", items: { type: "string" } } }, required: ["file", "steps"] },
    execute: async ({ file, steps, inputs }) => {
      const f = await findFile(file, true); if (!/\.html?$/i.test(f.name)) throw new Error("test_page takes a saved .html page. Use run_code for other code.");
      const list = (Array.isArray(steps) ? steps : []).slice(0, 25); if (!list.length) throw new Error("Give the steps: click, type, press, expect or wait.");
      const fl = {}; for (const n of (Array.isArray(inputs) ? inputs : []).slice(0, 8)) { const x = await findFile(n, true); fl[String(x.name).split(/[\\/]/).pop()] = String(x.content || ""); }
      const r = await M.runPage(f.content, list, fl, st => {
        const cur = M.L[agent.id] || {}; M.L[agent.id] = { ...cur, say: st.say, app: "page", target: f.name, page: { html: st.html, rect: st.rect, vw: st.vw, vh: st.vh, ok: st.ok }, step: (cur.step || 0) + 1, at: nowMs() };
        share(agent, { ...M.L[agent.id], body: "" });
      });
      logStep(`tested ${f.name}: ${r.steps.filter(x => x.ok).length} of ${r.steps.length} steps passed`);
      return M.pageReport(f.name, r);
    } }] : [])];
};

M.promptFor = function promptFor(agent, t, lean) {
  const { S: st } = G(); if (!st) return "";
  const names = {}; for (const a of st.agents || []) { let dp = ""; try { dp = deptOf(a); } catch {} names[a.id] = { name: a.name, dept: dp }; }
  let dp = ""; try { dp = deptOf(agent); } catch {}
  if (lean == null) { try { lean = leanOn(); } catch { lean = false; } }
  return M.context({ me: { id: agent.id, name: agent.name, dept: dp }, task: t, tasks: st.tasks, myc: st.myc, names, now: nowMs(), lean });
};

// the queue is empty: open handoffs go to a free teammate before Atlas plans new work. true when it queued one.
M.route = async function route() {
  const { S: st, db } = G(); if (!st || !db || st.canWrite === false || M._routing) return false;
  for (const m of (st.myc || [])) {   // a pick-up the runner skipped (stale, repeat, the work mix) is dropped, never retried in a loop
    const tk = m && m.kind === "spore" && m.status === "taken" && m.taskId ? (st.tasks || []).find(x => x.id === m.taskId) : null;
    if (tk && tk.status === "skipped") await db.doc("mycelium/" + m.id).update({ status: "dropped", note: clip(tk.result, 200) }).catch(() => {});
  }
  const open = (st.myc || []).filter(m => m && m.kind === "spore" && m.status === "open" && !m.needsOwner && (m.tries || 0) < M.TRIES && nowMs() - (m.createdAt || 0) < M.FRESH * 2)
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  if (!open.length) return false;
  M._routing = true;
  try {
    const crew = (st.agents || []).map(a => { let dp = "", away = false, lead = false; try { dp = deptOf(a); away = !!unavailable(a); lead = isLead(a); } catch {}
      return { id: a.id, name: a.name, dept: dp, lead, away, busy: !!(st.running || {})[a.id], queued: (st.tasks || []).some(x => x.agentId === a.id && x.status === "queued") }; });
    for (const m of open) {
      const id = M.pickFor(m, crew); if (!id) continue;
      const who = st.agents.find(a => a.id === id); if (!who) continue;
      const brief = `Brief from ${m.from} (Mycelium handoff):\n${m.goal}\nDone so far: ${m.done || "(not given)"}\nFiles: ${(m.files || []).join(", ") || "(none)"}\nYour step: ${m.next}`;
      let prior = null; try { prior = doneBefore(st.tasks, id, brief, nowMs() - REDO_DAYS * 864e5)[0] || sameInFlight(st.tasks, id, brief); } catch {}
      if (prior) { await db.doc("mycelium/" + m.id).update({ status: "done", doneAt: nowMs(), note: `${who.name} already did this` }).catch(() => {}); continue; }
      const tid = await addTask(who, brief, "myc:" + m.from, 1);
      await db.doc("mycelium/" + m.id).update({ status: "taken", takenBy: who.name, takenById: who.id, taskId: tid, takenAt: nowMs(), tries: (m.tries || 0) + 1 });
      try { (S.logs[who.id] ||= []).push(`picked up ${m.from}'s handoff`); } catch {}
      return true;
    }
    return false;
  } finally { M._routing = false; }
};


/* ================= quality checks: a tester checks finished work in rounds ================= */
// A job that made files gets a check by a tester (a Checker, QA engineer or code reviewer, else the department's
// lead). The tester opens the files, clicks through any page with test_page, and gives a verdict. "Fix" sends a
// numbered list back to the maker; the maker's fix is checked again, up to M.QA_ROUNDS rounds. Nothing here ever
// publishes or contacts anyone; a check is an ordinary job, so the work log and the daily limits still apply.
M.QA_ROUNDS = 3;          // for pages, games and code. A document gets one check and one fix
const MAKES = /\.(html?|js|mjs|py|gd|cs|lua|json|svg|css)$/i;
M.roundsFor = files => (files || []).some(f => MAKES.test(f)) ? M.QA_ROUNDS : 1;
M.QA_DAILY = 10;          // checks a day, so quality checks never eat the crew's runs
const QA_EXT = /\.(md|txt|html?|json|csv|js|mjs|py|gd|cs|lua|svg|srt|css)$/i;
const CHECKERS = ["checker", "qa-engineer", "code-reviewer", "game-tester"];
// agents = [{id, name, dept, group, listing, lead, away, support, load}], maker = {id, dept, group} -> the tester's id, or null
// v56: a department's own tester first, then one from the same group (engineering, game studio...), then the company's
// Checker, then the maker's lead, then any tester; the least busy wins a tie. Before this, the first QA engineer in
// the list (Mobile's) checked everyone's work, finance ledgers included, and the queue piled up on one free agent.
M.pickChecker = function pickChecker(maker, agents) {
  const ok = (agents || []).filter(a => a && a.id !== maker.id && !a.away && !a.support);
  const chk = a => CHECKERS.includes(a.listing);
  const least = list => list.slice().sort((x, y) => (x.load || 0) - (y.load || 0))[0];
  const tiers = [ok.filter(a => chk(a) && a.dept === maker.dept), ok.filter(a => chk(a) && maker.group && a.group === maker.group),
    ok.filter(a => a.listing === "checker"), ok.filter(a => a.lead && a.dept === maker.dept), ok.filter(chk)];
  for (const t of tiers) if (t.length) return least(t).id;
  return null;
};
// should this finished job get a check? qas = the quality-check records of the last day
M.qaWanted = function qaWanted(t, status, files, unfinished, qas, now, on) {
  if (on === false || status !== "done" || unfinished || !t) return false;
  if (/^(qa|qa-fix|studio|webstudio|autopilot|chain|wander|curiosity):?/.test(String(t.source || ""))) return false;
  const f = (files || []).filter(n => QA_EXT.test(n)); if (!f.length) return false;
  const day = (qas || []).filter(q => q && now - (q.createdAt || 0) < 864e5);
  if (day.length >= M.QA_DAILY) return false;
  return !day.some(q => q.makerId === t.agentId && ["checking", "fixing"].includes(q.status) && f.some(n => (q.files || []).includes(n)));
};
M.qaPrompt = function qaPrompt(q) {
  return `QUALITY CHECKS, round ${q.round}/${M.roundsFor(q.files)}, for ${q.maker}'s work.
The brief was: ${clip(q.brief, 700)}
Files to check: ${(q.files || []).join(", ")}
${q.round > 1 && q.fixes ? `Last round you asked for these fixes. Check each one was done:\n${clip(q.fixes, 1500)}\n` : ""}1. Open every file with read_file. Check it does what the brief asked, is complete (no placeholders), and that facts, numbers and prices are right or marked "needs checking".
2. For an .html page, run test_page with real steps through its main flow: click its buttons and links, type into its fields, and expect the text that should appear.
3. Finish with mycelium action verdict: pass true if it is ready, or pass false with a numbered list of exact fixes. Don't fix it yourself: the maker gets your list.
Then report_to_owner in one or two sentences.`;
};
M.fixPrompt = function fixPrompt(q, checker, fixes) {
  return `QUALITY CHECKS, round ${q.round}/${M.roundsFor(q.files)}: ${checker} checked your work and found things to fix.
Files: ${(q.files || []).join(", ")}
Fix exactly these, save the files again (edit_file for small changes), and for an .html page run test_page once to see it works:
${clip(fixes, 2000)}
Then report_to_owner in one or two sentences. Don't start over.`;
};

function crewInfo(st) {
  return (st.agents || []).map(a => { let dp = "", away = false, lead = false, group = ""; try { dp = deptOf(a); away = !!unavailable(a); lead = isLead(a); group = DEPT_CAT[dp] || ""; } catch {}
    const load = (st.tasks || []).filter(t => t.agentId === a.id && (t.status === "queued" || t.status === "running")).length;
    return { id: a.id, name: a.name, dept: dp, group, listing: a.listing || "", lead, away, support: !!a.support, load }; });
}
async function qaCheck(q, checker, round) {   // queue a check of q by checker; returns the task id
  const { db } = G();
  const tid = await addTask(checker, M.qaPrompt({ ...q, round }), "qa:" + q.maker, 1);
  await db.doc("tasks/" + tid).update({ qaId: q.id });
  await db.doc("mycelium/" + q.id).update({ round, status: "checking", checker: checker.name, checkerId: checker.id, taskId: tid, updatedAt: nowMs() });
  return tid;
}
M.qaStart = async function qaStart(agent, t, files) {
  const { S: st, db } = G(); if (!st || !db) return null;
  const crew = crewInfo(st), me = crew.find(x => x.id === agent.id) || { id: agent.id, dept: "" };
  const cid = M.pickChecker(me, crew), checker = cid && st.agents.find(a => a.id === cid); if (!checker) return null;
  const f = (files || []).filter(n => QA_EXT.test(n)).slice(0, 6);
  const ref = await db.collection("mycelium").add({ kind: "qa", maker: agent.name, makerId: agent.id, files: f, brief: clip(core(t.prompt), 900), fromTask: t.id,
    round: 1, status: "checking", fixes: "", createdAt: nowMs(), updatedAt: nowMs() });
  await qaCheck({ id: ref.id, maker: agent.name, files: f, brief: clip(core(t.prompt), 900) }, checker, 1);
  return ref.id;
};
M.qaVerdict = async function qaVerdict(agent, t, pass, fixes, notes) {
  const { S: st, db } = G(); if (!st || !db) throw new Error("Quality checks aren't reachable in this view.");
  if (!/^qa:/.test(String(t.source || "")) || !t.qaId) throw new Error("A verdict is only for a quality-check job.");
  const snap = await db.doc("mycelium/" + t.qaId).get(); const q = snap.exists ? { id: snap.id, ...snap.data() } : null;
  if (!q) throw new Error("That quality check is gone.");
  if (q.status !== "checking" || q.taskId !== t.id) return `This round already has a verdict (${q.status}).`;
  if (pass) {
    await db.doc("mycelium/" + q.id).update({ status: "passed", notes: clip(notes, 600), doneAt: nowMs(), updatedAt: nowMs() });
    M.done[agent.id] = { text: "Everything checks out.", at: nowMs(), status: "done" }; M.flash = { text: "All checks passed", ok: true, at: nowMs() };
    return `Passed in round ${q.round}. ${q.maker}'s work is ready.`;
  }
  const fx = clip(fixes, 2000); if (fx.length < 10) throw new Error("List the exact fixes (numbered) so the maker can do them.");
  const rounds = M.roundsFor(q.files);
  if (rounds > 1 && q.round >= rounds) {
    await db.doc("mycelium/" + q.id).update({ status: "failed", fixes: fx, doneAt: nowMs(), updatedAt: nowMs() });
    try { await post(agent.name, `Quality checks: ${q.maker}'s ${(q.files || []).join(", ")} still needs work after ${rounds} rounds.\n${fx}`, "status"); } catch {}
    return `That was the last round (${rounds}). It's flagged on the board as needing work; don't queue more checks.`;
  }
  const maker = st.agents.find(a => a.id === q.makerId); if (!maker) throw new Error(q.maker + " isn't in the crew any more.");
  const tid = await addTask(maker, M.fixPrompt(q, agent.name, fx), "qa-fix:" + agent.name, 1);
  await db.doc("tasks/" + tid).update({ qaId: q.id });
  await db.doc("mycelium/" + q.id).update({ status: "fixing", fixes: fx, fixTask: tid, updatedAt: nowMs() });
  M.flash = { text: "The tester finished this round", ok: false, at: nowMs() };
  if (rounds === 1) return `Sent ${q.maker} your fixes. A document gets one check, so it's ready once they're in.`;
  return `Sent ${q.maker} your fixes. Their fix gets checked again in round ${q.round + 1}/${rounds}.`;
};
M.testCode = (agent, t, files) => { const code = (files || []).filter(f => /\.(html?|js|mjs|py|gd|cs|lua|json|svg)$/i.test(f)); return code.length ? qaAfter(agent, t, "done", code, false) : null; };
async function qaAfter(agent, t, status, files, unfinished) {   // the quality-check part of a finished job
  const { S: st, db } = G(); if (!st || !db) return;
  const qas = (st.myc || []).filter(m => m && m.kind === "qa");
  if (t.qaId && /^qa-fix:/.test(String(t.source || ""))) {   // a fix is done: check it again
    if (status !== "done" || unfinished) return;
    const snap = await db.doc("mycelium/" + t.qaId).get(); const q = snap.exists ? { id: snap.id, ...snap.data() } : null;
    const checker = q && st.agents.find(a => a.id === q.checkerId);
    if (q && q.status === "fixing" && M.roundsFor(q.files) === 1) { await db.doc("mycelium/" + q.id).update({ status: "fixed", doneAt: nowMs(), updatedAt: nowMs() }); return; }   // a document isn't checked again
    if (q && q.status === "fixing" && checker) await qaCheck(q, checker, (q.round || 1) + 1);
    return;
  }
  if (t.qaId && /^qa:/.test(String(t.source || ""))) {   // a check that ended without a verdict
    const snap = await db.doc("mycelium/" + t.qaId).get(); const q = snap.exists ? { id: snap.id, ...snap.data() } : null;
    if (q && q.status === "checking" && q.taskId === t.id && !unfinished) await db.doc("mycelium/" + q.id).update({ status: "unclear", notes: clip(t.result || "", 300), updatedAt: nowMs() });
    M.flash = { text: "The tester finished this round", ok: false, at: nowMs() };
    return;
  }
  if (M.roundsFor(files) === 1 && CX.first?.building?.(st.tasks, st.fileIdx)) return;   // while the owner's main thing isn't built, documents aren't passed round
  let on = true; try { on = (st.mycCfg || {}).qa !== false; } catch {}
  if (M.qaWanted(t, status, files, unfinished, qas, nowMs(), on)) await M.qaStart(agent, t, files);
}

/* ================= test_page: click through a page like a person, shown live ================= */
// Runs the page in a hidden sandbox (scripts only, no access to Carcass), does each step with real DOM events, and
// sends a snapshot of the page after every step so the Live view shows it with the cursor on the thing clicked.
const STEP_JS = String.raw`(()=>{const STEPS=__STEPS__,P=__PAUSE__;
const vis=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0};
const label=e=>String(e.innerText||e.value||e.placeholder||e.getAttribute("aria-label")||e.title||e.name||"").trim().replace(/\s+/g," ").slice(0,60);
const find=(q,kinds)=>{if(!q)return null;try{const e=document.querySelector(q);if(e)return e}catch{}const l=String(q).toLowerCase(),all=[...document.querySelectorAll(kinds)].filter(vis);
return all.find(e=>label(e).toLowerCase()===l)||all.find(e=>label(e).toLowerCase().includes(l))||all.find(e=>e.labels&&e.labels[0]&&e.labels[0].innerText.toLowerCase().includes(l))};
const snap=()=>{const c=document.documentElement.cloneNode(true);c.querySelectorAll("script").forEach(x=>x.remove());const a=[...document.querySelectorAll("input,textarea,select")],b=[...c.querySelectorAll("input,textarea,select")];
a.forEach((e,i)=>{const d=b[i];if(!d)return;if(e.tagName==="TEXTAREA")d.textContent=e.value;else if(e.type==="checkbox"||e.type==="radio"){if(e.checked)d.setAttribute("checked","")}else d.setAttribute("value",e.value)});return c.outerHTML.slice(0,250000)};
const box=e=>{if(!e)return null;const r=e.getBoundingClientRect();return{x:r.left,y:r.top,w:r.width,h:r.height}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
addEventListener("load",()=>setTimeout(async()=>{const res=[];for(let i=0;i<STEPS.length;i++){const s=STEPS[i]||{},act=String(s.do||s.action||"").toLowerCase(),q=s.target||s.text||s.selector;let e=null,ok=true,note="",say="";
try{if(act==="click"){e=find(q,"button,a,[role=button],input[type=submit],input[type=button],summary,label,[onclick],[tabindex]");say="Clicking “"+(e?label(e)||q:q)+"”";if(!e)throw new Error("nothing clickable matches "+JSON.stringify(q));e.scrollIntoView({block:"center"});await sleep(40);e.click()}
else if(act==="type"){e=find(s.target||s.into||s.selector,"input,textarea,[contenteditable]");say="Typing into “"+(e?e.placeholder||label(e)||s.target:s.target)+"”";if(!e)throw new Error("no field matches "+JSON.stringify(s.target||s.into));e.focus();if(e.isContentEditable)e.textContent=String(s.text??"");else e.value=String(s.text??"");e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}))}
else if(act==="press"){const k=s.key||"Enter";e=document.activeElement;say="Pressing "+k;for(const ty of["keydown","keypress","keyup"])(e||document).dispatchEvent(new KeyboardEvent(ty,{key:k,bubbles:true}));if(k==="Enter"&&e&&e.form&&e.form.requestSubmit)try{e.form.requestSubmit()}catch{}}
else if(act==="expect"){const t=String(s.text||"");say="Checking for “"+(t||q).slice(0,40)+"”";if(s.target&&!t){e=find(s.target,"*");ok=!!e}else{ok=document.body.innerText.toLowerCase().includes(t.toLowerCase());if(ok&&s.target)e=find(s.target,"*")}if(!ok)note="not on the page"}
else if(act==="wait"){say="Waiting";await sleep(Math.min(3000,Number(s.ms)||500))}
else throw new Error("unknown step "+JSON.stringify(act)+" (use click, type, press, expect or wait)")}catch(x){ok=false;note=String(x.message||x)}
await sleep(P);__lab.send("qa-step",{i,say,ok,note,rect:box(e),vw:innerWidth,vh:innerHeight,html:snap()});res.push({i,say,ok,note})}
__lab.done(JSON.stringify(res))},300))})()`;
M.STEP_JS = STEP_JS;
M.runPage = function runPage(html, steps, files, onStep, seconds) {
  return new Promise(resolve => {
    const id = "qa" + Math.random().toString(36).slice(2), out = { console: [], errors: [], steps: [], done: false, ms: 0 }, t0 = performance.now();
    const f = document.createElement("iframe"); f.setAttribute("sandbox", "allow-scripts allow-forms"); f.setAttribute("aria-hidden", "true"); f.tabIndex = -1; f.title = "page tester";
    f.style.cssText = "position:fixed;right:0;bottom:0;width:1024px;height:700px;opacity:0;pointer-events:none;border:0;z-index:-1";
    let fin = false;
    const finish = () => { if (fin) return; fin = true; removeEventListener("message", onMsg); clearTimeout(timer); f.remove(); out.ms = Math.round(performance.now() - t0); resolve(out); };
    const onMsg = e => { const d = e.data; if (!d || d.lab !== id || e.source !== f.contentWindow) return;
      if (d.k === "console") { if (out.console.length < 200) out.console.push(d.v); }
      else if (d.k === "error") { if (out.errors.length < 40) out.errors.push(d.v); }
      else if (d.k === "qa-step") { out.steps.push({ i: d.v.i, say: d.v.say, ok: d.v.ok, note: d.v.note }); try { onStep && onStep(d.v); } catch {} }
      else if (d.k === "done") { out.done = true; finish(); } };
    addEventListener("message", onMsg);
    const timer = setTimeout(finish, Math.max(4, Math.min(40, Number(seconds) || 4 + steps.length * 1.5)) * 1000);
    const runner = "<scr" + "ipt>" + STEP_JS.replace("__STEPS__", JSON.stringify(steps).replace(/</g, "\\u003c")).replace("__PAUSE__", "450") + "</scr" + "ipt>";
    let inj = ""; try { inj = labHarness(id) + labFilesScript(files || {}); } catch {}
    const src = String(html || "");
    f.srcdoc = (/<head[^>]*>/i.test(src) ? src.replace(/<head[^>]*>/i, m => m + inj) : inj + src) + runner;
    document.body.appendChild(f);
  });
};
M.pageReport = function pageReport(name, r) {
  const bad = r.steps.filter(s => !s.ok), L = [`TESTED ${name} with ${r.steps.length} step${r.steps.length === 1 ? "" : "s"} (${(r.ms / 1000).toFixed(1)} s${r.done ? "" : ", stopped at the time limit"}).`];
  L.push(r.steps.map(s => `${s.ok ? "PASS" : "FAIL"} ${s.i + 1}. ${s.say}${s.note ? ": " + s.note : ""}`).join("\n") || "No steps ran: the page may have failed before it loaded.");
  L.push(r.errors.length ? `PAGE ERRORS (${r.errors.length}):\n` + r.errors.slice(0, 10).map(e => "- " + clip(e.t, 400)).join("\n") : "PAGE ERRORS: none");
  if (r.console.length) L.push("CONSOLE (last 15):\n" + r.console.slice(-15).map(c => `[${c.m}] ${clip(c.t, 200)}`).join("\n"));
  L.push(bad.length || r.errors.length ? `${bad.length} step${bad.length === 1 ? "" : "s"} failed. Put each in your fixes with what you expected.` : "Every step passed.");
  return L.join("\n\n");
};

/* ================= the Live view (section #live) ================= */
/* v54.2: the RPG look. Every agent is a class with a pixel portrait and a level. The level uses the city's formula
   (1 + floor(sqrt(jobs done))), so a job finished is experience earned. Pure helpers: classOf, level, sprite. */
const CLASS = { command: "Knight", research: "Ranger", product: "Artificer", marketing: "Bard", finance: "Merchant", build: "Tinker" };
M.classOf = function classOf(c) {
  c = c || {};
  if (c.apex) return "Guild Master";
  if (c.support === "floater" || c.listing === "troubleshooter") return "Cleric";
  if (c.support) return "Tinker";
  if (CHECKERS.includes(c.listing)) return "Paladin";
  const d = String(c.dept || "").toLowerCase(); if (!d) return "Adventurer";
  if (CLASS[d]) return CLASS[d];
  for (const [rx, k] of CLASS_RX) if (rx.test(d)) return k;
  return CLASS_POOL[seedOf(d) % CLASS_POOL.length];   // any other district: a steady pick, so it never changes between visits
};
const CLASS_POOL = ["Knight", "Ranger", "Artificer", "Bard", "Merchant"];
const CLASS_RX = [[/research|market|intel|scout|analy|insight|trend/, "Ranger"], [/design|art|game|studio|content|media|video|music|brand|story|writ|social/, "Bard"],
  [/financ|sales|money|trade|shop|commerce|account|revenue|deal|bazaar/, "Merchant"], [/eng|build|dev|code|tech|data|product|tool|lab|craft/, "Artificer"],
  [/ops|operat|logist|secur|legal|admin|people|hr\b|plan|strateg|command/, "Knight"]];
M.level = function level(jobs) {
  const j = Math.max(0, Number(jobs) || 0), lvl = 1 + Math.floor(Math.sqrt(j)), lo = (lvl - 1) ** 2, hi = lvl ** 2;
  return { lvl, pct: Math.round((j - lo) / Math.max(1, hi - lo) * 100), toNext: hi - j };
};
// 12 x 12 portraits: K outline, S skin, H hair, E eyes, C class colour, A gold, M steel, W cloth, G lens. "." is empty.
const BUST = ["............", "............", "...KKKKKK...", "..KHHHHHHK..", "..KSSSSSSK..", "..KSESSESK..", "..KSSSSSSK..",
  "...KSSSSK...", "..KCCCCCCK..", ".KCCCAACCCK.", ".KCCCAACCCK.", ".KCCCCCCCCK."];
const HATS = {
  "Knight": { 0: ".....CC.....", 1: "....KCCK....", 2: "..KKMMMMKK..", 3: "..KMMMMMMK..", 4: "..KMMMMMMK..", 5: "..KMKKKKMK..", 6: "..KMMMMMMK..", 7: "...KMMMMK..." },
  "Paladin": { 1: "....KAAK....", 2: "...KAAAAK...", 3: "..KAAAAAAK..", 4: "..KASSSSAK..", 5: "..KAESSEAK.." },
  "Ranger": { 1: "....KKKK....", 2: "...KCCCCK...", 3: "..KCCCCCCK..", 4: "..KCHHHHCK..", 5: "..KCESSECK..", 6: "..KCSSSSCK..", 7: "...KCSSCK..." },
  "Artificer": { 5: ".KKGWKKGWKK." },
  "Bard": { 0: "........AA..", 1: "...KKKKKA...", 2: "..KCCCCCCK..", 3: ".KCCCCCCCCK.", 4: "..KHSSSSHK.." },
  "Merchant": { 0: "...KKKKKK...", 1: "...KCCCCK...", 2: "...KAAAAK...", 3: ".KKKKKKKKKK.", 6: "..KSHHHHSK.." },
  "Guild Master": { 0: "...A.AA.A...", 1: "...AAAAAA...", 2: "..KAAAAAAK..", 6: "..KWSSSSWK..", 7: "...KWWWWK..." },
  "Cleric": { 1: "....KKKK....", 2: "...KWWWWK...", 3: "..KWWAAWWK..", 4: "..KWSSSSWK..", 5: "..KWESSEWK..", 6: "..KWSSSSWK..", 7: "...KWSSWK...",
    8: "..KWWWWWWK..", 9: ".KWWWAAWWWK.", 10: ".KWWAAAAWWK.", 11: ".KWWWAAWWWK." },
  "Tinker": { 3: "..KGWKKGWK.." },
};
const SKINS = ["#f2c9a0", "#e0a878", "#b87a4b", "#7a4a2a"], HAIRS = ["#3a2618", "#6b3e1f", "#c9a227", "#20202a", "#a33b2b", "#d8d8e0"];
const seedOf = s => { let h = 7; for (const ch of String(s || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
M.SPRITES = { BUST, HATS };
M.sprite = function sprite(cls, colour, seed) {
  const h = seedOf(seed), rows = BUST.slice(), hat = HATS[cls] || {};
  for (const k in hat) rows[k] = hat[k];
  const pal = { K: "#1a1222", E: "#1a1222", S: SKINS[h % SKINS.length], H: HAIRS[(h >>> 3) % HAIRS.length], C: /^#[0-9a-f]{3,8}$/i.test(colour || "") ? colour : "#7aa7ff",
    A: "#f5c542", M: "#c9d1dc", W: "#f4f1e6", G: "#7fe3ff" };
  let out = "";
  rows.forEach((r, y) => { let x = 0; while (x < 12) { const ch = r[x]; let n = 1; while (x + n < 12 && r[x + n] === ch) n++;
    if (pal[ch]) out += `<rect x="${x}" y="${y}" width="${n}" height="1" fill="${pal[ch]}"/>`; x += n; } });
  return `<svg class="lv-px" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true">${out}</svg>`;
};

const V = M.view = M.view || { sel: null, paused: false, flip: 0, built: false, keys: {}, sheet: null };
const APPN = { browser: "Browser", editor: "Editor", terminal: "Code lab", chat: "Team chat", mail: "To you", office: "Office", notes: "Notes", think: "Thinking", page: "Preview" };
const BRAIN = { quick: "Haiku", standard: "Sonnet", advanced: "Opus", haiku: "Haiku", sonnet: "Sonnet", opus: "Opus" };
const FILES_ID = "__files";

/* the work-in-progress card: "4 of 7 ready", like a build's pages list. Pure: tasks, files, qas -> { items, ready, total } */
M.board = function board(tasks, files, qas, now) {
  const since = now - 6 * 3600e3, items = [], seen = new Set();
  const qaOf = name => (qas || []).filter(q => q && (q.files || []).includes(String(name).toLowerCase()) && now - (q.updatedAt || q.createdAt || 0) < 864e5)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
  for (const f of (files || []).filter(f => f && (f.createdAt || 0) > since).slice(0, 10)) {
    const k = String(f.name).toLowerCase(); if (seen.has(k)) continue; seen.add(k);
    const q = qaOf(f.name), st = !q ? "ready" : q.status === "passed" ? "checked" : q.status === "checking" ? "checking" : q.status === "fixing" ? "fixing" : q.status === "failed" ? "needs work" : "ready";
    items.push({ name: f.name, who: f.agent || "", state: st, at: f.createdAt || 0, round: q ? q.round : 0 });
  }
  for (const t of (tasks || []).filter(t => t && (t.status === "running" || t.status === "queued")).slice(0, 8))
    items.push({ name: clip(core(t.prompt), 60), who: t.agent || "", state: t.status === "running" ? "working" : "queued", at: t.createdAt || 0, job: true });
  const order = { working: 0, checking: 1, fixing: 2, queued: 3, "needs work": 4, ready: 5, checked: 6 };
  items.sort((a, b) => order[a.state] - order[b.state] || b.at - a.at);
  const ready = items.filter(x => x.state === "ready" || x.state === "checked").length;
  return { items: items.slice(0, 9), ready, total: items.length };
};

function crewNow(st, now) {
  const nowRecs = Object.fromEntries((st.myc || []).filter(m => m && m.kind === "now").map(m => [m.agentId, m]));
  const pend = new Set((st.approvals || []).filter(a => a && a.status === "pending").map(a => a.agentId));
  const jobs = {}; for (const x of st.tasks || []) if (x && x.status === "done") jobs[x.agentId] = (jobs[x.agentId] || 0) + 1;
  return (st.agents || []).map(a => {
    const t = (st.tasks || []).find(x => x.agentId === a.id && x.status === "running");
    const N = nowRecs[a.id], remoteWorking = N && !N.done && now - (N.at || 0) < 90e3;
    const working = !!(st.running || {})[a.id] || (!!t && !!remoteWorking) || (!!t && !Object.keys(st.running || {}).length && now - (t.startedAt || 0) < 20 * 60e3);
    const queued = (st.tasks || []).filter(x => x.agentId === a.id && x.status === "queued").length;
    const last = t || (st.tasks || []).find(x => x.agentId === a.id && (x.status === "done" || x.status === "error"));
    const v = M.live(M.L[a.id], N, t, now);
    const D = M.done[a.id] || (N && N.done && now - (N.at || 0) < M.LIVE_KEEP ? { text: N.say, at: N.at } : null);
    const q = last && last.qaId ? (st.myc || []).find(m => m && m.id === last.qaId) : null;
    let dept = "", colour = "#7aa7ff", lead = false, bossId = null; try { dept = deptOf(a); colour = DEPTS[dept][1]; lead = isLead(a); bossId = bossOf(a)?.id || null; } catch {}
    const apex = a.tier === "apex" || a.listing === "business-architect", cls = M.classOf({ apex, support: a.support, listing: a.listing, dept });
    return { a, id: a.id, name: a.name, dept, dname: dname(a), colour, lead, bossId, apex, cls, jobs: jobs[a.id] || 0, lv: M.level(jobs[a.id] || 0),
      working, queued, waiting: pend.has(a.id), v, t, last, qa: q, qaKind: last ? (/^qa:/.test(last.source || "") ? "check" : /^qa-fix:/.test(last.source || "") ? "fix" : "") : "",
      bubble: D && now - D.at < M.LIVE_KEEP ? D.text : "" };
  });
}

const inStation = n => /\.(md|txt|html?|json|csv|js|mjs|py|gd|cs|lua|svg|srt|css)$/i.test(String(n || ""));
function pageFrame(html, rect, vw, vh) {   // a still of the page (no scripts run), scaled into the screen, and where the cursor goes
  const W = 1024, Hh = 700, w = vw || W, h = vh || Hh;
  const r = rect ? `<i class="lv-hit" data-focus style="left:${(rect.x / w * 100).toFixed(2)}%;top:${(rect.y / h * 100).toFixed(2)}%;width:${Math.max(1, rect.w / w * 100).toFixed(2)}%;height:${Math.max(1, rect.h / h * 100).toFixed(2)}%"></i>` : `<i class="lv-hit none" data-focus style="left:40%;top:30%;width:10%;height:5%"></i>`;
  return `<div class="lv-page" style="--vw:${w};--vh:${h}"><iframe sandbox="" tabindex="-1" aria-label="Page preview" srcdoc="${H(String(html || "").replace(/<script[\s\S]*?<\/script>/gi, ""))}"></iframe>${r}</div>`;
}
function screen(c) {
  const v = c.v || { say: "", app: "think", target: "", body: "", out: "" }; let app = v.app || "think";
  let liveText = ""; try { liveText = String(S.live[c.id] || ""); } catch {}
  const lines = (txt, n) => String(txt || "").split("\n").slice(-n);
  let addr = "", inner = "", code = "", out = false;
  if (app === "page" && v.page && v.page.html) {
    addr = "🔒 / " + (v.target || "page");
    inner = pageFrame(v.page.html, v.page.rect, v.page.vw, v.page.vh);
  } else if (app === "editor" && /\.html?$/i.test(v.target) && /<[a-z!]/i.test(v.body || "")) {   // a page being written: show it
    addr = "🔒 / " + v.target; app = "page"; code = v.body;
    inner = pageFrame(v.body, null);
  } else if (app === "browser") {
    const search = /^(search|research): /.test(v.target);
    out = !search && !!v.target && !inStation(v.target);
    addr = search ? "🔍 " + v.target.replace(/^(search|research): /, "") : (v.target || "");
    const o = String(v.out || "").replace(/\s+\n/g, "\n").trim();
    inner = `<div class="lv-web"><div class="lv-webhead" data-focus>${H(search ? v.target.replace(/^(search|research): /, "") : host(v.target))}</div>
      ${o ? `<div class="lv-webtext">${lines(o, 14).map(l => `<p>${H(clip(l, 160))}</p>`).join("")}</div>` : `<div class="lv-skel"><i></i><i></i><i></i><i></i></div>`}</div>`;
  } else if (app === "editor" || app === "terminal") {
    const src = String(v.body || v.out || "").trim() || (app === "terminal" ? "$ " + (v.target || "run") : "");
    const ls = lines(src, 22), first = Math.max(1, src.split("\n").length - ls.length + 1);
    addr = app === "terminal" ? ">_ " + (v.target || "code lab") : "🔒 / " + (v.target || "file"); code = app === "editor" ? v.body : "";
    inner = `<div class="lv-code ${app}">${ls.map((l, i) => `<div${i === ls.length - 1 ? " data-focus" : ""}><em>${first + i}</em><code>${H(clip(l, 140)) || "&nbsp;"}</code></div>`).join("")}
      ${app === "terminal" && v.out ? `<div class="lv-out">${H(clip(v.out, 400))}</div>` : ""}</div>`;
  } else if (app === "chat" || app === "mail") {
    addr = app === "mail" ? "✉ " + (v.target || "To you") : (v.target || "#board");
    const steps = (() => { try { return (S.logs[c.id] || []).slice(-3); } catch { return []; } })();
    inner = `<div class="lv-chat">${steps.map(s => `<div class="lv-msg sys">${H(clip(s, 120))}</div>`).join("")}
      ${v.body ? `<div class="lv-msg me" data-focus><b>${H(c.name)}</b>${H(clip(v.body, 420))}</div>` : `<div class="lv-msg sys" data-focus>${H(v.say)}</div>`}</div>`;
  } else if (app === "office" || app === "notes") {
    addr = v.target || APPN[app];
    inner = `<div class="lv-doc"><h4 data-focus>${H(clip(v.target || v.say, 60))}</h4>${(v.body || v.out) ? `<p>${H(clip(v.body || v.out, 700))}</p>` : `<div class="lv-skel"><i></i><i></i><i></i></div>`}</div>`;
  } else {
    addr = "Thinking"; app = "think";
    inner = `<div class="lv-think"><p data-focus>${H(clip(liveText || v.body || v.say || "Waiting for the next job.", 900))}</p></div>`;
  }
  return { addr, inner, app, code, out };
}

function card(c, now) {
  const sc = screen(c), v = c.v || {}, q = c.qa;
  const kick = c.qaKind === "check" ? "Quality check" : c.qaKind === "fix" ? "Fixes" : "Quest";
  const round = q && c.qaKind ? `Round ${q.round || 1}/${M.roundsFor(q.files)}` : "";
  const right = [round, v.brain ? (BRAIN[v.brain] || v.brain) : "", !round && v.step ? "Turn " + v.step : "", !v.step && c.working ? "Starting" : ""].filter(Boolean).join(" · ");
  const pill = c.working ? `<span class="lv-livepill on">● Live</span>` : `<span class="lv-livepill">Finished</span>`;
  return `<div class="lv-card" style="--who:${H(c.colour)}">
    <div class="lv-ch"><span class="lv-kick">◆ ${H(kick)}</span><b>${H(clip(v.task || (c.last && core(c.last.prompt)) || "No job right now", 90))}</b>
      ${sc.code ? `<button class="lv-full" data-lvcode="${H(c.id)}">View code</button>` : ""}<button class="lv-full" data-screen="${H(c.id)}" title="Open ${H(c.name)}'s full screen in the city">Full screen</button><span class="lv-step">${H(right)}</span></div>
    <div class="lv-scr app-${H(sc.app)}"><div class="lv-bar">${pill}${sc.out ? `<span class="lv-addr lv-outside">🌐 Outside your station · ${H(host(c.v.target))}</span>` : `<span class="lv-addr">${H(clip(sc.addr, 90))}</span>`}
      ${!c.working && c.last ? `<button class="lv-details" data-goto="inbox">View details ›</button>` : `<span class="lv-appn">${H(APPN[sc.app] || "")}</span>`}</div>
      <div class="lv-view" data-view="${H(c.id)}">${sc.inner}</div></div></div>`;
}

function filesCard(st, now) {
  const b = M.board(st.tasks, st.files, (st.myc || []).filter(m => m && m.kind === "qa"), now);
  const label = { working: "Working", queued: "Queued", checking: "Being checked", fixing: "Fixing", "needs work": "Needs work", ready: "Ready", checked: "Checked ✓" };
  return `<div class="lv-card lv-files"><div class="lv-ch"><span class="lv-kick">◆ Inventory</span><b>Work in progress: ${b.ready} of ${b.total} ready</b><span class="lv-step">last 6 hours</span></div>
    <div class="lv-scr"><div class="lv-view">${b.items.length ? `<ol class="lv-fl">${b.items.map((x, i) => `<li class="s-${H(x.state.replace(" ", "-"))}${x.job ? " job" : ""}"${i === 0 ? " data-focus" : ""}><span class="lv-fn${x.job ? " job" : ""}">${H(x.name)}</span><small>${H(x.who)}</small><em>${H(label[x.state])}${x.round && x.state !== "ready" ? " · " + x.round + "/" + M.QA_ROUNDS : ""}</em></li>`).join("")}</ol>`
      : `<div class="lv-think"><p data-focus>Nothing in progress. Files the crew makes show up here, then go through quality checks.</p></div>`}</div></div></div>`;
}

function node(c, size, sel) {
  const st = c.working ? "working" : c.waiting ? "waiting" : c.queued ? "queued" : "idle";
  const tip = `${c.name} · Lv ${c.lv ? c.lv.lvl : 1} ${c.cls || ""} · ${c.working ? "On a quest" : c.waiting ? "Waiting for you" : c.queued ? "In line" : "Free"}`;
  return `<button class="lv-node ${size} ${st}${sel ? " sel" : ""}" data-lvsel="${H(c.id)}" style="--who:${H(c.colour)}" title="${H(tip)}" aria-label="${H(tip)}">
    <span class="lv-bot">${M.sprite(c.cls, c.colour, c.name)}<em class="lv-lvl">${c.lv ? c.lv.lvl : 1}</em></span>${size !== "small" ? `<span class="lv-nm">${H(c.name)}</span>` : ""}${c.working ? `<span class="lv-dots3"><i></i><i></i><i></i></span>` : ""}
    ${""/* v54.2: the text box under the screen names the selected agent, so no tip here */}
    ${c.bubble && !sel ? `<span class="lv-bub"><b>${H(c.name)} · ${H(c.qaKind === "check" ? "QA" : c.dname || "")}</b>${H(c.bubble)}</span>` : ""}</button>`;
}

function treeHtml(crew) {
  const newest = crew.filter(c => c.bubble && c.id !== V.sel).sort((a, b) => ((M.done[b.id] || {}).at || 0) - ((M.done[a.id] || {}).at || 0))[0];
  crew = crew.map(c => c.bubble && c !== newest ? { ...c, bubble: "" } : c);   // one "Done with" bubble at a time, so they never stack
  const by = Object.fromEntries(crew.map(c => [c.id, c]));
  const tr = M.tree(crew.map(c => ({ id: c.id, name: c.name, bossId: c.bossId, dept: c.dept, apex: c.apex })));
  if (!tr.top) return `<p class="lv-empty">No crew yet.</p>`;
  return `<div class="lv-tree"><div class="lv-root">${node(by[tr.top.id], "big", V.sel === tr.top.id)}</div>
    <div class="lv-branches">${tr.groups.map(g => `<div class="lv-br">${g.lead ? node(by[g.lead.id], "mid", V.sel === g.lead.id) : `<span class="lv-loose">Others</span>`}
      ${g.members.length ? `<div class="lv-sub" style="--cols:${Math.min(3, Math.ceil(g.members.length / 4))}">${g.members.map(m => node(by[m.id], "small", V.sel === m.id)).join("")}</div>` : ""}</div>`).join("")}</div></div>`;
}

const deptName = id => { try { return (DEPTS[id] || [id])[0]; } catch { return id; } };
function feedHtml(st, now) {
  const items = (st.myc || []).filter(m => m && (m.kind === "spore" || m.kind === "trail" || m.kind === "qa") && now - (m.updatedAt || m.createdAt || 0) < 3 * 864e5)
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)).slice(0, 10);
  if (!items.length) return `<p class="lv-empty">When an agent finishes or hands work on, it shows up here, and the next agent picks it up from here.</p>`;
  const QS = { checking: "Checking", fixing: "Fixing", passed: "All checks passed", failed: "Needs work", unclear: "No verdict" };
  return `<ol class="lv-feed">${items.map(m => m.kind === "qa"
    ? `<li class="qa ${H(m.status)}"><div><b>${H(m.checker || "Tester")}</b> checking <b>${H(m.maker)}’s</b> work<span class="lv-pill">${H(QS[m.status] || m.status)}</span></div>
        <p>${H((m.files || []).join(", "))}</p><small>Quality check · round ${H(m.round || 1)}/${M.roundsFor(m.files)}${m.status === "fixing" && m.fixes ? " · " + H(clip(m.fixes, 90)) : ""} · ${H(ago(m.updatedAt || m.createdAt, now))}</small></li>`
    : m.kind === "spore"
    ? `<li class="sp ${H(m.needsOwner ? "owner" : m.status)}"><div><b>${H(m.from)}</b> posted a quest for <b>${H(m.to || (m.dept ? deptName(m.dept) : "anyone free"))}</b><span class="lv-pill">${H(m.needsOwner ? "Needs you" : m.status === "taken" ? "Accepted by " + m.takenBy : m.status === "done" ? "Done" : m.status === "dropped" ? "Dropped" : "Open")}</span></div>
        <p>${H(clip(m.goal, 120))}</p><small>Next: ${H(clip(m.next, 120))} · ${H(ago(m.createdAt, now))}</small></li>`
    : `<li class="tr ${H(m.status)}"><div><b>${H(m.agent)}</b> ${m.status === "done" ? "completed a quest" : "left a trail"}<span class="lv-pill">${H(m.status === "done" ? "+1 XP" : m.status === "error" ? "Failed" : m.status)}</span></div><p>${H(clip(m.did || m.goal, 140))}</p>
        <small>${m.files?.length ? H("Files: " + m.files.slice(0, 3).join(", ")) + " · " : ""}${H(ago(m.createdAt, now))}</small></li>`).join("")}</ol>`;
}

function place(view) {   // move the cursor chip to the thing being worked on
  const cur = document.getElementById("lvCursor"), f = view && view.querySelector("[data-focus]");
  if (!cur || !view) return;
  const vr = view.getBoundingClientRect(), fr = f ? f.getBoundingClientRect() : vr;
  const x = Math.min(vr.width - Math.min(cur.offsetWidth || 40, vr.width - 16) - 8, Math.max(8, fr.left - vr.left + Math.min(fr.width * 0.6, 220)));
  const y = Math.min(vr.height - 30, Math.max(8, fr.top - vr.top + Math.min(fr.height * 0.6, 18)));
  cur.style.transform = `translate(${Math.round(view.offsetLeft + x)}px, ${Math.round(view.offsetTop + y)}px)`;
}
function fitPages() {   // scale page stills to the screen's width
  for (const p of document.querySelectorAll("#live .lv-page")) { const w = p.clientWidth, vw = Number(getComputedStyle(p).getPropertyValue("--vw")) || 1024; p.style.setProperty("--k", String(w / vw)); }
}

async function loadCfg() { const { S: st, db } = G(); if (!st || !db) return; try { const d = await db.doc("settings/mycelium").get(); st.mycCfg = d.exists ? d.data() : {}; } catch {} }

M.render = function render(force) {
  const root = document.getElementById("live"); if (!root || root.hidden) return;
  const { S: st } = G(); if (!st) return;
  if (!st.loaded) { root.innerHTML = `<div class="lv"><p class="lv-empty">Loading your crew…</p></div>`; V.built = false; return; }
  const now = nowMs(), crew = crewNow(st, now);
  const working = crew.filter(c => c.working), shown = working.length ? working : crew.filter(c => c.v && c.v.at && now - c.v.at < 3600e3).sort((a, b) => b.v.at - a.v.at).slice(0, 1);
  const pips = [FILES_ID, ...shown.map(c => c.id)];
  if (!V.sel || (V.sel !== FILES_ID && !crew.some(c => c.id === V.sel))) V.sel = (working[0] || shown[0] || {}).id || FILES_ID;
  if (!V.paused && pips.length > 1 && now - V.flip > 7000 && !V.pinned) { const i = pips.indexOf(V.sel); V.sel = pips[(i + 1) % pips.length]; V.flip = now; }
  const cur = V.sel === FILES_ID ? null : crew.find(c => c.id === V.sel) || null;
  const queued = (st.tasks || []).filter(x => x.status === "queued").length, open = (st.myc || []).filter(m => m && m.kind === "spore" && m.status === "open").length;
  const qaOn = (st.mycCfg || {}).qa !== false;
  if (!V.built || force) {
    root.innerHTML = `<div class="lv"><div class="lv-head"><div><p class="lv-date">Live · Guild hall</p><h2>Your crew on their quests</h2><p class="lv-sum" id="lvSum"></p></div>
      <button class="lv-qa" id="lvQa" aria-pressed="true"></button></div>
      <section class="lv-boss" id="lvBoss" aria-label="The Foreman"></section>
      <div class="lv-grid"><section class="lv-stage" aria-label="What the crew is doing"><div id="lvCard"></div>
        <div class="lv-cursor" id="lvCursor" aria-live="polite"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 1l11 6.5-5 1.2-2.4 4.8z"/></svg><span id="lvSay"></span></div>
        <div class="lv-toast" id="lvToast" hidden></div>
        <div class="lv-dlg" id="lvDlg" hidden><span class="lv-dpor" id="lvDpor"></span><div class="lv-dbody"><div class="lv-np" id="lvNp"></div><p class="lv-line" id="lvLine" aria-live="polite"></p><i class="lv-more" aria-hidden="true">▼</i></div></div>
        <div class="lv-nav"><div id="lvDots" class="lv-pips"></div><button class="lv-pause" id="lvPause" aria-label="Pause"></button></div></section>
      <section class="lv-org" aria-label="The crew"><div id="lvTree"></div></section>
      <section class="lv-myc" aria-labelledby="lvMycH"><div class="lv-mh"><h3 id="lvMycH">Quest log</h3><span>Mycelium: how work flows between the crew</span></div><div id="lvFeed"></div></section></div>
      <div class="lv-sheet" id="lvSheet" hidden></div></div>`;
    V.built = true; V.keys = {};
  }
  const set = (id, key, html) => { if (V.keys[id] === key) return false; V.keys[id] = key; const el = document.getElementById(id); if (el) el.innerHTML = html; return true; };
  const sum = `${working.length} on a quest · ${queued} in line · ${open} handoff${open === 1 ? "" : "s"} open${(st.approvals || []).some(a => a.status === "pending") ? " · something waits for you in Today" : ""}`;
  set("lvSum", sum, H(sum));
  const qb = document.getElementById("lvQa"); if (qb) { const t = qaOn ? "Quality checks: on" : "Quality checks: off"; if (qb.textContent !== t) qb.textContent = t; qb.setAttribute("aria-pressed", String(qaOn)); qb.classList.toggle("off", !qaOn); qb.disabled = st.canWrite === false; }
  const cardHtml = cur ? card(cur, now) : filesCard(st, now);
  const moved = set("lvCard", V.sel + "|" + cardHtml.length + "|" + cardHtml.slice(0, 400) + cardHtml.slice(-2000), cardHtml);
  const line = cur ? (cur.working ? (cur.v?.say || "Thinking") : cur.bubble ? cur.bubble : cur.waiting ? "Waiting for you" : "Free for a new quest") : "";
  const say = cur ? cur.name : "";
  const sEl = document.getElementById("lvSay"); if (sEl && sEl.textContent !== say) sEl.textContent = say;
  dialogue(cur, line);
  const cEl = document.getElementById("lvCursor"); if (cEl) { cEl.style.setProperty("--who", cur?.colour || "#7aa7ff"); cEl.hidden = !cur; }
  if (moved) requestAnimationFrame(() => { fitPages(); place(document.querySelector("#lvCard .lv-view")); });
  const names = Object.fromEntries(crew.map(c => [c.id, c.name]));
  set("lvDots", pips.join(",") + V.sel + V.paused, pips.map(id => `<button class="lv-pip${id === V.sel ? " on" : ""}" data-lvsel="${H(id)}" aria-label="${H(id === FILES_ID ? "Work in progress" : names[id])}"></button>`).join(""));
  const pb = document.getElementById("lvPause"); if (pb) { pb.classList.toggle("paused", !!V.paused); pb.setAttribute("aria-label", V.paused ? "Play" : "Pause"); }
  const treeKey = crew.map(c => [c.id, c.working, c.waiting, c.queued, c.bubble, c.id === V.sel ? c.v?.say : ""].join(":")).join("|");
  set("lvTree", treeKey, treeHtml(crew));
  try { CX.boss && CX.boss.paint && CX.boss.paint(); } catch {}
  const feedKey = (st.myc || []).filter(m => m && m.kind !== "now").slice(0, 12).map(m => m.id + m.status + (m.round || "")).join(",") + Math.floor(now / 60e3);
  set("lvFeed", feedKey, feedHtml(st, now));
  // toasts: a finished round, all checks passed (this page's flash, or a quality-check record another device updated)
  const lastQa = (st.myc || []).filter(m => m && m.kind === "qa" && now - (m.updatedAt || 0) < 6000).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
  const flash = M.flash && now - M.flash.at < 6000 ? M.flash : lastQa ? { text: lastQa.status === "passed" ? "All checks passed" : "The tester finished this round", ok: lastQa.status === "passed" } : null;
  V.lv = V.lv || {};
  for (const c of crew) { const was = V.lv[c.id]; V.lv[c.id] = c.lv.lvl; if (was && c.lv.lvl > was) M.flash = { text: `Level up! ${c.name} reached Lv ${c.lv.lvl}`, ok: true, at: now, up: true }; }
  const fin = crew.filter(c => M.done[c.id] && now - M.done[c.id].at < 4500).sort((a, b) => M.done[b.id].at - M.done[a.id].at)[0];
  const tEl = document.getElementById("lvToast");
  if (tEl) { const txt = flash ? flash.text : fin ? `Quest complete: ${fin.name}` : ""; if (tEl.textContent !== txt) tEl.innerHTML = flash && flash.ok ? `<b>✓</b> ${H(txt)}` : H(txt); tEl.hidden = !txt; tEl.classList.toggle("ok", !!(flash && flash.ok)); tEl.classList.toggle("up", !!(flash && flash.up)); }
};

function dialogue(cur, line) {   // the RPG text box under the screen: portrait, name plate with level and XP, and the line typed out
  const box = document.getElementById("lvDlg"); if (!box) return;
  box.hidden = !cur; if (!cur) { V.line = ""; return; }
  box.style.setProperty("--who", cur.colour);
  const pk = cur.id + cur.cls + cur.colour;
  if (V.dpor !== pk) { V.dpor = pk; const p = document.getElementById("lvDpor"); if (p) p.innerHTML = M.sprite(cur.cls, cur.colour, cur.name); }
  const np = `<b>${H(cur.name)}</b><span>Lv ${cur.lv.lvl} ${H(cur.cls)}${cur.dname ? " · " + H(cur.dname) : ""}</span><span class="lv-xp" title="${H(cur.jobs + " jobs done · " + cur.lv.toNext + " to the next level")}"><i style="width:${cur.lv.pct}%"></i></span><small>${cur.jobs} XP</small>`;
  const n = document.getElementById("lvNp"); if (n && V.np !== np) { V.np = np; n.innerHTML = np; }
  box.classList.toggle("on", !!cur.working);
  const el = document.getElementById("lvLine"); if (!el || V.line === cur.id + "|" + line) return;
  V.line = cur.id + "|" + line; clearInterval(V.typer);
  const full = line, still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still) { el.textContent = full; return; }
  let i = 0; el.textContent = "";
  V.typer = setInterval(() => { i = Math.min(full.length, i + 2); el.textContent = full.slice(0, i); if (i >= full.length) clearInterval(V.typer); }, 24);
}

function openCode(id) {
  const sh = document.getElementById("lvSheet"); if (!sh) return;
  const c = (crewNow(G().S, nowMs())).find(x => x.id === id), v = c && c.v; if (!v) return;
  const src = String(v.body || "");
  sh.innerHTML = `<div class="lv-sheet-in" role="dialog" aria-label="Code"><div class="lv-sheet-h"><b>${H(v.target || "file")}</b><span>${H(c.name)} · ${H(v.say)}</span><button class="lv-full" data-lvclose>Close</button></div>
    <div class="lv-code">${src.split("\n").slice(0, 800).map((l, i) => `<div><em>${i + 1}</em><code>${H(l) || "&nbsp;"}</code></div>`).join("")}</div></div>`;
  sh.hidden = false;
}

M.init = function init() {
  if (M._inited) return; M._inited = true;
  const root = document.getElementById("live"), nav = document.getElementById("nav"); if (!root) return;
  root.addEventListener("click", async e => {
    const s = e.target.closest("[data-lvsel]"); if (s) { V.sel = s.dataset.lvsel; V.pinned = true; V.flip = nowMs(); clearTimeout(V.unpin); V.unpin = setTimeout(() => { V.pinned = false; }, 30000); M.render(); return; }
    if (e.target.closest("#lvPause")) { V.paused = !V.paused; M.render(); return; }
    const cb = e.target.closest("[data-lvcode]"); if (cb) { openCode(cb.dataset.lvcode); return; }
    if (e.target.closest("[data-lvclose]") || e.target.id === "lvSheet") { const sh = document.getElementById("lvSheet"); if (sh) sh.hidden = true; return; }
    if (e.target.closest("#lvQa")) { const { S: st, db } = G(); if (!st || !db) return; const on = (st.mycCfg || {}).qa === false;
      st.mycCfg = { ...(st.mycCfg || {}), qa: on }; M.render();
      try { await db.doc("settings/mycelium").set({ ...st.mycCfg, qa: on, updatedAt: nowMs() }); toast(on ? "Quality checks are on: finished files get checked by a tester." : "Quality checks are off."); } catch {} }
  });
  if (nav) nav.addEventListener("click", e => { if (e.target.closest('button[data-tab="live"]')) setTimeout(() => M.render(true), 0); });
  window.addEventListener("resize", () => { if (!root.hidden) { fitPages(); place(document.querySelector("#lvCard .lv-view")); } });
  document.addEventListener("keydown", e => { if (e.key === "Escape") { const sh = document.getElementById("lvSheet"); if (sh) sh.hidden = true; } });
  setInterval(() => M.render(), 900);
  setTimeout(loadCfg, 4000); setInterval(loadCfg, 60000);
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => M.init(), { once: true }); else M.init();
(CX.features = CX.features || {}).extraActions = (CX.features.extraActions || []).concat([
  () => ({ kind: "Action", label: "Live: watch the crew work, with what each agent is doing", run: () => document.querySelector('#nav button[data-tab="live"]')?.click() }),
]);
