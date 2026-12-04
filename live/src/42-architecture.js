// 42-architecture.js: architectural styles on top of the glass towers (v40).
// Five styles, chosen per department (outer districts get a stable mix):
//  deco         stepped setbacks, corner fins and a gold spire (the HQ)
//  gothic       corner pinnacles, buttress ribs and a tall ribbed spire
//  modern       a cantilevered roof slab, a roof garden with trees, sun fins and a lit crown band
//  beaux        a slate mansard roof, a heavy cornice and copper-domed corner turrets
//  classical    a columned portico with a pediment, grand steps, and a copper dome with a lantern
// Pieces sit on top of and in front of the page's towers (CX.towers) and follow their height as teams level up.
// Lite mode (phones) keeps the crowns and roofs and skips columns, fins and trees.
const CX = window.CX = window.CX || {};
const AR = CX.arch = CX.arch || {};
const BW = 13, BD = 10;   // district building footprint (41-towers.js)
const STYLE_OF = { command: "deco", research: "gothic", product: "modern", marketing: "beaux", finance: "classical" };
const STYLES = ["deco", "classical", "beaux", "gothic", "modern"];
const hash = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
let M = null;
function mats() {
  if (M) return M;
  const std = (c, r = 0.8, m = 0, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, ...extra });
  return M = { stone: std(0xe6ddca, 0.85), marble: std(0xf2efe8, 0.45), copper: std(0x5fa391, 0.5, 0.35), gold: std(0xd6aa45, 0.28, 1), slate: std(0x353d4a, 0.7),
    dark: std(0x262c36, 0.6, 0.2), leaf: std(0x3f8150, 0.9), trunk: std(0x5a4030, 0.9), soil: std(0x4a3a2c, 1), glow: new THREE.MeshBasicMaterial({ color: 0xffe7b0, toneMapped: false }) };
}
const G = {}; const geo = (k, f) => G[k] ||= f();
// pieces are collected per material and merged into one mesh each, so a whole building costs a handful of draw calls
const _o = new THREE.Object3D();
function piece(grp, g, m, x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rz = 0) {
  _o.position.set(x, y, z); _o.scale.set(sx, sy, sz); _o.rotation.set(0, ry, rz); _o.updateMatrix();
  const B = grp.userData.parts ||= new Map(); if (!B.has(m)) B.set(m, []); B.get(m).push([g, _o.matrix.clone()]);
}
function merge(list) {
  const parts = list.map(([g, mx]) => { const q = g.index ? g.toNonIndexed() : g.clone(); q.applyMatrix4(mx); return q; });
  const n = parts.reduce((t, q) => t + q.attributes.position.count, 0), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
  for (const q of parts) { pos.set(q.attributes.position.array, o * 3); nor.set(q.attributes.normal.array, o * 3); o += q.attributes.position.count; q.dispose(); }
  const out = new THREE.BufferGeometry(); out.setAttribute("position", new THREE.BufferAttribute(pos, 3)); out.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); out.computeBoundingSphere(); return out;
}
function finish(grp) {
  const lite = !!window.CX?.lite;
  for (const [m, list] of grp.userData.parts || []) { const mesh = new THREE.Mesh(merge(list), m); mesh.castShadow = !lite; mesh.receiveShadow = !lite; grp.add(mesh); }
  delete grp.userData.parts; return grp;
}
// the facade on all four sides: a stone base, a band at every floor, pilasters (or buttresses) and a cornice
function facade(grp, style, w, d, H) {
  if (style === "modern") return;
  const m = mats(), lite = !!window.CX?.lite, mat = style === "classical" ? m.marble : m.stone;
  piece(grp, box(), mat, 0, 0.5, 0, w + 0.7, 1.0, d + 0.7);   // base
  piece(grp, box(), mat, 0, H - 0.2, 0, w + 0.9, 0.45, d + 0.9);   // cornice
  if (lite) return;
  for (let y = 3.2; y < H - 1; y += 3.2) for (const [x, z, sx, sz] of [[0, d / 2 + 0.06, w + 0.2, 0.14], [0, -d / 2 - 0.06, w + 0.2, 0.14], [w / 2 + 0.06, 0, 0.14, d + 0.2], [-w / 2 - 0.06, 0, 0.14, d + 0.2]])
    piece(grp, box(), mat, x, y, z, sx, 0.22, sz);
  const deep = style === "gothic" ? 0.6 : style === "deco" ? 0.35 : 0.22, wide = style === "gothic" ? 0.45 : style === "deco" ? 0.28 : 0.55;
  for (const [len, axis, off] of [[w, "x", d / 2], [w, "x", -d / 2], [d, "z", w / 2], [d, "z", -w / 2]]) {
    const n = Math.max(2, Math.round(len / 2.6));
    for (let i = 0; i <= n; i++) { const t = -len / 2 + i * len / n, sgn = Math.sign(off), pz = off + sgn * deep / 2;
      if (axis === "x") piece(grp, box(), mat, t, H / 2, pz, wide, H, deep); else piece(grp, box(), mat, pz, H / 2, t, deep, H, wide); }
  }
}
const box = () => geo("box", () => new THREE.BoxGeometry(1, 1, 1));
const cyl = (n = 16) => geo("cyl" + n, () => new THREE.CylinderGeometry(1, 1, 1, n));
const cone = (n = 12) => geo("cone" + n, () => new THREE.ConeGeometry(1, 1, n));
const dome = () => geo("dome", () => new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2));
const ball = () => geo("ball", () => new THREE.SphereGeometry(1, 10, 8));
const prism = () => geo("prism", () => { const sh = new THREE.Shape(); sh.moveTo(-0.5, 0); sh.lineTo(0.5, 0); sh.lineTo(0, 1); sh.lineTo(-0.5, 0);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: false }); g.translate(0, 0, -0.5); return g; });   // a gable: base 1 wide on y = 0, apex at y = 1, 1 deep
const mansard = () => geo("mansard", () => { const g = new THREE.CylinderGeometry(0.62, 0.72, 1, 4, 1); g.rotateY(Math.PI / 4); return g; });

// fx, fz: unit vector pointing out of the front (entrance) face
function build(style, w, d, H, fx, fz, hex) {
  const m = mats(), grp = new THREE.Group(), lite = !!window.CX?.lite, top = H;
  facade(grp, style, w, d, H);
  const front = (off, along) => [fx * off + (fz ? along : 0), fz * off + (fx ? along : 0)];   // a point off the front face, slid along it
  const fw = fx ? d : w, ry = fx ? Math.PI / 2 : 0;   // the front face's width and the rotation that lines a piece up with it
  if (style === "deco") {
    piece(grp, box(), m.stone, 0, top + 0.6, 0, w * 0.82, 1.2, d * 0.82);
    piece(grp, box(), m.stone, 0, top + 1.9, 0, w * 0.6, 1.4, d * 0.6);
    piece(grp, box(), m.stone, 0, top + 3.2, 0, w * 0.38, 1.2, d * 0.38);
    piece(grp, box(), m.gold, 0, top + 3.85, 0, w * 0.4, 0.1, d * 0.4);
    piece(grp, cone(8), m.gold, 0, top + 3.8 + Math.max(3, H * 0.22) / 2, 0, 0.55, Math.max(3, H * 0.22), 0.55);
    if (!lite) for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { piece(grp, box(), m.stone, sx * (w / 2 + 0.05), H / 2 + 0.6, sz * (d / 2 + 0.05), 0.42, H + 1.2, 0.42); piece(grp, cone(4), m.gold, sx * (w / 2 + 0.05), H + 1.55, sz * (d / 2 + 0.05), 0.32, 0.7, 0.32, Math.PI / 4); }
    if (!lite) for (let i = -2; i <= 2; i++) { const [x, z] = front(0.08 + (fz ? d : w) / 2, i * fw * 0.17); piece(grp, box(), m.stone, x, H / 2, z, fx ? 0.2 : 0.22, H, fz ? 0.2 : 0.22); }
  } else if (style === "gothic") {
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      piece(grp, box(), m.stone, sx * w / 2, top + 0.9, sz * d / 2, 0.9, 1.8, 0.9);
      piece(grp, cone(8), m.slate, sx * w / 2, top + 1.8 + 1.6, sz * d / 2, 0.55, 3.2, 0.55);
      piece(grp, ball(), m.gold, sx * w / 2, top + 5.1, sz * d / 2, 0.14, 0.14, 0.14);
    }
    piece(grp, box(), m.stone, 0, top + 0.5, 0, w * 0.55, 1, d * 0.55);
    piece(grp, cone(8), m.slate, 0, top + 1 + Math.max(4, H * 0.32) / 2, 0, w * 0.2, Math.max(4, H * 0.32), w * 0.2);
    piece(grp, ball(), m.gold, 0, top + 1.1 + Math.max(4, H * 0.32), 0, 0.2, 0.2, 0.2);
    if (!lite) for (let i = -2; i <= 2; i++) for (const s of [1, -1]) { const along = i * fw * 0.2, [x, z] = [fx ? s * (w / 2 + 0.25) : along, fz ? s * (d / 2 + 0.25) : along]; piece(grp, box(), m.stone, fx ? along * 0 + x : x, H / 2, fz ? z : z, fx ? 0.5 : 0.3, H, fz ? 0.5 : 0.3); }
  } else if (style === "modern") {
    piece(grp, box(), m.dark, 0, top + 0.45, 0, w + 3, 0.35, d + 3);
    piece(grp, box(), m.glow, 0, top + 0.2, 0, w + 0.3, 0.12, d + 0.3);
    piece(grp, box(), m.soil, 0, top + 0.7, 0, w * 0.75, 0.2, d * 0.6);
    piece(grp, box(), m.leaf, 0, top + 0.82, 0, w * 0.72, 0.06, d * 0.57);
    if (!lite) for (const [x, z] of [[-w * 0.25, -d * 0.15], [w * 0.22, d * 0.12], [0, -d * 0.2], [-w * 0.1, d * 0.18]]) { piece(grp, cyl(6), m.trunk, x, top + 1.25, z, 0.08, 0.9, 0.08); piece(grp, ball(), m.leaf, x, top + 1.9, z, 0.7, 0.7, 0.7); }
    if (!lite) for (let i = -4; i <= 4; i++) { const [x, z] = front(0.35 + (fz ? d : w) / 2, i * fw * 0.105); piece(grp, box(), m.dark, x, H / 2, z, fx ? 0.5 : 0.08, H, fz ? 0.5 : 0.08); }
  } else if (style === "beaux") {
    piece(grp, box(), m.stone, 0, top + 0.25, 0, w + 0.8, 0.5, d + 0.8);
    piece(grp, box(), m.stone, 0, top + 0.6, 0, w + 0.4, 0.2, d + 0.4);
    piece(grp, mansard(), m.slate, 0, top + 0.7 + 1.4, 0, w * 1.05, 2.8, d * 1.05);
    piece(grp, box(), m.copper, 0, top + 3.55, 0, w * 0.62, 0.15, d * 0.62);
    if (!lite) for (let i = -2; i <= 2; i++) { const [x, z] = front(0.1 + (fz ? d : w) / 2 + 0.1, i * fw * 0.17); piece(grp, box(), m.slate, x, top + 2, z, fx ? 0.5 : 0.9, 0.9, fz ? 0.5 : 0.9); }
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { piece(grp, cyl(12), m.stone, sx * (w / 2 + 0.2), top + 1.5, sz * (d / 2 + 0.2), 0.9, 3, 0.9); piece(grp, dome(), m.copper, sx * (w / 2 + 0.2), top + 3, sz * (d / 2 + 0.2), 0.95, 1.1, 0.95); piece(grp, cone(8), m.gold, sx * (w / 2 + 0.2), top + 4.3, sz * (d / 2 + 0.2), 0.1, 0.5, 0.1); }
  } else {   // classical
    const r = Math.min(w, d) * 0.3;
    piece(grp, box(), m.stone, 0, top + 0.3, 0, w + 0.5, 0.6, d + 0.5);
    piece(grp, cyl(20), m.marble, 0, top + 0.6 + 0.9, 0, r * 1.05, 1.8, r * 1.05);
    if (!lite) for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; piece(grp, cyl(8), m.marble, Math.cos(a) * r * 1.12, top + 1.5, Math.sin(a) * r * 1.12, 0.12, 1.8, 0.12); }
    piece(grp, dome(), m.copper, 0, top + 2.4, 0, r * 1.05, r * 0.95, r * 1.05);
    piece(grp, cyl(10), m.marble, 0, top + 2.4 + r * 0.95 + 0.4, 0, 0.45, 0.8, 0.45);
    piece(grp, cone(10), m.gold, 0, top + 2.4 + r * 0.95 + 1.1, 0, 0.18, 0.7, 0.18);
    // the portico on the entrance side
    const off = (fz ? d : w) / 2 + 1.7, pw = fw * 0.78, ch = Math.min(7.5, Math.max(4.5, H * 0.45)), n = lite ? 0 : 6;
    for (let i = 0; i < n; i++) { const along = -pw / 2 + i * pw / (n - 1), [x, z] = front(off, along); piece(grp, cyl(12), m.marble, x, ch / 2 + 0.6, z, 0.32, ch, 0.32); }
    { const [x, z] = front(off, 0); piece(grp, box(), m.marble, x, ch + 0.95, z, fx ? 1.4 : pw + 1, 0.7, fz ? 1.4 : pw + 1); piece(grp, prism(), m.marble, x, ch + 1.3, z, pw + 1, 1.8, 1.3, ry); }
    for (let s = 0; s < 3; s++) { const [x, z] = front(off + 0.4 + s * 0.45, 0); const sh = (3 - s) * 0.2; piece(grp, box(), m.stone, x, sh / 2, z, fx ? 0.9 : pw + 1.6 - s * 0.2, sh, fz ? 0.9 : pw + 1.6 - s * 0.2); }
  }
  return finish(grp);
}

const DONE = new Map();   // tower id -> { key, grp }
function frontOf(id, rec) {
  if (rec.district) { const x = rec.x, z = rec.z, ex = Math.abs(x) >= Math.abs(z); return ex ? [-Math.sign(x) || 1, 0] : [0, -Math.sign(z) || 1]; }
  return [0, rec.z < 4 ? 1 : -1];
}
function tick() {
  if (typeof HQ === "undefined" || !HQ?.ok || !HQ.towers || !HQ.scene) return;
  const box3 = new THREE.Box3(), size = new THREE.Vector3();
  for (const [id, rec] of Object.entries(HQ.towers)) {
    const isDistrict = !rec.grp?.children?.length;   // districts are empty groups drawn by shared instanced meshes
    rec.district = isDistrict;
    if (isDistrict && !rec.open) { const old = DONE.get(id); if (old) { HQ.scene.remove(old.grp); DONE.delete(id); } continue; }
    let w = BW, d = BD, H = Math.max(3.4, +rec.grp.scale.y || 4);
    if (!isDistrict) { box3.setFromObject(rec.grp); box3.getSize(size); w = size.x; d = size.z; H = size.y; }
    const x = rec.grp.position.x, z = rec.grp.position.z, style = STYLE_OF[id] || STYLES[hash(id) % STYLES.length], lite = !!window.CX?.lite;
    const key = [x.toFixed(1), z.toFixed(1), H.toFixed(1), w.toFixed(1), d.toFixed(1), style, lite].join("|"), old = DONE.get(id);
    if (old && old.key === key) continue;
    if (old) HQ.scene.remove(old.grp);
    const [fx, fz] = frontOf(id, { x, z, district: isDistrict });
    const grp = build(style, w, d, H, fx, fz, rec.hex); grp.position.set(x, 0, z); grp.name = "cx-arch-" + id; HQ.scene.add(grp);
    DONE.set(id, { key, grp });
  }
}
/* the civic buildings (Treasury, Town Hall, Stock Exchange, Library...) get the same treatment */
const SYS_STYLE = { exchange: "classical", treasury: "classical", library: "classical", townhall: "beaux", post: "beaux", academy: "gothic", canteen: "deco", forum: "deco", workshop: "modern", quantum: "modern" };
const SYS_H = {};
function sysHeight(k, x, z, w, d) {   // the tallest thing standing on the building's footprint (the page draws them; this only measures)
  if (SYS_H[k] && SYS_H[k].x === x && SYS_H[k].z === z) return SYS_H[k].h;
  const b = new THREE.Box3(), c = new THREE.Vector3(), sz = new THREE.Vector3(); let h = 0;
  for (const o of HQ.scene.children) {
    if (!o.isMesh && !o.isGroup) continue; if (/^cx-(arch|tower|district)/.test(o.name || "")) continue;
    b.setFromObject(o); if (b.isEmpty()) continue; b.getCenter(c); b.getSize(sz);
    if (Math.abs(c.x - x) < w / 2 && Math.abs(c.z - z) < d / 2 && sz.x < w * 1.6 && sz.z < d * 1.6 && b.max.y < 30) h = Math.max(h, b.max.y);
  }
  SYS_H[k] = { x, z, h: h || 6 }; return SYS_H[k].h;
}
function civic() {
  if (typeof SYSTEMS === "undefined" || typeof SYS_SIZE === "undefined") return;
  for (const [k, st] of Object.entries(SYS_STYLE)) {
    const s = SYSTEMS[k], size = SYS_SIZE[k]; if (!s || !size) continue;
    const [x, z] = s.at, [w, d] = size, H = sysHeight(k, x, z, w, d), lite = !!window.CX?.lite, id = "sys-" + k;
    const key = [x, z, H.toFixed(1), w, d, st, lite].join("|"), old = DONE.get(id); if (old && old.key === key) continue; if (old) HQ.scene.remove(old.grp);
    const ex = Math.abs(x) >= Math.abs(z), fx = ex ? -Math.sign(x) || 1 : 0, fz = ex ? 0 : -Math.sign(z) || 1;
    const grp = build(st, w, d, H, fx, fz, s.col); grp.position.set(x, 0, z); grp.name = "cx-arch-" + id; HQ.scene.add(grp); DONE.set(id, { key, grp });
  }
}
AR.styleOf = id => STYLE_OF[id] || STYLES[hash(id) % STYLES.length];
AR.refresh = () => { for (const v of DONE.values()) try { HQ.scene.remove(v.grp); } catch {} DONE.clear(); tick(); };
function start() { setInterval(() => { try { tick(); civic(); } catch (e) { if (!AR._warned) { AR._warned = true; console.warn("CX arch", e); } } }, 1200); }
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
