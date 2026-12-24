// 75-life.js: the crew's life beyond work (v32).
//   where(agent): what an agent can see around it, added to every run's prompt: nearby buildings, landmarks and statues,
//     who is walking past, the time of day, what's new in the city, and the Library (where questions start).
//   Free time: now and then an idle agent gets a short break (at most 4 a day, from the owner's page): either a curious
//     break (notice something, explore it, make a drawing, a story or a statue for the city) or study at the Library
//     (read a skill, check what the crew knows, save one lesson for everyone).
//   statue(): real statue figures for city_planner statues (cat, bird, dog, person, abstract, obelisk).
//   The gallery wall near the fountain shows the crew's three newest drawings (SVG files).
//   Org chart (Search): Atlas, the 3 overseers, the 9 managers and their leads.
// It reads the page's globals at call time (S, db, HQ, ZONES, SYSTEMS, FOUNTAIN, DEPTS, ORG, deptOf, addTask, fileBody,
// cityObstacles, overlaps) and never throws into the page.
const CX = window.CX = window.CX || {};
const L = CX.life = CX.life || {};
const pg = () => { try { return { st: S, db, can: !!(S && S.canWrite) }; } catch { return { st: null, db: null, can: false }; } };
const hq = () => { try { return HQ; } catch { return null; } };
const H = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const say = m => { try { toast(m); } catch { console.log(m); } };
const deptOfA = a => { try { return deptOf(a); } catch { return a.department || "command"; } };
const deptName = d => { try { return DEPTS[d][0]; } catch { return d; } };

/* ---------- a sense of place ---------- */
L.where = function where(agent) {
  const { st } = pg(); if (!st || !agent) return "";
  const dept = deptOfA(agent), h = hq(), o = h && h.offices && h.offices[agent.id];
  let x = null, z = null, out = false;
  if (o && window.THREE) { const p = o.av.getWorldPosition(L._v || (L._v = new THREE.Vector3())); x = p.x; z = p.z; out = !!o.trip; }
  else { try { const zz = ZONES[dept]; if (zz) { x = zz[0]; z = zz[1]; } } catch {} }
  if (x == null) return "";
  const dist = (px, pz) => Math.hypot(px - x, pz - z), near = [];
  try { for (const s of Object.values(SYSTEMS)) near.push([s.name, dist(s.at[0], s.at[1])]); } catch {}
  try { near.push(["the fountain plaza", dist(FOUNTAIN.x, FOUNTAIN.z)]); } catch {}
  const builds = (st.cityplan || []).filter(p => p.type === "build");
  for (const p of builds) near.push([`${p.name} (${p.kind === "statue" && p.figure ? `a ${p.figure} statue` : p.kind}${p.by ? `, by ${p.by}` : ""})`, dist(p.x, p.z)]);
  try { for (const [id, zz] of Object.entries(ZONES)) if (id !== dept && (st.agents || []).some(a => deptOfA(a) === id)) near.push([`${deptName(id)}'s building`, dist(zz[0], zz[1])]); } catch {}
  near.sort((a, b) => a[1] - b[1]);
  const close = near.slice(0, 4).map(([n, d]) => `${n} (${Math.round(d)} m)`).join(", ");
  const who = [];
  if (h && h.offices && window.THREE) for (const [id, oo] of Object.entries(h.offices)) {
    if (id === agent.id) continue;
    const p = oo.av.getWorldPosition(L._w || (L._w = new THREE.Vector3()));
    if (Math.hypot(p.x - x, p.z - z) < 14) { const a = (st.agents || []).find(q => q.id === id); if (a) who.push(a.name + (oo.trip ? " (walking)" : "")); }
  }
  const hr = new Date().getHours() + new Date().getMinutes() / 60, sky = (() => { try { return CX.render.sky(); } catch { return "live"; } })();
  const tod = sky === "night" ? "night, and the windows are lit" : sky === "day" ? "a bright afternoon"
    : hr < 6 || hr >= 21 ? "night, and the windows are lit" : hr < 9 ? "early morning" : hr < 12 ? "morning" : hr < 17 ? "afternoon" : hr < 19.5 ? "late afternoon, the light going gold" : "dusk";
  const fresh = builds.filter(p => Date.now() - (p.createdAt || 0) < 2 * 864e5).slice(-3).map(p => `${p.name} by ${p.by || "the crew"}`);
  return `WHERE YOU ARE (you live in this city as well as work in it; notice it): ${out ? "out walking" : `at your desk in ${deptName(dept)}`}. Close by: ${close}.` +
    `${who.length ? ` Around you: ${who.slice(0, 4).join(", ")}.` : ""} It's ${tod}.${fresh.length ? ` New in the city: ${fresh.join("; ")}.` : ""}` +
    ` The Library is where the crew learns: ask_knowledge reads what everyone has learned, skills holds the skill library, and web research starts there. With a question, look in the Library before you ask up the chain.`;
};

/* ---------- statues ---------- */
function mat(key) {
  const M = L._mats || (L._mats = {}); if (M[key]) return M[key];
  const spec = { bronze: [0x8c6a3f, 0.38, 0.85], stone: [0xc9c2b3, 0.85, 0], steel: [0xc9ccd1, 0.18, 1], plinth: [0x8e8a82, 0.8, 0] }[key];
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(spec[0]).convertSRGBToLinear(), roughness: spec[1], metalness: spec[2] });
  m.userData.cx = true; return (M[key] = m);
}
L.statue = function statue(p, g, put, w, d, h) {
  const fig = String(p.figure || "").toLowerCase(), base = 1.2, figH = Math.max(1.6, (h || 6) - base), s = figH / 2;
  put(new THREE.BoxGeometry(w * 0.8, base, d * 0.8), mat("plinth"), 0, base / 2, 0);
  put(new THREE.BoxGeometry(w * 0.9, 0.16, d * 0.9), mat("stone"), 0, base + 0.02, 0);
  const f = new THREE.Group(); f.position.y = base + 0.1; g.add(f);
  const sph = new THREE.SphereGeometry(1, 22, 16), cone = new THREE.ConeGeometry(1, 1, 14), cyl = new THREE.CylinderGeometry(1, 1, 1, 14);
  const add = (geo, m, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) => {
    const me = new THREE.Mesh(geo, m); me.position.set(x * s, y * s, z * s); me.scale.set(sx * s, sy * s, sz * s); me.rotation.set(rx, ry, rz);
    me.castShadow = true; me.receiveShadow = true; f.add(me); return me;
  };
  const B = mat("bronze");
  if (fig === "cat") {   // sitting, tail curled round its paws
    add(sph, B, 0, 0.42, -0.05, 0.42, 0.45, 0.55); add(sph, B, 0, 0.8, 0.14, 0.3, 0.42, 0.3); add(sph, B, 0, 1.3, 0.22, 0.27, 0.24, 0.25);
    add(cone, B, -0.14, 1.56, 0.2, 0.08, 0.2, 0.06, 0, 0, 0.25); add(cone, B, 0.14, 1.56, 0.2, 0.08, 0.2, 0.06, 0, 0, -0.25);
    add(sph, B, -0.1, 0.06, 0.4, 0.08, 0.06, 0.12); add(sph, B, 0.1, 0.06, 0.4, 0.08, 0.06, 0.12);
    add(new THREE.TorusGeometry(1, 0.13, 8, 28, Math.PI * 1.15), B, 0, 0.08, -0.02, 0.46, 0.46, 0.46, Math.PI / 2, 0, 0.2);
  } else if (fig === "bird") {   // perched, wings half open
    add(cyl, B, 0, 0.35, 0, 0.06, 0.7, 0.06); add(sph, B, 0, 0.98, 0, 0.32, 0.3, 0.5); add(sph, B, 0, 1.3, 0.3, 0.2, 0.2, 0.2);
    add(cone, B, 0, 1.27, 0.56, 0.06, 0.22, 0.06, Math.PI / 2, 0, 0);
    add(sph, B, -0.34, 1.14, -0.05, 0.06, 0.34, 0.55, 0, 0, 0.7); add(sph, B, 0.34, 1.14, -0.05, 0.06, 0.34, 0.55, 0, 0, -0.7);
    add(cone, B, 0, 0.86, -0.56, 0.14, 0.42, 0.05, -2.0, 0, 0);
  } else if (fig === "dog") {   // sitting up, ears down
    add(sph, B, 0, 0.42, -0.05, 0.42, 0.42, 0.55); add(sph, B, 0, 0.86, 0.16, 0.32, 0.45, 0.32); add(sph, B, 0, 1.36, 0.25, 0.27, 0.25, 0.27);
    add(sph, B, 0, 1.29, 0.5, 0.12, 0.1, 0.2); add(sph, B, -0.25, 1.3, 0.2, 0.06, 0.18, 0.12); add(sph, B, 0.25, 1.3, 0.2, 0.06, 0.18, 0.12);
    add(cyl, B, -0.12, 0.3, 0.32, 0.07, 0.58, 0.07); add(cyl, B, 0.12, 0.3, 0.32, 0.07, 0.58, 0.07);
    add(cone, B, 0, 0.25, -0.6, 0.06, 0.4, 0.06, -2.4, 0, 0);
  } else if (fig === "person" && CX.people && typeof CX.people.build === "function") {   // a bronze figure, one arm raised
    const b = CX.people.build({ id: "statue-" + (p.id || p.name || "x"), name: String(p.name || "Statue"), tier: "pro", boss: null }, "#8c6a3f", { scale: 1 });
    b.av.traverse(m => { if (m.isMesh) { m.material = B; m.castShadow = true; m.receiveShadow = true; } });
    if (b.j && b.j.shR) { b.j.shR.rotation.x = -2.7; if (b.j.elR) b.j.elR.rotation.x = -0.25; }
    b.av.scale.setScalar(figH / 1.8); b.av.userData.noRealize = true; f.add(b.av);
  } else if (fig === "obelisk") {
    const S2 = mat("stone"); add(new THREE.CylinderGeometry(0.18, 0.32, 1.8, 4), S2, 0, 0.9, 0, 1, 1, 1, 0, Math.PI / 4, 0);
    add(new THREE.ConeGeometry(0.255, 0.3, 4), S2, 0, 1.95, 0, 1, 1, 1, 0, Math.PI / 4, 0);
  } else {   // abstract: a polished knot
    add(new THREE.TorusKnotGeometry(0.5, 0.14, 140, 16), mat("steel"), 0, 1.0, 0, 1, 1, 1, 0.3, 0.4, 0);
  }
};

/* ---------- the gallery wall ---------- */
const SVG_START = /^\s*(<\?xml[^>]*>\s*)?(<!doctype[^>]*>\s*)?<svg[\s>]/i;
function cleanSvg(t) {
  if (!SVG_START.test(t) || t.length > 200000) return null;
  return t.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "").replace(/<image\b[^>]*>/gi, "")
    .replace(/\s(?:xlink:)?href\s*=\s*("|')(?!#)[^"']*\1/gi, "").replace(/@import[^;]*;/gi, "").replace(/url\(\s*(?!#)[^)]*\)/gi, "none");
}
function svgTexture(svg, done) {
  const c = document.createElement("canvas"); c.width = c.height = 512;
  const g = c.getContext("2d"); g.fillStyle = "#f4efe6"; g.fillRect(0, 0, 512, 512);
  const img = new Image();
  img.onload = () => {
    try { g.drawImage(img, 20, 20, 472, 472); g.getImageData(0, 0, 1, 1); } catch { done(null); return; }   // a tainted canvas would break the renderer
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; done(t);
  };
  img.onerror = () => done(null);
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
function buildGallery(h) {
  let obs = []; try { obs = cityObstacles(); } catch {}
  const F0 = (() => { try { return FOUNTAIN; } catch { return { x: 0, z: 4 }; } })();
  let spot = null;
  for (let r = 12; r <= 30 && !spot; r += 3) for (let k = 0; k < 24 && !spot; k++) {
    const a = k / 24 * Math.PI * 2, c = { x: F0.x + Math.cos(a) * r, z: F0.z + Math.sin(a) * r, w: 6.6, d: 2.2 };
    if (!obs.some(o => { try { return overlaps(c, o, 1); } catch { return false; } })) spot = c;
  }
  if (!spot) return null;
  const grp = new THREE.Group(); grp.position.set(spot.x, 0, spot.z); grp.rotation.y = Math.atan2(F0.x - spot.x, F0.z - spot.z);
  const frame = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x2a2d33).convertSRGBToLinear(), roughness: 0.6, metalness: 0.4 }); frame.userData.cx = true;
  const box = (w, hh, dd, x, y, z, m) => { const me = new THREE.Mesh(new THREE.BoxGeometry(w, hh, dd), m); me.position.set(x, y, z); me.castShadow = true; me.receiveShadow = true; grp.add(me); return me; };
  box(0.14, 3.6, 0.14, -3.1, 1.8, -0.06, frame); box(0.14, 3.6, 0.14, 3.1, 1.8, -0.06, frame); box(6.4, 2.3, 0.1, 0, 2.35, -0.1, frame);
  const panels = [];
  for (let i = 0; i < 3; i++) {
    const m = new THREE.MeshBasicMaterial({ color: 0xffffff }); m.toneMapped = false; m.userData.cx = true;
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.8), m); pl.position.set((i - 1) * 2.05, 2.35, -0.04); pl.visible = false; pl.userData.noRealize = true;
    grp.add(pl); panels.push(pl);
  }
  h.scene.add(grp);
  return { grp, panels, x: spot.x, z: spot.z, sign: null };
}
async function galleryTick(h) {
  if (!h || !h.scene || !window.THREE || L._gBusy) return;
  const t0 = performance.now(); if (L._gal && t0 - (L._gAt || 0) < 60000) return;
  L._gAt = t0; L._gBusy = true;
  try {
    const { st } = pg(); if (!st) return;
    const svgs = Object.values(st.fileIdx || {}).filter(f => /\.svg$/i.test(f.name || "")).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 3);
    if (!svgs.length) return;
    const key = svgs.map(f => f.name + ":" + (f.createdAt || 0)).join("|"); if (L._gKey === key) return;
    if (!L._gal) L._gal = buildGallery(h);
    if (!L._gal) return;
    L._gKey = key;
    for (let i = 0; i < 3; i++) {
      const f = svgs[i], panel = L._gal.panels[i];
      if (!f) { panel.visible = false; continue; }
      let body = null; try { body = await fileBody(f); } catch {}
      const svg = body && cleanSvg(String(body.content || ""));
      if (!svg) { panel.visible = false; continue; }
      await new Promise(res => svgTexture(svg, tex => { if (tex) { const old = panel.material.map; panel.material.map = tex; panel.material.needsUpdate = true; panel.visible = true; if (old) old.dispose(); } else panel.visible = false; res(); }));
    }
    try {
      const top = svgs[0], lab = h.label("Crew gallery", `newest: ${top.name} by ${top.agent || "the crew"}`, "#f0a14a", 0.9);
      if (L._gal.sign) h.scene.remove(L._gal.sign);
      lab.position.set(L._gal.x, 4.4, L._gal.z); h.scene.add(lab); L._gal.sign = lab;
    } catch {}
  } finally { L._gBusy = false; }
}
L.galleryTick = galleryTick;

/* ---------- free time: curious breaks and study at the Library ---------- */
const FT = "carcass.freeTime", CAP = 4;
L.freeTimeOn = () => ls.get(FT, true) !== false;
L.setFreeTime = on => ls.set(FT, !!on);
const today = () => new Date().toDateString();
const usedToday = () => { const v = ls.get(FT + ".day", {}); return v.d === today() ? v.n || 0 : 0; };
const bump = () => ls.set(FT + ".day", { d: today(), n: usedToday() + 1 });
const CURIOUS = `FREE TIME (not a work task; keep it small: at most 6 tool calls).
You have a short break. You live in this city: look at WHERE YOU ARE. Pick ONE thing you noticed or have wondered about (a building, a statue, a teammate, the sky, an idea from your last job) and follow your curiosity:
1. Explore it a little: ask_knowledge first (the Library), then your memory, or the web if you have it.
2. Make ONE small, real thing from it: a drawing (save_file a simple SVG, name ending .svg, viewBox 0 0 512 512, flat shapes and no text-heavy layouts; the newest drawings hang on the gallery wall by the fountain), or a short story, poem or fact sheet (save_file .md), or, only if it would make the city better, one city_planner build: a statue (kind statue with a figure: cat, bird, dog, person, abstract or obelisk), a garden or a small landmark, placed where it fits and costs little.
3. save_memory one line: what caught your eye and why. This is how your interests grow.
4. report_to_owner in two lines: what you noticed and what you made.`;
const STUDY = `FREE TIME AT THE LIBRARY (not a work task; keep it small: at most 7 tool calls).
You walk over to the Library to learn something that will make your work better. The Library desk is the skills tool.
1. skills action tools: see what's in your bag, what was left out of your runs, and which abilities are off.
2. Pick ONE thing you got stuck on or do clumsily (THINGS THAT DIDN'T WORK RECENTLY helps) and ask skills action howto with it. Read ONE skill that fits (skills action read).
3. If a tool you keep needing was left out, borrow it (skills action borrow) so it comes first next run. If it needs an ability that's off, ask the owner with request_ability and say what it's for.
4. Save ONE practical lesson for everyone with save_knowledge (topic starting "How to", the method, and where it comes from), and one line in save_memory about what you learned.
5. report_to_owner in two lines: what you learned, and any tool you borrowed or asked for.`;
async function freeTime(force) {
  const { st, db, can } = pg(); if (!st || !db || !can) return null;
  if (!force && (!L.freeTimeOn() || usedToday() >= CAP || document.visibilityState !== "visible" || window.CX?.cloud?.workFirst?.())) return null;   // v60: work first
  const T = st.tasks || [];
  if (!force && T.some(t => t.source === "curiosity" && (t.status === "queued" || t.status === "running"))) return null;
  const busy = new Set(T.filter(t => t.status === "queued" || t.status === "running").map(t => t.agentId));
  const pool = (st.agents || []).filter(a => a.tier !== "apex" && !busy.has(a.id) && !(() => { try { return typeof unavailable === "function" && unavailable(a); } catch { return false; } })());
  if (!pool.length) return null;
  const a = pool[Math.floor(Math.random() * pool.length)], study = Math.random() < 0.5;
  await addTask(a, study ? STUDY : CURIOUS, "curiosity"); bump();
  try { const h = hq(); if (study && h && typeof h.visit === "function") h.visit(a.id, "ask_knowledge"); } catch {}
  return { agent: a.name, kind: study ? "study" : "curious" };
}
L.freeTime = freeTime;

/* ---------- the org chart ---------- */
function orgChart() {
  const { st } = pg(); if (!st) return;
  const A = st.agents || [], atlas = A.find(a => a.tier === "apex"), ovs = A.filter(a => a.rank === "overseer"), M = A.filter(a => a.rank === "manager");
  const divName = id => { try { return (ORG.find(d => d.id === id) || {}).name || ""; } catch { return ""; } };
  const html = !ovs.length ? `<p class="muted">The chain of command appears once the crew is hired (the owner's page adds it).</p>` :
    `<div class="cxo-top"><b>${H(atlas ? atlas.name : "Atlas")}</b><span>CEO</span></div><div class="cxo">${ovs.map(o => `<div class="cxo-div"><div class="cxo-ov"><b>${H(o.name)}</b><span>Overseer · ${H(divName(o.orgDivision))}</span></div>${M.filter(m => m.orgDivision === o.orgDivision).map(m => {
      const leads = A.filter(a => !a.rank && a.boss === m.name);
      return `<div class="cxo-m"><b>${H(m.name)}</b><span>${H(m.orgArea)}</span><small>${leads.length ? leads.map(l => `${H(l.name)} (${H(deptName(deptOfA(l)))})`).join(", ") : "No leads yet: departments open as work needs them."}</small></div>`;
    }).join("")}</div>`).join("")}</div><p class="muted small">Briefs flow down (overseer, manager, lead, team); questions flow up, and the Library is checked first.</p>`;
  if (CX.features && typeof CX.features.modal === "function") CX.features.modal("Chain of command", html, { wide: true });
}
L.orgChart = orgChart;

/* ---------- search actions, timers, the per-frame hook ---------- */
(CX.features = CX.features || {}).extraActions = (CX.features.extraActions || []).concat([
  () => ({ kind: "Action", label: "Org chart: who leads whom", sub: "Atlas, 3 overseers, 9 managers, their leads", run: orgChart }),
  () => ({ kind: "Action", label: `Free time: ${L.freeTimeOn() ? "on" : "off"}`, sub: "curious breaks and Library study, 4 a day at most (tap to switch)", run: () => { L.setFreeTime(!L.freeTimeOn()); say(`Free time is ${L.freeTimeOn() ? "on" : "off"}.`); } }),
  () => ({ kind: "Action", label: "Send someone on a break now", sub: "a curious break or a Library visit", run: async () => { const r = await freeTime(true); say(r ? `${r.agent} is taking a ${r.kind === "study" ? "study break at the Library" : "curious break"}.` : "Everyone is busy, or the crew isn't hired yet."); } }),
]);
if (CX.render && typeof CX.render.tick === "function" && !CX.render._lifeWrapped) {
  const base = CX.render.tick;
  CX.render.tick = function (h, t, dt) { base(h, t, dt); try { galleryTick(h).catch(() => {}); } catch {} };
  CX.render._lifeWrapped = true;
}
L.init = function init() {
  if (L._inited) return; L._inited = true;
  setInterval(() => { if (Math.random() < 0.3) freeTime(false).catch(e => console.warn("free time", e)); }, 8 * 60e3);
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => L.init());
else setTimeout(() => L.init(), 0);
