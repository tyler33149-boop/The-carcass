/* The 3D city: drawing, walking, camera and taps. What stands where comes from town.js; what a tap means is up to cityui.js. */
(function (root) {
  "use strict";
  const T = root.Town, TAU = Math.PI * 2, LANES = [-3.6, -1.8, 0.01, 1.8, 3.6];
  let G, ren, scene, cam, stage, labels, cb = {}, sun, sky, amb, mat, glow, running = false, raf = 0, lastT = 0, calm = false, nightMode = "clock", dark = 0;
  let items = [], itemMesh = null, itemGlow = null, wheels = [], ghost = null, people = new Map(), towers = {}, spots = [], me, party = [], race = null, tagged = [];
  const pose = { mode: "walk", yaw: 0, pitch: 0.42, dist: 13, x: 0, z: 5.5, sx: 0, sz: 0, zoom: 118 }, keys = {}, stick = { x: 0, y: 0 };
  let path = [], eye = null;
  // phone speed: draw at most 60 frames a second (ProMotion iPhones would otherwise draw 120), and
  // lower the resolution a step when frames run slow, raising it again once they recover
  let lastDraw = 0, slowSum = 0, slowN = 0, goodRuns = 0, dprCap = 2, small = false;

  const load = () => root.THREE ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement("script"); s.src = "three.min.js"; s.onload = ok; s.onerror = () => no(new Error("The 3D city couldn't load. Reload the page to try again.")); document.head.appendChild(s); });

  // ---------------------------------------------------------------- building blocks: many parts become one mesh
  const geo = {}, CALM = 0.5, hue = (c) => { const x = new G.Color(c).convertSRGBToLinear(), g = x.r * 0.21 + x.g * 0.72 + x.b * 0.07; return x.lerp(new G.Color(g, g, g), CALM); }; // colours are given as they look on screen, then every one is greyed by the same amount to keep the city quiet
  function shapes() {
    const g = (k, x) => { geo[k] = x.toNonIndexed ? (x.index ? x.toNonIndexed() : x) : x; };
    g("box", new G.BoxGeometry(1, 1, 1)); g("cyl", new G.CylinderGeometry(0.5, 0.5, 1, 14)); g("hex", new G.CylinderGeometry(0.5, 0.5, 1, 6)); g("cone", new G.ConeGeometry(0.5, 1, 14)); g("pyr", new G.ConeGeometry(0.7071, 1, 4, 1, false, Math.PI / 4));
    g("ball", new G.SphereGeometry(0.5, 12, 9)); g("oct", new G.OctahedronGeometry(0.5)); g("ico", new G.IcosahedronGeometry(0.5, 0)); g("ring", new G.TorusGeometry(0.5, 0.05, 6, 28)); g("disc", new G.CylinderGeometry(0.5, 0.5, 1, 48)); g("dome", new G.SphereGeometry(0.5, 16, 8, 0, TAU, 0, Math.PI / 2));
  }
  // part: [shape, colour, x, y, z, sx, sy, sz, {ry, rx, rz, glow}]. y is the bottom of the part.
  function build(parts, ox = 0, oz = 0, rot = 0, out = { solid: [], glow: [] }) {
    const world = new G.Matrix4().makeRotationY(rot).setPosition(ox, 0, oz), m = new G.Matrix4(), q = new G.Quaternion(), e = new G.Euler();
    for (const [k, color, x, y, z, sx, sy, sz, o = {}] of parts) {
      const low = k === "dome" ? 0 : sy / 2;
      m.compose(new G.Vector3(x, o.mid ? y : y + low, z), q.setFromEuler(e.set(o.rx || 0, o.ry || 0, o.rz || 0)), new G.Vector3(sx, sy, sz)).premultiply(world);
      (o.glow ? out.glow : out.solid).push([geo[k], m.clone(), hue(color)]);
    }
    return out;
  }
  function merge(list) {
    let n = 0; for (const [g] of list) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), v = new G.Vector3(), nm = new G.Matrix3(); let i = 0;
    for (const [g, m, c] of list) {
      const p = g.attributes.position, r = g.attributes.normal; nm.getNormalMatrix(m);
      for (let k = 0; k < p.count; k++, i += 3) {
        v.fromBufferAttribute(p, k).applyMatrix4(m); pos[i] = v.x; pos[i + 1] = v.y; pos[i + 2] = v.z;
        v.fromBufferAttribute(r, k).applyMatrix3(nm).normalize(); nor[i] = v.x; nor[i + 1] = v.y; nor[i + 2] = v.z;
        col[i] = c.r; col[i + 1] = c.g; col[i + 2] = c.b;
      }
    }
    const b = new G.BufferGeometry(); b.setAttribute("position", new G.BufferAttribute(pos, 3)); b.setAttribute("normal", new G.BufferAttribute(nor, 3)); b.setAttribute("color", new G.BufferAttribute(col, 3)); return b;
  }
  const mesh = (list, m, shade = true) => { const x = new G.Mesh(merge(list), m); x.castShadow = shade; x.receiveShadow = shade; return x; };
  const drop = (x) => { if (x) { x.parent && x.parent.remove(x); x.geometry && x.geometry.dispose(); } };

  // ---------------------------------------------------------------- what things look like
  const C = { stone: "#d9d2c3", stone2: "#b9b0a0", brick: "#b5654a", roof: "#7a4034", wood: "#8a6242", dark: "#38424a", steel: "#8b98a1", white: "#f3efe6", gold: "#d9a531", teal: "#178088", leaf: "#4f8f4a", leaf2: "#6ba84f", glass: "#ffdf9a", red: "#c4483b", blue: "#3b6fb0" };
  const windows = (w, d, from, to, gap, color = C.glass) => { const out = []; for (let y = from; y < to; y += gap) out.push(["box", color, 0, y, 0, w + 0.08, gap * 0.45, d * 0.86, { glow: true }], ["box", color, 0, y, 0, w * 0.86, gap * 0.45, d + 0.08, { glow: true }]); return out; };
  const door = (z, w = 1.3, h = 2) => [["box", C.dark, 0, 0, z, w, h, 0.2], ["box", C.glass, 0, h + 0.1, z, w, 0.35, 0.2, { glow: true }]];
  const CIVIC = {
    hall: [["box", C.stone, 0, 0, 0, 7.4, 0.6, 6.2], ["box", C.white, 0, 0.6, -0.4, 6, 3.6, 4.4], ...[-2.5, -1.25, 1.25, 2.5].map((x) => ["cyl", C.white, x, 0.6, 2.3, 0.45, 3.4, 0.45]), ["box", C.stone, 0, 4, 0.2, 6.8, 0.5, 5.4], ["cyl", C.white, 0, 4.5, -0.3, 3, 1.2, 3], ["dome", C.teal, 0, 5.7, -0.3, 3.2, 3.2, 3.2], ["cyl", C.gold, 0, 7.2, -0.3, 0.15, 1.6, 0.15], ["ball", C.gold, 0, 8.7, -0.3, 0.45, 0.45, 0.45], ...door(1.9)],
    school: [["box", C.brick, 0, 0, 0, 6.8, 3.4, 4.4], ["pyr", C.roof, 0, 3.4, 0, 7.4, 1.8, 5], ["box", C.brick, 0, 0, 1.4, 1.9, 6.2, 1.9], ["pyr", C.roof, 0, 6.2, 1.4, 2.3, 1.8, 2.3], ["cyl", C.white, 0, 4.7, 2.36, 1.2, 0.1, 1.2, { rx: Math.PI / 2, mid: true, glow: true }], ["box", C.glass, -2.2, 1.2, 0, 1.2, 1.3, 4.5, { glow: true }], ["box", C.glass, 2.2, 1.2, 0, 1.2, 1.3, 4.5, { glow: true }], ...door(2.4)],
    arena: [...Array.from({ length: 16 }, (_, i) => { const a = i / 16 * TAU; return ["box", i % 2 ? C.stone : C.stone2, Math.sin(a) * 3.7, 0, Math.cos(a) * 3.7, 1.5, 3.2 + (i % 2) * 0.4, 0.9, { ry: a }]; }).filter((p) => p[4] < 3.2), ["disc", "#d8b06a", 0, 0, 0, 6.4, 0.12, 6.4], ...[-1, 1].flatMap((s) => [["cyl", C.steel, s * 2.4, 0, 3.4, 0.16, 5.4, 0.16], ["box", s < 0 ? C.red : C.teal, s * 2.4 + 0.65, 4.4, 3.4, 1.2, 0.8, 0.06]])],
    forge: [["box", C.dark, 0, 0, 0, 6.4, 3, 5], ["box", "#51606a", 0, 3, 0, 6.8, 0.5, 5.4], ["cyl", C.brick, -2, 3, -1.2, 1.2, 4, 1.2], ["cyl", C.brick, 2, 3, -1.2, 0.9, 3, 0.9], ["box", "#ffdf9a", 0, 0.2, 2.45, 2.4, 1.8, 0.2, { glow: true }], ["box", C.steel, 0, 0, 3.6, 0.6, 0.6, 0.6], ["box", C.steel, 0, 0.6, 3.6, 1.2, 0.35, 0.6]],
    trophy: [["disc", C.stone, 0, 0, 0, 7.4, 0.5, 7.4], ...Array.from({ length: 8 }, (_, i) => ["cyl", C.white, Math.sin(i / 8 * TAU + 0.39) * 2.9, 0.5, Math.cos(i / 8 * TAU + 0.39) * 2.9, 0.4, 3, 0.4]), ["disc", C.stone, 0, 3.5, 0, 7, 0.4, 7], ["cone", C.teal, 0, 3.9, 0, 6.6, 1.8, 6.6], ["cyl", C.dark, 0, 0.5, 0, 0.9, 0.9, 0.9], ["cyl", C.gold, 0, 1.4, 0, 0.3, 0.5, 0.3], ["dome", C.gold, 0, 2.7, 0, 1.3, 1.6, 1.3, { rx: Math.PI }]],
    yard: [["box", C.wood, 0, 0, -1, 6, 2.6, 3], ["box", C.red, 0, 2.6, -1, 6.6, 0.4, 3.8], ["cyl", C.gold, -2.8, 0, 2, 0.35, 8.5, 0.35], ["box", C.gold, -0.6, 8.2, 2, 6.4, 0.35, 0.35], ["cyl", C.dark, 1.8, 5.2, 2, 0.06, 3, 0.06], ["box", C.wood, 1.8, 4.6, 2, 1, 0.6, 1], ["box", C.stone2, 1.8, 0, 2.2, 1.8, 0.8, 1.2], ...door(0.55)],
    cards: [["box", "#2f5d50", 0, 0, 0, 5.6, 3.4, 4.6], ["box", C.white, 0, 3.4, 0, 6, 0.35, 5], ["box", C.white, -0.7, 3.8, 0.4, 1.9, 2.7, 0.15, { rz: 0.16 }], ["box", C.white, 0.8, 3.8, 0.7, 1.9, 2.7, 0.15, { rz: -0.16 }], ["oct", C.red, 0.8, 4.6, 0.8, 0.8, 1.1, 0.2, { rz: -0.16 }], ["ball", C.dark, -0.7, 4.7, 0.5, 0.8, 0.9, 0.15], ["box", C.glass, -1.9, 1, 0, 0.9, 1.5, 4.7, { glow: true }], ["box", C.glass, 1.9, 1, 0, 0.9, 1.5, 4.7, { glow: true }], ...door(2.3)],
    factory: [["box", C.steel, 0, 0, 0, 7, 2.6, 5], ...[-2.3, 0, 2.3].map((x) => ["pyr", "#5f6d78", x, 2.6, 0, 2.2, 1.3, 4.8]), ["cyl", C.stone, 2.8, 2.6, -1.6, 0.8, 5, 0.8], ["cyl", C.red, 2.8, 7, -1.6, 0.86, 0.5, 0.86], ["box", C.glass, 0, 1.1, 0, 5.6, 0.7, 5.1, { glow: true }], ...door(2.5, 1.8)],
  };
  const LOOK = { BTCUSD: ["#a08468", 0], ETHUSD: ["#6b78b8", 1], SOLUSD: ["#4a9c8b", 2], XRPUSD: ["#607d92", 3], XAUUSD: ["#bba468", 4], EURUSD: ["#3f66a3", 5], USOIL: ["#4b4f55", 6], NAS100: ["#5f94ad", 7] };
  function tower(symbol, floors) {
    const [color, kind] = LOOK[symbol] || [C.steel, 0], h = floors * 1.5, top = 0.6 + h, base = [["box", C.stone, 0, 0, 0, 8.4, 0.6, 8.4], ...door(4.2, 1.8, 2.2)];
    const w = kind === 7 ? 5 : 5.8, body = kind === 0 || kind === 3 ? [["cyl", color, 0, 0.6, 0, 6.4, h, 6.4]] : [["box", color, 0, 0.6, 0, w, h, w]];
    const lit = kind === 0 || kind === 3 ? Array.from({ length: floors - 1 }, (_, i) => ["cyl", C.glass, 0, 2.6 + i * 1.5, 0, 6.5, 0.65, 6.5, { glow: true }]) : windows(w, w, 2.6, top - 0.8, 1.5);
    const hat = [
      [["cyl", C.gold, 0, top + 1.9, 0, 3.4, 0.5, 3.4, { rx: Math.PI / 2, mid: true }], ["box", C.white, 0, top + 1.1, 0.3, 0.4, 1.7, 0.1], ["box", C.white, 0.35, top + 1.1, 0.3, 0.8, 0.25, 0.1], ["box", C.white, 0.35, top + 1.8, 0.3, 0.8, 0.25, 0.1], ["box", C.white, 0.35, top + 2.5, 0.3, 0.8, 0.25, 0.1], ["box", C.white, 0.75, top + 1.25, 0.3, 0.25, 0.6, 0.1], ["box", C.white, 0.7, top + 2, 0.3, 0.25, 0.55, 0.1], ["box", C.white, 0.15, top + 0.85, 0.3, 0.15, 2.2, 0.1]],
      [["oct", "#c9d1f2", 0, top + 0.1, 0, 2.6, 4.2, 2.6]],
      [-1, 0, 1].map((i) => ["box", i ? "#8be0c4" : "#b69cf0", i * 0.3, top + 0.4 + (i + 1) * 1, 0, 3.4, 0.55, 1, { rz: 0.12 }]),
      [["ring", C.white, 0, top + 0.5, 0, 4, 4, 4], ["ball", C.white, 0, top + 1.7, 0, 1.3, 1.3, 1.3]],
      [["box", C.gold, -1.1, top, 0, 1.9, 0.8, 3], ["box", C.gold, 1.1, top, 0, 1.9, 0.8, 3], ["box", "#efc75a", 0, top + 0.8, 0, 1.9, 0.8, 3]],
      [["pyr", C.stone, 0, top, 0, 6.4, 1.8, 6.4], ["cyl", C.steel, 0, top + 1.6, 0, 0.12, 3, 0.12], ["box", "#2c55a0", 0.9, top + 3.4, 0, 1.7, 1.1, 0.06]],
      [["pyr", C.dark, 0, top, 0, 3, 5, 3], ["cyl", "#1f2326", 1.9, top, 1.6, 1.4, 1.6, 1.4], ["ball", "#1f2326", 0, top + 4.7, 0, 0.7, 0.7, 0.7]],
      [["box", C.white, 0, top, 0, 3, 1.4, 3], ["cyl", C.steel, 0, top + 1.4, 0, 0.18, 4.5, 0.18], ["ball", C.red, 0, top + 5.8, 0, 0.4, 0.4, 0.4]],
    ][kind];
    return { parts: base.concat(body, lit, hat), top: top + 5.4 };
  }
  const OWN = {
    path: [["box", "#cbbf9f", 0, 0.02, 0, 1.96, 0.08, 1.96]],
    flowers: [["box", "#6b4a35", 0, 0, 0, 1.6, 0.2, 1.6], ...[[-0.5, -0.4, "#e06a8a"], [0.4, -0.5, "#f2c14e"], [0, 0.1, "#f3efe6"], [-0.45, 0.5, "#b07ad8"], [0.5, 0.45, "#e06a8a"]].map(([x, z, c]) => ["ball", c, x, 0.3, z, 0.4, 0.4, 0.4]), ["box", C.leaf, 0, 0.2, 0, 1.4, 0.14, 1.4]],
    tree: [["cyl", C.wood, 0, 0, 0, 0.3, 1.3, 0.3], ["ico", C.leaf, 0, 0.9, 0, 1.9, 2.1, 1.9], ["ico", C.leaf2, 0.2, 2.1, 0.1, 1.3, 1.4, 1.3]],
    lamp: [["cyl", C.dark, 0, 0, 0, 0.14, 2.9, 0.14], ["ball", C.glass, 0, 2.8, 0, 0.55, 0.55, 0.55, { glow: true }]],
    bench: [["box", C.wood, 0, 0.45, 0, 1.7, 0.12, 0.6], ["box", C.wood, 0, 0.6, -0.28, 1.7, 0.55, 0.1], ["box", C.dark, -0.7, 0, 0, 0.12, 0.45, 0.5], ["box", C.dark, 0.7, 0, 0, 0.12, 0.45, 0.5]],
    pond: [["disc", C.stone2, 0, 0, 0, 5.7, 0.3, 5.7], ["disc", "#4fa3b8", 0, 0.05, 0, 5, 0.3, 5], ["disc", C.leaf2, 1, 0.33, 0.8, 0.8, 0.04, 0.8], ["disc", C.leaf2, -0.9, 0.33, 1.2, 0.6, 0.04, 0.6]],
    house: [["box", "#e6cfa8", 0, 0, 0, 4, 2.4, 3.6], ["pyr", C.roof, 0, 2.4, 0, 5, 1.9, 4.6], ["box", C.brick, 1.2, 2.8, -0.8, 0.5, 1.7, 0.5], ["box", C.glass, -1.2, 0.9, 1.75, 0.8, 0.8, 0.2, { glow: true }], ["box", C.glass, 1.2, 0.9, 1.75, 0.8, 0.8, 0.2, { glow: true }], ["box", C.teal, 0, 0, 1.8, 0.8, 1.6, 0.15]],
    cafe: [["box", "#f0dcc0", 0, 0, -0.6, 4.6, 2.6, 3], ["box", C.dark, 0, 2.6, -0.6, 4.9, 0.3, 3.3], ...[-1.8, -0.6, 0.6, 1.8].map((x, i) => ["box", i % 2 ? C.white : C.red, x, 2.1, 1.4, 1.2, 0.12, 1.5, { rx: 0.35 }]), ["box", C.glass, 0, 0.6, 0.95, 3.4, 1.3, 0.1, { glow: true }], ["cyl", C.white, -1.4, 0, 2, 0.9, 0.7, 0.9], ["cyl", C.white, 1.4, 0, 2, 0.9, 0.7, 0.9]],
    bull: [["box", C.stone2, 0, 0, 0, 3.4, 0.8, 2], ["box", C.gold, -0.1, 1.5, 0, 2, 1.1, 0.95], ["box", C.gold, 1.1, 1.8, 0, 0.8, 0.8, 0.7, { rz: -0.3 }], ["cone", C.white, 1.3, 2.5, 0.42, 0.2, 0.6, 0.2, { rx: 0.5 }], ["cone", C.white, 1.3, 2.5, -0.42, 0.2, 0.6, 0.2, { rx: -0.5 }], ...[[-0.8, 0.3], [-0.8, -0.3], [0.6, 0.3], [0.6, -0.3]].map(([x, z]) => ["box", C.gold, x, 0.8, z, 0.28, 0.8, 0.28]), ["cyl", C.gold, -1.3, 2, 0, 0.12, 0.9, 0.12, { rz: 0.7 }]],
    mill: [["hex", C.white, 0, 0, 0, 3, 5.2, 3], ["cone", C.roof, 0, 5.2, 0, 3.4, 1.8, 3.4], ["box", C.dark, 0, 0, 1.4, 0.9, 1.7, 0.2], ["box", C.glass, 0, 3, 1.3, 0.7, 0.7, 0.2, { glow: true }]],
    tower: [["box", "#7c93a3", 0, 0, 0, 4.4, 11, 4.4], ...windows(4.4, 4.4, 1.2, 10, 1.4), ["box", C.dark, 0, 11, 0, 3, 0.9, 3], ["cyl", C.steel, 0, 11.9, 0, 0.12, 2, 0.12]],
    wheel: [["box", C.stone2, 0, 0, 0, 7, 0.4, 3], ...[-1, 1].flatMap((s) => [["cyl", C.steel, -1.4, 0, s, 0.25, 6.2, 0.25, { rz: -0.24 }], ["cyl", C.steel, 1.4, 0, s, 0.25, 6.2, 0.25, { rz: 0.24 }]])],
  };
  const SPIN = { mill: { y: 4.6, z: 1.75, v: 0.8, parts: [0, 1, 2, 3].map((i) => ["box", C.wood, Math.sin(i * Math.PI / 2) * 1.6, Math.cos(i * Math.PI / 2) * 1.6, 0, 0.6, 3, 0.08, { rz: -i * Math.PI / 2, mid: true }]) },
    wheel: { y: 6, z: 0, v: 0.18, parts: [["ring", C.red, 0, 0, -0.5, 9.4, 9.4, 4, { mid: true }], ["ring", C.red, 0, 0, 0.5, 9.4, 9.4, 4, { mid: true }], ...[0, 1, 2, 3].map((i) => ["box", C.white, 0, 0, 0, 0.12, 9.3, 0.12, { rz: i * Math.PI / 4, mid: true }]), ...Array.from({ length: 8 }, (_, i) => ["ball", [C.gold, C.teal, C.blue, C.red][i % 4], Math.sin(i / 8 * TAU) * 4.7, Math.cos(i / 8 * TAU) * 4.7, 0, 1.1, 1.1, 1.1, { mid: true }])] } };

  function ground() {
    const out = [], P = (...p) => out.push(p), paint = (r0, r1, color, y) => { const g = new G.RingGeometry(r0, r1, 96, 1).rotateX(-Math.PI / 2).toNonIndexed(), m = new G.Mesh(g, new G.MeshLambertMaterial({ color: hue(color) })); m.position.y = y; m.receiveShadow = true; scene.add(m); };
    const sea = new G.Mesh(new G.CircleGeometry(600, 48).rotateX(-Math.PI / 2), new G.MeshLambertMaterial({ color: hue("#6f8f9c") })); sea.position.y = -3; scene.add(sea);
    P("disc", "#c4b9a4", 0, -4, 0, T.R.edge * 2 + 7, 3.7, T.R.edge * 2 + 7); P("disc", "#94a488", 0, -3, 0, T.R.edge * 2, 3, T.R.edge * 2);
    for (let i = 0; i < 8; i++) { const [x, z] = T.at(i * 45 + 22.5, (T.R.plaza + T.R.outer) / 2); P("box", "#b9b2a4", x, -0.94, z, 3, 1, T.R.outer - T.R.plaza + 1, { ry: -(i * 45 + 22.5) * Math.PI / 180 }); }
    for (const p of T.PLACES) { const a = Math.atan2(p.door[0] - p.x, p.door[1] - p.z), edge = p.type === "civic" ? 23.4 : 26.6, mid = (Math.hypot(...p.door) - (p.type === "civic" ? 1.5 : -1.5) + edge) / 2, [x, z] = T.at(p.deg, mid); P("box", "#cfc7b6", x, -0.95, z, 2.2, 1, 4.2, { ry: a }); }
    // plaza fountain
    P("disc", C.stone, 0, 0, 0, 6, 0.7, 6); P("disc", "#5cb4c8", 0, 0.1, 0, 5.3, 0.68, 5.3); P("cyl", C.stone, 0, 0.7, 0, 0.8, 2, 0.8); P("disc", C.stone, 0, 2.6, 0, 2.4, 0.3, 2.4); P("ball", "#bfe6ef", 0, 2.8, 0, 1, 1.1, 1);
    for (let i = 0; i < 8; i++) { const [x, z] = T.at(i * 45, 7.4); for (const p of OWN.bench) P(p[0], p[1], ...spinXZ(p, -i * Math.PI / 4 + Math.PI, x, z)); }
    const rnd = (() => { let s = 7; return () => (s = s * 16807 % 2147483647) / 2147483647; })(), trees = [];
    for (let i = 0; i < 16; i++) { const [x, z] = T.at(i * 22.5 + 11.25, 21); P(...at3(OWN.lamp[0], x, z)); P(...at3(OWN.lamp[1], x, z)); }
    for (let i = 0; i < 46; i++) { const [x, z] = T.at(rnd() * 360, T.R.edge + 1.2 + rnd() * 1.4), s = 0.8 + rnd() * 0.7; trees.push([x, z, s]); }
    for (const [x, z, s] of trees) P("cone", rnd() > 0.5 ? C.leaf : "#3f7d46", x, -0.4, z, 1.8 * s, 3.6 * s, 1.8 * s);
    const b = build(out); scene.add(mesh(b.solid, mat)); scene.add(mesh(b.glow, glow, false));
    paint(0, T.R.plaza, "#d6cbb2", 0.03); paint(T.R.inner - T.ROAD0, T.R.inner + T.ROAD0, "#7d8287", 0.07); paint(T.R.outer - T.ROAD0, T.R.outer + T.ROAD0, "#7d8287", 0.07);
  }
  T.ROAD0 = 2;
  const at3 = (p, x, z) => [p[0], p[1], p[2] + x, p[3], p[4] + z, p[5], p[6], p[7], p[8]];
  const spinXZ = (p, a, x, z) => [p[2] * Math.cos(a) + p[4] * Math.sin(a) + x, p[3], -p[2] * Math.sin(a) + p[4] * Math.cos(a) + z, p[5], p[6], p[7], Object.assign({}, p[8], { ry: a })];

  // ---------------------------------------------------------------- people
  let legGeo, arrowGeo;
  function body(kind, color, hat) {
    const skin = ["#e8b98f", "#b97d55", "#8a5a3c", "#f0cba8"][Math.floor(Math.random() * 4)];
    const p = kind === "bot"
      ? [["box", color, 0, 0.75, 0, 0.8, 0.85, 0.55], ["box", "#dfe6ea", 0, 1.68, 0, 0.75, 0.6, 0.6], ["box", "#16242b", 0, 1.83, 0.3, 0.6, 0.28, 0.04], ["cyl", C.steel, 0, 2.28, 0, 0.06, 0.35, 0.06], ["ball", color, 0, 2.58, 0, 0.18, 0.18, 0.18], ["box", C.steel, -0.52, 0.85, 0, 0.18, 0.7, 0.22], ["box", C.steel, 0.52, 0.85, 0, 0.18, 0.7, 0.22], ["ball", "#7fe3ea", -0.15, 1.9, 0.33, 0.12, 0.12, 0.06], ["ball", "#7fe3ea", 0.15, 1.9, 0.33, 0.12, 0.12, 0.06]]
      : [["cyl", color, 0, 0.7, 0, 0.72, 0.95, 0.5], ["ball", skin, 0, 1.6, 0, 0.56, 0.6, 0.56], ["dome", kind === "you" ? "#4a3324" : "#2f2a28", 0, 1.9, -0.03, 0.62, 0.66, 0.64], ["cyl", color, -0.45, 0.85, 0, 0.18, 0.75, 0.2], ["cyl", color, 0.45, 0.85, 0, 0.18, 0.75, 0.2]];
    if (hat === "chief") p.push(["cyl", C.gold, 0, 2.2, 0, 0.55, 0.22, 0.55], ...[0, 1, 2, 3, 4].map((i) => ["cone", C.gold, Math.sin(i / 5 * TAU) * 0.22, 2.4, Math.cos(i / 5 * TAU) * 0.22, 0.14, 0.26, 0.14]));
    if (hat === "bench") p.push(["box", C.blue, 0, 0.95, 0.27, 0.45, 0.35, 0.12]);
    if (kind === "you") p.push(["box", "#8a3d1c", 0, 0.9, -0.34, 0.5, 0.6, 0.25]);
    return merge(build(p).solid);
  }
  function person(o) {
    const g = new G.Group(), b = new G.Mesh(body(o.kind, o.color, o.hat), mat), legs = [-0.18, 0.18].map((x) => { const l = new G.Mesh(legGeo, mat); l.position.set(x, 0.78, 0); return l; });
    const shade = new G.Mesh(new G.CircleGeometry(0.55, 14).rotateX(-Math.PI / 2), new G.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.22, depthWrite: false })); shade.position.y = 0.12;
    g.add(b, ...legs, shade); g.scale.setScalar(1.05); scene.add(g);
    return { g, b, legs, x: 0, z: 0, yaw: 0, path: [], wait: Math.random() * 6, phase: Math.random() * 6, jump: 0, sad: 0 };
  }
  const home = (o) => {
    const jit = (r) => (Math.random() - 0.5) * r;
    if (o.post === "plaza") { const [x, z] = T.at(Math.random() * 360, 4.6 + Math.random() * 3); return [x, z]; }
    const p = T.place(o.post) || T.place("hall"); return [p.door[0] + jit(1.6), p.door[1] + jit(1.6)];
  };
  function setPeople(list) {
    const seen = new Set();
    for (const o of list) {
      seen.add(o.id); let p = people.get(o.id);
      if (!p) { p = person(o); [p.x, p.z] = home(o); p.yaw = Math.random() * TAU; people.set(o.id, p); }
      else if (p.o.hat !== o.hat || p.o.color !== o.color) { p.b.geometry.dispose(); p.b.geometry = body(o.kind, o.color, o.hat); }
      if (p.o && p.o.post !== o.post && !p.lane) p.path = T.route([p.x, p.z], home(o));
      p.o = o;
    }
    for (const [id, p] of people) if (!seen.has(id)) { scene.remove(p.g); p.b.geometry.dispose(); people.delete(id); }
  }
  function walkPeople(dt, t) {
    for (const p of people.values()) {
      if (p.lane) continue;
      let moving = false;
      if (p.path.length && !p.sad) { const [tx, tz] = p.path[0], dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz), v = 2.2 * dt; if (d < v + 0.05) { p.path.shift(); if (!p.path.length) p.wait = 6 + Math.random() * 16; } else { p.x += dx / d * v; p.z += dz / d * v; p.yaw = turn(p.yaw, Math.atan2(dx, dz), dt * 8); } moving = true; }
      else if ((p.wait -= dt) < 0 && !calm) {
        const o = p.o, r = Math.random(), away = o.post === "plaza" ? 0.12 : 0.55;
        const to = r < away ? T.PLACES[Math.floor(Math.random() * T.PLACES.length)].door.map((v) => v + (Math.random() - 0.5) * 1.4) : home(o);
        p.path = o.post === "plaza" && r >= away && Math.hypot(p.x, p.z) < 9 ? around(p, to) : T.route([p.x, p.z], to);
      }
      const near = me && Math.hypot(me.x - p.x, me.z - p.z) < 3.2 && pose.mode === "walk";
      if (near && !moving) p.yaw = turn(p.yaw, Math.atan2(me.x - p.x, me.z - p.z), dt * 5);
      stand(p, moving, dt, t);
    }
  }
  const around = (p, to) => { const a = Math.atan2(p.x, -p.z), b = Math.atan2(to[0], -to[1]); let d = ((b - a + Math.PI * 3) % TAU) - Math.PI; const n = Math.ceil(Math.abs(d) / 0.5), out = []; for (let i = 1; i < n; i++) out.push(T.at((a + d * i / n) * 180 / Math.PI, 5.5)); return out.concat([to]); };
  const turn = (a, b, k) => { const d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a + d * Math.min(1, k); };
  function stand(p, moving, dt, t) {
    p.phase += dt * (moving ? 9 : 1.6); const s = moving ? Math.sin(p.phase) * 0.6 : 0; p.legs[0].rotation.x = s; p.legs[1].rotation.x = -s;
    if (p.jump > 0) p.jump -= dt; if (p.sad > 0) p.sad = Math.max(0, p.sad - dt);
    p.g.position.set(p.x, p.jump > 0 ? Math.abs(Math.sin(p.jump * 7)) * 0.9 : moving ? Math.abs(s) * 0.07 : 0, p.z); p.g.rotation.set(p.sad ? 0.28 : 0, p.yaw, 0);
  }

  // ---------------------------------------------------------------- the player's own buildings
  function setItems(list) {
    items = list; drop(itemMesh); drop(itemGlow); for (const w of wheels) drop(w.m); wheels = []; itemMesh = itemGlow = null;
    const out = { solid: [], glow: [] };
    for (const it of items) { const a = -it.r * Math.PI / 2; build(OWN[it.k], it.x, it.z, a, out); const s = SPIN[it.k]; if (s) { const m = mesh(build(s.parts).solid, mat); m.position.set(it.x + Math.sin(a) * s.z, s.y, it.z + Math.cos(a) * s.z); m.rotation.y = a; scene.add(m); wheels.push({ m, v: s.v }); } }
    if (out.solid.length) scene.add(itemMesh = mesh(out.solid, mat)); if (out.glow.length) scene.add(itemGlow = mesh(out.glow, glow, false));
    ren.shadowMap.needsUpdate = true;
  }
  function setGhost(it, ok) {
    if (ghost) { ghost.traverse((x) => x.geometry && x.geometry.dispose()); scene.remove(ghost); ghost = null; }
    if (!it) return;
    ghost = new G.Group(); const all = build(OWN[it.k]), f = T.foot({ k: it.k, r: 0 }), m = new G.Mesh(merge(all.solid.concat(all.glow, SPIN[it.k] ? build(SPIN[it.k].parts.map((p) => [p[0], p[1], p[2], p[3] + SPIN[it.k].y, p[4] + SPIN[it.k].z, ...p.slice(5)])).solid : [])), new G.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.8 }));
    const pad = new G.Mesh(new G.PlaneGeometry(f.w, f.d).rotateX(-Math.PI / 2), new G.MeshBasicMaterial({ color: hue(ok ? "#2fbf71" : "#e0483b"), transparent: true, opacity: 0.6, depthWrite: false })); pad.position.y = 0.16;
    ghost.add(m, pad); ghost.position.set(it.x, 0.05, it.z); ghost.rotation.y = -it.r * Math.PI / 2; scene.add(ghost);
  }

  // ---------------------------------------------------------------- markets: taller the more you play them, lit by today's move
  function setMarkets(list) {
    for (const m of list) {
      const p = T.place(m.id); let w = towers[m.id];
      if (!w || w.floors !== m.floors) {
        if (w) { drop(w.solid); drop(w.lit); }
        const t = tower(m.id, m.floors), b = build(t.parts, p.x, p.z, p.face), own = w ? w.mat : new G.MeshLambertMaterial({ vertexColors: true, emissive: hue("#ffcf70"), emissiveIntensity: 0.2 });
        w = towers[m.id] = { floors: m.floors, top: t.top, mat: own, solid: mesh(b.solid, mat), lit: mesh(b.glow, own, false), arrow: w && w.arrow }; scene.add(w.solid, w.lit);
        if (!w.arrow) { w.arrow = new G.Mesh(arrowGeo, new G.MeshLambertMaterial({ emissiveIntensity: 0.4 })); scene.add(w.arrow); }
        ren.shadowMap.needsUpdate = true;
      }
      const known = Number.isFinite(m.day), col = !known || Math.abs(m.day) < 0.05 ? "#9aa3a8" : m.day > 0 ? "#2fbf71" : "#e0483b"; w.day = known ? m.day : 0; w.open = m.open;
      w.arrow.material.color.copy(hue(col)); w.arrow.material.emissive.copy(hue(col)); w.arrow.position.set(p.x, w.top + 1, p.z); w.arrow.rotation.z = known && m.day < 0 ? Math.PI : 0; w.arrow.visible = known;
    }
    light();
  }

  // ---------------------------------------------------------------- light
  function light() {
    if (!ren) return;
    const now = new Date(), h = nightMode === "day" ? 12 : nightMode === "night" ? 23 : now.getHours() + now.getMinutes() / 60, up = Math.sin((h - 6.5) / 12 * Math.PI); // up from 6:30 to 18:30
    dark = Math.max(0, Math.min(1, 0.35 - up * 1.6)); const dusk = Math.max(0, 1 - Math.abs(up) * 3), mix = (a, b, k) => hue(a).lerp(hue(b), k);
    const air = mix("#c9d8df", "#23262e", dark).lerp(hue("#d8b8a8"), dusk * 0.35 * (1 - dark * 0.5)); scene.background = air; scene.fog.color.copy(air);
    sky.intensity = 0.62 - dark * 0.24; sky.color.copy(mix("#eaf6ff", "#8fa4dc", dark)); sky.groundColor.copy(mix("#9c9378", "#2c3350", dark));
    sun.intensity = 0.75 - dark * 0.47; sun.color.copy(mix("#fff1d6", "#9db4ff", dark).lerp(hue("#f0cdb4"), dusk * 0.4));
    const a = dark > 0.5 ? 0.9 : (h - 12) / 12 * Math.PI; sun.position.set(-Math.sin(a) * 90, 45 + Math.max(0, up) * 65, 50);
    glow.emissiveIntensity = 0.12 + dark * 0.85;
    for (const w of Object.values(towers)) w.mat.emissiveIntensity = Math.max(0.04, Math.min(1, (0.12 + dark * 0.55) * (w.open === false ? 0.2 : w.day > 0 ? 1.5 : w.day < 0 ? 0.5 : 0.9)));
    ren.shadowMap.needsUpdate = true;
  }

  // ---------------------------------------------------------------- celebration
  function burst(x, z, good) {
    if (calm) return;
    const n = 50, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), vel = []; const cs = good ? ["#2fbf71", "#f2c14e", "#7fe3ea", "#e06a8a"] : ["#7d8790", "#59636b"];
    for (let i = 0; i < n; i++) { pos.set([x, 2, z], i * 3); const c = hue(cs[i % cs.length]); col.set([c.r, c.g, c.b], i * 3); const a = Math.random() * TAU, s = 1 + Math.random() * 3; vel.push([Math.sin(a) * s, 4 + Math.random() * 6, Math.cos(a) * s]); }
    const g = new G.BufferGeometry(); g.setAttribute("position", new G.BufferAttribute(pos, 3)); g.setAttribute("color", new G.BufferAttribute(col, 3));
    const m = new G.Points(g, new G.PointsMaterial({ size: 0.35, vertexColors: true, transparent: true })); m.frustumCulled = false; scene.add(m); party.push({ m, vel, t: 2 });
  }
  function cheer(id, good) { const p = people.get(id); if (!p) return; if (good) p.jump = 3; else p.sad = 6; burst(p.x, p.z, good); }

  // ---------------------------------------------------------------- races round the outer ring. A losing balance runs backwards.
  function startRace(r, onTick, onEnd) {
    stopRace(); path = [];
    const peak = Math.max(20, ...r.runners.flatMap((x) => x.path.map(Math.abs)));
    race = { r, t: 0, onTick, onEnd, back: { mode: pose.mode, zoom: pose.zoom }, deg: (v) => 25 + v / peak * 95 };
    r.runners.forEach((x, i) => { const p = people.get(x.id); if (p) { p.lane = LANES[i % 5]; p.sad = 0; p.g.scale.setScalar(2.4); } });
    pose.mode = "race";
  }
  function stopRace() { if (!race) return; pose.mode = race.back.mode; for (const x of race.r.runners) { const p = people.get(x.id); if (p) { p.lane = 0; p.was = undefined; p.g.scale.setScalar(1.05); p.path = T.route([p.x, p.z], home(p.o)); } } race = null; }
  function runRace(dt, t) {
    const n = race.r.runners[0].path.length - 1, dur = calm ? 1 : 14; race.t = Math.min(dur, race.t + dt); const at = race.t / dur * n, i = Math.min(n - 1, Math.floor(at)), k = at - i, now = {};
    for (const x of race.r.runners) { const p = people.get(x.id); if (!p) continue; const v = x.path[i] + (x.path[i + 1] - x.path[i]) * k; now[x.id] = v; const d = race.deg(v), [px, pz] = T.at(d, T.R.outer + p.lane), fwd = d >= (p.was === undefined ? d : p.was) - 1e-3; p.was = d; p.x = px; p.z = pz; p.yaw = Math.PI - d * Math.PI / 180 - Math.PI / 2 + (fwd ? 0 : Math.PI); stand(p, race.t < dur, dt, t); }
    const v = Object.values(now).map(race.deg); race.span = v.length ? [Math.min(...v), Math.max(...v)] : [25, 25];
    race.onTick(now, race.t / dur);
    if (race.t >= dur && !race.done) { race.done = true; if (race.r.winner) cheer(race.r.winner, true); race.onEnd(); }
  }

  // ---------------------------------------------------------------- camera, walking, taps
  function walkMe(dt, t) {
    let x = stick.x + (keys.d ? 1 : 0) - (keys.a ? 1 : 0), y = stick.y + (keys.s ? 1 : 0) - (keys.w ? 1 : 0); const l = Math.hypot(x, y); let moving = false;
    if (l > 0.12) {
      path = []; const v = Math.min(1, l) * 7.5 * dt; x /= l; y /= l; const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw), dx = x * c + y * s, dz = -x * s + y * c;
      [me.x, me.z] = T.step(items, me.x + dx * v, me.z + dz * v); me.yaw = turn(me.yaw, Math.atan2(dx, dz), dt * 12); moving = true;
    } else if (path.length) {
      const [tx, tz] = path[0], dx = tx - me.x, dz = tz - me.z, d = Math.hypot(dx, dz), v = 9 * dt;
      if (d < v + 0.1) { path.shift(); if (!path.length && path.then) { const f = path.then; path.then = null; f(); } } else { const [nx, nz] = T.step(items, me.x + dx / d * v, me.z + dz / d * v); if (Math.hypot(nx - me.x, nz - me.z) < v * 0.15 && ++path.stuck > 30) path = []; me.x = nx; me.z = nz; me.yaw = turn(me.yaw, Math.atan2(dx, dz), dt * 10); }
      if (path.length) pose.yaw = turn(pose.yaw, me.yaw + Math.PI, dt * 1.6);
      moving = true;
    }
    stand(me, moving, dt, t);
  }
  const heightAt = (x, z) => { for (const p of T.PLACES) if (T.gap([x, z], [p.x, p.z]) < p.r) return p.type === "market" ? (towers[p.id] || { top: 10 }).top : 6; for (const o of items) { const h = { tower: 12, house: 4, cafe: 3, mill: 7, wheel: 9 }[o.k]; if (h && T.gap([x, z], [o.x, o.z]) < 2.4) return h; } return 0; };
  function aim(dt) {
    let to, look; const sky2 = pose.mode === "sky";
    if (pose.mode === "race") { // far enough back to hold the whole pack, looking low so it sits above the results
      const [lo, hi] = (race && race.span) || [25, 25], c = (lo + hi) / 2, half = Math.min(90, (hi - lo) / 2) * Math.PI / 180, tan = Math.tan(cam.fov * Math.PI / 360) * Math.min(1, cam.aspect), D = Math.max(30, (Math.sin(half) * T.R.outer + 7) / tan), mid = T.R.outer * (1 + Math.cos(half)) / 2, a = T.at(c, mid + D * 0.72), b = T.at(c, mid + D * 0.16); to = new G.Vector3(a[0], D * 0.62, a[1]); look = new G.Vector3(b[0], 0, b[1]); }
    else {
      const p = sky2 ? Math.max(0.35, pose.pitch + 0.3) : pose.pitch; let d = sky2 ? pose.zoom : pose.dist; const cx = sky2 ? pose.sx : me.x, cz = sky2 ? pose.sz : me.z, cy = sky2 ? 2 : 2.1;
      const vx = Math.sin(pose.yaw) * Math.cos(p), vy = Math.sin(p), vz = Math.cos(pose.yaw) * Math.cos(p);
      if (!sky2) for (let k = 1.5; k < d; k += 0.5) if (heightAt(cx + vx * k, cz + vz * k) > cy + vy * k) { d = Math.max(2.5, k - 0.8); break; }
      to = new G.Vector3(cx + vx * d, cy + vy * d, cz + vz * d); look = new G.Vector3(cx, cy, cz);
    }
    if (!eye) eye = { p: to.clone(), l: look.clone() }; const k = calm ? 1 : 1 - Math.exp(-dt * (pose.mode === "walk" ? 9 : 5)); eye.p.lerp(to, k); eye.l.lerp(look, k); cam.position.copy(eye.p); cam.lookAt(eye.l);
  }
  function groundAt(cx, cy) {
    const b = ren.domElement.getBoundingClientRect(), ray = new G.Raycaster(); ray.setFromCamera(new G.Vector2((cx - b.left) / b.width * 2 - 1, 1 - (cy - b.top) / b.height * 2), cam);
    const hit = ray.ray.intersectPlane(new G.Plane(new G.Vector3(0, 1, 0), 0), new G.Vector3()); return { ray: ray.ray, x: hit ? hit.x : null, z: hit ? hit.z : null, dist: hit ? hit.distanceTo(ray.ray.origin) : 1e9 };
  }
  function tapAt(cx, cy, placing) {
    const g = groundAt(cx, cy); if (placing) return g.x === null ? null : { type: "ground", x: g.x, z: g.z };
    let best = null; const v = new G.Vector3(), try1 = (min, max, hit) => { const p = g.ray.intersectBox(new G.Box3(min, max), v); if (p) { const d = p.distanceTo(g.ray.origin); if (!best || d < best.d) best = Object.assign({ d }, hit); } };
    const V = (x, y, z) => new G.Vector3(x, y, z), fat = pose.mode === "walk" ? 0.75 : 1.5;
    for (const [id, p] of people) try1(V(p.x - fat, 0, p.z - fat), V(p.x + fat, 2.4 + fat, p.z + fat), { type: "person", id });
    for (const p of T.PLACES) { const r = p.r * 0.75, h = p.type === "market" ? (towers[p.id] || { top: 10 }).top : 6; try1(V(p.x - r, 0, p.z - r), V(p.x + r, h, p.z + r), { type: "place", id: p.id }); }
    for (const o of items) { const f = T.foot(o), h = { path: 0.2, flowers: 0.6, bench: 1.2, pond: 0.5, tower: 12, wheel: 10, mill: 7, house: 4 }[o.k] || 3; try1(V(o.x - f.w / 2, 0, o.z - f.d / 2), V(o.x + f.w / 2, h, o.z + f.d / 2), { type: "item", item: o }); }
    if (best) return best;
    return g.x === null || Math.hypot(g.x, g.z) > T.R.edge ? null : { type: "ground", x: g.x, z: g.z };
  }
  function goTo(x, z, then) {
    if (pose.mode !== "walk") setMode("walk");
    const d = Math.hypot(x - me.x, z - me.z); path = d < 9 ? [[x, z]] : T.route([me.x, me.z], [x, z]); path.stuck = 0; path.then = then || null;
    if (calm) { [me.x, me.z] = T.step(items, x, z); path = []; if (then) then(); }
  }
  function setMode(m) { if (race) stopRace(); pose.mode = m; if (m === "sky") { pose.sx = me.x * 0.3; pose.sz = me.z * 0.3; } path = []; }

  function pointers(el) {
    const down = new Map(); let moved = 0, pinch = 0;
    el.addEventListener("pointerdown", (e) => { down.set(e.pointerId, [e.clientX, e.clientY]); if (down.size === 1) moved = 0; else { moved = 99; pinch = 0; } try { el.setPointerCapture(e.pointerId); } catch (x) { /* fine */ } });
    el.addEventListener("pointermove", (e) => {
      const p = down.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
      if (down.size === 1) { if (moved > 8) { pose.yaw -= dx * 0.006; pose.pitch = Math.max(0.12, Math.min(1.2, pose.pitch + dy * 0.005)); } return; }
      const [a, b] = [...down.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(pinch / d); pinch = d;
      if (pose.mode === "sky") { const s = pose.zoom * 0.0011, c = Math.cos(pose.yaw), n = Math.sin(pose.yaw); pose.sx -= (dx * c + dy * n) * s; pose.sz -= (-dx * n + dy * c) * s; const r = Math.hypot(pose.sx, pose.sz); if (r > 60) { pose.sx *= 60 / r; pose.sz *= 60 / r; } }
    });
    const up = (e) => { if (!down.delete(e.pointerId)) return; pinch = 0; if (e.type === "pointerup" && moved < 9 && !down.size && pose.mode !== "race") { const h = tapAt(e.clientX, e.clientY, cb.placing && cb.placing()); if (h) cb.tap(h); } };
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", (e) => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.001)); }, { passive: false });
    const K = { w: "w", a: "a", s: "s", d: "d", ArrowUp: "w", ArrowLeft: "a", ArrowDown: "s", ArrowRight: "d" };
    stage.addEventListener("keydown", (e) => { const k = K[e.key]; if (k && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && !e.target.closest(".sheet")) { keys[k] = true; e.preventDefault(); } });
    addEventListener("keyup", (e) => { const k = K[e.key]; if (k) keys[k] = false; }); addEventListener("blur", () => { for (const k in keys) keys[k] = false; });
  }
  const zoom = (k) => { if (pose.mode === "sky") pose.zoom = Math.max(30, Math.min(190, pose.zoom * k)); else pose.dist = Math.max(5, Math.min(26, pose.dist * k)); };

  // ---------------------------------------------------------------- name tags
  function setTags() {
    labels.innerHTML = ""; tagged = [];
    const add = (get, cls) => { const el = document.createElement("span"); el.className = cls; labels.appendChild(el); tagged.push({ el, get, text: "" }); };
    for (const p of T.PLACES) add(() => ({ x: p.x, z: p.z, y: p.type === "market" ? (towers[p.id] || { top: 9 }).top - 0.2 : 9.4, text: (cb.tag && cb.tag(p)) || p.name, far: pose.mode === "walk" ? 46 : 400, w: 1 }), "tagp");
    for (let i = 0; i < 6; i++) add(() => { const l = near6[i]; return l && { x: l.x, z: l.z, y: race ? 7.4 : 3.2, text: l.o.name, far: race ? 400 : 60, w: 0 }; }, "tagb");
  }
  let near6 = [];
  function drawTags() {
    const W = stage.clientWidth, H = stage.clientHeight, v = new G.Vector3(), used = [];
    near6 = race ? race.r.runners.map((r) => people.get(r.id)).filter(Boolean) : pose.mode === "walk" ? [...people.values()].map((p) => [Math.hypot(p.x - me.x, p.z - me.z), p]).filter((x) => x[0] < 14).sort((a, b) => a[0] - b[0]).slice(0, 5).map((x) => x[1]) : [];
    const show = []; for (const t of tagged) { const o = t.get(); let on = false; if (o && !(race && o.w)) { const d = cam.position.distanceTo(v.set(o.x, o.y, o.z)); v.project(cam); if (v.z < 1 && d < o.far && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1) { on = true; show.push({ t, o, d, x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H }); } } if (!on && !t.off) { t.el.style.display = "none"; t.off = true; } }
    show.sort((a, b) => a.o.w - b.o.w || a.d - b.d);
    for (const s of show) {
      if (s.t.text !== s.o.text) { s.t.el.textContent = s.t.text = s.o.text; s.t.w = 0; } if (s.t.off) { s.t.el.style.display = ""; s.t.off = false; }
      if (!s.t.w) s.t.w = s.t.el.offsetWidth; const w = s.t.w / 2 + 3, clash = used.some((u) => Math.abs(u.x - s.x) < u.w + w && Math.abs(u.y - s.y) < 25); s.t.el.style.opacity = clash ? 0 : 1;
      if (!clash) used.push({ x: s.x, y: s.y, w }); s.t.el.style.transform = `translate(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px) translate(-50%,-100%)`;
    }
  }

  // ---------------------------------------------------------------- start and loop
  function init(o) {
    G = root.THREE; stage = o.stage; labels = o.labels; cb = o; calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    ren = new G.WebGLRenderer({ canvas: o.canvas, antialias: devicePixelRatio < 2, powerPreference: "high-performance" });
    small = Math.min(screen.width || 9999, screen.height || 9999) < 700;
    ren.outputEncoding = G.sRGBEncoding; ren.shadowMap.enabled = true; ren.shadowMap.type = small ? G.PCFShadowMap : G.PCFSoftShadowMap; ren.shadowMap.autoUpdate = false;
    scene = new G.Scene(); scene.fog = new G.Fog("#a9d4ea", 130, 420); cam = new G.PerspectiveCamera(55, 1, 0.3, 700);
    mat = new G.MeshLambertMaterial({ vertexColors: true }); glow = new G.MeshLambertMaterial({ vertexColors: true, emissive: hue("#ffc56a"), emissiveIntensity: 0.2 });
    sky = new G.HemisphereLight(0xffffff, 0x888888, 0.7); sun = new G.DirectionalLight(0xffffff, 0.8); sun.castShadow = true; sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048); Object.assign(sun.shadow.camera, { left: -88, right: 88, top: 88, bottom: -88, near: 1, far: 320 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.12; scene.add(sky, sun);
    shapes(); legGeo = merge(build([["box", "#2c3a4a", 0, -0.72, 0, 0.24, 0.74, 0.28], ["box", "#1c2126", 0, -0.76, 0.06, 0.26, 0.14, 0.42]]).solid); arrowGeo = new G.ConeGeometry(0.9, 1.8, 4);
    ground();
    const s = { solid: [], glow: [] }; for (const p of T.CIVIC) build(CIVIC[p.id], p.x, p.z, p.face, s); scene.add(mesh(s.solid, mat), mesh(s.glow, glow, false));
    me = person({ kind: "you", color: "#f3efe6" }); me.x = 0; me.z = 6; me.yaw = Math.PI; pose.yaw = 0.35; if (stage.clientWidth < stage.clientHeight) pose.zoom = 150;
    pointers(o.canvas); setTags();
    new ResizeObserver(size).observe(stage); size(); light(); setInterval(() => running && nightMode === "clock" && light(), 60000);
    o.canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); run(false); cb.lost(); });
  }
  function size() { const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return; ren.setPixelRatio(Math.min(devicePixelRatio || 1, w < 700 ? 1.75 : 1.5, dprCap)); ren.setSize(w, h, false); cam.aspect = w / h; cam.fov = w < h ? 62 : 50; cam.updateProjectionMatrix(); for (const t of tagged) t.w = 0; if (!running) frame(performance.now(), true); }
  function pace(now) {
    const gap = now - lastDraw; lastDraw = now;
    if (gap > 250) return; // a pause, not a slow frame
    slowSum += gap; slowN++;
    if (slowN < 90) return;
    const avg = slowSum / slowN; slowSum = 0; slowN = 0;
    const cur = ren.getPixelRatio();
    if (avg > 24 && cur > 1) { dprCap = Math.max(1, cur - 0.25); goodRuns = 0; size(); }
    else if (avg < 17.5 && dprCap < 2) { if (++goodRuns >= 4) { dprCap = Math.min(2, dprCap + 0.25); goodRuns = 0; size(); } }
    else goodRuns = 0;
  }
  function frame(now, once) {
    if (!once && running && now - lastDraw < 15) { raf = requestAnimationFrame(frame); return; }
    if (!once) pace(now);
    const dt = Math.min(0.05, (now - lastT) / 1000 || 0.016), t = now / 1000; lastT = now;
    walkPeople(dt, t); if (race) runRace(dt, t); walkMe(dt, t);
    for (const w of wheels) if (!calm) w.m.rotation.z += w.v * dt;
    for (const id in towers) { const w = towers[id]; if (w.arrow.visible && !calm) { w.arrow.position.y = w.top + 1.3 + Math.sin(t * 2 + w.top) * 0.35; w.arrow.rotation.y = t; } }
    party = party.filter((p) => { p.t -= dt; const a = p.m.geometry.attributes.position; p.vel.forEach((v, i) => { v[1] -= 9 * dt; a.setXYZ(i, a.getX(i) + v[0] * dt, Math.max(0.2, a.getY(i) + v[1] * dt), a.getZ(i) + v[2] * dt); }); a.needsUpdate = true; p.m.material.opacity = Math.min(1, p.t); if (p.t <= 0) { drop(p.m); return false; } return true; });
    aim(dt); ren.render(scene, cam); drawTags();
    if (!once && running) raf = requestAnimationFrame(frame);
  }
  function run(on) { if (on === running || !ren) return; running = on; if (on) { lastT = performance.now(); raf = requestAnimationFrame(frame); } else cancelAnimationFrame(raf); }

  root.City = { load, init, run, setItems, setGhost, setMarkets, setPeople, cheer, startRace, stopRace, goTo, setMode, stick, groundAt, zoom, mode: () => pose.mode, spot: () => (pose.mode === "sky" ? [pose.sx, pose.sz] : [me.x - Math.sin(pose.yaw) * 6, me.z - Math.cos(pose.yaw) * 6]), jump(x, z) { [me.x, me.z] = T.step(items, x, z); path = []; }, where: () => [me.x, me.z], person: (id) => { const p = people.get(id); return p && [p.x, p.z]; }, night(m) { nightMode = m; light(); }, isDark: () => dark > 0.5, info: () => ren.info.render };
})(self);
