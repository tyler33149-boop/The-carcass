// 60-app.js: the page. Loads the data, runs the line, and draws Chat, Work and Money. Mission control, where the page opens, draws
// itself (52-map.js), and so does Trading (62-trade-ui.js).
// Everything that came from a person, a file, Claude or a connector goes through H() before it becomes markup.
const CX = window.CX = window.CX || {};
const K = CX.core, T = CX.team, W = CX.week, F = CX.files, { H, clip, usd, ago } = K;
const $ = s => document.querySelector(s), put = (el, html) => { if (el && el._h !== html) { el._h = html; el.innerHTML = html; } };
const A = CX.app = { jobs: [], talk: [], team: {}, sales: [], costs: [], old: [], got: new Set(), view: "floor", busy: "", err: null, reply: null, open: new Set(), tab: K.id(), looping: false, runs: new Map(), claims: new Map(), week: null, H, $, put };
const VIEWS = ["floor", "home", "work", "trading", "money"], TEAM = "settings/team";
A.toast = t => { const el = $("#toast"); el.textContent = t; el.hidden = false; clearTimeout(A.tt); A.tt = setTimeout(() => el.hidden = true, 5200); };
A.fail = e => { console.warn(e); A.toast(T.why(e) === "The connection dropped." ? K.str(e?.message, 160) || "That didn't save. Try again." : T.why(e)); };
A.saveTeam = patch => A.db.doc(TEAM).set({ ...A.team, ...patch, updatedAt: Date.now() });
const files = () => A.files ? A.files.list() : [], jobBy = id => A.jobs.find(j => j.id === id);

/* ---------- talking to Atlas ---------- */
// The owner's own words since something was last settled: a question or an offer keeps the earlier words in play.
A.pending = (extra = "") => { const out = extra ? [extra] : []; for (let i = A.talk.length - 1; i >= 0; i--) { const m = A.talk[i]; if (m.who === "you") { if (m.text !== extra) out.unshift(m.text); } else if (!(m.question || m.state === "offer")) break; } return out.join("\n\n"); };
A.say = m => A.db.collection("talk").add({ at: Date.now(), ...m });
A.send = async function send(words, retry) {
  if (A.busy) return; if (!A.sample) return A.toast("Claude isn't available in this view. Open the page on claude.ai.");
  A.busy = "Atlas is reading what you wrote"; A.err = null; A.draw();
  try {
    if (!retry) await A.say({ who: "you", text: words });
    const all = A.pending(words), page = T.about(all, files()), look = page && await A.files.read(page.name).then(d => ({ name: d.name, text: d.content.slice(0, 40000) }), () => null), base = { look, words: all, talk: A.talk.filter(m => m.text !== words), remember: A.team.remember || [], files: files(), jobs: T.sort(A.jobs), trading: CX.tradeUI?.on() };
    let r = null, fix = "";
    for (let i = 0; i < 2; i++) { const a = await A.sample(T.atlasAsk({ ...base, fix }), { modelTier: "complex", effort: A.team.atOnce === 3 ? "medium" : "high", cache: false }); r = T.parse(a.text, all); if (!r.bad) break; fix = r.bad; if (r.size === "big") { A.busy = "Atlas is splitting it up for the crew"; A.draw(); } }
    if (!r.say && !r.jobs?.length) throw Object.assign(new Error("Atlas's answer didn't come through. Try again."), { code: "" });
    const straight = T.straight(r), m = { who: "atlas", text: r.say, words: all, heard: r.heard, assumed: r.assumed, question: r.question, jobs: r.question ? [] : r.jobs, project: r.project, state: r.question || !r.jobs.length ? "" : straight ? "started" : "offer" };
    const ref = await A.say(m); if (r.remember.length) await A.saveTeam({ remember: [...new Set([...(A.team.remember || []), ...r.remember])].slice(-30) });
    if (straight) { await A.make(m.jobs, m, ref.id); A.go(); }
  } catch (e) { A.err = { words, why: e?.code ? T.why(e) : e?.message || "The connection dropped." }; }
  A.busy = ""; A.draw();
};
A.make = async (jobs, m, from = "") => { const now = Date.now(), ids = []; for (const [i, { after, ...j }] of T.spread(jobs).entries()) ids.push((await A.db.collection("jobs").add({ assumed: m.assumed || [], words: m.words || "", from: from || "t" + now, team: m.project || j.title, order: now + i, ...j, afterIds: (after || []).map(n => ids[n - 1]).filter(Boolean), status: "waiting", createdAt: now + i, files: [] })).id); };

// A message straight to one agent wakes it, with your words as the job. Its last finished work comes along, so "make it blue" makes sense.
A.wake = async (id, words) => { const a = T.agent(id), w = K.text(words, 6000); if (!a || !w) return; const last = T.sort(A.jobs).filter(j => j.status === "done" && T.agentOf(j).id === a.id).pop(), now = Date.now(); await A.db.collection("jobs").add({ agent: a.id, who: a.kind, title: clip(w.split("\n")[0], 60), brief: `The owner wrote to you directly. Do what they asked.${last ? ` It may be about what you made last: "${last.title}".` : ""}`, file: "", done: [], assumed: [], words: w, from: "t" + now, team: clip(w, 40), afterId: last?.id || "", order: now, status: "waiting", createdAt: now, files: [], direct: true }); A.go(); };
// One agent to another, on the same request only.
const same = j => A.jobs.filter(x => x.from && x.from === j.from && x.id !== j.id);
A.pass = async (job, to, words) => {
  const a = T.agent(to), t = K.text(words, 600), j = a && same(job).find(x => T.agentOf(x).id === a.id && T.OPEN.includes(x.status)); if (!t) throw new Error("The message is empty.");
  if (!j) throw new Error(`${a ? a.name + " isn't working on this request" : "There is no agent called " + K.str(to, 40)}. On it now: ${same(job).filter(x => T.OPEN.includes(x.status)).map(x => T.agentOf(x).id).join(", ") || "nobody else"}.`);
  const x = { at: Date.now(), by: T.agentOf(job).id, text: t }, run = A.runs.get(j.id); if (run) run.inbox.push(x); else await A.db.doc("jobs/" + j.id).update({ notes: [...(j.notes || []), x].slice(-10) }); return { to: a.id, say: `${a.name} ${run ? "reads it at the next step" : "reads it before starting"}.` };
};
A.MOST = 20;
A.hand = async (job, x) => {
  const a = T.agent(x.to), all = same(job); if (job.by) throw new Error("You were woken by a teammate, so you can't wake others."); if (!a) throw new Error(`There is no agent called ${K.str(x.to, 40)}. The fleet:\n${T.roster()}`); if (!x.title) throw new Error("Say what the owner gets.");
  if (all.filter(j => j.by === T.agentOf(job).id).length >= 2) throw new Error("You've already woken two teammates. Do the rest yourself."); if (all.length + 1 >= A.MOST) throw new Error("This request already has enough agents on it."); if (a.id === T.agentOf(job).id || all.some(j => T.agentOf(j).id === a.id && T.OPEN.includes(j.status))) throw new Error(`${a.name} is already on this request. Send a message instead.`);
  if (a.kind === "trader") throw new Error("Only the owner can wake the trading desk.");
  const now = Date.now(); await A.db.collection("jobs").add({ agent: a.id, who: a.kind, title: x.title, brief: x.brief || x.title, file: x.file || "", done: [], assumed: [], words: job.words || "", from: job.from || "", team: job.team || "", by: T.agentOf(job).id, afterId: "", order: now, status: "waiting", createdAt: now, files: [] }); A.go(); return { to: a.id, say: `${a.name} is on it. Carry on with your own part.` };
};

/* ---------- the line: several jobs side by side, each with its own agent, started by a tap ---------- */
const LEASE = "settings/teamRun";
async function mine() {   // only one open copy of this page works at a time
  const ref = A.db.doc(LEASE), cur = (await ref.get()), d = cur.exists ? cur.data() : null; if (d && d.tab !== A.tab && d.until > Date.now()) return false;
  await ref.set({ tab: A.tab, until: Date.now() + 90e3 }); await K.sleep(A.leaseWait ?? 700); const s = await ref.get(); return s.exists && s.data().tab === A.tab;
}
// A phone that dims its screen stops the page, and the team with it. While they work the screen is kept on, where the phone allows it.
A.light = async on => { if (!on) { const l = A.lit; A.lit = null; return l?.release?.().catch(() => {}); } if (A.lit) return; try { const l = await navigator.wakeLock.request("screen"); A.lit = l; l.addEventListener("release", () => { if (A.lit === l) A.lit = null; A.draw(); }); if (!A.looping) A.light(false); A.draw(); } catch { /* not allowed here: the page says to keep the screen on */ } };
// Coming back to the page: work that was under way when it closed picks itself up, without a tap. Older than half an hour, or paused, it waits for you.
A.back = async function back() {
  if (document.hidden || !A.ready || !A.sample) return; if (A.looping) return A.light(true); clearTimeout(A.backT);
  const on = A.jobs.filter(j => ["working", "checking"].includes(j.status) && Date.now() - (j.beatAt || 0) < 30 * 60e3); if (!on.length || A.team.paused) return;
  const s = await A.db.doc(LEASE).get().catch(() => null), d = s?.exists ? s.data() : null; if (d && d.tab !== A.tab && d.until > Date.now()) { A.backT = setTimeout(() => A.back().catch(() => {}), d.until - Date.now() + 1500); return; }
  return A.go(true);
};
A.go = async function go(quiet) {
  if (A.looping) { A.stopAll = false; A.more = true; if (A.team.paused) await A.saveTeam({ paused: false, why: "" }); return A.nudge?.(); } if (!A.sample) return A.toast("Claude isn't available in this view. Open the page on claude.ai.");
  A.looping = true; let beat, halt = "", err = null, room = T.CHOICES.includes(A.team.atOnce) ? A.team.atOnce : T.AT_ONCE, rest = 0; const going = new Map();
  try {
    if (A.team.paused) await A.saveTeam({ paused: false, why: "" });
    if (!await mine()) { if (!quiet) A.toast("The team is already working in another window."); return; }
    A.light(true); beat = setInterval(() => { A.db.doc(LEASE).set({ tab: A.tab, until: Date.now() + 90e3 }).catch(() => {}); for (const id of A.runs.keys()) A.db.doc("jobs/" + id).update({ beatAt: Date.now() }).catch(() => {}); }, 40e3);
    for (const j of (await A.fresh()).filter(j => ["working", "checking"].includes(j.status))) await A.db.doc("jobs/" + j.id).update({ status: "waiting", note: "" });
    const one = async j => {
      const run = { ctl: new AbortController(), live: "", inbox: [] }; A.runs.set(j.id, run); for (const n of [j.file, ...(j.files || [])]) if (n) A.claims.set(F.key(F.name(n)), j.id); A.draw();
      try {
        const r = await T.run(j, A.env(j, run));
        if (r.halt) { if (r.busy && Date.now() < rest) { /* the others were told the same thing at the same moment: once is enough */ } else if (r.busy && room > 1) { room = Math.max(1, Math.floor(Math.min(room, going.size) / 2)); rest = Date.now() + (A.restFor ?? 20e3); } else halt ||= r.halt; }   // Claude is busy: fewer at once, after a breather
        else if (r.status === "done" && run.inbox.some(x => !x.by)) await A.db.doc("jobs/" + j.id).update({ status: "waiting" });   // the owner added something at the very last moment
      } catch (e) { err ||= e; } finally { A.runs.delete(j.id); for (const [k, v] of A.claims) if (v === j.id) A.claims.delete(k); going.delete(j.id); }
    };
    for (;;) {
      A.more = false; const wake = new Promise(r => { A.nudge = r; }); let j;
      while (!A.stopAll && !halt && !err && going.size < room && Date.now() >= rest && (j = T.next(await A.fresh(), Date.now(), new Set(going.keys())))) { going.set(j.id, one(j)); await K.sleep(A.gap ?? 900); }
      if (going.size) await Promise.race([wake, ...going.values(), ...(rest > Date.now() ? [K.sleep(rest - Date.now())] : [])]);
      else if (!A.stopAll && !halt && !err && rest > Date.now()) await K.sleep(rest - Date.now());
      else if (!(A.more && !A.stopAll && !halt && !err)) break;
    }
    if (halt) await A.saveTeam({ paused: true, why: halt }); if (err) throw err;
  } catch (e) { A.fail(e); }
  finally { clearInterval(beat); A.light(false); A.looping = false; A.stopAll = false; A.db.doc(LEASE).set({ tab: "", until: 0 }).catch(() => {}); A.draw(); }
};
A.fresh = async () => (await A.db.collection("jobs").get()).docs.map(d => ({ id: d.id, ...d.data() }));
// Its own workspace: a job can read everything, but never save over a file another running job is working on.
A.claim = (id, name) => { const k = F.key(F.name(name)), who = A.claims.get(k); if (who && who !== id && A.runs.has(who)) throw new Error(`Another agent is working on ${F.name(name)} right now. Save yours under a different name.`); A.claims.set(k, id); };
A.tell = async (id, words) => { const j = jobBy(id), x = { at: Date.now(), text: K.text(words, 1500) }; if (!j || !x.text) return; await A.db.doc("jobs/" + id).update({ added: [...(j.added || []), x].slice(-20) }); A.runs.get(id)?.inbox.push(x); };
A.env = (j, run) => ({ sample: A.sample, light: A.team.atOnce === 3, web: F.web(A.mcp), signal: run.ctl.signal, inbox: () => run.inbox.splice(0),
  files: { ...A.files, save: async (n, ...x) => { A.claim(j.id, n); return A.files.save(n, ...x); }, edit: async (n, ...x) => { A.claim(j.id, n); return A.files.edit(n, ...x); } },
  live: t => { run.live = clip(t.slice(-400), 400); for (const el of document.querySelectorAll(`[data-live="${CSS.escape(j.id)}"]`)) el.textContent = run.live; },
  lab: (kind, src, test, seconds) => F.run({ kind, src, test, seconds: Math.min(20, Math.max(3, Number(seconds) || 5)) }),
  trade: (job, on) => CX.tradeUI ? CX.tradeUI.ready().then(p => CX.traderTools(p, CX.tradeUI.box, job, on)) : null,
  put: p => A.db.doc("jobs/" + j.id).update(p), pass: A.pass, hand: A.hand,
  info: () => ({ mates: same(j).filter(x => T.OPEN.includes(x.status)).map(x => ({ id: T.agentOf(x).id, name: T.nameOf(x), title: x.title, file: x.file, status: x.status === "waiting" ? "not started" : "working" })), before: T.needs(j).map(jobBy).filter(b => b?.status === "done"), missing: T.needs(j).map(jobBy).filter(b => b && b.status !== "done").map(b => b.title), files: files(), remember: A.team.remember || [], talk: j.day ? [] : A.talk.filter(m => m.at <= j.createdAt).slice(-6) }) });

/* ---------- drawing ---------- */
const STEPS = ["Heard", "Making", "Checking", "Ready"];
const track = j => { const n = Math.max(1, T.step(j)); return `<ol class="track" aria-label="${STEPS[Math.min(3, n - 1)]}">${STEPS.map((s, i) => `<li class="${i < n - (j.status === "done" ? 0 : 1) ? "past" : i === n - 1 ? "now" : ""}">${s}</li>`).join("")}</ol>`; };
const fileBtns = names => (names || []).slice(0, 5).map(n => `<button class="file" data-do="file" data-id="${H(n)}">${/\.html?$/i.test(n) ? "Open" : "Read"} ${H(n)}</button>`).join("");
const heard = m => (m.heard || []).length ? `<ul class="heard">${m.heard.map(h => `<li><q>${H(h.words)}</q><span>${H(h.means)}${h.how === "cannot" ? " <b>Can't do this one.</b>" : ""}</span></li>`).join("")}</ul>` : "";
const jobLine = j => `<li><b>${H(j.title)}</b><span>${T.nameOf(j)}${(j.done || []).length ? `. Done when: ${j.done.map(H).join("; ")}` : ""}</span></li>`;
function msg(m, last) {
  if (m.who === "you") return `<div class="me"><p>${H(m.text)}</p></div>`;
  const offer = m.state === "offer", card = (m.jobs || []).length;
  return `<div class="it"><p class="by">Atlas</p><p>${H(m.text)}</p>${card || m.question ? heard(m) : ""}${card ? `<ul class="plan">${m.jobs.map(jobLine).join("")}</ul>` : ""}${card && (m.assumed || []).length ? `<p class="small">I decided for you: ${m.assumed.map(H).join("; ")}</p>` : ""}${offer && card > 3 ? `<p class="small">${m.jobs.some(j => j.joins) ? `${card - 1} agents start together, each on their own part, then the last job joins it up and finishes it:` : `That's ${card} finished things, each with its own agent,`} up to ${A.team.atOnce || T.AT_ONCE} working at once. More at once uses up your Claude limit faster.</p>` : ""}
    ${m.question && last ? `<p class="ask">${H(m.question.text)}</p><div class="row">${m.question.choices.map(c => `<button data-do="choose" data-id="${H(c)}">${H(c)}</button>`).join("")}</div>` : ""}
    ${offer && last ? `<div class="row"><button class="go" data-do="yes" data-id="${H(m.id)}">Yes, that's right</button><button data-do="change">Not quite</button></div>` : m.state === "started" ? `<p class="small">Started.</p>` : ""}</div>`;
}
function doneCard(j) {
  const by = T.nameOf(j);
  if (j.status === "asking") return `<div class="it"><p class="by">${by} needs an answer</p><p>${H(j.question)}</p><div class="row"><button class="go" data-do="answer" data-id="${H(j.id)}">Answer</button></div></div>`;
  if (j.status === "stuck") return `<div class="it bad"><p class="by">${by} got stuck on ${H(j.title)}</p><p>${H(j.problem)}</p><div class="row">${fileBtns(j.files)}<button class="go" data-do="again" data-id="${H(j.id)}">Keep fixing it</button>${T.needs(j).length ? "" : `<button data-do="crew" data-id="${H(j.id)}">Put the whole crew on it</button>`}<button data-do="drop" data-id="${H(j.id)}">Leave it</button></div></div>`;
  return `<div class="it done"><p class="by">${by} finished</p><h3>${H(j.title)}</h3><p class="pre">${H(j.result || "")}</p>${j.unfinished ? `<p class="small">It was cut off near the end, so look it over.</p>` : ""}${j.check ? `<p class="small">${H(T.checkWords(j.check))}</p>` : ""}<div class="row">${fileBtns(j.files)}${j.ticket ? `<button class="go" data-do="ticket" data-id="${H(j.ticket)}">Look over the trade</button>` : ""}</div></div>`;
}
A.feed = () => [...A.talk.map(m => ({ at: m.at, m })), ...A.jobs.filter(j => ["done", "stuck", "asking"].includes(j.status) && !(j.part && j.status !== "asking")).map(j => ({ at: j.finishedAt || j.beatAt || j.createdAt, j }))].sort((a, b) => a.at - b.at).slice(-60);
function drawHome() {
  const f = A.feed(), lastTalk = A.talk[A.talk.length - 1], left = !A.team.leftDone && T.leftover(A.old, files(), A.jobs), box = $("#feed"), low = box.scrollHeight - box.scrollTop - box.clientHeight < 140, was = box._h, wk = A.week;
  const hello = !f.length && !wk ? `<div class="hello"><h1>What do you need done?</h1><p>Say it any way you like. I'll tell you what I heard before anything gets made.</p><div class="row"><button class="go" data-do="week">Plan my first week</button><button data-do="focus">I know what I want</button></div></div>` : "";
  const pick = left ? `<div class="it"><p class="by">Left unfinished by the old crew</p><h3>${H(left.name)}</h3><p>The game was designed but never built. The Gameplay Coder can make it now, from your words: <q>${H(clip(left.words, 240))}</q></p><div class="row"><button class="go" data-do="left">Build it</button><button data-do="leftno">No thanks</button></div></div>` : "";
  const week = !wk ? "" : wk.plan ? `<div class="it"><p class="by">Your first seven days</p><p>${H(wk.plan.heard)}</p><h3>${H(wk.plan.goal)}</h3><ol class="days">${wk.plan.days.map(d => `<li><b>${H(d.title)}</b><span>${H(d.done.join("; "))}${d.you ? `<br>You: ${H(d.you)}` : ""}</span></li>`).join("")}</ol>${wk.plan.assumed.length ? `<p class="small">I decided for you: ${wk.plan.assumed.map(H).join("; ")}</p>` : ""}<p class="small">Each day starts with one tap when you open this page.</p><div class="row"><button class="go" data-do="weekyes">Yes, start day 1</button><button data-do="weekchange">Change something</button><button data-do="weekno">Not now</button></div></div>`
    : `${wk.talk.map(x => `<div class="it"><p class="by">Atlas</p><p>${H(x.q)}</p></div><div class="me"><p>${H(x.a)}</p></div>`).join("")}${wk.q ? `<div class="it"><p class="by">Atlas</p><p class="ask">${H(wk.q.text)}</p><div class="row">${wk.q.choices.map(c => `<button data-do="choose" data-id="${H(c)}">${H(c)}</button>`).join("")}<button data-do="weekno">Stop this</button></div></div>` : ""}`;
  const rev = !wk && !A.team.reviewed && W.reviewText(A.jobs);
  put(box, hello + f.map(x => x.m ? msg(x.m, x.m === lastTalk) : doneCard(x.j)).join("") + pick + week + (rev ? `<div class="it"><p class="by">Atlas</p><p>${H(rev)}</p><div class="row"><button class="go" data-do="week2">Plan the next week</button><button data-do="revno">Not now</button></div></div>` : "")
    + (A.busy ? `<div class="it wait" role="status"><p>${H(A.busy)}<i></i><i></i><i></i></p></div>` : "") + (A.err ? `<div class="it bad" role="alert"><p>${H(A.err.why)}</p><div class="row"><button class="go" data-do="retry">Try again</button></div></div>` : ""));
  if (box._h !== was && (low || !was)) box.scrollTop = box.scrollHeight;
  $("#mode").hidden = !A.reply; if (A.reply) $("#modeText").textContent = `Answering ${jobBy(A.reply) ? T.nameOf(jobBy(A.reply)) : "the team"}`;
  $("#send").disabled = !!A.busy; drawBench();
}
function drawBench() {
  const now = Date.now(), jobs = T.sort(A.jobs), on = T.on(jobs, now), cur = on[0], line = jobs.filter(j => j.status === "waiting" || T.dropped([j], now).length), ready = line.filter(j => (j.due || 0) <= now), later = line.filter(j => (j.due || 0) > now), fin = jobs.filter(j => j.status === "done").sort((a, b) => b.finishedAt - a.finishedAt);
  put($("#bench"), `<h2>${on.length > 1 ? `${on.length} agents working` : "On the bench"}</h2><a class="see" href="#floor">Watch them in Mission Control</a>${cur ? on.map((c, i) => `<div class="cur${i ? " also" : ""}"><h3>${H(c.title)}</h3>${track(c)}<p><b>${H(c.status === "checking" ? T.leadOf(c) : T.nameOf(c))}:</b> ${H(c.note || "Working on it")}</p>${on.length < 3 ? `${c.understood ? `<p class="small">Understood as: ${H(c.understood)}</p>` : ""}<p class="live" data-live="${H(c.id)}">${H(A.runs.get(c.id)?.live || "")}</p>` : ""}<button data-do="stop" data-id="${H(c.id)}">Stop this job</button></div>`).join("")
    : A.team.paused && ready.length ? `<div class="cur"><h3>The team is waiting</h3><p>${H(A.team.why || "You paused it.")}</p><button class="go" data-do="go">Carry on</button></div>`
    : ready.length ? `<div class="cur"><h3>${ready[0].day ? `Day ${ready[0].day}: ${H(ready[0].title)}` : H(ready[0].title)}</h3><p>${ready.length === 1 ? "Ready to start." : `${ready.length} jobs are ready to start.`}</p><div class="row"><button class="go" data-do="go">Start</button>${ready.length === 1 && ready[0].file && !ready[0].day && !T.needs(ready[0]).length ? `<button data-do="crew" data-id="${H(ready[0].id)}">Put the whole crew on it</button>` : ""}</div></div>`
    : `<p class="idle">Nothing being made right now.${later.length ? ` Day ${later[0].day} opens ${new Date(later[0].due).toLocaleDateString([], { weekday: "long" })}.` : " Tell Atlas what you need."}</p>`}
    ${ready.filter(j => cur || j !== ready[0]).length ? `<h4>Next</h4><ul class="next">${ready.filter(j => cur || j !== ready[0]).slice(0, 4).map(j => `<li>${H(j.title)}<button class="x" data-do="drop" data-id="${H(j.id)}" aria-label="Remove ${H(j.title)}">Remove</button></li>`).join("")}</ul>` : ""}
    ${fin.length ? `<h4>Last finished</h4><ul class="next">${fin.slice(0, 3).map(j => `<li><button class="link" data-do="${j.files?.[0] ? "file" : "work"}" data-id="${H(j.files?.[0] || "")}">${H(j.title)}</button></li>`).join("")}</ul>` : ""}
    <p class="small foot">The team works while this page is open${cur ? (A.lit ? ", so I'm keeping your screen on. If you leave, they carry on when you come back." : " and your screen is on. If you leave, they carry on when you come back.") : "."}</p>`);
  document.body.classList.toggle("busy", !!cur || !!ready.length);
}
const STATE = { waiting: "Waiting", working: "Being made", checking: "Being checked", asking: "Needs your answer", stuck: "Stuck", stopped: "Stopped", done: "Done" };
function drawWork() {
  const q = $("#find").value.toLowerCase(), jobs = [...A.jobs].sort((a, b) => (b.finishedAt || b.order || 0) - (a.finishedAt || a.order || 0)), fs = files().filter(f => !q || f.name.toLowerCase().includes(q));
  put($("#jobs"), jobs.length ? jobs.slice(0, 60).map(j => `<details data-job="${H(j.id)}" ${A.open.has(j.id) ? "open" : ""}><summary><b>${j.day ? `Day ${j.day}: ` : ""}${H(j.title)}</b><span class="tag ${j.status}">${T.dropped([j], Date.now()).length ? "Waiting to carry on" : STATE[j.status] || H(j.status)}</span></summary><div class="in">
    <h4>Your words</h4><p class="pre">${H(j.words)}</p>${j.understood ? `<h4>${T.nameOf(j)} understood</h4><p>${H(j.understood)}</p>` : ""}<h4>Agreed</h4><p>${H(j.brief)}</p><ul>${(j.done || []).map(d => { const p = (j.check?.points || []).find(x => T.said(x.point, d) || T.said(d, x.point)); return `<li>${H(d)}${p ? ` <span class="tag ${p.ok === "yes" ? "done" : p.ok === "no" && j.check.state !== "fixed" ? "stuck" : ""}">${p.ok === "yes" ? "Yes" : p.ok === "no" ? (j.check.state === "fixed" ? "Missing at first, changed since" : "No") : "Couldn't tell"}</span>` : ""}</li>`; }).join("")}</ul>
    ${j.check ? `<p>${H(T.checkWords(j.check))}</p>` : ""}${j.problem && j.status === "stuck" ? `<p>${H(j.problem)}</p>` : ""}<div class="row">${fileBtns(j.files)}${["stuck", "stopped"].includes(j.status) ? `<button class="go" data-do="again" data-id="${H(j.id)}">Try again</button>` : ""}${j.status === "done" ? `<button data-do="tweak" data-id="${H(j.id)}">Change something</button>` : ""}${j.status === "waiting" ? `<button data-do="drop" data-id="${H(j.id)}">Remove</button>` : ""}</div></div></details>`).join("") : `<p class="idle">No jobs yet. Tell Atlas what you need.</p>`);
  put($("#files"), fs.length ? `<ul class="files">${fs.slice(0, 200).map(f => `<li><button class="link" data-do="file" data-id="${H(f.name)}">${H(f.name)}</button><span>${H(f.agent)}, ${ago(f.createdAt)}</span><button data-do="save" data-id="${H(f.name)}">Download</button></li>`).join("")}</ul>` : `<p class="idle">${q ? "No file by that name." : "Finished work shows up here."}</p>`);
}
function drawMoney() {
  const all = [...A.sales.map(x => ({ ...x, in: true, c: "sales" })), ...A.costs.map(x => ({ ...x, in: false, c: "costs" }))].filter(x => K.num(x.amount) != null).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)), mon = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }, cur = mon(Date.now());
  const sum = (f, i) => all.filter(x => x.in === i && f(x)).reduce((n, x) => n + K.num(x.amount), 0), now = x => mon(x.createdAt) === cur, i = sum(now, true), o = sum(now, false), months = [...new Set(all.map(x => mon(x.createdAt)))].slice(0, 6), top = Math.max(1, ...months.flatMap(m => [sum(x => mon(x.createdAt) === m, true), sum(x => mon(x.createdAt) === m, false)]));
  put($("#sums"), `<dl><div class="big"><dt>Left this month</dt><dd>${usd(i - o)}</dd></div><div><dt>Came in</dt><dd>${usd(i)}</dd></div><div><dt>Went out</dt><dd>${usd(o)}</dd></div></dl>`);
  put($("#months"), months.length > 1 ? `<h3>By month</h3>${months.map(m => { const a = sum(x => mon(x.createdAt) === m, true), b = sum(x => mon(x.createdAt) === m, false); return `<div class="mon"><b>${new Date(m + "-02T12:00").toLocaleDateString([], { month: "short", year: "numeric" })}</b><div><i style="width:${a / top * 100}%"></i><span>in ${usd(a)}</span></div><div><i class="out" style="width:${b / top * 100}%"></i><span>out ${usd(b)}</span></div></div>`; }).join("")}` : "");
  put($("#ledger"), all.length ? `<ul class="files">${all.slice(0, 200).map(x => `<li><b>${x.in ? "In" : "Out"} ${usd(x.amount)}</b><span>${H(x.note || x.line || "")}, ${new Date(x.createdAt).toLocaleDateString()}</span><button data-do="unmoney" data-c="${x.c}" data-id="${H(x.id)}">Remove</button></li>`).join("")}</ul>` : `<p class="idle">Nothing written down yet. Add the first sale or cost above.</p>`);
}
A.draw = () => { if (!A.ready) return; ({ home: drawHome, floor: () => CX.map.draw(A), work: drawWork, money: drawMoney, trading: () => CX.tradeUI?.draw() })[A.view]?.(); const many = $("#atOnce"); if (many && document.activeElement !== many) many.value = T.CHOICES.includes(A.team.atOnce) ? A.team.atOnce : T.AT_ONCE; put($("#knows"), (A.team.remember || []).map((x, i) => `<li>${H(x)}<button class="x" data-do="forget" data-id="${i}">Remove</button></li>`).join("") || `<li class="idle">Nothing yet. Atlas adds things as you talk.</li>`); };
A.show = v => { CX.map?.leave(); document.body.classList.toggle("map", !VIEWS.includes(v) || v === "floor"); A.view = VIEWS.includes(v) ? v : "floor"; for (const x of VIEWS) { $("#v-" + x).hidden = x !== A.view; const a = $(`nav a[href="#${x}"]`); x === A.view ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"); } A.draw(); if (A.view === "trading") CX.tradeUI?.enter(); if (A.view === "floor") CX.map?.enter(); };

/* ---------- opening a file ---------- */
const md = s => { let list = false; const inl = t => H(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return s.split("\n").map(l => { const h = /^(#{1,4})\s+(.*)/.exec(l), b = /^\s*(?:[-*]|\d+[.)])\s+(.*)/.exec(l); let o = ""; if (!b && list) { o = "</ul>"; list = false; } if (h) return o + `<h${h[1].length + 1}>${inl(h[2])}</h${h[1].length + 1}>`; if (b) { if (!list) { o = "<ul>"; list = true; } return o + `<li>${inl(b[1])}</li>`; } return o + (l.trim() ? `<p>${inl(l)}</p>` : ""); }).join("") + (list ? "</ul>" : ""); };
const SHIM = "<script>try{localStorage.getItem('x')}catch{const m=new Map(),s={getItem:k=>m.has(String(k))?m.get(String(k)):null,setItem:(k,v)=>{m.set(String(k),String(v))},removeItem:k=>{m.delete(String(k))},clear:()=>m.clear(),key:i=>[...m.keys()][i]??null,get length(){return m.size}};for(const n of ['localStorage','sessionStorage'])try{Object.defineProperty(window,n,{value:s})}catch{}}<\/script>";
A.openFile = async name => {
  const d = { ...await A.files.read(name) }, box = $("#sheetBody"); if (/\.html?$/i.test(d.name)) d.content = (await F.join(d.content, A.files.read)).html; $("#sheetName").textContent = d.name; A.sheet = d.name; box._h = null; box.replaceChildren();
  if (/\.html?$/i.test(d.name)) { const f = document.createElement("iframe"); f.title = d.name; f.setAttribute("sandbox", "allow-scripts allow-pointer-lock"); f.srcdoc = /<head[^>]*>/i.test(d.content) ? d.content.replace(/<head[^>]*>/i, m => m + SHIM) : SHIM + d.content; box.append(f); setTimeout(() => f.focus(), 200); }
  else if (/\.md$/i.test(d.name) || d.format === "docx") { const el = document.createElement("article"); el.innerHTML = md(F.plain(d)); box.append(el); }
  else { const el = document.createElement("pre"); el.textContent = F.plain(d).slice(0, 200000); box.append(el); }
  $("#sheet").showModal();
};
A.download = async name => { const d = { ...await A.files.read(name) }; if (/\.html?$/i.test(d.name)) d.content = (await F.join(d.content, A.files.read)).html; const b = await F.blob(d); if (!A.downloads) return A.toast("Downloads aren't available in this view."); await A.downloads.save({ filename: d.name, data: b, mimeType: b.type }); };

/* ---------- the first week ---------- */
A.weekStep = async answer => {
  const w = A.week; if (!w) return; if (answer) { w.talk.push({ topic: w.q?.topic || "want", q: w.q?.text || "", a: answer }); w.q = null; }
  A.busy = w.talk.length ? "Atlas is thinking about that" : ""; A.draw(); let r = null;
  if (w.talk.length && A.sample) try { r = W.parse((await A.sample(W.ask(w.talk, W.MAXQ - w.talk.length), { modelTier: "default", effort: "low", cache: false })).text); } catch { /* the page asks its own */ }
  if (A.week !== w) { A.busy = ""; return A.draw(); }
  w.q = W.next(r, w.talk); A.busy = ""; if (!w.q) return A.weekPlan(); A.keepWeek(); A.draw();
};
A.weekPlan = async note => {
  const w = A.week; A.busy = "Atlas is planning your week"; A.err = null; A.draw(); if (note) w.talk.push({ topic: "change", q: "What should change in the plan?", a: note });
  try { let p, fix = ""; for (let i = 0; i < 2; i++) { p = W.parsePlan((await A.sample(W.planAsk(w.talk, files(), fix), { modelTier: "complex", effort: "medium", cache: false })).text); if (!p.bad) break; fix = p.bad; } if (p.bad) throw new Error("The plan didn't come out right. Try again."); if (A.week === w) w.plan = p; }
  catch (e) { A.err = { week: true, why: e?.code ? T.why(e) : e.message }; }
  A.busy = ""; A.keepWeek(); A.draw();
};
A.keepWeek = () => { try { A.week ? localStorage.setItem("cx.week", JSON.stringify(A.week)) : localStorage.removeItem("cx.week"); } catch { /* fine without it */ } };

/* ---------- buttons ---------- */
const DO = {
  focus: () => $("#words").focus(), change: () => { $("#words").focus(); $("#words").placeholder = "Tell Atlas what's different"; }, choose: v => A.week ? A.weekStep(v) : A.send(v),
  yes: async id => { const m = A.talk.find(x => x.id === id); if (!m || m.state !== "offer") return; await A.db.doc("talk/" + id).update({ state: "started" }); await A.make(m.jobs, m, id); A.go(); },
  retry: () => A.err?.week ? A.weekPlan() : A.send(A.err.words, true), go: () => A.go(),
  crew: async id => { const j = jobBy(id); if (!j) return; const left = (j.check?.left || []).map(x => clip(x.replace(/\s+/g, " "), 200)), run = A.runs.get(id); if (run) run.ctl.abort(); else await A.db.doc("jobs/" + id).update({ status: "stopped", note: "" }); location.hash = "home"; await A.send(`Put the whole crew on ${j.title}${j.file ? ` (${j.file})` : ""} and get it finished.${left.length ? ` Still wrong: ${left.join("; ")}` : ""}${j.words ? `\nWhat I asked for: ${clip(j.words, 1500)}` : ""}`); },
  stop: async id => { const run = A.runs.get(id); if (run) { run.ctl.abort(); return; } await A.db.doc("jobs/" + id).update({ status: "stopped", note: "" }); },
  again: async id => { const j = jobBy(id); await A.db.doc("jobs/" + id).update({ status: "waiting", problem: "", order: Date.now(), due: 0 }); A.toast(`${j?.title || "It"} is back in line.`); A.go(); },
  drop: id => A.db.doc("jobs/" + id).update({ status: "stopped", note: "" }), answer: id => { A.reply = id; A.draw(); $("#words").focus(); }, unreply: () => { A.reply = null; A.draw(); },
  tweak: id => { const j = jobBy(id); location.hash = "home"; $("#words").value = `About "${j.title}"${j.files?.[0] ? ` (${j.files[0]})` : ""}: `; setTimeout(() => $("#words").focus(), 50); },
  file: n => A.openFile(n), save: n => A.download(n), work: () => { location.hash = "work"; }, sheetSave: () => A.download(A.sheet), ticket: id => { location.hash = "trading"; setTimeout(() => CX.tradeUI?.load(id), 60); },
  left: async () => { const l = T.leftover(A.old, files(), A.jobs); if (!l) return; await A.make([{ who: "builder", title: `${l.name}, ready to play`, file: l.file, brief: `Build the game that was designed but never made. The earlier plan for it, from the old crew, is below; the owner's words win.\nRead these first: ${l.notes.join(", ") || "none"}.\n\n${l.brief}`, done: ["It opens and plays on a phone and a computer", "The first minute is fun without reading instructions", "You earn coins and level up, and it remembers your progress"] }], { words: l.words, project: l.name }); await A.saveTeam({ leftDone: true }); A.go(); },
  leftno: () => A.saveTeam({ leftDone: true }),
  week: () => { A.week = { talk: [] }; A.weekStep(); }, week2: async () => { await A.saveTeam({ reviewed: true }); DO.week(); }, revno: () => A.saveTeam({ reviewed: true }), weekno: () => { A.week = null; A.err = null; A.keepWeek(); A.draw(); },
  weekchange: () => { A.week.change = true; $("#words").placeholder = "What should change?"; $("#words").focus(); },
  weekyes: async () => { const w = A.week; if (!w?.plan || w.sent) return; w.sent = true; let afterId = ""; for (const j of W.jobs(w.plan, w.talk)) ({ id: afterId } = await A.db.collection("jobs").add({ ...j, afterId, status: "waiting", createdAt: j.order, files: [] })); A.week = null; A.keepWeek(); await A.saveTeam({ reviewed: false }); A.go(); },
  forget: i => A.saveTeam({ remember: (A.team.remember || []).filter((_, n) => n !== +i) }), about: () => { $("#fleet")?.close(); $("#about").showModal(); }, pause: async () => { A.stopAll = true; await A.saveTeam({ paused: true, why: "You paused it." }); A.toast("The team stops after the jobs it is on."); },
  unmoney: (id, el) => A.db.doc(`${el.dataset.c}/${id}`).delete(), close: (_, el) => el.closest("dialog").close(),
};
A.do = DO;

/* ---------- starting up ---------- */
A.start = async function start() {
  document.addEventListener("click", e => { const el = e.target.closest("[data-do]"); if (!el || el.disabled) return; const f = DO[el.dataset.do] || CX.map?.DO[el.dataset.do]; if (f) Promise.resolve().then(() => f(el.dataset.id, el, e)).catch(A.fail); });
  document.addEventListener("toggle", e => { const d = e.target.closest?.("details[data-job]"); if (d) d.open ? A.open.add(d.dataset.job) : A.open.delete(d.dataset.job); }, true);
  $("#sheet").addEventListener("close", () => $("#sheetBody").replaceChildren());
  $("#atOnce").addEventListener("change", e => A.saveTeam({ atOnce: +e.target.value }).then(() => A.toast("Saved. It counts from the next start.")).catch(A.fail));
  const box = $("#words"); box.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(pointer: fine)").matches) { e.preventDefault(); $("#talk").requestSubmit(); } });
  $("#talk").addEventListener("submit", async e => { e.preventDefault(); const t = box.value.trim(); if (!t || A.busy) return; box.value = ""; box.placeholder = "Tell Atlas what you need";
    try { if (A.reply) { const id = A.reply; A.reply = null; await A.db.doc("jobs/" + id).update({ answer: t, status: "waiting", note: "" }); return A.go(); } if (A.week?.plan) { A.week.plan = null; return A.weekPlan(t); } if (A.week) return A.weekStep(t); await A.send(t); } catch (x) { box.value = t; A.fail(x); } });
  $("#find").addEventListener("input", drawWork);
  $("#cash").addEventListener("submit", async e => { e.preventDefault(); const n = K.num($("#amount").value), out = $("#way").value === "out"; if (!(n > 0)) return A.toast("Type an amount, such as 25."); try { await A.db.collection(out ? "costs" : "sales").add({ amount: n, note: K.str($("#what").value, 160), createdAt: Date.now() }); $("#amount").value = ""; $("#what").value = ""; } catch (x) { A.fail(x); } });
  $("#know").addEventListener("submit", async e => { e.preventDefault(); const t = K.str($("#fact").value, 240); if (!t) return; try { await A.saveTeam({ remember: [...(A.team.remember || []), t].slice(-30) }); $("#fact").value = ""; } catch (x) { A.fail(x); } });
  addEventListener("hashchange", () => A.show(location.hash.slice(1)));
  const slow = setTimeout(() => { if (!A.ready) $("#boot").textContent = "Still loading your work. If this stays here, reload the page."; }, 10000);
  const use = n => window.claude?.use ? window.claude.use(n).catch(() => null) : Promise.resolve(null);
  A.db = await use("db"); if (!A.db) { clearTimeout(slow); $("#boot").textContent = "This page keeps its work in claude.ai. Open it there, signed in, to use it."; return; }
  A.files = F.open(A.db); const need = ["jobs", "talk", "team", "files"];
  const got = k => { A.got.add(k); if (!A.ready && need.every(x => A.got.has(x))) { A.ready = true; clearTimeout(slow); $("#boot").hidden = true; $("#app").hidden = false; A.show(location.hash.slice(1)); } A.draw(); };
  const col = (name, key, sort) => A.db.collection(name).onSnapshot(s => { A[key] = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a[sort] || 0) - (b[sort] || 0)); got(key); }, e => { console.warn(name, e); got(key); });
  col("jobs", "jobs", "order"); col("talk", "talk", "at"); col("sales", "sales", "createdAt"); col("costs", "costs", "createdAt"); A.files.watch(() => got("files"));
  A.db.doc(TEAM).onSnapshot(s => { A.team = s.exists ? s.data() : {}; got("team"); }, () => got("team"));
  A.db.collection("tasks").orderBy("createdAt", "desc").limit(60).get().then(s => { A.old = s.docs.map(d => ({ id: d.id, ...d.data() })); A.draw(); }).catch(() => {});
  try { A.week = JSON.parse(localStorage.getItem("cx.week") || "null"); } catch { A.week = null; }
  [A.sample, A.mcp, A.downloads, A.user] = await Promise.all(["sample", "mcp", "downloads", "user"].map(use));
  await CX.tradeUI?.start(A); setInterval(() => { if (!document.hidden) A.draw(); }, 30e3); A.draw();
  document.addEventListener("visibilitychange", () => A.back().catch(A.fail)); setTimeout(() => A.back().catch(A.fail), 1500);
};
