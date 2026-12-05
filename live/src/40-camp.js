// 40-camp.js · CX.camp: the camp's mid-rise blocks and its streets (see CONTRACT.md, CX.camp).
// hut() only records a footprint. All blocks are built in one go as merged geometry (six draw calls for every hut
// together, facade UVs baked per wall so windows line up with floors and never stretch) by streetscape(), which the
// page calls once after every hut(), or by a microtask if streetscape() never runs. Both builds are idempotent.
// Street furniture is instanced: one draw call per part for the whole camp.
const CX = window.CX = window.CX || {};
const camp = CX.camp = CX.camp || {};

const FH = 3.2, HUT_L = 12, HUT_D = 3.4;            // storey height; hut footprint, long side along x
const WALK = 3, KERB = 0.2, TOP = 0.15;              // sidewalk width, kerb width, sidewalk surface height
const MAIN_HALF = 4.5, RING_HALF = 3.5, EW_Z = 4;    // half widths of the main streets and ring roads; the east-west street's z
const ST = new WeakMap();

const state = HQ => { let s = ST.get(HQ); if (!s) ST.set(HQ, s = { huts: [], queued: false, hutsBuilt: false, streetsBuilt: false, M: null }); return s; };
const warn = (what, e) => { try { console.warn("CX camp " + what, e); } catch (_) { /* no console */ } };
const lin = hex => new THREE.Color(hex).convertSRGBToLinear();
const std = o => { const m = new THREE.MeshStandardMaterial(o); m.userData.cx = true; return m; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function rng(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const mix32 = n => { let h = Math.imul((n | 0) + 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return (h ^ h >>> 16) >>> 0; };
const nz3 = (x, y, z) => Math.sin(x * 1.9 + Math.sin(y * 2.3)) * Math.cos(z * 1.7 + Math.sin(x * 1.3)) * Math.sin(y * 2.1 + z * 0.9);

let _q = null, _e = null, _p = null, _s = null;
function mat(x = 0, y = 0, z = 0, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {   // a TRS matrix (rotation order YXZ)
  if (!_q) { _q = new THREE.Quaternion(); _e = new THREE.Euler(); _p = new THREE.Vector3(); _s = new THREE.Vector3(); }
  _e.set(rx, ry, rz, "YXZ"); _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
}

// Merges many small geometries (already placed) into one BufferGeometry: positions, normals, uvs, optional colours.
class Batch {
  constructor(colors) { this.p = []; this.n = []; this.u = []; this.c = colors ? [] : null; this.i = []; this.v = 0; }
  // o.world = [tileX, tileY]: box-projected world UVs in tiles; o.uv = [su, sv]: scale the source uvs; o.color / o.colorFn
  push(g, m, o = {}) {
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, I = g.index;
    const nm = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3(), n = new THREE.Vector3(), w = o.world, us = o.uv;
    for (let k = 0; k < P.count; k++) {
      v.fromBufferAttribute(P, k).applyMatrix4(m); n.fromBufferAttribute(N, k).applyMatrix3(nm).normalize();
      this.p.push(v.x, v.y, v.z); this.n.push(n.x, n.y, n.z);
      if (w) {
        const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
        if (ay >= ax && ay >= az) this.u.push(v.x / w[0], v.z / w[1]); else if (ax >= az) this.u.push(v.z / w[0], v.y / w[1]); else this.u.push(v.x / w[0], v.y / w[1]);
      } else if (U) this.u.push(U.getX(k) * (us ? us[0] : 1), U.getY(k) * (us ? us[1] : 1));
      else this.u.push(0, 0);
      if (this.c) { const c = o.colorFn ? o.colorFn(v, n) : o.color; this.c.push(c ? c.r : 1, c ? c.g : 1, c ? c.b : 1); }
    }
    if (I) for (let k = 0; k < I.count; k++) this.i.push(I.getX(k) + this.v);
    else for (let k = 0; k < P.count; k++) this.i.push(k + this.v);
    this.v += P.count; g.dispose(); return this;
  }
  box(x, y, z, w, h, d, o, ry = 0) { return this.push(new THREE.BoxGeometry(w, h, d), mat(x, y, z, ry), o); }
  // a vertical rectangle facing (nx, nz), centred on (cx, cz), w wide, from y0 to y1, uvs u0..u1 x v0..v1
  quad(cx, cz, nx, nz, w, y0, y1, u0, u1, v0, v1, c) {
    const rx = nz * w / 2, rz = -nx * w / 2, b = this.v;
    this.p.push(cx - rx, y0, cz - rz, cx + rx, y0, cz + rz, cx + rx, y1, cz + rz, cx - rx, y1, cz - rz);
    for (let k = 0; k < 4; k++) { this.n.push(nx, 0, nz); if (this.c) this.c.push(c ? c.r : 1, c ? c.g : 1, c ? c.b : 1); }
    this.u.push(u0, v0, u1, v0, u1, v1, u0, v1); this.i.push(b, b + 1, b + 2, b, b + 2, b + 3); this.v += 4; return this;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.u, 2));
    if (this.c) g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i); g.computeBoundingSphere(); return g;
  }
}

// ---------- textures and materials ----------
function texGet(name) {
  try { const t = window.CX?.tex?.get?.(name); if (!t || !t.isTexture) return null;
    if (t.repeat.x !== 1 || t.repeat.y !== 1 || t.offset.x || t.offset.y) {   // our UVs carry the tiling: use a 1:1 copy (r128 clone() drops userData)
      const c = t.clone(); c.userData = { ...(t.userData || {}) }; c.repeat.set(1, 1); c.offset.set(0, 0); c.needsUpdate = true; return c; }
    return t; } catch (e) { return null; }
}
const tileOf = (t, fb) => { const u = t?.userData?.tile; return Array.isArray(u) && u[0] > 0 && u[1] > 0 ? u : fb; };

function canvasTex(kind) {   // plain stand-ins used only when CX.tex is missing
  const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"), r = rng(kind.length * 7919 + kind.charCodeAt(0));
  const grain = (n, a) => { for (let k = 0; k < n; k++) { const v = r() < 0.5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},${(a * r()).toFixed(3)})`; g.fillRect(r() * 256, r() * 256, 1 + r() * 2, 1 + r() * 2); } };
  const P = 256 / 3, Q = 256 / 3.2;
  const glass = (y0, y1) => { const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, "#8a99a6"); gr.addColorStop(0.45, "#4d5a66"); gr.addColorStop(1, "#29323b"); return gr; };
  let tile = [3, 3.2];
  if (kind === "res") {
    g.fillStyle = "#d3cbbd"; g.fillRect(0, 0, 256, 256); grain(2600, 0.08);
    const ww = 1.4 * P, wh = 1.55 * Q, x0 = (256 - ww) / 2, y0 = (3.2 - 0.9 - 1.55) * Q;
    g.fillStyle = "rgba(0,0,0,.16)"; g.fillRect(x0 - 6, y0 - 7, ww + 12, 8);
    g.fillStyle = "#ebe8e1"; g.fillRect(x0 - 5, y0 - 5, ww + 10, wh + 10); g.fillStyle = glass(y0, y0 + wh); g.fillRect(x0, y0, ww, wh);
    g.fillStyle = "#ebe8e1"; g.fillRect(x0 + ww / 2 - 2.5, y0, 5, wh); g.fillRect(x0, y0 + wh * 0.28, ww, 4);
    g.fillStyle = "#bdb6a9"; g.fillRect(x0 - 9, y0 + wh + 5, ww + 18, 6);
  } else if (kind === "off") {
    g.fillStyle = "#aeb2b4"; g.fillRect(0, 0, 256, 256); grain(1800, 0.06);
    const y0 = (3.2 - 2.95) * Q, y1 = (3.2 - 0.95) * Q; g.fillStyle = glass(y0, y1); g.fillRect(0, y0, 256, y1 - y0);
    g.fillStyle = "#7f8589"; for (const x of [0, 128, 256]) g.fillRect(x - 3, y0, 6, y1 - y0); g.fillRect(0, y0, 256, 4); g.fillRect(0, y1 - 4, 256, 4);
  } else if (kind === "shop") {
    const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, "#3d4851"); gr.addColorStop(1, "#1b2329"); g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    g.fillStyle = "rgba(255,240,215,.07)"; g.fillRect(20, 60, 90, 150); g.fillRect(150, 90, 80, 120);
    g.fillStyle = "#2f3439"; g.fillRect(0, 0, 256, 0.35 * Q); for (const x of [0, 256]) g.fillRect(x - 5, 0, 10, 256); g.fillRect(0, 0.6 * Q, 256, 5);
  } else if (kind === "roof") {
    tile = [4, 4]; g.fillStyle = "#6a6b69"; g.fillRect(0, 0, 256, 256); grain(9000, 0.18);
    g.fillStyle = "rgba(0,0,0,.12)"; for (let k = 0; k < 4; k++) g.fillRect(0, k * 64, 256, 2);
  } else {   // sidewalk pavers
    tile = [2, 2]; g.fillStyle = "#b4afa5"; g.fillRect(0, 0, 256, 256); grain(5000, 0.1);
    g.fillStyle = "rgba(60,55,48,.35)"; for (let k = 0; k <= 4; k++) { g.fillRect(k * 64 - 1, 0, 2, 256); g.fillRect(0, k * 64 - 1, 256, 2); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; t.userData = { tile }; return t;
}

let C = null;
function colours() {
  if (C) return C;
  C = { white: lin(0xffffff), plinth: lin(0x57534d), trim: lin(0xc6c1b7), coping: lin(0xd5d0c6), fascia: lin(0x3a3e42), door: lin(0x1e272f),
    canopy: lin(0x3b4045), hvac: lin(0xaaaeb0), fan: lin(0x3e4246), vent: lin(0x8f9396), overrun: lin(0xb9b4aa), balcony: lin(0xcdc9c0), rail: lin(0x474c51),
    kerb: lin(0xbebab1), pit: lin(0x3f352c), paint: lin(0xe2e0d8), wood: lin(0x8c6b48), iron: lin(0x2d3135), bin: lin(0x3c453e),
    tyre: lin(0x151617), hub: lin(0x9a9ea2), glass: lin(0x1c242b), head: lin(0xd9dee1), tail: lin(0x5e1717),
    tints: [0xffffff, 0xf4efe7, 0xebe6dd, 0xf6eadb, 0xe9ddcd, 0xe4e4e0, 0xf0e4d7].map(lin),
    greens: [0x5b7a3c, 0x4f6d35, 0x667f41, 0x58733f, 0x4b6a3a].map(lin),
    leafTints: [[1.35, 1.42, 1.2], [1.22, 1.45, 1.08], [1.48, 1.4, 1.12], [1.2, 1.32, 1.22], [1.42, 1.36, 1.0]].map(a => new THREE.Color(a[0], a[1], a[2])),   // the leaves texture carries the green
    cars: [0xd8d8d4, 0xa6a8ab, 0x4b4e53, 0x1f2124, 0x2a364b, 0x6b2023, 0x4f6a84, 0xb7aa91, 0xd6d6d1, 0x5c6066].map(lin) };
  return C;
}

function materials(s) {
  if (s.M) return s.M;
  const T = { res: texGet("facadeResidential"), off: texGet("facadeOffice"), shop: texGet("facadeGlass"), roof: texGet("roof"), conc: texGet("concrete"),
    walk: texGet("sidewalk") || texGet("paving"), bark: texGet("bark"), leaves: texGet("leaves") };
  for (const [k, kind] of [["res", "res"], ["off", "off"], ["shop", "shop"], ["roof", "roof"], ["walk", "walk"]]) if (!T[k]) T[k] = canvasTex(kind);
  const M = s.M = {
    res: std({ map: T.res, vertexColors: true, roughness: 0.86, metalness: 0 }),
    off: std({ map: T.off, vertexColors: true, roughness: 0.62, metalness: 0.08 }),
    shop: std({ map: T.shop, vertexColors: true, roughness: 0.28, metalness: 0.15 }),
    trim: std({ map: T.conc, vertexColors: true, roughness: 0.88, metalness: 0 }),
    roof: std({ map: T.roof, roughness: 0.95, metalness: 0 }),
    metal: std({ vertexColors: true, roughness: 0.5, metalness: 0.3 }),
    walk: std({ map: T.walk, roughness: 0.92, metalness: 0 }),
    detail: std({ vertexColors: true, roughness: 0.85, metalness: 0 }),
    pole: std({ color: lin(0x3e4348), roughness: 0.55, metalness: 0.4 }),
    lens: std({ color: lin(0xf4f1ea), emissive: lin(0xffe3b8), emissiveIntensity: 0.45, roughness: 0.3, metalness: 0 }),
    bark: std({ map: T.bark, color: T.bark ? 0xffffff : lin(0x5b4b3d), roughness: 0.95, metalness: 0 }),
    crown: std({ map: T.leaves, vertexColors: true, roughness: 0.92, metalness: 0 }),
    bench: std({ vertexColors: true, roughness: 0.72, metalness: 0.12 }),
    paint: std({ vertexColors: true, roughness: 0.36, metalness: 0.25 }),
    glass: std({ vertexColors: true, roughness: 0.18, metalness: 0.15 }),
  };
  M.tile = { res: tileOf(T.res, [3, 3.2]), off: tileOf(T.off, [3, 3.2]), shop: tileOf(T.shop, [3, 3.2]), roof: tileOf(T.roof, [4, 4]), walk: tileOf(T.walk, [2, 2]), conc: tileOf(T.conc, [2, 2]) };
  const bay = (t, fb) => { const b = t?.userData?.grid?.bay; return b > 0 ? b : fb; };   // a facade tile holds whole bays (11-tex-facade grid)
  M.bay = { res: bay(T.res, 3), off: bay(T.off, 3), shop: bay(T.shop, 1.5) };
  return M;
}

// ---------- what is where ----------
function rawObstacles(s, X, Z, G) {
  try { if (typeof cityObstacles === "function") { const o = cityObstacles(); if (Array.isArray(o) && o.length) return o; } } catch (e) { warn("obstacles", e); }
  const out = [];   // the page's helper is missing: rebuild the essentials from the contract's world facts
  out.push({ key: "street", x: 0, z: 0, w: 10, d: 2 * Z }, { key: "street", x: 0, z: 4, w: 2 * X, d: 10 });
  for (const sd of [-1, 1]) out.push({ key: "street", x: sd * (X - 6), z: 0, w: 8, d: 2 * Z }, { key: "street", x: 0, z: sd * (Z - 6), w: 2 * X, d: 8 },
    { key: "gate", x: 0, z: sd * Z, w: 18, d: 18 }, { key: "gate", x: sd * X, z: 0, w: 18, d: 18 }, { key: "wall", x: 0, z: sd * Z, w: 2 * X + 4, d: 4 }, { key: "wall", x: sd * X, z: 0, w: 4, d: 2 * Z + 4 });
  try { const F = typeof FOUNTAIN !== "undefined" ? FOUNTAIN : { x: 0, z: 4, r: 6.5 }; out.push({ key: "fountain", x: F.x, z: F.z, w: F.r * 2, d: F.r * 2 }); } catch (e) { /* none */ }
  try { for (const [id, at] of Object.entries(typeof ZONES !== "undefined" ? ZONES : {})) if (Math.abs(at[0]) < X && Math.abs(at[1]) < Z) out.push({ key: "dept:" + id, x: at[0], z: at[1], w: id === "command" ? 17 : 19, d: id === "command" ? 15 : 16 }); } catch (e) { /* none */ }
  try { const SZ = typeof SYS_SIZE !== "undefined" ? SYS_SIZE : {}; for (const [k, sy] of Object.entries(typeof SYSTEMS !== "undefined" ? SYSTEMS : {})) if (SZ[k] || k !== "gate") out.push({ key: "sys:" + k, x: sy.at[0], z: sy.at[1], w: (SZ[k] || [12])[0], d: (SZ[k] || [12, 10])[1] }); } catch (e) { /* none */ }
  s.huts.forEach((h, i) => out.push({ key: "hut:" + i, x: h.x, z: h.z, w: HUT_L, d: HUT_D }));
  return out;
}
function obstacles(s, X, Z, G) {   // rectangles {x, z, w, d, road}; cityObstacles pads each street 0.5 m a side, undo that
  return rawObstacles(s, X, Z, G).filter(o => o && isFinite(o.x) && isFinite(o.z) && o.w > 0 && o.d > 0).map(o => {
    const road = o.key === "street"; let w = o.w, d = o.d;
    if (road) { if (w < d) w = Math.max(1, w - 1); else d = Math.max(1, d - 1); }
    return { x: o.x, z: o.z, w, d, road, key: String(o.key || "") };
  });
}
const hitRect = (a, b, m = 0) => Math.abs(a.x - b.x) * 2 < a.w + b.w + 2 * m && Math.abs(a.z - b.z) * 2 < a.d + b.d + 2 * m;
const hitCircle = (cx, cz, r, o) => { const dx = Math.max(Math.abs(cx - o.x) - o.w / 2, 0), dz = Math.max(Math.abs(cz - o.z) - o.d / 2, 0); return dx * dx + dz * dz < r * r; };

// ---------- the blocks ----------
function hutPlan(s) {   // where each block goes, how tall, which face; nudged off any landmark it would cut through
  const obs = obstacles(s, 92, 86, 7).filter(o => /^(dept|sys|plan):/.test(o.key)), placed = [], out = [];
  const nudges = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2, 2.5, -2.5, 3, -3, 3.5, -3.5, 4, -4];
  for (const h of s.huts) {
    let spot = null;
    for (const dz of nudges) { const r = { x: h.x, z: h.z + dz, w: HUT_L, d: HUT_D }; if (!obs.some(o => hitRect(r, o, 0.4)) && !placed.some(o => hitRect(r, o, 1.2))) { spot = r; break; } }
    if (!spot) continue;
    placed.push(spot);
    const hs = mix32(h.i * 7 + 3), n = 2 + hs % 3, office = (hs >>> 4) % 3 === 0;
    const toMain = Math.abs(spot.z - 4), toRing = 80 - Math.abs(spot.z);
    const front = toMain <= toRing ? (spot.z < 4 ? 1 : -1) : (spot.z < 0 ? -1 : 1);   // the entrance faces the nearer street
    out.push({ x: spot.x, z: spot.z, i: h.i, n, office, front, shop: office || (hs >>> 7) % 2 === 0, tint: (hs >>> 9) % 7, seed: hs });
  }
  return out;
}

function hutGeometry(B, M, h) {
  const c = colours(), r = rng(h.seed), H = h.n * FH, L = HUT_L, D = HUT_D, { x, z, front } = h;
  const fac = h.office ? B.off : B.res, ft = h.office ? M.tile.off : M.tile.res, sh = M.tile.shop, tint = c.tints[h.tint];
  const fb = h.office ? M.bay.off : M.bay.res, uOf = (len, tile, bay) => Math.max(1, Math.round(len / bay)) * bay / tile[0];   // whole bays, never a cut window
  const uL = uOf(L, ft, fb), uD = uOf(D, ft, fb), uS = uOf(L, sh, M.bay.shop);
  const nb = Math.max(2, Math.round(L / fb)), bayX = k => x - L / 2 + (k + 0.5) * L / nb;   // window bays along the long faces
  const zf = z + front * D / 2, zb = z - front * D / 2, tw = { world: M.tile.conc };
  // facades: shopfront on the ground floor of the street face when there is one, windows above
  if (h.shop) { B.shop.quad(x, zf, 0, front, L, 0, FH, 0, uS, 0, FH / sh[1], c.white); fac.quad(x, zf, 0, front, L, FH, H, 0, uL, FH / ft[1], H / ft[1], tint); }
  else fac.quad(x, zf, 0, front, L, 0, H, 0, uL, 0, H / ft[1], tint);
  fac.quad(x, zb, 0, -front, L, 0, H, 0, uL, 0, H / ft[1], tint);
  for (const sd of [-1, 1]) fac.quad(x + sd * L / 2, z, sd, 0, D, 0, H, 0, uD, 0, H / ft[1], tint);
  // stone plinth, floor bands, parapet with coping
  for (const sd of [-1, 1]) {
    B.trim.box(x, 0.25, z + sd * (D / 2 + 0.02), L + 0.1, 0.5, 0.1, { ...tw, color: c.plinth });
    B.trim.box(x + sd * (L / 2 + 0.02), 0.25, z, 0.1, 0.5, D + 0.1, { ...tw, color: c.plinth });
    B.trim.box(x, H + 0.45, z + sd * (D / 2 - 0.125), L, 0.9, 0.25, { ...tw, color: c.trim });
    B.trim.box(x + sd * (L / 2 - 0.125), H + 0.45, z, 0.25, 0.9, D - 0.5, { ...tw, color: c.trim });
    B.trim.box(x, H + 0.935, z + sd * (D / 2 - 0.125), L + 0.12, 0.07, 0.37, { ...tw, color: c.coping });
    B.trim.box(x + sd * (L / 2 - 0.125), H + 0.935, z, 0.37, 0.07, D - 0.26, { ...tw, color: c.coping });
  }
  for (let k = 1; k < h.n; k++) {
    const y = k * FH;
    if (k === 1 && h.shop) B.metal.box(x, FH - 0.27, zf + front * 0.07, L + 0.08, 0.54, 0.16, { color: c.fascia });   // shop sign band
    else B.trim.box(x, y, zf + front * 0.035, L + 0.1, 0.16, 0.09, { ...tw, color: c.coping });
    B.trim.box(x, y, zb - front * 0.035, L + 0.1, 0.16, 0.09, { ...tw, color: c.coping });
    for (const sd of [-1, 1]) B.trim.box(x + sd * (L / 2 + 0.035), y, z, 0.09, 0.16, D + 0.1, { ...tw, color: c.coping });
  }
  // roof, plant and a stair overrun
  B.roof.box(x, H + 0.07, z, L - 0.5, 0.14, D - 0.5, { world: M.tile.roof });
  const units = 1 + (r() < 0.55 ? 1 : 0), over = h.n >= 3 || r() < 0.4, oside = r() < 0.5 ? -1 : 1;
  if (over) B.trim.box(x + oside * (L / 2 - 1.75), H + 0.14 + 1.1, z, 2.6, 2.2, D - 1.0, { ...tw, color: c.overrun });
  for (let k = 0; k < units; k++) {
    const ux = x + (over ? -oside : (k ? 1 : -1)) * (1.2 + k * 2.6 + r() * 0.8), uz = z + (r() - 0.5) * 0.3;
    B.metal.box(ux, H + 0.14 + 0.55, uz, 1.7, 1.1, 1.2, { color: c.hvac });
    B.metal.push(new THREE.CylinderGeometry(0.34, 0.34, 0.12, 14), mat(ux + 0.35, H + 0.14 + 1.16, uz), { color: c.fan });
  }
  for (let k = 0; k < 2; k++) B.metal.push(new THREE.CylinderGeometry(0.07, 0.07, 0.9, 8), mat(x + (r() - 0.5) * 7, H + 0.14 + 0.45, z + (r() - 0.5) * 1.6), { color: c.vent });
  // the entrance, on a window bay near the middle: a door in a stone surround and a steel canopy; shops get a long
  // canopy under the sign band instead
  const ex = bayX(Math.floor(nb / 2) - (r() < 0.5 ? 1 : 0));
  if (h.shop) B.metal.box(x, 2.62, zf + front * 0.62, 7.2, 0.1, 1.2, { color: c.canopy });
  else {
    for (const sd of [-1, 1]) B.trim.box(ex + sd * 1.08, 1.4, zf + front * 0.1, 0.26, 2.8, 0.2, { ...tw, color: c.coping });
    B.trim.box(ex, 2.95, zf + front * 0.1, 2.42, 0.3, 0.2, { ...tw, color: c.coping });
    B.metal.box(ex, 1.35, zf + front * 0.04, 1.9, 2.7, 0.08, { color: c.door });
    B.metal.box(ex, 3.18, zf + front * 0.66, 2.9, 0.1, 1.3, { color: c.canopy });
  }
  // balconies on residential blocks, in front of the outer window bays: a slab and a steel railing
  if (!h.office && h.n >= 3 && r() < 0.75) for (let k = 1; k < h.n; k++) for (const bx of [bayX(0), bayX(nb - 1)]) {
    const y = k * FH, zr = zf + front * 0.97, rail = { color: c.rail };
    B.trim.box(bx, y + 0.06, zf + front * 0.5, 2.0, 0.14, 1.0, { ...tw, color: c.balcony });
    B.metal.box(bx, y + 1.08, zr, 2.0, 0.05, 0.05, rail); B.metal.box(bx, y + 0.22, zr, 2.0, 0.04, 0.04, rail);
    for (const sd of [-1, 1]) { B.metal.box(bx + sd * 0.98, y + 1.08, zf + front * 0.5, 0.05, 0.05, 0.94, rail); B.metal.box(bx + sd * 0.98, y + 0.64, zr, 0.05, 0.9, 0.05, rail); }
    for (let k2 = 1; k2 < 10; k2++) B.metal.box(bx - 0.98 + k2 * 0.196, y + 0.64, zr, 0.024, 0.84, 0.024, rail);
    for (const sd of [-1, 1]) for (let k2 = 1; k2 < 5; k2++) B.metal.box(bx + sd * 0.98, y + 0.64, zf + front * (0.97 - k2 * 0.19), 0.024, 0.84, 0.024, rail);
  }
}

function buildHuts(HQ) {
  const s = state(HQ); if (s.hutsBuilt || !HQ?.scene) return; s.hutsBuilt = true;
  const M = materials(s), plan = hutPlan(s);
  const B = { res: new Batch(true), off: new Batch(true), shop: new Batch(true), trim: new Batch(true), roof: new Batch(false), metal: new Batch(true) };
  for (const h of plan) try { hutGeometry(B, M, h); } catch (e) { warn("hut " + h.i, e); }
  const root = new THREE.Group(); root.name = "cx-camp-blocks";
  for (const [k, b] of Object.entries(B)) if (b.v) { const m = own(new THREE.Mesh(b.geometry(), M[k]), k !== "roof"); m.name = "cx-blocks-" + k; root.add(m); }
  HQ.scene.add(root); s.hutRoot = root; s.plan = plan;
}

// ---------- street furniture: shared geometries ----------
function lightGeometry() {   // pole, raked arm and a flat LED head; the arm points along +x
  const b = new Batch(false), ang = Math.atan2(0.32, 1.85), len = Math.hypot(1.85, 0.32);
  b.push(new THREE.CylinderGeometry(0.19, 0.23, 0.42, 12), mat(0, 0.21, 0));
  b.push(new THREE.CylinderGeometry(0.068, 0.108, 7.1, 12), mat(0, 3.55, 0));
  b.push(new THREE.CylinderGeometry(0.042, 0.05, len, 8), mat(0.925, 7.0, 0, 0, 1, 1, 1, 0, ang - Math.PI / 2));
  b.push(new THREE.BoxGeometry(0.8, 0.12, 0.34), mat(2.02, 7.2, 0, 0, 1, 1, 1, 0, -0.05));
  return b.geometry();
}
function lensGeometry() { return new Batch(false).push(new THREE.BoxGeometry(0.64, 0.03, 0.26), mat(2.03, 7.13, 0, 0, 1, 1, 1, 0, -0.05)).geometry(); }
function trunkGeometry() {
  const b = new Batch(false);
  b.push(new THREE.CylinderGeometry(0.11, 0.19, 3.6, 9), mat(0, 1.8, 0));
  b.push(new THREE.CylinderGeometry(0.05, 0.08, 1.6, 6), mat(0.35, 3.5, 0.1, 0, 1, 1, 1, 0.2, -0.55));
  b.push(new THREE.CylinderGeometry(0.05, 0.08, 1.5, 6), mat(-0.3, 3.6, -0.15, 0, 1, 1, 1, -0.25, 0.5));
  return b.geometry();
}
function crownGeometry() {   // a ring of small lumpy lobes round a core: an irregular, airy crown, darker underneath
  const b = new Batch(true), tmp = new THREE.Color(), lobes = [[0, 5.0, 0, 1.6], [0.15, 6.2, -0.1, 1.1], [-0.45, 5.9, 0.45, 0.95]];
  for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2 + (k % 2) * 0.35, r = 1.3 + (k % 3) * 0.22; lobes.push([Math.cos(a) * r, 4.3 + ((k * 7) % 5) * 0.32, Math.sin(a) * r, 0.92 + ((k * 5) % 4) * 0.12]); }
  for (const [lx, ly, lz, lr] of lobes) {
    const g = new THREE.SphereGeometry(lr, 9, 6), P = g.attributes.position;
    for (let k = 0; k < P.count; k++) { const x = P.getX(k), y = P.getY(k), z = P.getZ(k), d = 1 + 0.2 * nz3(x * 2.2 + lx * 3, y * 2.2 + ly, z * 2.2 + lz * 3); P.setXYZ(k, x * d, y * d * 0.86, z * d); }
    g.computeVertexNormals();
    b.push(g, mat(lx, ly, lz), { uv: [2, 1.5], colorFn: (v, n) => { const a = 0.62 + 0.3 * clamp((v.y - 3.4) / 3.4, 0, 1) + 0.16 * (0.5 + 0.5 * n.y); return tmp.setRGB(a, a, a); } });
  }
  return b.geometry();
}
function benchGeometry() {   // a slatted bench facing +z with a litter bin at its +x end
  const c = colours(), b = new Batch(true), wood = { color: c.wood }, iron = { color: c.iron };
  for (const sd of [-1, 1]) {
    b.box(sd * 0.78, 0.22, 0.0, 0.06, 0.44, 0.52, iron); b.box(sd * 0.78, 0.64, 0.02, 0.06, 0.04, 0.5, iron);
    b.push(new THREE.BoxGeometry(0.06, 0.5, 0.05), mat(sd * 0.78, 0.66, -0.23, 0, 1, 1, 1, -0.2), iron);
  }
  for (const z of [-0.13, 0, 0.13]) b.box(0, 0.45, z, 1.8, 0.04, 0.11, wood);
  for (const y of [0.62, 0.79]) b.push(new THREE.BoxGeometry(1.8, 0.11, 0.035), mat(0, y, -0.25 - (y - 0.62) * 0.2, 0, 1, 1, 1, -0.2), wood);
  b.push(new THREE.CylinderGeometry(0.24, 0.22, 0.82, 12), mat(1.4, 0.41, 0.05), { color: c.bin });
  b.push(new THREE.CylinderGeometry(0.26, 0.26, 0.06, 12), mat(1.4, 0.85, 0.05), iron);
  return b.geometry();
}
function carGeometries() {   // a hatchback, front at +x: painted body (white, tinted per instance) and dark glass, tyres, lights
  const c = colours();
  const body = new THREE.Shape([[-2.14, 0.3], [2.08, 0.3], [2.2, 0.48], [2.17, 0.72], [1.98, 0.88], [0.95, 0.99], [-1.42, 1.02], [-2.08, 0.97], [-2.2, 0.74], [-2.2, 0.46]].map(p => new THREE.Vector2(p[0], p[1])));
  const cab = new THREE.Shape([[0.98, 0.95], [0.38, 1.38], [-0.92, 1.4], [-1.44, 0.98]].map(p => new THREE.Vector2(p[0], p[1])));
  const ex = (shape, depth, bev) => { const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 2, steps: 1, curveSegments: 4 }); g.translate(0, 0, -depth / 2); return g; };
  const pb = new Batch(true), gb = new Batch(true);
  pb.push(ex(body, 1.62, 0.06), new THREE.Matrix4(), { color: c.white });
  pb.box(-0.27, 1.405, 0, 1.25, 0.05, 1.42, { color: c.white });
  gb.push(ex(cab, 1.36, 0.04), new THREE.Matrix4(), { color: c.glass });
  for (const sx of [-1.33, 1.36]) for (const sz of [-0.79, 0.79]) {
    gb.push(new THREE.CylinderGeometry(0.33, 0.33, 0.23, 14), mat(sx, 0.33, sz, 0, 1, 1, 1, Math.PI / 2), { color: c.tyre });
    gb.push(new THREE.CylinderGeometry(0.19, 0.19, 0.02, 12), mat(sx, 0.33, sz + Math.sign(sz) * 0.12, 0, 1, 1, 1, Math.PI / 2), { color: c.hub });
  }
  for (const sz of [-0.6, 0.6]) { gb.box(2.2, 0.68, sz, 0.06, 0.1, 0.32, { color: c.head }); gb.box(-2.23, 0.74, sz, 0.05, 0.12, 0.3, { color: c.tail }); }
  return { paint: pb.geometry(), glass: gb.geometry() };
}

function instanced(geo, material, list, { shadow = true, colorOf = null } = {}) {
  const m = new THREE.InstancedMesh(geo, material, Math.max(1, list.length));
  list.forEach((t, k) => { m.setMatrixAt(k, mat(t.x, t.y ?? TOP, t.z, t.ry || 0, t.s || 1, t.s || 1, t.s || 1)); if (colorOf) m.setColorAt(k, colorOf(t, k)); });
  m.count = list.length; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
  m.frustumCulled = false; return own(m, shadow);
}
const own = (m, cast, receive = true) => { m.castShadow = cast; m.receiveShadow = receive; m.userData.cxShadow = true; return m; };   // our shadow choice stands (CX.realize)

// ---------- the streets ----------
function cutSegs(segs, a, b, why) {
  const out = [];
  for (const sg of segs) {
    if (b <= sg.a || a >= sg.b) { out.push(sg); continue; }
    if (a > sg.a) out.push({ a: sg.a, b: a, ea: sg.ea, eb: why });
    if (b < sg.b) out.push({ a: b, b: sg.b, ea: why, eb: sg.eb });
  }
  return out;
}
function walkSegments(obs, X, Z, F) {   // sidewalk strips along both sides of both main streets, cut by whatever stands in the way
  const out = [];
  for (const [axis, off, lo, hi] of [["z", 0, -Z, Z], ["x", EW_Z, -X, X]]) for (const sd of [-1, 1]) {
    const c0 = off + sd * MAIN_HALF, c1 = off + sd * (MAIN_HALF + WALK), cmin = Math.min(c0, c1), cmax = Math.max(c0, c1);
    let segs = [{ a: lo, b: hi, ea: "solid", eb: "solid" }];
    for (const o of obs) {
      const oc0 = axis === "z" ? o.x - o.w / 2 : o.z - o.d / 2, oc1 = axis === "z" ? o.x + o.w / 2 : o.z + o.d / 2;
      if (oc1 <= cmin + 0.01 || oc0 >= cmax - 0.01) continue;
      const m = o.road ? 0 : 0.3, oa = (axis === "z" ? o.z - o.d / 2 : o.x - o.w / 2) - m, ob = (axis === "z" ? o.z + o.d / 2 : o.x + o.w / 2) + m;
      segs = cutSegs(segs, oa, ob, o.road || o.key === "fountain" ? "road" : "solid");   // open ground ahead: finish with a kerb return
    }
    for (const sg of segs) if (sg.b - sg.a >= 2.5) out.push({ axis, sd, c0, cmin, cmax, mid: (cmin + cmax) / 2, ...sg });
  }
  return out;
}
const segAt = (segs, axis, sd, along, ma, mb = ma) => segs.find(sg => sg.axis === axis && sg.sd === sd && along >= sg.a + (sg.ea === "road" ? ma.road : ma.solid) && along <= sg.b - (sg.eb === "road" ? mb.road : mb.solid));

function buildStreets(HQ, X, Z, G) {
  const s = state(HQ); if (s.streetsBuilt || !HQ?.scene) return; s.streetsBuilt = true;
  const M = materials(s), c = colours(), R = rng(20261125);
  const F = (() => { try { return typeof FOUNTAIN !== "undefined" ? FOUNTAIN : { x: 0, z: 4, r: 6.5 }; } catch (e) { return { x: 0, z: 4, r: 6.5 }; } })();
  const obs = obstacles(s, X, Z, G), solids = obs.filter(o => !o.road);
  for (const h of s.plan || []) solids.push({ x: h.x, z: h.z, w: HUT_L, d: HUT_D, key: "block" });   // the blocks as built (some are nudged)
  const segs = walkSegments(obs, X, Z, F), root = new THREE.Group(); root.name = "cx-camp-streets";
  const P = (axis, along, cross) => axis === "z" ? { x: cross, z: along } : { x: along, z: cross };

  // street lights where the old lamps were, arms reaching over the carriageway
  const lights = [];
  for (let z = -Z + 10; z < Z - 8; z += 14) for (const x of [-6, 6]) lights.push({ axis: "z", sd: Math.sign(x), along: z, cross: x, ry: x > 0 ? Math.PI : 0 });
  for (let x = -X + 12; x < X - 10; x += 14) for (const z of [-2, 10]) lights.push({ axis: "x", sd: z < EW_Z ? -1 : 1, along: x, cross: z, ry: z < EW_Z ? -Math.PI / 2 : Math.PI / 2 });
  const lit = lights.map(l => ({ ...P(l.axis, l.along, l.cross), ry: l.ry, axis: l.axis, sd: l.sd, along: l.along }))
    .filter(l => segAt(segs, l.axis, l.sd, l.along, { road: 0.5, solid: 0.6 }) && !solids.some(o => hitCircle(l.x, l.z, 0.3, o)));

  // street trees halfway between the lights, in pits; benches between a light and a tree
  const trees = [], benches = [];
  for (const l of lights) {
    const along = l.along + 7, p = P(l.axis, along, l.cross);
    if (!segAt(segs, l.axis, l.sd, along, { road: 1.2, solid: 2.6 })) continue;
    if (solids.some(o => hitCircle(p.x, p.z, 2.3, o))) continue;
    trees.push({ ...p, axis: l.axis, along, ry: R() * Math.PI * 2, s: 0.8 + R() * 0.24, g: Math.floor(R() * 5) });
  }
  lit.forEach((l, k) => {
    if (k % 2) return;
    const along = l.along + (k % 4 ? -3.5 : 3.5), cross = l.axis === "z" ? l.sd * (MAIN_HALF + WALK - 0.55) : EW_Z + l.sd * (MAIN_HALF + WALK - 0.55), p = P(l.axis, along, cross);
    if (!segAt(segs, l.axis, l.sd, along, { road: 1.8, solid: 1.8 }) || solids.some(o => hitCircle(p.x, p.z, 1.2, o))) return;
    if (trees.some(t => Math.hypot(t.x - p.x, t.z - p.z) < 2.2)) return;
    benches.push({ ...p, ry: l.axis === "z" ? (l.sd > 0 ? -Math.PI / 2 : Math.PI / 2) : (l.sd > 0 ? Math.PI : 0) });
  });

  // sidewalks (pavers) with kerbs, cut open for tree pits; zebra crossings at the four approaches to the fountain
  const walk = new Batch(false), det = new Batch(true), ww = { world: M.tile.walk }, kc = { color: c.kerb };
  const addRect = (bb, axis, a, b, c0, c1, y0, y1, o) => { if (b - a < 0.02 || Math.abs(c1 - c0) < 0.02) return; const cx = (c0 + c1) / 2, cw = Math.abs(c1 - c0), h = y1 - y0;
    if (axis === "z") bb.box(cx, y0 + h / 2, (a + b) / 2, cw, h, b - a, o); else bb.box((a + b) / 2, y0 + h / 2, cx, b - a, h, cw, o); };
  for (const sg of segs) {
    const kIn = sg.c0, kOut = sg.c0 + sg.sd * KERB, mid = sg.c0 + sg.sd * (WALK / 2), outer = sg.c0 + sg.sd * WALK;
    const pits = trees.filter(t => t.axis === sg.axis && Math.abs((sg.axis === "z" ? t.x : t.z) - mid) < 0.1 && t.along > sg.a && t.along < sg.b).map(t => t.along).sort((p, q) => p - q);
    addRect(det, sg.axis, sg.a, sg.b, kIn, kOut, 0, TOP, kc);                                   // kerb along the carriageway
    if (sg.ea === "road") addRect(det, sg.axis, sg.a, sg.a + KERB, kOut, outer, 0, TOP, kc);   // kerb returns at crossings
    if (sg.eb === "road") addRect(det, sg.axis, sg.b - KERB, sg.b, kOut, outer, 0, TOP, kc);
    const a0 = sg.a + (sg.ea === "road" ? KERB : 0), b0 = sg.b - (sg.eb === "road" ? KERB : 0);
    addRect(walk, sg.axis, a0, b0, kOut, mid - sg.sd * 0.6, 0, TOP, ww);
    addRect(walk, sg.axis, a0, b0, mid + sg.sd * 0.6, outer, 0, TOP, ww);
    let at = a0;
    for (const t of pits) { addRect(walk, sg.axis, at, t - 0.6, mid - sg.sd * 0.6, mid + sg.sd * 0.6, 0, TOP, ww); addRect(det, sg.axis, t - 0.6, t + 0.6, mid - sg.sd * 0.6, mid + sg.sd * 0.6, 0, TOP - 0.05, { color: c.pit }); at = t + 0.6; }
    addRect(walk, sg.axis, at, b0, mid - sg.sd * 0.6, mid + sg.sd * 0.6, 0, TOP, ww);
  }
  const zebra = (axis, at) => {   // stripes parallel to the traffic across the 9 m carriageway, a gap on the centre line
    for (let k = -4; k < 4; k++) { const p = k + 0.5; if (axis === "z") det.box(p, 0.045, at, 0.5, 0.02, 3, { color: c.paint }); else det.box(at, 0.045, EW_Z + p, 3, 0.02, 0.5, { color: c.paint }); }
  };
  const okCross = (axis, at) => [-1, 1].every(sd => segAt(segs, axis, sd, at, { road: 1.5, solid: 1.5 }));
  for (const sd of [-1, 1]) for (const axis of ["z", "x"]) {   // as close to the plaza as the sidewalks allow (clear of the HQ canopy posts)
    const at = [1.9, 2.5, 3.1, 3.6].map(dd => (axis === "z" ? F.z : F.x) + sd * (F.r + dd)).find(v => okCross(axis, v));
    if (at !== undefined) zebra(axis, at);
  }
  if (walk.v) { const m = own(new THREE.Mesh(walk.geometry(), M.walk), false); m.name = "cx-sidewalks"; root.add(m); }
  if (det.v) { const m = own(new THREE.Mesh(det.geometry(), M.detail), false); m.name = "cx-kerbs"; root.add(m); }

  // parked cars along the inner edge of the ring roads, clear of the gates, the junctions and the corners
  const cars = [];
  for (const [axis, sgn] of [["z", -1], ["z", 1], ["x", -1], ["x", 1]]) {
    const road = axis === "z" ? sgn * (X - 6) : sgn * (Z - 6), lane = road - sgn * (RING_HALF - 1.0), lim = (axis === "z" ? Z : X) - 13, junction = axis === "z" ? EW_Z / 2 : 0;   // between the gate and the main street
    for (let p = -lim; p <= lim; p += 6.3) {
      if (Math.abs(p - junction) < 13 || R() > 0.3) continue;
      const pos = axis === "z" ? { x: lane, z: p } : { x: p, z: lane }, fp = { ...pos, w: axis === "z" ? 2 : 4.6, d: axis === "z" ? 4.6 : 2 };
      if (solids.some(o => hitRect(fp, o, 0.3))) continue;
      cars.push({ ...pos, y: 0.02, ry: (axis === "z" ? -Math.PI / 2 : 0) + (R() < 0.5 ? Math.PI : 0), col: Math.floor(R() * c.cars.length) });
    }
  }

  const add = (m, name) => { m.name = name; root.add(m); };
  if (lit.length) { add(instanced(lightGeometry(), M.pole, lit), "cx-street-lights"); add(instanced(lensGeometry(), M.lens, lit, { shadow: false }), "cx-street-lenses"); }
  if (trees.length) {
    add(instanced(trunkGeometry(), M.bark, trees), "cx-tree-trunks");
    add(instanced(crownGeometry(), M.crown, trees, { colorOf: t => (M.crown.map ? c.leafTints : c.greens)[t.g] }), "cx-tree-crowns");
  }
  if (benches.length) add(instanced(benchGeometry(), M.bench, benches), "cx-benches");
  if (cars.length) { const g = carGeometries(); add(instanced(g.paint, M.paint, cars, { colorOf: t => c.cars[t.col] }), "cx-cars"); add(instanced(g.glass, M.glass, cars), "cx-car-glass"); }
  HQ.scene.add(root); s.streetRoot = root;
  s.counts = { blocks: (s.plan || []).length, lights: lit.length, trees: trees.length, benches: benches.length, cars: cars.length, sidewalks: segs.length };
}

// ---------- the contract ----------
camp.hut = function (HQ, x, z, i) {
  if (!HQ || !isFinite(x) || !isFinite(z)) return null;
  const s = state(HQ), idx = Number.isFinite(i) ? i : s.huts.length;
  if (!s.hutsBuilt && !s.huts.some(h => h.i === idx)) s.huts.push({ x, z, i: idx });
  if (!s.queued) { s.queued = true; queueMicrotask(() => { try { buildHuts(HQ); } catch (e) { warn("blocks", e); } }); }   // in case streetscape() never runs
  return null;
};

camp.streetscape = function (HQ, opts = {}) {
  if (!HQ?.scene) return;
  const X = opts.X || 92, Z = opts.Z || 86, G = opts.G || 7;
  try { buildHuts(HQ); } catch (e) { warn("blocks", e); }
  if (!opts.noStreets) try { buildStreets(HQ, X, Z, G); } catch (e) { warn("streets", e); }   // a rebuilt world (CX.world) lays its own
};

camp.info = HQ => {   // what was built, for checks and debugging
  const s = ST.get(HQ); if (!s) return null;
  return { ...(s.counts || {}), built: s.hutsBuilt, streets: s.streetsBuilt, plan: (s.plan || []).map(p => ({ x: p.x, z: p.z, w: HUT_L, d: HUT_D, storeys: p.n, i: p.i })) };
};
