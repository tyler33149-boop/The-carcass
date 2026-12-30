// 52-map.js: mission control. A dark map you can move around and zoom: you, Atlas, Checker, and one box per request with a live
// window for every agent on it. A window glows only while its agent is really working, a message flies only when one was really
// sent (both come from the jobs and their logs), and finished work stays on the map. Files from before are shown as files.
const CX = window.CX = window.CX || {};
const K = CX.core, T = CX.team, { H, clip, ago } = K, M = CX.map = { open: "", at: null, moved: false, seen: null, find: "" };
M.MOST = 120;
const MOOD = { working: "work", checking: "check", asking: "ask", stuck: "stuck", waiting: "wait", done: "done" };
const WORD = { work: "Working", check: "Being checked", ask: "Needs your answer", stuck: "Stuck", wait: "Waiting", done: "Finished", idle: "Free" };

/* ---------- what is on the map, from the same jobs the rest of the page uses ---------- */
M.state = function state({ jobs = [], talk = [], files = [], busy = "", team = {}, now = Date.now() }) {
  const all = T.sort(jobs).filter(j => MOOD[j.status]), groups = new Map(), of = j => j.from || (j.day ? "week" : j.id);
  for (const j of all) { const k = of(j); if (!groups.has(k)) groups.set(k, { id: k, name: j.team || (j.day ? "Your first week" : j.title), jobs: [], last: 0 }); const g = groups.get(k); g.jobs.push(j); g.last = Math.max(g.last, j.finishedAt || 0, j.beatAt || 0, j.createdAt || 0); }
  const live = g => g.jobs.some(j => j.status !== "done"), sorted = [...groups.values()].sort((a, b) => live(b) - live(a) || b.last - a.last); let room = M.MOST;
  const teams = sorted.map(g => { const n = {}, wins = g.jobs.map(j => { const lost = T.dropped([j], now).length, who = T.CREW[j.who] ? j.who : "builder", mood = lost ? "wait" : MOOD[j.status]; n[who] = (n[who] || 0) + 1; const held = mood === "wait" && T.held(j, jobs);
    return { key: "job:" + j.id, who, n: n[who], mood, job: j, title: j.title, says: mood === "work" || mood === "check" ? j.note || "Working on it" : mood === "ask" ? j.question || "Needs your answer" : mood === "stuck" ? j.problem || "Got stuck" : mood === "done" ? (j.files || []).join(", ") || "Finished" : held ? `Waiting for ${held.title}` : (j.due || 0) > now ? `Opens ${new Date(j.due).toLocaleDateString([], { weekday: "long" })}` : lost ? "Its page was closed. Ready to carry on." : "Waiting for a free place" }; }).slice(0, room); for (const w of wins) w.label = T.CREW[w.who].name + (n[w.who] > 1 ? " " + w.n : ""); room -= wins.length; return { id: g.id, name: g.name, wins, more: g.jobs.length - wins.length }; }).filter(t => t.wins.length);
  const ours = new Set(all.flatMap(j => j.files || []).map(x => String(x).toLowerCase())), before = files.filter(f => !ours.has(f.name.toLowerCase())), wins = teams.flatMap(t => t.wins), c = m => wins.filter(w => w.mood === m).length;
  const counts = { working: c("work"), checking: c("check"), waiting: all.filter(j => j.status === "waiting" || T.dropped([j], now).length).length, ask: c("ask"), stuck: c("stuck"), done: all.filter(j => j.status === "done").length, files: files.length };
  const last = talk[talk.length - 1], offer = !busy && last && last.who === "atlas" && (last.state === "offer" || last.question) ? last : null, active = counts.working + counts.checking, ready = all.filter(j => (j.status === "waiting" || T.dropped([j], now).length) && (j.due || 0) <= now && !T.held(j, jobs)).length;
  const words = [active ? `${active} ${active === 1 ? "agent" : "agents"} working` : busy ? "Atlas is working" : "Nobody is working", counts.waiting ? `${counts.waiting} waiting` : "", counts.ask ? `${counts.ask} ${counts.ask === 1 ? "needs" : "need"} your answer` : "", counts.stuck ? `${counts.stuck} stuck` : "", counts.done ? `${counts.done} finished` : ""].filter(Boolean).join(", ");
  return { teams, counts, words, ready, active, before: before.slice(0, 80), beforeMore: Math.max(0, before.length - 80), checks: wins.filter(w => w.mood === "check"),
    atlas: { mood: busy ? "work" : offer ? "ask" : "idle", says: busy || (offer ? (offer.question ? "Has a question for you" : "Has a plan for you to look at") : "Tell me what you need"), offer }, checker: { mood: counts.checking ? "work" : "idle", says: counts.checking ? `Checking ${counts.checking === 1 ? wins.find(w => w.mood === "check").title : counts.checking + " jobs"}` : "Everything finished comes through here" } };
};

/* ---------- where everything goes. Pure sums: the same state always gives the same map ---------- */
M.layout = function layout(s, vw = 1280, vh = 760) {   // tries a few arrangements and keeps the one that shows everything biggest
  let best = null; for (const k of vw < 700 ? [1] : [1, 1.4, 1.9, 2.6, 3.5]) for (const c of vw < 700 ? [1] : [1.2, 2.4, 4]) { const L = lay(s, vw, k, c); L.s = Math.min((vw - 48) / L.w, (vh - 124) / L.h); if (!best || L.s > best.s + .002) best = L; } return best;
};
function lay(s, vw, wider, flat) {
  const thin = vw < 700, W = thin ? vw - 44 : 640, HH = thin ? 214 : 400, G = thin ? 14 : 56, P = thin ? 10 : 56, TOP = thin ? 52 : 120, CW = thin ? (W - G) / 2 : 300, CH = thin ? 74 : 132, box = {}, wires = [], trunk = [], frames = [];
  const put = (k, x, y, w, h) => (box[k] = { x, y, w, h }), mid = b => b.x + b.w / 2, down = (a, b, to = wires) => { const x1 = mid(a), y1 = a.y + a.h, x2 = mid(b), y2 = b.y, m = (y1 + y2) / 2, r = Math.min(26, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2), d = Math.sign(x2 - x1); to.push(r < 1 ? `M${x1} ${y1}V${y2}` : `M${x1} ${y1}V${m - r}Q${x1} ${m} ${x1 + d * r} ${m}H${x2 - d * r}Q${x2} ${m} ${x2} ${m + r}V${y2}`); };
  const cells = [...s.teams.map(t => ({ id: "team:" + t.id, name: t.name, more: t.more, keys: t.wins.map(w => w.key), w: W, h: HH })), ...(s.before.length ? [{ id: "before", name: "Made earlier", more: s.beforeMore, keys: s.before.map(f => "file:" + f.name), w: CW, h: CH }] : [])];
  for (const c of cells) { const n = c.keys.length, small = c.id === "before"; c.cols = thin ? (small ? 2 : 1) : small ? Math.min(12, Math.max(3, Math.ceil(Math.sqrt(n * flat * .7)))) : Math.min(8, n < 4 ? n : Math.ceil(Math.sqrt(n * flat))); c.rows = Math.ceil(n / c.cols); c.bw = c.cols * (c.w + G) - G + P * 2; c.bh = c.rows * (c.h + G) - G + P + TOP; }
  // rows of boxes
  const max = thin ? W + P * 2 : Math.max(2300 * wider, ...cells.map(c => c.bw)), rows = []; for (const c of cells) { const r = rows[rows.length - 1]; if (r && r.w + 90 + c.bw <= max) { r.w += 90 + c.bw; r.c.push(c); } else rows.push({ w: c.bw, c: [c] }); }
  const wide = Math.max(thin ? W : 1500, ...rows.map(r => r.w)), cx = wide / 2, me = thin ? 56 : 150; put("you", cx - me / 2, 0, me, me);
  let y = me + (thin ? 30 : 90);
  if (thin) { put("atlas", cx - W / 2, y, W, HH); y += HH + G; put("checker", cx - W / 2, y, W, 132); y += 132 + 40; } else { put("atlas", cx - W / 2, y, W, HH); put("checker", cx + W / 2 + 90, y + 60, W * .72, HH - 120); wires.push(`M${cx + W / 2} ${y + HH / 2}h90`); y += HH + 150; }
  down(box.you, box.atlas);
  for (const r of rows) { let x = cx - r.w / 2; const tall = Math.max(...r.c.map(c => c.bh)); for (const c of r.c) { const f = { id: c.id, name: c.name, more: c.more, x, y, w: c.bw, h: c.bh, head: TOP }; frames.push(f); if (!thin && c.id !== "before") down(box.atlas, f, trunk);
    c.keys.forEach((k, i) => { const col = i % c.cols, row = Math.floor(i / c.cols), left = row === c.rows - 1 ? (c.cols - (c.keys.length - row * c.cols)) * (c.w + G) / 2 : 0; put(k, x + P + (c.id === "before" ? 0 : left) + col * (c.w + G), y + TOP + row * (c.h + G), c.w, c.h); if (!thin && c.id !== "before") down({ x: x + c.bw / 2, y: y + TOP * .62, w: 0, h: 0 }, box[k]); }); x += c.bw + 90; } y += tall + (thin ? 26 : 130); }
  return { box, wires, trunk, frames, w: wide, h: y - (rows.length ? (thin ? 26 : 130) : 0), thin };
}
// messages that were really sent since we last looked: new lines in a log that go from one to another
M.news = function news(s, talk, seen, now = Date.now()) {
  const out = [], add = (id, at, from, to, text) => { if (seen.has(id)) return; seen.add(id); if (now - at < 12e3) out.push({ at, from, to, text: clip(text, 34) }); };
  for (const t of s.teams) for (const w of t.wins) { const end = x => x === "you" || x === "atlas" || x === "checker" ? x : w.key; for (const l of w.job.log || []) if (l.to) add(`${w.job.id}|${l.at}|${l.who}|${l.to}`, l.at, end(l.who), end(l.to), l.text); }
  for (const m of talk) add("talk|" + m.id, m.at, m.who === "you" ? "you" : "atlas", m.who === "you" ? "atlas" : "you", m.text);
  return out.sort((a, b) => a.at - b.at).slice(-8);
};

/* ---------- drawing ---------- */
const COAT = { atlas: "#f0c75e", builder: "#f39a4a", researcher: "#8ec5d2", trader: "#9ccf9f", checker: "#e9f1ee" };
const head = who => `<svg class="head" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 8V3" stroke="${COAT[who]}" stroke-width="3"/><rect x="4" y="8" width="32" height="28" rx="9" fill="${COAT[who]}"/><rect x="9" y="15" width="22" height="13" rx="6" fill="#0b1222"/><circle class="eye" cx="15.500" cy="21.500" r="2.600"/><circle class="eye" cx="24.500" cy="21.500" r="2.600"/></svg>`;
const NAME = x => x === "you" ? "You" : T.CREW[x]?.name || "", line = (who, to, text, cls = "") => `<p class="${who === "you" ? "own" : ""} ${cls}">${who ? `<b>${NAME(who)}${to ? ` to ${to === "you" ? "you" : NAME(to)}` : ""}</b> ` : ""}${H(text)}</p>`;
const clock = ms => { const n = Math.max(0, Math.floor(ms / 1000)); return n >= 3600 ? `${Math.floor(n / 3600)}:${String(Math.floor(n / 60) % 60).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}` : `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`; };
const btn = (act, id, words, main) => `<button ${main ? 'class="go" ' : ""}data-do="${act}" data-id="${H(id)}">${H(words)}</button>`;
function jobParts(A, w) {
  const j = w.job, log = j.log || [], late = (j.added || []).filter(x => !log.some(l => l.at === x.at)), run = A.runs.get(j.id), on = w.mood === "work" || w.mood === "check";
  const body = line("you", "", j.words || j.title) + (log.length ? "" : j.understood ? line(w.who, "you", j.understood) : "") + log.map(l => line(l.who, l.to, l.text, l.to ? "msg" : "")).join("") + late.map(x => line("you", w.who, x.text, "msg") + (on ? `<p class="dim">It reads this at its next step.</p>` : "")).join("") + (j.result && w.mood === "done" ? line(w.who, "you", j.result, "msg") : "") + (on ? `<p class="typing" data-live="${H(j.id)}">${H(run?.live || "")}</p>` : "");
  const acts = on ? btn("stop", j.id, "Stop this job") : w.mood === "stuck" ? btn("again", j.id, "Try again", 1) + btn("drop", j.id, "Leave it") : w.mood === "wait" ? btn("drop", j.id, "Remove") : "";
  return { body, acts: (j.files || []).slice(0, 4).map(f => btn("file", f, `Open ${f}`, w.mood === "done" && f === j.files[0])).join("") + (j.ticket ? btn("ticket", j.ticket, "Look over the trade", 1) : "") + acts, ask: w.mood === "ask" ? "Type your answer" : on || w.mood === "wait" ? `Tell ${w.label} something about this` : w.mood === "stuck" ? `Tell ${w.label} what to do differently` : "Ask for a change" };
}
function atlasParts(A, s) {
  const o = s.atlas.offer, body = A.talk.slice(-10).map(m => line(m.who, "", m.text, "msg")).join("") + (o ? (o.jobs || []).map((j, i) => `<p class="plan"><b>${i + 1}. ${NAME(T.who(j.who))}</b> ${H(j.title)}</p>`).join("") + (o.question ? line("atlas", "you", o.question.text, "msg") : "") : "") + (A.busy ? `<p class="dim">${H(A.busy)}</p>` : "") + (A.err ? `<p class="bad">${H(A.err.why)}</p>` : "") || `<p class="dim">Tell me what you need. A small ask gets one agent. A big one gets a team, all working at the same time.</p>`;
  return { body, acts: A.err ? btn("retry", "", "Try again", 1) : o?.question ? (o.question.choices || []).map(c => btn("choose", c, c)).join("") : o ? btn("yes", o.id, `Yes, start ${o.jobs.length === 1 ? "it" : `all ${o.jobs.length}`}`, 1) + `<a class="btn" href="#home">Read the whole plan</a>` : "", ask: "Tell Atlas what you need" };
}
const $ = s => document.querySelector(s), inner = (el, html) => { if (el._h !== html) { el._h = html; el.innerHTML = html; return true; } }, text = (el, t) => { if (el.textContent !== t) el.textContent = t; };
function win(w, html) {   // one window; built once, then only its words change, so typing and scrolling are never interrupted
  let el = M.wins.get(w.key); if (!el) { el = document.createElement("article"); el.dataset.key = w.key; el.innerHTML = `<header>${head(w.who)}<div><b></b><span></span></div><em></em></header><div class="log"></div><p class="now"></p><footer><div class="acts"></div>${html.ask ? `<form><input autocomplete="off" maxlength="1500"><button class="go">Send</button></form>` : ""}</footer><button class="hit" data-do="zoom"></button>`; el.querySelector(".hit").dataset.id = w.key; $("#world").append(el); M.wins.set(w.key, el); }
  const q = c => el.querySelector(c), on = w.mood === "work" || w.mood === "check", t0 = w.job?.startedAt; el.className = `win ${w.mood === "idle" ? "free" : w.mood}${M.open === w.key ? " open" : ""}${M.find && !`${w.title} ${w.label} ${w.says}`.toLowerCase().includes(M.find) ? " dimmed" : ""}`;
  text(q("header b"), w.title); text(q("header span"), w.label); const em = q("em"); if (on && t0) { em.dataset.since = t0; em.dataset.word = WORD[w.mood].toLowerCase(); text(em, `${em.dataset.word} ${clock(Date.now() - t0)}`); } else { delete em.dataset.since; text(em, WORD[w.mood]); }
  const log = q(".log"), low = log.scrollHeight - log.scrollTop - log.clientHeight < 60; if (inner(log, html.body) && (low || !log.dataset.up)) { log.scrollTop = 1e6; log.dataset.up = 1; } text(q(".now"), w.says); inner(q(".acts"), html.acts); q("footer").hidden = !html.acts && !html.ask; const inp = q("input"); if (inp && inp.placeholder !== html.ask) { inp.placeholder = html.ask; inp.setAttribute("aria-label", html.ask); }
  const hit = q(".hit"), open = M.open === w.key; hit.hidden = open; hit.setAttribute("aria-label", `Open ${w.title}, ${w.label}, ${WORD[w.mood]}`); q("footer").inert = !open; log.tabIndex = open ? 0 : -1; return el;
}
M.draw = function draw(A) {
  const sec = $("#v-floor"), factory = A.floorView === "factory"; sec.classList.toggle("map", !factory); $("#mission").hidden = factory; $("#factory").hidden = !factory; if (factory) return CX.floor.draw(A);
  M.A = A; if (!M.wins) M.setup(); const s = M.s = M.state({ jobs: A.jobs, talk: A.talk, files: A.files ? A.files.list() : [], busy: A.busy, team: A.team }), port = $("#port"), L = M.L = M.layout(s, port.clientWidth || innerWidth, port.clientHeight || innerHeight);
  text($("#mapWords"), s.words); $("#mapWhy").textContent = A.team.paused && s.ready && !A.looping ? A.team.why || "You paused the team." : ""; inner($("#mapActs"), s.active ? `<button data-do="pause">Pause the team</button>` : s.ready && !A.busy ? `<button class="go" data-do="go">${A.team.paused ? "Carry on" : `Start ${s.ready === 1 ? "it" : `all ${s.ready}`}`}</button>` : "");
  const all = [{ key: "atlas", who: "atlas", title: "Atlas", label: "Listens and hands out the work", ...s.atlas }, { key: "checker", who: "checker", title: "Checker", label: "Every job passes here before you get it", ...s.checker }, ...s.teams.flatMap(t => t.wins)], keep = new Set(all.map(w => w.key)); if (M.open && !keep.has(M.open)) M.open = "";
  for (const w of all) { const p = w.key === "atlas" ? atlasParts(A, s) : w.key === "checker" ? { acts: "", ask: "", body: s.teams.flatMap(t => t.wins).filter(x => x.job.check || x.mood === "check").sort((a, b) => (a.job.finishedAt || 9e15) - (b.job.finishedAt || 9e15)).slice(-12).map(x => `<p><b>${H(x.title)}</b> ${H(x.mood === "check" ? x.says : T.checkWords(x.job.check))}</p>`).join("") || `<p class="dim">I run each page and read each file against what you asked for. What isn't right goes back once to be fixed.</p>` } : jobParts(A, w), el = win(w, p), b = L.box[w.key]; M.size(el, b, w.key); }
  for (const [k, el] of M.wins) if (!keep.has(k)) { el.remove(); M.wins.delete(k); }
  for (const k of ["wires", "trunk"]) { const v = $("#" + k); inner(v, L[k].map(d => `<path d="${d}"/>`).join("")); v.setAttribute("viewBox", `0 0 ${L.w} ${L.h}`); v.style.width = L.w + "px"; v.style.height = L.h + "px"; }
  inner($("#frames"), L.frames.map(f => `<div class="team" style="left:${f.x}px;top:${f.y}px;width:${f.w}px;height:${f.h}px;--head:${f.head}px"><h2>${H(clip(f.name, 60))}</h2>${f.more ? `<p>${f.more} more in Work</p>` : ""}</div>`).join("") + s.before.map(f => { const b = L.box["file:" + f.name]; return `<button class="old" data-do="file" data-id="${H(f.name)}" style="left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px"><b>${H(f.name)}</b><span>${H(f.agent || "")}, ${ago(f.createdAt)}</span></button>`; }).join(""));
  const y = L.box.you, me = $("#me"); me.style.cssText = `left:${y.x}px;top:${y.y}px;width:${y.w}px;height:${y.h}px`; $("#mapBack").hidden = !M.open; $("#zooms").hidden = !!M.open;
  if (!M.at || (!M.moved && M.shape !== `${L.w}|${L.h}`)) M.fit(!!M.at); else M.apply(); M.shape = `${L.w}|${L.h}`;
  const first = !M.seen, news = M.news(s, A.talk, M.seen ||= new Set()); if (!first) news.forEach((m, i) => setTimeout(() => M.fly(m), i * 450));
};
M.size = (el, b, k) => { const h = M.open === k ? M.openH(b) : b.h; el.style.cssText = `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${h}px`; };
const still = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
M.openS = b => { const p = $("#port"); return Math.min(M.L.thin ? 1 : 1.3, (p.clientWidth - 24) / b.w); };
M.openH = b => Math.max(b.h * .8, ($("#port").clientHeight - (M.L.thin ? 128 : 150)) / M.openS(b));

/* ---------- moving around ---------- */
M.apply = glide => {
  const p = $("#port"), a = M.at, L = M.L, w = $("#world"), pad = 120; a.s = Math.min(2, Math.max(.06, a.s)); a.x = Math.min(p.clientWidth - pad, Math.max(pad - L.w * a.s, a.x)); a.y = Math.min(p.clientHeight - pad, Math.max(pad - L.h * a.s, a.y));
  w.classList.toggle("glide", !!glide && !still()); w.style.transform = `translate(${a.x}px,${a.y}px) scale(${a.s})`; p.style.setProperty("--inv", 1 / a.s); p.classList.toggle("far", a.s < .62); p.classList.toggle("tiny", a.s < .13);
};
M.fit = glide => { const p = $("#port"), L = M.L, top = L.thin ? 116 : 84; M.moved = false; const s = L.thin ? 1 : Math.min(.8, (p.clientWidth - 48) / L.w, (p.clientHeight - top - 40) / L.h); M.at = { s, x: (p.clientWidth - L.w * s) / 2, y: L.thin ? top : Math.max(top, (p.clientHeight + top - 40 - L.h * s) / 2) }; M.apply(glide); };
M.zoom = (by, x, y) => { const p = $("#port"), a = M.at; x ??= p.clientWidth / 2; y ??= p.clientHeight / 2; const s = Math.min(2, Math.max(.06, a.s * by)), k = s / a.s; M.moved = true; M.at = { s, x: x - (x - a.x) * k, y: y - (y - a.y) * k }; };
M.go = key => { const b = M.L.box[key]; if (!b) return; M.last = M.open ? M.last : { ...M.at, moved: M.moved }; M.open = key; M.moved = true; const p = $("#port"), s = M.openS(b), h = M.openH(b); M.at = { s, x: (p.clientWidth - b.w * s) / 2 - b.x * s, y: (M.L.thin ? 112 : 78) + 0 * h - b.y * s }; M.draw(M.A); M.apply(true); const el = M.wins.get(key); el.querySelector(".log").scrollTop = 1e6; (matchMedia("(pointer:fine)").matches && el.querySelector("input") || el.querySelector(".log")).focus({ preventScroll: true }); };
M.back = () => { if (!M.open) return; const k = M.open; M.open = ""; if (M.last) { M.at = { s: M.last.s, x: M.last.x, y: M.last.y }; M.moved = M.last.moved; } M.draw(M.A); M.apply(true); M.wins.get(k)?.querySelector(".hit").focus({ preventScroll: true }); };
M.leave = () => { clearInterval(M.tick); M.tick = 0; };
// A message on its way, along a curve from one to the other. With less motion it just shows for a moment where it arrives.
M.fly = m => {
  const L = M.L, a = L?.box[m.from], b = L?.box[m.to]; if (!a || !b || a === b || $("#v-floor").hidden || document.hidden || M.A.floorView === "factory") return;
  const c = r => [r.x + r.w / 2, r.y + Math.min(r.h / 2, 200)], [x1, y1] = c(a), [x2, y2] = c(b), bend = Math.max(80, Math.abs(y2 - y1) * .5), pt = t => { const u = 1 - t, f = (p0, p1, p2, p3) => u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3; return [f(x1, x1, x2, x2), f(y1, y1 + (y2 > y1 ? bend : -bend), y2 + (y2 > y1 ? -bend : bend), y2)]; };
  const el = document.createElement("div"); el.className = "fly"; el.setAttribute("aria-hidden", "true"); el.textContent = m.text; $("#world").append(el);
  const at = (t, o = 1) => { const [x, y] = pt(t); return { transform: `translate(${x}px,${y}px) translate(-50%,-50%)`, opacity: o }; }, done = () => { el.remove(); const w = M.wins.get(m.to); if (w && !still()) w.animate([{ outline: "0 solid #b7c8ff" }, { outline: "14px solid #b7c8ff00" }], { duration: 700 }); };
  if (still()) { Object.assign(el.style, at(1)); return setTimeout(() => el.remove(), 2600); }
  const steps = Array.from({ length: 25 }, (_, i) => at(i / 24, i === 0 ? 0 : 1)); el.animate([...steps, ...Array(8).fill(at(1)), at(1, 0)], { duration: 2400, easing: "cubic-bezier(.45,.05,.3,1)" }).finished.then(done, done);
};
M.setup = () => {
  M.wins = new Map(); const p = $("#port"), pts = new Map(); let drag = null, pinch = 0;
  const rel = e => { const r = p.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const loose = e => !e.target.closest(".win.open, .bar, .zooms");
  p.addEventListener("pointerdown", e => { if (!loose(e) || e.button) return; pts.set(e.pointerId, rel(e)); if (pts.size === 1) drag = { x: e.clientX, y: e.clientY, ax: M.at.x, ay: M.at.y, far: false }; else { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); drag = null; } });
  p.addEventListener("pointermove", e => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, rel(e));
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) M.zoom(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = d; M.swallow = true; M.apply(); return; }
    if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (!drag.far && Math.hypot(dx, dy) < 6) return; if (!drag.far) { drag.far = true; p.setPointerCapture(e.pointerId); } M.swallow = true; M.moved = true; M.at.x = drag.ax + dx; M.at.y = drag.ay + dy; M.apply(); });
  const up = e => { pts.delete(e.pointerId); drag = null; pinch = 0; setTimeout(() => M.swallow = false, 0); }; p.addEventListener("pointerup", up); p.addEventListener("pointercancel", up);
  p.addEventListener("click", e => { if (M.swallow) { e.stopPropagation(); e.preventDefault(); } else if (M.open && loose(e) && !e.target.closest("[data-do]")) M.back(); }, true);
  p.addEventListener("wheel", e => { if (!loose(e) && !e.ctrlKey) return; e.preventDefault(); const [x, y] = rel(e); if (e.ctrlKey || e.metaKey || (e.deltaMode || (!e.deltaX && Math.abs(e.deltaY) >= 100))) M.zoom(Math.exp(-e.deltaY * (e.ctrlKey && Math.abs(e.deltaY) < 50 ? .01 : e.deltaMode ? .05 : .0016)), x, y); else { M.at.x -= e.deltaX; M.at.y -= e.deltaY; M.moved = true; } M.apply(); }, { passive: false });
  p.addEventListener("keydown", e => { if (e.key === "Escape") return M.back(); if (/INPUT/.test(e.target.tagName) || M.open) return; const d = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }[e.key]; if (d) { e.preventDefault(); M.at.x += d[0]; M.at.y += d[1]; M.moved = true; M.apply(); } else if (e.key === "+" || e.key === "=") { M.zoom(1.3); M.apply(true); } else if (e.key === "-") { M.zoom(1 / 1.3); M.apply(true); } });
  // a window reached with the Tab key comes into view
  p.addEventListener("focusin", e => { p.scrollTop = p.scrollLeft = 0; const k = e.target.closest(".win:not(.open)")?.dataset.key; if (!k || !e.target.matches(":focus-visible")) return; const b = M.L.box[k], a = M.at, x = b.x * a.s + a.x, y = b.y * a.s + a.y; if (x < 0 || y < 80 || x + b.w * a.s > p.clientWidth || y + b.h * a.s > p.clientHeight) { a.x = p.clientWidth / 2 - (b.x + b.w / 2) * a.s; a.y = p.clientHeight / 2 - (b.y + b.h / 2) * a.s; M.moved = true; M.apply(true); } });
  p.addEventListener("submit", e => { e.preventDefault(); const inp = e.target.querySelector("input"), t = inp.value.trim(); if (!t) return; inp.value = ""; if (e.target.id !== "seek") Promise.resolve(M.say(e.target.closest(".win").dataset.key, t)).catch(x => { inp.value = t; M.A.fail(x); }); });
  $("#seekFor").addEventListener("input", e => { M.find = e.target.value.trim().toLowerCase(); M.draw(M.A); });
  $("#seek").addEventListener("submit", () => { const q = $("#seekFor"), f = M.find, w = f && M.s.teams.flatMap(t => t.wins).find(w => `${w.title} ${w.label} ${w.says}`.toLowerCase().includes(f)); M.find = ""; q.value = ""; if (w) M.go(w.key); else { M.draw(M.A); if (f) M.A.toast("Nobody by that name on the map."); } });
  addEventListener("resize", () => { if (!$("#v-floor").hidden && M.A?.floorView !== "factory") { M.open = ""; M.at = null; M.draw(M.A); } });
};
// What the owner types in a window goes to that agent: at once if it is working, as the answer if it asked, otherwise through Atlas.
M.say = async (key, t) => {
  const A = M.A; if (key === "atlas") { if (A.busy) throw new Error("Atlas is still on the last one. Send it in a moment."); return A.send(t); }
  const id = key.slice(4), j = A.jobs.find(x => x.id === id); if (!j) return;
  if (j.status === "asking") { await A.db.doc("jobs/" + id).update({ answer: t, status: "waiting", note: "" }); return A.go(); }
  if (T.OPEN.includes(j.status)) return A.tell(id, t);
  if (j.status === "stuck") { await A.tell(id, t); await A.db.doc("jobs/" + id).update({ status: "waiting", problem: "", due: 0 }); return A.go(); }
  if (A.busy) throw new Error("Atlas is still on the last one. Send it in a moment."); A.toast("Atlas has it."); return A.send(`About "${j.title}"${j.files?.[0] ? ` (${j.files[0]})` : ""}: ${t}`);
};
M.enter = () => { M.leave(); M.tick = setInterval(() => { for (const el of document.querySelectorAll("#world [data-since]")) text(el, `${el.dataset.word} ${clock(Date.now() - el.dataset.since)}`); }, 1000); };
M.DO = { zoom: k => M.go(k), mapBack: () => M.back(), mapIn: () => { M.zoom(1.4); M.apply(true); }, mapOut: () => { M.zoom(1 / 1.4); M.apply(true); }, mapFit: () => { M.open = ""; M.draw(M.A); M.fit(true); },
  floorView: v => { const A = CX.app; A.floorView = v; try { localStorage.setItem("cx.floor", v); } catch { /* fine without it */ } A.draw(); } };
