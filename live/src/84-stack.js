/* 84-stack (v59): four engineering stacks from GitHub, brought into the crew's work.
   - garrytan/gstack (MIT), pstack by poteto in cursor/plugins (MIT) and mattpocock/skills (MIT): their methods as
     an "Engineering method" shelf in the Library (skills list/read/howto), plus a short WORK HABITS block added to
     work runs through CX.mind.think.
   - Andrej Karpathy's LLM Wiki (gist llm-wiki.md): the crew keeps a wiki of linked pages in shared files
     (wiki-index.md, wiki-log.md, wiki-<topic>.md). A Wiki day job ingests new Knowledge Core entries and files,
     lints for contradictions and updates the index and the log; work runs are told to read wiki-index.md first.
   Claude Code sessions on this repo get the three plugins themselves through .claude/settings.json.
   State: settings/wiki { on, every (hours), lastAt, task, runs }. This browser: carcass.stack = { habits }.
   Exports CX.stack. Page globals are reached only when called. */
(function () {
  "use strict";
  const CX = window.CX = window.CX || {};
  const K = CX.stack = CX.stack || {};
  const KEY = "carcass.stack";
  const get = () => { try { return { habits: true, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return { habits: true }; } };
  K.settings = get;
  K.set = patch => { try { localStorage.setItem(KEY, JSON.stringify({ ...get(), ...patch })); } catch {} return get(); };
  const say = m => { try { toast(m); } catch { console.log(m); } };
  const nowMs = () => { try { return typeof now === "function" ? now() : Date.now(); } catch { return Date.now(); } };
  const st = () => { try { return typeof S !== "undefined" ? S : null; } catch { return null; } };
  const dbh = () => { try { return typeof db !== "undefined" ? db : null; } catch { return null; } };
  const cut = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const FREE = new Set(["wander", "curiosity", "expedition"]);

  /* ---------- work habits (gstack, pstack, Matt Pocock) ---------- */
  K.HABITS = `WORK HABITS (from gstack, pstack and Matt Pocock's skills):
- Unclear brief: write the goal in your own words in one line first. A big plan: question it hard before building it.
- Make the smallest change that does the job. Delete before you add.
- A bug: first get a check that fails on it, then fix the root cause, not the symptom. Two fixes failed on one idea: test the idea.
- Before "done", prove it on the real thing (open the file, run the code, test the page), not "it should work".
- Before anything that deletes, overwrites or can't be undone, stop and ask with request_human_approval.`;
  const wikiFiles = () => { const s = st(); try { return (s?.files || []).filter(f => /^wiki-[\w.-]*\.md$/i.test(String(f.name || ""))); } catch { return []; } };
  K.hasWiki = () => wikiFiles().some(f => String(f.name).toLowerCase() === "wiki-index.md");
  const canFiles = a => { try { return typeof abilityOn !== "function" || abilityOn(a, "library"); } catch { return true; } };
  K.extra = function extra(agent, t) {
    if (t && (FREE.has(t.source) || t.source === "wiki")) return "";
    let out = "";
    if (get().habits) out += "\n" + K.HABITS + "\n";
    if (K.hasWiki() && agent && canFiles(agent))
      out += "THE CREW WIKI: read_file wiki-index.md before you research; the answer may already be compiled there. Something lasting you learn goes in save_knowledge, and the next Wiki day files it.\n";
    return out;
  };
  // ride on the HOW TO THINK hook (83-mind) so the page needs no new hook
  K.hook = function hook() {
    const M = CX.mind; if (!M || typeof M.think !== "function" || M.think._stack) return !!(M && M.think && M.think._stack);
    const base = M.think;
    const wrapped = function think(agent, t) { let a = ""; try { a = base(agent, t) || ""; } catch {} let b = ""; try { b = K.extra(agent, t); } catch {} return a + b; };
    wrapped._stack = true; M.think = wrapped; return true;
  };

  /* ---------- the LLM Wiki (Karpathy) ---------- */
  let W = null;
  async function loadWiki(force) {
    const d = dbh(); if (!d) return W || { on: true, every: 24, lastAt: 0, runs: 0 };
    if (W && !force) return W;
    try { const s = await d.doc("settings/wiki").get(); W = { on: true, every: 24, lastAt: 0, runs: 0, ...(s.exists ? s.data() : {}) }; }
    catch { W = W || { on: true, every: 24, lastAt: 0, runs: 0 }; }
    return W;
  }
  async function saveWiki(patch) { W = { ...(W || {}), ...patch }; try { await dbh().doc("settings/wiki").set(W); } catch (e) { console.warn("wiki", e); } return W; }
  K.state = () => W;
  // What arrived since the last Wiki day: knowledge entries and saved files (wiki pages themselves don't count).
  K.fresh = function fresh(since) {
    const s = st(); if (!s) return [];
    const k = (s.knowledge || []).filter(x => !x.removed && (x.createdAt || 0) > since).map(x => ({ at: x.createdAt || 0, line: `knowledge: "${cut(x.q, 90)}" (${x.by || "?"})` }));
    const f = (s.files || []).filter(x => (x.createdAt || 0) > since && !/^wiki-/i.test(String(x.name || ""))).map(x => ({ at: x.createdAt || 0, line: `file: ${x.name} (${x.agent || "?"})` }));
    const seen = new Set(), out = [];
    for (const x of [...k, ...f].sort((p, q) => q.at - p.at)) if (!seen.has(x.line)) { seen.add(x.line); out.push(x.line); }
    return out;
  };
  K.prompt = function prompt(items, day) {
    const list = items.length ? items.slice(0, 12).map(x => "- " + x).join("\n") + (items.length > 12 ? `\n- …and ${items.length - 12} more (list_files, ask_knowledge)` : "") : "- (nothing listed: check list_files and ask_knowledge yourself)";
    return `WIKI DAY: you tend the crew's wiki (the LLM Wiki pattern by Andrej Karpathy). The wiki is shared files the whole crew reads: wiki-index.md (every page, one line each, grouped by category), wiki-log.md (what changed, newest last) and one page per topic, named wiki-<topic>.md. Raw sources (Knowledge Core entries, saved files, reports) are never edited: the wiki compiles them once and keeps them current.
NEW SINCE THE LAST WIKI DAY:
${list}
1. read_file wiki-index.md and wiki-log.md. If they don't exist yet, you are starting the wiki.
2. INGEST up to 6 of the new sources (read_file or ask_knowledge each). Update every topic page a source touches: edit_file for a small change, save_file for a new page or a rewrite. A page says what the crew knows, names its sources (file name or knowledge topic), links related pages as [[wiki-other-topic]], and ends with open questions.
3. LINT the pages you touched: where two sources disagree, write both claims and their sources under "Contradictions". Mark claims with no source "not verified". Link any page nothing links to.
4. save_file wiki-index.md listing every page as "[[wiki-topic]]: one-line summary", grouped by category.
5. edit_file wiki-log.md (append; save_file it if it doesn't exist): a line "## [${day}] ingest | <the sources>" and one line on what changed.
6. report_to_owner in two lines: pages added or updated, and any contradiction the owner should settle.
Station only: contact nobody, buy nothing, post nothing outside the station.`;
  };
  K.due = function due(w, nowT, items) {
    if (!w || w.on === false) return false;
    if (nowT - (w.lastAt || 0) < (Number(w.every) || 24) * 3600e3) return false;
    return (items || []).length >= 3;
  };
  K.pick = function pick(agents, tasks) {
    const busy = new Set((tasks || []).filter(t => t.status === "queued" || t.status === "running").map(t => t.agentId));
    const off = a => { try { return typeof unavailable === "function" && unavailable(a); } catch { return false; } };
    const pool = (agents || []).filter(a => !a.retired && !busy.has(a.id) && !off(a) && canFiles(a));
    if (!pool.length) return null;
    pool.sort((p, q) => (p.tier === "apex") - (q.tier === "apex") || Math.random() - 0.5);   // Atlas only if nobody else can
    return pool[0];
  };
  K.tend = async function tend(force) {
    const s = st(), d = dbh(); if (!s || !d || !s.canWrite || typeof addTask !== "function") return null;
    const w = await loadWiki(true), T = s.tasks || [], t = nowMs();
    if (T.some(x => x.source === "wiki" && ["queued", "running"].includes(x.status))) return null;
    const items = K.fresh(w.lastAt || 0);
    if (!force && (document.visibilityState !== "visible" || !K.due(w, t, items))) return null;
    const a = K.pick(s.agents, T); if (!a) return null;
    const id = await addTask(a, K.prompt(items, new Date(t).toISOString().slice(0, 10)), "wiki");
    await saveWiki({ lastAt: t, task: id || null, by: a.name, runs: (w.runs || 0) + 1 });
    return { agent: a.name, items: items.length };
  };

  /* ---------- the Library's Engineering method shelf ---------- */
  const e = (n, d, t) => ({ n, c: "Engineering method", d, t, r: ["files"] });
  K.SHELF = {
    "gstack-review-panel": e("Review panel before shipping (gstack)", "Several reviewers, each with one lens, check a change before it ships; every finding needs evidence.",
      `From garrytan/gstack (MIT). gstack's own test found its review panel caught 78.9% of planted bugs against 42.2% for one plain read.
1. Name the lenses: does it work (bugs, edge cases), is it safe (data loss, secrets, destructive steps), is it tested, does it match what the owner asked.
2. Review once per lens, separately. A teammate can take a lens (delegate_task) so it's a fresh pair of eyes.
3. Every finding names the exact place (file and passage, or the tool result) and how to see it fail. "I'd have done it differently" is not a finding.
4. Fix or answer every real finding, then re-check the fixed spots. Report what was found and fixed.`),
    "gstack-careful": e("Careful mode (gstack)", "Stop before anything that deletes, overwrites or can't be undone.",
      `From garrytan/gstack's /careful guard (MIT).
1. Before deleting or overwriting a file someone else made, replacing a deliverable, wiping records, or any spend or outside action: stop.
2. Say exactly what would be lost and whether it can be brought back.
3. Ask with request_human_approval and wait. Scratch work you made in this run is fine to replace.
4. Prefer the undoable way: save a new version, keep the old one, append instead of rewrite.`),
    "gstack-office-hours": e("Office hours: is it worth building? (gstack)", "Six hard questions before you build a product or offer.",
      `From garrytan/gstack's /office-hours (MIT), modelled on startup office hours. Answer each with evidence, not hope:
1. Demand: what's the strongest sign someone actually wants this, would be upset if it vanished, or pays for it?
2. Status quo: what do they do today instead, even badly, and what does that cost them?
3. Specific person: name the exact kind of buyer and what this problem costs them.
4. Narrowest wedge: the smallest version someone would pay for this week.
5. Observation: what surprised you watching someone use it (or a rival)?
6. Future-fit: in 3 years, does this get more needed or less?
Weak answers mean research or a smaller test first. Save the answers with save_knowledge.`),
    "gstack-qa": e("QA like a user (gstack)", "Test the real page or file the way a buyer would, fix, and test again.",
      `From garrytan/gstack's /qa (MIT).
1. Open the real thing: test_page or check_site for pages, read_file for documents, run_code for scripts.
2. Walk the main path a buyer takes, start to finish. Then the edges: empty input, a phone-width screen, a broken link.
3. Each bug: what you did, what you expected, what happened.
4. Fix one at a time and re-test that exact step. Stop when the main path works twice in a row.`),
    "gstack-retro": e("Weekly retro (gstack)", "Look back at the week: what shipped, what broke, one change for next week.",
      `From garrytan/gstack's /retro (MIT).
1. List what shipped this week (files, listings, reports) from team_status, list_files and the board.
2. What broke or stalled, and why (dead ends, issues, cut-short runs).
3. What took longer than it should.
4. Pick ONE change for next week and save it with save_knowledge (topic starting "Retro:").`),
    "pstack-prove-it-works": e("Prove it works (pstack)", "Check the real thing before saying done; proxies don't count.",
      `From poteto's pstack, principle "prove it works" (MIT).
Check the real output directly: open the saved file, run the code, test the page, read the actual number. "It saved", "it should work" and your own earlier summary don't count. When a check fails, suspect your work before the checker. If you'll check it again, make the check a script (run_code) so it reruns the same way.`),
    "pstack-laziness": e("Smallest change (pstack laziness protocol)", "Write less, but better: the smallest change that solves it.",
      `From poteto's pstack, "laziness protocol" (MIT).
- Make the smallest change that solves the problem. Fewer lines beat clever structure.
- Put each decision in one place and reuse it; don't repeat the same choice across files.
- Before adding a layer, a wrapper or an option, try deleting something instead.
- Don't build for cases that don't exist yet.`),
    "pstack-root-cause": e("Fix root causes, attack the premise (pstack)", "Trace a symptom to where things first went wrong; test the idea behind failed fixes.",
      `From poteto's pstack principles "fix root causes" and "attack the premise" (MIT).
1. Trace the symptom back to the first place things went wrong, and fix it there. A guard or retry is a fix only if the bad state is legitimate.
2. If two fixes that share one assumption both failed, stop fixing. Write the assumption down and test it directly.
3. Save the cause and the fix with save_memory so nobody repeats the hunt.`),
    "pstack-interrogate": e("Interrogate: try to break it (pstack)", "Adversarial review: a finding counts only if you can show it failing.",
      `From poteto's pstack /interrogate (MIT).
1. Restate in one line what the work is meant to do.
2. Attack it from several sides: wrong inputs, missing data, a hostile reader, a phone screen, a buyer who skims.
3. Keep a finding only when you can show it failing (a run, a test, a quoted passage). Drop the rest and say how many you dropped.
4. Report the findings; fixing is a separate step.`),
    "pstack-unslop": e("Unslop your writing (pstack)", "Strip the patterns that make text read as AI-written.",
      `From poteto's pstack /unslop (MIT). Before anything a buyer or the owner reads:
- Cut filler ("in order to" is "to"; delete "it is important to note that").
- No AI words: delve, crucial, pivotal, showcase, testament, vibrant, foster, landscape, enhance.
- Say "is" or "has", not "serves as", "stands as", "boasts".
- No "not just X, but Y"; don't force things into threes; no praise openers or "hope this helps".
- One name per thing; name sources instead of "experts say"; one hedge at most.`),
    "pstack-arena": e("Arena: several tries, graft the best (pstack)", "For an important piece: make several versions, pick a base, graft the best parts in.",
      `From poteto's pstack /arena (MIT).
1. Make 2-4 versions of the same piece, each a different approach (teammates can make some with delegate_task).
2. Judge them on the same few things that matter for this job.
3. Pick the best as the base, then graft in the strongest parts of the others.
4. Check the result is still consistent, and say which version won and why.`),
    "mp-grill-me": e("Grill the plan (Matt Pocock)", "Question a plan hard, one round at a time, until it holds up.",
      `From mattpocock/skills "grilling" (MIT).
1. Map the plan as a tree of decisions: each one opens the decisions that hang off it.
2. Ask a round of questions you can answer now, each with your recommended answer.
3. Settle them, then open the next round. Keep going until no decision is left on a guess.
4. If only the owner can settle one, ask it plainly with ask_owner, with your recommended answer. Save the settled plan.`),
    "mp-to-spec": e("Idea to spec to tickets (Matt Pocock)", "Turn a fuzzy idea into a short spec and small tasks before building.",
      `From mattpocock/skills spec and ticket flows (MIT).
1. Spec: the problem, who it's for, what done looks like (checks you can run), what's out of scope.
2. Tickets: small tasks, each finished and checkable on its own, in order.
3. Save the spec with save_file (spec-<name>.md); hand out tickets with delegate_task.
4. Build ticket by ticket, checking each against the spec.`),
    "mp-diagnose": e("Diagnose hard bugs (Matt Pocock)", "First build a check that fails on the bug; then the cause is findable.",
      `From mattpocock/skills "diagnosing-bugs" (MIT).
1. Build a feedback loop first: a check that goes red on this bug (a failing test, a run_code script, a test_page step). This is most of the work.
2. Make it smaller: cut the input down until the failure is as small as it gets.
3. One guess at a time: say what you expect, test it, keep or drop it.
4. Fix, watch the check go green, and keep the check so the bug can't come back.
Never show secrets in what you report.`),
    "mp-glossary-decisions": e("Glossary and decision records (Matt Pocock)", "Name things one way and write down why decisions were made.",
      `From mattpocock/skills "domain-modeling" (MIT).
1. Keep glossary.md: each term the crew and the owner use, one line, one meaning. Use those names everywhere.
2. When a real choice is made (a price, a platform, a design), write a short decision record with record_decision: the choice, the options, why.
3. Read both before starting work in an area, so new work fits old decisions.`),
    "mp-triage": e("Triage (Matt Pocock)", "Sort incoming issues: what it is, what it needs, who takes it.",
      `From mattpocock/skills "triage" (MIT).
1. Category: bug (something broken) or improvement.
2. State: needs info (ask the reporter), ready for the crew (fully described, can be done here), ready for the owner (needs a human), or won't fix (say why).
3. A ready item gets a brief a teammate can do without asking: what, where, done-when.
4. Use issue_desk and report_issue; never close something nobody checked.`),
    "llm-wiki": e("The crew wiki (Karpathy's LLM Wiki)", "Compile what the crew learns into linked wiki pages, kept current, instead of rediscovering it.",
      `From Andrej Karpathy's "LLM Wiki" idea.
Three layers: raw sources (Knowledge Core entries, saved files; never edited), the wiki (pages the crew writes and keeps current) and the rules (this guide).
Files: wiki-index.md lists every page with a one-line summary by category; wiki-log.md is append-only, one "## [date] ingest | source" line per change; each topic has wiki-<topic>.md linking others as [[wiki-other]].
Ingest: read a source, update every page it touches, note contradictions with both sources. Query: read wiki-index.md first, then the pages. Lint: hunt contradictions, stale claims, orphan pages and missing topics.
A Wiki day job does this on a schedule; any run can read the wiki.`),
  };
  K.install = function install() {
    try { if (typeof LIB_SKILLS === "undefined") return false; } catch { return false; }
    for (const [k, v] of Object.entries(K.SHELF)) if (!LIB_SKILLS[k]) LIB_SKILLS[k] = v;
    return true;
  };

  K.init = function init() {
    if (K._inited) return; K._inited = true;
    K.hook(); K.install();
    let n = 0; const boot = setInterval(() => {
      const done = K.install() && K.hook(); const s = st();
      if (s?.loaded && dbh()) { loadWiki(true).catch(() => {}); }
      if ((done && s?.loaded) || ++n > 90) clearInterval(boot);
    }, 1000);
    setInterval(() => K.tend(false).catch(e => console.warn("wiki", e)), 15 * 60e3);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => K.init()); else setTimeout(() => K.init(), 0);
  (CX.features = CX.features || {}).extraActions = (CX.features.extraActions || []).concat([
    () => ({ kind: "Action", label: "Tend the crew wiki now", sub: "one Wiki day run: file new knowledge into wiki pages (Karpathy's LLM Wiki)", run: async () => {
      const r = await K.tend(true); say(r ? `${r.agent} is tending the wiki (${r.items} new sources).` : "Nobody with the Library ability is free, a Wiki day is already running, or this page can't write."); } }),
    () => ({ kind: "Action", label: `Daily Wiki day: ${W && W.on === false ? "off" : "on"}`, sub: "once a day, when 3+ new sources arrived", run: async () => {
      const w = await loadWiki(true); await saveWiki({ on: w.on === false }); say(`Daily Wiki day is ${W.on === false ? "off" : "on"}.`); } }),
    () => ({ kind: "Action", label: `Work habits: ${get().habits ? "on" : "off"}`, sub: "gstack, pstack and Matt Pocock's habits in every work run", run: () => { const s = K.set({ habits: !get().habits }); say(`Work habits are ${s.habits ? "on" : "off"}.`); } }),
  ]);
})();
