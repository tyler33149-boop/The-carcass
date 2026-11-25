/* 11-tex-facade.js (SURFACE): procedural building facades and roofs for CX.tex (CONTRACT.md, "CX.tex").
   Adds makers: facadeOffice, facadeResidential, facadeGlass, roof.
   - A facade tile is a whole number of 3.2 m floors tall and of bays wide. userData.tile = [metresX, metresY] and
     userData.grid = { bays, floors, bay, floor } (bay and floor in metres), so a building can use whole bays:
     repeat.x = Math.round(width / grid.bay) / grid.bays.
   - get(name, { lit: true }) is the matching night map for an emissiveMap: black except a seeded scatter of lit
     windows (about 30-45%), drawn on exactly the day map's glass panes. The roof has no night map (null).
   - opts.seed picks a variant; the day and night maps of one seed always agree.
   - If CX.tex.get is missing (this file loaded alone) it defines the same get/repeat as 10-tex-ground.js. */
const CX = window.CX = window.CX || {};
const TX = (CX.tex = CX.tex || {});
TX.makers = TX.makers || {};

if (typeof TX.get !== "function") {   // standalone fallback: the same registry as 10-tex-ground.js
  const cache = new Map();
  TX.get = function get(name, opts = {}) {
    const make = TX.makers[name];
    if (typeof make !== "function" || typeof THREE === "undefined") return null;
    const o = opts && typeof opts === "object" ? opts : {};
    let key;
    try { key = name + "|" + JSON.stringify(o); } catch (e) { key = name + "|?"; }
    if (cache.has(key)) return cache.get(key);
    let tex = null;
    try { tex = make(o) || null; } catch (e) { console.warn("CX.tex " + name, e); tex = null; }
    if (tex) {
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 4;
      tex.userData = tex.userData || {};
      if (!Array.isArray(tex.userData.tile)) tex.userData.tile = [1, 1];
      if (!tex.name) tex.name = "cx-" + name;
    }
    cache.set(key, tex);
    return tex;
  };
}
if (typeof TX.repeat !== "function") {
  TX.repeat = function repeat(tex, w, h) {
    if (!tex || typeof tex.clone !== "function") return null;
    const tile = tex.userData && Array.isArray(tex.userData.tile) ? tex.userData.tile : [1, 1];
    const t = tex.clone();
    t.userData = Object.assign({}, tex.userData, { tile: tile.slice() });
    t.repeat.set(Number.isFinite(w) && w > 0 ? w / tile[0] : tex.repeat.x, Number.isFinite(h) && h > 0 ? h / tile[1] : tex.repeat.y);
    t.needsUpdate = true;
    return t;
  };
}

// ---------- toolkit (a compact copy of 10-tex-ground.js's, so this file also works alone) ----------
const hashStr = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const rng = seed => {
  let a = (seed >>> 0) || 0x9e3779b9;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
};
const seedOf = (name, o) => (hashStr(name) ^ Math.imul(((o && o.seed) | 0) + 1, 0x9e3779b1)) >>> 0;
const ss = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };
function subX(f, cw, ch) {
  const nw = cw * 2, o = new Float32Array(nw * ch);
  for (let y = 0; y < ch; y++) {
    const r = y * cw, q = y * nw;
    for (let x = 0; x < cw; x++) { const a = f[r + (x ? x - 1 : cw - 1)], b = f[r + x], c = f[r + (x + 1 < cw ? x + 1 : 0)]; o[q + 2 * x] = (a + 6 * b + c) * 0.125; o[q + 2 * x + 1] = (b + c) * 0.5; }
  }
  return o;
}
function subY(f, cw, ch) {
  const o = new Float32Array(cw * ch * 2);
  for (let y = 0; y < ch; y++) {
    const ra = (y ? y - 1 : ch - 1) * cw, rb = y * cw, rc = (y + 1 < ch ? y + 1 : 0) * cw, q0 = 2 * y * cw, q1 = q0 + cw;
    for (let x = 0; x < cw; x++) { const a = f[ra + x], b = f[rb + x], c = f[rc + x]; o[q0 + x] = (a + 6 * b + c) * 0.125; o[q1 + x] = (b + c) * 0.5; }
  }
  return o;
}
function noise(w, h, seed, bx, by, gain = 0.5, stop = w) {   // seamless fractal noise, mean 0, sd 1 (see 10-tex-ground.js)
  const R = rng(seed);
  let cw = bx, ch = by, f = new Float32Array(cw * ch), amp = 1;
  for (let i = 0; i < f.length; i++) f[i] = R() * 2 - 1;
  while (cw < w || ch < h) {
    if (cw < w) { f = subX(f, cw, ch); cw *= 2; }
    if (ch < h) { f = subY(f, cw, ch); ch *= 2; }
    amp *= gain;
    if (cw <= stop) for (let i = 0; i < f.length; i++) f[i] += (R() * 2 - 1) * amp;
  }
  if (cw !== w || ch !== h) throw new Error("noise grid " + w + "x" + h + " / " + bx + "x" + by);
  const n = f.length; let s = 0, s2 = 0;
  for (let i = 0; i < n; i++) s += f[i];
  const m = s / n;
  for (let i = 0; i < n; i++) { const d = f[i] - m; s2 += d * d; }
  const k = 1 / (Math.sqrt(s2 / n) || 1);
  for (let i = 0; i < n; i++) f[i] = (f[i] - m) * k;
  return f;
}
const white = (n, seed) => { const R = rng(seed), f = new Float32Array(n); for (let i = 0; i < n; i++) f[i] = R(); return f; };
function surface(w, h) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d"), img = g.createImageData(w, h);
  return { c, g, img, d: img.data, w, h };
}
function finish(c, tile, name, grid) {
  if (CX.lite && c.width >= 256 && c.height >= 256) {   // phones: half-size textures, a quarter of the memory
    const h2 = document.createElement("canvas"); h2.width = c.width >> 1; h2.height = c.height >> 1;
    const g2 = h2.getContext("2d"); g2.imageSmoothingQuality = "high"; g2.drawImage(c, 0, 0, h2.width, h2.height); c = h2;
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
  t.userData = { tile: [tile[0], tile[1]] }; if (grid) t.userData.grid = grid;
  t.name = "cx-" + name; t.needsUpdate = true;
  return t;
}
const cl = v => (v < 0 ? 0 : v > 255 ? 255 : v) | 0;
const rgb = (r, g, b) => "rgb(" + cl(r) + "," + cl(g) + "," + cl(b) + ")";
const rgba = (r, g, b, a) => "rgba(" + cl(r) + "," + cl(g) + "," + cl(b) + "," + a + ")";
const night = (W, H) => { const s = surface(W, H); s.g.fillStyle = "#000"; s.g.fillRect(0, 0, W, H); return s; };
function vgrad(g, y0, y1, stops) { const gr = g.createLinearGradient(0, y0, 0, y1); for (const [t, c] of stops) gr.addColorStop(t, c); return gr; }

// Which windows are lit at night: runs along a floor (offices light whole sections) or independent rooms (homes),
// then nudged into [lo, hi] of the total. Also picks each lit window's colour and brightness.
function pickLit(R, wins, bays, floors, o) {
  for (let j = 0; j < floors; j++) {
    let prev = R() < o.start;
    for (let i = 0; i < bays; i++) { const w = wins[j * bays + i]; w.lit = R() < (prev ? o.stay : o.start); prev = w.lit; }
  }
  const n = wins.length, share = () => wins.reduce((a, w) => a + (w.lit ? 1 : 0), 0) / n;
  for (let guard = 0; guard < 400 && (share() < o.lo || share() > o.hi); guard++) {
    const w = wins[(R() * n) | 0], s = share();
    if (s < o.lo && !w.lit) w.lit = true; else if (s > o.hi && w.lit) w.lit = false;
  }
  let floorCol = null;
  for (let k = 0; k < n; k++) {
    const w = wins[k];
    if (k % bays === 0) floorCol = o.pal[(R() * o.pal.length) | 0];
    const c = o.perFloor && R() < 0.8 ? floorCol : o.pal[(R() * o.pal.length) | 0];
    w.col = c; w.k = 0.78 + R() * 0.22; w.dim = !w.lit && R() < o.dim; w.dk = 0.1 + R() * 0.1;
  }
}

// ---------- facadeOffice: a precast stone frame, recessed windows with a mullion and top lights; 4 bays x 4 floors ----------
TX.makers.facadeOffice = (o = {}) => {
  const W = 512, H = 512, B = 4, F = 4, bw = W / B, fh = H / F, S = seedOf("facadeOffice", o), R = rng(S + 9);
  const wins = [];
  for (let j = 0; j < F; j++) for (let i = 0; i < B; i++) {
    const x = i * bw + 13, y = j * fh + 14, w = bw - 26, h = 80, f = 3, m = 3, half = (w - 2 * f - m) >> 1, tr = 17;
    const xL = x + f, xR = xL + half + m, yT = y + f, yM = yT + tr + m, hM = h - 2 * f - tr - m;
    const r = R(), blind = r < 0.45 ? 0.15 + R() * 0.6 : r < 0.6 ? 1 : 0;   // venetian blinds: part way, all the way, or up
    wins.push({ i, j, x, y, w, h, blind, refl: 0.86 + R() * 0.26, tilt: R() - 0.5, desks: R(),
      panes: [[xL, yT, half, tr], [xR, yT, half, tr], [xL, yM, half, hM], [xR, yM, half, hM]] });
  }
  pickLit(rng(S + 99), wins, B, F, { start: 0.35, stay: 0.72, lo: 0.32, hi: 0.42, dim: 0.12, perFloor: true,
    pal: [[236, 240, 236], [255, 236, 200], [226, 236, 255], [255, 218, 168]] });
  const grid = { bays: B, floors: F, bay: 3, floor: 3.2 }, R2 = rng(S + 7);
  if (o.lit) {
    const s = night(W, H), g = s.g;
    for (const wd of wins) {
      if (!wd.lit && !wd.dim) continue;
      const [cr, cg, cb] = wd.col, k = wd.lit ? wd.k : wd.dk, by = wd.y + wd.h * wd.blind;
      for (const [px, py, pw, ph] of wd.panes) {
        g.fillStyle = vgrad(g, wd.y, wd.y + wd.h, [[0, rgb(cr * k, cg * k, cb * k)], [0.3, rgb(cr * k * 0.86, cg * k * 0.86, cb * k * 0.84)], [1, rgb(cr * k * 0.62, cg * k * 0.6, cb * k * 0.58)]]);
        g.fillRect(px, py, pw, ph);
        if (wd.blind > 0) {   // light through closed slats: even, a little dimmer, striped
          const y1 = Math.min(py + ph, by);
          if (y1 > py) { g.fillStyle = rgb(cr * k * 0.7, cg * k * 0.68, cb * k * 0.62); g.fillRect(px, py, pw, y1 - py); g.fillStyle = "rgba(0,0,0,0.28)"; for (let yy = py + 1; yy < y1; yy += 3) g.fillRect(px, yy, pw, 1); }
        }
      }
      if (wd.lit) {   // desks, screens and chair backs in silhouette along the bottom of the main panes
        const Rw = rng(S + 1000 + wd.i * 31 + wd.j * 977), base = wd.y + wd.h - 3;
        g.fillStyle = "rgba(0,0,0,0.5)";
        for (let q = 0; q < 4; q++) { const sx = wd.x + 4 + Rw() * (wd.w - 20), sw = 6 + Rw() * 14, sh = 6 + Rw() * 12; g.fillRect(sx, base - sh, sw, sh); }
        g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(wd.x + 3, base - 12, wd.w - 6, 2);
      }
    }
    return finish(s.c, [12, 12.8], "facadeOffice:lit", grid);
  }
  // day: precast panels with fine aggregate, panel joints at the bays and floors, and rain streaks
  const N = W * H, cloud = noise(W, H, S + 1, 8, 8, 0.6, 128), fine = noise(W, H, S + 2, 128, 128, 0.7), streak = noise(W, H, S + 3, 64, 2, 0.5, 128), wn = white(N, S + 4);
  const s = surface(W, H), d = s.d;
  for (let y = 0, i = 0, p = 0; y < H; y++) {
    const dyF = Math.min((y + 0.5) % fh, fh - (y + 0.5) % fh);
    for (let x = 0; x < W; x++, i++, p += 4) {
      const dxB = Math.min((x + 0.5) % bw, bw - (x + 0.5) % bw);
      let f = 1 + 0.03 * cloud[i] + 0.035 * fine[i] + (wn[i] - 0.5) * 0.06 - ss(0.7, 2.2, streak[i]) * 0.07;
      if (dxB < 1 || dyF < 1) f *= 0.72; else if (dxB < 2 || dyF < 2) f *= 1.04;
      d[p] = 178 * f; d[p + 1] = 174 * f; d[p + 2] = 165 * f; d[p + 3] = 255;
    }
  }
  s.g.putImageData(s.img, 0, 0);
  const g = s.g;
  for (const wd of wins) {
    const { x, y, w, h } = wd;
    for (const sx of [x - 2, x + w - 4]) {   // grime washed down from the sill corners
      g.fillStyle = vgrad(g, y + h + 4, y + h + 4 + 30 + R2() * 20, [[0, "rgba(58,56,52,0.35)"], [1, "rgba(58,56,52,0)"]]); g.fillRect(sx, y + h + 4, 6, 50);
    }
    g.fillStyle = rgb(104, 101, 96); g.fillRect(x - 3, y - 3, w + 6, h + 6);       // reveals
    g.fillStyle = rgb(84, 82, 78); g.fillRect(x - 3, y - 3, w + 6, 3);              // soffit in shade
    g.fillStyle = rgb(198, 194, 186); g.fillRect(x - 4, y + h, w + 8, 4);           // sill, catching the light
    g.fillStyle = rgb(150, 147, 141); g.fillRect(x - 4, y + h + 3, w + 8, 1);
    g.fillStyle = rgb(66, 69, 73); g.fillRect(x, y, w, h);                          // dark grey aluminium frame
    const k = wd.refl, by = y + h * wd.blind;
    for (const [px, py, pw, ph] of wd.panes) {
      const gr = g.createLinearGradient(px, py, px + pw * 0.5 * wd.tilt, py + ph + 40);
      gr.addColorStop(0, rgb(104 * k, 117 * k, 130 * k)); gr.addColorStop(0.4, rgb(70 * k, 82 * k, 94 * k)); gr.addColorStop(1, rgb(40 * k, 48 * k, 57 * k));
      g.fillStyle = gr; g.fillRect(px, py, pw, ph);
      if (wd.blind > 0) {
        const y1 = Math.min(py + ph, by);
        if (y1 > py) { g.fillStyle = "rgba(186,184,176,0.5)"; g.fillRect(px, py, pw, y1 - py); g.fillStyle = "rgba(40,40,40,0.18)"; for (let yy = py + 1; yy < y1; yy += 3) g.fillRect(px, yy, pw, 1); }
      }
      g.fillStyle = "rgba(255,255,255,0.05)"; g.fillRect(px, py, 1, ph);   // a thin glint on the glass edge
    }
    if (wd.blind > 0 && wd.blind < 1) { g.fillStyle = "rgba(70,70,68,0.55)"; g.fillRect(x + 3, Math.round(by), w - 6, 1); }
    g.fillStyle = vgrad(g, y, y + 12, [[0, "rgba(0,0,0,0.42)"], [1, "rgba(0,0,0,0)"]]); g.fillRect(x, y, w, 12);   // the head's shadow on the glass
  }
  return finish(s.c, [12, 12.8], "facadeOffice", grid);
};

// ---------- facadeResidential: brick, painted casements, stone sills, soldier-course lintels; 4 bays x 3 floors ----------
TX.makers.facadeResidential = (o = {}) => {
  const W = 512, H = 512, B = 4, F = 3, bw = W / B, S = seedOf("facadeResidential", o), R = rng(S + 9);
  const fy = j => Math.round(j * H / F), fabrics = [[204, 194, 174], [172, 152, 124], [122, 130, 140], [132, 84, 72], [122, 128, 108], [214, 210, 202], [150, 120, 96]];
  const wins = [];
  for (let j = 0; j < F; j++) for (let i = 0; i < B; i++) {
    const x = i * bw + 36, y = fy(j) + 27, w = 56, h = 84, f = 4, m = 3, half = (w - 2 * f - m) >> 1, tr = 22;
    const xL = x + f, xR = xL + half + m, yT = y + f, yM = yT + tr + m, hM = h - 2 * f - tr - m, r = R();
    const kind = r < 0.36 ? "curtains" : r < 0.56 ? "nets" : r < 0.76 ? "blind" : "bare";
    wins.push({ i, j, x, y, w, h, kind, fab: fabrics[(R() * fabrics.length) | 0], cl: 0.12 + R() * 0.2, cr: 0.12 + R() * 0.2, blind: 0.2 + R() * 0.65,
      refl: 0.85 + R() * 0.3, tilt: R() - 0.5, panes: [[xL, yT, half, tr], [xR, yT, half, tr], [xL, yM, half, hM], [xR, yM, half, hM]] });
  }
  pickLit(rng(S + 99), wins, B, F, { start: 0.34, stay: 0.45, lo: 0.32, hi: 0.42, dim: 0.15, perFloor: false,
    pal: [[255, 184, 110], [255, 178, 100], [255, 198, 136], [255, 190, 120], [232, 236, 255], [150, 172, 255]] });
  const grid = { bays: B, floors: F, bay: 3, floor: 3.2 };
  const curtainX = wd => { const x0 = wd.x + 4, x1 = wd.x + wd.w - 4; return [x0, x0 + (x1 - x0) * wd.cl, x1 - (x1 - x0) * wd.cr, x1]; };
  if (o.lit) {
    const s = night(W, H), g = s.g;
    for (const wd of wins) {
      if (!wd.lit && !wd.dim) continue;
      const [cr, cg, cb] = wd.col, k = wd.lit ? wd.k : wd.dk, [fr, fg, fb] = wd.fab;
      g.save(); g.beginPath(); for (const [px, py, pw, ph] of wd.panes) g.rect(px, py, pw, ph); g.clip();
      g.fillStyle = vgrad(g, wd.y, wd.y + wd.h, [[0, rgb(cr * k, cg * k, cb * k)], [1, rgb(cr * k * 0.7, cg * k * 0.66, cb * k * 0.6)]]);
      g.fillRect(wd.x, wd.y, wd.w, wd.h);
      if (wd.kind === "curtains") {   // drawn curtains glow in their own colour; the gap between them is brighter
        const [a, b2, c2, e] = curtainX(wd), t = k * 0.55;
        g.fillStyle = rgb(cr * t * fr / 200, cg * t * fg / 200, cb * t * fb / 200); g.fillRect(a, wd.y, b2 - a, wd.h); g.fillRect(c2, wd.y, e - c2, wd.h);
        g.fillStyle = "rgba(0,0,0,0.25)"; for (let xx = a + 2; xx < e; xx += 4) if (xx < b2 || xx > c2) g.fillRect(xx, wd.y, 1, wd.h);
      } else if (wd.kind === "nets") {
        g.fillStyle = rgba(cr * k * 0.9, cg * k * 0.88, cb * k * 0.84, 0.75); g.fillRect(wd.x, wd.y + wd.h * 0.3, wd.w, wd.h * 0.7);
      } else if (wd.kind === "blind") {
        const t = k * 0.6; g.fillStyle = rgb(cr * t * fr / 210, cg * t * fg / 210, cb * t * fb / 210); g.fillRect(wd.x, wd.y, wd.w, wd.h * wd.blind);
      } else if (wd.lit) {   // a bare window shows the room: a lamp shade and furniture in silhouette
        const Rw = rng(S + 1000 + wd.i * 31 + wd.j * 977);
        g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(wd.x + 4 + Rw() * 20, wd.y + wd.h - 22, 18 + Rw() * 16, 18);
        g.fillStyle = rgba(255, 236, 200, 0.5); g.beginPath(); g.arc(wd.x + 10 + Rw() * 36, wd.y + 14, 4, 0, Math.PI * 2); g.fill();
      }
      g.restore();
    }
    return finish(s.c, [12, 9.6], "facadeResidential:lit", grid);
  }
  // day: stretcher-bond brick, 54 bricks and 128 courses across the tile so the bond wraps
  const N = W * H, P = W / 54, tone = new Float32Array(128 * 54 * 3), pal = [[132, 78, 60], [122, 70, 54], [142, 88, 66], [112, 66, 52], [150, 96, 72], [100, 60, 50], [138, 92, 76], [126, 80, 64]];
  for (let k = 0; k < 128 * 54; k++) { const c = pal[(R() * pal.length) | 0], b = 0.9 + R() * 0.2; tone[k * 3] = c[0] * b; tone[k * 3 + 1] = c[1] * b; tone[k * 3 + 2] = c[2] * b; }
  const fine = noise(W, H, S + 1, 128, 128, 0.7), cloud = noise(W, H, S + 2, 4, 4, 0.6, 64), streak = noise(W, H, S + 3, 64, 2, 0.5, 128), wn = white(N, S + 4);
  const s = surface(W, H), d = s.d;
  for (let y = 0, i = 0, p = 0; y < H; y++) {
    const course = y >> 2, bed = (y & 3) === 3, off = (course & 1) * P * 0.5;
    for (let x = 0; x < W; x++, i++, p += 4) {
      let u = (x + off) % W; const bi = Math.floor(u / P); u -= bi * P;   // u: pixel's left edge within its brick
      const head = Math.max(0, 1 - u) + Math.max(0, u + 1 - P);           // coverage of the 1 px head joint
      const t = (course * 54 + (bi % 54)) * 3, f = 1 + 0.05 * fine[i] + 0.025 * cloud[i] + (wn[i] - 0.5) * 0.1 - ss(0.8, 2.2, streak[i]) * 0.08;
      let r = tone[t] * f, g = tone[t + 1] * f, b = tone[t + 2] * f;
      const mo = bed ? 1 : Math.min(1, head), mf = 0.95 + 0.08 * fine[i];
      r += (150 * mf - r) * mo; g += (143 * mf - g) * mo; b += (130 * mf - b) * mo;
      if ((y & 3) === 0) { r *= 0.9; g *= 0.9; b *= 0.9; }   // the brick above shades the top of each course
      const L = 0.3 * r + 0.59 * g + 0.11 * b;               // weathered brick: a little less saturated than new
      d[p] = L + (r - L) * 0.88; d[p + 1] = L + (g - L) * 0.88; d[p + 2] = L + (b - L) * 0.88; d[p + 3] = 255;
    }
  }
  s.g.putImageData(s.img, 0, 0);
  const g = s.g, R2 = rng(S + 7);
  for (const wd of wins) {
    const { x, y, w, h } = wd;
    g.fillStyle = vgrad(g, y + h + 6, y + h + 50, [[0, "rgba(40,30,26,0.3)"], [1, "rgba(40,30,26,0)"]]); g.fillRect(x + 2, y + h + 6, w - 4, 44);   // run-off below the sill
    const lc = 0.92 + R2() * 0.1;   // soldier-course lintel: bricks on end over the opening
    g.fillStyle = rgb(124 * lc, 74 * lc, 58 * lc); g.fillRect(x - 3, y - 14, w + 6, 12);
    g.fillStyle = rgb(146, 139, 126); for (let xx = x - 3; xx < x + w + 3; xx += 4) g.fillRect(xx, y - 14, 1, 12);
    g.fillRect(x - 3, y - 15, w + 6, 1); g.fillRect(x - 3, y - 2, w + 6, 1);
    g.fillStyle = rgb(70, 52, 46); g.fillRect(x - 2, y - 1, w + 4, 3);                       // the reveal's soffit in shade
    g.fillStyle = rgb(86, 64, 54); g.fillRect(x - 2, y, 2, h); g.fillRect(x + w, y, 2, h);   // jambs
    g.fillStyle = rgb(214, 210, 202); g.fillRect(x, y, w, h);                                 // painted frame
    const k = wd.refl, [fr, fg, fb] = wd.fab;
    g.save(); g.beginPath(); for (const [px, py, pw, ph] of wd.panes) g.rect(px, py, pw, ph); g.clip();
    g.fillStyle = vgrad(g, y, y + h, [[0, rgb(98 * k, 106 * k, 114 * k)], [0.45, rgb(58 * k, 64 * k, 70 * k)], [1, rgb(32 * k, 36 * k, 40 * k)]]);
    g.fillRect(x, y, w, h);
    if (wd.kind === "curtains") {
      const [a, b2, c2, e] = curtainX(wd);
      for (let xx = Math.floor(a); xx < e; xx++) {
        if (xx >= b2 && xx < c2) continue;
        const sh = 0.62 + 0.2 * Math.sin(xx * 1.3 + wd.i * 2.1);   // folds
        g.fillStyle = rgb(fr * sh, fg * sh, fb * sh); g.fillRect(xx, y, 1, h);
      }
    } else if (wd.kind === "nets") {
      g.fillStyle = "rgba(206,204,198,0.42)"; g.fillRect(x, y + h * 0.3, w, h * 0.7);
    } else if (wd.kind === "blind") {
      g.fillStyle = rgb(fr * 0.78, fg * 0.78, fb * 0.78); g.fillRect(x, y, w, h * wd.blind);
      g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(x, y + h * wd.blind - 1, w, 1);
    }
    const gl = g.createLinearGradient(x, y, x + w * (0.6 + 0.4 * wd.tilt), y + h);   // the glass over it all: a faint sky reflection
    gl.addColorStop(0, "rgba(150,165,180,0.3)"); gl.addColorStop(0.5, "rgba(120,132,145,0.12)"); gl.addColorStop(1, "rgba(60,66,72,0.08)");
    g.fillStyle = gl; g.fillRect(x, y, w, h);
    g.restore();
    g.fillStyle = vgrad(g, y, y + 8, [[0, "rgba(0,0,0,0.3)"], [1, "rgba(0,0,0,0)"]]); g.fillRect(x, y, w, 8);
    g.fillStyle = rgb(184, 180, 170); g.fillRect(x - 5, y + h, w + 10, 5);                    // stone sill
    g.fillStyle = rgb(204, 200, 190); g.fillRect(x - 5, y + h, w + 10, 1);
    g.fillStyle = vgrad(g, y + h + 5, y + h + 10, [[0, "rgba(20,12,10,0.45)"], [1, "rgba(20,12,10,0)"]]); g.fillRect(x - 5, y + h + 5, w + 10, 5);
  }
  return finish(s.c, [12, 9.6], "facadeResidential", grid);
};

// ---------- facadeGlass: a unitised curtain wall, 1.5 m mullions, vision glass and spandrels; 8 bays x 4 floors ----------
TX.makers.facadeGlass = (o = {}) => {
  const W = 512, H = 512, B = 8, F = 4, bw = W / B, fh = H / F, S = seedOf("facadeGlass", o), R = rng(S + 9);
  const wins = [];
  for (let j = 0; j < F; j++) for (let i = 0; i < B; i++) {
    const x = i * bw + 1, y = j * fh + 23, w = bw - 2, h = 99, r = R();
    wins.push({ i, j, x, y, w, h, blind: r < 0.3 ? 0.1 + R() * 0.5 : 0, refl: 0.95 + R() * 0.1, tint: (R() - 0.5) * 0.04, tilt: R() - 0.5, panes: [[x, y, w, h]] });
  }
  pickLit(rng(S + 99), wins, B, F, { start: 0.3, stay: 0.78, lo: 0.32, hi: 0.42, dim: 0.1, perFloor: true,
    pal: [[232, 240, 244], [244, 244, 236], [222, 234, 255], [255, 232, 196]] });
  const grid = { bays: B, floors: F, bay: 1.5, floor: 3.2 };
  if (o.lit) {
    const s = night(W, H), g = s.g;
    for (const wd of wins) {
      if (!wd.lit && !wd.dim) continue;
      const [cr, cg, cb] = wd.col, k = wd.lit ? wd.k : wd.dk, { x, y, w, h } = wd;
      g.fillStyle = vgrad(g, y, y + h, [[0, rgb(cr * k * 0.9, cg * k * 0.9, cb * k * 0.9)], [0.25, rgb(cr * k * 0.72, cg * k * 0.72, cb * k * 0.72)], [1, rgb(cr * k * 0.5, cg * k * 0.5, cb * k * 0.5)]]);
      g.fillRect(x, y, w, h);
      if (wd.lit) {
        g.fillStyle = rgb(cr * Math.min(1, k * 1.15), cg * Math.min(1, k * 1.15), cb * Math.min(1, k * 1.15)); g.fillRect(x + 12, y + 4, w - 24, 3);   // a ceiling luminaire
        const Rw = rng(S + 1000 + wd.i * 31 + wd.j * 977); g.fillStyle = "rgba(0,0,0,0.45)";
        for (let q = 0; q < 2; q++) { const sw = 8 + Rw() * 14, sh = 10 + Rw() * 14; g.fillRect(x + Rw() * (w - sw), y + h - sh, sw, sh); }
      }
      if (wd.blind > 0) { g.fillStyle = "rgba(0,0,0,0.3)"; g.fillRect(x, y, w, h * wd.blind); }
    }
    return finish(s.c, [12, 12.8], "facadeGlass:lit", grid);
  }
  const s = surface(W, H), g = s.g, sweep = noise(64, 64, S + 1, 2, 2, 0.5, 8);   // sweep: a large soft reflection across many panels
  g.fillStyle = rgb(140, 145, 150); g.fillRect(0, 0, W, H);   // aluminium frames show wherever no glass is drawn
  for (let j = 0; j < F; j++) for (let i = 0; i < B; i++) {   // spandrels: opaque glass over the slab and ceiling void
    const x = i * bw + 1, y = j * fh - 4, t = 0.92 + R() * 0.12;
    for (const oy of y < 0 ? [y, y + H] : [y]) { g.fillStyle = vgrad(g, oy, oy + 26, [[0, rgb(58 * t, 68 * t, 78 * t)], [1, rgb(44 * t, 53 * t, 62 * t)]]); g.fillRect(x, oy + 1, bw - 2, 24); }
  }
  for (const wd of wins) {
    const { x, y, w, h } = wd, sw = sweep[((y >> 3) & 63) * 64 + ((x >> 3) & 63)], k = wd.refl * (1 + 0.07 * sw), tr = 1 + wd.tint;
    const gr = g.createLinearGradient(x, y, x + w * 0.4 * wd.tilt, y + h);
    gr.addColorStop(0, rgb(122 * k / tr, 138 * k, 152 * k * tr)); gr.addColorStop(0.5, rgb(86 * k / tr, 102 * k, 116 * k * tr)); gr.addColorStop(1, rgb(62 * k / tr, 76 * k, 90 * k * tr));
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    g.fillStyle = "rgba(20,24,28,0.22)"; g.fillRect(x, y, w, 7);   // the ceiling inside, just visible through the glass
    if (wd.blind > 0) { g.fillStyle = "rgba(196,196,188,0.28)"; g.fillRect(x, y + 7, w, (h - 7) * wd.blind); }
    g.fillStyle = "rgba(255,255,255,0.06)"; g.fillRect(x, y, 1, h);
    g.fillStyle = "rgba(0,0,0,0.12)"; g.fillRect(x + w - 1, y, 1, h);
  }
  g.fillStyle = "rgba(210,214,218,0.5)"; for (let i = 0; i < B; i++) g.fillRect(i * bw - 1, 0, 1, H);   // mullion caps catching the light
  g.fillRect(W - 1, 0, 1, H);
  return finish(s.c, [12, 12.8], "facadeGlass", grid);
};

// ---------- roof: a grey roofing membrane in 1 m sheets with lapped seams, dirt and ponding marks, 6 x 6 m ----------
TX.makers.roof = (o = {}) => {
  if (o.lit) return null;
  const W = 512, N = W * W, S = seedOf("roof", o), R = rng(S + 9), M = W / 6;
  const cloud = noise(W, W, S + 1, 4, 4, 0.6, 64), fine = noise(W, W, S + 2, 128, 128, 0.7), grime = noise(W, W, S + 3, 8, 8, 0.6, 128);
  const pond = noise(W, W, S + 4, 2, 2, 0.55, 16), wob = noise(W, 8, S + 5, 16, 8, 0.5, 64), wn = white(N, S + 6), ends = [];
  for (let k = 0; k < 6; k++) ends.push(R() * W);
  const s = surface(W, W), d = s.d;
  for (let y = 0, i = 0, p = 0; y < W; y++) {
    const k = Math.round(y / M) % 6, k6 = Math.round(y / M);
    for (let x = 0; x < W; x++, i++, p += 4) {
      const sy = y + 0.5 - (k6 * M + wob[(k % 8) * W + x] * 0.9);   // signed distance below the nearest seam
      const row = Math.floor((y + 0.5) / M) % 6, ax = ((x + 0.5 - ends[row]) % W + W) % W;   // px to the right of this sheet's end lap
      let f = 1 + 0.035 * cloud[i] + 0.03 * fine[i] + (wn[i] - 0.5) * 0.07 - ss(0.6, 2.2, grime[i]) * 0.09;
      f -= ss(0.9, 1.7, pond[i] + 0.35 * cloud[i]) * 0.07;   // where water stands after rain, a soft darker stain
      if (sy >= 0 && sy < 1) f *= 1.1; else if (sy >= 1 && sy < 3) f *= 0.78; else if (sy >= 3 && sy < 4) f *= 0.92;
      if (ax < 1) f *= 1.08; else if (ax < 2.5) f *= 0.8;
      d[p] = 150 * f; d[p + 1] = 150 * f; d[p + 2] = 146 * f; d[p + 3] = 255;
    }
  }
  s.g.putImageData(s.img, 0, 0);
  const g = s.g;
  for (let q = 0; q < 40; q++) { const x = R() * W, y = R() * W; g.fillStyle = rgba(70, 68, 64, 0.35 + R() * 0.3); g.fillRect(x, y, 1 + R() * 2, 1 + R() * 2); }   // grit and debris
  return finish(s.c, [6, 6], "roof");
};
