// 76-explore.js: wandering, explorer gear, more to build, and the Discoveries page (v39).
// Like the bird that drew cats: agents get more free time to wander the city, notice things, follow a
// thread, make something and remember it. What they own changes how they spend a break (a telescope means
// stargazing, a toolkit means tinkering, a bike means going farther). Everything here costs crew points
// (CR), never money. Owner controls: Discoveries page (on/off, breaks a day) and Search.
const CX = window.CX = window.CX || {};
const X = CX.explore = CX.explore || {};
const H = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pg = () => { try { return { S, db, can: !!S.canWrite }; } catch { return { S: null, db: null, can: false }; } };
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const say = m => { try { toast(m); } catch { console.log(m); } };
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const ago = t => { const s = Math.max(0, (Date.now() - (t || 0)) / 1000); return s < 3600 ? Math.round(s / 60) + "m" : s < 86400 ? Math.round(s / 3600) + "h" : Math.round(s / 86400) + "d"; };

/* ---------- 1. explorer gear: new items in the crew store (points only) ---------- */
const GEAR = {
  sketchbook: { name: "Sketchbook", price: 12, desc: "more drawing on breaks; your sketches hang in the gallery", habit: "You own a sketchbook: you love to draw what you notice (simple SVG drawings)." },
  librarycard: { name: "Library card", price: 8, desc: "longer study visits; borrow one extra skill each visit", habit: "You own a library card: you go deep at the Library and bring back a lesson for the crew." },
  journal: { name: "Explorer's journal", price: 6, desc: "keep a running journal of your discoveries", habit: "You keep an explorer's journal: append one dated entry to journal-YOURNAME.md each break (read it first, then save it with the new entry at the bottom)." },
  camera: { name: "Camera", price: 18, desc: "photo walks: turn scenes into SVG postcards", habit: "You own a camera: you make 'postcards' (SVG scenes of places in the city) with a one-line caption." },
  bike: { name: "Bike", price: 25, desc: "wander farther: the gate, the suburbs, other departments' streets", habit: "You own a bike: you ride to parts of the city you haven't seen and meet teammates from other departments." },
  telescope: { name: "Telescope", price: 35, desc: "stargazing breaks: the sky, space, big questions", habit: "You own a telescope: on breaks you look up (the sky over the city, space, physics, big questions) and make a star chart or a short note." },
  toolkit: { name: "Tinker toolkit", price: 30, desc: "invent small gadgets, toys and tools in the code lab", habit: "You own a tinker toolkit: you invent a tiny gadget, toy or tool (a small script in the code lab or a design sheet) from something you noticed." },
  museumpass: { name: "Museum pass", price: 20, desc: "study teammates' art and write about it", habit: "You own a museum pass: you visit the gallery, pick a teammate's drawing, and respond with a review or a drawing of your own." },
  seeds: { name: "Garden seeds", price: 5, desc: "grow something: propose a garden or greenhouse", habit: "You have garden seeds: you care about green spaces and may propose a garden or greenhouse in the city." },
};
function addGear() {
  try {
    for (const [k, v] of Object.entries(GEAR)) if (!STORE[k]) STORE[k] = { name: v.name, price: v.price, desc: v.desc, gear: true };
    if (window.buyItem && !window.buyItem._gear) {   // the page's buyItem keeps only desk items; gear is kept on the agent too
      const base = window.buyItem;
      const wrapped = async function (agent, args, log = () => {}) {
        const k = String(args?.item || "").toLowerCase().trim().replace(/[^a-z]/g, "");
        if (!GEAR[k]) return base(agent, args, log);
        const me = S.agents.find(x => x.id === agent.id) || agent, perks = { ...perksOf(me) }, it = STORE[k];
        if (perks[k]) throw new Error(`You already have the ${it.name}.`);
        if (walletOf(me) < it.price) throw new Error(`${it.name} costs ${it.price} CR; you have ${walletOf(me)} CR. Finish jobs to earn more.`);
        await charge(me, it.price, `bought ${it.name}${args?.note ? ": " + clip(args.note, 60) : ""}`, "store", "Store");
        perks[k] = { at: Date.now() }; await db.doc("agents/" + me.id).update({ perks }); me.perks = perks;
        log(`bought ${it.name}`); return `Bought ${it.name} for ${it.price} CR. It changes how you spend your free time.`;
      };
      wrapped._gear = true; window.buyItem = wrapped;
    }
  } catch (e) { console.warn("explore gear", e); }
}

/* ---------- 2. more to build ---------- */
const NEW_BUILDS = { observatory: { w: 8, d: 8, h: 9, col: "#cbd5e1" }, museum: { w: 14, d: 10, h: 7, col: "#d6c7a1" }, park: { w: 14, d: 12, h: 0.25, col: "#4caf50" },
  cafe: { w: 6, d: 6, h: 4, col: "#b5835a" }, studio: { w: 8, d: 8, h: 5, col: "#e879a6" }, greenhouse: { w: 10, d: 6, h: 4, col: "#9be7c4" },
  amphitheater: { w: 16, d: 12, h: 2, col: "#a8a29e" }, lighthouse: { w: 4, d: 4, h: 16, col: "#f8fafc" } };
function addBuilds() { try { for (const [k, v] of Object.entries(NEW_BUILDS)) if (!BUILD_KINDS[k]) BUILD_KINDS[k] = v; } catch (e) { console.warn("explore builds", e); } }

/* ---------- 3. wandering: a new kind of break, shaped by what the agent owns ---------- */
const PLACES = [["library", "ask_knowledge", "the Library"], ["academy", "save_memory", "the Academy"], ["workshop", "run_code", "the Workshop"], ["forum", "market", "the Forum"],
  ["townhall", "suggest", "the Town hall"], ["quantum", "save_knowledge", "the Knowledge Core"], ["post", "post_to_board", "the Post office"], ["gate", "web_automation", "the city gate"]];
const KEY = "carcass.wander", DAYKEY = KEY + ".day";
X.on = () => ls.get(KEY, { on: true }).on !== false;
X.cap = () => Number(ls.get(KEY, { cap: 6 }).cap ?? 6);
X.set = patch => ls.set(KEY, { on: X.on(), cap: X.cap(), ...patch });
const today = () => new Date().toDateString();
const used = () => { const v = ls.get(DAYKEY, {}); return v.d === today() ? v.n || 0 : 0; };
const bump = () => ls.set(DAYKEY, { d: today(), n: used() + 1 });
function wanderPrompt(a, place) {
  const perks = (() => { try { return perksOf(a); } catch { return a.perks || {}; } })();
  const habits = Object.keys(GEAR).filter(k => perks[k]).map(k => "- " + GEAR[k].habit).join("\n");
  const wallet = (() => { try { return walletOf(a); } catch { return 0; } })();
  return `FREE TIME: A WANDER (not a work task; keep it small: at most 7 tool calls).
You step out and wander to ${place}. Look around: WHERE YOU ARE tells you what's nearby (buildings, statues, the gallery, teammates' homes, the sky).
${habits ? "WHAT YOU OWN SHAPES THIS BREAK:\n" + habits + "\n" : ""}${place === "the Library" ? "AT THE LIBRARY DESK (the skills tool): skills action tools shows what's in your bag and what was left out; skills action howto answers \"how do I...\" for something you got stuck on; borrow a tool you keep missing (skills action borrow), or ask the owner for an ability that's off with request_ability.\n" : ""}1. Notice ONE thing that makes you curious. Check your memory first: if you've been following a thread before, keep pulling it.
2. Find out a little more: ask_knowledge first, then the web if you have it.
3. Make ONE small real thing: a drawing (save_file, .svg, viewBox 0 0 512 512, flat shapes), a postcard, a short story or poem, a fact sheet, a tiny invention or an idea for the city. Name it after what you found.
4. save_memory one line: the thread you're following and what you want to find out next time.
5. Optional, with crew points only (you have ${wallet} CR): if something in the crew store would feed your curiosity (sketchbook, library card, journal, camera, bike, telescope, tinker toolkit, museum pass, garden seeds), you may buy ONE with market action buy_item. If you lead a team and the city is missing a place you wish existed (observatory, museum, park, cafe, studio, greenhouse, amphitheater, lighthouse...), you may propose ONE small build with city_planner.
6. report_to_owner in two lines starting "Discovery:": what you noticed and what you made.`;
}
async function wander(force) {
  const { S, can } = pg(); if (!S || !can) return null;
  if (!force && (!X.on() || used() >= X.cap() || document.visibilityState !== "visible" || window.CX?.cloud?.workFirst?.())) return null;   // v60: work first
  const T = S.tasks || [];
  if (!force && T.filter(t => ["curiosity", "wander"].includes(t.source) && ["queued", "running"].includes(t.status)).length >= 2) return null;
  const busy = new Set(T.filter(t => t.status === "queued" || t.status === "running").map(t => t.agentId));
  const pool = (S.agents || []).filter(a => a.tier !== "apex" && !a.retired && !busy.has(a.id) && !(() => { try { return typeof unavailable === "function" && unavailable(a); } catch { return false; } })());
  if (!pool.length) return null;
  // the less someone has wandered lately, the likelier they go next
  const recent = n => T.filter(t => t.agentId === n.id && ["curiosity", "wander"].includes(t.source) && Date.now() - (t.createdAt || 0) < 3 * 864e5).length;
  pool.sort((p, q) => recent(p) - recent(q) || Math.random() - .5);
  const a = pool[Math.floor(Math.random() * Math.min(4, pool.length))], [, tool, name] = PLACES[Math.floor(Math.random() * PLACES.length)];
  await addTask(a, wanderPrompt(a, name), "wander"); bump();
  try { HQ.visit(a.id, tool); } catch {}
  return { agent: a.name, place: name };
}
X.wander = wander;

/* ---------- 4. the Discoveries page ---------- */
const ART = new Map();   // file id -> data URL (rendered as <img>, so SVG scripts never run)
async function artFor(f) {
  if (ART.has(f.id)) return ART.get(f.id); ART.set(f.id, "");
  if (/\.paint\.json$/i.test(f.name || "") && window.CX?.art?.thumb) { try { ART.set(f.id, (await CX.art.thumb(f, 320)).url); } catch {} return ART.get(f.id); }
  try { const b = await fileBody(f), t = typeof b === "string" ? b : (b?.content || ""); if (/<svg[\s>]/i.test(t) && t.length < 200000) ART.set(f.id, "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(t)))); } catch {}
  return ART.get(f.id);
}
let lastHtml = "", builds = [], buildsAt = 0;
X.render = async function render() {
  const root = document.getElementById("discover"); if (!root || root.hidden) return;
  const { S, db } = pg(); if (!S || !S.agents) { root.innerHTML = `<p class="muted">Loading the crew…</p>`; return; }
  const T = S.tasks || [], week = Date.now() - 7 * 864e5;
  const found = T.filter(t => ["curiosity", "wander"].includes(t.source) && t.status === "done" && (t.finishedAt || 0) > week).sort((a, b) => (b.finishedAt || 0) - (a.finishedAt || 0));
  const out = T.filter(t => ["curiosity", "wander"].includes(t.source) && ["queued", "running"].includes(t.status));
  const svgs = (S.files || []).filter(f => /\.(svg|paint\.json)$/i.test(f.name || "")).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 12);
  await Promise.all(svgs.map(artFor));
  if (db && Date.now() - buildsAt > 60000) { buildsAt = Date.now(); try { builds = (await db.collection("cityplan").orderBy("createdAt", "desc").limit(20).get()).docs.map(d => ({ id: d.id, ...d.data() })); } catch { builds = []; } }
  const owned = []; for (const a of S.agents) for (const [k, v] of Object.entries(a.perks || {})) if (STORE?.[k] && v && v.at) owned.push({ a, k, at: v.at });
  owned.sort((p, q) => q.at - p.at);
  const interest = new Map(); for (const t of found) { const s = interest.get(t.agent) || { n: 0, last: t, id: t.agentId }; s.n++; interest.set(t.agent, s); }
  const text = t => clip(String(t.result || "").replace(/^Discovery:\s*/i, ""), 260);
  const html = `<div class="dx">
  <div class="dx-head"><div><h2>Discoveries</h2><p>What the crew notices, makes, buys and builds on their own time. Breaks cost a small AI run each; gear costs crew points, never money.</p></div>
    <div class="dx-ctl"><label class="small inline"><input type="checkbox" id="dxOn" ${X.on() ? "checked" : ""}> Wandering</label>
    <label class="small">Wanders a day <select id="dxCap">${[0, 2, 4, 6, 8, 12].map(n => `<option ${n === X.cap() ? "selected" : ""}>${n}</option>`).join("")}</select></label>
    <button class="act tiny" id="dxGo">Send someone wandering</button></div></div>
  <div class="dx-pulse"><div><b>${used()}/${X.cap()}</b><span>Wanders today</span></div><div><b>${out.length}</b><span>Out exploring now</span></div><div><b>${found.length}</b><span>Discoveries this week</span></div><div><b>${svgs.length}</b><span>Drawings in the gallery</span></div><div><b>${owned.length}</b><span>Things bought</span></div><div><b>${builds.length}</b><span>City builds</span></div></div>
  ${out.length ? `<div class="dx-card"><h3>Out exploring</h3><div class="dx-out">${out.map(t => `<button class="dx-chip" data-dxa="${H(t.agentId)}">${H(t.agent)} <small>${t.status === "running" ? "exploring now" : "heading out"}</small></button>`).join("")}</div></div>` : ""}
  <div class="dx-grid"><div class="dx-card"><h3>Discovery feed</h3>${found.length ? `<ul class="dx-feed">${found.slice(0, 20).map(t => `<li><button class="dx-who" data-dxa="${H(t.agentId)}">${H(t.agent)}</button><span class="dx-kind">${t.source === "wander" ? "wander" : "break"}</span><small>${ago(t.finishedAt)} ago</small><p>${H(text(t))}</p></li>`).join("")}</ul>` : `<p class="dx-empty">No discoveries yet this week. Send someone wandering.</p>`}</div>
  <div class="dx-card"><h3>Gallery</h3>${svgs.length ? `<div class="dx-art">${svgs.map(f => `<figure>${ART.get(f.id) ? `<img src="${ART.get(f.id)}" alt="${H(f.name)}" loading="lazy">` : `<div class="dx-noimg">…</div>`}<figcaption>${H(f.name.replace(/\.(svg|paint\.json)$/i, ""))}<small>${H(f.agent || "")}</small></figcaption></figure>`).join("")}</div>` : `<p class="dx-empty">Drawings appear here as the crew makes them.</p>`}</div></div>
  <div class="dx-grid"><div class="dx-card"><h3>Curious minds</h3>${interest.size ? `<table class="dx-tbl"><thead><tr><th>Agent</th><th>Finds</th><th>Gear</th><th>Latest</th></tr></thead><tbody>${[...interest.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 12).map(([n, s]) => { const a = S.agents.find(x => x.id === s.id) || {}; const gear = Object.keys(a.perks || {}).filter(k => GEAR[k]).map(k => GEAR[k].name); return `<tr><td><button class="dx-who" data-dxa="${H(s.id)}">${H(n)}</button></td><td>${s.n}</td><td>${H(gear.join(", ") || "–")}</td><td>${H(clip(text(s.last), 70))}</td></tr>`; }).join("")}</tbody></table>` : `<p class="dx-empty">Nobody has wandered yet this week.</p>`}</div>
  <div class="dx-card"><h3>Bought and built</h3><ul class="dx-feed">${owned.slice(0, 8).map(o => `<li><button class="dx-who" data-dxa="${H(o.a.id)}">${H(o.a.name)}</button><span class="dx-kind">bought</span><small>${ago(o.at)} ago</small><p>${H(STORE[o.k].name)}</p></li>`).join("")}${builds.slice(0, 8).map(b => `<li><b>${H(b.by || b.agent || "Crew")}</b><span class="dx-kind">built</span><small>${ago(b.createdAt)} ago</small><p>${H(b.name || b.title || b.kind || "A new building")}${b.kind ? " (" + H(b.kind) + ")" : ""}</p></li>`).join("") || `<li><p class="dx-empty">Nothing bought or built yet.</p></li>`}</ul></div></div>
  <div class="dx-grid"><div class="dx-card"><h3>Explorer gear in the crew store</h3><ul class="dx-cat">${Object.entries(GEAR).map(([k, v]) => `<li><b>${H(v.name)}</b><span>${v.price} CR</span><small>${H(v.desc)}</small></li>`).join("")}</ul></div>
  <div class="dx-card"><h3>Places they can build</h3><ul class="dx-cat">${Object.keys((() => { try { return BUILD_KINDS; } catch { return {}; } })()).map(k => `<li><b>${H(k[0].toUpperCase() + k.slice(1))}</b>${NEW_BUILDS[k] ? `<span class="dx-new">new</span>` : ""}</li>`).join("")}</ul><p class="dx-empty">Team leads propose builds with the city planner; you approve them in the city.</p></div></div></div>`;
  if (html !== lastHtml) { lastHtml = html; root.innerHTML = html; }
};
function wire() {
  document.addEventListener("click", async e => {
    if (!e.target.closest("#discover")) return;
    const a = e.target.closest("[data-dxa]"); if (a) { try { selectAgent(a.dataset.dxa, true); document.querySelector('#nav button[data-tab="city"]')?.click(); } catch {} return; }
    if (e.target.closest("#dxGo")) { const r = await wander(true).catch(err => { say("Couldn't send anyone: " + (err?.message || err)); return null; }); if (r) say(`${r.agent} is wandering to ${r.place}.`); else say("Everyone is busy right now."); lastHtml = ""; X.render(); }
  });
  document.addEventListener("change", e => {
    if (e.target.id === "dxOn") { X.set({ on: e.target.checked }); say(`Wandering is ${e.target.checked ? "on" : "off"}.`); lastHtml = ""; X.render(); }
    if (e.target.id === "dxCap") { X.set({ cap: Number(e.target.value) }); say(`Up to ${e.target.value} wanders a day.`); lastHtml = ""; X.render(); }
  });
}
X.init = function init() {
  if (X._inited) return; X._inited = true;
  addGear(); addBuilds(); wire();
  setInterval(() => { if (Math.random() < 0.35) wander(false).catch(e => console.warn("wander", e)); }, 6 * 60e3);
  setInterval(() => X.render(), 4000);
  document.getElementById("nav")?.addEventListener("click", e => { if (e.target.closest('button[data-tab="discover"]')) setTimeout(() => { lastHtml = ""; X.render(); }, 0); });
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => X.init()); else setTimeout(() => X.init(), 0);
(CX.features = CX.features || {}).extraActions = (CX.features.extraActions || []).concat([
  () => ({ kind: "Action", label: "Discoveries: what the crew found, made and bought", run: () => document.querySelector('#nav button[data-tab="discover"]')?.click() }),
  () => ({ kind: "Action", label: "Send someone wandering", sub: "a curious walk through the city", run: async () => { const r = await wander(true); say(r ? `${r.agent} is wandering to ${r.place}.` : "Everyone is busy right now."); } }),
]);
