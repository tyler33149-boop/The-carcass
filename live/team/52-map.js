// 52-map.js: mission control, the screen the page opens on. The whole fleet (32-fleet.js) is always on it: seven teams, each lead
// above its agents, every agent a live window. A window glows only while its agent is really working, and a message flies only when
// one was really sent (both come from the jobs and their logs). Zoom out for everyone, tap a team to go closer, tap a window to
// open it and type to that agent. Typing to one that sleeps wakes it.
const CX = window.CX = window.CX || {};
const K = CX.core, T = CX.team, { H, clip, ago } = K, M = CX.map = { open: "", at: null, moved: false, seen: null, find: "", inv: 0 };
const MOOD = { working: "work", checking: "check", asking: "ask", stuck: "stuck", waiting: "wait", done: "done" }, RANK = ["work", "check", "ask", "stuck", "wait", "done"];
const WORD = { work: "working", check: "being checked", ask: "needs your answer", stuck: "stuck", wait: "next in line", done: "finished", sleep: "asleep", idle: "ready" };

/* ---------- what is on the map, from the same jobs the rest of the page uses ---------- */
M.state = function state({ jobs = [], talk = [], files = [], busy = "", now = Date.now() }) {
  const all = T.sort(jobs).filter(j => MOOD[j.status]), lost = j => T.dropped([j], now).length > 0, mood = j => lost(j) ? "wait" : MOOD[j.status], of = new Map();
  for (const j of all) { const id = T.agentOf(j).id; of.has(id) ? of.get(id).push(j) : of.set(id, [j]); }
  const says = (j, m) => { const held = m === "wait" && T.held(j, jobs); return m === "work" || m === "check" ? j.note || "Working on it" : m === "ask" ? j.question || "Needs your answer" : m === "stuck" ? j.problem || "Got stuck" : m === "done" ? (j.files || []).join(", ") || "Finished" : held ? `Waiting for ${held.title}` : (j.due || 0) > now ? `Opens ${new Date(j.due).toLocaleDateString([], { weekday: "long" })}` : lost(j) ? "Its page was closed. Ready to carry on." : "Next in line"; };
  const teams = T.FLEET.map(t => {
    const wins = t.agents.map(a => { const js = of.get(a.id) || [], best = Math.min(...js.map(j => RANK.indexOf(mood(j)))), top = js.filter(j => RANK.indexOf(mood(j)) === best), job = best === 5 ? top[top.length - 1] : top[0], m = job ? mood(job) : "sleep";
      return { key: "agent:" + a.id, agent: a, team: t.id, title: a.name, mood: m, job: job || null, jobs: js, more: js.filter(j => j !== job && j.status !== "done").length, says: job ? says(job, m) : "Asleep. A message wakes it." }; });
    const mine = wins.flatMap(w => w.jobs), checks = mine.filter(j => mood(j) === "check"), n = wins.filter(w => w.mood === "work" || w.mood === "check").length;
    return { ...t, wins, on: n, lead: { key: "lead:" + t.id, team: t.id, title: t.lead, mood: checks.length ? "work" : "sleep", jobs: mine, checks, says: checks.length ? `Checking ${checks.length === 1 ? checks[0].title : checks.length + " pieces of work"}` : mine.length ? "Checks everything this team makes" : "Asleep. A message wakes it." } };
  });
  const c = m => all.filter(j => mood(j) === m).length, counts = { working: c("work"), checking: c("check"), waiting: c("wait"), ask: c("ask"), stuck: c("stuck"), done: c("done"), files: files.length };
  const last = talk[talk.length - 1], offer = !busy && last && last.who === "atlas" && (last.state === "offer" || last.question) ? last : null, active = counts.working + counts.checking, ready = all.filter(j => mood(j) === "wait" && (j.due || 0) <= now && !T.held(j, jobs));
  const words = [active ? `${active} working` : busy ? "Atlas is working" : "Everyone is asleep", counts.waiting ? `${counts.waiting} waiting` : "", counts.ask ? `${counts.ask} ${counts.ask === 1 ? "needs" : "need"} your answer` : "", counts.stuck ? `${counts.stuck} stuck` : ""].filter(Boolean).join(", ");
  return { teams, counts, words, active, ready, files, need: teams.flatMap(t => t.wins).filter(w => w.mood === "ask" || w.mood === "stuck"),
    atlas: { key: "atlas", title: "Atlas", mood: busy ? "work" : offer ? "ask" : "idle", says: busy || (offer ? (offer.question ? "Has a question for you" : "Has a plan for you to look at") : "Listens to you and wakes who is needed"), offer, last } };
};
M.who = s => new Map([["atlas", s.atlas], ...s.teams.flatMap(t => [[t.lead.key, t.lead], ...t.wins.map(w => [w.key, w])])]);

/* ---------- where everything goes. Pure sums: it depends only on the fleet, how many files there are and the screen ---------- */
const W = 300, HH = 200, G = 30, GY = 58, P = 40, LW = 400, LH = 250;
M.layout = function layout(files, vw, vh) {   // tries many arrangements and keeps the one that shows the whole fleet biggest
  const id = [files, vw, vh].join(); if (M.kept?.id === id) return M.kept; let best = null;
  for (const cols of [3, 4, 5, 6, 7]) for (const max of [1100, 1500, 2300, 2900, 3500, 4300, 5200, 6200, 7400, 9000]) { let L = lay(files, cols, max, 4); for (let i = 0; i < 2; i++) L = lay(files, cols, max, 1 / Math.min((vw - 16) / L.w, vh / L.h)); L.s = Math.min((vw - 16) / L.w, vh / L.h); if (!best || L.s > best.s) best = L; }
  best.id = id; return M.kept = best;
};
function lay(files, cols, max, inv) {
  const box = {}, wires = [], trunk = [], frames = [], stars = [], LAB = Math.min(330, Math.max(70, 34 * inv)), gap = 60;
  const cells = T.FLEET.map(t => { const c = Math.min(cols, t.agents.length), n = Math.ceil(t.agents.length / c); return { t, c, n, w: Math.max(c * (W + G) - G, LW) + P * 2, h: P + LH + n * (HH + GY) + P }; });
  if (files) { const c = Math.min(files, Math.max(4, cols + 2)), n = Math.ceil(files / c); cells.push({ files, c, n, w: Math.max(700, c * 170 - 20 + P * 2), h: P * 2 + n * 130 - 20 }); }
  const rows = []; for (const c of cells) { const r = rows[rows.length - 1]; if (r && r.w + gap + c.w <= max) { r.w += gap + c.w; r.c.push(c); } else rows.push({ w: c.w, c: [c] }); }
  const w = Math.max(...rows.map(r => r.w), 900), cx = w / 2, bend = (x1, y1, x2, y2, m) => { const r = Math.min(22, Math.abs(x2 - x1) / 2, Math.abs(y2 - m)), d = Math.sign(x2 - x1); return r < 1 ? `M${x1} ${y1}V${y2}` : `M${x1} ${y1}V${m}H${x2 - d * r}Q${x2} ${m} ${x2} ${m + r}V${y2}`; };
  box.you = { x: cx - LW / 2 - 250, y: LH / 2 - 90, w: 180, h: 180 }; box.atlas = { x: cx - LW / 2, y: 0, w: LW, h: LH }; wires.push(`M${cx - LW / 2 - 70} ${LH / 2}h70`);
  let y = LH + 40;
  for (const r of rows) { let x = cx - r.w / 2; y += LAB; const tall = Math.max(...r.c.map(c => c.h));
    for (const c of r.c) { const id = c.t ? c.t.id : "files"; frames.push({ id, name: c.t ? c.t.name : "Finished work", x, y, w: c.w, h: c.h, lab: LAB });
      if (c.t) { const m = x + c.w / 2, lead = box["lead:" + id] = { x: m - LW / 2, y: y + P, w: LW, h: LH }, top = y + P + LH; stars.push([lead.x, lead.y]); trunk.push(bend(cx, LH, m, lead.y, y - LAB - 16));
        c.t.agents.forEach((a, i) => { const col = i % c.c, row = Math.floor(i / c.c), inRow = row === c.n - 1 ? c.t.agents.length - row * c.c : c.c, bx = m - (inRow * (W + G) - G) / 2 + col * (W + G), by = top + GY + row * (HH + GY); box["agent:" + a.id] = { x: bx, y: by, w: W, h: HH }; wires.push(bend(m, top, bx + W / 2, by, by - GY / 2)); }); }
      else for (let i = 0; i < c.files; i++) box["file:" + i] = { x: x + P + (i % c.c) * 170, y: y + P + Math.floor(i / c.c) * 130, w: 150, h: 110 };
      x += c.w + gap; } y += tall; }
  return { box, wires, trunk, frames, stars, w, h: y };
}
// The way a message goes: along the lines, through Atlas and the lead.
const up = k => k === "you" ? ["you"] : k === "atlas" ? ["atlas", "you"] : k.startsWith("lead:") ? [k, "atlas", "you"] : [k, "lead:" + T.agent(k.slice(6))?.team, "atlas", "you"];
M.route = function route(from, to, box) {
  const a = up(from), b = up(to), meet = a.find(k => b.includes(k)), keys = [...a.slice(0, a.indexOf(meet) + 1), ...b.slice(0, b.indexOf(meet)).reverse()], c = keys.map(k => box[k]).filter(Boolean).map(r => [r.x + r.w / 2, r.y + r.h / 2]), out = [c[0]];
  for (let i = 1; i < c.length; i++) { const [x1, y1] = c[i - 1], [x2, y2] = c[i], m = y2 > y1 ? y2 - box[keys[i]].h / 2 - GY / 2 : y1 - box[keys[i - 1]].h / 2 - GY / 2; if (Math.abs(x1 - x2) > 1 && Math.abs(y1 - y2) > 1) out.push([x1, m], [x2, m]); out.push([x2, y2]); } return out;
};
// messages that were really sent since we last looked: new lines in a log that go from one to another
M.news = function news(s, talk, seen, now = Date.now()) {
  const out = [], add = (id, at, from, to, text, who) => { if (seen.has(id)) return; seen.add(id); if (now - at < 12e3) out.push({ at, from, to, who, text: clip(text, 40) }); };
  for (const t of s.teams) for (const w of t.wins) { const end = x => x === "you" || x === "atlas" ? x : x === "checker" ? t.lead.key : x.startsWith("agent:") ? x : w.key; for (const j of w.jobs) for (const l of j.log || []) if (l.to && !String(l.who).startsWith("agent:")) add(`${j.id}|${l.at}|${l.who}|${l.to}`, l.at, end(l.who), end(l.to), l.text); }
  for (const m of talk) add("talk|" + m.id, m.at, m.who === "you" ? "you" : "atlas", m.who === "you" ? "atlas" : "you", m.text);
  return out.sort((a, b) => a.at - b.at).slice(-10);
};

/* ---------- drawing ---------- */
const $ = s => document.querySelector(s), inner = (el, html) => { if (el._h !== html) { el._h = html; el.innerHTML = html; return true; } }, text = (el, t) => { if (el.textContent !== t) el.textContent = t; };
const clock = ms => { const n = Math.max(0, Math.floor(ms / 1000)), z = x => String(x).padStart(2, "0"); return n >= 3600 ? `${Math.floor(n / 3600)}:${z(Math.floor(n / 60) % 60)}:${z(n % 60)}` : `${Math.floor(n / 60)}:${z(n % 60)}`; };
const btn = (act, id, words, main) => `<button ${main ? 'class="go" ' : ""}data-do="${act}" data-id="${H(id)}">${H(words)}</button>`;
const line = (who, to, words, cls = "") => `<p class="${who === "You" ? "own" : ""} ${cls}">${who ? `<b>${H(who)}${to ? ` to ${H(to === "You" ? "you" : to)}` : ""}</b> ` : ""}${H(words)}</p>`, dim = t => `<p class="dim">${H(t)}</p>`;
function agentParts(A, w) {
  const a = w.agent, j = w.job, lead = T.squad(a.team).lead, name = x => x === "you" ? "You" : x === "atlas" ? "Atlas" : x === "checker" ? lead : String(x).startsWith("agent:") ? T.agent(x.slice(6))?.name || "A teammate" : a.name, on = w.mood === "work" || w.mood === "check";
  const crew = x => x.file && !x.day && !x.part && !T.needs(x).length ? btn("crew", x.id, "Put the whole crew on it") : "";
  const past = w.jobs.filter(x => x !== j && x.status === "done").slice(-4).map(x => `<p class="dim">Made before: ${H(x.title)}${x.files?.length ? ` (${H(x.files.join(", "))})` : ""}</p>`).join("");
  if (!j) return { body: `<p class="zz">Asleep.<br>A message wakes it.</p>${line("", "", a.role.replace(/^You /, "").replace(/^./, c => c.toUpperCase()), "role")}`, acts: "", ask: `Wake ${a.name}: what do you need?` };
  const log = j.log || [], late = (j.added || []).filter(x => !log.some(l => l.at === x.at)), run = A.runs.get(j.id);
  const body = past + `<p class="job">${H(j.title)}</p>` + line("You", "", j.words || j.title) + (log.length ? "" : j.understood ? line(a.name, "You", j.understood) : "") + log.map(l => line(name(l.who), l.to ? name(l.to) : "", l.text, l.to ? "msg" : "")).join("") + late.map(x => line("You", a.name, x.text, "msg") + (on ? dim("It reads this at its next step.") : "")).join("") + (j.result && w.mood === "done" ? line(a.name, "You", j.result, "msg") : "") + (j.check && w.mood === "done" ? line(lead, "", T.checkWords(j.check)) : "") + (w.mood === "wait" ? dim(w.says) : "") + (on ? `<p class="typing" data-live="${H(j.id)}">${H(run?.live || "")}</p>` : "") + (w.more ? dim(`${w.more} more in line after this.`) : "");
  const acts = (j.files || []).slice(0, 4).map(f => btn("file", f, `Open ${f}`, w.mood === "done" && f === j.files[0])).join("") + (j.ticket ? btn("ticket", j.ticket, "Look over the trade", 1) : "") + (on ? btn("stop", j.id, "Stop this job") : w.mood === "stuck" ? btn("again", j.id, "Keep fixing it", 1) + crew(j) + btn("drop", j.id, "Leave it") : w.mood === "wait" ? (A.looping ? "" : btn("go", "", "Start", 1) + crew(j)) + btn("drop", j.id, "Remove") : "");
  return { body, acts, ask: w.mood === "ask" ? "Type your answer" : on || w.mood === "wait" ? `Tell ${a.name} something about this` : w.mood === "stuck" ? "Say what to do differently" : `Ask ${a.name} for a change, or something new` };
}
const leadParts = w => ({ acts: "", ask: `Tell ${w.title} what the team should do`, body: w.checks.map(j => `<p class="job">Checking: ${H(j.title)}</p>`).join("") + (w.jobs.filter(j => j.status !== "waiting").slice(-14).map(j => `<p><b>${H(T.nameOf(j))}</b> ${H(j.title)}: ${H(j.status === "done" ? T.checkWords(j.check) || "Finished." : j.status === "checking" ? "being checked now." : j.note || WORD[MOOD[j.status]] + ".")}</p>`).join("") || `<p class="zz">Asleep.<br>A message wakes it.</p>` + dim("Runs what the team makes, reads it against your words, and sends it back once if something is wrong.")) });
const atlasParts = (A, s) => ({ acts: "", ask: "Tell Atlas what you need", body: A.talk.slice(-10).map(m => line(m.who === "you" ? "You" : "Atlas", "", m.text, "msg")).join("") + (A.busy ? dim(A.busy) : "") || dim("Tell me what you need. A small ask wakes one agent. A big one wakes a team, all working at the same time.") });
function win(w, html) {   // one window; built once, then only its words change, so typing and scrolling are never interrupted
  let el = M.wins.get(w.key); if (!el) { el = document.createElement("article"); el.dataset.key = w.key; el.innerHTML = `<header><i class="dots" aria-hidden="true"></i><b></b><em></em></header><div class="log"></div><p class="now"></p><footer><div class="acts"></div><form><input autocomplete="off" maxlength="3000"><button class="go">Send</button></form></footer><button class="hit" data-do="zoom"></button>`; el.querySelector(".hit").dataset.id = w.key; $("#world").append(el); M.wins.set(w.key, el); }
  const q = c => el.querySelector(c), on = w.mood === "work" || w.mood === "check", t0 = on && (w.job || w.checks?.[0])?.startedAt, open = M.open === w.key; el.className = `win ${w.mood}${w.agent ? "" : " lead"}${open ? " open" : ""}${M.find && !`${w.title} ${w.job?.title || ""}`.toLowerCase().includes(M.find) ? " dimmed" : ""}`;
  text(q("header b"), w.title); const em = q("em"), word = w.key === "atlas" && on ? "thinking" : w.agent || !on ? WORD[w.mood] : "checking"; if (t0) { em.dataset.since = t0; em.dataset.word = word; text(em, `${word} ${clock(Date.now() - t0)}`); } else { delete em.dataset.since; text(em, word); }
  const log = q(".log"), low = log.scrollHeight - log.scrollTop - log.clientHeight < 60; if (inner(log, html.body) && w.mood !== "sleep" && (low || !log.dataset.up)) { log.scrollTop = 1e6; log.dataset.up = 1; } text(q(".now"), w.says); inner(q(".acts"), html.acts);
  const inp = q("input"); if (inp.placeholder !== html.ask) { inp.placeholder = html.ask; inp.setAttribute("aria-label", html.ask); }
  const hit = q(".hit"); hit.hidden = open; hit.setAttribute("aria-label", `Open ${w.title}, ${word}`); q("footer").inert = !open; log.tabIndex = open ? 0 : -1; return el;
}
const START = [["A game", "Put the whole game studio on this. I want a game that "], ["My business", "Get my business ready to sell. I do "], ["A home project", "Plan this for my home and family: "]];
M.card = (A, s) => {   // what Atlas or the fleet needs from you right now, above the box you type in
  const o = s.atlas.offer, l = s.atlas.last, x = s.need[0];
  if (A.busy) return `<p class="wait" role="status">${H(A.busy)}<i></i><i></i><i></i></p>`;
  if (A.err) return `<p class="bad">${H(A.err.why)}</p><div class="row">${btn("retry", "", "Try again", 1)}</div>`;
  if (o?.question) return `<p>${H(o.text === o.question.text ? "" : o.text)}</p><p><b>${H(o.question.text)}</b></p><div class="row">${(o.question.choices || []).map(c => btn("choose", c, c)).join("")}</div>`;
  if (o) { const js = T.spread(o.jobs); return `<p>${H(o.text)}</p><ul class="crew">${js.map(j => `<li><b>${H(T.nameOf(j))}</b> ${H(j.title)}</li>`).join("")}</ul>${(o.assumed || []).length ? `<p class="dim">Decided for you: ${H(o.assumed.join("; "))}</p>` : ""}<div class="row">${btn("yes", o.id, js.length === 1 ? "Yes, wake them" : `Yes, wake all ${js.length}`, 1)}<a class="btn" href="#home">See what I heard</a></div>`; }
  if (x) return `<p><b>${H(x.title)}</b> ${H(x.says)}</p><div class="row">${btn("zoom", x.key, x.mood === "ask" ? "Answer" : "Have a look", 1)}</div>`;
  if (s.ready.length && !A.looping) return `<p>${A.team.paused ? H(A.team.why || "You paused the fleet.") + " " : ""}${s.ready.length === 1 ? `<b>${H(s.ready[0].title)}</b> is waiting to start.` : `${s.ready.length} jobs are waiting to start.`}</p><div class="row">${btn("go", "", s.ready.length === 1 ? "Start it" : `Start all ${s.ready.length}`, 1)}</div>`;
  if (!s.active && l?.who === "atlas" && Date.now() - l.at < 6e5 && M.shut !== l.id && l.state !== "started") return `<p>${H(l.text)}</p><div class="row">${btn("mapShut", l.id, "Close")}</div>`;
  return s.active ? "" : `<p class="dim">Wake a team</p><div class="row">${START.map(([w, t]) => btn("mapStart", t, w)).join("")}${btn("mapWeek", "", "Plan my first week")}</div>`;
};
M.draw = function draw(A) {
  M.A = A; if (!M.wins) M.setup(); const s = M.s = M.state({ jobs: A.jobs, talk: A.talk, files: A.files ? A.files.list().slice(0, 60) : [], busy: A.busy }), r = M.room(), L = M.L = M.layout(s.files.length, r.w, r.h), who = M.who(s);
  inner($("#mapNow"), `<b class="pill${s.active ? " on" : ""}">${s.active} working</b>${s.need.length ? `<button class="pill need" data-do="zoom" data-id="${s.need[0].key}">${s.need.length} ${s.need.length === 1 ? "needs" : "need"} you</button>` : ""}<button class="pill" data-do="mapFleet">All ${T.SIZE}</button>${s.active || A.looping ? `<button class="pill" data-do="pause">Pause</button>` : ""}`); text($("#mapWords"), s.words);
  for (const [k, w] of who) { M.size(win(w, w.agent ? agentParts(A, w) : k === "atlas" ? atlasParts(A, s) : leadParts(w)), L.box[k], k); }
  for (const k of ["wires", "trunk"]) { const v = $("#" + k); inner(v, L[k].map(d => `<path d="${d}"/>`).join("")); v.style.width = L.w + "px"; v.style.height = L.h + "px"; }
  const place = b => `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`;
  inner($("#glows"), [...who].filter(([, w]) => ["work", "check", "ask", "stuck"].includes(w.mood)).map(([k, w]) => `<i class="${w.mood === "ask" || w.mood === "stuck" ? "warm" : ""}" style="${place(L.box[k])}"></i>`).join(""));
  inner($("#frames"), L.frames.map(f => { const t = s.teams.find(x => x.id === f.id); return `<button class="team" data-do="mapTeam" data-id="${f.id}" style="${place(f)}" aria-label="${H(f.name)}, go closer"><span class="lab"><b>${H(f.name)}</b><small>${t ? `${t.agents.length + 1} agents${t.on ? ` <mark>${t.on} working</mark>` : ""}` : `${s.files.length} files`}</small></span></button>`; }).join("") + s.files.map((f, i) => `<button class="old" data-do="file" data-id="${H(f.name)}" style="${place(L.box["file:" + i])}"><b>${H(f.name)}</b><span>${ago(f.createdAt)}</span></button>`).join(""));
  inner($("#stars"), L.stars.map(([x, y]) => `<svg viewBox="0 0 40 40" style="left:${x - 26}px;top:${y - 26}px"><circle cx="20" cy="20" r="18"/><path d="M20 9l3.300 7.200 7.700.9-5.700 5.300 1.500 7.700L20 26.200l-6.800 3.900 1.500-7.700L9 17.100l7.700-.9z"/></svg>`).join("")); $("#me").style.cssText = place(L.box.you);
  inner($("#mapCard"), M.card(A, s)); $("#mapCard").hidden = !$("#mapCard").innerHTML; $("#mapSend").disabled = !!A.busy; $("#v-floor").classList.toggle("in", !!M.open);
  const shape = L.id + "," + $(".dock").offsetHeight; if (!M.at || (!M.moved && M.shape !== shape)) M.fit(!!M.at); else M.apply(); M.shape = shape;
  const first = !M.seen, news = M.news(s, A.talk, M.seen ||= new Set()); if (!first) news.forEach((m, i) => setTimeout(() => M.fly(m), i * 500)); if ($("#fleet").open) M.roster();
};
// the part of the screen the bars don't cover
M.room = () => { const p = $("#port"), top = p.clientWidth < 700 ? 58 : 66, low = p.clientWidth < 700 ? 74 : 86; return { w: p.clientWidth || innerWidth, h: Math.max(200, (p.clientHeight || innerHeight) - top - low), top }; };
M.big = b => { const p = $("#port"), w = Math.min(900, p.clientWidth - 16), top = p.clientWidth < 700 ? 60 : 72; return { x: b.x + b.w / 2 - w / 2, y: b.y, w, h: Math.min(760, p.clientHeight - top - 12), top }; };
M.size = (el, b, k) => { const o = M.open === k ? M.big(b) : b; el.style.cssText = `left:${o.x}px;top:${o.y}px;width:${o.w}px;height:${o.h}px`; };
M.roster = () => inner($("#fleetList"), M.s.teams.map(t => `<h3>${H(t.name)}</h3><ul>${[t.lead, ...t.wins].map(w => `<li><button data-do="mapGo" data-id="${w.key}"><b>${H(w.title)}</b><span class="${w.mood}">${H(w.mood === "sleep" ? "asleep" : w.job ? `${WORD[w.mood]}: ${w.job.title}` : "checking")}</span></button></li>`).join("")}</ul>`).join(""));
const still = () => matchMedia("(prefers-reduced-motion:reduce)").matches;

/* ---------- moving around ---------- */
const LOW = .05, HIGH = 2;
M.apply = glide => {
  const p = $("#port"), a = M.at, L = M.L, w = $("#world"), pad = Math.min(160, p.clientWidth / 3); a.s = Math.min(HIGH, Math.max(LOW, a.s)); if (!M.open) { a.x = Math.min(p.clientWidth - pad, Math.max(pad - L.w * a.s, a.x)); a.y = Math.min(p.clientHeight - pad, Math.max(pad - L.h * a.s, a.y)); }
  w.classList.toggle("glide", !!glide && !still()); w.style.transform = `translate(${a.x}px,${a.y}px) scale(${a.s})`; const inv = 1 / a.s;
  if (Math.abs(inv / (M.inv || 99) - 1) > .06) { M.inv = inv; p.style.setProperty("--inv", inv.toFixed(3)); p.classList.toggle("far", a.s < .62); p.classList.toggle("tiny", a.s < .17); }   // sizes that follow the zoom change in steps, so a pinch stays smooth
  const z = $("#zoomBy"); if (z && document.activeElement !== z) z.value = Math.round(Math.log(a.s / LOW) / Math.log(HIGH / LOW) * 100); text($("#zoomPct"), Math.round(a.s * 100) + "%");
};
// Everyone on screen at once, above the box you type in and whatever Atlas has to say (up to a third of the screen).
M.fit = glide => { const r = M.room(), L = M.L, p = $("#port"); r.h = Math.max(200, p.clientHeight - r.top - Math.min(p.clientHeight * .34, ($(".dock").offsetHeight || 60) + 20)); const s = Math.min(.9, L.s, r.h / L.h, (r.w - 16) / L.w); M.moved = false; M.at = { s, x: (r.w - L.w * s) / 2, y: r.top + (r.h - L.h * s) / 2 }; M.apply(glide); };
M.zoom = (by, x, y) => { const p = $("#port"), a = M.at; x ??= p.clientWidth / 2; y ??= p.clientHeight / 2; const s = Math.min(HIGH, Math.max(LOW, a.s * by)), k = s / a.s; M.moved = true; M.at = { s, x: x - (x - a.x) * k, y: y - (y - a.y) * k }; };
M.near = id => { const f = M.L.frames.find(f => f.id === id), r = M.room(), s = Math.min(1, (r.w - 20) / f.w, r.h / (f.h + 40)); M.moved = true; M.at = { s, x: (r.w - f.w * s) / 2 - f.x * s, y: r.top + 26 + Math.max(0, (r.h - 26 - f.h * s) / 2) - f.y * s }; M.apply(true); };
M.go = key => { const b = M.L.box[key]; if (!b) return; M.last = M.open ? M.last : { ...M.at, moved: M.moved }; M.open = key; M.moved = true; const o = M.big(b), p = $("#port"); M.at = { s: 1, x: (p.clientWidth - o.w) / 2 - o.x, y: o.top - o.y }; M.draw(M.A); M.apply(true); const el = M.wins.get(key), log = el.querySelector(".log"); if (!el.classList.contains("sleep")) log.scrollTop = 1e6; (matchMedia("(pointer:fine)").matches ? el.querySelector("input") : log).focus({ preventScroll: true }); };
M.back = () => { if (!M.open) return; const k = M.open; M.open = ""; document.activeElement?.blur?.(); if (M.last) { M.at = { s: M.last.s, x: M.last.x, y: M.last.y }; M.moved = M.last.moved; } M.draw(M.A); M.apply(true); M.wins.get(k)?.querySelector(".hit").focus({ preventScroll: true }); };
M.leave = () => { clearInterval(M.tick); M.tick = 0; };
// A message on its way along the lines, with the line lit behind it and a ring where it lands. With less motion it just shows where it arrives.
M.fly = m => {
  const L = M.L, a = L?.box[m.from], b = L?.box[m.to]; if (!a || !b || a === b || $("#v-floor").hidden || document.hidden) return; M.ticker(m); if (M.open) return;
  const pts = M.route(m.from, m.to, L.box), seg = pts.slice(1).map((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1])), len = seg.reduce((x, y) => x + y, 0) || 1, pt = t => { let d = t * len, i = 0; while (i < seg.length - 1 && d > seg[i]) d -= seg[i++]; const k = Math.min(1, d / (seg[i] || 1)); return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k]; };
  const pill = document.createElement("div"); pill.className = "fly"; pill.setAttribute("aria-hidden", "true"); pill.textContent = clip(m.text, $("#port").clientWidth < 700 ? 20 : 34); $("#world").append(pill); const at = (t, o = 1) => { const [x, y] = pt(t); return { transform: `translate(${x}px,${y}px) translate(-50%,-50%)`, opacity: o }; };
  if (still()) { Object.assign(pill.style, at(1)); return setTimeout(() => pill.remove(), 2600); }
  const lit = document.createElementNS("http://www.w3.org/2000/svg", "path"); lit.setAttribute("d", "M" + pts.map(q => q.join(" ")).join("L")); lit.setAttribute("class", "lit"); lit.style.strokeDasharray = `${len * .3} ${len}`; $("#sparks").append(lit); const time = Math.min(2600, 1100 + len * .35), ease = "cubic-bezier(.45,.05,.3,1)";
  lit.animate([{ strokeDashoffset: len * .3 }, { strokeDashoffset: -len }], { duration: time, easing: ease }).finished.then(() => lit.remove(), () => lit.remove());
  pill.animate([...Array.from({ length: 41 }, (_, i) => at(i / 40, i ? 1 : 0)), ...Array(12).fill(at(1)), at(1, 0)], { duration: time * 1.35, easing: ease }).finished.then(() => pill.remove(), () => pill.remove());
  setTimeout(() => { const ring = document.createElement("i"), [x, y] = pt(1); ring.className = "ring"; ring.style.cssText = `left:${x}px;top:${y}px`; $("#world").append(ring); ring.animate([{ transform: "translate(-50%,-50%) scale(.2)", opacity: 1 }, { transform: "translate(-50%,-50%) scale(1)", opacity: 0 }], { duration: 900, easing: "ease-out" }).finished.then(() => ring.remove(), () => ring.remove()); }, time * .9);
};
M.ticker = m => { const n = k => k === "you" ? "You" : M.who(M.s).get(k)?.title || ""; inner($("#mapTick"), `<b>${H(n(m.from))}</b> to <b>${H(n(m.to))}</b> ${H(m.text)}`); $("#mapTick").hidden = false; clearTimeout(M.tt); M.tt = setTimeout(() => $("#mapTick").hidden = true, 9000); };
M.setup = () => {
  M.wins = new Map(); const p = $("#port"), pts = new Map(); let drag = null, pinch = 0;
  const rel = e => { const r = p.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, loose = e => !e.target.closest(".win.open, .bar, .dock");
  p.addEventListener("pointerdown", e => { if (!loose(e) || e.button || M.open) return; pts.set(e.pointerId, rel(e)); if (pts.size === 1) drag = { x: e.clientX, y: e.clientY, ax: M.at.x, ay: M.at.y, far: false }; else { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); drag = null; } });
  p.addEventListener("pointermove", e => { if (!pts.has(e.pointerId)) return; const was = pts.get(e.pointerId); pts.set(e.pointerId, rel(e));
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), now = rel(e); M.at.x += (now[0] - was[0]) / 2; M.at.y += (now[1] - was[1]) / 2; if (pinch) M.zoom(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = d; M.swallow = true; M.apply(); return; }
    if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (!drag.far && Math.hypot(dx, dy) < 8) return; if (!drag.far) { drag.far = true; p.setPointerCapture(e.pointerId); } M.swallow = true; M.moved = true; M.at.x = drag.ax + dx; M.at.y = drag.ay + dy; M.apply(); });
  const end = e => { pts.delete(e.pointerId); pinch = 0; const [left] = pts.values(); drag = left ? { x: 0, y: 0, ax: M.at.x, ay: M.at.y, far: true } : null; if (left) { const r = p.getBoundingClientRect(); drag.x = left[0] + r.left; drag.y = left[1] + r.top; } else setTimeout(() => M.swallow = false, 0); }; p.addEventListener("pointerup", end); p.addEventListener("pointercancel", end);
  p.addEventListener("click", e => { if (M.swallow) { e.stopPropagation(); e.preventDefault(); } else if (M.open && loose(e)) { e.stopPropagation(); M.back(); } }, true);
  p.addEventListener("wheel", e => { if (!loose(e) && !e.ctrlKey || M.open) return; e.preventDefault(); const [x, y] = rel(e); if (e.ctrlKey || e.metaKey || (e.deltaMode || (!e.deltaX && Math.abs(e.deltaY) >= 100))) M.zoom(Math.exp(-e.deltaY * (e.ctrlKey && Math.abs(e.deltaY) < 50 ? .01 : e.deltaMode ? .05 : .0016)), x, y); else { M.at.x -= e.deltaX; M.at.y -= e.deltaY; M.moved = true; } M.apply(); }, { passive: false });
  p.addEventListener("keydown", e => { if (e.key === "Escape") return M.back(); if (/INPUT|TEXTAREA/.test(e.target.tagName) || M.open) return; const d = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }[e.key]; if (d) { e.preventDefault(); M.at.x += d[0]; M.at.y += d[1]; M.moved = true; M.apply(); } else if (e.key === "+" || e.key === "=") { M.zoom(1.3); M.apply(true); } else if (e.key === "-") { M.zoom(1 / 1.3); M.apply(true); } else if (e.key === "f") M.fit(true); });
  p.addEventListener("focusin", e => { p.scrollTop = p.scrollLeft = 0; const k = e.target.closest(".win:not(.open)")?.dataset.key; if (!k || M.open || !e.target.matches(":focus-visible")) return; const b = M.L.box[k], a = M.at, r = M.room(), x = b.x * a.s + a.x, y = b.y * a.s + a.y; if (x < 0 || y < r.top || x + b.w * a.s > r.w || y + b.h * a.s > r.top + r.h) { a.x = r.w / 2 - (b.x + b.w / 2) * a.s; a.y = r.top + r.h / 2 - (b.y + b.h / 2) * a.s; M.moved = true; M.apply(true); } });
  p.addEventListener("submit", e => { e.preventDefault(); if (e.target.id === "seek") return M.seek(); const inp = e.target.querySelector("input,textarea"), t = inp.value.trim(); if (!t) return; inp.value = ""; Promise.resolve(M.say(e.target.closest(".win")?.dataset.key || "atlas", t)).catch(x => { inp.value = t; M.A.fail(x); }); });
  $("#mapSay").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(pointer:fine)").matches) { e.preventDefault(); $("#mapTalk").requestSubmit(); } });
  $("#zoomBy").addEventListener("input", e => { M.zoom(LOW * Math.pow(HIGH / LOW, e.target.value / 100) / M.at.s); M.apply(); }); $("#seekFor").addEventListener("input", e => { M.find = e.target.value.trim().toLowerCase(); M.draw(M.A); });
  addEventListener("resize", () => { if ($("#v-floor").hidden) return; if (M.open) return M.go(M.open); if (/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return; M.at = null; M.draw(M.A); });
};
M.seek = () => { const q = $("#seekFor"), f = M.find, w = f && [...M.who(M.s).values()].find(w => `${w.title} ${w.job?.title || ""}`.toLowerCase().includes(f)); M.find = ""; q.value = ""; if (w) M.go(w.key); else { M.draw(M.A); if (f) M.A.toast("Nobody by that name."); } };
// What you type goes to the one you typed it to: at once if it is working, as the answer if it asked, and it wakes an agent that sleeps.
M.say = async (key, t) => {
  const A = M.A, w = M.who(M.s).get(key), j = w?.job; if (!w?.agent) { if (A.busy) throw new Error("Atlas is still on the last one. Send it in a moment."); if (w?.team) { M.back(); return A.send(`For the ${T.squad(w.team).name} team: ${t}`); } return A.send(t); }
  if (!j || j.status === "done") return A.wake(w.agent.id, t);
  if (j.status === "asking") { await A.db.doc("jobs/" + j.id).update({ answer: t, status: "waiting", note: "" }); return A.go(); }
  await A.tell(j.id, t); if (j.status === "stuck") { await A.db.doc("jobs/" + j.id).update({ status: "waiting", problem: "", due: 0 }); return A.go(); }
};
M.enter = () => { M.leave(); M.tick = setInterval(() => { for (const el of document.querySelectorAll("#world [data-since]")) text(el, `${el.dataset.word} ${clock(Date.now() - el.dataset.since)}`); }, 1000); };
M.DO = { zoom: k => { if (M.at.s < .2 && !M.open && k !== "atlas") { const w = M.who(M.s).get(k); if (w && !M.s.need.includes(w)) return M.near(w.team); } M.go(k); }, mapGo: k => { $("#fleet").close(); M.go(k); }, mapTeam: id => M.near(id), mapBack: () => M.back(), mapFit: () => { M.open = ""; M.draw(M.A); M.fit(true); }, mapFleet: () => { M.roster(); $("#fleet").showModal(); }, mapWeek: () => { location.hash = "home"; M.A.do.week(); }, mapShut: id => { M.shut = id; M.draw(M.A); }, mapStart: t => { const b = $("#mapSay"); b.value = t; b.focus(); } };
