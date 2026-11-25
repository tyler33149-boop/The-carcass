/* 10-tex-ground.js (SURFACE): procedural, photo-real ground and wall textures, and the CX.tex registry.
   API (CONTRACT.md, "CX.tex"):
   - CX.tex.get(name, opts = {}) -> THREE.Texture | null. Built once by CX.tex.makers[name](opts) and cached by
     name + JSON of opts. null for an unknown name (or when THREE is missing).
   - CX.tex.repeat(tex, w, h) -> THREE.Texture: a clone sharing the image, repeat = [w / tile[0], h / tile[1]].
   - Every texture: RepeatWrapping, sRGBEncoding, anisotropy 4, a canvas of at most 512 px, drawn from a seeded PRNG
     (identical on every load), and userData.tile = [metresX, metresY], the real size one repeat covers.
   - opts.seed (an integer) gives a different, equally seamless variant. Ground textures have no night map, so
     get(name, { lit: true }) returns null for them. "leaves" is opaque (shadowed depth in its gaps) so it works as a
     plain map; get("leaves", { alpha: true }) has transparent black gaps instead, for alphaTest 0.5.
   Makers here: grass, asphalt, paving, sidewalk, stone, stoneLight, stoneDark, gravel, dirt, concrete, bark, leaves.
   11-tex-facade.js adds the facade makers. Nothing is built until get() is called. */
const CX = window.CX = window.CX || {};
const TX = CX.tex = CX.tex || {};
TX.makers = TX.makers || {};

// ---------- the registry ----------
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
  if (tex) {   // the contract, enforced even for a maker that forgot something
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 4;
    tex.userData = tex.userData || {};
    if (!Array.isArray(tex.userData.tile)) tex.userData.tile = [1, 1];
    if (!tex.name) tex.name = "cx-" + name;
  }
  cache.set(key, tex);
  return tex;
};
TX.repeat = function repeat(tex, w, h) {
  if (!tex || typeof tex.clone !== "function") return null;
  const tile = tex.userData && Array.isArray(tex.userData.tile) ? tex.userData.tile : [1, 1];
  const t = tex.clone();   // r128: copies image, wrapping, encoding, anisotropy; not userData, so copy it here
  t.userData = Object.assign({}, tex.userData, { tile: tile.slice() });
  t.repeat.set(Number.isFinite(w) && w > 0 ? w / tile[0] : tex.repeat.x, Number.isFinite(h) && h > 0 ? h / tile[1] : tex.repeat.y);
  t.needsUpdate = true;
  return t;
};

// ---------- toolkit: seeded noise on wrapping grids ----------
const hashStr = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const rng = seed => {   // mulberry32
  let a = (seed >>> 0) || 0x9e3779b9;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
};
const seedOf = (name, o) => (hashStr(name) ^ Math.imul(((o && o.seed) | 0) + 1, 0x9e3779b1)) >>> 0;
const ss = (a, b, x) => { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); };
const shuffle = (a, R) => { for (let i = a.length - 1; i > 0; i--) { const j = (R() * (i + 1)) | 0; const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };

function subX(f, cw, ch) {   // cubic B-spline subdivision along x, wrapping
  const nw = cw * 2, o = new Float32Array(nw * ch);
  for (let y = 0; y < ch; y++) {
    const r = y * cw, q = y * nw;
    for (let x = 0; x < cw; x++) {
      const a = f[r + (x ? x - 1 : cw - 1)], b = f[r + x], c = f[r + (x + 1 < cw ? x + 1 : 0)];
      o[q + 2 * x] = (a + 6 * b + c) * 0.125; o[q + 2 * x + 1] = (b + c) * 0.5;
    }
  }
  return o;
}
function subY(f, cw, ch) {   // the same along y
  const o = new Float32Array(cw * ch * 2);
  for (let y = 0; y < ch; y++) {
    const ra = (y ? y - 1 : ch - 1) * cw, rb = y * cw, rc = (y + 1 < ch ? y + 1 : 0) * cw, q0 = 2 * y * cw, q1 = q0 + cw;
    for (let x = 0; x < cw; x++) { const a = f[ra + x], b = f[rb + x], c = f[rc + x]; o[q0 + x] = (a + 6 * b + c) * 0.125; o[q1 + x] = (b + c) * 0.5; }
  }
  return o;
}
function normalise(f) {   // to mean 0, standard deviation 1
  const n = f.length; let s = 0, s2 = 0;
  for (let i = 0; i < n; i++) s += f[i];
  const m = s / n;
  for (let i = 0; i < n; i++) { const d = f[i] - m; s2 += d * d; }
  const k = 1 / (Math.sqrt(s2 / n) || 1);
  for (let i = 0; i < n; i++) f[i] = (f[i] - m) * k;
  return f;
}
// Seamless fractal noise on a w x h grid, built coarse to fine: bx x by random cells, then the grid doubles (cubic
// B-spline subdivision) and gains finer noise scaled by `gain` per octave, while it is at most `stop` cells across.
// w / bx and h / by must be powers of two. Values come back with mean 0 and standard deviation 1.
function noise(w, h, seed, bx, by, gain = 0.5, stop = w) {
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
  return normalise(f);
}
const white = (n, seed) => { const R = rng(seed), f = new Float32Array(n); for (let i = 0; i < n; i++) f[i] = R(); return f; };
// Seamless cellular noise from nx x ny jittered points: per pixel the distances to the nearest and second-nearest
// point (f1, f2, in px), the nearest cell (id) and the offset from the pixel to that point (ox, oy).
function cells(w, h, seed, nx, ny, jit = 0.85) {
  const R = rng(seed), cw = w / nx, ch = h / ny, n = nx * ny, px = new Float32Array(n), py = new Float32Array(n);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { px[j * nx + i] = (i + 0.5 + (R() - 0.5) * jit) * cw; py[j * nx + i] = (j + 0.5 + (R() - 0.5) * jit) * ch; }
  const N = w * h, f1 = new Float32Array(N), f2 = new Float32Array(N), id = new Int32Array(N), ox = new Float32Array(N), oy = new Float32Array(N);
  for (let y = 0; y < h; y++) {
    const cj = Math.floor((y + 0.5) / ch), yc = y + 0.5;
    for (let x = 0; x < w; x++) {
      const ci = Math.floor((x + 0.5) / cw), xc = x + 0.5;
      let d1 = 1e9, d2 = 1e9, best = 0, bx = 0, by = 0;
      for (let dj = -1; dj <= 1; dj++) {
        let jj = cj + dj, sy = 0; if (jj < 0) { jj += ny; sy = -h; } else if (jj >= ny) { jj -= ny; sy = h; }
        for (let di = -1; di <= 1; di++) {
          let ii = ci + di, sx = 0; if (ii < 0) { ii += nx; sx = -w; } else if (ii >= nx) { ii -= nx; sx = w; }
          const k = jj * nx + ii, ddx = px[k] + sx - xc, ddy = py[k] + sy - yc, d = ddx * ddx + ddy * ddy;
          if (d < d1) { d2 = d1; d1 = d; best = k; bx = ddx; by = ddy; } else if (d < d2) d2 = d;
        }
      }
      const p = y * w + x; f1[p] = Math.sqrt(d1); f2[p] = Math.sqrt(d2); id[p] = best; ox[p] = bx; oy[p] = by;
    }
  }
  return { f1, f2, id, ox, oy, n, cw, ch };
}
function sample(f, w, h, x, y) {   // bilinear, wrapping
  x %= w; if (x < 0) x += w; y %= h; if (y < 0) y += h;
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, x1 = x0 + 1 < w ? x0 + 1 : 0, y1 = y0 + 1 < h ? y0 + 1 : 0;
  const a = f[y0 * w + x0], b = f[y0 * w + x1], c = f[y1 * w + x0], d = f[y1 * w + x1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
// Baked soft lighting from a height field (heights in px, scaled by k): light from the upper left, about 45 degrees
// up. Returns a multiplier that is 1 on flat ground and `amb` on faces turned away from the light.
function relief(hf, w, h, k, amb = 0.45) {
  const o = new Float32Array(w * h), lx = -0.45, ly = -0.55, lz = 0.7;
  for (let y = 0; y < h; y++) {
    const up = (y ? y - 1 : h - 1) * w, dn = (y + 1 < h ? y + 1 : 0) * w, row = y * w;
    for (let x = 0; x < w; x++) {
      const dx = (hf[row + (x + 1 < w ? x + 1 : 0)] - hf[row + (x ? x - 1 : w - 1)]) * 0.5 * k, dy = (hf[dn + x] - hf[up + x]) * 0.5 * k;
      const ndl = (-dx * lx - dy * ly + lz) / Math.sqrt(dx * dx + dy * dy + 1);
      o[row + x] = amb + (1 - amb) * (ndl > 0 ? ndl : 0) / lz;
    }
  }
  return o;
}
// Rows of blocks for paving and masonry. rows: [{ y0, y1, off, xs }] in px; xs are the joint positions in the row's
// own frame, ascending from 0, and the last block ends at w. Per pixel: id (block), d (px to the nearest joint),
// b (px to the block's lower edge).
function coursed(w, h, rows) {
  const N = w * h, id = new Int32Array(N), d = new Float32Array(N), b = new Float32Array(N), starts = [];
  let n = 0; for (const r of rows) { starts.push(n); n += r.xs.length; }
  for (let y = 0; y < h; y++) {
    const yc = y + 0.5; let ri = 0;
    while (ri < rows.length - 1 && yc >= rows[ri].y1) ri++;
    const r = rows[ri], xs = r.xs, m = xs.length, dy = Math.min(yc - r.y0, r.y1 - yc), s0 = starts[ri];
    for (let x = 0; x < w; x++) {
      let lx = (x + 0.5 - r.off) % w; if (lx < 0) lx += w;
      let k = m - 1; while (k > 0 && lx < xs[k]) k--;
      const x1 = k + 1 < m ? xs[k + 1] : w, dx = Math.min(lx - xs[k], x1 - lx), p = y * w + x;
      id[p] = s0 + k; d[p] = dx < dy ? dx : dy; b[p] = r.y1 - yc;
    }
  }
  return { id, d, b, n };
}
function surface(w, h) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d"), img = g.createImageData(w, h);
  return { c, g, img, d: img.data, w, h };
}
const commit = s => s.g.putImageData(s.img, 0, 0);
function finish(c, tile, name) {
  if (CX.lite && c.width >= 256 && c.height >= 256) {   // phones: half-size textures, a quarter of the memory
    const h2 = document.createElement("canvas"); h2.width = c.width >> 1; h2.height = c.height >> 1;
    const g2 = h2.getContext("2d"); g2.imageSmoothingQuality = "high"; g2.drawImage(c, 0, 0, h2.width, h2.height); c = h2;
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
  t.userData = { tile: [tile[0], tile[1]] }; t.name = "cx-" + name; t.needsUpdate = true;
  return t;
}
// Shapes near an edge are drawn again one tile over, so they wrap: fn(ox, oy) runs for every offset that shows them.
function wrapAt(w, h, x, y, r, fn) {
  for (let j = -1; j <= 1; j++) {
    const oy = j * h; if (y + oy + r < 0 || y + oy - r > h) continue;
    for (let i = -1; i <= 1; i++) { const ox = i * w; if (x + ox + r < 0 || x + ox - r > w) continue; fn(ox, oy); }
  }
}
function walk(R, x, y, a, steps, step, turn) {   // a wandering polyline, for cracks
  const pts = [x, y];
  for (let k = 0; k < steps; k++) { a += (R() - 0.5) * turn; x += Math.cos(a) * step; y += Math.sin(a) * step; pts.push(x, y); }
  return pts;
}
function strokeWrapped(g, pts, w, h) {   // adds a polyline to the current path at all nine tile offsets
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    g.moveTo(pts[0] + i * w, pts[1] + j * h);
    for (let k = 2; k < pts.length; k += 2) g.lineTo(pts[k] + i * w, pts[k + 1] + j * h);
  }
}
const rgb = (r, g, b) => "rgb(" + (r | 0) + "," + (g | 0) + "," + (b | 0) + ")";
function spots(g, R, w, h, n, rMin, rMax, cols, alpha) {   // small round marks: chewing gum, pits, pores
  for (let k = 0; k < n; k++) {
    const x = R() * w, y = R() * h, r = rMin + R() * (rMax - rMin), c = cols[(R() * cols.length) | 0];
    g.fillStyle = rgb(c[0], c[1], c[2]); g.globalAlpha = alpha * (0.6 + 0.4 * R());
    const sx = 1 + (R() - 0.5) * 0.5, rot = R() * Math.PI, rx = r * sx, ry = r / sx, ca = Math.cos(rot) * rx, sa = Math.sin(rot) * rx;
    g.beginPath(); wrapAt(w, h, x, y, r * 1.5, (ox, oy) => { g.moveTo(x + ox + ca, y + oy + sa); g.ellipse(x + ox, y + oy, rx, ry, rot, 0, Math.PI * 2); }); g.fill();
  }
  g.globalAlpha = 1;
}

// ---------- grass: a mown lawn, 4 x 4 m ----------
TX.makers.grass = (o = {}) => {
  if (o.lit) return null;
  // Anything over half a metre stays within a few percent, or the 4 m repeat shows from the city camera.
  const W = 512, N = W * W, S = seedOf("grass", o), R = rng(S + 9);
  const macro = noise(W, W, S + 1, 2, 2, 0.5, 8);       // faint drifts over a metre or two
  const patch = noise(W, W, S + 2, 8, 8, 0.6, 64);      // 30-60 cm: denser and thinner turf, low contrast
  const clump = noise(W, W, S + 3, 32, 32, 0.6, 256);   // tufts and hollows, 5-15 cm
  const fine = noise(W, W, S + 4, 128, 128, 0.7);       // blade-scale grain
  const dry = noise(W, W, S + 5, 16, 16, 0.6, 128);     // small straw-coloured tufts
  const hgt = new Float32Array(N); for (let i = 0; i < N; i++) hgt[i] = clump[i] * 1.2 + fine[i] * 0.7;
  const lit = relief(hgt, W, W, 0.9, 0.55), sp = white(N, S + 6), s = surface(W, W), d = s.d;
  for (let i = 0, p = 0; i < N; i++, p += 4) {
    const c = clump[i], m = macro[i];
    let t = 0.5 + 0.022 * patch[i] + 0.15 * c + 0.1 * fine[i] + 0.012 * m + (sp[i] - 0.5) * 0.2;   // 0 deep shade .. 1 sunlit tips
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    let r, g, b;
    if (t < 0.5) { const k = t * 2; r = 37 + 36 * k; g = 51 + 38 * k; b = 29 + 19 * k; }
    else { const k = t * 2 - 1; r = 73 + 38 * k; g = 89 + 34 * k; b = 48 + 22 * k; }
    const dr = ss(1.5, 2.6, dry[i] + 0.35 * c) * 0.45;
    r += (128 - r) * dr; g += (122 - g) * dr; b += (80 - b) * dr;
    r *= 1 + 0.015 * m; b *= 1 - 0.02 * m;
    const L = lit[i]; d[p] = r * L; d[p + 1] = g * L; d[p + 2] = b * L; d[p + 3] = 255;
  }
  commit(s);
  // blades: short strokes, shaded ones first and sunlit tips last
  const g = s.g, lean = noise(32, 32, S + 7, 2, 2, 0.5);
  g.lineCap = "round"; g.lineWidth = 1;
  for (const [r, gg, b, a, n] of [[30, 44, 22, 0.5, 4200], [52, 70, 34, 0.45, 4200], [76, 96, 46, 0.42, 4000], [102, 118, 58, 0.42, 3200], [124, 124, 78, 0.3, 700], [116, 134, 68, 0.42, 1600]]) {
    g.strokeStyle = rgb(r, gg, b); g.globalAlpha = a; g.beginPath();
    for (let k = 0; k < n; k++) {
      const x = R() * W, y = R() * W, an = lean[((y >> 4) & 31) * 32 + ((x >> 4) & 31)] * 0.9 - Math.PI / 2 + (R() - 0.5) * 2.4;
      const len = 3.5 + R() * 7.5, ex = Math.cos(an) * len, ey = Math.sin(an) * len, bend = (R() - 0.5) * 0.5 * len;
      const cx = ex * 0.5 - Math.sin(an) * bend, cy = ey * 0.5 + Math.cos(an) * bend;
      wrapAt(W, W, x, y, len, (ox, oy) => { g.moveTo(x + ox, y + oy); g.quadraticCurveTo(x + ox + cx, y + oy + cy, x + ox + ex, y + oy + ey); });
    }
    g.stroke();
  }
  g.globalAlpha = 1;
  return finish(s.c, [4, 4], "grass");
};

// ---------- asphalt: worn dense asphalt with a repaired patch and faint cracks, 6 x 6 m ----------
TX.makers.asphalt = (o = {}) => {
  if (o.lit) return null;
  // No outlines and nothing high-contrast bigger than a hand: the tile repeats every 6 m along every street.
  const W = 512, N = W * W, S = seedOf("asphalt", o), R = rng(S + 9);
  const macro = noise(W, W, S + 1, 2, 2, 0.5, 16), mott = noise(W, W, S + 2, 16, 16, 0.6, 256);
  const grain = noise(W, W, S + 3, 128, 128, 0.6), stain = noise(W, W, S + 4, 4, 4, 0.6, 64), wear = noise(W, W, S + 5, 8, 8, 0.55, 64);
  const wn = white(N, S + 6), st = cells(W, W, S + 7, 128, 128, 0.9);   // aggregate stones: candidate sites every 4 px
  const rad = new Float32Array(st.n), lift = new Float32Array(st.n), warm = new Float32Array(st.n);
  for (let k = 0; k < st.n; k++) { rad[k] = R() < 0.45 ? 0.8 + R() * 1.1 : 0; lift[k] = 12 + R() * 30; warm[k] = R() - 0.5; }
  const blob = noise(W, W, S + 8, 2, 2, 0.5, 8);   // a resurfaced area: newer, darker, fewer exposed stones, no hard edge
  const s = surface(W, W), d = s.d, lx = -0.45, ly = -0.55, lz = 0.7;
  for (let y = 0, i = 0, p = 0; y < W; y++) for (let x = 0; x < W; x++, i++, p += 4) {
    const pm = ss(0.9, 1.25, blob[i] + 0.12 * mott[i]);
    let v = 86 * (1 + 0.02 * macro[i] + 0.04 * mott[i] + 0.035 * grain[i] + 0.03 * wear[i]);
    v *= (1 - 0.04 * pm) * (1 - ss(1.4, 2.6, stain[i]) * 0.1);
    const q = wn[i]; if (q < 0.05) v *= 0.8; else if (q > 0.96) v += 9;
    let r = v * 0.995, g = v, b = v * 1.025;
    const k = st.id[i], rr = rad[k] * (1 - 0.35 * pm);
    if (rr > 0) {   // an exposed stone, lit from the upper left; shadowed fines on its far side
      const t = st.f1[i] / rr;
      if (t < 1) {
        const nx = -st.ox[i] / rr, ny = -st.oy[i] / rr, nz = Math.sqrt(1 - t * t) + 0.35, ndl = (nx * lx + ny * ly + nz * lz) / Math.sqrt(nx * nx + ny * ny + nz * nz);
        const a = lift[k] * (0.45 + 0.75 * Math.max(0, ndl)), w = warm[k];
        r += a * (1 + 0.1 * w); g += a; b += a * (1 - 0.08 * w);
      } else if (t < 1.8 && st.ox[i] < 0 && st.oy[i] < 0) { r *= 0.86; g *= 0.86; b *= 0.86; }
    }
    d[p] = r; d[p + 1] = g; d[p + 2] = b; d[p + 3] = 255;
  }
  commit(s);
  const g = s.g; g.lineCap = "round"; g.lineJoin = "round";
  const sealed = walk(R, R() * W, R() * W, R() * Math.PI * 2, 80, 4, 0.3);   // an old sealed crack: a soft darker band
  g.strokeStyle = rgb(44, 44, 46); g.globalAlpha = 0.2; g.lineWidth = 6; g.beginPath(); strokeWrapped(g, sealed, W, W); g.stroke();
  g.globalAlpha = 0.28; g.lineWidth = 2.5; g.beginPath(); strokeWrapped(g, sealed, W, W); g.stroke();
  g.strokeStyle = rgb(30, 30, 32);
  for (let c = 0; c < 4; c++) {   // fine open cracks, uneven: a faint wide pass and a sharper core
    const pts = walk(R, R() * W, R() * W, R() * Math.PI * 2, 20 + R() * 40, 3, 0.9), br = [];
    for (let b = 0; b < 2; b++) { const j = 2 * ((R() * (pts.length / 2)) | 0); br.push(walk(R, pts[j], pts[j + 1], R() * Math.PI * 2, 5 + R() * 12, 2.5, 1.0)); }
    for (const [lw, a] of [[2.2, 0.1], [1, 0.26]]) { g.lineWidth = lw; g.globalAlpha = a; g.beginPath(); strokeWrapped(g, pts, W, W); for (const b of br) strokeWrapped(g, b, W, W); g.stroke(); }
  }
  g.globalAlpha = 1;
  return finish(s.c, [6, 6], "asphalt");
};

// ---------- paving: plaza granite in random courses of mixed slabs, 3 x 3 m ----------
TX.makers.paving = (o = {}) => {
  if (o.lit) return null;
  const W = 512, N = W * W, S = seedOf("paving", o), R = rng(S + 9), M = W / 3, lens = [0.6, 0.75, 0.9, 1.05, 1.2], rows = [];
  let y = 0;
  for (const hm of shuffle([0.6, 0.45, 0.75, 0.6, 0.6], R)) {
    const xs = [0]; let x = 0;
    while (3 - x > 1.35) { const L = lens[(R() * lens.length) | 0]; if (3 - x - L < 0.45) continue; x += L; xs.push(x * M); }
    rows.push({ y0: y * M, y1: (y + hm) * M, off: R() * W, xs }); y += hm;
  }
  rows[rows.length - 1].y1 = W;
  const C = coursed(W, W, rows), pal = [[150, 147, 140], [155, 149, 139], [143, 141, 136], [150, 145, 141], [137, 136, 132], [147, 144, 137]];
  const tone = [], tint = [], dirt = [];
  for (let k = 0; k < C.n; k++) { const c = pal[(R() * pal.length) | 0], b = 0.95 + R() * 0.1; tone.push([c[0] * b, c[1] * b, c[2] * b]); tint.push(R()); dirt.push(R() < 0.25 ? 0.4 + R() * 0.6 : 0); }
  const cloud = noise(W, W, S + 1, 8, 8, 0.6, 128), fine = noise(W, W, S + 2, 128, 128, 0.7), chip = noise(W, W, S + 3, 64, 64, 0.5);
  const grime = noise(W, W, S + 4, 4, 4, 0.55, 64), wn = white(N, S + 5);
  const hgt = new Float32Array(N), jw = 1.1;
  for (let i = 0; i < N; i++) hgt[i] = ss(jw * 0.6, jw + 2.2, C.d[i] + chip[i] * 0.5) * 2.2 + cloud[i] * 0.08;
  const lit = relief(hgt, W, W, 1, 0.5), s = surface(W, W), d = s.d;
  for (let i = 0, p = 0; i < N; i++, p += 4) {
    const k = C.id[i], t = tone[k], dj = C.d[i] + chip[i] * 0.5, q = wn[i];
    let f = 1 + 0.035 * cloud[i] * (0.6 + tint[k]) + 0.03 * fine[i] - ss(0.6, 2.2, grime[i]) * 0.07 - dirt[k] * 0.05 * ss(-0.5, 1.5, cloud[i]);
    if (q < 0.07) f -= 0.2 + q * 2; else if (q > 0.965) f += 0.12;      // mica and quartz flecks
    f -= (1 - ss(jw, jw + 7, dj)) * 0.09;                               // dirt trodden into the edges
    let r = t[0] * f, g = t[1] * f, b = t[2] * f;
    const jm = 1 - ss(jw * 0.5, jw + 0.9, dj); r += (74 - r) * jm; g += (70 - g) * jm; b += (64 - b) * jm;   // the joint
    const L = lit[i]; d[p] = r * L; d[p + 1] = g * L; d[p + 2] = b * L; d[p + 3] = 255;
  }
  commit(s);
  spots(s.g, R, W, W, 26, 1.2, 2.6, [[72, 71, 70], [92, 91, 89], [112, 110, 106]], 0.75);   // flattened chewing gum
  return finish(s.c, [3, 3], "paving");
};

// ---------- sidewalk: poured concrete slabs with tooled joints and a broom finish, 2 x 2 m ----------
TX.makers.sidewalk = (o = {}) => {
  if (o.lit) return null;
  const W = 512, N = W * W, S = seedOf("sidewalk", o), R = rng(S + 9), H2 = W / 2;
  const C = coursed(W, W, [{ y0: 0, y1: H2, off: 0, xs: [0, H2] }, { y0: H2, y1: W, off: 0, xs: [0, H2] }]);
  const tone = [], pal = [[161, 159, 153], [155, 154, 149], [166, 163, 156], [151, 150, 146]];
  for (let k = 0; k < C.n; k++) { const c = pal[k % 4], b = 0.97 + R() * 0.06; tone.push([c[0] * b, c[1] * b, c[2] * b]); }
  const broom = noise(W, W, S + 1, 8, 256, 0.6), press = noise(W, W, S + 7, 4, 4, 0.5, 32), cloud = noise(W, W, S + 2, 4, 4, 0.6, 64), fine = noise(W, W, S + 3, 128, 128, 0.7);
  const grime = noise(W, W, S + 4, 8, 8, 0.6, 128), chip = noise(W, W, S + 5, 64, 64, 0.5), wn = white(N, S + 6);
  const hgt = new Float32Array(N), jw = 1.5;
  for (let i = 0; i < N; i++) hgt[i] = ss(jw * 0.5, jw + 3.5, C.d[i] + chip[i] * 0.4) * 2.4 + broom[i] * 0.02 * ss(jw + 9, jw + 12, C.d[i]);
  const lit = relief(hgt, W, W, 1, 0.5), s = surface(W, W), d = s.d;
  for (let i = 0, p = 0; i < N; i++, p += 4) {
    const t = tone[C.id[i]], dj = C.d[i] + chip[i] * 0.4, edge = ss(jw + 9, jw + 12, dj), q = wn[i];   // edge 0: the smooth tooled margin
    const bm = 0.012 * (0.5 + 0.5 * ss(-1.2, 1.2, press[i]));   // a light broom finish, uneven like a real one
    let f = 1 + 0.03 * cloud[i] + 0.028 * fine[i] + bm * broom[i] * edge + 0.02 * (1 - edge) - ss(0.7, 2.3, grime[i]) * 0.08 + (q - 0.5) * 0.04;
    if (q < 0.015) f -= 0.22; else if (q > 0.99) f += 0.08;
    f -= (1 - ss(jw, jw + 5, dj)) * 0.12;
    let r = t[0] * f, g = t[1] * f, b = t[2] * f;
    const jm = 1 - ss(jw * 0.4, jw + 0.8, dj); r += (82 - r) * jm; g += (80 - g) * jm; b += (76 - b) * jm;
    const L = lit[i]; d[p] = r * L; d[p + 1] = g * L; d[p + 2] = b * L; d[p + 3] = 255;
  }
  commit(s);
  const g = s.g; g.lineCap = "round"; g.strokeStyle = rgb(70, 69, 66); g.globalAlpha = 0.45; g.lineWidth = 1; g.beginPath();   // one hairline crack
  strokeWrapped(g, walk(R, 60 + R() * 120, 40 + R() * 160, 0.3 + R() * 0.9, 45, 3, 0.7), W, W); g.stroke();
  spots(g, R, W, W, 22, 1.3, 2.8, [[78, 77, 75], [96, 95, 92], [114, 112, 108]], 0.7);
  return finish(s.c, [2, 2], "sidewalk");
};

// ---------- stone: dressed ashlar walls (stone, stoneLight, stoneDark), 2.4 x 1.2 m ----------
function ashlar(name, o, cfg) {
  if (o.lit) return null;
  const W = 512, H = 256, N = W * H, S = seedOf(name, o), R = rng(S + 9), M = W / 2.4, rows = [];
  let y = 0, off = R() * W;
  for (const hm of cfg.courses) {
    const xs = [0]; let x = 0;
    while (2.4 - x > cfg.lens[cfg.lens.length - 1] * 1.1) { const L = cfg.lens[(R() * cfg.lens.length) | 0]; if (2.4 - x - L < cfg.lens[0] * 0.8) continue; x += L; xs.push(x * M); }
    rows.push({ y0: y * M, y1: (y + hm) * M, off, xs }); y += hm; off = (off + (0.3 + R() * 0.35) * M) % W;
  }
  rows[rows.length - 1].y1 = H;
  const C = coursed(W, H, rows), tone = [], warm = [], streaky = [];
  for (let k = 0; k < C.n; k++) { tone.push(1 + (R() - 0.5) * cfg.vary); warm.push((R() - 0.5) * 2); streaky.push(R()); }
  const grainA = noise(W, H, S + 1, 32, 16, 0.6), grainB = noise(W, H, S + 2, 128, 64, 0.7), cloud = noise(W, H, S + 3, 4, 2, 0.55, 64);
  const streak = noise(W, H, S + 4, 64, 2, 0.5, 128), chip = noise(W, H, S + 5, 64, 32, 0.6), wn = white(N, S + 6);
  const vein = cfg.veins ? noise(W, H, S + 7, 4, 64, 0.6) : null;   // travertine's horizontal pores
  const hgt = new Float32Array(N), jw = cfg.joint;
  for (let i = 0; i < N; i++) hgt[i] = ss(jw * 0.5, jw + cfg.bevel, C.d[i] + chip[i] * cfg.chip) * 3 + grainA[i] * cfg.rough;
  const lit = relief(hgt, W, H, 1, 0.42), s = surface(W, H), d = s.d, [br, bg, bb] = cfg.base, [mr, mg, mb] = cfg.mortar;
  for (let i = 0, p = 0; i < N; i++, p += 4) {
    const k = C.id[i], dj = C.d[i] + chip[i] * cfg.chip, q = wn[i];
    let f = tone[k] * (1 + 0.04 * grainA[i] + 0.035 * grainB[i] + 0.045 * cloud[i]);
    f -= ss(0.6, 2.2, streak[i] + streaky[k] * 0.6) * cfg.streak;     // rain-washed dirt streaks
    f -= (1 - ss(0, 14, C.b[i])) * 0.06;                               // soot along each block's lower edge
    if (q < cfg.pores) f -= 0.22; else if (q > 0.995) f += 0.06;
    if (vein && vein[i] > 1.7) f -= 0.12 * ss(1.7, 2.3, vein[i]);
    const wv = warm[k] * cfg.hue;
    let r = br * f * (1 + wv), g = bg * f, b = bb * f * (1 - wv * 1.4);
    const jm = 1 - ss(jw * 0.5, jw + 0.8, dj), mf = 1 + 0.06 * grainB[i];
    r += (mr * mf - r) * jm; g += (mg * mf - g) * jm; b += (mb * mf - b) * jm;
    const L = lit[i]; d[p] = r * L; d[p + 1] = g * L; d[p + 2] = b * L; d[p + 3] = 255;
  }
  commit(s);
  if (cfg.lichen) spots(s.g, R, W, H, cfg.lichen, 0.8, 2.2, [[128, 130, 112], [96, 98, 86], [150, 146, 120]], 0.5);
  return finish(s.c, [2.4, 1.2], name);
}
TX.makers.stone = (o = {}) => ashlar("stone", o, { courses: [0.4, 0.4, 0.4], lens: [0.6, 0.8, 0.9, 1.0, 1.2], base: [164, 155, 137], mortar: [150, 145, 134],
  vary: 0.08, hue: 0.02, joint: 1.6, bevel: 2.6, chip: 1.0, rough: 0.12, streak: 0.07, pores: 0.02, lichen: 26 });
TX.makers.stoneLight = (o = {}) => ashlar("stoneLight", o, { courses: [0.6, 0.6], lens: [0.9, 1.1, 1.2, 1.5], base: [196, 188, 171], mortar: [178, 172, 160],
  vary: 0.07, hue: 0.02, joint: 1.2, bevel: 2.0, chip: 0.6, rough: 0.06, streak: 0.05, pores: 0.008, veins: true, lichen: 0 });
TX.makers.stoneDark = (o = {}) => ashlar("stoneDark", o, { courses: [0.3, 0.3, 0.3, 0.3], lens: [0.45, 0.6, 0.75, 0.9], base: [102, 98, 92], mortar: [82, 80, 76],
  vary: 0.16, hue: 0.035, joint: 1.6, bevel: 3.4, chip: 1.6, rough: 0.35, streak: 0.09, pores: 0.03, lichen: 40 });

// ---------- gravel: loose crushed stone, 2 x 2 m ----------
TX.makers.gravel = (o = {}) => {
  if (o.lit) return null;
  const W = 512, N = W * W, S = seedOf("gravel", o), R = rng(S + 9);
  const big = cells(W, W, S + 1, 52, 52, 0.95), small = cells(W, W, S + 2, 104, 104, 0.95), warp = noise(W, W, S + 3, 64, 64, 0.6), speck = noise(W, W, S + 4, 256, 256, 0.6);
  const pal = [[160, 156, 148], [148, 138, 122], [126, 124, 120], [176, 170, 158], [110, 106, 100], [144, 126, 106], [96, 94, 92], [168, 160, 146]];
  const att = n => { const a = []; for (let k = 0; k < n; k++) { const c = pal[(R() * pal.length) | 0], b = 0.88 + R() * 0.24; a.push([c[0] * b, c[1] * b, c[2] * b, 0.58 + R() * 0.3]); } return a; };
  const A = att(big.n), B = att(small.n), s = surface(W, W), d = s.d, lx = -0.45, ly = -0.55, lz = 0.7;
  for (let i = 0, p = 0; i < N; i++, p += 4) {
    const a = A[big.id[i]], rb = big.cw * a[3], tb = big.f1[i] / rb * (1 + 0.16 * warp[i]);
    const c = B[small.id[i]], rs = small.cw * c[3], ts = small.f1[i] / rs * (1 + 0.2 * warp[i]);
    const hb = tb < 1 ? Math.sqrt(1 - tb * tb) : 0, hs = ts < 1 ? Math.sqrt(1 - ts * ts) * 0.55 : 0;
    let r, g, b;
    if (hb <= 0 && hs <= 0) { const k = 0.85 + 0.15 * speck[i]; r = 58 * k; g = 54 * k; b = 49 * k; }   // shadowed fines between stones
    else {
      const useB = hb >= hs, col = useB ? a : c, rr = useB ? rb : rs, h = useB ? hb : hs * 1.8;
      const nx = -(useB ? big.ox[i] : small.ox[i]) / rr, ny = -(useB ? big.oy[i] : small.oy[i]) / rr, nz = Math.max(h, 0.35) * 1.6;
      const ndl = (nx * lx + ny * ly + nz * lz) / Math.sqrt(nx * nx + ny * ny + nz * nz);
      const sh = (0.42 + 0.68 * Math.max(0, ndl)) * (useB ? 1 : 0.82) * (0.62 + 0.38 * ss(0, 0.45, h)) * (1 + 0.07 * speck[i]);
      r = col[0] * sh; g = col[1] * sh; b = col[2] * sh;
    }
    d[p] = r; d[p + 1] = g; d[p + 2] = b; d[p + 3] = 255;
  }
  commit(s);
  return finish(s.c, [2, 2], "gravel");
};

// ---------- dirt: compacted earth with grit and a faint dry crackle, 3 x 3 m ----------
TX.makers.dirt = (o = {}) => {
  if (o.lit) return null;
  const W = 512, N = W * W, S = seedOf("dirt", o), R = rng(S + 9);
  const macro = noise(W, W, S + 1, 2, 2, 0.55, 16), mid = noise(W, W, S + 2, 16, 16, 0.6, 128), fine = noise(W, W, S + 3, 128, 128, 0.75);
  const damp = noise(W, W, S + 4, 4, 4, 0.6, 64), crk = cells(W, W, S + 5, 16, 16, 0.9), grit = cells(W, W, S + 6, 64, 64, 0.95), wn = white(N, S + 7);
  const gr = []; for (let k = 0; k < grit.n; k++) gr.push(R() < 0.3 ? 0.18 + R() * 0.25 : 0);
  const gc = []; for (let k = 0; k < grit.n; k++) { const b = 0.9 + R() * 0.35; gc.push(R() < 0.5 ? [150 * b, 140 * b, 124 * b] : [126 * b, 110 * b, 92 * b]); }
  const hgt = new Float32Array(N);
  for (let i = 0; i < N; i++) { const t = grit.f1[i] / (grit.cw * (gr[grit.id[i]] || 0.01)); hgt[i] = mid[i] * 1.1 + fine[i] * 0.6 + (t < 1 ? Math.sqrt(1 - t * t) * 2.2 : 0) - (1 - ss(0, 1.6, crk.f2[i] - crk.f1[i])) * 1.2; }
  const lit = relief(hgt, W, W, 1, 0.5), s = surface(W, W), d = s.d;
  for (let i = 0, p = 0; i < N; i++, p += 4) {
    let f = 1 + 0.06 * macro[i] + 0.06 * mid[i] + 0.06 * fine[i] + (wn[i] - 0.5) * 0.1;
    const dm = ss(0.3, 1.8, damp[i]) * 0.16;                     // damper, darker earth
    let r = 118 * f * (1 - dm), g = 101 * f * (1 - dm * 1.05), b = 80 * f * (1 - dm * 1.1);
    const cr = (1 - ss(0.2, 1.8, crk.f2[i] - crk.f1[i])) * ss(-0.2, 0.8, mid[i]) * 0.35; r *= 1 - cr; g *= 1 - cr; b *= 1 - cr;
    const gk = grit.id[i], t = grit.f1[i] / (grit.cw * (gr[gk] || 0.01));
    if (t < 1) { const c = gc[gk], m = 1 - ss(0.7, 1, t); r += (c[0] - r) * m; g += (c[1] - g) * m; b += (c[2] - b) * m; }
    const L = lit[i]; d[p] = r * L; d[p + 1] = g * L; d[p + 2] = b * L; d[p + 3] = 255;
  }
  commit(s);
  return finish(s.c, [3, 3], "dirt");
};

// ---------- concrete: plain cast concrete with cement clouds and bug holes, 2 x 2 m ----------
TX.makers.concrete = (o = {}) => {
  if (o.lit) return null;
  const W = 512, N = W * W, S = seedOf("concrete", o), R = rng(S + 9);
  const macro = noise(W, W, S + 1, 2, 2, 0.5, 16), cloud = noise(W, W, S + 2, 8, 8, 0.6, 128), fine = noise(W, W, S + 3, 64, 64, 0.65);
  const grain = noise(W, W, S + 4, 256, 256, 0.5), stain = noise(W, W, S + 5, 4, 4, 0.6, 64), wn = white(N, S + 6);
  const hgt = new Float32Array(N); for (let i = 0; i < N; i++) hgt[i] = cloud[i] * 0.25 + fine[i] * 0.2 + grain[i] * 0.12;
  const lit = relief(hgt, W, W, 1, 0.5), s = surface(W, W), d = s.d;
  for (let i = 0, p = 0; i < N; i++, p += 4) {
    let f = 1 + 0.02 * macro[i] + 0.026 * cloud[i] + 0.03 * fine[i] + 0.035 * grain[i] - ss(1.1, 2.4, stain[i]) * 0.08 + (wn[i] - 0.5) * 0.05;
    if (wn[i] < 0.004) f -= 0.3;
    const L = lit[i] * f; d[p] = 152 * L; d[p + 1] = 151 * L; d[p + 2] = 146 * L; d[p + 3] = 255;
  }
  commit(s);
  const g = s.g;
  spots(g, R, W, W, 160, 0.8, 2.2, [[96, 95, 92], [110, 109, 105]], 0.8);   // bug holes
  g.lineCap = "round"; g.strokeStyle = rgb(92, 91, 88); g.globalAlpha = 0.35; g.lineWidth = 1; g.beginPath();
  strokeWrapped(g, walk(R, R() * W, R() * W, R() * Math.PI * 2, 40, 3, 0.8), W, W); g.stroke(); g.globalAlpha = 1;
  return finish(s.c, [2, 2], "concrete");
};

// ---------- bark: furrowed tree bark with ridges and lichen, 0.8 x 1.6 m ----------
TX.makers.bark = (o = {}) => {
  if (o.lit) return null;
  // Long plates (elongated cells) split by wavy fissures, with rough, striated plate faces.
  const W = 256, H = 512, N = W * H, S = seedOf("bark", o), R = rng(S + 9);
  const pc = cells(W, H, S + 1, 10, 4, 0.85), edge = new Float32Array(N);
  for (let i = 0; i < N; i++) edge[i] = pc.f2[i] - pc.f1[i];
  const wx = noise(W, H, S + 2, 8, 8, 0.5, 64), wy = noise(W, H, S + 3, 16, 4, 0.5, 64), stri = noise(W, H, S + 4, 64, 4, 0.6);
  const fine = noise(W, H, S + 5, 128, 128, 0.7), lich = noise(W, H, S + 6, 8, 8, 0.6, 128), wn = white(N, S + 7);
  const tone = new Float32Array(pc.n); for (let k = 0; k < pc.n; k++) tone[k] = 0.86 + R() * 0.24;
  const hv = new Float32Array(N), fis = new Float32Array(N), pid = new Int32Array(N);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    const sx = x + wx[i] * 5, sy = y + wy[i] * 9, e = sample(edge, W, H, sx, sy);
    const xi = ((Math.round(sx) % W) + W) % W, yi = ((Math.round(sy) % H) + H) % H;
    pid[i] = pc.id[yi * W + xi];
    fis[i] = 1 - ss(1.2, 6.5 + fine[i] * 1.2, e);
    hv[i] = (1 - fis[i]) * (0.35 + 0.65 * ss(0, 14, e)) + stri[i] * 0.07 + fine[i] * 0.04;
  }
  const lit = relief(hv, W, H, 4, 0.4), s = surface(W, H), d = s.d;
  for (let i = 0, p = 0; i < N; i++, p += 4) {
    const k = fis[i], t = tone[pid[i]], f = 1 + 0.07 * fine[i] + 0.06 * stri[i] + (wn[i] - 0.5) * 0.08;
    let r = 114 * t, g = 103 * t, b = 90 * t;
    const inner = ss(0.2, 0.7, k) * (1 - ss(0.75, 1, k));   // reddish inner bark at the fissure walls
    r += (78 - r) * inner * 0.6; g += (58 - g) * inner * 0.6; b += (42 - b) * inner * 0.6;
    const deep = ss(0.55, 1, k) * 0.85; r += (34 - r) * deep; g += (28 - g) * deep; b += (23 - b) * deep;
    const lm = ss(0.9, 1.9, lich[i]) * (1 - k) * 0.55;   // grey-green lichen on the plates
    r += (132 - r) * lm; g += (137 - g) * lm; b += (115 - b) * lm;
    const L = lit[i] * f; d[p] = r * L; d[p + 1] = g * L; d[p + 2] = b * L; d[p + 3] = 255;
  }
  commit(s);
  return finish(s.c, [0.8, 1.6], "bark");
};

// ---------- leaves: foliage clumps for crowns and hedges, 2 x 2 m ----------
// Opaque by default: the gaps between clumps show leaves deep inside the crown, in shadow, so it works as a plain map.
// get("leaves", { alpha: true }) is the cut-out version: the same clumps with transparent black gaps, for alphaTest.
TX.makers.leaves = (o = {}) => {
  if (o.lit) return null;
  const W = 512, S = seedOf("leaves", o), R = rng(S + 9), dens = noise(64, 64, S + 1, 8, 8, 0.55, 64), s = surface(W, W), g = s.g;
  const pal = [[52, 70, 32], [64, 84, 38], [78, 98, 44], [90, 108, 52], [60, 80, 44], [102, 112, 58], [70, 90, 50]];
  if (o.alpha !== true) {
    const Rd = rng(S + 31);
    g.fillStyle = "rgb(19,27,14)"; g.fillRect(0, 0, W, W);
    for (let c = 0; c < 3; c++) {
      const [pr, pg, pb] = pal[c * 2]; g.fillStyle = rgb(pr * 0.4, pg * 0.4, pb * 0.4); g.beginPath();
      for (let k = 0; k < 680; k++) {
        const x = Rd() * W, y = Rd() * W, rx = 5.2 + Rd() * 5.2, ry = 2.3 + Rd() * 2.5, rot = Rd() * Math.PI;
        wrapAt(W, W, x, y, rx, (ox, oy) => { g.moveTo(x + ox + rx * Math.cos(rot), y + oy + rx * Math.sin(rot)); g.ellipse(x + ox, y + oy, rx, ry, rot, 0, Math.PI * 2); });
      }
      g.fill();
    }
  }
  const layers = [[3300, 0.58, -1.05], [2550, 0.8, -0.35], [1800, 1.0, 0.35]];   // leaves per layer, brightness, density needed: about 80% cover
  for (const [n, lum, need] of layers) {
    const shade = [], leafs = [];
    for (let k = 0; k < n * 3 && leafs.length < n; k++) {
      const x = R() * W, y = R() * W, dv = dens[((y >> 3) & 63) * 64 + ((x >> 3) & 63)];
      if (dv + (R() - 0.5) * 0.8 < need) continue;
      leafs.push([x, y, 5.2 + R() * 5.2, 2.3 + R() * 2.5, R() * Math.PI, (R() * pal.length) | 0, 0.85 + R() * 0.3]);
    }
    g.fillStyle = "rgb(12,18,8)"; g.globalAlpha = 0.5; g.beginPath();   // soft shadow the layer casts on the one below
    for (const [x, y, rx, ry, rot] of leafs) wrapAt(W, W, x + 1.5, y + 2.5, rx, (ox, oy) => { const cx = x + ox + 1.5, cy = y + oy + 2.5; g.moveTo(cx + rx * Math.cos(rot), cy + rx * Math.sin(rot)); g.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2); });
    g.fill(); g.globalAlpha = 1;
    for (let c = 0; c < pal.length; c++) {
      for (const half of [0, 1]) {
        const [pr, pg, pb] = pal[c], k = lum * (half ? 1.12 : 0.92);
        g.fillStyle = rgb(pr * k, pg * k, pb * k); g.beginPath();
        for (const [x, y, rx, ry, rot, ci, b] of leafs) {
          if (ci !== c) continue;
          if (half && b < 1) continue;   // about half the leaves catch the light on their upper side
          const ax = half ? -Math.sin(rot) * ry * 0.35 : 0, ay = half ? Math.cos(rot) * ry * 0.35 - ry * 0.2 : 0;
          wrapAt(W, W, x, y, rx, (ox, oy) => { const cx = x + ox + ax, cy = y + oy + ay, rr = half ? rx * 0.8 : rx, qq = half ? ry * 0.55 : ry; g.moveTo(cx + rr * Math.cos(rot), cy + rr * Math.sin(rot)); g.ellipse(cx, cy, rr, qq, rot, 0, Math.PI * 2); });
        }
        g.fill();
      }
    }
  }
  return finish(s.c, [2, 2], o.alpha === true ? "leaves:alpha" : "leaves");
};
