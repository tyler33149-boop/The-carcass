/* 79-super (v49): the Super crew. Cut the whole crew down to six super agents, one per area, that keep the best of
   everyone: every ability anyone in their area had, the skills most of the area shared, the merged memory (repeats
   and scraps dropped), credits and store items. Everyone else retires: their files, history and memory stay, and one
   click brings the old crew back. Exports CX.super. Uses page globals (S, db, LISTINGS, ABILITIES ...) only when called. */
(function () {
  "use strict";
  const CX = window.CX = window.CX || {};
  const SUP = CX.super = CX.super || {};
  const NOTES = 150, NOTE_CHARS = 200000, SKILLS = 5, CAP = 60;
  SUP.NOTES = NOTES;

  const GROUPS = [
    { id: "command", dept: "command", title: "Command", covers: "strategy, planning, delegation, approvals, reports to the owner, the city and its infrastructure" },
    { id: "research", dept: "research", title: "Research & Strategy", covers: "market, competitor and prospect research, fact checks, data, strategy and the Knowledge Core" },
    { id: "build", dept: "product", title: "Build & Product", covers: "websites and the Web Studio, apps and code, games, product specs, UX, QA, automation and docs" },
    { id: "growth", dept: "marketing", title: "Marketing & Creative", covers: "marketing, SEO, social, content, ads, email, community, PR, brand, design, video, images, music and writing" },
    { id: "sales", dept: "sales", title: "Sales & Customers", covers: "sales drafts and follow-ups for the owner to send, leads, support, customer success, the store, pricing and CRM" },
    { id: "money", dept: "finance", title: "Finance & Operations", covers: "money and accounts, budgets, paper trading and market data, investors, legal and compliance, operations, people, training, suppliers and logistics" },
  ];
  const AREA = { Engineering: "build", "Game studio": "build", Product: "build", Marketing: "growth", Creative: "growth",
    "Sales & customers": "sales", Operations: "money", "Finance & legal": "money", "Strategy & research": "research" };
  const DIVISION = { build: "build", growth: "growth", business: "money" };
  const BASE_DEPT = { command: "command", research: "research", product: "build", marketing: "growth", sales: "sales", finance: "money" };
  const NEW_NAME = { research: "Vega", build: "Forge", growth: "Muse", sales: "Harbor", money: "Vault" };
  SUP.GROUPS = GROUPS;

  const H = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ready = () => typeof S !== "undefined" && typeof db !== "undefined" && db && Array.isArray(S.agents);
  const nowMs = () => (typeof now === "function" ? now() : Date.now());
  const live = () => (S.agents || []).filter(a => !a.retired);
  /* jobs: the page keeps only the newest 150, so the plan and the cut read the newest 1000 (finished work = experience) */
  let TASKS = null, DONE = null, DONE_SRC = null;
  const tasks = () => TASKS || (typeof S !== "undefined" && S.tasks) || [];
  async function loadTasks() {
    try { TASKS = (await db.collection("tasks").orderBy("createdAt", "desc").limit(1000).get()).docs.map(d => ({ id: d.id, ...d.data() })); }
    catch { TASKS = null; }
    return tasks();
  }
  SUP.loadTasks = loadTasks;
  const doneBy = id => {
    const src = tasks();
    if (DONE_SRC !== src) { DONE = new Map(); DONE_SRC = src; for (const t of src) if (t.status === "done") DONE.set(t.agentId, (DONE.get(t.agentId) || 0) + 1); }
    return DONE.get(id) || 0;
  };
  const lead = a => { try { return isLead(a); } catch { return !a.boss; } };
  const norm = s => String(s).replace(/^\[from [^\]]{1,60}\]\s*/i, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  /* which of the six areas an agent belongs to */
  function groupOf(a) {
    if (a.tier === "apex") return "command";
    if (a.rank === "overseer") return DIVISION[a.orgDivision] || "command";
    if (a.rank === "manager") return AREA[a.orgArea] || "command";
    if (a.support) return a.support === "toolsmith" ? "build" : "command";
    const d = typeof deptOf === "function" ? deptOf(a) : a.department || "command";
    if (BASE_DEPT[d]) return BASE_DEPT[d];
    const sp = typeof orgSpec === "function" ? orgSpec(d) : null;
    return (sp && AREA[sp.m.area]) || "command";
  }
  SUP.groupOf = groupOf;

  /* the area's most experienced agent becomes its super agent; Atlas always leads Command */
  function pickBase(g, members) {
    if (g.id === "command") return members.find(a => a.tier === "apex") || null;
    const score = a => doneBy(a.id) * 4 + (lead(a) ? 2 : 0) + (a.rank === "manager" ? 1 : 0) - (a.support ? 3 : 0) - (a.rank === "overseer" ? 1 : 0);
    return [...members].sort((x, y) => score(y) - score(x) || (x.createdAt || 0) - (y.createdAt || 0))[0] || null;
  }

  /* skills go into every prompt in full, so keep the super agent's own plus the ones most of its area shared */
  function topSkills(base, members) {
    const count = new Map(), known = k => typeof skillText !== "function" || !!skillText(k);
    for (const a of members) for (const k of new Set(typeof skillsOf === "function" ? skillsOf(a) : [])) count.set(k, (count.get(k) || 0) + (a === base ? 1000 : 1));
    return [...count.entries()].filter(([k]) => known(k)).sort((x, y) => y[1] - x[1]).slice(0, SKILLS).map(([k]) => k);
  }
  const abilitiesOf = members => Object.fromEntries(Object.keys(typeof ABILITIES === "object" ? ABILITIES : {})
    .map(k => [k, members.some(a => { try { return abilityOn(a, k); } catch { return false; } })]));
  const wallet = a => (typeof walletOf === "function" ? walletOf(a) : Number(a.wallet) || 0);
  const ops = a => (typeof opsOf === "function" ? opsOf(a) : (a.custom || {}).ops || {});
  function capFor(members) {   // 0 means no daily limit. The auto-made overseers, managers and helpers never had one set, so they don't count
    const own = members.filter(a => !a.rank && !a.support), caps = (own.length ? own : members).map(a => Number(ops(a).cap) || 0);
    return caps.some(c => !c) ? 0 : Math.min(CAP, caps.reduce((s, c) => s + c, 0));
  }

  function plan() {
    const by = Object.fromEntries(GROUPS.map(g => [g.id, []]));
    for (const a of live()) by[groupOf(a)].push(a);
    return GROUPS.map(g => {
      const members = by[g.id], base = pickBase(g, members);
      return { g, base, members, others: members.filter(a => a !== base), skills: topSkills(base, members),
        credits: members.reduce((s, a) => s + wallet(a), 0), abilities: Object.values(abilitiesOf(members)).filter(Boolean).length };
    });
  }
  SUP.plan = plan;

  /* memory: everyone's notes, the super agent's own last (newest); repeats and scraps dropped; within the size cap */
  function mergeNotes(base, lists) {   // lists: [[agent, notes[]], ...] in the order to keep (oldest first)
    const all = [];
    for (const [a, notes] of lists) for (const n of notes || []) all.push(a === base ? String(n) : `[from ${a.name}] ${n}`.slice(0, typeof NOTE_MAX === "number" ? NOTE_MAX : 2500));
    const seen = new Set(), keep = [];
    let chars = 0;
    for (let i = all.length - 1; i >= 0 && keep.length < NOTES; i--) {
      const k = norm(all[i]);
      if (k.length < 20 || seen.has(k)) continue;
      if (chars + all[i].length > NOTE_CHARS) break;
      seen.add(k); keep.unshift(all[i]); chars += all[i].length;
    }
    return { notes: keep, read: all.length, dropped: all.length - keep.length };
  }
  SUP.mergeNotes = mergeNotes;

  function roleFor(g, name, others, atlasName) {
    const names = others.map(a => a.name);
    const took = names.length ? ` You took over the work of ${names.length} former crew member${names.length === 1 ? "" : "s"} (${names.slice(0, 8).join(", ")}${names.length > 8 ? " and others" : ""}); read_memory finds what they knew.` : "";
    if (g.id === "command") return `You are ${name}, the CEO and one of the company's six super agents (the A team). You set priorities, split work across the five other super agents (Research & Strategy, Build & Product, Marketing & Creative, Sales & Customers, Finance & Operations), check what comes back and report to the owner.${took}`;
    return `You are ${name}, one of the company's six super agents (the A team): you lead ${g.title}, covering ${g.covers}. You do the work yourself end to end with every tool your abilities allow, and you report to ${atlasName}.${took}`;
  }

  async function memoryOf(id) {
    try { const d = await db.doc("memory/" + id).get(); return d.exists ? (d.data().notes || []).map(String) : []; } catch { return []; }
  }

  async function hireFor(g, atlas) {   // an area with nobody in it gets a fresh agent
    const staff = typeof DEPT_STAFF === "object" && DEPT_STAFF[g.dept];
    const listing = (staff && staff[0]) || Object.keys(typeof HOME_DEPT === "object" ? HOME_DEPT : {}).find(k => HOME_DEPT[k] === g.dept) || "researcher";
    const taken = n => (S.agents || []).some(a => a.name.toLowerCase() === n.toLowerCase());
    const name = !taken(NEW_NAME[g.id]) ? NEW_NAME[g.id] : typeof freeName === "function" ? freeName() : NEW_NAME[g.id] + " II";
    let id = (typeof slugId === "function" ? slugId(name) : name.toLowerCase().replace(/[^a-z0-9]+/g, "-"));
    const clash = await db.doc("agents/" + id).get().catch(() => null);
    if (clash && clash.exists) id += "-" + Date.now().toString(36);
    const rec = { name, listing, tier: (LISTINGS[listing] || {}).tier || "pro", department: g.dept, boss: atlas.name, custom: {}, createdAt: nowMs() };
    await db.collection("agents").doc(id).set(rec);
    const a = { id, ...rec }; S.agents.push(a); return a;
  }

  /* the A team: a fresh station that starts with just the six, each with a whole area's worth of power-ups */
  const ATEAM = {   // listing to try first, and the five skills the area leans on most
    command: { listing: "business-architect", skills: ["coordination", "business-building", "market-analysis", "operations", "knowledge"] },
    research: { listing: "market-analyst", skills: ["research", "market-analysis", "data-analysis", "knowledge", "quality-check"] },
    build: { listing: "product-smith", skills: ["coding", "product-creation", "ux", "qa-testing", "automation"] },
    growth: { listing: "scribe", skills: ["copywriting", "seo", "social", "ads", "visual-design"] },
    sales: { listing: "", skills: ["sales", "support", "copywriting", "market-analysis", "quality-check"] },
    money: { listing: "financial-advisor", skills: ["finance", "finance-books", "legal", "operations", "data-analysis"] },
  };
  const ATEAM_CR = 20, ATEAM_CAP = 20;   // 120 agents' starting credits split six ways; 20 jobs a day each (120 in all)
  const OUTSIDE = ["drive", "video_research", "voice", "trading"];   // spend outside credits or touch real accounts: left to the Armory and the owner
  const DESK = ["plant", "lamp", "nameplate", "art", "trophy", "arcade", "home"];
  function listingFor(g) {
    const L = typeof LISTINGS === "object" ? LISTINGS : {}, want = ATEAM[g.id].listing;
    if (want && L[want]) return want;
    const staff = typeof DEPT_STAFF === "object" && DEPT_STAFF[g.dept];
    return (staff && staff[0]) || Object.keys(typeof HOME_DEPT === "object" ? HOME_DEPT : {}).find(k => HOME_DEPT[k] === g.dept) || "researcher";
  }
  SUP.installATeam = async function installATeam() {
    if (typeof db === "undefined" || !db) throw new Error("The station hasn't loaded yet.");
    const t = nowMs(), cr = ATEAM_CR * (typeof START_CR === "number" ? START_CR : 100), made = [];
    const abilities = Object.fromEntries(Object.keys(typeof ABILITIES === "object" ? ABILITIES : {}).filter(k => !OUTSIDE.includes(k)).map(k => [k, true]));
    const perks = Object.fromEntries([...DESK.map(k => [k, { at: t }]), ["priority", { at: t, n: 10 }]]);
    for (const [i, g] of GROUPS.entries()) {
      const name = g.id === "command" ? "Atlas" : NEW_NAME[g.id], listing = listingFor(g), id = typeof slugId === "function" ? slugId(name) : name.toLowerCase();
      const custom = { role: roleFor(g, name, [], "Atlas"), abilities, skills: ATEAM[g.id].skills, effort: "high", ops: { cap: ATEAM_CAP }, updatedAt: t };
      if (g.id === "command") custom.brain = "complex";   // Atlas plans and splits the work, so it thinks on the Advanced brain
      await db.collection("agents").doc(id).set({ name, listing, tier: g.id === "command" ? "apex" : "pro",   // only Atlas is the CEO; nobody on the A team is below pro
        department: g.dept, boss: g.id === "command" ? null : "Atlas", superCrew: g.id, superRun: "a-team", absorbed: [], wallet: cr, perks, custom, createdAt: t + i });
      made.push(`${name} (${g.title})`);
    }
    if (typeof post === "function") await post("system", `The A team is in: ${made.join(", ")}. Each one carries a whole area's power-ups. Hire more any time; new hires report to the right one.`).catch(() => {});
    return made.length;
  };
  const cutOn = () => typeof S !== "undefined" && live().some(a => a.superCrew && String(a.superRun || "").startsWith("sc-"));   // a cut, not a fresh A team, can be undone
  SUP.cutOn = cutOn;

  /* the cut */
  SUP.apply = async function apply(progress = () => {}) {
    if (!ready() || !S.canWrite) throw new Error("Only the owner can do this, once the station has loaded.");
    await loadTasks();
    const p = plan(), atlas = p[0].base;
    if (!atlas) throw new Error("There's no CEO (Atlas) to lead the super crew.");
    const run = "sc-" + Date.now().toString(36);
    const snap = { run, at: nowMs(), bases: [], retired: [], hired: [], tasks: [], schedules: [], undone: false };
    const save = () => db.doc("settings/supercrew").set(snap);   // saved as it goes, so the undo button covers a cut the page didn't finish
    for (const x of p) if (!x.base) { x.base = await hireFor(x.g, atlas); x.members = [x.base]; snap.hired.push(x.base.id); await save(); }
    progress("Saving a copy of the six for the undo button...");
    for (const x of p) {   // a full copy of each super agent before it changes, so the cut can be undone
      const d = await db.doc("agents/" + x.base.id).get();
      await db.doc("supercrew/" + x.base.id).set({ run, doc: d.exists ? d.data() : null, notes: await memoryOf(x.base.id) });
      snap.bases.push(x.base.id);
    }
    await save();
    const into = new Map(), done = [];
    for (const x of p) {
      progress(`Merging ${x.members.length} into ${x.base.name} (${x.g.title})... keep this page open until it's done.`);
      const order = [...x.others].sort((a, b) => doneBy(a.id) - doneBy(b.id)), lists = [];
      for (const a of [...order, x.base]) lists.push([a, await memoryOf(a.id)]);
      const mem = mergeNotes(x.base, lists);
      await db.doc("memory/" + x.base.id).set({ notes: mem.notes, updatedAt: nowMs() });
      const perks = Object.assign({}, ...x.others.map(a => a.perks || {}), x.base.perks || {});
      const custom = { ...(x.base.custom || {}), role: roleFor(x.g, x.base.name, x.others, atlas.name), abilities: abilitiesOf(x.members), skills: x.skills,
        ops: { ...(ops(x.base) || {}), cap: capFor(x.members) }, updatedAt: nowMs() };
      await db.doc("agents/" + x.base.id).update({ department: x.g.dept, boss: x.g.id === "command" ? null : atlas.name, rank: null, orgArea: null, orgDivision: null,
        support: null, superCrew: x.g.id, superRun: run, absorbed: x.others.map(a => ({ id: a.id, name: a.name })), wallet: x.credits, perks, custom });
      for (const a of x.others) {
        await db.doc("agents/" + a.id).update({ retired: true, retiredAt: nowMs(), mergedInto: x.base.id, superRun: run });
        snap.retired.push(a.id); into.set(a.id, x.base);
      }
      await save();
      done.push({ name: x.base.name, title: x.g.title, took: x.others.length, kept: mem.notes.length, dropped: mem.dropped });
    }
    progress("Moving waiting jobs and schedules to their super agent...");
    const moves = tasks().filter(t => t.status === "queued" && into.has(t.agentId)).map(t => ["tasks", t.id, t.agentId, t.agent]);
    try { for (const d of (await db.collection("schedules").get()).docs) { const s = d.data(); if (into.has(s.agentId)) moves.push(["schedules", d.id, s.agentId, s.agent]); } } catch {}
    for (const [c, id, agentId, agent] of moves) (c === "tasks" ? snap.tasks : snap.schedules).push([id, agentId, agent]);
    await save();   // written down before they move, so the undo can always put them back
    for (const [c, id, agentId] of moves) { const b = into.get(agentId); await db.doc(c + "/" + id).update({ agentId: b.id, agent: b.name }).catch(() => {}); }
    snap.complete = true;
    await save();
    if (typeof post === "function") await post("system", `The crew is now six super agents: ${done.map(d => `${d.name} (${d.title}, took over ${d.took})`).join("; ")}. Everyone else retired; their files, history and memory stay, and the owner can bring them back.`).catch(() => {});
    return { run, done, retired: snap.retired.length, hired: snap.hired.length, tasks: snap.tasks.length, schedules: snap.schedules.length };
  };

  /* bring the old crew back */
  SUP.undo = async function undo() {
    if (!ready() || !S.canWrite) throw new Error("Only the owner can do this.");
    const s = await db.doc("settings/supercrew").get();
    if (!s.exists || s.data().undone) throw new Error("There's no cut to undo.");
    const snap = s.data(), hired = new Set(snap.hired || []), back = new Set(snap.retired || []);
    try {   // anyone the cut retired just before the page last saved its progress carries the cut's tag
      for (const d of (await db.collection("agents").get()).docs) { const a = d.data(); if (a.retired && a.mergedInto && a.superRun === snap.run) back.add(d.id); }
    } catch {}
    // every step is safe to repeat, and the super agents go back last: if the page closes halfway, the button is still there to finish
    for (const id of back) await db.doc("agents/" + id).update({ retired: false, mergedInto: null, superRun: null });
    for (const id of hired) await db.doc("agents/" + id).update({ retired: true, retiredAt: nowMs() });
    const queued = new Set((await loadTasks()).filter(t => t.status === "queued").map(t => t.id));
    for (const [id, agentId, agent] of snap.tasks || []) if (queued.has(id)) await db.doc("tasks/" + id).update({ agentId, agent }).catch(() => {});
    for (const [id, agentId, agent] of snap.schedules || []) await db.doc("schedules/" + id).update({ agentId, agent }).catch(() => {});
    for (const id of snap.bases || []) {
      if (hired.has(id)) continue;
      const b = await db.doc("supercrew/" + id).get(); if (!b.exists || !b.data().doc) continue;
      const doc = b.data().doc;
      await db.doc("memory/" + id).set({ notes: b.data().notes || [], updatedAt: nowMs() });
      await db.doc("agents/" + id).set({ ...doc, superCrew: doc.superCrew || null, superRun: doc.superRun || null, absorbed: doc.absorbed || null });
    }
    await db.doc("settings/supercrew").update({ undone: true, undoneAt: nowMs() });
    if (typeof post === "function") await post("system", `The old crew is back: ${back.size} agents returned to work.`).catch(() => {});
    return back.size;
  };

  /* the support jobs (troubleshooter, toolsmith) go to a super agent instead of re-hiring Floater and Wrench */
  SUP.supportFor = k => {
    if (typeof S === "undefined" || k === "relay" || k === "closer") return null;   // v56/v57: Relay and the Closer are always their own agents
    const sup = (S.agents || []).filter(a => a.superCrew && !a.retired); if (!sup.length) return null;
    return sup.find(a => a.superCrew === (k === "toolsmith" ? "build" : "command")) || sup[0];
  };
  SUP.on = () => typeof S !== "undefined" && (S.agents || []).some(a => a.superCrew && !a.retired);
  /* rebuilding bigger: a new hire, or a department opened later, reports to its area's super agent */
  SUP.leadFor = dept => {
    if (!SUP.on()) return null;
    const g = groupOf({ department: String(dept || "command") });
    return live().find(a => a.superCrew === g) || null;
  };

  /* the card on the crew page, next to Hire */
  SUP.card = function card() {
    if (typeof S === "undefined" || !Array.isArray(S.agents)) return "";
    const n = live().length, on = SUP.on(), dis = S.canWrite ? "" : "disabled";
    const text = on ? `Your crew runs as six super agents (the A team), one per area. Need more hands? Hire below; new hires report to the right one.`
      : `Cut your ${n} agents down to six super agents, one per area. Each keeps the best of its area: every ability, the most shared skills, the merged memory, credits and store items. Nothing is deleted, and you can bring the old crew back.`;
    return `<div class="card sc-card"><h3>Super crew</h3><div class="small muted">${text}</div>
      <div class="row"><button class="act" data-super="plan" ${dis}>${on ? "See the super crew" : "Plan the cut to 6"}</button>${cutOn() ? `<button class="ghost" data-super="undo" ${dis}>Bring back the old crew</button>` : ""}
      <button class="ghost" data-super="reset" ${dis}>Start over with the A team</button></div></div>`;
  };

  function previewHtml(p) {
    const nameOf = k => {   // built-in skills are named by their id: "market-analysis" reads as "Market analysis"
      let n = k; try { if (typeof skillName === "function") n = skillName(k); } catch {}
      return n === k ? String(k).replace(/[-_]+/g, " ").replace(/^./, c => c.toUpperCase()) : n;
    };
    const rows = p.map(x => `<div class="sc-row"><div><b>${x.base ? H(x.base.name) : "New hire"}</b> <span class="muted">· ${H(x.g.title)}</span></div>
      <div class="small">${x.others.length ? `Takes over ${x.others.length}: ${H(x.others.slice(0, 10).map(a => a.name).join(", "))}${x.others.length > 10 ? ", and more" : ""}` : "Nobody to merge"}</div>
      <div class="small muted">${x.abilities} abilities · ${x.skills.length ? "skills: " + H(x.skills.map(nameOf).join(", ")) : "no skills"} · ${Math.round(x.credits)} credits</div></div>`).join("");
    const total = p.reduce((s, x) => s + x.members.length, 0);
    return `<div class="small muted">${total} agents become 6. Each area's most experienced agent becomes its super agent; Atlas leads. Memory is merged with repeats and scraps dropped, and waiting jobs and schedules move to the super agent.</div>
      <div class="sc-list">${rows}</div>
      <div class="small muted">Everyone else retires. Their files, history and memory stay, and "Bring back the old crew" undoes this.</div>
      <div class="row"><button class="act" data-super="apply">Cut to 6 now</button><span class="small muted" id="scProgress"></span></div>`;
  }

  SUP.open = async function open() {
    if (!ready() || !CX.features?.modal) return;
    const body = CX.features.modal("Super crew", "", { wide: true, cls: "sc-modal" });
    if (SUP.on()) {
      const sup = live().filter(a => a.superCrew);
      body.innerHTML = `<div class="sc-list">${GROUPS.map(g => { const a = sup.find(x => x.superCrew === g.id);
        return `<div class="sc-row"><div><b>${H(a ? a.name : "-")}</b> <span class="muted">· ${H(g.title)}</span></div><div class="small muted">${a ? `took over ${(a.absorbed || []).length}` : "not in the crew"} · ${H(g.covers)}</div></div>`; }).join("")}</div>
        ${cutOn() ? `<div class="row"><button class="ghost" data-super="undo" ${S.canWrite ? "" : "disabled"}>Bring back the old crew</button></div>` : ""}`;
      return;
    }
    body.innerHTML = `<div class="small muted">Counting everyone's finished jobs...</div>`;
    await loadTasks();
    body.innerHTML = previewHtml(plan());
  };

  let busy = false;
  document.addEventListener("click", async e => {
    const b = e.target.closest && e.target.closest("[data-super]"); if (!b || busy) return;
    const op = b.dataset.super, say = m => { try { (typeof toast === "function" ? toast : alert)(m); } catch {} };
    if (op === "plan") { SUP.open(); return; }
    if (op === "reset") { try { CX.features.closeModal(true); } catch {} CX.features?.startOverPick?.("ateam"); return; }
    if (op === "undo" && !b.dataset.sure) {   // ask once in place (claude.ai frames block confirm dialogs)
      b.dataset.sure = "1"; b.textContent = "Click again to bring back the old crew"; return;
    }
    busy = true; b.disabled = true;
    const prog = document.getElementById("scProgress"), set = m => { if (prog) prog.textContent = m; };
    try {
      if (op === "apply") {
        const r = await SUP.apply(set);
        try { CX.features.closeModal(true); } catch {}
        const n = (k, w) => `${k} ${w}${k === 1 ? "" : "s"}`;
        say(`Done: 6 super agents. ${r.retired} retired, ${n(r.tasks, "waiting job")} and ${n(r.schedules, "schedule")} moved.`);
      } else if (op === "undo") {
        const n = await SUP.undo();
        try { CX.features.closeModal(true); } catch {}
        say(`The old crew is back: ${n} agents.`);
      }
    } catch (err) { say(err.message || "That didn't work. Try again."); set(""); }
    finally { busy = false; b.disabled = false; }
  });

  (CX.features = CX.features || {}).extraActions = (CX.features.extraActions || []).concat([
    () => ({ kind: "Action", label: SUP.on() ? "Super crew: see the six" : "Super crew: cut the crew to 6 super agents", sub: "one per area, keeping the best of everyone; undo any time", run: () => SUP.open() }),
    () => ({ kind: "Action", label: "Super crew: start over with the A team", sub: "wipes the station (backup first) and starts with six fully powered agents", run: () => CX.features?.startOverPick?.("ateam") }),
  ]);
})();
