// 30-people-body.js: CX.people.build, real human figures for the agents (see CONTRACT.md, "CX.people").
// A person is a light skeleton of THREE.Group joints (origin at the feet, facing +z) dressed in lofted, rounded
// shapes: a shaped torso and pelvis, capsule-like limbs with closed joints, a head with nose, ears, eyes and brows,
// a handful of hair styles, hands with thumbs and real shoes. Geometry is built once and shared by everyone; a
// material is made once per colour and shared. About 20-26 meshes per person.
const CX = window.CX = window.CX || {};
const P = CX.people = CX.people || {};

const TAU = Math.PI * 2, HALF = Math.PI / 2;
let GEO = null;                       // shared geometries, built on the first build()
const MATS = Object.create(null);     // shared materials, one per kind and colour

// Palettes (sRGB hex): muted fabrics, leathers and natural hair colours.
const SKIN_FALLBACK = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac, 0xd9a066];
const HAIR = [0x1e1915, 0x2e2219, 0x433022, 0x6b4a30, 0x7d3f22, 0x9a7444, 0xb3925c, 0x8e8984, 0xc4c0ba];
const TROUSERS = [0x1e2431, 0x2a2b2f, 0x151517, 0x857659, 0x545860, 0x2c3c57, 0x463629, 0x4a503f];
const SKIRTS = [0x1e2431, 0x2a2b2f, 0x55262e, 0x3b475a, 0x6a5847, 0x151517];
const SHOES = [0x141210, 0x352215, 0x6e4a2c, 0xe6e4df, 0x8a8d93];
const JACKETS = [0x2c2f35, 0x1f2738, 0x1e1e21, 0x77603f, 0x3a3e45, 0x47392f];
const TIES = [0x5a1e27, 0x1d2a44, 0x262626, 0x3a4836];
const FRAMES = [0x111111, 0x4b2f1d, 0x9a9ea5];
const TIGHTS = [0x2a2527, 0x3a3034];

// ---------- geometry helpers ----------

// A lofted surface through horizontal rings [y, rx, rz, cz, cx] (bottom to top), each a superellipse of exponent p
// (2 = ellipse, higher = boxier). bottom / top: the y of a closing point (null leaves that end open).
// arc [a0, a1]: an open surface over that angle only (x = cos a, z = sin a, so the front, +z, is a = PI / 2).
function loft(rings, n, p, bottom, top, arc) {
  const closed = !arc, m = closed ? n : n + 1, e = 2 / (p || 2), pos = [], idx = [];
  for (const r of rings) {
    for (let k = 0; k < m; k++) {
      const a = closed ? k / n * TAU : arc[0] + (arc[1] - arc[0]) * k / n, c = Math.cos(a), s = Math.sin(a);
      pos.push((r[4] || 0) + r[1] * Math.sign(c) * Math.pow(Math.abs(c), e), r[0],
        (r[3] || 0) + r[2] * Math.sign(s) * Math.pow(Math.abs(s), e));
    }
  }
  const nxt = k => closed ? (k + 1) % n : k + 1;
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < n; k++) {
    const a = i * m + k, b = i * m + nxt(k);
    idx.push(a, a + m, b + m, a, b + m, b);
  }
  if (bottom != null) {
    const r = rings[0], v = pos.length / 3; pos.push(r[4] || 0, bottom, r[3] || 0);
    for (let k = 0; k < n; k++) idx.push(v, k, nxt(k));
  }
  if (top != null) {
    const r = rings[rings.length - 1], v = pos.length / 3, o = (rings.length - 1) * m; pos.push(r[4] || 0, top, r[3] || 0);
    for (let k = 0; k < n; k++) idx.push(o + k, v, o + nxt(k));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// A limb hanging from its joint along -y: radius r0 at the joint, r1 at `len`, [t, r, cz] stations between, and
// rounded ends so a bent elbow or knee stays closed (`cap` < 1 flattens the top one).
function limb(len, r0, r1, mids, n, cap = 1) {
  const pr = [];
  for (const f of [0.94, 0.77, 0.5]) pr.push([r0 * f * cap, r0 * Math.sqrt(1 - f * f), 0]);
  pr.push([0, r0, 0]);
  for (const [t, r, z] of mids) pr.push([-t * len, r, z || 0]);
  pr.push([-len, r1, 0]);
  for (const f of [0.5, 0.77, 0.94]) pr.push([-len - r1 * f, r1 * Math.sqrt(1 - f * f), 0]);
  return loft(pr.reverse().map(([y, r, z]) => [y, r, r, z]), n, 2, -len - r1, r0 * cap);
}

// Merge indexed or plain geometries (position + normal) into one.
function merge(list) {
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let vo = 0, io = 0;
  for (const g of list) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array.subarray(0, c * 3), vo * 3); nor.set(g.attributes.normal.array.subarray(0, c * 3), vo * 3);
    if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i++) idx[io + i] = a[i] + vo; io += a.length; }
    else { for (let i = 0; i < c; i++) idx[io + i] = vo + i; io += c; }
    vo += c; g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3)); out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

const shift = (rings, dy) => rings.map(r => [r[0] - dy, r[1], r[2], r[3] || 0, r[4] || 0]);

// The front surface z of a loft at height y and sideways offset x (for panels that lie on the chest).
function surfZ(rings, p, y, x) {
  let i = 0; while (i < rings.length - 2 && rings[i + 1][0] < y) i++;
  const a = rings[i], b = rings[i + 1], t = Math.min(1, Math.max(0, (y - a[0]) / (b[0] - a[0])));
  const rx = a[1] + (b[1] - a[1]) * t, rz = a[2] + (b[2] - a[2]) * t, cz = (a[3] || 0) + ((b[3] || 0) - (a[3] || 0)) * t;
  return cz + rz * Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, Math.abs(x) / rx), p)), 1 / p);
}

// A thin strip lying on a loft's front between y0 and y1, half-width w(t) (t 0..1 from y0), lifted `off` off it.
function chestStrip(rings, p, y0, y1, w, off, rows) {
  const pos = [], idx = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows, y = y0 + (y1 - y0) * t, hw = w(t);
    for (const x of [-hw, 0, hw]) pos.push(x, y, surfZ(rings, p, y, x) + off);
  }
  for (let i = 0; i < rows; i++) { const a = i * 3; idx.push(a, a + 1, a + 4, a, a + 4, a + 3, a + 1, a + 2, a + 5, a + 1, a + 5, a + 4); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function sphereBand(p0, p1, top, bottom, nu, nv) {
  const pos = [], idx = [];
  for (let i = 0; i <= nu; i++) {
    const u = i / nu, ph = p0 + (p1 - p0) * u, t0 = top(u);
    for (let k = 0; k <= nv; k++) { const th = t0 + (bottom - t0) * k / nv; pos.push(-Math.cos(ph) * Math.sin(th), Math.cos(th), Math.sin(ph) * Math.sin(th)); }
  }
  for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++) { const a = i * (nv + 1) + k, b = a + nv + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function ball(sx, sy, sz, x, y, z, ws, hs, rx) {
  const g = new THREE.SphereGeometry(1, ws || 10, hs || 8); g.scale(sx, sy, sz); if (rx) g.rotateX(rx); g.translate(x, y, z); return g;
}

// ---------- the shared shapes (all heights below are in av space: metres above the feet) ----------

// Torso rings [y, half width, half depth, centre z]: A is broader in the shoulders, B has a waist, bust and hips.
const TORSO_A = [[0.97, 0.146, 0.098, 0.002], [1.03, 0.146, 0.099, 0.006], [1.10, 0.150, 0.103, 0.011], [1.18, 0.158, 0.109, 0.015],
  [1.26, 0.168, 0.115, 0.017], [1.33, 0.178, 0.117, 0.015], [1.385, 0.190, 0.112, 0.010], [1.425, 0.199, 0.101, 0.003],
  [1.452, 0.187, 0.088, -0.003], [1.468, 0.160, 0.079, -0.006], [1.488, 0.117, 0.067, -0.010], [1.505, 0.072, 0.054, -0.012], [1.514, 0.050, 0.048, -0.012]];
const TORSO_B = [[0.97, 0.140, 0.094, 0.002], [1.03, 0.130, 0.089, 0.006], [1.10, 0.133, 0.092, 0.011], [1.17, 0.140, 0.100, 0.017],
  [1.23, 0.150, 0.115, 0.027], [1.29, 0.156, 0.117, 0.025], [1.35, 0.164, 0.105, 0.012], [1.40, 0.179, 0.094, 0.004],
  [1.438, 0.181, 0.085, -0.003], [1.456, 0.150, 0.076, -0.006], [1.478, 0.108, 0.064, -0.010], [1.496, 0.066, 0.051, -0.012], [1.503, 0.048, 0.045, -0.012]];
// untucked tops (tees, knitwear) hang over the waistband
const HEM_A = [[0.905, 0.185, 0.126, -0.011], [0.95, 0.178, 0.120, -0.008], [1.0, 0.165, 0.110, -0.002]];
const HEM_B = [[0.905, 0.197, 0.131, -0.016], [0.95, 0.185, 0.122, -0.010], [1.0, 0.165, 0.106, -0.002]];
const PELVIS_A = [[0.825, 0.05, 0.05, 0.0], [0.84, 0.105, 0.085, -0.003], [0.86, 0.148, 0.102, -0.007], [0.89, 0.168, 0.110, -0.011],
  [0.93, 0.171, 0.112, -0.012], [0.98, 0.160, 0.106, -0.006], [1.0, 0.156, 0.103, -0.003], [1.022, 0.134, 0.090, 0.0]];
const PELVIS_B = [[0.825, 0.05, 0.05, 0.0], [0.84, 0.11, 0.088, -0.004], [0.86, 0.158, 0.106, -0.008], [0.89, 0.180, 0.116, -0.014],
  [0.93, 0.183, 0.117, -0.016], [0.98, 0.165, 0.105, -0.008], [1.0, 0.152, 0.099, -0.004], [1.022, 0.128, 0.086, 0.0]];
const HEAD = [[-0.030, 0.018, 0.016, 0.066], [-0.022, 0.034, 0.028, 0.060], [-0.008, 0.048, 0.050, 0.044], [0.010, 0.060, 0.072, 0.024],
  [0.032, 0.068, 0.088, 0.010], [0.058, 0.073, 0.097, 0.003], [0.088, 0.077, 0.101, 0.0], [0.118, 0.079, 0.102, -0.004],
  [0.148, 0.075, 0.097, -0.008], [0.172, 0.062, 0.082, -0.011], [0.188, 0.042, 0.058, -0.013], [0.196, 0.018, 0.026, -0.014]];

function buildGeometry() {
  const G = {};
  const hipsY = 0.92, torsoY = 1.02, neckY = 1.47;
  // torso (torso-local), tucked and untucked, both builds; pelvis (hips-local)
  const tor = (rings, hem) => loft(shift(hem ? hem.concat(rings.slice(2)) : rings, torsoY), 24, 2.4, (hem ? 0.90 : 0.965) - torsoY, (rings === TORSO_A ? 1.518 : 1.507) - torsoY);
  G.torsoA = tor(TORSO_A); G.torsoA2 = tor(TORSO_A, HEM_A); G.torsoB = tor(TORSO_B); G.torsoB2 = tor(TORSO_B, HEM_B);
  G.pelvisA = loft(shift(PELVIS_A, hipsY), 22, 2.3, 0.818 - hipsY, 1.03 - hipsY);
  G.pelvisB = loft(shift(PELVIS_B, hipsY), 22, 2.3, 0.818 - hipsY, 1.03 - hipsY);
  G.belt = loft(shift([[0.976, 0.167, 0.113, -0.006], [0.99, 0.167, 0.112, -0.005], [1.006, 0.162, 0.109, -0.004], [1.017, 0.153, 0.103, -0.002], [1.02, 0.149, 0.1, 0.0]], hipsY), 22, 2.3, null, null);
  // a jacket's skirt over the hips, and the shirt and tie showing in its V (torso-local, on the jacket's front)
  G.jacketHem = loft(shift([[0.835, 0.184, 0.127, -0.010], [0.90, 0.183, 0.126, -0.012], [0.96, 0.176, 0.121, -0.008], [1.02, 0.164, 0.114, 0.0]], hipsY), 22, 2.3, null, null);
  for (const [k, rings] of [["A", TORSO_A], ["B", TORSO_B]]) {
    const r = shift(rings, torsoY);
    G["shirtV" + k] = chestStrip(r, 2.4, 1.215 - torsoY, 1.478 - torsoY, t => 0.056 * t, 0.003, 10);
    G["tie" + k] = merge([chestStrip(r, 2.4, 1.235 - torsoY, 1.452 - torsoY, t => t < 0.08 ? 0.24 * t : 0.019 - 0.008 * t, 0.007, 10),
      ball(0.015, 0.012, 0.01, 0, 1.458 - torsoY, surfZ(r, 2.4, 1.458 - torsoY, 0) + 0.008)]);
  }
  G.collar = loft(shift([[1.462, 0.078, 0.072, -0.006], [1.49, 0.073, 0.068, -0.006], [1.518, 0.066, 0.062, -0.007]], torsoY), 20, 2, null, 1.522 - torsoY);
  G.neck = loft(shift([[1.43, 0.058, 0.054, 0], [1.50, 0.054, 0.051, 0], [1.56, 0.050, 0.048, 0.002], [1.60, 0.047, 0.045, 0.004]], neckY), 16, 2, 1.425 - neckY, 1.605 - neckY);
  // head (head-local, origin at the top of the neck), with nose and ears; the face's dark details; hair
  G.head = merge([loft(HEAD, 28, 2.15, -0.034, 0.199), ball(0.0075, 0.022, 0.0105, 0, 0.074, 0.1, 8, 8, -0.32), ball(0.0105, 0.0085, 0.0105, 0, 0.055, 0.1075, 8, 6), ball(0.0155, 0.0072, 0.0085, 0, 0.051, 0.1, 10, 6),
    ball(0.011, 0.028, 0.019, 0.077, 0.073, -0.008), ball(0.011, 0.028, 0.019, -0.077, 0.073, -0.008)]);
  G.features = merge([ball(0.0105, 0.0085, 0.006, 0.031, 0.091, 0.0915, 8, 6), ball(0.0105, 0.0085, 0.006, -0.031, 0.091, 0.0915, 8, 6),
    ball(0.016, 0.0027, 0.004, 0, 0.025, 0.095, 8, 4)]);
  const brows = () => [-1, 1].map(s => { const g = new THREE.BoxGeometry(0.03, 0.005, 0.006); g.rotateZ(-s * 0.1); g.translate(s * 0.033, 0.113, 0.0885); return g; });
  const cap = (theta, tilt, rx, ry, rz, cy, cz) => { const g = new THREE.SphereGeometry(1, 28, 16, 0, TAU, 0, theta); g.rotateX(-tilt); g.scale(rx, ry, rz); g.translate(0, cy, cz); return g; };
  const capStd = () => cap(1.75, 0.73, 0.087, 0.106, 0.111, 0.104, -0.01);
  const curtain = (rings, open) => loft(rings, 22, 2, null, null, [HALF + open, HALF + TAU - open]);
  G.hair = {
    short: merge([capStd(), ...brows()]),
    crop: merge([cap(1.72, 0.76, 0.0838, 0.1015, 0.1065, 0.103, -0.009), ...brows()]),
    side: merge([capStd(), ball(0.072, 0.024, 0.052, 0.012, 0.183, 0.035, 12, 8), ...brows()]),
    bob: merge([capStd(), curtain([[-0.026, 0.090, 0.104, -0.014], [0.0, 0.096, 0.113, -0.013], [0.05, 0.096, 0.116, -0.012], [0.10, 0.092, 0.115, -0.011], [0.13, 0.087, 0.111, -0.010]], 0.85), ...brows()]),
    long: merge([capStd(), curtain([[-0.165, 0.086, 0.07, -0.048], [-0.10, 0.092, 0.086, -0.036], [-0.04, 0.095, 0.104, -0.022], [0.02, 0.096, 0.114, -0.014], [0.08, 0.093, 0.116, -0.012], [0.13, 0.087, 0.111, -0.010]], 0.9), ...brows()]),
    bun: merge([capStd(), ball(0.038, 0.034, 0.036, 0, 0.168, -0.092, 14, 10), ...brows()]),
    pony: merge([capStd(), ball(0.02, 0.016, 0.02, 0, 0.098, -0.112, 8, 6), (() => { const g = ball(0.021, 0.082, 0.023, 0, 0, 0, 12, 10); g.rotateX(0.2); g.translate(0, 0.03, -0.124); return g; })(), ...brows()]),
    // a horseshoe of hair round the back and over the ears, the crown and forehead bare
    bald: merge([(() => { const g = sphereBand(HALF + 1.05, HALF + TAU - 1.05, u => 1.02 + 0.5 * Math.pow(Math.abs(u - 0.5) * 2, 1.6), 1.75, 30, 6);
      g.rotateX(-0.73); g.scale(0.0858, 0.1045, 0.1095); g.translate(0, 0.104, -0.01); return g; })(), ...brows()]),
  };
  G.beard = loft([[-0.036, 0.022, 0.02, 0.07], [-0.026, 0.039, 0.033, 0.062], [-0.010, 0.052, 0.054, 0.046], [0.010, 0.0625, 0.0755, 0.026],
    [0.030, 0.0695, 0.0905, 0.012], [0.040, 0.0712, 0.0935, 0.009]], 24, 2.15, -0.039, null, [HALF - 1.38, HALF + 1.38]);
  G.glasses = merge([0, 1].flatMap(i => { const s = i ? 1 : -1;
    const rim = new THREE.TorusGeometry(0.0185, 0.0021, 5, 16); rim.scale(1.15, 1, 1); rim.translate(s * 0.032, 0.092, 0.106);
    const hinge = new THREE.BoxGeometry(0.027, 0.004, 0.004); hinge.translate(s * 0.0665, 0.095, 0.104);
    const arm = new THREE.BoxGeometry(0.0032, 0.0035, 0.104); arm.translate(s * 0.08, 0.095, 0.052);
    return [rim, hinge, arm]; }).concat([(() => { const b = new THREE.BoxGeometry(0.018, 0.003, 0.003); b.translate(0, 0.095, 0.108); return b; })()]));
  // limbs: upper arm (0.29), forearm to the wrist (0.25), thigh (0.45), shin to the ankle (0.39)
  G.upperArm = limb(0.29, 0.047, 0.039, [[0.12, 0.048], [0.4, 0.045], [0.75, 0.041]], 14, 0.38);
  G.forearm = limb(0.25, 0.04, 0.029, [[0.2, 0.042], [0.5, 0.037], [0.85, 0.030]], 14);
  G.sleeve = loft([[-0.135, 0.055, 0.055], [-0.10, 0.056, 0.056], [-0.03, 0.057, 0.057], [0.012, 0.054, 0.054], [0.034, 0.043, 0.043], [0.048, 0.026, 0.026]], 14, 2, -0.135, 0.053);
  G.thigh = limb(0.45, 0.088, 0.063, [[0.15, 0.087], [0.45, 0.079], [0.75, 0.069]], 16);
  // a skirt: an A-line from the waist to mid-thigh on the hips, finished by a panel on each thigh that moves with it
  G.skirtTop = loft(shift([[0.68, 0.212, 0.140, -0.004], [0.74, 0.206, 0.136, -0.006], [0.82, 0.198, 0.130, -0.010], [0.90, 0.188, 0.122, -0.012],
    [0.95, 0.172, 0.112, -0.008], [1.0, 0.150, 0.100, 0.0], [1.03, 0.143, 0.096, 0.0]], hipsY), 24, 2.2, 0.68 - hipsY, 1.035 - hipsY);
  G.skirtPanel = loft([[-0.40, 0.124, 0.118], [-0.33, 0.121, 0.115], [-0.2, 0.114, 0.108], [-0.06, 0.1, 0.095]], 18, 2, -0.40, -0.03);
  G.shin = limb(0.39, 0.06, 0.052, [[0.25, 0.06], [0.6, 0.056]], 14);
  G.calf = limb(0.39, 0.05, 0.032, [[0.2, 0.054, -0.008], [0.5, 0.045, -0.004], [0.85, 0.034]], 14);
  G.hand = [1, -1].map(side => { const m = -side;   // left (+x) then right; the palm faces the body, the thumb forward
    return merge([loft([[-0.164, 0.008, 0.03, 0.001, m * 0.036], [-0.159, 0.0105, 0.037, 0.002, m * 0.033], [-0.146, 0.012, 0.040, 0.003, m * 0.022],
      [-0.124, 0.0135, 0.042, 0.003, m * 0.009], [-0.098, 0.017, 0.045, 0.004, m * 0.001], [-0.065, 0.02, 0.046, 0.004, 0], [-0.03, 0.019, 0.04, 0.002, 0],
      [0, 0.016, 0.03, 0, 0], [0.01, 0.013, 0.022, 0, 0]], 14, 3, -0.167, 0.016),
      loft([[-0.088, 0.0085, 0.0085, 0.046, m * 0.021], [-0.08, 0.0105, 0.0105, 0.045, m * 0.019], [-0.06, 0.0115, 0.0115, 0.04, m * 0.014],
        [-0.04, 0.012, 0.012, 0.032, m * 0.008], [-0.02, 0.012, 0.012, 0.026, m * 0.004]], 10, 2, -0.093, -0.012)]); });
  // a shoe in ankle-local space: flat sole at y -0.08, heel at z -0.07, toe at z 0.2
  const shoe = loft([[-0.068, 0.022, 0.03], [-0.06, 0.033, 0.042], [-0.04, 0.038, 0.048], [0, 0.040, 0.050], [0.06, 0.045, 0.040],
    [0.12, 0.047, 0.030], [0.16, 0.043, 0.024], [0.185, 0.034, 0.019], [0.198, 0.019, 0.012]].map(([s, hw, hh]) => [s, hw, hh, 0.08 - hh, 0]), 16, 3, -0.073, 0.203);
  shoe.rotateX(HALF); G.shoe = shoe;
  return G;
}

// ---------- materials ----------

function linearOutput() {   // the render module draws in linear light with sRGB output; then colours must be linear
  try { if (typeof HQ !== "undefined" && HQ && HQ.renderer) return HQ.renderer.outputEncoding === THREE.sRGBEncoding; } catch (e) { /* no page HQ */ }
  return !!(CX.render && CX.render.setup);
}
function mat(kind, hex, rough, metal, side) {
  const key = kind + ":" + hex;
  if (MATS[key]) return MATS[key];
  const c = new THREE.Color(hex); if (linearOutput()) c.convertSRGBToLinear();
  const m = new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal || 0 });
  if (side) m.side = side;
  m.userData.cx = true; m.userData.cxPeople = true; m.name = "person-" + kind;
  return (MATS[key] = m);
}

// The department colour as a believable dyed fabric: far less saturated, at a wearable lightness.
function muted(hex, light, k) {
  const c = new THREE.Color(hex), hsl = { h: 0, s: 0, l: 0 }; c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(0.34, hsl.s * 0.3 + 0.05), light + 0.12 * k);
  return c.getHex();
}
// The page's skin palette is cartoon-bright; keep each tone but at a real skin's saturation and reflectance.
function skinTone(hex) {
  const c = new THREE.Color(hex), hsl = { h: 0, s: 0, l: 0 }; c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(0.5, hsl.s * 0.62), hsl.l * 0.8);
  return c.getHex();
}

function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (r, list) => list[Math.min(list.length - 1, Math.floor(r() * list.length))];
const hashName = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

// ---------- the person ----------

P.build = function build(agent, hex, opts) {
  if (!window.THREE) return null;
  const G = GEO || (GEO = buildGeometry());
  agent = agent || {};
  const name = String(agent.name || agent.id || "agent");
  const hash = (typeof hashOf === "function" ? hashOf : hashName)(name);
  const r = rng(hash ^ 0x5bd1e995);
  const skins = (typeof SKIN !== "undefined" && SKIN && SKIN.length) ? SKIN : SKIN_FALLBACK;
  const skinIdx = hash % skins.length, skinHex = skins[skinIdx];
  let lead = agent.tier === "apex";
  try { if (!lead && typeof isLead === "function") lead = !!isLead(agent); } catch (e) { /* no org chart yet */ }

  // who this is: build, hair, clothes, accessories
  const fem = r() < 0.5, darkSkin = skinHex === 0xc68642 || skinHex === 0x8d5524 || skinIdx === 2 || skinIdx === 3;
  const style = fem ? pick(r, ["bob", "long", "long", "bun", "pony", "short"]) : pick(r, ["short", "short", "side", "side", "crop", "bald"]);
  const hairHex = darkSkin ? (r() < 0.12 ? HAIR[7] : HAIR[r() < 0.6 ? 0 : 1]) : (r() < 0.08 ? pick(r, [HAIR[7], HAIR[8]]) : HAIR[Math.floor(r() * 7)]);
  const beard = !fem && r() < 0.22, glasses = r() < 0.28, width = 0.95 + r() * 0.1;
  const top = lead ? "jacket" : (r() < 0.32 ? "tee" : "shirt");
  const skirt = fem && r() < 0.5;
  const lowHex = skirt ? pick(r, SKIRTS) : pick(r, TROUSERS);
  const shoeHex = lead ? pick(r, [SHOES[0], SHOES[1], SHOES[0]]) : pick(r, SHOES);
  const shirtHex = muted(hex || 0x7f8794, top === "jacket" ? 0.58 : top === "tee" ? 0.36 : 0.44, Math.floor(r() * 4) / 3);   // 4 shades a department
  const jacketHex = agent.tier === "apex" ? pick(r, [JACKETS[1], JACKETS[0]]) : pick(r, JACKETS);
  const tie = lead && !fem && (agent.tier === "apex" || r() < 0.55);
  const frameHex = pick(r, FRAMES), tightsHex = r() < 0.5 ? pick(r, TIGHTS) : null, tieHex = pick(r, TIES);

  const M = {
    skin: mat("skin", skinTone(skinHex), 0.62), hair: mat("hair", hairHex, 0.74, 0, THREE.DoubleSide), eyes: mat("eyes", 0x231815, 0.4),
    shirt: mat("cloth", shirtHex, 0.86), low: mat(skirt ? "skirt" : "trousers", lowHex, 0.9), shoe: mat("shoe", shoeHex, shoeHex === SHOES[3] || shoeHex === SHOES[4] ? 0.75 : 0.42),
    jacket: mat("jacket", jacketHex, 0.82), belt: mat("belt", 0x1c1612, 0.5), tie: mat("tie", tieHex, 0.6),
    frame: mat("frame", frameHex, frameHex === FRAMES[2] ? 0.3 : 0.4, frameHex === FRAMES[2] ? 0.7 : 0),
  };
  M.legs = skirt ? (tightsHex ? mat("tights", tightsHex, 0.7) : M.skin) : M.low;
  const topMat = top === "jacket" ? M.jacket : M.shirt;

  const av = new THREE.Group(); av.name = "person:" + name;
  const sc = opts && opts.scale > 0 ? opts.scale : 1; av.scale.setScalar(sc);
  const joint = (parent, x, y, z, nm) => { const g = new THREE.Group(); g.name = nm; g.position.set(x, y, z); parent.add(g); return g; };
  const meshes = [], lod1 = [], lod2 = [];   // details dropped beyond ~25 m (face) and ~70 m (small parts)
  const part = (geo, m, parent, sx, sy, sz, lod) => { const me = new THREE.Mesh(geo, m); if (sx) me.scale.set(sx, sy || sx, sz || sx);
    me.castShadow = true; me.receiveShadow = true; parent.add(me); meshes.push(me); if (lod) (lod === 1 ? lod1 : lod2).push(me); return me; };

  // the skeleton (CONTRACT.md: hips 0.92, hips x +-0.1, knees 0.45 below, shoulders x +-0.2 at 1.45, elbows 0.29 below)
  const j = {};
  j.hips = joint(av, 0, 0.92, 0, "hips");
  j.torso = joint(j.hips, 0, 0.10, 0, "torso");
  j.neck = joint(j.torso, 0, 0.45, -0.01, "neck");
  j.head = joint(j.neck, 0, 0.085, 0.01, "head");
  j.shL = joint(j.torso, 0.2, 0.43, 0, "shL"); j.shR = joint(j.torso, -0.2, 0.43, 0, "shR");
  j.elL = joint(j.shL, 0, -0.29, 0, "elL"); j.elR = joint(j.shR, 0, -0.29, 0, "elR");
  j.hipL = joint(j.hips, 0.1, 0, 0, "hipL"); j.hipR = joint(j.hips, -0.1, 0, 0, "hipR");
  j.kneeL = joint(j.hipL, 0, -0.45, 0, "kneeL"); j.kneeR = joint(j.hipR, 0, -0.45, 0, "kneeR");
  j.ankleL = joint(j.kneeL, 0, -0.39, 0, "ankleL"); j.ankleR = joint(j.kneeR, 0, -0.39, 0, "ankleR");

  // body and clothes
  const wz = 0.5 + 0.5 * width, k = fem ? "B" : "A";
  if (skirt) part(G.skirtTop, M.low, j.hips, width, 1, wz);
  else part(fem ? G.pelvisB : G.pelvisA, M.low, j.hips, width, 1, wz);
  if (!skirt && top !== "tee") part(G.belt, M.belt, j.hips, width, 1, wz, 2);
  const untucked = top === "tee";
  const torso = part(untucked ? (fem ? G.torsoB2 : G.torsoA2) : (fem ? G.torsoB : G.torsoA), topMat, j.torso,
    top === "jacket" ? width * 1.035 : width, 1, top === "jacket" ? wz * 1.05 : wz);
  if (top === "jacket") {
    part(G.jacketHem, M.jacket, j.hips, width * (fem ? 1.04 : 1), 1, wz);
    part(G["shirtV" + k], M.shirt, j.torso, width * 1.035, 1, wz * 1.05, 2);
    if (tie) part(G["tie" + k], M.tie, j.torso, width * 1.035, 1, wz * 1.05, 2);
  }
  if (top !== "tee") part(G.collar, M.shirt, j.torso, fem ? 0.93 : 1, 1, fem ? 0.93 : 1, 2);
  part(G.neck, M.skin, j.neck, fem ? 0.9 : 1, 1, fem ? 0.92 : 1);
  const headGrp = new THREE.Group(); j.head.add(headGrp); if (fem) headGrp.scale.setScalar(0.965);
  const head = part(G.head, M.skin, headGrp);
  part(G.features, M.eyes, headGrp, 0, 0, 0, 1);
  part(G.hair[style], M.hair, headGrp);
  if (beard) part(G.beard, M.hair, headGrp, 0, 0, 0, 2);
  if (glasses) part(G.glasses, M.frame, headGrp, 0, 0, 0, 1);
  // arms: sleeves in the top's colour (jacket sleeves a little fuller), bare forearms under a tee
  // (narrower shoulders hang the arm meshes a little inside the contract's shoulder pivots)
  const armW = fem ? 0.9 : 1, sleeveW = top === "jacket" ? 1.1 : 1.03, hands = [], inset = fem ? 0.015 : 0.004;
  for (const [sh, el, i] of [[j.shL, j.elL, 0], [j.shR, j.elR, 1]]) {
    const ix = (i ? 1 : -1) * inset, w = armW * (untucked ? 1 : sleeveW);
    part(G.upperArm, untucked ? M.skin : topMat, sh, w, 1, w).position.x = ix;
    if (untucked) part(G.sleeve, M.shirt, sh, armW, 1, armW).position.x = ix;
    part(G.forearm, untucked ? M.skin : topMat, el, w, 1, w).position.x = ix;
    const hand = part(G.hand[i], M.skin, el, fem ? 0.92 : 1, 0, 0, 2); hand.position.set(ix, -0.25, 0); hand.name = i ? "handR" : "handL"; hands.push(hand);
  }
  // legs: trousers, or a skirt over bare legs or tights; shoes
  const legW = fem ? 0.95 : 1;
  for (const [hp, kn, an] of [[j.hipL, j.kneeL, j.ankleL], [j.hipR, j.kneeR, j.ankleR]]) {
    if (skirt) part(G.skirtPanel, M.low, hp, width, 1, wz);
    else part(G.thigh, M.low, hp, legW, 1, legW);
    part(skirt ? G.calf : G.shin, M.legs, kn, legW, 1, legW);
    part(G.shoe, M.shoe, an, fem ? 0.93 : 1, 0, 0, 2);
  }
  // Level of detail, decided from the torso's own draw (so nothing runs while the person is off screen), one frame late
  // and with a little hysteresis: a far-off person draws ~14 meshes instead of ~22. Hidden parts still raycast.
  torso.userData.lod = 0;
  torso.onBeforeRender = function (renderer, scene, camera) {
    const e = this.matrixWorld.elements, c = camera.matrixWorld.elements;
    const d2 = (e[12] - c[12]) * (e[12] - c[12]) + (e[13] - c[13]) * (e[13] - c[13]) + (e[14] - c[14]) * (e[14] - c[14]);
    const was = this.userData.lod, h = was ? 0.92 : 1.08;   // hysteresis around 25 m and 70 m
    const lvl = d2 > 4900 * (was === 2 ? 0.85 : 1.15) ? 2 : d2 > 625 * h * h ? 1 : 0;
    if (lvl === was) return;
    this.userData.lod = lvl;
    for (let i = 0; i < lod1.length; i++) lod1[i].visible = lvl < 1;
    for (let i = 0; i < lod2.length; i++) lod2[i].visible = lvl < 2;
  };
  av.userData.person = { fem, style, top, skirt, lead, meshes: meshes.length, far: meshes.length - lod1.length - lod2.length };
  return { av, j, torso, hands, head };
};
