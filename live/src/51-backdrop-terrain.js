// 51-backdrop-terrain.js: CX.backdrop.terrain(HQ), CX.backdrop.build(HQ) and CX.backdrop.tick(HQ, t, dt)
// (see CONTRACT.md, "CX.backdrop").
// The land beyond the walls, built as one displaced ring (r 432-878): it starts flush with the page's 900 m ground
// plane, in the ground's own material, so the join never shows, then rolls into green hills (r 490-700) and
// blue-grey mountain ridges (r 630-860) that the fog turns to haze. On the open ground around the camp (r 100-320)
// stands a forest belt of instanced spruce, pine, oak and poplar that keeps clear of the camp, every district (14 m),
// the crew's builds and roads, and re-clears itself when the city plan changes. Lighter far trees fill the parks
// between the skyline's districts (50) and the woods on the hills. Soft clouds drift high up (y 185-300) in one
// instanced billboard draw. 13 draws in all (plus 4 shadow draws for the trees near the walls).
const CX = window.CX = window.CX || {};
const BD = CX.backdrop = CX.backdrop || {};

const lin = hex => new THREE.Color(hex).convertSRGBToLinear();
const ss = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };
const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
function rng(seed) {   // mulberry32: the same land on every load
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hash(i, j, k) {
  let h = Math.imul(i | 0, 0x27d4eb2d) ^ Math.imul(j | 0, 0x165667b1) ^ Math.imul(k | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
function gnoise(x, z, seed, period) {   // gradient noise, about -0.7..0.7; periodic in x when a period is given
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const w = i => (period ? ((i % period) + period) % period : i);
  const g = (i, j, dx, dz) => { const a = hash(w(i), j, seed) * 6.283185307; return Math.cos(a) * dx + Math.sin(a) * dz; };
  const u = fade(fx), v = fade(fz), a = g(ix, iz, fx, fz), b = g(ix + 1, iz, fx - 1, fz), c = g(ix, iz + 1, fx, fz - 1), d = g(ix + 1, iz + 1, fx - 1, fz - 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z, seed) {   // about 0..1
  let s = 0, a = 0.5, n = 0, f = 1;
  for (let i = 0; i < 4; i++) { s += a * gnoise(x * f, z * f, seed + i * 101); n += a; a *= 0.5; f *= 2.03; }
  return clamp01(0.5 + 0.75 * s / n);
}
function ridges(phi, r, seed) {   // 0..1: sharp crests that run round the ring (periodic in the bearing)
  let s = 0, a = 1, n = 0, P = 20, wgt = 1;
  for (let o = 0; o < 4; o++) {
    let v = Math.max(0, 1 - Math.abs(gnoise(phi / 6.283185307 * P, r * (1 << o) / 150, seed + o * 57, P) * 1.45));
    v *= v; s += v * a * wgt; n += a; wgt = Math.min(1, v * 1.7); a *= 0.5; P *= 2;
  }
  return s / n;
}

// ---------- the land ----------
const RIN = 432, ROUT = 878;
function heightAt(x, z) {
  const r = Math.hypot(x, z);
  if (r < RIN - 12) return -2;
  let h = -0.7 + 0.7 * ss(440, 489, r);   // under the page's ground plane (it ends at +-450), then up to meet it
  const hills = ss(487, 590, r) * (1 - 0.3 * ss(690, 800, r));
  if (hills > 0) h += hills * (6 + 46 * clamp01((fbm(x / 190, z / 190, 11) - 0.25) / 0.6) + 9 * fbm(x / 62, z / 62, 13));
  const mtn = ss(628, 752, r) * (1 - ss(836, 874, r));
  if (mtn > 0) {
    const phi = Math.atan2(x, -z), massif = 0.5 + 0.5 * fbm(Math.cos(phi) * 2.3 + 7, Math.sin(phi) * 2.3 - 3, 29);
    h += mtn * (28 + 225 * ridges(phi, r, 41) * massif);
  }
  if (r > 864) h -= (r - 864) * 3.6;   // a skirt below the horizon at the very edge
  return h;
}
BD.heightAt = heightAt;

// The page's ground (a 900 m plane): reuse its material so the land starts in exactly the same grass.
function groundLook(HQ) {
  const g = HQ.scene.children.find(o => o.isMesh && o.geometry && o.geometry.parameters && o.geometry.parameters.width === 900 && o.geometry.parameters.height === 900);
  const gm = g && !Array.isArray(g.material) ? g.material : null;
  let avg = null;
  const img = gm && gm.map && gm.map.image;
  if (img) try {   // the map's average colour (sRGB), for the far hills where its tiling would show
    let d;
    if (img.getContext) d = img.getContext("2d").getImageData(0, 0, img.width, img.height).data;
    else { const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d"); x.drawImage(img, 0, 0, 64, 64); d = x.getImageData(0, 0, 64, 64).data; }
    let r = 0, gg = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 16) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
    avg = [r / n / 255, gg / n / 255, b / n / 255];
  } catch (e) { avg = null; }
  if (gm && gm.isMeshStandardMaterial && gm.userData && gm.userData.cx) {   // a CX material: share it, map and all
    const m = gm.clone();
    m.vertexColors = true; m.userData = Object.assign({}, gm.userData, { cx: true });
    const G = gm.color.clone();
    if (m.map && avg) {
      G.multiply(new THREE.Color(avg[0], avg[1], avg[2]).convertSRGBToLinear());
      const A = new THREE.Vector3(avg[0], avg[1], avg[2]);
      m.onBeforeCompile = sh => {
        sh.uniforms.cxAvg = { value: A };
        sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vCxR;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvCxR = length( position.xz );");
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 cxAvg;\nvarying float vCxR;")
          .replace("#include <map_fragment>", ["#ifdef USE_MAP",
            "  vec4 texelColor = texture2D( map, vUv );",
            "  texelColor.rgb = mix( texelColor.rgb, cxAvg, smoothstep( 515.0, 610.0, vCxR ) );",   // no tiling on the far hills
            "  texelColor = mapTexelToLinear( texelColor );",
            "  diffuseColor *= texelColor;",
            "#endif"].join("\n"));
      };
    } else if (m.map) G.multiplyScalar(0.25);
    return { mat: m, G, tint: true };
  }
  // the page's own ground (realize turns its colour linear later) or none at all: plain vertex colours
  let G = lin(0x5f7d3f);
  if (gm && gm.color) { G = gm.color.clone(); if (typeof CX.realize === "function" && !(gm.userData && gm.userData.cx)) G.convertSRGBToLinear(); }
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.95, metalness: 0 });
  m.userData.cx = true;
  return { mat: m, G, tint: false };
}

function landMesh(HQ) {
  const NR = 72, NA = 480, look = groundLook(HQ), G = look.G;
  const nV = (NR + 1) * NA, pos = new Float32Array(nV * 3), uv = new Float32Array(nV * 2);
  for (let i = 0; i <= NR; i++) {
    const r = RIN + (ROUT - RIN) * i / NR;
    for (let j = 0; j < NA; j++) {
      const a = j / NA * Math.PI * 2, x = Math.sin(a) * r, z = -Math.cos(a) * r, k = i * NA + j;
      pos[k * 3] = x; pos[k * 3 + 1] = heightAt(x, z); pos[k * 3 + 2] = z;
      uv[k * 2] = (x + 450) / 900; uv[k * 2 + 1] = (450 - z) / 900;   // the ground plane's own mapping, carried on
    }
  }
  const idx = new Uint32Array(NR * NA * 6);
  let q = 0;
  for (let i = 0; i < NR; i++) for (let j = 0; j < NA; j++) {   // counter-clockwise seen from above
    const a = i * NA + j, b = i * NA + (j + 1) % NA, c = a + NA, d = b + NA;
    idx[q++] = a; idx[q++] = b; idx[q++] = c; idx[q++] = b; idx[q++] = d; idx[q++] = c;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.computeVertexNormals();
  // colours: the ground's own grass near the city, meadows and woods on the hills, forest and rock on the ridges
  const nor = geo.attributes.normal, col = new Float32Array(nV * 3), T = new THREE.Color(), M = new THREE.Color(), tmp = new THREE.Color();
  const dry = G.clone().multiply(new THREE.Color(1.14, 1.07, 0.84)), lush = G.clone().multiply(new THREE.Color(0.84, 0.95, 0.8));
  const wood = lin(0x2c3f26), forest = lin(0x2b3a2d), conifer = lin(0x223029), rock = lin(0x6f6c66), rockHi = lin(0x8a8884);
  for (let k = 0; k < nV; k++) {
    const x = pos[k * 3], h = pos[k * 3 + 1], z = pos[k * 3 + 2], r = Math.hypot(x, z);
    const n1 = fbm(x / 120, z / 120, 71), n2 = fbm(x / 45, z / 45, 73);
    T.copy(lush).lerp(dry, n2);
    T.lerp(wood, 0.75 * ss(0.56, 0.68, n1));   // woods (51 plants trees in the same places)
    const m = ss(640, 745, r);
    if (m > 0) {
      const slope = 1 - nor.getY(k);
      M.copy(forest).lerp(conifer, n2);
      M.lerp(rock, ss(0.3, 0.62, slope + (h - 130) / 320)); M.lerp(rockHi, 0.6 * ss(175, 245, h));
      T.lerp(M, m);
    }
    tmp.copy(G).lerp(T, ss(492, 600, r));
    if (look.tint) { col[k * 3] = tmp.r / G.r; col[k * 3 + 1] = tmp.g / G.g; col[k * 3 + 2] = tmp.b / G.b; }
    else { col[k * 3] = tmp.r; col[k * 3 + 1] = tmp.g; col[k * 3 + 2] = tmp.b; }
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, look.mat);
  mesh.name = "cx-land"; mesh.castShadow = false; mesh.receiveShadow = false;   // it lies beyond the sun's shadow map
  return mesh;
}

// ---------- trees ----------
function mergeParts(parts) {   // [[geometry, colourFn(x, y, z, ny)]] -> one geometry with vertex colours, no slivers
  const P = [], N = [], C = [];
  for (const [g0, fn] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0, p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i += 3) {
      const ax = p.getX(i), ay = p.getY(i), az = p.getZ(i);
      const ux = p.getX(i + 1) - ax, uy = p.getY(i + 1) - ay, uz = p.getZ(i + 1) - az, vx = p.getX(i + 2) - ax, vy = p.getY(i + 2) - ay, vz = p.getZ(i + 2) - az;
      if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) < 1e-6) continue;   // a cone's apex sliver
      for (let k = i; k < i + 3; k++) {
        const x = p.getX(k), y = p.getY(k), z = p.getZ(k), c = fn(x, y, z, n.getY(k));
        P.push(x, y, z); N.push(n.getX(k), n.getY(k), n.getZ(k)); C.push(c.r, c.g, c.b);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(C, 3)); geo.computeBoundingSphere();
  return geo;
}
function trunk(r0, r1, y0, y1, seg) { const g = new THREE.CylinderGeometry(r0, r1, y1 - y0, seg, 1, true); g.translate(0, (y0 + y1) / 2, 0); return g; }
function tier(rad, h, y, k, under) {   // one whorl of a conifer: a cone, or the shallow cone that closes it underneath
  const g = new THREE.ConeGeometry(rad, under ? 0.85 : h, 8, 1, true);
  if (under) g.rotateZ(Math.PI);
  const p = g.attributes.position, base = under ? 0.425 : -h / 2;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.getY(i) - base) > 1e-4) continue;
    const a = Math.round((Math.atan2(p.getX(i), p.getZ(i)) + Math.PI) / (Math.PI / 4)) % 8, j = hash(a, k, 5), s = 0.84 + 0.32 * j;
    p.setXYZ(i, p.getX(i) * s, p.getY(i) - 0.35 * hash(a, k, 9), p.getZ(i) * s);   // ragged, drooping branch tips
  }
  g.rotateY(k * 1.13); g.translate(0, y + (under ? -0.425 : h / 2), 0); g.computeVertexNormals();
  return g;
}
function lobe(det, sx, sy, sz, cx, cy, cz, seed) {   // a lumpy ellipsoid of leaves with soft (ellipsoid) normals
  const g = new THREE.IcosahedronGeometry(1, det), p = g.attributes.position, nrm = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.86 + 0.28 * hash(Math.round(x * 97), Math.round(y * 97), Math.round(z * 97) + seed);
    p.setXYZ(i, cx + x * sx * k, cy + y * sy * k, cz + z * sz * k);
    const a = x / sx, b = y / sy, c = z / sz, l = Math.hypot(a, b, c) || 1;
    nrm[i * 3] = a / l; nrm[i * 3 + 1] = b / l; nrm[i * 3 + 2] = c / l;
  }
  g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  return g;
}
function treeGeometries() {   // unit trees, base at y 0 (trunks run 0.6 m into the ground)
  const C = { bark: lin(0x4a3c2e), barkLo: lin(0x2e261d), pineBark: lin(0x6a4a35), birch: lin(0xc4beb1),
    spruce: lin(0x22381f), spruceTip: lin(0x3b5a2e), spruceIn: lin(0x16241a), pine: lin(0x2d4728), pineTip: lin(0x4b6836),
    leafLo: lin(0x2a3d1f), leaf: lin(0x45612c), leafHi: lin(0x67843b), popLo: lin(0x3b5424), pop: lin(0x56722f), popHi: lin(0x86a04a) };
  const t = new THREE.Color(), mix = (a, b, k) => t.copy(a).lerp(b, clamp01(k));
  const barkFn = (lo, hi, top) => (x, y) => mix(lo, hi, (y + 0.6) / top);
  const whorls = (list, lo, hi, inner) => list.flatMap(([y, rad, h], k) => [
    [tier(rad, h, y, k, false), (x, yy) => mix(lo, hi, 0.15 + 0.75 * (yy - y) / h)], [tier(rad, h, y, k, true), () => inner]]);
  const leaves = (lo, mid, hi, y0, y1) => (x, y, z, ny) => { const v = clamp01((y - y0) / (y1 - y0)); return mix(lo, mid, clamp01(ny * 0.8 + 0.6)).lerp(hi, clamp01(v * 0.7 + ny * 0.35)); };
  return [
    mergeParts([[trunk(0.16, 0.3, -0.6, 2.6, 6), barkFn(C.barkLo, C.bark, 3)],   // 0 spruce
      ...whorls([[1.5, 3.0, 4.3], [4.0, 2.45, 3.8], [6.4, 1.85, 3.4], [8.6, 1.2, 3.3]], C.spruce, C.spruceTip, C.spruceIn)]),
    mergeParts([[trunk(0.14, 0.26, -0.6, 5.8, 6), barkFn(C.barkLo, C.pineBark, 6)],   // 1 pine: a tall bare trunk
      ...whorls([[4.6, 2.2, 3.4], [6.8, 1.8, 3.0], [8.9, 1.25, 2.9]], C.pine, C.pineTip, C.spruceIn)]),
    mergeParts([[trunk(0.2, 0.34, -0.6, 4.4, 6), barkFn(C.barkLo, C.bark, 5)],   // 2 oak / linden: a broad lumpy crown
      [lobe(1, 3.3, 2.7, 3.3, 0, 6.9, 0, 1), leaves(C.leafLo, C.leaf, C.leafHi, 4.2, 9.6)],
      [lobe(0, 2.2, 1.9, 2.2, 1.7, 5.9, 0.9, 2), leaves(C.leafLo, C.leaf, C.leafHi, 4.2, 9.6)],
      [lobe(0, 2.1, 1.8, 2.1, -1.5, 6.3, -1.2, 3), leaves(C.leafLo, C.leaf, C.leafHi, 4.2, 9.6)]]),
    mergeParts([[trunk(0.15, 0.24, -0.6, 5.4, 6), barkFn(C.birch, C.birch, 6)],   // 3 poplar / birch: a tall narrow crown
      [lobe(1, 2.0, 3.9, 2.0, 0, 8.0, 0, 4), leaves(C.popLo, C.pop, C.popHi, 4.2, 11.8)],
      [lobe(0, 1.5, 2.2, 1.5, 0.5, 10.6, -0.3, 5), leaves(C.popLo, C.pop, C.popHi, 4.2, 11.8)]]),
    mergeParts([[trunk(0.2, 0.3, -0.6, 2.0, 4), barkFn(C.barkLo, C.bark, 3)],   // 4 a far conifer: one cone
      [tier(2.5, 9.5, 1.4, 0, false), (x, y) => mix(C.spruce, C.spruceTip, (y - 1.4) / 9.5)]]),
    mergeParts([[trunk(0.22, 0.32, -0.6, 3.6, 4), barkFn(C.barkLo, C.bark, 4)],   // 5 a far broadleaf
      [lobe(0, 3.2, 2.7, 3.2, 0, 6.4, 0, 6), leaves(C.leafLo, C.leaf, C.leafHi, 3.8, 9.1)]]),
  ];
}
const CROWN = [3.0, 2.2, 3.6, 2.1, 2.5, 3.2];   // crown radius of each kind at scale 1

function forestPlan(dens) {
  const R = rng(31337), belt = [], far = [], M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), Sc = new THREE.Vector3();
  const tree = (x, y, z, v, s, out, extra) => {
    Q.setFromAxisAngle(Y, R() * Math.PI * 2); const lat = s * (0.86 + R() * 0.28);
    M.compose(V.set(x, y, z), Q, Sc.set(lat, s, lat));
    const warm = (v === 2 || v === 3 || v === 5) && R() < 0.08;   // the odd broadleaf already turning
    const b = 0.8 + R() * 0.36, w = (R() - 0.5) * 0.16 + (warm ? 0.34 : 0);   // a near-neutral tint over the tree's own colours
    out.push(Object.assign({ x, z, v, c: CROWN[v] * lat, m: M.elements.slice(), col: [b * (1 + w), b * (1 + w * 0.3), b * (1 - w)] }, extra));
  };
  // the belt round the camp: woods and meadows, thinner near the walls, open fields along the gate roads
  const STEP = 5.3;
  for (let gx = -322; gx <= 322; gx += STEP) for (let gz = -322; gz <= 322; gz += STEP) {
    const x = gx + (R() - 0.5) * STEP * 0.95, z = gz + (R() - 0.5) * STEP * 0.95, r = Math.hypot(x, z);
    if (r < 100 || r > 322 || (Math.abs(x) < 100 && Math.abs(z) < 94)) continue;
    let d = (0.3 + 0.7 * ss(110, 215, r)) * (1 - ss(298, 322, r)) * ss(0.4, 0.6, fbm(x / 80, z / 80, 5));
    if (Math.abs(z) > 90) d *= ss(12, 30, Math.abs(x));
    if (Math.abs(x) > 96) d *= ss(10, 26, Math.abs(z));
    if (R() > d) continue;
    const conif = 0.2 + 0.55 * ss(130, 300, r) + (fbm(x / 150 + 3, z / 150 - 8, 7) - 0.5) * 1.2;
    const v = R() < conif ? (R() < 0.64 ? 0 : 1) : (R() < 0.72 ? 2 : 3);
    tree(x, 0, z, v, 0.68 + R() * 0.56, belt, { shadow: Math.abs(x) < 150 && Math.abs(z) < 150 });
  }
  // parks between the skyline's districts, and woods on the hills where the land is coloured as woods
  for (let r = 340; r < 668; r += 7.5) {
    const n = Math.round(Math.PI * 2 * r / 7.5);
    for (let j = 0; j < n; j++) {
      const b = (j + R() * 0.9) / n * 360, rr = r + (R() - 0.5) * 6, x = Math.sin(b * Math.PI / 180) * rr, z = -Math.cos(b * Math.PI / 180) * rr;
      let d;
      if (rr < 482) d = (dens ? (dens(b) < 0.07 ? 0.5 : 0) : 0.12) * ss(0.36, 0.56, fbm(x / 70, z / 70, 8));
      else { const n1 = fbm(x / 120, z / 120, 71); d = 0.55 * ss(0.58, 0.7, n1) * (1 - ss(640, 668, rr)) + 0.03; }
      if (R() > d) continue;
      const y = rr < 490 ? 0 : heightAt(x, z);   // the parks stand on the page's ground plane
      if (rr > 482 && Math.abs(heightAt(x + 3, z) - y) + Math.abs(heightAt(x, z + 3) - y) > 2.6) continue;   // too steep
      tree(x, y, z, R() < (rr > 482 ? 0.55 : 0.3) ? 4 : 5, 0.75 + R() * 0.55, far);
    }
  }
  return { belt, far };
}

// What a tree must keep clear of, now: districts (14 m), buildings, the crew's builds and roads.
function obstaclesNow() {
  const out = { zones: [], rects: [], roads: [] };
  try { if (typeof ZONES !== "undefined" && ZONES) for (const id of Object.keys(ZONES)) { const p = ZONES[id]; if (Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])) out.zones.push(p); } } catch (e) { /* no zones */ }
  try {
    if (typeof cityObstacles === "function") for (const o of cityObstacles() || []) {
      if (!o || !isFinite(o.x) || !isFinite(o.z) || !(o.w > 0) || !(o.d > 0)) continue;
      if (Math.abs(o.x) + o.w / 2 < 100 && Math.abs(o.z) + o.d / 2 < 94) continue;   // inside the camp: no trees there anyway
      out.rects.push(o);
    }
  } catch (e) { /* no obstacles */ }
  try {
    if (typeof S !== "undefined" && S && Array.isArray(S.cityplan)) for (const p of S.cityplan)
      if (p && p.type === "road" && [p.x, p.z, p.x2, p.z2].every(isFinite)) out.roads.push(p);
  } catch (e) { /* no roads */ }
  return out;
}
function planSig() {   // changes whenever a district moves or the crew builds, moves or lays a road
  let h = 7;
  const mix = v => { h = (Math.imul(h ^ (Math.round((+v || 0) * 10) | 0), 0x01000193) + 0x9e37) | 0; };
  try { if (typeof ZONES !== "undefined" && ZONES) for (const id of Object.keys(ZONES)) { mix(ZONES[id][0]); mix(ZONES[id][1]); } } catch (e) { mix(1); }
  try { if (typeof S !== "undefined" && S && Array.isArray(S.cityplan)) for (const p of S.cityplan) { if (!p) continue; mix(p.type === "road" ? 1 : p.type === "build" ? 2 : p.type === "move" ? 3 : 4); mix(p.x); mix(p.z); mix(p.x2); mix(p.z2); mix(p.w); mix(p.d); } } catch (e) { mix(2); }
  return h;
}
function clearOf(t, ob) {
  const cr = t.c;
  for (const p of ob.zones) { const dx = t.x - p[0], dz = t.z - p[1], k = 14 + cr * 0.6; if (dx * dx + dz * dz < k * k) return false; }
  for (const o of ob.rects) if (Math.abs(t.x - o.x) * 2 < o.w + 2 * (cr + 2) && Math.abs(t.z - o.z) * 2 < o.d + 2 * (cr + 2)) return false;
  for (const p of ob.roads) {   // a crew road is 6 m wide and runs 3 m past each end
    const ex = p.x2 - p.x, ez = p.z2 - p.z, L2 = ex * ex + ez * ez, L = Math.sqrt(L2) || 1;
    const u = L2 ? Math.max(-3 / L, Math.min(1 + 3 / L, ((t.x - p.x) * ex + (t.z - p.z) * ez) / L2)) : 0;
    const dx = t.x - (p.x + ex * u), dz = t.z - (p.z + ez * u), k = 3 + cr + 1.5;
    if (dx * dx + dz * dz < k * k) return false;
  }
  return true;
}
function writeForest(F) {
  const ob = obstaclesNow(), n = F.ims.map(() => 0);
  for (const t of F.belt) {
    if (!clearOf(t, ob)) continue;
    const im = F.ims[t.g], k = n[t.g]++;
    im.instanceMatrix.array.set(t.m, k * 16); im.instanceColor.array.set(t.col, k * 3);
  }
  F.ims.forEach((im, i) => { im.count = n[i]; im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; });
  F.shown = n.reduce((a, b) => a + b, 0);
}
function treeMesh(geo, mat, list, shadow) {
  const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, list.length) * 3), 3);
  list.forEach((t, k) => { im.instanceMatrix.array.set(t.m, k * 16); im.instanceColor.array.set(t.col, k * 3); });
  im.count = list.length;
  im.frustumCulled = false; im.castShadow = !!shadow; im.receiveShadow = false;
  return im;
}
function forest(grp) {
  const geos = treeGeometries(), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  mat.userData.cx = true;
  const plan = forestPlan(typeof BD.cityDensity === "function" ? BD.cityDensity : null);
  const groups = [];   // belt trees: one mesh per kind, split into the ones near enough to cast a shadow and the rest
  for (const t of plan.belt) t.g = t.v * 2 + (t.shadow ? 0 : 1);
  for (let g = 0; g < 8; g++) {
    const list = plan.belt.filter(t => t.g === g), im = treeMesh(geos[g >> 1], mat, list, g % 2 === 0);
    im.name = "cx-trees-" + g; grp.add(im); groups.push(im);
  }
  for (const v of [4, 5]) { const im = treeMesh(geos[v], mat, plan.far.filter(t => t.v === v), false); im.name = "cx-trees-far-" + v; grp.add(im); }
  return { belt: plan.belt, ims: groups, far: plan.far.length, checked: 0, sig: null, shown: 0 };
}

// ---------- clouds ----------
function cloudTextures() {   // a 2 x 2 atlas of cumulus: an opaque shading map and a separate coverage (alpha) map
  const W = 512, cell = 256, col = document.createElement("canvas"), alp = document.createElement("canvas");
  col.width = col.height = alp.width = alp.height = W;
  const gc = col.getContext("2d"), ga = alp.getContext("2d"), R = rng(4242);
  ga.fillStyle = "#000"; ga.fillRect(0, 0, W, W);
  for (let cy = 0; cy < 2; cy++) for (let cx = 0; cx < 2; cx++) {
    const ox = cx * cell, oy = cy * cell, base = oy + cell * (0.64 + R() * 0.06);
    const gr = gc.createLinearGradient(0, oy + cell * 0.18, 0, base + 8);   // sunlit tops, cool grey bases
    gr.addColorStop(0, "rgb(255,250,242)"); gr.addColorStop(0.5, "rgb(240,239,240)"); gr.addColorStop(1, "rgb(176,186,203)");
    gc.fillStyle = gr; gc.fillRect(ox, oy, cell, cell);
    ga.save(); ga.beginPath(); ga.rect(ox + 6, oy + 6, cell - 12, cell - 12); ga.clip();
    const n = 16 + ((R() * 12) | 0), spread = 0.56 + R() * 0.16;
    for (let i = 0; i < n; i++) {
      const u = (R() - 0.5) * spread, rad = cell * (0.07 + R() * 0.12) * (1 - Math.abs(u) * 1.1), x = ox + cell * (0.5 + u), y = base - rad * (0.2 + R() * 1.1);
      const g = ga.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, "rgba(255,255,255,0.85)"); g.addColorStop(0.5, "rgba(255,255,255,0.5)"); g.addColorStop(1, "rgba(255,255,255,0)");
      ga.fillStyle = g; ga.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    ga.globalCompositeOperation = "multiply";   // a flat base, as cumulus have
    const fl = ga.createLinearGradient(0, base - 14, 0, base + 10); fl.addColorStop(0, "#fff"); fl.addColorStop(1, "#000");
    ga.fillStyle = fl; ga.fillRect(ox, oy, cell, cell);
    ga.restore(); ga.globalCompositeOperation = "source-over";
  }
  const mk = c => { const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t; };
  const map = mk(col), alpha = mk(alp); alpha.encoding = THREE.LinearEncoding;
  return { map, alpha };
}
const CLOUD_VERT = [
  "vec4 cxC = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );",   // camera-facing quads round each cloud's centre
  "vec4 mvPosition = viewMatrix * cxC;",
  "float cxDepth = - mvPosition.z;",
  "mvPosition.xy += position.xy * vec2( length( instanceMatrix[ 0 ].xyz ), length( instanceMatrix[ 1 ].xyz ) );",
  "gl_Position = projectionMatrix * mvPosition;",
  "vec3 cxTo = cxC.xyz - cameraPosition;",
  "float cxD = length( cxTo );",
  // fade: at the edge of the drift area, before the far plane, close to the camera, and when seen from above
  "vCxA = ( 1.0 - smoothstep( 600.0, 770.0, length( cxC.xz ) ) ) * ( 1.0 - smoothstep( 560.0, 840.0, cxDepth ) )",
  "  * smoothstep( 80.0, 240.0, cxD ) * smoothstep( -0.22, 0.06, cxTo.y / max( cxD, 1.0 ) );"].join("\n");
function cloudLayer() {
  const R = rng(5150), N = 38, tex = cloudTextures(), geo = new THREE.PlaneGeometry(1, 1);
  const cell = new Float32Array(N * 3), C = { n: N, L: [], a0: [], c0: [], speed: [], wx: 0.94, wz: -0.342 };   // the wind: from the west-south-west
  const m = new THREE.MeshBasicMaterial({ map: tex.map, alphaMap: tex.alpha, transparent: true, depthWrite: false, fog: true });
  m.toneMapped = false;   // graded like the sky dome they sit in
  m.userData.cx = true;
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 cxCell;\nvarying float vCxA;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\n#ifdef USE_UV\n  vUv = vec2( cxCell.z > 0.0 ? uv.x : 1.0 - uv.x, uv.y ) * 0.5 + cxCell.xy;\n#endif")
      .replace("#include <project_vertex>", CLOUD_VERT);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vCxA;")
      .replace("#include <alphamap_fragment>", "#include <alphamap_fragment>\ndiffuseColor.a *= vCxA;");
  };
  const im = new THREE.InstancedMesh(geo, m, N), M = new THREE.Matrix4();
  for (let i = 0; i < N; i++) {
    // each cloud drifts down a chord of a disc 860 m across and wraps where it is already faded out
    const c = (R() * 2 - 1) * 700, L = Math.sqrt(860 * 860 - c * c), a = (R() * 2 - 1) * L;
    const w = 150 + R() * 210, h = w * (0.38 + R() * 0.14), y = 185 + (w - 150) / 210 * 70 + R() * 45;
    C.a0.push(a); C.c0.push(c); C.L.push(L); C.speed.push(3.2 * (0.8 + R() * 0.4));
    M.makeScale(w, h, 1); M.setPosition(a * C.wx - c * C.wz, y, a * C.wz + c * C.wx); im.setMatrixAt(i, M);
    cell[i * 3] = (R() < 0.5 ? 0 : 0.5); cell[i * 3 + 1] = (R() < 0.5 ? 0 : 0.5); cell[i * 3 + 2] = R() < 0.5 ? 1 : -1;
  }
  geo.setAttribute("cxCell", new THREE.InstancedBufferAttribute(cell, 3));
  im.name = "cx-clouds"; im.frustumCulled = false; im.renderOrder = -10; im.castShadow = false; im.receiveShadow = false;
  C.im = im;
  return C;
}
function driftClouds(C, time) {
  const A = C.im.instanceMatrix.array;
  for (let i = 0; i < C.n; i++) {
    const L = C.L[i], L2 = 2 * L, a = ((((C.a0[i] + C.speed[i] * time + L) % L2) + L2) % L2) - L, c = C.c0[i];
    A[i * 16 + 12] = a * C.wx - c * C.wz; A[i * 16 + 14] = a * C.wz + c * C.wx;
  }
  C.im.instanceMatrix.needsUpdate = true;
}

// ---------- the module ----------
function step(HQ) {
  const st = HQ.cxBackdrop;
  if (!st) return;
  const now = performance.now();
  if (st.clouds) driftClouds(st.clouds, now / 1000);
  const F = st.forest;
  if (F && now - F.checked > 1200) {   // the crew may have built, moved a district or laid a road
    F.checked = now;
    const sig = planSig();
    if (sig !== F.sig) { F.sig = sig; writeForest(F); }
  }
}

BD.terrain = function terrain(HQ) {
  if (!window.THREE || !HQ || !HQ.scene) return null;
  const st = HQ.cxBackdrop = HQ.cxBackdrop || {};
  if (st.terrain) HQ.scene.remove(st.terrain);
  const grp = new THREE.Group();
  grp.name = "cx-terrain"; grp.userData.backdrop = "terrain";
  grp.userData.noRealize = true;   // materials are marked already, and the shadows chosen here (trees near the walls) stand
  grp.add(landMesh(HQ));
  const F = st.forest = forest(grp);
  F.sig = planSig(); writeForest(F); F.checked = performance.now();
  const C = st.clouds = cloudLayer();
  driftClouds(C, performance.now() / 1000);
  // CX.render.tick calls CX.backdrop.tick every frame; if nothing does, the clouds keep themselves going
  C.im.onBeforeRender = () => { if (performance.now() - (st.ticked || 0) > 400) step(HQ); };
  grp.add(C.im);
  HQ.scene.add(grp);
  st.terrain = grp;
  st.terrainStats = { trees: F.belt.length, treesShown: F.shown, farTrees: F.far, clouds: C.n };
  return grp;
};

BD.build = function build(HQ) {
  if (!window.THREE || !HQ || !HQ.scene) return;
  if (typeof BD.skyline === "function") { try { BD.skyline(HQ); } catch (e) { console.warn("CX skyline", e); } }
  try { BD.terrain(HQ); } catch (e) { console.warn("CX terrain", e); }
};

BD.tick = function tick(HQ, t, dt) {
  if (!HQ || !HQ.cxBackdrop) return;
  HQ.cxBackdrop.ticked = performance.now();
  step(HQ);
};
