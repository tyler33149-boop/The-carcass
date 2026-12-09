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
    step: s.step || 0, at: s.at || 0, task: t ? clip(core(t.prompt), 140) : clip(s.task || "", 140), brain: t?.brain || s.brain || "" };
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
  // a handoff this job took on is done, or open again if the job failed
  for (const m of (st.myc || [])) if (m && m.kind === "spore" && m.status === "taken" && m.taskId === t.id)
    await db.doc("mycelium/" + m.id).update(status === "done" ? { status: "done", doneAt: nowMs() } : { status: "open", takenBy: "", taskId: "", tries: (m.tries || 0) + 1 }).catch(() => {});
};

// the "mycelium" tool every agent gets
M.tools = function tools(agent, t, logStep) {
  let left = M.HANDOFFS_A_RUN;
  return [{ name: "mycelium",
    description: "The crew's shared network. action 'sense': who is working on what right now, fresh trails (finished work to build on) and open handoffs. 'handoff': leave unfinished work for the right teammate (goal, done, next, files; optional to = an agent's name, or dept) and it is picked up automatically; owner steps (publishing, prices, spending, connecting tools, contacting people) wait for the owner instead. 'pick_up': take an open handoff on in this run (id). Returns what it did.",
    inputSchema: { type: "object", properties: { action: { type: "string", enum: ["sense", "handoff", "pick_up"] }, goal: { type: "string" }, done: { type: "string", description: "what is finished so far" },
      next: { type: "string", description: "the exact next step" }, files: { type: "array", items: { type: "string" } }, to: { type: "string" }, dept: { type: "string" }, id: { type: "string" } }, required: ["action"] },
    execute: async ({ action, goal, done, next, files, to, dept, id }) => {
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
      throw new Error("action is sense, handoff or pick_up");
    } }];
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

/* ================= the Live view (section #live) ================= */
const V = M.view = M.view || { sel: null, paused: false, flip: 0, built: false, keys: {} };
const APPN = { browser: "Browser", editor: "Editor", terminal: "Code lab", chat: "Team chat", mail: "To you", office: "Office", notes: "Notes", think: "Thinking" };
const BRAIN = { quick: "Haiku", standard: "Sonnet", advanced: "Opus", haiku: "Haiku", sonnet: "Sonnet", opus: "Opus" };

function crewNow(st, now) {
  const nowRecs = Object.fromEntries((st.myc || []).filter(m => m && m.kind === "now").map(m => [m.agentId, m]));
  const pend = new Set((st.approvals || []).filter(a => a && a.status === "pending").map(a => a.agentId));
  return (st.agents || []).map(a => {
    const t = (st.tasks || []).find(x => x.agentId === a.id && x.status === "running");
    const N = nowRecs[a.id], remoteWorking = N && !N.done && now - (N.at || 0) < 90e3;
    const working = !!(st.running || {})[a.id] || (!!t && !!remoteWorking) || (!!t && !Object.keys(st.running || {}).length && now - (t.startedAt || 0) < 20 * 60e3);
    const queued = (st.tasks || []).filter(x => x.agentId === a.id && x.status === "queued").length;
    const v = M.live(M.L[a.id], N, t, now);
    const D = M.done[a.id] || (N && N.done && now - (N.at || 0) < M.LIVE_KEEP ? { text: N.say, at: N.at } : null);
    let dept = "", colour = "#7aa7ff", lead = false, bossId = null; try { dept = deptOf(a); colour = DEPTS[dept][1]; lead = isLead(a); bossId = bossOf(a)?.id || null; } catch {}
    return { a, id: a.id, name: a.name, dept, dname: dname(a), colour, lead, bossId, apex: a.tier === "apex" || a.listing === "business-architect",
      working, queued, waiting: pend.has(a.id), v, t, bubble: D && now - D.at < M.LIVE_KEEP ? D.text : "" };
  });
}

function screen(c) {
  const v = c.v || { say: "", app: "think", target: "", body: "", out: "" }, app = v.app || "think";
  let liveText = ""; try { liveText = String(S.live[c.id] || ""); } catch {}
  const lines = (txt, n) => String(txt || "").split("\n").slice(-n);
  let addr = "", inner = "";
  if (app === "browser") {
    const search = /^(search|research): /.test(v.target);
    addr = search ? "🔍 " + v.target.replace(/^(search|research): /, "") : "🔒 " + (v.target || "");
    const out = String(v.out || "").replace(/\s+\n/g, "\n").trim();
    inner = `<div class="lv-web"><div class="lv-webhead" data-focus>${H(search ? v.target.replace(/^(search|research): /, "") : host(v.target))}</div>
      ${out ? `<div class="lv-webtext">${lines(out, 14).map(l => `<p>${H(clip(l, 160))}</p>`).join("")}</div>` : `<div class="lv-skel"><i></i><i></i><i></i><i></i></div>`}</div>`;
  } else if (app === "editor" || app === "terminal") {
    const src = String(v.body || v.out || "").trim() || (app === "terminal" ? "$ " + (v.target || "run") : "");
    const ls = lines(src, 22), first = Math.max(1, src.split("\n").length - ls.length + 1);
    addr = app === "terminal" ? ">_ " + (v.target || "code lab") : v.target || "file";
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
    addr = "Thinking";
    inner = `<div class="lv-think"><p data-focus>${H(clip(liveText || v.body || v.say || "Waiting for the next job.", 900))}</p></div>`;
  }
  return { addr, inner, app };
}

function card(c, now) {
  const sc = screen(c), v = c.v || {};
  return `<div class="lv-card" style="--who:${H(c.colour)}">
    <div class="lv-ch"><span class="lv-kick">${H(c.dname || "Crew")} · ${H(c.name)}</span><b>${H(clip(v.task || (c.t && c.t.prompt) || "No job right now", 90))}</b>
      <button class="lv-full" data-screen="${H(c.id)}" title="Open ${H(c.name)}'s full screen in the city">Full screen</button><span class="lv-step">${v.brain ? H(BRAIN[v.brain] || v.brain) + " · " : ""}${v.step ? "Step " + v.step : c.working ? "Starting" : ""}</span></div>
    <div class="lv-scr app-${H(sc.app)}"><div class="lv-bar"><span class="lv-livepill ${c.working ? "on" : ""}">${c.working ? "● Live" : "Finished"}</span><span class="lv-addr">${H(clip(sc.addr, 90))}</span><span class="lv-appn">${H(APPN[sc.app] || "")}</span></div>
      <div class="lv-view" data-view="${H(c.id)}">${sc.inner}</div></div></div>`;
}

function node(c, size, sel) {
  const st = c.working ? "working" : c.waiting ? "waiting" : c.queued ? "queued" : "idle";
  const tip = `${c.name} · ${c.dname || "Crew"} · ${c.working ? "Working" : c.waiting ? "Waiting for you" : c.queued ? "In line" : "Free"}`;
  return `<button class="lv-node ${size} ${st}${sel ? " sel" : ""}" data-lvsel="${H(c.id)}" style="--who:${H(c.colour)}" title="${H(tip)}" aria-label="${H(tip)}">
    <span class="lv-bot"><i></i><i></i></span>${c.working ? `<span class="lv-dots3"><i></i><i></i><i></i></span>` : ""}
    ${sel ? `<span class="lv-tip"><b>${H(c.name)} · ${H(c.dname || "Crew")}</b><small>${H(c.working ? (c.v?.say || "Working") : c.waiting ? "Waiting for you" : c.queued ? `${c.queued} in line` : "Free")}</small></span>` : ""}
    ${c.bubble && !sel ? `<span class="lv-bub"><b>${H(c.name)} · ${H(c.dname || "")}</b>${H(c.bubble)}</span>` : ""}</button>`;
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
  const items = (st.myc || []).filter(m => m && (m.kind === "spore" || m.kind === "trail") && now - (m.createdAt || 0) < 3 * 864e5).slice(0, 10);
  if (!items.length) return `<p class="lv-empty">When an agent finishes or hands work on, it shows up here, and the next agent picks it up from here.</p>`;
  return `<ol class="lv-feed">${items.map(m => m.kind === "spore"
    ? `<li class="sp ${H(m.needsOwner ? "owner" : m.status)}"><div><b>${H(m.from)}</b> → <b>${H(m.to || (m.dept ? deptName(m.dept) : "anyone free"))}</b><span class="lv-pill">${H(m.needsOwner ? "Needs you" : m.status === "taken" ? "Picked up by " + m.takenBy : m.status === "done" ? "Done" : "Open")}</span></div>
        <p>${H(clip(m.goal, 120))}</p><small>Next: ${H(clip(m.next, 120))} · ${H(ago(m.createdAt, now))}</small></li>`
    : `<li class="tr ${H(m.status)}"><div><b>${H(m.agent)}</b> left a trail<span class="lv-pill">${H(m.status === "done" ? "Finished" : m.status)}</span></div><p>${H(clip(m.did || m.goal, 140))}</p>
        <small>${m.files?.length ? H("Files: " + m.files.slice(0, 3).join(", ")) + " · " : ""}${H(ago(m.createdAt, now))}</small></li>`).join("")}</ol>`;
}

function place(view) {   // move the cursor chip to the thing being worked on
  const cur = document.getElementById("lvCursor"), f = view && view.querySelector("[data-focus]");
  if (!cur || !view) return;
  const vr = view.getBoundingClientRect(), fr = f ? f.getBoundingClientRect() : vr;
  const x = Math.min(vr.width - Math.min(cur.offsetWidth || 40, vr.width - 16) - 8, Math.max(8, fr.left - vr.left + Math.min(fr.width * 0.6, 220)));
  const y = Math.min(vr.height - 30, Math.max(8, fr.top - vr.top + Math.min(fr.height * 0.6, 18)));
  cur.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

M.render = function render(force) {
  const root = document.getElementById("live"); if (!root || root.hidden) return;
  const { S: st } = G(); if (!st) return;
  if (!st.loaded) { root.innerHTML = `<div class="lv"><p class="lv-empty">Loading your crew…</p></div>`; V.built = false; return; }
  const now = nowMs(), crew = crewNow(st, now);
  const working = crew.filter(c => c.working), shown = working.length ? working : crew.filter(c => c.v && c.v.at && now - c.v.at < 3600e3).sort((a, b) => b.v.at - a.v.at).slice(0, 1);
  if (!V.sel || !crew.some(c => c.id === V.sel)) V.sel = (working[0] || shown[0] || crew.find(c => c.apex) || crew[0] || {}).id || null;
  if (!V.paused && working.length > 1 && now - V.flip > 7000 && !V.pinned) { const i = working.findIndex(c => c.id === V.sel); V.sel = working[(i + 1) % working.length].id; V.flip = now; }
  const cur = crew.find(c => c.id === V.sel) || shown[0];
  const queued = (st.tasks || []).filter(x => x.status === "queued").length, open = (st.myc || []).filter(m => m && m.kind === "spore" && m.status === "open").length;
  if (!V.built || force) {
    root.innerHTML = `<div class="lv"><div class="lv-head"><div><p class="lv-date">Live</p><h2>Crew at work</h2><p class="lv-sum" id="lvSum"></p></div></div>
      <div class="lv-grid"><section class="lv-stage" aria-label="What the selected agent is doing"><div id="lvCard"></div>
        <div class="lv-cursor" id="lvCursor" aria-live="polite"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 1l11 6.5-5 1.2-2.4 4.8z"/></svg><span id="lvSay"></span></div>
        <div class="lv-toast" id="lvToast" hidden></div>
        <div class="lv-nav"><div id="lvDots" class="lv-pips"></div><button class="lv-pause" id="lvPause" aria-label="Pause"></button></div></section>
      <section class="lv-org" aria-label="The crew"><div id="lvTree"></div></section>
      <section class="lv-myc" aria-labelledby="lvMycH"><div class="lv-mh"><h3 id="lvMycH">Mycelium</h3><span>How work flows between the crew</span></div><div id="lvFeed"></div></section></div></div>`;
    V.built = true; V.keys = {};
  }
  const set = (id, key, html) => { if (V.keys[id] === key) return false; V.keys[id] = key; const el = document.getElementById(id); if (el) el.innerHTML = html; return true; };
  const sum = `${working.length} working · ${queued} in line · ${open} handoff${open === 1 ? "" : "s"} open${(st.approvals || []).some(a => a.status === "pending") ? " · something waits for you in Today" : ""}`;
  set("lvSum", sum, H(sum));
  const cardHtml = cur ? card(cur, now) : `<div class="lv-card idle"><div class="lv-scr"><div class="lv-view"><div class="lv-think"><p data-focus>Nobody is working right now. Turn on Autopilot in Crew, or give an order.</p></div></div></div></div>`;
  const moved = set("lvCard", cardHtml, cardHtml);
  const say = cur ? (cur.working ? `${cur.name} · ${cur.v?.say || "Thinking"}` : cur.bubble ? `${cur.name} · ${cur.bubble}` : `${cur.name} · ${cur.waiting ? "Waiting for you" : "Free"}`) : "";
  const sEl = document.getElementById("lvSay"); if (sEl && sEl.textContent !== say) sEl.textContent = say;
  const cEl = document.getElementById("lvCursor"); if (cEl) { cEl.style.setProperty("--who", cur?.colour || "#7aa7ff"); cEl.hidden = !cur; }
  if (moved) requestAnimationFrame(() => place(document.querySelector("#lvCard .lv-view")));
  const dotsKey = (working.length ? working : shown).map(c => c.id + (c.id === V.sel ? "*" : "")).join(",") + V.paused;
  set("lvDots", dotsKey, (working.length ? working : shown).map(c => `<button class="lv-pip${c.id === V.sel ? " on" : ""}" data-lvsel="${H(c.id)}" aria-label="${H(c.name)}"></button>`).join(""));
  const pb = document.getElementById("lvPause"); if (pb) { pb.classList.toggle("paused", !!V.paused); pb.setAttribute("aria-label", V.paused ? "Play" : "Pause"); }
  const treeKey = crew.map(c => [c.id, c.working, c.waiting, c.queued, c.bubble, c.id === V.sel ? c.v?.say : ""].join(":")).join("|");
  set("lvTree", treeKey, treeHtml(crew));
  const feedKey = (st.myc || []).filter(m => m && m.kind !== "now").slice(0, 10).map(m => m.id + m.status).join(",") + Math.floor(now / 60e3);
  set("lvFeed", feedKey, feedHtml(st, now));
  // a short toast when someone finishes
  const fin = crew.filter(c => M.done[c.id] && now - M.done[c.id].at < 4500).sort((a, b) => M.done[b.id].at - M.done[a.id].at)[0];
  const tEl = document.getElementById("lvToast"); if (tEl) { const txt = fin ? `${fin.name} finished this round` : ""; if (tEl.textContent !== txt) tEl.textContent = txt; tEl.hidden = !fin; }
};

M.init = function init() {
  if (M._inited) return; M._inited = true;
  const root = document.getElementById("live"), nav = document.getElementById("nav"); if (!root) return;
  root.addEventListener("click", e => {
    const s = e.target.closest("[data-lvsel]"); if (s) { V.sel = s.dataset.lvsel; V.pinned = true; V.flip = nowMs(); clearTimeout(V.unpin); V.unpin = setTimeout(() => { V.pinned = false; }, 30000); M.render(); return; }
    if (e.target.closest("#lvPause")) { V.paused = !V.paused; M.render(); return; }
  });
  if (nav) nav.addEventListener("click", e => { if (e.target.closest('button[data-tab="live"]')) setTimeout(() => M.render(true), 0); });
  window.addEventListener("resize", () => { if (!root.hidden) place(document.querySelector("#lvCard .lv-view")); });
  setInterval(() => M.render(), 900);
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => M.init(), { once: true }); else M.init();
(CX.features = CX.features || {}).extraActions = (CX.features.extraActions || []).concat([
  () => ({ kind: "Action", label: "Live: watch the crew work, with what each agent is doing", run: () => document.querySelector('#nav button[data-tab="live"]')?.click() }),
]);
