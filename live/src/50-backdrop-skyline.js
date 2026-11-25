// 50-backdrop-skyline.js: CX.backdrop.skyline(HQ), the city beyond the walls (see CONTRACT.md, "CX.backdrop").
// A metropolitan skyline on a ring 336-478 m out: downtown arcs of glass and stone towers with setbacks and podiums,
// a few landmarks with crowns, spires and a TV mast, a low-rise fabric between them on paved ground, and parks in the
// gaps (51 plants their trees), all hazy in the fog. Nothing stands on the districts (they end near r 250).
// Everything is instanced, one draw per material: glass, office and residential facades, a round glass tower, the
// rooftop plant, crowns, spires and masts, the TV mast and the paved ground, so 9 draws for the whole city.
// The facade UVs are worked out in the shader from each instance's size and height above the ground, so windows line
// up with 3.2 m floors on every tower at any scale (the contract's repeat = size / tile, per instance and per face).
const CX = window.CX = window.CX || {};
const BD = CX.backdrop = CX.backdrop || {};

const DEG = Math.PI / 180, FLOOR = 3.2;
const CITY = { rIn: 336, rOut: 478 };   // every footprint stays inside this ring
// City districts around the ring. b: bearing in degrees (0 north, 90 east), s: spread, h: tallest, d: density.
// Downtown sits due north, where the default view looks and the west-south-west sun lights the faces turned to the camp.
const CLUSTERS = [
  { b: 4, s: 24, h: 168, d: 1.0, grid: 14 },
  { b: 57, s: 12, h: 98, d: 0.82, grid: -9 },
  { b: 103, s: 15, h: 66, d: 0.64, grid: 22 },
  { b: 212, s: 18, h: 150, d: 0.94, grid: -16 },
  { b: 259, s: 11, h: 86, d: 0.74, grid: 8 },
  { b: 305, s: 17, h: 120, d: 0.88, grid: -21 },
];
// Landmarks: placed first so they get their space. Heights are the roof; crowns and spires go above.
const LANDMARKS = [
  { kind: "spire", b: 3, r: 404 }, { kind: "deco", b: -23, r: 390 }, { kind: "drum", b: 25, r: 371 },
  { kind: "pyramid", b: 213, r: 397 }, { kind: "twins", b: 229, r: 428 }, { kind: "mast", b: 66, r: 457 },
  { kind: "pencil", b: 299, r: 386 },   // a slender stone tower
];
const FACADE = {   // texture name, fallback tile in metres (4 bays x 4 floors), surface, roof colour
  glass: { tex: "facadeGlass", tile: [12, 12.8], rough: 0.14, metal: 0.6, roof: 0x5c6166 },
  office: { tex: "facadeOffice", tile: [12.8, 12.8], rough: 0.72, metal: 0.05, roof: 0x6a6863 },
  resi: { tex: "facadeResidential", tile: [14.4, 12.8], rough: 0.86, metal: 0.02, roof: 0x5d5752 },
};
const TINTS = {   // per-tower tints over the facade maps (sRGB), kept close to white so the maps keep their character
  glass: [0xc6d4e2, 0xb4c7d4, 0xd2dbe0, 0xbfc9c0, 0xdccfb8, 0xa9b9cb, 0xe6e9ec, 0xb9c2cc],
  office: [0xf4efe6, 0xe9dfcd, 0xdcd8d1, 0xd2c8b9, 0xece6db, 0xcccdcf, 0xe2d4c0],
  resi: [0xf2e5d2, 0xe9d4bf, 0xdac2a9, 0xcfa58b, 0xefeae2, 0xd8d0c6, 0xc8b49e],
};

const lin = hex => new THREE.Color(hex).convertSRGBToLinear();
const ss = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };
const dB = (a, b) => ((a - b + 540) % 360) - 180;
function rng(seed) {   // mulberry32: the same city on every load
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const polar = (b, r) => [Math.sin(b * DEG) * r, -Math.cos(b * DEG) * r];   // bearing (deg), radius -> x, z

// How built-up the ring is at a bearing: density 0..1, the tallest towers there, and the street grid's rotation.
function cityAt(b) {
  let d = 0, h = 30, best = 0, grid = 0;
  for (const c of CLUSTERS) {
    const k = Math.exp(-((dB(b, c.b) / c.s) ** 2));
    d = Math.max(d, c.d * k); h = Math.max(h, c.h * Math.exp(-((dB(b, c.b) / (1.2 * c.s)) ** 2)));
    if (k > best) { best = k; grid = c.b + c.grid; }
  }
  return { d, h, grid };
}
BD.CITY = CITY;
BD.cityDensity = b => cityAt(b).d;   // 51 plants park trees where this is low

// ---------- facades ----------
function fallbackFacade(kind) {   // used only when 11-tex-facade.js is not loaded
  const cache = BD._facade || (BD._facade = {});
  if (cache[kind]) return cache[kind];
  const c = document.createElement("canvas"); c.width = c.height = 512;
  const g = c.getContext("2d"), R = rng(kind === "glass" ? 11 : kind === "office" ? 23 : 37), bw = 128, fh = 128;
  const rgb = (r, gg, b, a = 1) => `rgba(${Math.round(r)},${Math.round(gg)},${Math.round(b)},${a})`;
  if (kind === "glass") {   // a curtain wall: panes that catch the sky, slim mullions, a spandrel at every slab
    for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
      const x = b * bw, y = f * fh, k = 0.9 + R() * 0.2, gr = g.createLinearGradient(x, y, x + bw * 0.5, y + fh);
      gr.addColorStop(0, rgb(168 * k, 186 * k, 202 * k)); gr.addColorStop(1, rgb(112 * k, 130 * k, 148 * k));
      g.fillStyle = gr; g.fillRect(x, y, bw, fh);
    }
    for (let f = 0; f < 4; f++) { g.fillStyle = rgb(74, 84, 94); g.fillRect(0, f * fh + fh - 18, 512, 18); g.fillStyle = rgb(196, 203, 210); g.fillRect(0, f * fh + fh - 19, 512, 2); }
    g.fillStyle = rgb(190, 197, 204); for (let b = 0; b < 4; b++) g.fillRect(b * bw, 0, 5, 512);
  } else if (kind === "office") {   // precast stone with a band of windows on every floor
    g.fillStyle = rgb(212, 205, 192); g.fillRect(0, 0, 512, 512);
    for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
      const x = b * bw + 16, y = f * fh + 24, w = bw - 32, h = fh * 0.56, k = 0.82 + R() * 0.28;
      g.fillStyle = rgb(58 * k, 70 * k, 84 * k); g.fillRect(x, y, w, h);
      if (R() < 0.35) { g.fillStyle = rgb(206, 204, 194, 0.3 + R() * 0.35); g.fillRect(x, y, w, h * (0.2 + R() * 0.6)); }   // blinds
      g.fillStyle = rgb(150, 146, 138); g.fillRect(x + w / 2 - 2, y, 4, h);
      g.fillStyle = rgb(120, 114, 104, 0.5); g.fillRect(x, y + h, w, 5);   // sill shadow
    }
  } else {   // residential: rendered walls, punched windows, a balcony now and then
    g.fillStyle = rgb(210, 194, 172); g.fillRect(0, 0, 512, 512);
    for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
      const x = b * bw + 34, y = f * fh + 26, w = bw - 68, h = fh * 0.5, k = 0.8 + R() * 0.3;
      g.fillStyle = rgb(236, 230, 220); g.fillRect(x - 5, y - 5, w + 10, h + 10);
      g.fillStyle = rgb(52 * k, 62 * k, 74 * k); g.fillRect(x, y, w, h);
      if (R() < 0.3) { g.fillStyle = rgb(226, 222, 212); g.fillRect(x - 14, y + h + 6, w + 28, 8); g.fillStyle = rgb(70, 70, 72, 0.55); g.fillRect(x - 14, y + h - 14, w + 28, 3); }
    }
  }
  for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(0,0,0,${R() * 0.05})`; g.fillRect(R() * 512, R() * 512, 1 + R() * 3, 1 + R() * 3); }   // weathering
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
  t.userData = { tile: FACADE[kind].tile.slice() };
  return (cache[kind] = t);
}

// Facade UVs in metres: u runs along the face from its corner, v is the height above the ground, so floors line up
// across stacked setbacks. Roofs take a plain roof colour, and the lowest floors sit in the street's shade.
const FACADE_VERT = [
  "#include <uv_vertex>",
  "#ifdef USE_INSTANCING",
  "  mat4 cxM = modelMatrix * instanceMatrix;",
  "  vec3 cxS = vec3( length( instanceMatrix[ 0 ].xyz ), length( instanceMatrix[ 1 ].xyz ), length( instanceMatrix[ 2 ].xyz ) );",
  "#else",
  "  mat4 cxM = modelMatrix;",
  "  vec3 cxS = vec3( 1.0 );",
  "#endif",
  "vCxY = ( cxM * vec4( position, 1.0 ) ).y;",
  "vCxRoof = step( 0.5, normal.y );",
  "#ifdef CX_CYL",   // a whole number of tiles round the drum, so the seam never shows
  "  float cxN = max( 1.0, floor( 3.14159265 * cxS.x / cxTile.x + 0.5 ) );",
  "  float cxU = ( atan( position.z, position.x ) + 3.14159265 ) / 6.2831853 * cxN * cxTile.x;",
  "#else",
  "  float cxU = abs( normal.x ) > 0.5 ? ( position.z + 0.5 ) * cxS.z : ( position.x + 0.5 ) * cxS.x;",
  "#endif",
  "#ifdef USE_UV",
  "  vUv = vec2( cxU, vCxY ) / cxTile;",
  "#endif"].join("\n");
const FACADE_FRAG = [
  "#include <color_fragment>",
  "#ifdef USE_COLOR",
  "  vec3 cxTint = vColor;",
  "#else",
  "  vec3 cxTint = vec3( 1.0 );",
  "#endif",
  "diffuseColor.rgb = mix( diffuseColor.rgb, cxRoof * ( 0.7 + 0.3 * cxTint ), vCxRoof );",
  "diffuseColor.rgb *= mix( 0.62, 1.0, smoothstep( 0.0, 24.0, vCxY ) );"].join("\n");

// Haze that leans toward the sky behind it (as in 51, which keeps these colours in step with the sky dome).
function skyFog() {
  return BD._sky || (BD._sky = { cxSky: { value: new THREE.Color(0x7ba3d6) }, cxZen: { value: new THREE.Color(0x2a5fb4) } });
}
const FOG_SKY = [
  "#ifdef USE_FOG",
  "  #ifdef FOG_EXP2",
  "    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * fogDepth * fogDepth );",
  "  #else",
  "    float fogFactor = smoothstep( fogNear, fogFar, fogDepth );",
  "  #endif",
  "  float cxUp = normalize( vCxW - cameraPosition ).y;",
  "  vec3 cxFog = mix( fogColor, cxSky, 0.55 * smoothstep( 0.0, 0.2, cxUp ) );",
  "  cxFog = mix( cxFog, cxZen, 0.3 * smoothstep( 0.15, 0.9, cxUp ) );",
  "  gl_FragColor.rgb = mix( gl_FragColor.rgb, cxFog, fogFactor );",
  "#endif"].join("\n");
function withSkyFog(sh) {
  const U = skyFog();
  sh.uniforms.cxSky = U.cxSky; sh.uniforms.cxZen = U.cxZen;
  sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vCxW;")
    .replace("#include <fog_vertex>", "#include <fog_vertex>\n#ifdef USE_INSTANCING\n  vCxW = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xyz;\n#else\n  vCxW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\n#endif");
  sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 cxSky;\nuniform vec3 cxZen;\nvarying vec3 vCxW;")
    .replace("#include <fog_fragment>", FOG_SKY);
}

function facadeMaterial(kind, round) {
  const F = FACADE[kind];
  let tex = null;
  try { tex = (CX.tex && CX.tex.get && CX.tex.get(F.tex)) || null; } catch (e) { tex = null; }
  if (!tex) tex = fallbackFacade(kind);
  const t = tex.userData && Array.isArray(tex.userData.tile) && tex.userData.tile[0] > 0 && tex.userData.tile[1] > 0 ? tex.userData.tile : F.tile;
  const tile = new THREE.Vector2(t[0], t[1]), roof = lin(F.roof);
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: F.rough, metalness: F.metal });
  if (round) m.defines = { CX_CYL: "" };
  m.userData.cx = true;
  m.onBeforeCompile = sh => {   // the same code for every facade (the cache key is this source); values come per material
    sh.uniforms.cxTile = { value: tile }; sh.uniforms.cxRoof = { value: roof };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform vec2 cxTile;\nvarying float vCxY;\nvarying float vCxRoof;")
      .replace("#include <uv_vertex>", FACADE_VERT);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 cxRoof;\nvarying float vCxY;\nvarying float vCxRoof;")
      .replace("#include <color_fragment>", FACADE_FRAG);
    withSkyFog(sh);
  };
  return m;
}
function plainMaterial(hex, rough, metal, extra) {
  const m = new THREE.MeshStandardMaterial(Object.assign({ color: lin(hex), roughness: rough, metalness: metal }, extra || {}));
  m.userData.cx = true;
  m.onBeforeCompile = withSkyFog;
  return m;
}

// ---------- the plan: where every tower, roof unit, crown and spire goes ----------
function planCity() {
  const R = rng(20251125);
  const P = { glass: [], office: [], resi: [], drum: [], plant: [], crown: [], spire: [], masts: [], towers: 0, low: 0 };
  const grid = new Map(), CELL = 60;
  const cellsOf = (x, z, rad, fn) => {
    for (let i = Math.floor((x - rad) / CELL); i <= Math.floor((x + rad) / CELL); i++)
      for (let j = Math.floor((z - rad) / CELL); j <= Math.floor((z + rad) / CELL); j++) fn(i * 4099 + j);
  };
  const box = (x, z, rot, w, d) => ({ x, z, c: Math.cos(rot), s: Math.sin(rot), hw: w / 2, hd: d / 2, rad: Math.hypot(w, d) / 2 });
  const sep = (a, b, gap) => {   // separating axes for two footprints; local x is (c, -s), local z is (s, c)
    const dx = b.x - a.x, dz = b.z - a.z;
    for (const [ax, az] of [[a.c, -a.s], [a.s, a.c], [b.c, -b.s], [b.s, b.c]]) {
      const ra = a.hw * Math.abs(a.c * ax - a.s * az) + a.hd * Math.abs(a.s * ax + a.c * az);
      const rb = b.hw * Math.abs(b.c * ax - b.s * az) + b.hd * Math.abs(b.s * ax + b.c * az);
      if (Math.abs(dx * ax + dz * az) > ra + rb + gap) return true;
    }
    return false;
  };
  const fits = (o, gap) => {
    const r = Math.hypot(o.x, o.z);
    if (r - o.rad < CITY.rIn || r + o.rad > CITY.rOut) return false;
    let ok = true; const seen = new Set();
    cellsOf(o.x, o.z, o.rad + gap + 34, k => { if (!ok) return; for (const p of grid.get(k) || []) { if (seen.has(p)) continue; seen.add(p); if (!sep(o, p, gap)) { ok = false; return; } } });
    return ok;
  };
  const keep = o => cellsOf(o.x, o.z, o.rad, k => { const l = grid.get(k); if (l) l.push(o); else grid.set(k, [o]); });
  const pick = a => a[(R() * a.length) | 0];
  const snapH = h => Math.max(2, Math.round(h / FLOOR)) * FLOOR;
  const BAY = 3, snapW = w => Math.max(2, Math.round(w / BAY)) * BAY;   // whole 3 m bays on every face
  const local = (x, z, rot, lx, lz) => [x + lx * Math.cos(rot) + lz * Math.sin(rot), z - lx * Math.sin(rot) + lz * Math.cos(rot)];

  // a tower: its pieces (setbacks or a podium), then roof plant, crown band and maybe a mast on top
  const tower = (x, z, rot, kind, pieces, opt = {}) => {
    const col = opt.col != null ? opt.col : pick(TINTS[kind]);
    if (!opt.exact) pieces = pieces.map(([w, d, y0, y1]) => [snapW(w), snapW(d), y0, y1]);
    for (const [w, d, y0, y1] of pieces) P[opt.round ? "drum" : kind].push({ x, z, rot, w, d, y0, y1, col });
    const [tw, td, , top] = pieces[pieces.length - 1];
    if (opt.band && !opt.round) P.plant.push({ x, z, rot, w: tw + 0.9, d: td + 0.9, y0: top - 1.4, y1: top + 0.5, col: 0x6b6d70 });
    if (opt.plant !== false && top > 22) {   // rooftop plant: a penthouse and a few units
      const pw = tw * (0.3 + R() * 0.2), pd = td * (0.3 + R() * 0.2), ox = (R() - 0.5) * (tw - pw) * 0.6, oz = (R() - 0.5) * (td - pd) * 0.6;
      const [px, pz] = local(x, z, rot, ox, oz);
      P.plant.push({ x: px, z: pz, rot, w: pw, d: pd, y0: top - 0.5, y1: top + 2.6 + R() * 3, col: pick([0x8c8c88, 0x7b7d80, 0x9a968e]) });
      if (opt.near) for (let i = 0, n = 1 + ((R() * 3) | 0); i < n; i++) {
        const uw = 1.8 + R() * 3, [ux, uz] = local(x, z, rot, (R() - 0.5) * (tw - uw - 2), (R() - 0.5) * (td - uw - 2));
        P.plant.push({ x: ux, z: uz, rot, w: uw, d: uw * (0.6 + R() * 0.8), y0: top - 0.3, y1: top + 1.2 + R() * 1.6, col: pick([0xa3a39f, 0x8f9194, 0xb4b1aa]) });
      }
    }
    if (opt.mast) { const [mx, mz] = local(x, z, rot, tw * 0.18, -td * 0.12); P.spire.push({ x: mx, z: mz, r: 0.45 + R() * 0.3, y0: top + 2, y1: top + 2 + opt.mast }); }
    P.towers++;
    return { tw, td, top };
  };
  const setbacks = (w, d, H, k1, k2) => {
    const h1 = snapH(H * k1), h2 = snapH(h1 + (H - h1) * k2), a = 0.8, b = 0.62;
    return [[w, d, -3, h1], [w * a, d * a, h1, h2], [w * b, d * b, h2, H]];
  };

  // landmarks
  for (const L of LANDMARKS) {
    const [x, z] = polar(L.b, L.r), rot = -L.b * DEG, near = true;
    if (L.kind === "spire") {   // the tallest: glass in three setbacks, a pyramid crown and a spire, about 225 m
      const t = tower(x, z, rot, "glass", [[38, 38, -3, 112], [31, 31, 112, 144], [24.5, 24.5, 144, 166.4]], { col: 0xc9d6e2, near, band: true, plant: false });
      P.crown.push({ x, z, rot, w: t.tw, d: t.td, y0: t.top + 0.4, y1: t.top + 19, col: 0x8fa0a8 });
      P.spire.push({ x, z, r: 1.0, y0: t.top + 18, y1: t.top + 58 });
      keep(box(x, z, rot, 40, 40));
    } else if (L.kind === "deco") {   // stone, stepped crown, spire
      const t = tower(x, z, rot, "office", [[34, 30, -3, 96], [27.5, 24, 96, 121.6], [21.5, 18.5, 121.6, 137.6], [14.5, 12.5, 137.6, 147.2]], { col: 0xefe4d0, near, plant: false });
      P.spire.push({ x, z, r: 0.75, y0: t.top, y1: t.top + 32 });
      keep(box(x, z, rot, 36, 32));
    } else if (L.kind === "drum") {   // a round glass tower, 33 m across
      tower(x, z, rot, "glass", [[33, 33, -3, 131.2]], { round: true, exact: true, col: 0xb7cad6, near, mast: 18 });
      keep(box(x, z, rot, 35, 35));
    } else if (L.kind === "pyramid") {
      const t = tower(x, z, rot, "glass", [[34, 34, -3, 128]], { col: 0xd9cdb6, near, band: true, plant: false });
      P.crown.push({ x, z, rot, w: t.tw + 0.6, d: t.td + 0.6, y0: t.top + 0.5, y1: t.top + 31, col: 0x9a8f7c });
      P.spire.push({ x, z, r: 0.6, y0: t.top + 30, y1: t.top + 48 });
      keep(box(x, z, rot, 36, 36));
    } else if (L.kind === "twins") {   // two equal towers, 46 m apart along the ring
      for (const s of [-1, 1]) {
        const [tx, tz] = local(x, z, rot, s * 23, 0);
        tower(tx, tz, rot, "glass", [[26, 26, -3, 150.4]], { col: 0xbac6cf, near, band: true, mast: 20 });
        keep(box(tx, tz, rot, 28, 28));
      }
    } else if (L.kind === "mast") {   // the TV tower: a concrete shaft, a pod and an antenna
      P.masts.push({ x, z });
      keep(box(x, z, rot, 22, 22));
    } else if (L.kind === "pencil") {
      tower(x, z, rot, "office", [[19, 19, -3, 140.8]], { col: 0xe9dfd0, near, band: true });
      keep(box(x, z, rot, 21, 21));
    }
  }

  // towers: thrown at the ring, kept where the district is dense enough and the plot is free
  const radial = r => 0.5 + 0.5 * Math.exp(-(((r - 408) / 52) ** 2));   // the tallest stand mid-ring, lower at its edges
  for (let tries = 0; tries < 40000 && P.towers < 420; tries++) {
    const b = R() * 360, C = cityAt(b);
    if (C.d < 0.16 || R() > C.d) continue;
    const r0 = CITY.rIn + R() * (CITY.rOut - CITY.rIn);
    const H = snapH(Math.max(25, C.h * radial(r0) * (0.28 + 0.72 * Math.pow(R(), 1.7)))) + 1.2;
    const slab = H <= 55 && R() < 0.25;   // a long mid-rise block
    let w = slab ? 36 + R() * 24 : H > 95 ? 19 + R() * 13 : H > 55 ? 16 + R() * 14 : 15 + R() * 17, d = slab ? 15 + R() * 6 : w * (0.72 + R() * 0.56);
    w = Math.min(60, Math.max(15, w)); d = Math.min(60, Math.max(15, d));
    const u = R(), kind = H > 100 ? (u < 0.65 ? "glass" : "office") : H > 60 ? (u < 0.42 ? "glass" : "office") : (u < 0.12 ? "glass" : u < 0.5 ? "office" : "resi");
    const style = R(), podium = H > 40 && H < 120 && style > 0.8 && w < 28, pw = w + 8 + R() * 10, pd = d + 8 + R() * 10, ph = snapH(9 + R() * 9);
    const rot = (C.grid + (slab && R() < 0.4 ? 90 : 0) + (R() - 0.5) * 6) * -DEG, k1 = 0.5 + R() * 0.18, k2 = 0.48 + R() * 0.2;
    for (const k of [1, 0.8, 0.64]) {   // shrink to fit a gap before giving up on the spot
      const tw = Math.max(15, w * k), td = Math.max(15, d * k), foot = podium ? [Math.max(tw + 8, pw * k), Math.max(td + 8, pd * k)] : [tw, td];
      const rad = Math.hypot(foot[0] + 3, foot[1] + 3) / 2, r = Math.min(CITY.rOut - rad, Math.max(CITY.rIn + rad, r0)), [x, z] = polar(b, r);
      const o = box(x, z, rot, foot[0] + 3, foot[1] + 3);   // +3: room to snap to whole bays
      if (!fits(o, H > 90 ? 8 : 5.5)) continue;
      keep(o);
      const pieces = H > 70 && style < 0.5 ? setbacks(tw, td, H, k1, k2) : podium ? [[foot[0], foot[1], -3, ph], [tw, td, ph, H]] : [[tw, td, -3, H]];
      tower(x, z, rot, kind, pieces, { near: r < 430 || H > 70, band: H > 50 && R() < 0.45, mast: H > 85 && R() < 0.22 ? 8 + R() * 16 : 0 });
      break;
    }
  }

  // the low-rise fabric between the towers: two to nine floors of offices and flats
  for (let tries = 0; tries < 40000 && P.low < 1600; tries++) {
    const b = R() * 360, C = cityAt(b);
    if (C.d < 0.09 || R() > C.d * 1.3) continue;
    const r0 = CITY.rIn + R() * (CITY.rOut - CITY.rIn), H = snapH(6.4 + R() * R() * 24) + 1.0, w = 10 + R() * 20, d = 9 + R() * 13;
    const rot = (C.grid + (R() < 0.85 ? 0 : 90) + (R() - 0.5) * 4) * -DEG, kind = R() < 0.55 ? "resi" : "office";
    for (const k of [1, 0.75]) {
      const tw = Math.max(9, w * k), td = Math.max(9, d * k), rad = Math.hypot(tw + 3, td + 3) / 2;
      const r = Math.min(CITY.rOut - rad, Math.max(CITY.rIn + rad, r0)), [x, z] = polar(b, r), o = box(x, z, rot, tw + 3, td + 3);
      if (!fits(o, 3)) continue;
      keep(o);
      P[kind].push({ x, z, rot, w: snapW(tw), d: snapW(td), y0: -3, y1: H, col: pick(TINTS[kind]) });
      if (R() < 0.5) P.plant.push({ x, z, rot, w: tw * 0.3, d: td * 0.3, y0: H - 0.4, y1: H + 1.6 + R() * 1.4, col: pick([0x8c8c88, 0x9a968e]) });
      P.low++;
      break;
    }
  }
  return P;
}

// ---------- meshes ----------
function instanced(geo, mat, list, place) {
  const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), Sc = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
  list.forEach((o, i) => {
    place(o, V, Sc); Q.setFromAxisAngle(Y, o.rot || 0); M.compose(V, Q, Sc); im.setMatrixAt(i, M);
    im.setColorAt(i, C.setHex(o.col != null ? o.col : 0xffffff).convertSRGBToLinear());
  });
  im.count = list.length;
  im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
  im.frustumCulled = false;   // the base geometry's bounds say nothing about where the instances are
  im.castShadow = false; im.receiveShadow = false;
  return im;
}
const asBox = (o, V, Sc) => { V.set(o.x, (o.y0 + o.y1) / 2, o.z); Sc.set(o.w, o.y1 - o.y0, o.d); };

function mergeColoured(parts) {   // [[geometry, rgbFn(x, y, z)]] -> one non-indexed geometry with vertex colours
  const geos = parts.map(([g, f]) => [g.index ? g.toNonIndexed() : g, f]);
  let n = 0; for (const [g] of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const [g, f] of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const P = g.attributes.position, N = g.attributes.normal;
    for (let i = 0; i < P.count; i++, o++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), c = f(x, y, z);
      pos.set([x, y, z], o * 3); nor.set([N.getX(i), N.getY(i), N.getZ(i)], o * 3); col.set([c.r, c.g, c.b], o * 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3)); geo.computeBoundingSphere();
  return geo;
}

function mastGeometry() {   // the TV tower, about 232 m to the tip
  const concrete = lin(0xcfccc5), dark = lin(0x56606b), white = lin(0xe4e2dc), red = lin(0xb4463c);
  const cyl = (rt, rb, h, seg, y, open) => { const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open); g.translate(0, y + h / 2, 0); return g; };
  return mergeColoured([
    [cyl(5.4, 8.5, 6, 14, -3, true), () => concrete],
    [cyl(2.6, 5.0, 146, 14, 3, true), (x, y) => concrete.clone().multiplyScalar(0.92 + 0.08 * Math.min(1, y / 120))],
    [cyl(10.5, 7.2, 8, 24, 147, false), () => concrete],
    [cyl(10.6, 10.6, 4.5, 24, 155, false), () => dark],
    [cyl(7.5, 10.6, 3.5, 24, 159.5, false), () => concrete],
    [cyl(4.6, 4.6, 6, 16, 163, false), () => dark],
    [cyl(1.8, 2.5, 12, 10, 169, true), () => concrete],
    [cyl(0.45, 1.3, 52, 6, 181, true), (x, y) => (Math.floor((y - 181) / 6.5) % 2 ? red : white)],
  ]);
}

function pavedGround() {   // the paved city floor under the districts, open to grass in the parks between them
  const N = 720, rows = [CITY.rIn - 3, 360, 420, CITY.rOut + 3], R = rng(77);
  const pos = [], col = [], base = lin(0x6b6c6b), dk = lin(0x55585a);
  const C = new THREE.Color();
  for (let j = 0; j < N; j++) {
    const b0 = j / N * 360, b1 = (j + 1) / N * 360;
    if (cityAt((b0 + b1) / 2).d < 0.09) continue;
    for (let i = 0; i < rows.length - 1; i++) {
      const q = [[b0, rows[i]], [b1, rows[i]], [b1, rows[i + 1]], [b0, rows[i + 1]]].map(([b, r]) => polar(b, r));
      for (const k of [0, 1, 3, 1, 2, 3]) {   // counter-clockwise seen from above
        pos.push(q[k][0], 0.22, q[k][1]);
        C.copy(base).lerp(dk, R() * 0.6); col.push(C.r, C.g, C.b);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals(); geo.computeBoundingSphere();
  const m = plainMaterial(0xffffff, 0.95, 0, { vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
  const mesh = new THREE.Mesh(geo, m); mesh.castShadow = false; mesh.receiveShadow = false;
  return mesh;
}

BD.skyline = function skyline(HQ) {
  if (!window.THREE || !HQ || !HQ.scene) return null;
  const st = HQ.cxBackdrop = HQ.cxBackdrop || {};
  if (st.skyline) HQ.scene.remove(st.skyline);
  const P = planCity(), grp = new THREE.Group();
  grp.name = "cx-skyline"; grp.userData.backdrop = "skyline";
  grp.userData.noRealize = true;   // every material here is already linear and marked, and no tower is near enough to shade the camp
  const unit = new THREE.BoxGeometry(1, 1, 1);
  for (const kind of ["glass", "office", "resi"]) grp.add(instanced(unit, facadeMaterial(kind, false), P[kind], asBox));
  const drum = new THREE.CylinderGeometry(0.5, 0.5, 1, 28, 1, false);
  grp.add(instanced(drum, facadeMaterial("glass", true), P.drum, asBox));
  grp.add(instanced(unit, plainMaterial(0xffffff, 0.8, 0.1), P.plant, asBox));
  const crown = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1); crown.rotateY(Math.PI / 4);   // a square pyramid, 1 x 1 at its base
  grp.add(instanced(crown, plainMaterial(0xffffff, 0.32, 0.65), P.crown, asBox));
  const spire = new THREE.CylinderGeometry(0.12, 1, 1, 6, 1, true);
  grp.add(instanced(spire, plainMaterial(0xc9ccd0, 0.3, 0.8), P.spire, (o, V, Sc) => { V.set(o.x, (o.y0 + o.y1) / 2, o.z); Sc.set(o.r, o.y1 - o.y0, o.r); }));
  if (P.masts.length) {
    const g = mastGeometry(), m = plainMaterial(0xffffff, 0.82, 0.05, { vertexColors: true });
    for (const t of P.masts) { const mesh = new THREE.Mesh(g, m); mesh.position.set(t.x, 0, t.z); mesh.castShadow = false; mesh.receiveShadow = false; grp.add(mesh); }
  }
  grp.add(pavedGround());
  HQ.scene.add(grp);
  st.skyline = grp;
  st.skylineStats = { towers: P.towers, lowRise: P.low, pieces: P.glass.length + P.office.length + P.resi.length + P.drum.length, plant: P.plant.length };
  return grp;
};
