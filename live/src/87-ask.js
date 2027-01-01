// 87-ask.js: the box on Today where the owner says what they want, and the crew building it (v64). CX.brief listens and turns the
// words into work; CX.crew splits something big across many agents. Drawn once at the top of the original Today screen, so a
// refresh never touches what the owner is typing.
const CX = window.CX = window.CX || {};
const T = CX.today = CX.today || {};
const H = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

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


/* ---------- the box where the owner says what they want ---------- */
// a starter opens the conversation; it doesn't start work: [label, the owner's request in their words, the first question, choices]
T.STARTS = [["Make something to sell", "Make something to sell", "What do you want to sell, and who would buy it? A rough idea is enough.", ["I need ideas"]],
  ["Plan a week of posts", "Plan a week of posts", "What are the posts for, and where will you post them?", []],
  ["Build a website", "Build a website", "Who is the website for, and what should people do when they land on it?", []]];
function askShell() {
  return `<form class="td-card td-ask" id="tdAsk" aria-label="Give the crew a job"><label for="tdText">Tell the crew what you want done</label>
    <textarea id="tdText" rows="3" maxlength="8000" placeholder="Write a one-page price sheet for gutter cleaning that I can hand to customers"></textarea>
    <div class="td-askrow"><span class="td-starts">${T.STARTS.map(([l], i) => `<button type="button" class="ghost tiny" data-tdstart="${i}">${l}</button>`).join("")}<button type="button" class="linkish" data-tdplay="">All playbooks</button></span>
      <button class="act" id="tdGo">Give it to the crew</button></div><div id="tdSay" aria-live="polite"></div></form>`;
}
T.say = function say(b) {   // what the box answers: thinking, one question, sent, or what went wrong
  if (!b) return "";
  const talk = (b.talk || []).filter(x => !x.fix), said = talk.length ? `<dl class="td-talk">${talk.map(x => `<dt>${H(x.q)}</dt><dd>${H(x.a)}</dd>`).join("")}</dl>` : "";
  if (b.phase === "thinking") return `${said}<p class="td-think">${(b.talk || []).length ? "Thinking about what you said…" : "Reading your request…"}</p>`;
  if (b.phase === "planning") return `${said}<p class="td-think">Splitting it across the crew. One shared plan first, then everyone starts together. This takes a minute or two.</p>`;
  const list = (h, xs) => xs && xs.length ? `<h4>${h}</h4><ul>${xs.map(x => `<li>${H(x)}</li>`).join("")}</ul>` : "", warn = b.error ? `<p class="td-warn">${H(b.error)}</p>` : "";
  if (b.phase === "ask" && b.question) return `${said}<div class="td-q"><b>${H(b.question.text)}</b>${(b.question.choices || []).length ? `<div class="td-choices">${b.question.choices.map(c => `<button type="button" class="ghost" data-tdans="${H(c)}">${H(c)}</button>`).join("")}</div>` : ""}
    <div class="td-own"><input id="tdOwn" aria-label="Your answer" placeholder="${(b.question.choices || []).length ? "Or type your answer" : "Type your answer"}"><button type="button" class="act tiny" data-tdown>Answer</button></div>
    <div class="td-own">${b.draft ? `<button type="button" class="linkish" data-tdskip>Start with what you have</button>` : ""}<button type="button" class="linkish" data-tdreset>Start over</button></div>${warn}</div>`;
  if (b.phase === "confirm" && b.draft) { const d = b.draft; return `<div class="td-q td-ok"><b>Here's what I understood</b><p>${H(d.heard || d.goal)}</p>
    <h4>First, you get</h4><p>${H(d.goal)}</p>${list("It's done when", d.done)}${list("I'm assuming", d.assumed)}
    ${d.mission ? `<h4>The whole crew will work toward</h4><p>${H(d.mission)}</p>` : ""}
    ${(d.drop || []).length ? `<label class="td-drop"><input type="checkbox" id="tdDrop" checked> Take ${d.drop.length === 1 ? "this waiting job" : `these ${d.drop.length} waiting jobs`} out of line, because this replaces ${d.drop.length === 1 ? "it" : "them"}</label><ul>${d.drop.map(x => `<li>${H(x.agent ? x.agent + ": " : "")}${H(x.title)}</li>`).join("")}</ul>` : ""}
    <div class="td-own"><button type="button" class="act" data-tdyes>Yes, start the crew</button><button type="button" class="linkish" data-tdreset>Start over</button></div>
    <div class="td-own"><input id="tdFix" aria-label="What to change" placeholder="Not quite? Say what to change"><button type="button" class="ghost tiny" data-tdfix>Change it</button></div>${warn}</div>`; }
  if (b.error) return `<p class="td-warn">${H(b.error)}</p>`;
  if (b.sent) return `<p class="td-sent"><b>${H(b.sent.agent)} ${b.sent.crew ? "have" : "has"} it.</b> ${H(b.sent.goal)}${(b.sent.assumed || []).length ? ` I assumed: ${H(b.sent.assumed.join("; "))}.` : ""}</p>`;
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


/* ---------- the crew building something big ---------- */
const face = r => { try { const a = S.agents.find(x => x.id === r.agentId), dept = deptOf(a), M = CX.myc, col = DEPTS[dept][1]; return `<span class="td-face" style="--who:${H(col)}">${M.sprite(M.classOf({ apex: a.tier === "apex", support: a.support, listing: a.listing, dept }), col, a.name)}</span>`; } catch { return `<span class="td-face"></span>`; } };
const WORD = { working: "Working", next: "Starting next", waiting: "When the parts are in", done: "Made", failed: "Didn't make it", checking: "Being checked", short: "Not right yet", unchecked: "Not checked" };
T.crewCard = function crewCard(b, paused) {
  if (!b) return "";
  const end = b.rows.find(r => r.kind === "join"), open = b.end === "done" || b.end === "short" || b.end === "unchecked";
  return `<section class="td-card td-crew" aria-labelledby="tdCrewH"><div class="td-ch"><h3 id="tdCrewH">${H(paused && b.open ? "Paused" : CX.crew.headline(b))}</h3><span>${b.made} of ${b.of} parts made</span></div>
    <p class="td-goal">${H(b.goal)}</p>${paused && b.open ? `<p class="td-warn">${H(paused)} <button type="button" class="act tiny" id="resumeRun">Resume</button></p>` : ""}
    <ol class="td-parts">${b.rows.map(r => `<li class="is-${H(r.st)}"><button type="button" data-tdwho="${H(r.agentId)}" aria-label="${H(`${r.agent}: ${r.title}, ${WORD[r.st] || r.st}. Open in the city`)}">${face(r)}<span><b>${H(r.title)}</b><small>${H(r.agent)}${r.step ? `: ${H(clip(r.step, 90))}` : ""}</small></span><em>${H(WORD[r.st] || r.st)}</em></button></li>`).join("")}</ol>
    ${b.end === "short" && end?.missing?.length ? `<div class="td-left"><b>What still isn't right</b><ul>${end.missing.slice(0, 6).map(m => `<li>${H(clip(m, 220))}</li>`).join("")}</ul></div>` : ""}
    <div class="td-btns">${open ? `<button type="button" class="act" data-tdopen="${H(b.final)}">Open ${H(b.final)}</button>` : ""}<button type="button" class="${open ? "ghost" : "act"}" data-tdcity>Watch them in the city</button>${b.open ? `<button type="button" class="ghost" data-tdstop="${H(b.id)}">Stop</button>` : ""}</div>
    ${b.open ? `<p class="td-foot">Keep this page open and your phone awake while they work. If it closes, they pick up where they stopped.</p>` : ""}</section>`;
};
T.openFile = async function openFile(name) {   // the finished thing, opened right here. Anything that isn't a page opens in Downloads
  try { const f = await findFile(name); if (/\.html?$/i.test(f.name)) { openLabView(f.content ? f : await fileBody(f)); return; } S.openFile = f.id; } catch { try { toast("That file isn't saved yet."); } catch {} return; }
  document.querySelector('#nav button[data-tab="files"]')?.click(); render();
};
let crewKey = "", awake = null;
const stayAwake = async on => { try { if (on && !awake && document.visibilityState === "visible" && navigator.wakeLock) { awake = await navigator.wakeLock.request("screen"); awake.addEventListener("release", () => { awake = null; }); } else if (!on && awake) { const a = awake; awake = null; await a.release(); } } catch {} };
function paintCrew() {
  let b = null, paused = ""; try { b = CX.crew?.board(S.tasks, S.logs); paused = RUN.paused || ""; } catch (e) { console.warn("crew card", e); }
  stayAwake(!!b && b.open && !paused); const el = document.getElementById("tdCrew"); if (!el) return;
  const html = T.crewCard(b, paused); if (html !== crewKey) { const at = document.activeElement, i = el.contains(at) ? [...el.querySelectorAll("button")].indexOf(at) : -1; crewKey = html; el.innerHTML = html; if (i >= 0) el.querySelectorAll("button")[i]?.focus({ preventScroll: true }); }
}
T.askTop = () => `${askShell()}<div id="tdCrew"></div>`;
T.askPaint = fresh => { if (fresh) saidKey = crewKey = ""; paintAsk(); paintCrew(); };

T.askInit = function askInit(root) {
  const send = () => { const B = CX.brief, v = document.getElementById("tdText")?.value || ""; if (B && v.trim()) B.submit(v); };
  const answer = a => { const B = CX.brief, b = B.state; if (b.question && a.trim()) { const q = b.question.text; b.phase = "idle"; B.submit(b.text, { q, a: a.trim() }); } };
  const correct = a => { const B = CX.brief, b = B.state; if (b.phase === "confirm" && a.trim()) { b.phase = "idle"; B.submit(b.text, { q: `You played it back as: "${b.draft.heard || b.draft.goal}" Is that right?`, a: a.trim(), fix: true }); } };
  root.addEventListener("submit", e => { e.preventDefault(); if (CX.brief?.state.phase === "idle") send(); });
  root.addEventListener("keydown", e => {
    if (e.target.id === "tdOwn" && e.key === "Enter") { e.preventDefault(); answer(e.target.value); }
    if (e.target.id === "tdFix" && e.key === "Enter") { e.preventDefault(); correct(e.target.value); }
    if (e.target.id === "tdText" && e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (CX.brief?.state.phase === "idle") send(); }
  });
  root.addEventListener("click", e => {
    const on = s => e.target.closest(s);
    const c = on("[data-tdans]"); if (c) answer(c.dataset.tdans);
    if (on("[data-tdown]")) answer(document.getElementById("tdOwn")?.value || "");
    if (on("[data-tdskip]")) { const b = CX.brief.state; if (b.phase === "ask" && b.draft) CX.brief.send(b.text, b.draft, b.talk); }
    if (on("[data-tdfix]")) correct(document.getElementById("tdFix")?.value || "");
    if (on("[data-tdyes]")) CX.brief.confirm(document.getElementById("tdDrop")?.checked !== false);
    if (on("[data-tdreset]")) { CX.brief.reset(); document.getElementById("tdText")?.focus(); }
    const st = on("[data-tdstart]"); if (st && CX.brief.state.phase === "idle") { const [, text, question, choices] = T.STARTS[+st.dataset.tdstart]; CX.brief.open({ text, question, choices }); document.getElementById("tdOwn")?.focus(); }
    const j = on("[data-tdjob]"); if (j) CX.jobs?.open?.(j.dataset.tdjob);
    const who = on("[data-tdwho]"); if (who) { document.querySelector('#nav button[data-tab="city"]')?.click(); window.scrollTo(0, 0); setTimeout(() => { try { selectAgent(who.dataset.tdwho, true); } catch {} }, 300); }
    if (on("[data-tdcity]")) { document.querySelector('#nav button[data-tab="city"]')?.click(); window.scrollTo(0, 0); }
    const op = on("[data-tdopen]"); if (op) T.openFile(op.dataset.tdopen);
    const stop = on("[data-tdstop]"); if (stop) { stop.disabled = true; stop.textContent = "Stopping"; CX.crew.stop(stop.dataset.tdstop); }
  });
  CX.brief?.restore?.();
  setInterval(paintCrew, 1500);
};
