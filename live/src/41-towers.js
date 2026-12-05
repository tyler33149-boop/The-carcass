// 41-towers.js · CX.towers: the department buildings (see CONTRACT.md, CX.towers).
// dept(): the five core departments as glass curtain-wall offices. The page scales grp.y to the building height, so
// grp holds only parts that stretch cleanly (clear glass, mullions); slab edges, the roof frame, the plinth ring and the
// entrance canopy live in a second mesh beside it, rebuilt by onHeight() so floors stay 3.2 m apart.
// district(): the 59 outer districts. Each keeps its own (empty) grp, scaled by the page as usual, but what you see is
// drawn by shared InstancedMeshes, one draw call per part for all 59, that follow every grp (position, scale.y) and its
// tower's .open flag: a construction site (hoarding, concrete frame, scaffold, sometimes a tower crane) until the
// district has staff, then a finished glass office. They sync on render and through CX.towers.refresh(HQ).
const CX = window.CX = window.CX || {};
const towers = CX.towers = CX.towers || {};

const FH = 3.2, BW = 13, BD = 10, PW = 16, PD = 14;   // storey height; district building and plot footprints
const DS = new WeakMap();
const warn = (what, e) => { try { console.warn("CX towers " + what, e); } catch (_) { /* no console */ } };
const lin = hex => new THREE.Color(hex).convertSRGBToLinear();
const std = o => { const m = new THREE.MeshStandardMaterial(o); m.userData.cx = true; return m; };
const strHash = s => [...String(s)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
const mix32 = n => { let h = Math.imul((n | 0) + 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return (h ^ h >>> 16) >>> 0; };
const floorsBelow = h => { const out = []; for (let y = h - FH; y >= 3.35; y -= FH) out.push(y); return out; };   // slab levels under the roof

let _q = null, _e = null, _p = null, _s = null, _u = null, _d = null;
function mat(x = 0, y = 0, z = 0, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
  if (!_q) { _q = new THREE.Quaternion(); _e = new THREE.Euler(); _p = new THREE.Vector3(); _s = new THREE.Vector3(); }
  _e.set(rx, ry, rz, "YXZ"); _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
}

class Batch {   // merges placed geometries into one: positions, normals, uvs (box-projected, metres / tile), colours
  constructor(colors, tile) { this.p = []; this.n = []; this.u = []; this.c = colors ? [] : null; this.i = []; this.v = 0; this.t = tile || [2, 2]; }
  push(g, m, col) {
    const P = g.attributes.position, N = g.attributes.normal, I = g.index, t = this.t;
    const nm = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3(), n = new THREE.Vector3();
    for (let k = 0; k < P.count; k++) {
      v.fromBufferAttribute(P, k).applyMatrix4(m); n.fromBufferAttribute(N, k).applyMatrix3(nm).normalize();
      this.p.push(v.x, v.y, v.z); this.n.push(n.x, n.y, n.z);
      const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
      if (ay >= ax && ay >= az) this.u.push(v.x / t[0], v.z / t[1]); else if (ax >= az) this.u.push(v.z / t[0], v.y / t[1]); else this.u.push(v.x / t[0], v.y / t[1]);
      if (this.c) this.c.push(col ? col.r : 1, col ? col.g : 1, col ? col.b : 1);
    }
    if (I) for (let k = 0; k < I.count; k++) this.i.push(I.getX(k) + this.v); else for (let k = 0; k < P.count; k++) this.i.push(k + this.v);
    this.v += P.count; g.dispose(); return this;
  }
  box(x, y, z, w, h, d, col, ry = 0) { return this.push(new THREE.BoxGeometry(w, h, d), mat(x, y, z, ry), col); }
  cyl(x, y0, y1, z, r, col, seg = 10) { return this.push(new THREE.CylinderGeometry(r, r, y1 - y0, seg), mat(x, (y0 + y1) / 2, z), col); }
  bar(a, b, t, col) {   // a square bar of thickness t from point a to point b
    if (!_u) { _u = new THREE.Vector3(0, 1, 0); _d = new THREE.Vector3(); }
    _d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const len = _d.length(); if (len < 1e-4) return this;
    const q = new THREE.Quaternion().setFromUnitVectors(_u, _d.multiplyScalar(1 / len));
    return this.push(new THREE.BoxGeometry(t, len, t), new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, new THREE.Vector3(1, 1, 1)), col);
  }
  quad(cx, cz, nx, nz, w, y0, y1) {   // a vertical rectangle facing (nx, nz)
    const rx = nz * w / 2, rz = -nx * w / 2, b = this.v;
    this.p.push(cx - rx, y0, cz - rz, cx + rx, y0, cz + rz, cx + rx, y1, cz + rz, cx - rx, y1, cz - rz);
    for (let k = 0; k < 4; k++) { this.n.push(nx, 0, nz); if (this.c) this.c.push(1, 1, 1); }
    this.u.push(0, y0, w, y0, w, y1, 0, y1); this.i.push(b, b + 1, b + 2, b, b + 2, b + 3); this.v += 4; return this;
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

// ---------- materials (shared by every tower and district) ----------
let M = null, C = null;
function texGet(name) { try { const t = window.CX?.tex?.get?.(name); return t && t.isTexture ? t : null; } catch (e) { return null; } }
const tileOf = (t, fb) => { const u = t?.userData?.tile; return Array.isArray(u) && u[0] > 0 && u[1] > 0 ? u : fb; };
function colours() {
  if (C) return C;
  C = { plinth: lin(0x4f4c47), band: lin(0xcbccc8), parapet: lin(0xbcbebb), coping: lin(0xd2d3cf), beam: lin(0x5c6268), steel: lin(0x3b4045), door: lin(0x2b2f34),
    paving: lin(0xb9b4aa), planter: lin(0x9a968e), shrub: lin(0x58703c), kerb: lin(0x9c9992), plant: lin(0xa4a8aa), fan: lin(0x3d4145),
    concrete: lin(0x9d9a93), core: lin(0x8b8882), form: lin(0x7a5b42), rebar: lin(0x5b4b40), tube: lin(0x8f9598), board: lin(0x957a57), spoil: lin(0x6f604d),
    hoard: lin(0x47524b), hoardTop: lin(0xd8d6cf), crane: lin(0xc6a23c), weight: lin(0x9b9994), cab: lin(0xdcdcd6), cabGlass: lin(0x26313a), rope: lin(0x2a2a2a), deck: lin(0x3a3d40) };
  return C;
}
function glassMaterial() {   // clear, slightly blue glazing that turns reflective at grazing angles (Fresnel)
  const m = std({ color: lin(0xa9bfcd), transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.35, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.2 });
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <tonemapping_fragment>",
      "{ float cxF = pow(1.0 - clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0), 3.0);\n" +
      "  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.46, 0.55, 0.64), cxF * 0.55);\n" +
      "  gl_FragColor.a = clamp(gl_FragColor.a + cxF * 0.6, 0.0, 0.88); }\n#include <tonemapping_fragment>");
  };
  m.customProgramCacheKey = () => "cx-towers-glass";
  return m;
}
function materials() {
  if (M) return M;
  const pave = texGet("paving"), dirt = texGet("dirt") || texGet("gravel"), conc = texGet("concrete");
  M = {
    glass: glassMaterial(),
    mullion: std({ color: lin(0x5b6168), roughness: 0.4, metalness: 0.6 }),
    frame: std({ vertexColors: true, roughness: 0.72, metalness: 0.12 }),
    pave: std({ map: pave, vertexColors: true, roughness: 0.9, metalness: 0 }),
    floor: std({ map: conc, color: 0xffffff, roughness: 0.55, metalness: 0 }),
    dirt: std({ map: dirt, color: dirt ? 0xffffff : lin(0x7a6a55), roughness: 1, metalness: 0 }),
    site: std({ map: conc, vertexColors: true, roughness: 0.85, metalness: 0.05 }),
    crane: std({ vertexColors: true, roughness: 0.6, metalness: 0.25 }),
    net: std({ color: lin(0x3e6352), transparent: true, opacity: 0.62, roughness: 0.95, metalness: 0, side: THREE.DoubleSide, depthWrite: false }),
  };
  M.tile = { pave: tileOf(pave, [2, 2]), dirt: tileOf(dirt, [2, 2]), conc: tileOf(conc, [2, 2]) };
  return M;
}
const own = (m, cast, receive = true) => { m.castShadow = cast; m.receiveShadow = receive; m.userData.cxShadow = true; return m; };   // our shadow choice stands

// ---------- core department towers ----------
function curtainGeometry(w, d) {   // unit-height glass box without top or bottom
  const b = new Batch(false);
  b.quad(0, d / 2, 0, 1, w, 0, 1); b.quad(0, -d / 2, 0, -1, w, 0, 1); b.quad(w / 2, 0, 1, 0, d, 0, 1); b.quad(-w / 2, 0, -1, 0, d, 0, 1);
  return b.geometry();
}
function mullionGeometry(w, d, bay = 1.5) {   // unit-height mullions just outside the glass, corner columns
  const b = new Batch(false);
  const nw = Math.max(2, Math.round(w / bay)), nd = Math.max(2, Math.round(d / bay));
  for (let k = 1; k < nw; k++) { const x = -w / 2 + k * w / nw; b.box(x, 0.5, d / 2 + 0.06, 0.07, 1, 0.14); b.box(x, 0.5, -d / 2 - 0.06, 0.07, 1, 0.14); }
  for (let k = 1; k < nd; k++) { const z = -d / 2 + k * d / nd; b.box(w / 2 + 0.06, 0.5, z, 0.14, 1, 0.07); b.box(-w / 2 - 0.06, 0.5, z, 0.14, 1, 0.07); }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * w / 2, 0.5, sz * d / 2, 0.34, 1, 0.34);
  return b.geometry();
}
function ringBoxes(b, w, d, y, h, t, col) {   // a rectangular ring of four boxes centred on the glass line
  b.box(0, y, d / 2, w + t, h, t, col); b.box(0, y, -d / 2, w + t, h, t, col);
  b.box(w / 2, y, 0, t, h, d - t, col); b.box(-w / 2, y, 0, t, h, d - t, col);
}
function towerFrame(w, d, H, front, hex) {   // everything that must not stretch with the height
  const c = colours(), b = new Batch(true), fz = front * d / 2;
  const fascia = lin(0x5d6267).lerp(new THREE.Color(hex).convertSRGBToLinear(), 0.5);
  // plinth: a stone base course round the outside of the glass, open at the entrance
  b.box(0, 0.125, -fz - front * 0.25, w + 1, 0.25, 0.5, c.plinth);
  for (const sx of [-1, 1]) { b.box(sx * (w / 2 + 0.25), 0.125, 0, 0.5, 0.25, d, c.plinth); b.box(sx * (w / 4 + 1.6), 0.125, fz + front * 0.25, w / 2 - 2.2, 0.25, 0.5, c.plinth); }
  // a slab edge with its spandrel at every floor, then the roof parapet with a coping and open roof beams
  for (const y of floorsBelow(H)) ringBoxes(b, w, d, y - 0.12, 0.55, 0.32, c.band);
  ringBoxes(b, w, d, H + 0.2, 1.1, 0.36, c.parapet);
  ringBoxes(b, w, d, H + 0.78, 0.06, 0.48, c.coping);
  const nb = Math.max(2, Math.round(w / 3.2));
  for (let k = 1; k < nb; k++) b.box(-w / 2 + k * w / nb, H - 0.15, 0, 0.22, 0.4, d - 0.3, c.beam);
  b.box(0, H - 0.08, 0, w - 0.3, 0.26, 0.2, c.beam);
  // entrance: a steel portal in the glass and a cantilevered canopy on two slim columns
  for (const sx of [-1, 1]) b.box(sx * 2.0, 1.45, fz, 0.14, 2.9, 0.22, c.door);
  b.box(0, 2.95, fz, 4.14, 0.16, 0.22, c.door); b.box(0, 1.4, fz, 0.06, 2.8, 0.12, c.door);
  b.box(0, 3.5, fz + front * 1.35, 6.4, 0.22, 2.7, c.steel);
  b.box(0, 3.47, fz + front * 2.71, 6.42, 0.16, 0.05, fascia);
  for (const sx of [-1, 1]) b.cyl(sx * 2.9, 0, 3.4, fz + front * 2.45, 0.08, c.steel);
  return b.geometry();
}

towers.dept = function (HQ, id, w, d, h) {
  const at = (typeof ZONES !== "undefined" && ZONES[id]) || [0, 0], x = at[0], z = at[1];
  const dep = (typeof DEPTS !== "undefined" && DEPTS[id]) || [String(id), "#9aa4b2"], hex = dep[1];
  const name = id === "command" ? "HEADQUARTERS" : String(dep[0]).toUpperCase(), sub = id === "command" ? "Atlas · command tower" : "level 1";
  const Mt = materials(), front = z < 4 ? 1 : -1;
  const grp = new THREE.Group(); grp.name = "cx-tower-" + id;
  const glass = own(new THREE.Mesh(curtainGeometry(w, d), Mt.glass), false, false); glass.name = "cx-tower-glass"; glass.renderOrder = 1;
  const mull = own(new THREE.Mesh(mullionGeometry(w, d), Mt.mullion), true); mull.name = "cx-tower-mullions";
  grp.add(glass, mull); grp.position.set(x, 0, z); grp.scale.y = h; HQ.scene.add(grp);
  const fix = own(new THREE.Mesh(towerFrame(w, d, h, front, hex), Mt.frame), true); fix.name = "cx-tower-frame-" + id; fix.position.set(x, 0, z); HQ.scene.add(fix);
  const sign = HQ.label(name, sub, hex, 1.3); sign.position.set(x, h + 1.4, z); HQ.scene.add(sign);
  const rec = { grp, sign, base: h, level: 1, x, z, hex, name,
    onHeight(height) { const H = Math.max(3.4, +height || h); const g = towerFrame(w, d, H, front, hex); fix.geometry.dispose(); fix.geometry = g; } };
  HQ.towers = HQ.towers || {}; HQ.towers[id] = rec;
  return rec;
};

// ---------- district parts (local to the plot centre; the building is 13 x 10 on a 16 x 14 plot) ----------
function kerbGeometry() { const c = colours(), b = new Batch(true); b.box(0, 0.045, PD / 2 - 0.12, PW, 0.09, 0.24, c.kerb); b.box(0, 0.045, -PD / 2 + 0.12, PW, 0.09, 0.24, c.kerb); b.box(PW / 2 - 0.12, 0.045, 0, 0.24, 0.09, PD - 0.48, c.kerb); b.box(-PW / 2 + 0.12, 0.045, 0, 0.24, 0.09, PD - 0.48, c.kerb); return b.geometry(); }
function dirtGeometry(tile) { return new Batch(false, tile).box(0, 0.02, 0, PW - 0.48, 0.04, PD - 0.48).geometry(); }
function paveGeometry(tile) {   // paving round the building, a stone plinth course and four planters with shrubs
  const c = colours(), b = new Batch(true, tile), iw = BW + 0.6, id = BD + 0.6, ow = PW - 0.48, od = PD - 0.48;
  b.box(0, 0.02, (od + id) / 4, ow, 0.04, (od - id) / 2, c.paving); b.box(0, 0.02, -(od + id) / 4, ow, 0.04, (od - id) / 2, c.paving);
  b.box((ow + iw) / 4, 0.02, 0, (ow - iw) / 2, 0.04, id, c.paving); b.box(-(ow + iw) / 4, 0.02, 0, (ow - iw) / 2, 0.04, id, c.paving);
  ringBoxes(b, BW + 0.3, BD + 0.3, 0.175, 0.35, 0.3, c.plinth);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { b.box(sx * 7.0, 0.3, sz * 6.0, 1.1, 0.6, 1.3, c.planter); b.box(sx * 7.0, 0.72, sz * 6.0, 0.95, 0.28, 1.15, c.shrub); }
  return b.geometry();
}
function floorGeometry(tile) { return new Batch(false, tile).box(0, 0.03, 0, BW, 0.06, BD).geometry(); }
function ringGeometry() { const b = new Batch(true); ringBoxes(b, BW, BD, 0, 0.55, 0.32, colours().band); return b.geometry(); }
function parapetGeometry() { const c = colours(), b = new Batch(true); ringBoxes(b, BW, BD, 0.05, 0.75, 0.3, c.parapet); ringBoxes(b, BW, BD, 0.455, 0.05, 0.4, c.coping); return b.geometry(); }
function roofGeometry() {   // open roof beams with a small plant deck at one end
  const c = colours(), b = new Batch(true);
  for (const x of [-3.25, 0, 3.25]) b.box(x, -0.15, 0, 0.2, 0.38, BD - 0.3, c.beam);
  b.box(-5.0, 0.05, 0, 2.6, 0.08, 2.4, c.deck); b.box(-5.0, 0.65, -0.3, 2.0, 1.1, 1.4, c.plant); b.cyl(-5.0, 1.2, 1.32, 0.45, 0.34, c.fan, 14);
  return b.geometry();
}
function canopyGeometry() {   // the entrance: a steel door portal in the glass and a canopy on two posts; faces local +z
  const c = colours(), b = new Batch(true);
  for (const sx of [-1, 1]) { b.box(sx * 1.25, 1.35, 0, 0.12, 2.7, 0.2, c.door); b.cyl(sx * 1.95, 0, 3.0, 1.65, 0.07, c.steel); }
  b.box(0, 2.75, 0, 2.62, 0.14, 0.2, c.door); b.box(0, 3.08, 0.9, 4.3, 0.18, 1.85, c.steel);
  return b.geometry();
}
function siteGeometry(storeys) {   // a site with hoarding and a gate; 0: ground slab and starter bars, else a concrete frame with scaffold
  const c = colours(), b = new Batch(true), top = storeys * FH;
  b.box(0, 0.15, 0, BW, 0.3, BD, c.concrete);
  const cols = [-6.1, -2.05, 2.05, 6.1], rows = [-4.6, 0, 4.6];
  const starters = (y0, len) => { for (const x of cols) for (const z of rows) for (const [dx, dz] of [[-0.12, -0.12], [0.12, -0.12], [-0.12, 0.12], [0.12, 0.12]]) b.box(x + dx, y0 + len / 2, z + dz, 0.035, len, 0.035, c.rebar); };
  // hoarding round the plot, a gate on the +x side
  const hw = PW / 2 - 0.3, hd = PD / 2 - 0.3;
  for (const sz of [-1, 1]) { b.box(0, 1.1, sz * hd, 2 * hw, 2.2, 0.06, c.hoard); b.box(0, 2.22, sz * hd, 2 * hw, 0.06, 0.1, c.hoardTop); }
  b.box(-hw, 1.1, 0, 0.06, 2.2, 2 * hd, c.hoard); b.box(-hw, 2.22, 0, 0.1, 0.06, 2 * hd, c.hoardTop);
  for (const sz of [-1, 1]) { b.box(hw, 1.1, sz * (hd + 2.6) / 2, 0.06, 2.2, hd - 2.6, c.hoard); b.box(hw, 2.22, sz * (hd + 2.6) / 2, 0.1, 0.06, hd - 2.6, c.hoardTop); }
  if (!storeys) {   // early days: starter bars, the first column forms, a site cabin, pallets and a spoil heap
    starters(0.3, 1.6);
    for (const [x, z] of [[-6.1, -4.6], [-2.05, -4.6], [-6.1, 0]]) b.box(x, 0.3 + 1.5, z, 0.55, 3.0, 0.55, c.form);
    b.box(-3.6, 0.3 + 1.3, 3.2, 6.0, 2.6, 2.4, c.cab); b.box(-3.6, 0.3 + 2.66, 3.2, 6.1, 0.12, 2.5, c.steel); b.box(-1.6, 0.3 + 1.1, 1.98, 0.9, 2.0, 0.05, c.door);
    for (const [x, z] of [[3.0, -2.6], [4.4, -2.6], [3.0, -1.2]]) { b.box(x, 0.38, z, 1.2, 0.16, 1.0, c.board); b.box(x, 0.76, z, 1.1, 0.6, 0.9, c.weight); }
    b.push(new THREE.ConeGeometry(2.4, 1.5, 9), mat(4.6, 0.3 + 0.75, 2.3, 0.4, 1, 1, 0.8), c.spoil);
    return b.geometry();
  }
  for (let k = 1; k <= storeys; k++) {
    for (const x of cols) for (const z of rows) b.box(x, (k - 1) * FH + 0.3 + (FH - 0.3) / 2, z, 0.4, FH - 0.3, 0.4, c.concrete);
    b.box(0, k * FH + 0.15, 0, BW, 0.3, BD, c.concrete);
  }
  starters(top + 0.3, 1.1);                                                                                           // starter bars for the next floor
  b.box(4.4, (top + 2.6) / 2, -2.2, 3.0, top + 2.6, 3.6, c.core);                                                     // stair and lift core
  b.box(-4.0, top + 0.42, 2.6, 4.0, 0.24, 3.0, c.form); b.box(-1.2, top + 0.5, -3.2, 2.4, 0.4, 1.2, c.weight);        // formwork and a pallet for the next pour
  // scaffold: two lines of standards, ledgers every lift, boarded decks, a brace; on the +z and +x faces
  const H = top + 1.2, t = c.tube;
  for (const [axis, len, off, o0, o1] of [["x", BW + 1.6, BD / 2, 0.35, 1.35], ["z", BD + 1.6, BW / 2, 0.3, 1.0]]) {
    const n = Math.round(len / 2.5), om = (o0 + o1) / 2, ob = o1 - o0 - 0.05;
    for (let k = 0; k <= n; k++) { const s = -len / 2 + k * len / n;
      for (const o of [o0, o1]) { if (axis === "x") b.box(s, H / 2, off + o, 0.06, H, 0.06, t); else b.box(off + o, H / 2, s, 0.06, H, 0.06, t); } }
    for (let y = 2; y <= H; y += 2) {
      for (const o of [o0, o1]) { if (axis === "x") b.box(0, y, off + o, len, 0.06, 0.06, t); else b.box(off + o, y, 0, 0.06, 0.06, len, t); }
      if (axis === "x") b.box(0, y - 0.05, off + om, len, 0.05, ob, c.board); else b.box(off + om, y - 0.05, 0, ob, 0.05, len, c.board);
    }
    for (let k = 0; k < n; k += 2) { const s0 = -len / 2 + k * len / n, s1 = -len / 2 + Math.min(n, k + 2) * len / n;
      if (axis === "x") b.bar([s0, 0.1, off + o1], [s1, Math.min(H, 4.2), off + o1], 0.05, t); else b.bar([off + o1, 0.1, s0], [off + o1, Math.min(H, 4.2), s1], 0.05, t); }
  }
  return b.geometry();
}
function netGeometry() { const b = new Batch(false); b.quad(BW / 2 + 1.06, 0, 1, 0, BD + 1.6, 0, 1); return b.geometry(); }   // unit height, on the +x scaffold
function craneGeometry() {   // a flat-top tower crane: lattice mast, jib along +x, counter-jib with weights, cab, hook
  const c = colours(), b = new Batch(true), Hm = 30, y = c.crane, s = 0.85;
  b.box(0, 0.5, 0, 3.6, 1.0, 3.6, c.weight);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * s, Hm / 2, sz * s, 0.14, Hm, 0.14, y);
  for (let h0 = 1; h0 < Hm; h0 += 2.5) {
    const h1 = Math.min(Hm, h0 + 2.5);
    for (const [ax, az, bx, bz] of [[-s, -s, s, -s], [s, -s, s, s], [s, s, -s, s], [-s, s, -s, -s]]) { b.bar([ax, h0, az], [bx, h0, bz], 0.07, y); b.bar([ax, h0, az], [bx, h1, bz], 0.07, y); }
  }
  b.box(0, Hm + 0.5, 0, 2.6, 1.0, 2.6, y);
  b.box(0.4, Hm + 1.6, -1.95, 1.7, 1.2, 1.9, c.cab); b.box(0.4, Hm + 2.65, -1.95, 1.7, 0.9, 1.9, c.cabGlass);
  const J = Hm + 1.2, top = Hm + 2.7;
  for (const sz of [-0.75, 0.75]) b.box(16.6, J, sz, 30.8, 0.14, 0.14, y);
  b.box(16.6, top, 0, 30.8, 0.14, 0.14, y);
  for (let x = 1.2; x < 31.5; x += 2.4) { b.bar([x, J, -0.75], [x, J, 0.75], 0.06, y); b.bar([x, J, -0.75], [x + 1.2, top, 0], 0.06, y); b.bar([x, J, 0.75], [x + 1.2, top, 0], 0.06, y); }
  for (const sz of [-0.9, 0.9]) b.box(-6.6, J, sz, 10.6, 0.16, 0.16, y);
  b.box(-6.4, J + 0.08, 0, 9.8, 0.06, 1.8, c.deck);
  for (const x of [-10.4, -11.2]) b.box(x, J - 0.6, 0, 0.75, 2.4, 2.0, c.weight);
  b.box(-7.6, J + 0.65, 0, 1.4, 1.0, 1.4, c.cab);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.bar([sx * 1.1, Hm + 1.0, sz * 1.1], [0, Hm + 7.5, 0], 0.12, y);
  b.bar([0, Hm + 7.5, 0], [21, top, 0], 0.05, c.rope); b.bar([0, Hm + 7.5, 0], [-11.6, J + 0.2, 0], 0.05, c.rope);
  b.box(15, J - 0.35, 0, 1.2, 0.4, 1.7, y);
  for (const sz of [-0.25, 0.25]) b.box(15, J - 0.55 - 8, sz, 0.03, 16, 0.03, c.rope);
  b.box(15, J - 17.0, 0, 0.5, 0.8, 0.36, y);
  return b.geometry();
}

// ---------- the shared district renderer ----------
function dstate(HQ) { let D = DS.get(HQ); if (!D) DS.set(HQ, D = { list: [], meshes: null, root: null, dirty: true, queued: false, cap: {} }); return D; }
function buildMeshes(HQ, D) {
  const Mt = materials(), n = Math.max(1, D.list.length), root = new THREE.Group(); root.name = "cx-districts";
  // districts sit at or beyond the edge of the sun's shadow box (fixed at the origin): they do not cast
  const make = (key, geo, mt, cap, cast) => { const m = own(new THREE.InstancedMesh(geo, mt, cap), cast); m.name = "cx-district-" + key; m.frustumCulled = false; m.count = 0; root.add(m); D.cap[key] = cap; return m; };
  D.meshes = {
    kerb: make("kerb", kerbGeometry(), Mt.frame, n, false),
    dirt: make("dirt", dirtGeometry(Mt.tile.dirt), Mt.dirt, n, false),
    site0: make("site0", siteGeometry(0), Mt.site, n, false),
    site1: make("site1", siteGeometry(1), Mt.site, n, false),
    site2: make("site2", siteGeometry(2), Mt.site, n, false),
    net: make("net", netGeometry(), Mt.net, n, false),
    crane: make("crane", craneGeometry(), Mt.crane, n, false),
    pave: make("pave", paveGeometry(Mt.tile.pave), Mt.pave, n, false),
    floor: make("floor", floorGeometry(Mt.tile.conc), Mt.floor, n, false),
    glass: make("glass", curtainGeometry(BW, BD), Mt.glass, n, false),
    mull: make("mull", mullionGeometry(BW, BD, 1.625), Mt.mullion, n, false),
    ring: make("ring", ringGeometry(), Mt.frame, n * 6, false),
    parapet: make("parapet", parapetGeometry(), Mt.frame, n, false),
    roof: make("roof", roofGeometry(), Mt.frame, n, false),
    canopy: make("canopy", canopyGeometry(), Mt.frame, n, false),
  };
  D.meshes.glass.renderOrder = 1; D.meshes.net.renderOrder = 1;
  D.meshes.kerb.onBeforeRender = () => { try { sync(HQ, false); } catch (e) { warn("sync", e); } };   // follow moves, heights and openings
  D.root = root;
}
function grow(D, key, need) {   // more slab rings than allocated: swap in a bigger InstancedMesh
  const old = D.meshes[key]; if (need <= D.cap[key]) return old;
  const cap = Math.ceil(need * 1.5), m = own(new THREE.InstancedMesh(old.geometry, old.material, cap), old.castShadow);
  m.name = old.name; m.frustumCulled = false; m.count = 0; m.renderOrder = old.renderOrder; m.onBeforeRender = old.onBeforeRender;
  D.root.remove(old); old.dispose?.(); D.root.add(m); D.meshes[key] = m; D.cap[key] = cap; return m;
}
function layout(D) {   // recompute every instance from the districts' current state
  const L = {}; for (const k of Object.keys(D.meshes)) L[k] = [];
  const tint = new THREE.Color();
  for (const d of D.list) {
    const { x, z, h, open } = d.now;
    L.kerb.push([mat(x, 0, z)]);
    if (!open) {
      L.dirt.push([mat(x, 0, z)]);
      L["site" + d.stage].push([mat(x, 0, z, d.rot)]);
      if (d.stage) L.net.push([mat(x, 0, z, d.rot, 1, d.stage * FH + 1.2, 1)]);
      if (d.crane) L.crane.push([mat(x + d.craneAt[0], 0, z + d.craneAt[1], d.yaw)]);
      continue;
    }
    L.pave.push([mat(x, 0, z)]);
    tint.set(0xcdcac2).convertSRGBToLinear().lerp(new THREE.Color(d.hex).convertSRGBToLinear(), 0.25).multiplyScalar(1.15);
    L.floor.push([mat(x, 0, z), tint.clone()]);
    L.glass.push([mat(x, 0.06, z, 0, 1, Math.max(0.5, h - 0.06), 1)]);
    L.mull.push([mat(x, 0, z, 0, 1, h, 1)]);
    for (const y of floorsBelow(h)) L.ring.push([mat(x, y - 0.12, z)]);
    L.parapet.push([mat(x, h, z)]); L.roof.push([mat(x, h, z)]);
    const ex = Math.abs(x) >= Math.abs(z);   // the entrance faces the camp
    L.canopy.push([ex ? mat(x - Math.sign(x) * BW / 2, 0, z, -Math.sign(x) * Math.PI / 2) : mat(x, 0, z - Math.sign(z) * BD / 2, z > 0 ? Math.PI : 0)]);
  }
  for (const [k, list] of Object.entries(L)) {
    const m = grow(D, k, list.length);
    list.forEach(([mm, col], i) => { m.setMatrixAt(i, mm); if (col) m.setColorAt(i, col); });
    m.count = list.length; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
}
function sync(HQ, force) {
  const D = DS.get(HQ); if (!D || !D.meshes) return;
  let dirty = !!force || D.dirty;
  for (const d of D.list) {
    const g = d.rec.grp, x = g.position.x, z = g.position.z, h = Math.max(3.4, +g.scale.y || 4), open = !!d.rec.open, o = d.now;
    if (!o || o.x !== x || o.z !== z || Math.abs(o.h - h) > 1e-3 || o.open !== open) { d.now = { x, z, h, open }; dirty = true; }
  }
  if (dirty) { D.dirty = false; layout(D); }
}
function attach(HQ, D) {   // added after the page's grab(), so moving one district never drags the shared meshes along
  D.queued = false;
  if (!D.meshes) buildMeshes(HQ, D);
  if (!D.root.parent) HQ.scene.add(D.root);
  for (const list of Object.values(HQ.parts || {})) { const k = list.indexOf(D.root); if (k >= 0) list.splice(k, 1); }
  sync(HQ, true);
}

towers.district = function (HQ, id, x, z) {
  const dep = (typeof DEPTS !== "undefined" && DEPTS[id]) || [String(id), "#9aa4b2"], hex = dep[1], label = String(dep[0]).toUpperCase();
  const grp = new THREE.Group(); grp.name = "cx-district-" + id; grp.position.set(x, 0, z); grp.scale.y = 4; HQ.scene.add(grp);
  const sign = HQ.label(label, "not open yet", hex, 1.05); sign.position.set(x, 5.4, z); HQ.scene.add(sign);
  const D = dstate(HQ), seed = mix32(strHash(id));
  const rec = { grp, sign, base: 4, level: 1, x, z, hex, name: label, size: 1.05, sub: "not open yet", open: false,
    onHeight() { D.dirty = true; try { sync(HQ, true); } catch (e) { warn("height", e); } } };
  HQ.towers = HQ.towers || {}; HQ.towers[id] = rec;
  const rot = (Math.abs(x) >= Math.abs(z) ? x : z) > 0 ? Math.PI : 0;   // site gate towards the camp
  const ca = [-1.0, -2.6], c = Math.cos(rot), s = Math.sin(rot);   // the mast stands in a slab opening, clear of columns and formwork
  D.list.push({ id, rec, hex, rot, stage: (seed >>> 3) % 3, crane: !(CX.world && CX.world.on && CX.world.on()) && (seed >>> 3) % 3 > 0 && (seed >>> 7) % 4 === 0, yaw: ((seed >>> 11) % 360) * Math.PI / 180,
    craneAt: [ca[0] * c + ca[1] * s, -ca[0] * s + ca[1] * c], now: null });
  D.dirty = true;
  if (!D.queued) { D.queued = true; queueMicrotask(() => { try { attach(HQ, D); } catch (e) { warn("districts", e); } }); }
  return rec;
};

towers.refresh = function (HQ) {   // safe to call every frame: rebuilds only what changed
  const D = HQ && DS.get(HQ); if (!D) return;
  if (!D.meshes || !D.root?.parent) { try { attach(HQ, D); } catch (e) { warn("districts", e); } return; }
  sync(HQ, false);
};
