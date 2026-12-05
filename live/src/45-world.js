// 45-world.js: CX.world, the city's layout (v42). Three rebuilt worlds besides the original walled camp:
//   garden  "Garden Campus": no walls. Lawns, a canal ring where the walls stood, a round plaza, curving tree-lined walks
//           from the plaza to every department, and the districts strung along a parkway loop outside.
//   ring    "Ring City": everything round. A plaza, three ring boulevards and eight avenues; departments and civic
//           buildings sit in the rings, districts on both sides of an outer ring road. Every street loops back.
//   isles   "Sky Isles": a lake with islands joined by glowing bridges. Downtown on the middle island, a department
//           island at each corner, and ten district islands on an outer ring of bridges.
// Every world has a path network: the page's walkers follow it (CX.world.route), so people stroll along paths and over
// bridges instead of cutting through walls. "classic" keeps the original camp and changes nothing.
// Pick one with ?world=<id> in the address, Search > "World layout", or window.CX_WORLD_DEFAULT (a built preview).
// The page calls layout() while it defines ZONES and SYSTEMS (before DEFAULT_ZONES), huts(), obstacles(), plots() and
// survey() from its city helpers, build(HQ) from buildOffice, and route() from walk(). Nothing here runs at load time.
const CX = window.CX = window.CX || {};
const W = CX.world = CX.world || {};
const warn = (m, e) => { try { console.warn("CX world: " + m, e); } catch (_) { /* nothing */ } };

W.LIST = [
  { id: "classic", name: "Walled camp", sub: "the original city: walls, gates, barracks rows" },
  { id: "garden", name: "Garden Campus", sub: "no walls: lawns, a canal ring, curving tree-lined walks" },
  { id: "ring", name: "Ring City", sub: "round plazas and ring boulevards; every street loops back" },
  { id: "isles", name: "Sky Isles", sub: "islands on a lake joined by glowing bridges" },
];
let current = null;
W.id = function id() {
  if (current) return current;
  let v = null;
  try { v = new URLSearchParams(location.search).get("world"); } catch (_) { /* no URL */ }
  if (!v) try { v = localStorage.getItem("carcass.world"); } catch (_) { /* no storage */ }
  if (!v) v = window.CX_WORLD_DEFAULT;
  return current = W.LIST.some(p => p.id === v) ? v : "classic";
};
W.on = () => W.id() !== "classic" && !!W.L;
W.name = () => (W.LIST.find(p => p.id === W.id()) || W.LIST[0]).name;
W.set = function set(id) {
  if (!W.LIST.some(p => p.id === id)) return;
  try { localStorage.setItem("carcass.world", id); } catch (_) { /* no storage */ }
  try { const u = new URL(location.href); if (u.searchParams.has("world")) { u.searchParams.set("world", id); history.replaceState(null, "", u); } } catch (_) { /* fine */ }
  setTimeout(() => { try { location.reload(); } catch (_) { /* nothing */ } }, 500);
};

/* ---------- geometry helpers (plain arrays, no THREE, so the layout can be checked anywhere) ---------- */
const TAU = Math.PI * 2;
const hyp = Math.hypot;
function resample(pts, step, closed) {   // evenly spaced points along a polyline
  const src = closed ? pts.concat([pts[0]]) : pts, out = [src[0].slice()];
  let carry = 0;
  for (let i = 1; i < src.length; i++) {
    const [ax, az] = src[i - 1], [bx, bz] = src[i], L = hyp(bx - ax, bz - az);
    let d = step - carry;
    while (d <= L) { out.push([ax + (bx - ax) * d / L, az + (bz - az) * d / L]); d += step; }
    carry = L - (d - step);
  }
  const last = src[src.length - 1], tail = out[out.length - 1];
  if (!closed && hyp(last[0] - tail[0], last[1] - tail[1]) > step * 0.3) out.push(last.slice());
  if (closed && out.length > 2 && hyp(out[0][0] - tail[0], out[0][1] - tail[1]) < step * 0.5) out.pop();
  return out;
}
function curve(ctrl, step = 2.5, closed = false) {   // Catmull-Rom through the control points
  const n = ctrl.length, out = [], get = i => closed ? ctrl[(i + n) % n] : ctrl[Math.max(0, Math.min(n - 1, i))];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2), L = hyp(p2[0] - p1[0], p2[1] - p1[1]);
    const m = Math.max(2, Math.ceil(L / 1.0));
    for (let k = 0; k < m; k++) {
      const t = k / m, t2 = t * t, t3 = t2 * t, f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  if (!closed) out.push(ctrl[n - 1].slice());
  return resample(out, step, closed);
}
const line = (a, b, step = 2.5) => resample([a, b], step, false);
function arc(cx, cz, r, a0, a1, step = 2.5) {
  const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) * r / step)), out = [];
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
  return out;
}
const circle = (cx, cz, r, step = 2.5) => arc(cx, cz, r, 0, TAU, step).slice(0, -1);
function rrect(cx, cz, hx, hz, r, step = 2.5) {   // a rounded rectangle, closed
  const out = [];
  for (const [sx, sz, a0] of [[1, 1, 0], [-1, 1, Math.PI / 2], [-1, -1, Math.PI], [1, -1, Math.PI * 1.5]])
    out.push(...arc(cx + sx * (hx - r), cz + sz * (hz - r), r, a0, a0 + Math.PI / 2, step));
  return resample(out, step, true);
}
const rect = (x, z, w, d, extra) => Object.assign({ x, z, w, d }, extra || {});
const rectHit = (a, b, m = 0) => Math.abs(a.x - b.x) * 2 < a.w + b.w + 2 * m && Math.abs(a.z - b.z) * 2 < a.d + b.d + 2 * m;
const inRectPt = (x, z, r, m = 0) => Math.abs(x - r.x) * 2 < r.w + 2 * m && Math.abs(z - r.z) * 2 < r.d + 2 * m;
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 4294967296); }

const SZ = { exchange: [15, 11], forum: [15, 11], townhall: [12, 10], treasury: [11, 9], library: [10, 22], workshop: [10, 18], post: [8, 7],
  academy: [14, 10], canteen: [9, 9], quantum: [13, 13], studio: [14, 12], webstudio: [14, 12] };
const coreSize = id => id === "command" ? [17, 15] : [19, 16];
const F = { x: 0, z: 4, r: 6.5 };   // the fountain: every world keeps it where the main streets used to cross

/* ---------- the three worlds ---------- */
// Each returns { core, sys, outerSlots, paths, plazas, water, islands, lake, hutSpots(), plots, theme }.
// A path is { pts, w, kind: "road" | "walk" | "avenue" | "bridge", closed }.
const PRESETS = {};

PRESETS.garden = () => {
  const core = { command: [0, -26], research: [-42, -34], product: [42, -34], marketing: [-42, 40], finance: [42, 40] };
  const sys = { exchange: [-16, 34], forum: [16, 34], treasury: [-34, -6], townhall: [34, -6], library: [-75, -30], workshop: [75, -30],
    post: [22, 74], academy: [27, -70], canteen: [-22, 74], quantum: [-27, -70], gate: [0, 92], studio: [75, 22], webstudio: [-38, 15] };
  const paths = [], P = (pts, w, kind, closed) => paths.push({ pts, w, kind, closed: !!closed });
  // the avenues out of the plaza to the four old gates and on to the parkway
  P(line([0, -38], [0, -150]), 7, "avenue"); P(line([0, 20], [0, 158]), 7, "avenue");
  P(line([-16, 4], [-155, 4]), 7, "avenue"); P(line([16, 4], [155, 4]), 7, "avenue");
  // the promenade loop inside the canal
  P(rrect(0, 4, 64, 58, 30), 5, "walk", true);
  // curving walks from the plaza to each department
  P(curve([[-11.5, -7.5], [-22, -18], [-34, -24], [-40, -29]]), 4, "walk"); P(curve([[11.5, -7.5], [22, -18], [34, -24], [40, -29]]), 4, "walk");
  P(curve([[-11.5, 15.5], [-26, 22], [-38, 30], [-40, 36]]), 4, "walk"); P(curve([[11.5, 15.5], [26, 22], [38, 30], [40, 36]]), 4, "walk");
  // the parkway: a rounded loop outside the canal, the districts along it
  const park = rrect(0, 4, 152, 148, 70, 2);
  P(park, 8, "road", true);
  const canal = rrect(0, 4, 92, 88, 26, 2);
  const lots = alongLoop(rrect(0, 4, 114, 110, 40, 2), 24, 0, a => Math.min(...[0, 90, 180, 270].map(g => Math.abs(((a - g + 540) % 360) - 180))) > 10, 19);
  const outerSlots = alongLoop(park, 25, 17, a => Math.min(...[0, 90, 180, 270].map(g => Math.abs(((a - g + 540) % 360) - 180))) > 8);
  return { core, sys, outerSlots, lots, lotSize: 16, paths, plazas: [{ x: F.x, z: F.z, r: 16 }], water: [{ pts: canal, w: 9, closed: true }],
    crossings: [[0, -84], [0, 92], [-92, 4], [92, 4]].map(([x, z]) => ({ x, z, along: x === 0 ? "z" : "x" })),
    hutSpot: (x, z) => (Math.abs(x) > 58 || Math.abs(z - 4) > 52) && Math.abs(x) < 84 && Math.abs(z - 4) < 80,
    plots: [[0, 190], [0, -184], [190, 4], [-190, 4], [-60, 196], [60, -190], [196, 60], [-196, -56], [196, 196], [-196, 196], [196, -190], [-196, -190]],
    theme: { walk: "gravel", avenue: "paving", road: "asphalt", bridge: "stoneLight", blossom: 0.16, glow: false, trees: 1 } };
};

PRESETS.ring = () => {
  const C = [F.x, F.z], at = (r, deg) => [Math.round(C[0] + Math.cos(deg * Math.PI / 180) * r), Math.round(C[1] + Math.sin(deg * Math.PI / 180) * r)];
  // angles: 0 = east, 90 = south (+z), -90 = north
  const core = { command: at(41, -90), research: at(76, -135), product: at(76, -45), marketing: at(76, 135), finance: at(76, 45) };
  const sys = { exchange: at(41, 135), forum: at(41, 45), treasury: at(41, -135), townhall: at(41, -45), canteen: at(41, 90), post: at(41, 0),
    quantum: at(41, 180), library: at(76, 180), workshop: at(76, 0), academy: at(76, -90), studio: at(76, 90), gate: at(97, 90), webstudio: [80, 22] };
  const paths = [], P = (pts, w, kind, closed) => paths.push({ pts, w, kind, closed: !!closed });
  P(circle(C[0], C[1], 25), 5, "walk", true);
  P(circle(C[0], C[1], 58), 8, "avenue", true);
  P(circle(C[0], C[1], 97), 8, "road", true);
  P(circle(C[0], C[1], 158, 2), 8, "road", true);
  for (let k = 0; k < 8; k++) { const a = 22.5 + k * 45; P(line(at(16, a), at(192, a)), k % 2 ? 6 : 7, "avenue"); }
  const outerSlots = [];
  for (const r of [140, 176]) {   // both sides of the outer ring road, kept off the avenues
    const free = []; for (let a = 0; a < 360; a += 0.25) { const off = ((a - 22.5) % 45 + 45) % 45; if (off > 6.5 && off < 38.5) free.push(a); }
    for (const a of free) {   // greedy: every plot that fits
      const c = at(r, a);
      if (!outerSlots.some(o => Math.abs(o[0] - c[0]) < 17.6 && Math.abs(o[1] - c[1]) < 15.6)) outerSlots.push(c);
    }
  }
  const lots = [];
  for (let a = 0; a < 360; a += 0.5) {   // the east and west of the band between the 93 and outer rings
    const c = at(115, a), off = ((a - 22.5) % 45 + 45) % 45;
    if (Math.abs(c[1] - C[1]) > Math.abs(c[0] - C[0]) * 1.0 || off < 8 || off > 37) continue;
    if (!lots.some(o => Math.abs(o[0] - c[0]) < 18 && Math.abs(o[1] - c[1]) < 18)) lots.push(c);
  }
  return { core, sys, outerSlots, lots, lotSize: 16, paths, plazas: [{ x: C[0], z: C[1], r: 17 }], water: [], crossings: [],
    hutSpot: (x, z) => { const r = hyp(x - C[0], z - C[1]); return r > 103 && r < 120 && Math.abs(z - C[1]) > Math.abs(x - C[0]) * 0.8; },
    plots: [[0, 206], [0, -198], [206, 4], [-206, 4], [150, 154], [-150, 154], [150, -146], [-150, -146], [80, 206], [-80, -198]],
    theme: { walk: "paving", avenue: "paving", road: "asphalt", bridge: "stoneLight", blossom: 0.08, glow: false, trees: 0.8 } };
};

PRESETS.isles = () => {
  const C = [0, 2], islands = [{ x: C[0], z: C[1], r: 47, main: true }];
  const deptIs = [[-71, -69], [71, -69], [-71, 73], [71, 73]], rel = (i, dx, dz) => [deptIs[i][0] + dx, deptIs[i][1] + dz];
  const core = { command: [0, -20], research: rel(0, 6, 6), product: rel(1, -6, 6), marketing: rel(2, 6, -6), finance: rel(3, -6, -6) };
  const sys = { exchange: [-20, 22], forum: [20, 22], treasury: [-28, -11], townhall: [28, -11], canteen: [0, 33],
    quantum: rel(0, -14, 6), academy: rel(0, 6, -14), workshop: rel(1, 14, 4), library: rel(2, -15, -4), post: rel(2, 6, 15), studio: rel(3, 14, -4), gate: [0, 60], webstudio: rel(1, -12, -12) };
  for (const [x, z] of deptIs) islands.push({ x, z, r: 36 });
  const paths = [], P = (pts, w, kind, closed) => paths.push({ pts, w, kind, closed: !!closed });
  const edge = (a, b, ra, rb) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = hyp(dx, dz); return [[a[0] + dx * ra / L, a[1] + dz * ra / L], [b[0] - dx * rb / L, b[1] - dz * rb / L]]; };
  // walks on the islands
  P(circle(C[0], C[1], 41.5), 4, "walk", true);
  P(line([15, 4], [41, 4]), 3.5, "walk"); P(line([-15, 4], [-41, 4]), 3.5, "walk");
  for (const [x, z] of deptIs) P(circle(x, z, 30.5), 3.5, "walk", true);
  // bridges from downtown to every department island, and round the four
  for (const d of deptIs) { const [a, b] = edge(C, d, 41.5, 30.5); P(line(a, b), 6, "bridge"); }
  for (const [i, j] of [[0, 1], [1, 3], [3, 2], [2, 0]]) { const [a, b] = edge(deptIs[i], deptIs[j], 30.5, 30.5); P(line(a, b), 5, "bridge"); }
  P(line([0, 43], [0, 62]), 5, "bridge");   // the pier to the south gate
  // four small islands on the axes for the crew's builds and the rank unlocks: four lots each
  const lotIs = [[0, -112], [112, 2], [0, 116], [-112, 2]], lots = [];
  for (const [x, z] of lotIs) {
    islands.push({ x, z, r: 30, lots: true });
    P(circle(x, z, 26), 3, "walk", true);
    for (const [ox, oz] of [[-9, -9], [9, -9], [-9, 9], [9, 9]]) lots.push([x + ox, z + oz]);
    const [a, b] = edge(C, [x, z], 41.5, 26); P(line(a, b), 4.5, "bridge");
  }
  // ten district islands on an outer ring, six plots each, joined by curved bridges
  const R = 196, outerSlots = [], N = 10, half = Math.asin(40 / R);
  for (let i = 0; i < N; i++) {
    const a = (i + 0.5) / N * TAU - Math.PI / 2, x = C[0] + Math.cos(a) * R, z = C[1] + Math.sin(a) * R;
    islands.push({ x, z, r: 40 });
    P(circle(x, z, 34), 3.5, "walk", true);
    for (const ox of [-18, 0, 18]) for (const oz of [-9.5, 9.5]) outerSlots.push([Math.round(x + ox), Math.round(z + oz)]);
    const b = a + TAU / N;
    P(arc(C[0], C[1], R, a + half * 0.85, b - half * 0.85, 2.5), 5, "bridge");
  }
  // each department island reaches the nearest district island
  for (const d of deptIs) {
    let best = null; for (const s of islands.filter(q => q.r === 40)) { const L = hyp(s.x - d[0], s.z - d[1]); if (!best || L < best.L) best = { s, L }; }
    const [a, b] = edge(d, [best.s.x, best.s.z], 30.5, 34); P(line(a, b), 5, "bridge");
  }
  return { core, sys, outerSlots, paths, plazas: [{ x: F.x, z: F.z, r: 15 }], water: [], islands, lake: { x: 0, z: 0, r: 268 }, crossings: [], lots, lotSize: 14,
    hutSpot: () => false,
    plots: [[0, 288], [0, -284], [288, 0], [-288, 0], [214, 214], [-214, 214], [214, -214], [-214, -214], [110, 276], [-110, -276]],
    theme: { walk: "paving", avenue: "paving", road: "paving", bridge: "concrete", blossom: 0.22, glow: true, trees: 0.9 } };
};

function alongLoop(loop, spacing, offset, okAngle, gap) {   // plot centres on both sides of a closed loop, kept off the cross roads
  const pts = resample(loop, 1, true), n = pts.length, slots = [];
  let run = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n], a = (Math.atan2(p[1] - 4, p[0]) * 180 / Math.PI + 360) % 360;
    run += 1;
    if (!okAngle(a)) { run = spacing - 4; continue; }
    if (run < spacing) continue;
    run = 0;
    const tx = q[0] - p[0], tz = q[1] - p[1], L = hyp(tx, tz) || 1, nx = -tz / L, nz = tx / L;
    for (const s of offset ? [-1, 1] : [1]) {
      const c = [Math.round(p[0] + nx * offset * s), Math.round(p[1] + nz * offset * s)];
      if (!slots.some(o => Math.abs(o[0] - c[0]) < (gap || 17.2) && Math.abs(o[1] - c[1]) < (gap || 15.2))) slots.push(c);
    }
  }
  return slots;
}

/* ---------- the layout: run once, while the page defines ZONES and SYSTEMS ---------- */
W.layout = function layout(G) {
  W.L = null;
  const id = W.id(); if (id === "classic" || !PRESETS[id]) return null;
  try {
    const L = PRESETS[id](); L.id = id;
    const { ZONES, SYSTEMS, OUTER } = G || {};
    // buildings: the departments, the civic buildings, then the districts in the page's order (sorted round like the camp)
    if (ZONES) for (const [k, v] of Object.entries(L.core)) if (ZONES[k]) ZONES[k] = v.slice();
    if (SYSTEMS) for (const [k, v] of Object.entries(L.sys)) if (SYSTEMS[k]) SYSTEMS[k].at = v.slice();
    const ids = OUTER ? [...OUTER] : [];
    const slots = L.outerSlots.slice().sort((a, b) => Math.atan2(a[0], -a[1]) - Math.atan2(b[0], -b[1]));
    if (ZONES && slots.length >= ids.length) {
      const step = slots.length / Math.max(1, ids.length);   // spread them round when there are spare slots
      ids.forEach((d, i) => { ZONES[d] = slots[Math.floor(i * step)].slice(); });
    }
    L.rects = [];
    for (const [k, [x, z]] of Object.entries(L.core)) { const [w, d] = coreSize(k); L.rects.push(rect(x, z, w, d, { key: "dept:" + k })); }
    for (const [k, [x, z]] of Object.entries(L.sys)) if (SZ[k]) L.rects.push(rect(x, z, SZ[k][0], SZ[k][1], { key: "sys:" + k }));
    for (const d of ids) if (ZONES && ZONES[d]) L.rects.push(rect(ZONES[d][0], ZONES[d][1], 16, 14, { key: "dept:" + d }));
    L.lots = (L.lots || []).map(([x, z], i) => ({ x, z, i, w: L.lotSize || 16, d: L.lotSize || 16 }));
    for (const lt of L.lots) L.rects.push(rect(lt.x, lt.z, lt.w, lt.d, { key: "lot:" + lt.i, lot: true }));
    // paths: resample, then a short walk from every building to the network
    for (const p of L.paths) p.pts = resample(p.pts, 2.5, p.closed);
    addSpurs(L);
    // huts (rows of town houses) where the world has room for them
    L.huts = [];
    const R = rng(4242);
    for (let x = -124; x <= 124; x += 15) for (let z = -120; z <= 128; z += 8.5) {
      const hx = x + (R() - 0.5) * 2, hz = z;
      if (!L.hutSpot(hx, hz)) continue;
      const h = rect(hx, hz, 12, 3.4);
      if (!W._clear(L, hx, hz, 12, 3.4, 2.2, 1.6)) continue;
      if (L.huts.some(o => rectHit(o, h, 1.6))) continue;
      L.huts.push(h);
    }
    W.L = L;
    return L;
  } catch (e) { warn("layout", e); W.L = null; return null; }
};

function addSpurs(L) {
  const net = []; for (const p of L.paths) for (const q of p.pts) net.push(q);
  const nearest = (x, z) => { let b = null, bd = 1e9; for (const q of net) { const d = hyp(q[0] - x, q[1] - z); if (d < bd) { bd = d; b = q; } } return [b, bd]; };
  L.spurs = [];
  for (const r of L.rects) {
    const [N, dist] = nearest(r.x, r.z); if (!N) continue;
    const dx = N[0] - r.x, dz = N[1] - r.z, t = Math.min(dx ? (r.w / 2) / Math.abs(dx) : 1e9, dz ? (r.d / 2) / Math.abs(dz) : 1e9);
    if (t >= 1) continue;   // the network already runs through or beside it
    const B = [r.x + dx * t, r.z + dz * t], gap = hyp(N[0] - B[0], N[1] - B[1]);
    if (gap < 1.5 || dist > 80) continue;
    L.spurs.push({ pts: resample([[r.x + dx * t * 0.6, r.z + dz * t * 0.6], N], 2.5, false), w: 3, kind: "spur", draw: B, key: r.key });
  }
}

// Is a footprint clear of buildings, paths, plazas and water (and on land, for the isles)?
W._clear = function clear(L, x, z, w, d, m, pm) {
  const me = rect(x, z, w, d);
  for (const r of L.rects) if (rectHit(r, me, m)) return false;
  const rad = hyp(w, d) / 2;
  for (const p of L.plazas) if (hyp(x - p.x, z - p.z) < p.r + rad + pm) return false;
  for (const p of L.paths.concat(L.spurs || [])) {
    const lim = p.w / 2 + pm;
    for (const q of p.pts) if (Math.abs(q[0] - x) * 2 < w + 2 * lim && Math.abs(q[1] - z) * 2 < d + 2 * lim) return false;
  }
  for (const wt of L.water) { const lim = wt.w / 2 + pm; for (const q of wt.pts) if (Math.abs(q[0] - x) * 2 < w + 2 * lim && Math.abs(q[1] - z) * 2 < d + 2 * lim) return false; }
  if (L.lake && hyp(x - L.lake.x, z - L.lake.z) < L.lake.r) {
    if (!L.islands.some(s => hyp(x - s.x, z - s.z) + rad < s.r - 1)) return false;
  }
  return true;
};

/* ---------- what the page's city helpers ask ---------- */
W.huts = () => (W.on() ? W.L.huts.map(h => ({ x: h.x, z: h.z })) : null);
W.obstacles = function obstacles() {   // streets and water as rectangles, so nothing gets built on them
  if (!W.on()) return null;
  const L = W.L, out = [];
  for (const p of L.paths) for (let i = 0; i < p.pts.length; i += 2) { const q = p.pts[i]; out.push({ key: "street", name: p.kind === "bridge" ? "a bridge" : "a street", x: q[0], z: q[1], w: p.w + 1, d: p.w + 1 }); }
  for (const wt of L.water) for (let i = 0; i < wt.pts.length; i += 2) { const q = wt.pts[i]; out.push({ key: "water", name: "the canal", x: q[0], z: q[1], w: wt.w + 1, d: wt.w + 1 }); }
  for (const p of L.plazas) out.push({ key: "plaza", name: "the plaza", x: p.x, z: p.z, w: p.r * 2, d: p.r * 2 });
  return out;
};
W.plots = () => (W.on() ? W.L.plots.map(p => p.slice()) : null);
// Build lots: the crew's builds (and each rank unlock) stand on them. A build saved anywhere else (say on the old camp's
// plots) is shown on the next free lot; the plan keeps its saved spot, so switching back to the camp is lossless.
const onLot = (x, z) => W.L.lots.find(l => Math.abs(l.x - x) < 3 && Math.abs(l.z - z) < 3);
W._lotOf = W._lotOf || {};
W.place = function place(p) {
  if (!W.on() || !p || p.type !== "build" || !isFinite(p.x) || !isFinite(p.z)) return p;
  const L = W.L;
  if (onLot(p.x, p.z)) return p;
  let i = W._lotOf[p.id];
  if (i == null) {
    const taken = new Set(Object.values(W._lotOf));
    const lot = L.lots.find(l => !taken.has(l.i));
    if (!lot) return p;
    i = W._lotOf[p.id] = lot.i;
  }
  const lot = L.lots[i];
  return { ...p, x: lot.x, z: lot.z, savedAt: [p.x, p.z] };
};
W.freeLots = function freeLots() {   // lots nobody stands on yet, nearest the middle first
  if (!W.on()) return null;
  const taken = new Set(Object.values(W._lotOf));
  let plan = []; try { plan = (typeof S !== "undefined" && S && S.cityplan) || []; } catch (_) { plan = []; }
  return W.L.lots.filter(l => !taken.has(l.i) && !plan.some(b => b.type === "build" && Math.abs(b.x - l.x) < 3 && Math.abs(b.z - l.z) < 3))
    .sort((a, b) => hyp(a.x, a.z) - hyp(b.x, b.z)).map(l => [l.x, l.z]);
};
W.studioAt = () => (W.on() && W.L.sys.studio ? W.L.sys.studio.slice() : null);
W.webAt = () => (W.on() && W.L.sys.webstudio ? W.L.sys.webstudio.slice() : null);   // the Web Studio (78-web.js)
W.survey = function survey() {
  if (!W.on()) return "";
  const L = W.L;
  if (L.id === "garden") return "The city is a garden campus with no walls: a round plaza at the fountain, four avenues out to the north, south, east and west, a promenade loop, and a canal ring at about x ±92, z ±88 crossed by bridges on the avenues. The districts stand along a parkway loop outside (about ±150).";
  if (L.id === "ring") return "The city is round: a plaza at the fountain, ring roads at radius 25, 58, 93 and 140 around it, and eight avenues running out. Civic buildings sit in the inner ring, departments in the middle ring, districts on both sides of the outer ring road.";
  return "The city is a lake with islands: downtown on the middle island (radius 46), a department island at each corner (about ±71), ten district islands on an outer ring (radius 190), all joined by bridges. Open land is past the shore (beyond radius 262).";
};
W.treeOK = function treeOK(x, z) {   // for the forest belt: keep trees off the lake and the world's streets
  if (!W.on()) return true;
  const L = W.L;
  if (L.lake && hyp(x - L.lake.x, z - L.lake.z) < L.lake.r + 6) return false;
  for (const p of L.paths) { if (p.pts.length < 2) continue; for (let i = 0; i < p.pts.length; i += 2) { const q = p.pts[i]; if (Math.abs(q[0] - x) < p.w / 2 + 4 && Math.abs(q[1] - z) < p.w / 2 + 4) return false; } }
  return true;
};

/* ---------- walking: a graph over every path, shortest routes by Dijkstra ---------- */
function graph() {
  const L = W.L; if (L._g) return L._g;
  const nodes = [], adj = [], cell = 3, grid = new Map(), key = (x, z) => Math.floor(x / cell) + "," + Math.floor(z / cell);
  const add = (x, z, pid) => { const i = nodes.length; nodes.push([x, z, pid]); adj.push([]); const k = key(x, z); (grid.get(k) || grid.set(k, []).get(k)).push(i); return i; };
  const link = (a, b) => { const d = hyp(nodes[a][0] - nodes[b][0], nodes[a][1] - nodes[b][1]); adj[a].push([b, d]); adj[b].push([a, d]); };
  const all = L.paths.concat(L.spurs || []);
  all.forEach((p, pid) => {
    let prev = -1, first = -1;
    for (const q of p.pts) { const i = add(q[0], q[1], pid); if (prev >= 0) link(prev, i); else first = i; prev = i; }
    if (p.closed && first >= 0 && prev !== first) link(prev, first);
  });
  // junctions: points of different paths that nearly touch
  for (let i = 0; i < nodes.length; i++) {
    const [x, z, pid] = nodes[i], cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of grid.get((cx + a) + "," + (cz + b)) || []) {
      if (j <= i || nodes[j][2] === pid) continue;
      if (hyp(nodes[j][0] - x, nodes[j][1] - z) < 2.8) link(i, j);
    }
  }
  // plazas: a ring of points round the fountain, joined to everything that reaches the plaza
  for (const pl of L.plazas) {
    const ring = [], n = 16, rr = F.r + 2.4;
    for (let k = 0; k < n; k++) { const a = k / n * TAU; ring.push(add(pl.x + Math.cos(a) * rr, pl.z + Math.sin(a) * rr, -1)); }
    for (let k = 0; k < n; k++) link(ring[k], ring[(k + 1) % n]);
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i][2] === -1) continue;
      const d = hyp(nodes[i][0] - pl.x, nodes[i][1] - pl.z); if (d > pl.r + 2.5) continue;
      let best = -1, bd = 1e9; for (const r of ring) { const e = hyp(nodes[r][0] - nodes[i][0], nodes[r][1] - nodes[i][1]); if (e < bd) { bd = e; best = r; } }
      link(i, best);
    }
  }
  return L._g = { nodes, adj, grid, cell };
}
function nearestNode(g, x, z) {
  let best = -1, bd = 1e9;
  const cx = Math.floor(x / g.cell), cz = Math.floor(z / g.cell);
  for (let r = 1; r <= 40 && best < 0; r += r < 4 ? 1 : 4) {
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (const j of g.grid.get((cx + a) + "," + (cz + b)) || []) {
      const d = hyp(g.nodes[j][0] - x, g.nodes[j][1] - z); if (d < bd) { bd = d; best = j; }
    }
  }
  return best;
}
function dijkstra(g, s, t) {
  const n = g.nodes.length, dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), heap = [[0, s]];
  dist[s] = 0;
  const push = it => { heap.push(it); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i;
    if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  while (heap.length) {
    const [d, u] = pop(); if (d > dist[u]) continue; if (u === t) break;
    for (const [v, w] of g.adj[u]) { const nd = d + w; if (nd < dist[v]) { dist[v] = nd; prev[v] = u; push([nd, v]); } }
  }
  if (!isFinite(dist[t])) return null;
  const out = []; for (let u = t; u >= 0; u = prev[u]) out.push(u); return out.reverse();
}
// The points to walk through between two places in the world, not counting the destination itself. [] = go straight.
W.route = function route(fx, fz, tx, tz) {
  if (!W.on()) return [];
  try {
    if (hyp(tx - fx, tz - fz) < 10) return [];
    const g = graph(), a = nearestNode(g, fx, fz), b = nearestNode(g, tx, tz);
    if (a < 0 || b < 0 || a === b) return [];
    const ids = dijkstra(g, a, b); if (!ids) return [];
    const pts = ids.map(i => [g.nodes[i][0], g.nodes[i][1]]), out = [];
    for (let i = 0; i < pts.length; i++) {   // keep the corners, drop the points on straight runs
      if (i === 0 || i === pts.length - 1) { out.push(pts[i]); continue; }
      const [ax, az] = out[out.length - 1], [bx, bz] = pts[i], [cx, cz] = pts[i + 1];
      const cross = Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax));
      if (cross > 1.2 || hyp(bx - ax, bz - az) > 14) out.push(pts[i]);
    }
    return out;
  } catch (e) { warn("route", e); return []; }
};

/* ---------- the 3D world ---------- */
const lin = hex => new THREE.Color(hex).convertSRGBToLinear();
function std(o) { const m = new THREE.MeshStandardMaterial(o); m.userData.cx = true; return m; }
function texMat(name, fallback, rough = 0.92, tint) {
  let map = null; try { map = CX.tex && CX.tex.get ? CX.tex.get(name) : null; } catch (_) { map = null; }
  const m = std({ color: tint != null ? lin(tint) : (map ? 0xffffff : lin(fallback)), map, roughness: rough, metalness: 0 });
  m.userData.tile = (map && map.userData && map.userData.tile) || [4, 4];
  return m;
}
// One ribbon geometry for many polylines: UVs in tiles, so textures keep their real size.
function ribbons(list, y, tile, widthOf) {
  const pos = [], uv = [], idx = [];
  for (const p of list) {
    const pts = p.pts, n = pts.length; if (n < 2) continue;
    const hw = (widthOf ? widthOf(p) : p.w) / 2, base = pos.length / 3, closed = p.closed;
    let run = 0;
    for (let i = 0; i <= (closed ? n : n - 1); i++) {
      const c = pts[i % n], a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      let tx = b[0] - a[0], tz = b[1] - a[1]; const L = hyp(tx, tz) || 1; tx /= L; tz /= L;
      const nx = -tz, nz = tx;
      if (i > 0) { const pc = pts[(i - 1) % n]; run += hyp(c[0] - pc[0], c[1] - pc[1]); }
      const off = p.off || 0;
      pos.push(c[0] + nx * (off + hw), y, c[1] + nz * (off + hw), c[0] + nx * (off - hw), y, c[1] + nz * (off - hw));
      uv.push(0, run / tile[1], (2 * hw) / tile[0], run / tile[1]);
      if (i > 0) { const k = base + (i - 1) * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  // the ribbons are built facing down on one side of the turn; make every normal point up
  const nr = g.attributes.normal; for (let i = 0; i < nr.count; i++) nr.setXYZ(i, 0, 1, 0);
  return g;
}
function waterNormalMap() {
  const N = 256, c = document.createElement("canvas"); c.width = c.height = N;
  const g = c.getContext("2d"), img = g.createImageData(N, N), H = new Float32Array(N * N), R = rng(77), waves = [];
  for (let k = 0; k < 14; k++) waves.push([1 + Math.floor(R() * 7), Math.floor(R() * 9) - 4, R() * TAU, 0.4 + R()]);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let h = 0; for (const [fx, fy, ph, a] of waves) h += a * Math.sin(TAU * (fx * x + fy * y) / N + ph) / (fx + Math.abs(fy)); H[y * N + x] = h; }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = H[y * N + (x + 1) % N] - H[y * N + (x - 1 + N) % N], dy = H[((y + 1) % N) * N + x] - H[((y - 1 + N) % N) * N + x];
    let nx = -dx * 6, ny = -dy * 6, nz = 1; const l = hyp(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * N + x) * 4; img.data[i] = (nx * 0.5 + 0.5) * 255; img.data[i + 1] = (ny * 0.5 + 0.5) * 255; img.data[i + 2] = (nz * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

W.build = function build(HQ) {
  if (!W.on() || !HQ || !HQ.scene) return;
  const L = W.L, S3 = HQ.scene, lite = !!CX.lite, th = L.theme, root = new THREE.Group(); root.name = "cx-world"; S3.add(root);
  const mesh = (geo, mat, recv = true) => { const m = new THREE.Mesh(geo, mat); m.receiveShadow = recv; root.add(m); return m; };
  const st = W.state = { root, waters: [] };
  // water
  const waterMat = std({ color: lin(0x1f7896), roughness: 0.08, metalness: 0.05, normalMap: null });
  try { waterMat.normalMap = waterNormalMap(); waterMat.normalScale = new THREE.Vector2(0.35, 0.35); waterMat.normalMap.repeat.set(1 / 14, 1 / 14); } catch (e) { warn("water map", e); }
  waterMat.envMapIntensity = 1.4;
  st.waterMat = waterMat;
  if (L.lake) {
    const g = HQ.ground; if (g) g.position.y = -2.0;
    const lake = new THREE.CircleGeometry(L.lake.r + 4, 128); lake.rotateX(-Math.PI / 2);
    const uvs = lake.attributes.uv, ps = lake.attributes.position; for (let i = 0; i < uvs.count; i++) uvs.setXY(i, ps.getX(i), ps.getZ(i));
    mesh(lake, waterMat).position.y = -0.35;
    // the shore: land again from the lake's edge out, at the old ground level
    const shape = new THREE.Shape(); shape.moveTo(-450, -450); shape.lineTo(450, -450); shape.lineTo(450, 450); shape.lineTo(-450, 450); shape.lineTo(-450, -450);
    const hole = new THREE.Path(); hole.absarc(L.lake.x, -L.lake.z, L.lake.r, 0, TAU, true); shape.holes.push(hole);
    const sg = new THREE.ShapeGeometry(shape, 64); sg.rotateX(-Math.PI / 2);
    const su = sg.attributes.uv, sp = sg.attributes.position; for (let i = 0; i < su.count; i++) su.setXY(i, (sp.getX(i) + 450) / 900, (sp.getZ(i) + 450) / 900);
    mesh(sg, (g && g.material) || texMat("grass", 0x5f8a43)).position.y = -0.03;
    const beach = new THREE.RingGeometry(L.lake.r - 3, L.lake.r + 0.5, 128); beach.rotateX(-Math.PI / 2);
    mesh(beach, std({ color: lin(0xd9caa4), roughness: 1 })).position.y = -0.05;
    // islands: a grass top and sandy sides that run down into the water
    const side = std({ color: lin(0xcdbb94), roughness: 1 });
    for (const s of L.islands) {
      const top = new THREE.CircleGeometry(s.r, 72); top.rotateX(-Math.PI / 2);
      const gm = (CX.mat && CX.mat("grass", s.r * 2, s.r * 2)) || texMat("grass", 0x5f8a43);
      mesh(top, gm).position.set(s.x, 0, s.z);
      const cyl = new THREE.CylinderGeometry(s.r, s.r + 3, 2.2, 72, 1, true); const m = mesh(cyl, side); m.position.set(s.x, -1.1, s.z);
    }
  }
  for (const wt of L.water) {   // the canal and its stone edges
    const gw = ribbons([wt], 0.0, [14, 14]); mesh(gw, waterMat);
    const kerb = texMat("stoneLight", 0xb9b4aa, 0.85);
    const ge = ribbons([{ ...wt, off: wt.w / 2 + 0.45 }, { ...wt, off: -wt.w / 2 - 0.45 }], 0.06, kerb.userData.tile, () => 0.9);
    mesh(ge, kerb);
  }
  // plazas
  for (const p of L.plazas) {
    const pm = texMat("paving", 0xbdb7aa, 0.85), g = new THREE.CircleGeometry(p.r, 72); g.rotateX(-Math.PI / 2);
    const u = g.attributes.uv, ps = g.attributes.position; for (let i = 0; i < u.count; i++) u.setXY(i, ps.getX(i) / pm.userData.tile[0], ps.getZ(i) / pm.userData.tile[1]);
    mesh(g, pm).position.set(p.x, 0.035, p.z);
    const ring = new THREE.RingGeometry(p.r, p.r + 0.6, 96); ring.rotateX(-Math.PI / 2);
    mesh(ring, texMat("stoneLight", 0xb9b4aa, 0.85)).position.set(p.x, 0.045, p.z);
  }
  // paths, merged per kind
  const kinds = { road: [], avenue: [], walk: [], bridge: [] };
  for (const p of L.paths) (kinds[p.kind] || kinds.walk).push(p);
  for (const s of L.spurs) kinds.walk.push({ pts: [s.pts[0], ...s.pts.slice(1)], w: s.w, closed: false });
  const Y = { road: 0.02, avenue: 0.028, walk: 0.024, bridge: L.lake ? 0.05 : 0.07 };
  for (const [k, list] of Object.entries(kinds)) {
    if (!list.length) continue;
    const fallback = k === "road" ? 0x3b3e42 : k === "bridge" ? 0xd8d3c8 : 0xc9c1b0;
    const m = texMat(th[k] || "paving", fallback, k === "road" ? 0.9 : 0.85, k === "bridge" && L.lake ? 0xe9edf2 : null);
    mesh(ribbons(list, Y[k], m.userData.tile), m);
    if (k !== "walk" && k !== "bridge") {   // kerbs
      const kerb = texMat("stoneLight", 0xb9b4aa, 0.85);
      mesh(ribbons(list.map(p => ({ ...p, off: p.w / 2 + 0.25 })).concat(list.map(p => ({ ...p, off: -p.w / 2 - 0.25 }))), Y[k] + 0.03, kerb.userData.tile, () => 0.5), kerb);
    }
  }
  if (L.paths.some(p => p.kind === "road")) {   // dashed centre lines on the roads
    const dash = [];
    for (const p of L.paths) if (p.kind === "road") for (let i = 0; i + 1 < p.pts.length; i += 2) dash.push({ pts: [p.pts[i], p.pts[i + 1]], w: 0.18, closed: false });
    const lm = std({ color: lin(0xe8e2c8), roughness: 0.7 }); mesh(ribbons(dash, Y.road + 0.012, [1, 1]), lm);
  }
  // glowing edges on the bridges and island walks (the isles)
  const glowList = th.glow ? L.paths.filter(p => p.kind === "bridge") : [];
  if (glowList.length) {
    const gm = new THREE.MeshBasicMaterial({ color: 0x7df9ff }); gm.toneMapped = false; gm.userData.cx = true; st.glow = gm;
    const edges = glowList.flatMap(p => [{ ...p, off: p.w / 2 - 0.12 }, { ...p, off: -p.w / 2 + 0.12 }]);
    mesh(ribbons(edges, Y.bridge + 0.01, [1, 1], () => 0.22), gm, false);
    // pylons under the bridges, so they read as built over the water
    const pyl = [];
    for (const p of glowList) for (let i = 2; i < p.pts.length - 2; i += 5) pyl.push(p.pts[i]);
    if (pyl.length) {
      const im = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.35, 0.45, 1.2, 8), std({ color: lin(0xdfe4ea), roughness: 0.5, metalness: 0.1 }), pyl.length);
      const M = new THREE.Matrix4(); pyl.forEach((q, i) => { M.makeTranslation(q[0], -0.55, q[1]); im.setMatrixAt(i, M); }); root.add(im);
    }
  }
  // bridges over the canal where the avenues cross it: a wider deck and parapets
  if (L.crossings && L.crossings.length) {
    const deck = texMat("stoneLight", 0xd8d3c8, 0.8), par = std({ color: lin(0xcfc8b8), roughness: 0.8 });
    const decks = [], parts = [];
    for (const c of L.crossings) {
      const along = c.along === "z", a = along ? [c.x, c.z - 9] : [c.x - 9, c.z], b = along ? [c.x, c.z + 9] : [c.x + 9, c.z];
      decks.push({ pts: [a, b], w: 10, closed: false });
      for (const s of [-1, 1]) parts.push(along ? [c.x + s * 4.9, c.z, 0.45, 18] : [c.x, c.z + s * 4.9, 18, 0.45]);
    }
    mesh(ribbons(decks, 0.09, deck.userData.tile), deck);
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1.1, 1), par, parts.length), M = new THREE.Matrix4();
    parts.forEach(([x, z, w, d], i) => { M.makeScale(w, 1, d).setPosition(x, 0.6, z); im.setMatrixAt(i, M); }); im.castShadow = true; root.add(im);
  }
  try { buildLots(L, root); } catch (e) { warn("lots", e); }
  try { buildLamps(L, root, lite); } catch (e) { warn("lamps", e); }
  try { buildTrees(L, root, lite); } catch (e) { warn("trees", e); }
  try { buildBeds(L, root, lite); } catch (e) { warn("flower beds", e); }
};

function buildLots(L, root) {   // a paved pad with a glowing corner mark for each build lot
  if (!L.lots.length) return;
  const pad = texMat("paving", 0xc9c1b0, 0.85), list = [];
  for (const l of L.lots) list.push({ pts: [[l.x, l.z - l.d / 2], [l.x, l.z + l.d / 2]], w: l.w, closed: false });
  const m = new THREE.Mesh(ribbons(list, 0.03, pad.userData.tile), pad); m.receiveShadow = true; root.add(m);
  const gm = new THREE.MeshBasicMaterial({ color: 0xf0a14a }); gm.toneMapped = false; gm.userData.cx = true;
  const marks = [];
  for (const l of L.lots) for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const cx = l.x + sx * (l.w / 2 - 0.4), cz = l.z + sz * (l.d / 2 - 0.4);
    marks.push({ pts: [[cx, cz], [cx - sx * 2.2, cz]], w: 0.25, closed: false }, { pts: [[cx, cz], [cx, cz - sz * 2.2]], w: 0.25, closed: false });
  }
  root.add(new THREE.Mesh(ribbons(marks, 0.045, [1, 1]), gm));
}
function placeAlong(L, list, spacing, offFn, test, cap) {
  const out = [];
  for (const p of list) {
    let run = spacing * 0.5, side = 1;
    for (let i = 1; i < p.pts.length; i++) {
      const a = p.pts[i - 1], b = p.pts[i], seg = hyp(b[0] - a[0], b[1] - a[1]); run += seg;
      if (run < spacing) continue; run = 0; side = -side;
      const tx = (b[0] - a[0]) / seg, tz = (b[1] - a[1]) / seg, off = offFn(p) * side, x = b[0] - tz * off, z = b[1] + tx * off;
      if (test(x, z)) { out.push([x, z]); if (out.length >= cap) return out; }
    }
  }
  return out;
}
function buildLamps(L, root, lite) {
  const list = L.paths.filter(p => p.kind !== "bridge" || !L.lake);
  const spots = placeAlong(L, list, lite ? 26 : 18, p => p.w / 2 + 0.7, (x, z) => W._clear(L, x, z, 0.4, 0.4, 0.6, 0.15), lite ? 140 : 280);
  if (!spots.length) return;
  const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.09, 4.2, 6), std({ color: lin(0x2b2f35), roughness: 0.5, metalness: 0.6 }), spots.length);
  const headMat = new THREE.MeshBasicMaterial({ color: 0xffe6b8 }); headMat.toneMapped = false; headMat.userData.cx = true;
  const head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.24, 12, 8), headMat, spots.length);
  const M = new THREE.Matrix4();
  spots.forEach(([x, z], i) => { M.makeTranslation(x, 2.1, z); pole.setMatrixAt(i, M); M.makeTranslation(x, 4.3, z); head.setMatrixAt(i, M); });
  pole.castShadow = true; root.add(pole, head);
}
function buildTrees(L, root, lite) {
  const th = L.theme, R = rng(9091), spots = [];
  const ok = (x, z, c) => W._clear(L, x, z, c * 2, c * 2, 1.2, 0.6) && !spots.some(s => hyp(s[0] - x, s[1] - z) < 4.2);
  const capAlong = Math.round((lite ? 320 : 640) * th.trees), capPark = Math.round((lite ? 200 : 420) * th.trees);
  // street trees: both sides of the avenues and walks
  const along = placeAlong(L, L.paths.filter(p => p.kind !== "bridge" && p.kind !== "road"), 9, p => p.w / 2 + 2.6, (x, z) => ok(x, z, 1.6), capAlong);
  for (const [x, z] of along) spots.push([x, z, 0]);
  // parks: scattered groves wherever there is room
  const tries = capPark * 12;
  for (let k = 0; k < tries && spots.length < along.length + capPark; k++) {
    let x, z;
    if (L.lake) { const s = L.islands[Math.floor(R() * L.islands.length)], a = R() * TAU, r = Math.sqrt(R()) * (s.r - 3); x = s.x + Math.cos(a) * r; z = s.z + Math.sin(a) * r; }
    else { const a = R() * TAU, r = 18 + Math.sqrt(R()) * 190; x = Math.cos(a) * r; z = 4 + Math.sin(a) * r; }
    if (ok(x, z, 1.8)) spots.push([x, z, 1]);
  }
  if (!spots.length) return;
  const n = spots.length, trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.26, 2.4, 6), std({ color: lin(0x5b4434), roughness: 0.9 }), n);
  const roundG = new THREE.IcosahedronGeometry(1.9, 1); roundG.scale(1, 0.9, 1);
  const coneG = new THREE.ConeGeometry(1.7, 4.4, 8);
  const crownMat = std({ color: 0xffffff, roughness: 0.85, metalness: 0, flatShading: true });
  const roundN = spots.filter((_, i) => i % 4 !== 3).length, coneN = n - roundN;
  const round = new THREE.InstancedMesh(roundG, crownMat, roundN), cone = new THREE.InstancedMesh(coneG, crownMat, Math.max(1, coneN));
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), Sc = new THREE.Vector3(), C = new THREE.Color();
  const greens = [0x5f9a3c, 0x6fae47, 0x4f8a3a, 0x7cb552, 0x5a9446], blossom = [0xf3a6c4, 0xf7c1d6, 0xe98fb4], cones = [0x3f7a45, 0x356c3e, 0x4b8750];
  let ri = 0, ci = 0;
  spots.forEach(([x, z], i) => {
    const s = 0.8 + R() * 0.55, rot = R() * TAU; Q.setFromAxisAngle(V.set(0, 1, 0), rot);
    M.compose(V.set(x, 1.2 * s, z), Q, Sc.set(s, s, s)); trunk.setMatrixAt(i, M);
    if (i % 4 !== 3) {
      M.compose(V.set(x, 3.4 * s, z), Q, Sc.set(s, s * (0.9 + R() * 0.3), s)); round.setMatrixAt(ri, M);
      const pick = R() < th.blossom ? blossom[Math.floor(R() * blossom.length)] : greens[Math.floor(R() * greens.length)];
      round.setColorAt(ri++, C.set(pick).convertSRGBToLinear());
    } else {
      M.compose(V.set(x, 3.9 * s, z), Q, Sc.set(s, s * 1.1, s)); cone.setMatrixAt(ci, M);
      cone.setColorAt(ci++, C.set(cones[Math.floor(R() * cones.length)]).convertSRGBToLinear());
    }
  });
  cone.count = ci;
  for (const m of [trunk, round, cone]) { m.castShadow = !lite; m.receiveShadow = false; root.add(m); }
}
function buildBeds(L, root, lite) {   // low hedges and flower beds round the plaza and along the avenues
  if (lite) return;
  const R = rng(311), beds = [];
  for (const p of L.plazas) for (let k = 0; k < 12; k++) {
    const a = (k + 0.5) / 12 * TAU, r = p.r - 2.6, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
    let blocked = false; for (const q of L.paths.concat(L.spurs || [])) for (const s of q.pts) if (hyp(s[0] - x, s[1] - z) < q.w / 2 + 1.6) { blocked = true; break; }
    if (!blocked) beds.push([x, z, a]);
  }
  if (!beds.length) return;
  const hedge = new THREE.InstancedMesh(new THREE.BoxGeometry(3.4, 0.7, 1.1), std({ color: lin(0x48763a), roughness: 0.9 }), beds.length);
  const flowers = new THREE.InstancedMesh(new THREE.BoxGeometry(3.0, 0.12, 0.8), std({ color: 0xffffff, roughness: 0.8 }), beds.length);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), Sc = new THREE.Vector3(1, 1, 1), C = new THREE.Color();
  const pal = [0xf29bb8, 0xf6c453, 0xb98ae8, 0xf2f0ea, 0xef7b6a];
  beds.forEach(([x, z, a], i) => {
    Q.setFromAxisAngle(V.set(0, 1, 0), -a + Math.PI / 2);
    M.compose(V.set(x, 0.35, z), Q, Sc); hedge.setMatrixAt(i, M);
    M.compose(V.set(x, 0.76, z), Q, Sc); flowers.setMatrixAt(i, M); flowers.setColorAt(i, C.set(pal[Math.floor(R() * pal.length)]).convertSRGBToLinear());
  });
  hedge.castShadow = true; root.add(hedge, flowers);
}

W.tick = function tick(HQ, t) {   // the water moves; far signs of districts not open yet rest, so the view stays calm
  const st = W.state; if (!st) return;
  if (HQ && HQ.camera && HQ.towers && !(t < (st.signAt || 0))) {
    st.signAt = t + 0.3;
    const c = HQ.camera.position;
    for (const rec of Object.values(HQ.towers)) {
      if (!rec || !rec.sign || rec.open !== false) continue;
      rec.sign.visible = hyp(c.x - rec.x, c.z - rec.z) < 115;
    }
  }
  if (!st.waterMat || !st.waterMat.normalMap) return;
  st.waterMat.normalMap.offset.set((t * 0.004) % 1, (t * 0.0025) % 1);
  if (st.glow) st.glow.color.setHSL(0.5, 1, 0.62 + 0.08 * Math.sin(t * 1.6));
};
if (CX.render && typeof CX.render.tick === "function" && !CX.render._worldWrapped) {
  // 20-render-atmosphere.js loads earlier, so its tick exists; ride on it like the other modules do
  const base = CX.render.tick;
  CX.render.tick = function (h, t, dt) { base(h, t, dt); try { W.tick(h, t); } catch (_) { /* never into the page */ } };
  CX.render._worldWrapped = true;
}

// Search > "World layout": cycle through the worlds
(CX.features = CX.features || {}).extraActions = (CX.features.extraActions || []).concat([
  () => ({ kind: "Action", label: `World layout: ${W.name()}`, sub: "tap to switch: Walled camp, Garden Campus, Ring City, Sky Isles (reloads)", run: () => {
    const ids = W.LIST.map(p => p.id), next = ids[(ids.indexOf(W.id()) + 1) % ids.length];
    try { toast(`World: ${W.LIST.find(p => p.id === next).name}. Reloading…`); } catch (_) { /* no toast */ }
    W.set(next);
  } }),
]);

W._debug = { PRESETS, resample, curve, rrect, graph: () => graph(), rectHit };
