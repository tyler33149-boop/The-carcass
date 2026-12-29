// 77-art.js: the Art Studio, art supplies and a real painting engine (v41).
// Agents compose a painting as a small recipe (a ".paint.json" file: sky, land, sea, sun, trees, flowers, figures,
// buildings, cats, birds, brush lines) and the engine paints it stroke by stroke in oil, watercolour, gouache or
// impasto on textured canvas. The recipe is tiny and repaints identically (seeded), so paintings are cheap to
// keep and look the same everywhere. A studio building in the city shows the newest paintings on easels; studio
// sessions are a kind of break; supplies in the crew store (points only) unlock media and bigger canvases.
const CX = window.CX = window.CX || {};
const A = CX.art = CX.art || {};
const H = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const say = m => { try { toast(m); } catch { console.log(m); } };

/* ---------- the painting engine ---------- */
const rng = seed => { let a = (Number(seed) || 7) >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const hex = (c, d = "#888888") => /^#[0-9a-f]{6}$/i.test(String(c || "")) ? c : /^#[0-9a-f]{3}$/i.test(String(c || "")) ? "#" + [...c.slice(1)].map(x => x + x).join("") : d;
const rgb = c => { const m = String(c).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/); if (m) return [+m[1], +m[2], +m[3]]; c = hex(c); return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]; };
const mixc = (a, b, t) => { const p = rgb(a), q = rgb(b); return `rgb(${p.map((v, i) => Math.round(v + (q[i] - v) * t)).join(",")})`; };
const jit = (c, r, amt) => { const p = rgb(c), k = (r() - 0.5) * amt; return `rgb(${p.map(v => Math.max(0, Math.min(255, Math.round(v * (1 + k) + (r() - 0.5) * amt * 40)))).join(",")})`; };
const num = (v, d, lo = -1e9, hi = 1e9) => { v = Number(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
const MEDIA = ["oil", "watercolor", "gouache", "impasto"];

// fill a path with brush strokes in the medium's manner
function strokeFill(g, path, bbox, colA, colB, r, med, W, density = 1) {
  g.save(); g.clip(path);
  const [x0, y0, x1, y1] = bbox, area = Math.max(1, (x1 - x0) * (y1 - y0)), scale = W / 800;
  if (med === "watercolor") {
    g.globalAlpha = 0.16;
    const n = Math.min(260, 24 + area / (900 * scale * scale));
    for (let i = 0; i < n; i++) { const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0), t = (y - y0) / Math.max(1, y1 - y0);
      g.fillStyle = jit(mixc(colA, colB, t), r, 0.12); g.beginPath(); g.ellipse(x, y, (18 + r() * 40) * scale * 2, (12 + r() * 26) * scale * 2, r() * 3, 0, 7); g.fill(); }
    g.restore(); g.save(); g.globalAlpha = 0.25; g.strokeStyle = mixc(colA, "#000000", 0.35); g.lineWidth = 2 * scale; g.stroke(path); g.restore(); return;
  }
  const n = Math.min(5200, (area / (60 * scale * scale)) * density * (med === "impasto" ? 0.55 : 1));
  const wide = (x1 - x0) > (y1 - y0) * 1.6, base = (med === "impasto" ? 12 : med === "gouache" ? 9 : 7) * (wide ? 1.3 : 1), angle = wide ? (r() - 0.5) * 0.25 : r() * Math.PI;
  g.fillStyle = mixc(colA, colB, 0.5); g.globalAlpha = 1; g.fill(path);   // ground layer so no canvas shows through
  g.lineCap = "round";
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0), t = (y - y0) / Math.max(1, y1 - y0);
    const len = (base * 1.6 + r() * base * 2.2) * scale, a = angle + (r() - 0.5) * (med === "gouache" ? 0.6 : 1.2), w = (base * 0.55 + r() * base * 0.6) * scale;
    const c = jit(mixc(colA, colB, Math.max(0, Math.min(1, t + (r() - 0.5) * 0.14))), r, med === "gouache" ? 0.05 : 0.08);
    g.globalAlpha = med === "gouache" ? 0.92 : 0.55 + r() * 0.4; g.strokeStyle = c; g.lineWidth = w;
    g.beginPath(); g.moveTo(x - Math.cos(a) * len / 2, y - Math.sin(a) * len / 2); g.quadraticCurveTo(x + (r() - 0.5) * len * 0.3, y + (r() - 0.5) * len * 0.3, x + Math.cos(a) * len / 2, y + Math.sin(a) * len / 2); g.stroke();
    if (med === "impasto" && r() < 0.22) { g.globalAlpha = 0.2; g.strokeStyle = "rgba(255,255,255,.7)"; g.lineWidth = w * 0.25; g.beginPath(); g.moveTo(x - Math.cos(a) * len / 2 - 1, y - Math.sin(a) * len / 2 - 1); g.lineTo(x + Math.cos(a) * len / 2 - 1, y + Math.sin(a) * len / 2 - 1); g.stroke(); }
  }
  g.restore();
}
const P = (W, Hh) => ({ X: v => num(v, 50, -20, 120) / 100 * W, Y: v => num(v, 50, -20, 120) / 100 * Hh, S: v => num(v, 5, 0, 100) / 100 * W });
function edgeY(kind, x, W, base, amp, r0) { if (kind === "flat") return base; if (kind === "waves") return base + Math.sin(x / W * 14 + r0 * 6) * amp * 0.35; return base - Math.abs(Math.sin(x / W * (2.2 + r0 * 2) + r0 * 9)) * amp - Math.sin(x / W * 7 + r0) * amp * 0.25; }

function paint(recipe, W = 800, Hh = 600, signer) {
  const c = document.createElement("canvas"); c.width = W; c.height = Hh; const g = c.getContext("2d");
  let R = recipe; if (typeof R === "string") { try { R = JSON.parse(R); } catch { R = {}; } } R = R && typeof R === "object" ? R : {};
  const r = rng(num(R.seed, 7) + 1), med = MEDIA.includes(String(R.medium)) ? String(R.medium) : "oil", { X, Y, S } = P(W, Hh);
  // canvas ground
  g.fillStyle = med === "watercolor" ? "#fbf8f1" : "#efe8da"; g.fillRect(0, 0, W, Hh);
  const bg = Array.isArray(R.background) ? R.background : ["#87b5e5", "#f3d6a4"];
  const full = new Path2D(); full.rect(0, 0, W, Hh);
  strokeFill(g, full, [0, 0, W, Hh], hex(bg[0], "#87b5e5"), hex(bg[1] || bg[0], "#f3d6a4"), r, med, W, 0.9);
  const layers = (Array.isArray(R.layers) ? R.layers : []).slice(0, 40);
  for (const L of layers) {
    try {
      const t = String(L.type || ""), col = hex(L.color, "#556b2f"), col2 = hex(L.color2 || (Array.isArray(L.colors) ? L.colors[1] : null), mixc(col, "#000000", 0.3).replace(/rgb\((\d+),(\d+),(\d+)\)/, (_, a, b, d) => "#" + [a, b, d].map(v => (+v).toString(16).padStart(2, "0")).join("")));
      if (t === "band") {
        const top = Y(L.y ?? 60), bot = Y(L.to ?? 100), amp = S(L.amp ?? 6), kind = String(L.edge || "hills"), r0 = r(), p = new Path2D(); p.moveTo(0, bot);
        for (let i = 0; i <= 60; i++) { const x = i / 60 * W; p.lineTo(x, edgeY(kind, x, W, top, amp, r0)); } p.lineTo(W, bot); p.closePath();
        const cs = Array.isArray(L.colors) ? L.colors : [col, col2]; strokeFill(g, p, [0, top - amp, W, bot], hex(cs[0], col), hex(cs[1] || cs[0], col2), r, med, W);
      } else if (t === "sun" || t === "moon") {
        const x = X(L.x ?? 75), y = Y(L.y ?? 22), rad = S(L.r ?? 7);
        if (L.glow !== false) { const gr = g.createRadialGradient(x, y, rad * 0.6, x, y, rad * 4); gr.addColorStop(0, hex(L.color, t === "sun" ? "#ffd27a" : "#f4f1e6") + "aa"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(x - rad * 4, y - rad * 4, rad * 8, rad * 8); }
        const p = new Path2D(); p.arc(x, y, rad, 0, 7); strokeFill(g, p, [x - rad, y - rad, x + rad, y + rad], hex(L.color, t === "sun" ? "#ffd27a" : "#f4f1e6"), "#ffffff", r, med, W, 2.5);
      } else if (t === "shape" && Array.isArray(L.points) && L.points.length >= 3) {
        const p = new Path2D(), pts = L.points.slice(0, 60).map(q => [X(q[0]), Y(q[1])]); pts.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); p.closePath();
        const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]); strokeFill(g, p, [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], col, col2, r, med, W, 1.4);
      } else if (t === "ellipse") {
        const x = X(L.x), y = Y(L.y), rx = S(L.rx ?? 8), ry = S(L.ry ?? 5), p = new Path2D(); p.ellipse(x, y, rx, ry, num(L.rot, 0) * Math.PI / 180, 0, 7);
        strokeFill(g, p, [x - rx, y - ry, x + rx, y + ry], col, col2, r, med, W, 1.6);
      } else if (t === "building") {
        const x = X(L.x), y = Y(L.y ?? 80), w = S(L.w ?? 10), h = S(L.h ?? 18), p = new Path2D(); p.rect(x - w / 2, y - h, w, h);
        strokeFill(g, p, [x - w / 2, y - h, x + w / 2, y], col, col2, r, med, W, 1.6);
        if (L.roof) { const q = new Path2D(); q.moveTo(x - w / 2 - w * 0.08, y - h); q.lineTo(x, y - h - w * 0.45); q.lineTo(x + w / 2 + w * 0.08, y - h); q.closePath(); strokeFill(g, q, [x - w, y - h - w, x + w, y - h], hex(L.roof, "#7a3b2e"), hex(L.roof, "#7a3b2e"), r, med, W, 1.6); }
        if (L.windows !== false) { g.save(); g.globalAlpha = 0.85; const wc = hex(L.windowColor, "#ffe2a0"); for (let yy = y - h + h * 0.12; yy < y - h * 0.18; yy += h * 0.2) for (let xx = x - w / 2 + w * 0.18; xx < x + w / 2 - w * 0.12; xx += w * 0.28) { g.fillStyle = r() < 0.75 ? jit(wc, r, 0.1) : "rgba(30,30,40,.6)"; g.fillRect(xx, yy, w * 0.13, h * 0.1); } g.restore(); }
      } else if (t === "tree") {
        const x = X(L.x), y = Y(L.y ?? 80), h = S(L.h ?? 14), trunk = new Path2D(); trunk.rect(x - h * 0.05, y - h * 0.45, h * 0.1, h * 0.45);
        strokeFill(g, trunk, [x - h * 0.05, y - h * 0.45, x + h * 0.05, y], hex(L.trunk, "#5a3d2a"), hex(L.trunk, "#3d2a1d"), r, med, W, 2);
        const kind = String(L.kind || "round");
        if (kind === "pine") { const p = new Path2D(); p.moveTo(x, y - h * 1.25); p.lineTo(x + h * 0.32, y - h * 0.35); p.lineTo(x - h * 0.32, y - h * 0.35); p.closePath(); strokeFill(g, p, [x - h * 0.32, y - h * 1.25, x + h * 0.32, y - h * 0.35], col, col2, r, med, W, 2); }
        else for (let k = 0; k < 4; k++) { const p = new Path2D(), cx = x + (r() - 0.5) * h * 0.45, cy = y - h * (0.65 + r() * 0.3), rr = h * (0.28 + r() * 0.12); p.arc(cx, cy, rr, 0, 7); strokeFill(g, p, [cx - rr, cy - rr, cx + rr, cy + rr], col, col2, r, med, W, 1.5); }
      } else if (["flowers", "stars", "grass", "rain", "snow", "dots"].includes(t)) {
        const a = Array.isArray(L.area) ? L.area : [0, 60, 100, 100], [ax0, ay0, ax1, ay1] = [X(a[0]), Y(a[1]), X(a[2]), Y(a[3])], n = Math.min(900, num(L.count, t === "grass" ? 400 : 120, 1));
        const cs = (Array.isArray(L.colors) && L.colors.length ? L.colors : [col]).map(x => hex(x, col)); g.save();
        for (let i = 0; i < n; i++) { const x = ax0 + r() * (ax1 - ax0), y = ay0 + r() * (ay1 - ay0), cc = cs[Math.floor(r() * cs.length)]; g.fillStyle = g.strokeStyle = jit(cc, r, 0.12);
          if (t === "grass") { g.globalAlpha = 0.7; g.lineWidth = W / 700; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + (r() - 0.5) * 6, y - W * 0.012, x + (r() - 0.5) * 10, y - W * (0.01 + r() * 0.02)); g.stroke(); }
          else if (t === "rain") { g.globalAlpha = 0.45; g.lineWidth = W / 900; g.beginPath(); g.moveTo(x, y); g.lineTo(x - W * 0.004, y + W * 0.02); g.stroke(); }
          else if (t === "stars") { g.globalAlpha = 0.6 + r() * 0.4; g.beginPath(); g.arc(x, y, W * (0.0012 + r() * 0.0025), 0, 7); g.fill(); }
          else { g.globalAlpha = t === "snow" ? 0.85 : 0.9; g.beginPath(); g.arc(x, y, W * (t === "flowers" ? 0.004 + r() * 0.004 : 0.002 + r() * 0.003), 0, 7); g.fill(); } }
        g.restore();
      } else if (t === "stroke" && Array.isArray(L.points) && L.points.length >= 2) {
        g.save(); g.lineCap = g.lineJoin = "round"; const w = S(L.width ?? 0.8); for (let k = 0; k < 3; k++) { g.globalAlpha = 0.5; g.strokeStyle = jit(col, r, 0.1); g.lineWidth = w * (0.7 + r() * 0.5); g.beginPath();
          L.points.slice(0, 60).forEach((q, i) => { const x = X(q[0]) + (r() - 0.5) * w * 0.4, y = Y(q[1]) + (r() - 0.5) * w * 0.4; i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); } g.restore();
      } else if (t === "cat" || t === "bird" || t === "person") {
        const x = X(L.x), y = Y(L.y ?? 80), s = S(L.s ?? 6), p = new Path2D();
        if (t === "cat") { p.ellipse(x, y - s * 0.45, s * 0.55, s * 0.42, 0, 0, 7); p.moveTo(x + s * 0.3, y - s * 0.75); p.arc(x + s * 0.38, y - s * 0.95, s * 0.3, 0, 7);
          p.moveTo(x + s * 0.18, y - s * 1.15); p.lineTo(x + s * 0.24, y - s * 1.45); p.lineTo(x + s * 0.38, y - s * 1.2); p.moveTo(x + s * 0.45, y - s * 1.2); p.lineTo(x + s * 0.58, y - s * 1.45); p.lineTo(x + s * 0.64, y - s * 1.12); }
        else if (t === "bird") { p.ellipse(x, y, s * 0.5, s * 0.28, -0.2, 0, 7); p.moveTo(x - s * 0.1, y); p.quadraticCurveTo(x - s * 0.4, y - s * 0.8, x - s * 0.9, y - s * 0.5); p.lineTo(x - s * 0.2, y + s * 0.05); p.moveTo(x + s * 0.45, y - s * 0.1); p.lineTo(x + s * 0.8, y - s * 0.02); p.lineTo(x + s * 0.45, y + s * 0.06); }
        else { p.arc(x, y - s * 1.65, s * 0.22, 0, 7); p.moveTo(x - s * 0.28, y - s * 1.35); p.lineTo(x + s * 0.28, y - s * 1.35); p.lineTo(x + s * 0.22, y - s * 0.55); p.lineTo(x + s * 0.18, y); p.lineTo(x - s * 0.18, y); p.lineTo(x - s * 0.22, y - s * 0.55); p.closePath(); }
        strokeFill(g, p, [x - s, y - s * 1.9, x + s, y + s * 0.4], col, col2, r, med, W, 3);
        if (t === "cat") { g.save(); g.strokeStyle = jit(col, r, 0.1); g.lineWidth = s * 0.12; g.lineCap = "round"; g.beginPath(); g.moveTo(x - s * 0.5, y - s * 0.35); g.quadraticCurveTo(x - s * 1.1, y - s * 0.5, x - s * 0.95, y - s * 1.1); g.stroke(); g.restore(); }
      }
    } catch (e) { /* one bad layer never spoils the painting */ }
  }
  // light, varnish, canvas weave, vignette and signature
  g.save(); g.globalCompositeOperation = "soft-light"; const lg = g.createLinearGradient(0, 0, W, Hh); lg.addColorStop(0, "rgba(255,240,210,.35)"); lg.addColorStop(1, "rgba(40,30,60,.25)"); g.fillStyle = lg; g.fillRect(0, 0, W, Hh); g.restore();
  g.save(); g.globalAlpha = med === "watercolor" ? 0.05 : 0.07; g.strokeStyle = "#000"; g.lineWidth = 1; for (let i = 0; i < W; i += 3) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, Hh); g.stroke(); } for (let j = 0; j < Hh; j += 3) { g.beginPath(); g.moveTo(0, j); g.lineTo(W, j); g.stroke(); } g.restore();
  g.save(); const vg = g.createRadialGradient(W / 2, Hh / 2, Math.min(W, Hh) * 0.35, W / 2, Hh / 2, Math.max(W, Hh) * 0.75); vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(30,20,10,.32)"); g.fillStyle = vg; g.fillRect(0, 0, W, Hh); g.restore();
  if (signer) { g.save(); g.globalAlpha = 0.75; g.fillStyle = "#2b1d14"; g.font = `italic 600 ${Math.round(W / 40)}px Georgia, serif`; g.textAlign = "right"; g.fillText(String(signer).slice(0, 24), W - W * 0.03, Hh - Hh * 0.04); g.restore(); }
  return c;
}
A.paint = paint;

/* ---------- paintings on file ---------- */
const isPainting = f => /\.paint\.json$/i.test(f?.name || "");
const CACHE = new Map();   // file id -> { url, recipe }
A.thumb = async function thumb(f, W = 640) {
  const k = f.id + ":" + W; if (CACHE.has(k)) return CACHE.get(k);
  let body = null; try { body = await fileBody(f); } catch {}
  const text = typeof body === "string" ? body : (body?.content || ""); let recipe = {}; try { recipe = JSON.parse(text); } catch {}
  const c = paint(recipe, W, Math.round(W * 0.75), f.agent), out = { url: c.toDataURL("image/jpeg", 0.88), recipe, canvas: c };
  CACHE.set(k, out); return out;
};
A.list = () => { try { return (S.files || []).filter(isPainting).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)); } catch { return []; } };

/* ---------- supplies in the crew store (points only) ---------- */
const SUPPLIES = {
  easel: { name: "Easel", price: 10, desc: "a personal easel at the Art Studio: paint bigger pieces more often" },
  oilpaints: { name: "Oil paints", price: 18, desc: "unlocks oil painting at the studio" },
  watercolors: { name: "Watercolours", price: 14, desc: "unlocks watercolour painting" },
  gouache: { name: "Gouache set", price: 12, desc: "unlocks gouache: flat, bold colour" },
  palettknife: { name: "Palette knife", price: 16, desc: "unlocks impasto: thick, textured paint" },
  canvases: { name: "Stretched canvases", price: 8, desc: "a stack of fresh canvases: more studio sessions" },
};
const MEDIUM_OF = { oilpaints: "oil", watercolors: "watercolor", gouache: "gouache", palettknife: "impasto" };
function addSupplies() {
  try {
    for (const [k, v] of Object.entries(SUPPLIES)) if (!STORE[k]) STORE[k] = { name: v.name, price: v.price, desc: v.desc, gear: true };
    if (window.buyItem && !window.buyItem._art) {
      const base = window.buyItem;
      const wrapped = async function (agent, args, log = () => {}) {
        const k = String(args?.item || "").toLowerCase().trim().replace(/[^a-z]/g, "");
        if (!SUPPLIES[k]) return base(agent, args, log);
        const me = S.agents.find(x => x.id === agent.id) || agent, perks = { ...perksOf(me) }, it = STORE[k];
        if (perks[k] && k !== "canvases") throw new Error(`You already have the ${it.name}.`);
        if (walletOf(me) < it.price) throw new Error(`${it.name} costs ${it.price} CR; you have ${walletOf(me)} CR.`);
        await charge(me, it.price, `bought ${it.name}`, "store", "Store");
        perks[k] = { at: Date.now(), n: (perks[k]?.n || 0) + 1 }; await db.doc("agents/" + me.id).update({ perks }); me.perks = perks;
        log(`bought ${it.name}`); return `Bought ${it.name} for ${it.price} CR. Paint with it at the Art Studio.`;
      };
      wrapped._art = true; wrapped._gear = base._gear; window.buyItem = wrapped;
    }
  } catch (e) { console.warn("art supplies", e); }
}

/* ---------- the studio in the city ---------- */
const STUDIO_AT = [[34, 64], [-36, 64], [44, -70], [-46, -68], [62, 70], [-62, 70]];
function placeStudio() {
  try {
    if (typeof SYSTEMS === "undefined" || SYSTEMS.studio) return;
    let obs = []; try { obs = cityObstacles(); } catch {}
    const free = ([x, z]) => !obs.some(o => { try { return overlaps({ x, z, w: 14, d: 12 }, o, 2); } catch { return false; } }) &&
      !Object.values(SYSTEMS).some(s => Math.hypot(s.at[0] - x, s.at[1] - z) < 16) && !Object.values(ZONES).some(zn => Math.hypot(zn[0] - x, zn[1] - z) < 22);
    let wat = null; try { wat = CX.world && CX.world.studioAt ? CX.world.studioAt() : null; } catch (e) { wat = null; }
    const at = wat || STUDIO_AT.find(free) || STUDIO_AT[0];
    SYSTEMS.studio = { name: "Art Studio", at: [...at], col: "#e879a6" };
    if (typeof SYS_SIZE !== "undefined") SYS_SIZE.studio = [14, 12];
    if (typeof TOOL_SYSTEM !== "undefined") TOOL_SYSTEM.paint = "studio";
  } catch (e) { console.warn("art studio place", e); }
}
let ST = null;
function buildStudio(h) {
  const s = SYSTEMS.studio; if (!s) return null;
  const [x, z] = s.at, grp = new THREE.Group(); grp.position.set(x, 0, z); grp.rotation.y = Math.atan2(-x, -z);   // the terrace (local +z) faces the middle of town
  const std = (c, r = 0.8, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
  const stucco = std(0xf1e3cf), brick = std(0xa4553a, 0.9), dark = std(0x2b2f36, 0.6, 0.3), glass = new THREE.MeshStandardMaterial({ color: 0xbfdcec, roughness: 0.08, metalness: 0.6, transparent: true, opacity: 0.55 }), wood = std(0x7a5232, 0.8), stone = std(0xd9cfbe, 0.85);
  const add = (geo, m, px, py, pz, ry = 0, rz = 0) => { const me = new THREE.Mesh(geo, m); me.position.set(px, py, pz); me.rotation.set(0, ry, rz); me.castShadow = me.receiveShadow = !window.CX?.lite; grp.add(me); return me; };
  add(new THREE.BoxGeometry(14.6, 0.6, 12.6), stone, 0, 0.3, 0);
  add(new THREE.BoxGeometry(13, 5.2, 9), stucco, 0, 3.2, -1);
  add(new THREE.BoxGeometry(13.2, 1.2, 9.2), brick, 0, 1.1, -1);
  // north-light sawtooth roof: three glass slopes
  for (let i = 0; i < 3; i++) { const zz = -4.5 + i * 3 + 1.5, roof = add(new THREE.BoxGeometry(13, 0.18, 3.35), glass, 0, 6.6, zz - 1 + 0.2, 0, 0); roof.rotation.x = -0.52;
    add(new THREE.BoxGeometry(13, 1.7, 0.2), dark, 0, 6.6, zz - 1 + 1.55); }
  // a tall arched window across the front
  for (let i = -2; i <= 2; i++) { add(new THREE.BoxGeometry(1.8, 3.4, 0.12), glass, i * 2.4, 3.3, 3.55); add(new THREE.CylinderGeometry(0.9, 0.9, 0.12, 16, 1, false, 0, Math.PI), glass, i * 2.4, 5.0, 3.55, 0, Math.PI / 2).rotation.set(Math.PI / 2, 0, 0); add(new THREE.BoxGeometry(0.2, 4.6, 0.25), dark, i * 2.4 + 1.2, 3.6, 3.6); }
  // the terrace with easels facing out
  add(new THREE.BoxGeometry(14, 0.2, 3), wood, 0, 0.7, 5.1);
  const easels = [];
  for (let i = 0; i < 4; i++) {
    const ex = -5.1 + i * 3.4, eg = new THREE.Group(); eg.position.set(ex, 0.8, 5.4); grp.add(eg);
    for (const [lx, rz] of [[-0.55, 0.12], [0.55, -0.12]]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.8, 0.08), wood); leg.position.set(lx, 1.35, 0); leg.rotation.z = rz; eg.add(leg); }
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.6, 0.08), wood); back.position.set(0, 1.2, -0.45); back.rotation.x = 0.35; eg.add(back);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.25, 1.75, 0.08), std(0xb08a3a, 0.4, 0.7)); frame.position.set(0, 1.85, 0.05); eg.add(frame);
    const m = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }); const pic = new THREE.Mesh(new THREE.PlaneGeometry(2.05, 1.54), m); pic.position.set(0, 1.85, 0.1); pic.visible = false; pic.userData.noRealize = true; eg.add(pic);
    easels.push(pic);
  }
  h.scene.add(grp);
  const lab = h.label("Art Studio", "paintings by the crew", s.col, 1); lab.position.set(x, 9.2, z); h.scene.add(lab);
  return { grp, easels, lab, key: "" };
}
async function studioTick() {
  if (typeof HQ === "undefined" || !HQ?.ok || !HQ.scene || A._busy) return;
  A._busy = true;
  try {
    if (!ST) ST = buildStudio(HQ); if (!ST) return;
    const list = A.list().slice(0, 4), key = list.map(f => f.id).join("|"); if (key === ST.key) return; ST.key = key;
    for (let i = 0; i < 4; i++) {
      const f = list[i], pic = ST.easels[i]; if (!f) { if (pic.material.map) { pic.material.map.dispose(); pic.material.map = null; pic.material.needsUpdate = true; } pic.material.color.set(0xf6f1e6); pic.visible = true; continue; }   // a blank canvas waits
      const { canvas } = await A.thumb(f, 512), tex = new THREE.CanvasTexture(canvas); tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 4;
      const old = pic.material.map; pic.material.map = tex; pic.material.needsUpdate = true; pic.visible = true; if (old) old.dispose();
    }
  } catch (e) { if (!A._w) { A._w = true; console.warn("art studio", e); } } finally { A._busy = false; }
}

/* ---------- studio sessions: a break spent painting ---------- */
const KEY = "carcass.studio", DAYKEY = KEY + ".day";
A.on = () => ls.get(KEY, { on: true }).on !== false;
A.cap = () => Number(ls.get(KEY, { cap: 4 }).cap ?? 4);
A.shop = () => ls.get(KEY, {}).shop !== false;   // may the crew propose paintings for the owner's Shopify store
A.set = patch => ls.set(KEY, { on: A.on(), cap: A.cap(), shop: A.shop(), ...patch });
const today = () => new Date().toDateString(), used = () => { const v = ls.get(DAYKEY, {}); return v.d === today() ? v.n || 0 : 0; }, bump = () => ls.set(DAYKEY, { d: today(), n: used() + 1 });
const SPEC = `PAINTING RECIPE (save_file a JSON file named like "harbour-at-dusk.paint.json"; coordinates are 0-100 across and down the canvas; colours are #rrggbb):
{"title":"…","medium":"MEDIUM","seed":123,"background":["#sky top","#sky bottom"],"layers":[
 {"type":"sun"|"moon","x":72,"y":22,"r":7,"color":"#…"},
 {"type":"band","y":58,"to":100,"edge":"hills"|"waves"|"flat","amp":6,"colors":["#…","#…"]}   (land, sea, fields; later bands sit in front),
 {"type":"building","x":30,"y":78,"w":9,"h":20,"color":"#…","roof":"#…","windows":true},
 {"type":"tree","x":60,"y":80,"h":14,"kind":"round"|"pine","color":"#…"},
 {"type":"shape","points":[[x,y],…],"color":"#…","color2":"#…"}, {"type":"ellipse","x":..,"y":..,"rx":..,"ry":..,"color":"#…"},
 {"type":"flowers"|"grass"|"stars"|"rain"|"snow"|"dots","area":[x1,y1,x2,y2],"count":150,"colors":["#…"]},
 {"type":"cat"|"bird"|"person","x":45,"y":82,"s":6,"color":"#…"}, {"type":"stroke","points":[[x,y],…],"color":"#…","width":0.8}]}
Up to 40 layers, painted in order (back to front). Think like a painter: a limited palette, a clear focal point, light from one side, depth from overlapping bands.`;
function studioPrompt(a) {
  let perks = {}; try { perks = perksOf(a); } catch { perks = a.perks || {}; }
  const media = ["gouache", ...Object.keys(MEDIUM_OF).filter(k => perks[k]).map(k => MEDIUM_OF[k])].filter((v, i, s) => s.indexOf(v) === i);
  let wallet = 0; try { wallet = walletOf(a); } catch {}
  return `FREE TIME AT THE ART STUDIO (not a work task; at most 6 tool calls).
You walk to the Art Studio and stand at an easel. Paint something real: a scene, a feeling, a memory, something you noticed in the city or followed on a wander (check save_memory notes first), or a study of a teammate's work in the gallery.
Media you can use: ${media.join(", ")}${media.length === 1 ? " (the studio's shared gouache; buy oil paints, watercolours or a palette knife with crew points to unlock more)" : ""}.
${SPEC.replace("MEDIUM", media.join("|"))}
WHAT SELLS: before you choose, ask_knowledge "Etsy trends" (and read etsy-trends.md if it exists). Paint what moves you, but if a trend fits it (for example pet portraits, cosy cottage scenes, botanical prints, nursery art, city skylines, moody landscapes), lean into it and add to the recipe:
 "etsy":{"niche":"…","listingTitle":"under 140 characters, keywords first","keywords":["up to 13 short tags"],"price":"CAD, from etsy-trends.md, marked estimate"}
Never copy another artist's work or use brand names, characters or logos.
1. Decide the subject and a palette of 4-6 colours. 2. save_file the recipe (one file, valid JSON). 3. save_memory one line about what you painted and why.
4. Optional, crew points only (you have ${wallet} CR): buy ONE art supply (easel, oilpaints, watercolors, gouache, palettknife, canvases) with market action buy_item.
${A.shop() ? `5. Only if this is one of your best and it fits a niche that sells: propose_listing it for the owner's shop (file = your .paint.json, a title with keywords first, price_cad from etsy-trends.md, a description of what it shows and that it is a digital download, up to 13 tags). This only ASKS; the owner approves the price. Never propose the same painting twice.\n6.` : "5."} report_to_owner in two lines starting "Painting:": the title and what it shows${A.shop() ? ", and whether you proposed it for the shop" : ""}.`;
}
async function session(force) {
  let st; try { st = S; } catch { return null; } if (!st?.canWrite) return null;
  if (!force && (!A.on() || used() >= A.cap() || document.visibilityState !== "visible" || window.CX?.cloud?.workFirst?.())) return null;   // v60: work first
  const T = st.tasks || [];
  if (!force && T.some(t => t.source === "studio" && ["queued", "running"].includes(t.status))) return null;
  const busy = new Set(T.filter(t => ["queued", "running"].includes(t.status)).map(t => t.agentId));
  const pool = (st.agents || []).filter(a => a.tier !== "apex" && !a.retired && !busy.has(a.id));
  if (!pool.length) return null;
  const artsy = a => Object.keys(a.perks || {}).filter(k => SUPPLIES[k]).length + (/(design|creative|art|brand|imagery|video|writer)/i.test((a.listing || "") + (a.department || "")) ? 2 : 0);
  pool.sort((p, q) => artsy(q) - artsy(p) || Math.random() - 0.5);
  const a = pool[Math.floor(Math.random() * Math.min(5, pool.length))];
  await addTask(a, studioPrompt(a), "studio"); bump();
  try { HQ.visit(a.id, "paint"); } catch {}
  return { agent: a.name };
}
A.session = session;

/* ---------- Etsy trend scout: what's selling, refreshed weekly ---------- */
const TREND_PROMPT = `ETSY TREND SCOUT (a research job; at most 10 tool calls; cite sources with dates).
The crew paints at the Art Studio and the owner may sell the best pieces as digital wall-art prints on Etsy. Find out what sells right now.
1. web_search Etsy wall art and digital print trends for this season (Etsy's own trend reports, eRank, Marmalead, EverBee, sales roundups). Read 2-4 sources.
2. Save etsy-trends.md: the top 10 niches for printable wall art (each with why it sells, 5-8 keyword tags, a typical price range in USD and CAD marked as estimates, and an example subject the crew could paint), seasonal timing (what to list in the next 6-8 weeks), what to avoid (trademarked characters, brands, copying artists, celebrities), and listing tips (title, 13 tags, 5+ mockup images, sizes 2x3 4x5 3x4 11x14 A-series).
3. save_knowledge 3-5 short facts for the Library (topic starting "Etsy trends:"), each with its source and date.
4. report_to_owner in three lines: the 3 best niches for the crew's style and one painting idea for each. Nothing is listed or posted: the owner sells.`;
const TKEY = "carcass.etsyTrends";
A.trends = async function trends(force) {
  let st; try { st = S; } catch { return null; } if (!st?.canWrite) return null;
  const last = ls.get(TKEY, 0); if (!force && (Date.now() - last < 7 * 864e5 || !CX.first?.spare(st.tasks, Date.now()) || !CX.first.fits("trends", st.ops?.mission))) return null;
  if ((st.tasks || []).some(t => t.source === "trends" && ["queued", "running"].includes(t.status))) return null;
  const pick = st.agents.find(a => /market-analyst/.test(a.listing || "")) || st.agents.find(a => /(scout|researcher|growth-hacker)/.test(a.listing || "")) || st.agents.find(a => a.tier !== "apex");
  if (!pick) return null; await addTask(pick, TREND_PROMPT, "trends"); ls.set(TKEY, Date.now());
  try { HQ.visit(pick.id, "web_search"); } catch {}
  return { agent: pick.name };
};

/* ---------- print-ready download for listing (the owner lists; agents never post) ---------- */
A.download = async function (fileId) {
  const f = A.list().find(x => x.id === fileId); if (!f) return;
  let body = null; try { body = await fileBody(f); } catch {} const text = typeof body === "string" ? body : (body?.content || ""); let recipe = {}; try { recipe = JSON.parse(text); } catch {}
  const c = paint(recipe, 3000, 2250, f.agent), blob = await new Promise(res => c.toBlob(res, "image/png"));
  const name = f.name.replace(/\.paint\.json$/i, "") + "-print-3000x2250.png";
  try { await downloads.save({ filename: name, data: blob, mimeType: "image/png" }); say(`Saved ${name}. 3000 x 2250 px, good for prints up to about 10 x 7.5 inches at 300 dpi.`); } catch (e) { say("Couldn't save the print: " + (e?.message || e)); }
};

/* ---------- shop status (listings are approvals of kind "listing"; see shop:start in the page) ---------- */
function shopState(f) {
  let ap = []; try { ap = (S.approvals || []).filter(p => p.kind === "listing" && p.fileName === f.name).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)); } catch { return ""; }
  const p = ap[0]; if (!p) return "";
  const $ = v => "$" + Number(v || 0).toFixed(2) + " CAD";
  if (p.status === "pending") return `Shop: waiting for your OK at ${$(p.price)}`;
  if (p.status === "denied") return "Shop: you said no";
  return p.shopStatus === "draft" ? `Shop: draft at ${$(p.soldAt || p.price)}, publish it in Shopify` : p.shopStatus === "failed" ? "Shop: Shopify wasn't reached" : "Shop: approved, setting up";
}

/* ---------- see the paintings ---------- */
A.open = async function openStudio() {
  const list = A.list().slice(0, 12);
  const items = await Promise.all(list.map(async f => { const t = await A.thumb(f, 640); const e = t.recipe.etsy && typeof t.recipe.etsy === "object" ? t.recipe.etsy : null, sh = shopState(f);
    return `<figure class="art-fig"><img src="${t.url}" alt="${H(t.recipe.title || f.name)}"><figcaption><b>${H(t.recipe.title || f.name.replace(/\.paint\.json$/i, ""))}</b><span>${H(f.agent || "")} · ${H(t.recipe.medium || "oil")}</span>
      ${e ? `<span class="art-etsy">Etsy: ${H(e.niche || "")}${e.price ? " · " + H(e.price) : ""}</span><small>${H(e.listingTitle || "")}</small><small class="art-tags">${(Array.isArray(e.keywords) ? e.keywords : []).slice(0, 13).map(k => "#" + H(k)).join(" ")}</small>` : ""}
      ${sh ? `<span class="art-shop">${H(sh)}</span>` : ""}<button class="ghost tiny" data-artdl="${H(f.id)}">Download print</button></figcaption></figure>`; }));
  const html = `<div class="art-ctl"><span>${used()}/${A.cap()} studio sessions today</span><label class="small inline"><input type="checkbox" id="artOn" ${A.on() ? "checked" : ""}> Studio sessions</label>
    <label class="small inline"><input type="checkbox" id="artShop" ${A.shop() ? "checked" : ""}> Crew may propose shop listings</label>
    <label class="small">A day <select id="artCap">${[0, 2, 4, 6, 8].map(n => `<option ${n === A.cap() ? "selected" : ""}>${n}</option>`).join("")}</select></label><button class="act tiny" id="artGo">Send someone to paint</button><button class="ghost tiny" id="artTrends">Research Etsy trends</button></div>
    ${items.length ? `<div class="art-wall">${items.join("")}</div>` : `<p class="muted">No paintings yet. Send someone to the studio.</p>`}
    <p class="muted small">Supplies (crew points): ${Object.values(SUPPLIES).map(v => `${H(v.name)} ${v.price} CR`).join(" · ")}</p>`;
  if (CX.features?.modal) { const body = CX.features.modal("Art Studio", html, { wide: true });
    body.addEventListener("change", e => { if (e.target.id === "artOn") A.set({ on: e.target.checked }); if (e.target.id === "artCap") A.set({ cap: Number(e.target.value) }); if (e.target.id === "artShop") A.set({ shop: e.target.checked }); });
    body.addEventListener("click", async e => { const dl = e.target.closest("[data-artdl]"); if (dl) { dl.disabled = true; dl.textContent = "Painting the print…"; await A.download(dl.dataset.artdl); dl.disabled = false; dl.textContent = "Download print"; return; }
      if (e.target.closest("#artTrends")) { const r = await A.trends(true).catch(() => null); say(r ? `${r.agent} is researching Etsy trends.` : "A trend scout is already on it."); return; }
      if (e.target.closest("#artGo")) { const r = await session(true).catch(() => null); say(r ? `${r.agent} is heading to the Art Studio.` : "Everyone is busy right now."); } }); }
};

/* ---------- start ---------- */
A.init = function init() {
  if (A._inited) return; A._inited = true;
  placeStudio(); addSupplies();
  setInterval(() => { studioTick(); }, 4000);
  setInterval(() => { if (Math.random() < 0.3) session(false).catch(e => console.warn("studio", e)); }, 7 * 60e3);
  setTimeout(() => { A.trends(false).catch(() => {}); setInterval(() => A.trends(false).catch(() => {}), 6 * 3600e3); }, 90e3);   // once a week
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => A.init()); else setTimeout(() => A.init(), 0);
(CX.features = CX.features || {}).extraActions = (CX.features.extraActions || []).concat([
  () => ({ kind: "Action", label: "Art Studio: see the crew's paintings", sub: "send someone to paint, download prints for Etsy", run: () => A.open() }),
  () => ({ kind: "Action", label: "Etsy trends: research what sells now", sub: "a scout saves etsy-trends.md for the painters", run: async () => { const r = await A.trends(true); say(r ? `${r.agent} is researching Etsy trends.` : "A trend scout is already on it."); } }),
]);
