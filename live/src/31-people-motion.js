// 31-people-motion.js: CX.people.pose, how the people move (see CONTRACT.md, "CX.people").
// Seated at the desk: hips on the seat, thighs forward, shins down to flat feet, forearms on the desk and fingers
// typing in bursts while working; breathing, idle shifts and head turns otherwise. Away from the desk: a gait whose
// feet are planted on the ground and stepped, not slid: a standing stance with weight shifts, a walk (1.6 m/s) and a
// jog (4.2 m/s) with opposite arm swing, knee bend, heel strike, heel-off and the bob that falls out of the leg
// geometry, and small turning steps while the page spins the person on the spot. A raised hand while waiting.
// Sitting and standing blend through o.sit (0.4 s). Every frame is pure math: all state lives in one object per
// person, made on first use. Uses only CONTRACT.md's joints (plus j.ankleL / j.ankleR when the body has them) and
// o.sit, home, grp, trip, seed.
const CX = window.CX = window.CX || {};
const P = CX.people = CX.people || {};

const PI = Math.PI, TAU = PI * 2;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const wrap = a => { a = (a + PI) % TAU; if (a < 0) a += TAU; return a - PI; };
const num = (v, d) => (typeof v === "number" && isFinite(v)) ? v : d;

// The pose as numbers: av height, hips, spine, head, then per leg (hip x y z, knee, ankle pitch, ankle yaw) and per
// arm (shoulder x y z, elbow, hand x y z).
const AVY = 0, HX = 1, HY = 2, HRX = 3, HRY = 4, HRZ = 5, TRX = 6, TRY = 7, TRZ = 8, NRX = 9, NRY = 10, HDX = 11, HDY = 12, HDZ = 13,
  LEG = [14, 20], ARM = [26, 33], NDOF = 40;
// The shoe about the ankle (ankle-local): the heel 6.5 cm behind; it rolls off near the toe, 19 cm ahead.
const HEEL = 0.065, TOE = 0.19;

function init(o) {
  const j = o.j, av = o.av, hands = o.hands || [];
  const S = {
    A: new Float32Array(NDOF), B: new Float32Array(NDOF), V: new Float32Array(NDOF), D: new Float32Array(3),
    hipY: num(j.hips && j.hips.position.y, 0.92), torsoY: num(j.torso && j.torso.position.y, 0.1),
    hipX: Math.abs(num(j.hipL && j.hipL.position.x, 0.1)) || 0.1,
    thigh: Math.abs(num(j.kneeL && j.kneeL.position.y, -0.45)) || 0.45,
    upper: Math.abs(num(j.elL && j.elL.position.y, -0.29)) || 0.29,
    shX: [0, 0], shY: [0, 0], shZ: [0, 0], fore: 0.25,
    px: av.position.x, pz: av.position.z, ry: av.rotation.y, v: 0, vx: 0, vz: 0, w: 0,
    phase: 0.45, H: 0, wk: 0, raise: 0,
    feet: [0, 1].map(() => ({ x: 0, z: 0, sx: 0, sz: 0, tx: 0, tz: 0, nx: 0, nz: 0, swing: false, ph0: 0, u: 0, psi: 0, psi0: 0,
      landT: 1, yaw0: 0, tw: 0, tw0: 0, lx: 0, lz: 0, p: 0, ax: 0, ay: 0, az: 0 })),
  };
  S.shin = j.ankleL ? (Math.abs(num(j.ankleL.position.y, -0.39)) || 0.39) : Math.max(0.3, S.hipY - S.thigh);
  S.ankleH = j.ankleL ? Math.max(0, S.hipY - S.thigh - S.shin) : 0;
  S.footX = S.hipX * 1.08;
  [j.shL, j.shR].forEach((sh, i) => { if (!sh) return; S.shX[i] = sh.position.x; S.shY[i] = sh.position.y; S.shZ[i] = sh.position.z; sh.rotation.order = "XZY"; });
  if (hands[0] && hands[0].parent === j.elL) S.fore = Math.abs(hands[0].position.y) || 0.25;
  for (const h of hands) if (h) h.rotation.order = "YXZ";
  for (const a of [j.ankleL, j.ankleR, j.neck, j.head]) if (a) a.rotation.order = "YXZ";
  S.legJ = [[j.hipL, j.kneeL, j.ankleL], [j.hipR, j.kneeR, j.ankleR]];
  S.armJ = [[j.shL, j.elL, hands[0]], [j.shR, j.elR, hands[1]]];
  replant(o, S);
  o._pm = S;
  return S;
}

// Both feet back on their neutral spots under the hips (parent space), the gait clock parked.
function replant(o, S) {
  const av = o.av, sc = av.scale.x || 1, cr = Math.cos(av.rotation.y), sr = Math.sin(av.rotation.y);
  for (let i = 0; i < 2; i++) {
    const F = S.feet[i], lx = (i ? -1 : 1) * S.footX * sc;
    F.x = F.nx = av.position.x + lx * cr; F.z = F.nz = av.position.z - lx * sr;
    F.swing = false; F.psi = 0; F.landT = 1; F.u = 0; F.yaw0 = av.rotation.y; F.tw = 0;
  }
  S.phase = 0.45; S.H = S.hipY;
}

function liftFoot(F, ph0) {
  if (F.swing) return;
  F.swing = true; F.ph0 = ph0; F.u = 0; F.sx = F.x; F.sz = F.z; F.psi0 = F.psi; F.tw0 = F.tw;
}

// Two-bone leg in the hip's frame: hip-to-ankle (dx, dy, dz). Fills hip x / y / z, knee, and the ankle pitch that
// leaves the foot at pitch psi.
function legIK(S, dx, dy, dz, roll, psi, A, b) {
  const a = S.thigh, c = S.shin;
  let d2 = dx * dx + dy * dy + dz * dz, d = Math.sqrt(d2);
  const dmax = (a + c) * 0.9995;
  if (d > dmax) { const k = dmax / d; dx *= k; dy *= k; dz *= k; d = dmax; d2 = d * d; }
  const knee = Math.acos(clamp((d2 - a * a - c * c) / (2 * a * c), -1, 1));
  const p = a + c * Math.cos(knee), q = c * Math.sin(knee);
  const gam = Math.asin(clamp(dx / p, -1, 1));
  const th = wrap(Math.atan2(dz, dy) - Math.atan2(-q, -p * Math.cos(gam)));
  A[b] = th; A[b + 1] = 0; A[b + 2] = gam - roll; A[b + 3] = knee; A[b + 4] = psi - th - knee;
}

// Two-bone arm for a shoulder of rotation order XZY: shoulder-to-wrist (dx, dy, dz) in the shoulder's parent frame;
// `twist` turns the elbow's plane about the upper arm. Fills shoulder x / y / z and the elbow.
function armIK(S, dx, dy, dz, twist, A, b) {
  const a = S.upper, c = S.fore;
  let d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const dmax = (a + c) * 0.999, dmin = Math.abs(a - c) + 0.05;
  if (d > dmax || d < dmin) { const k = (d > dmax ? dmax : dmin) / Math.max(d, 1e-6); dx *= k; dy *= k; dz *= k; d *= k; }
  const e = Math.acos(clamp((d * d - a * a - c * c) / (2 * a * c), -1, 1));
  const p = a + c * Math.cos(e), q = c * Math.sin(e), st = Math.sin(twist), ct = Math.cos(twist);
  const gam = Math.asin(clamp(dx / Math.hypot(p, q * st), -1, 1)) - Math.atan2(q * st, p);
  const y1 = q * st * Math.sin(gam) - p * Math.cos(gam), z1 = q * ct;
  A[b] = wrap(Math.atan2(dz, dy) - Math.atan2(z1, y1)); A[b + 1] = twist; A[b + 2] = gam; A[b + 3] = -e;
}

// An av-local point in the frame of shoulder i, through the hips (position only, as in the seated pose) and the torso
// (rotation order XYZ). Result in S.D.
function toShoulder(S, B, i, x, y, z) {
  y -= B[HY] + S.torsoY; x -= B[HX];
  let c = Math.cos(-B[TRX]), s = Math.sin(-B[TRX]), t = y * c - z * s; z = y * s + z * c; y = t;
  c = Math.cos(-B[TRY]); s = Math.sin(-B[TRY]); t = x * c + z * s; z = -x * s + z * c; x = t;
  c = Math.cos(-B[TRZ]); s = Math.sin(-B[TRZ]); t = x * c - y * s; y = x * s + y * c; x = t;
  S.D[0] = x - S.shX[i]; S.D[1] = y - S.shY[i]; S.D[2] = z - S.shZ[i];
}

function raisedHand(A, k, t, seed) {   // the right arm up, palm forward, a small living sway
  if (k <= 0.001) return;
  const b = ARM[1];
  A[b] = lerp(A[b], -2.72 + 0.04 * Math.sin(t * 1.7 + seed), k); A[b + 1] = lerp(A[b + 1], 0, k); A[b + 2] = lerp(A[b + 2], -0.2, k);
  A[b + 3] = lerp(A[b + 3], -0.42 + 0.1 * Math.sin(t * 2.3 + seed), k);
  A[b + 4] = lerp(A[b + 4], 0, k); A[b + 5] = lerp(A[b + 5], 1.45, k); A[b + 6] = lerp(A[b + 6], 0.06, k);
}

// ---------- standing, walking and jogging ----------
function standPose(o, S, t, dt, ground) {
  const A = S.A, av = o.av, sc = av.scale.x || 1, seed = o.seed || 0, feet = S.feet;
  const ax = av.position.x, az = av.position.z, ry = av.rotation.y, cr = Math.cos(ry), sr = Math.sin(ry);
  const v = S.v / sc, run = sstep(2.3, 3.4, v), gait = sstep(0.05, 0.45, v);
  // stride timing: a brisk walk takes ~2.2 steps a second with feet down 58% of the time; a jog ~2.9 with flight
  const beta = lerp(0.58, 0.31, run), asym = lerp(0.12, 0.22, run);
  const f = Math.max(0.85, lerp(0.62 + 0.31 * v, 1.2 + 0.06 * v, run));
  const swingT = (1 - beta) / f, stanceT = beta / f;

  // neutral spots; does anything need stepping? (moving, turning, or a foot out of place or left behind)
  const still = v < 0.06 && S.w < 0.3;
  let need = !still, lag = 0;
  for (let i = 0; i < 2; i++) {
    const F = feet[i], lx = (i ? -1 : 1) * S.footX * sc;
    F.nx = ax + lx * cr; F.nz = az - lx * sr;
    if (F.swing) continue;
    const ex = F.x - F.nx, ez = F.z - F.nz;
    if (ex * ex + ez * ez > 0.0036 * sc * sc || Math.abs(wrap(F.yaw0 - ry)) > 0.35) need = true;
    lag = Math.max(lag, -(((F.x - ax) * sr + (F.z - az) * cr) / sc) - lerp(0.47, 0.68, run));
  }
  // the gait clock: runs while there is stepping to do (faster when a foot is being left behind), parks in double support
  if (need || feet[0].swing || feet[1].swing) {
    const p0 = S.phase, p1 = p0 + f * (1 + 8 * Math.max(0, lag)) * dt; S.phase = p1;
    for (let i = 0; i < 2; i++) {
      const off = i ? 0.5 : 0, F = feet[i];
      if (Math.floor(p1 - off) > Math.floor(p0 - off)) {
        const ex = F.x - F.nx, ez = F.z - F.nz, settled = ex * ex + ez * ez < 0.0009 * sc * sc && Math.abs(wrap(F.yaw0 - ry)) < 0.12;
        if (!(still && settled)) liftFoot(F, Math.floor(p1 - off) + off);
      }
    }
    if (S.phase > 1e4) S.phase -= 1e4;
  }
  // each foot: swing toward a landing spot ahead of the body, or stay planted where it landed
  let comp = 0;
  for (let i = 0; i < 2; i++) {
    const F = feet[i];
    if (!F.swing && lag > 0.32 && -(((F.x - ax) * sr + (F.z - az) * cr) / sc) > lerp(0.47, 0.68, run) + 0.32) liftFoot(F, S.phase);   // too far behind: step now
    let fx = F.x, fz = F.z, lift = 0, psi = 0;
    if (F.swing) {
      const u = clamp01((S.phase - F.ph0) / (1 - beta)), lead = (1 - u) * swingT + stanceT * (0.5 - asym);
      F.tx = F.nx + S.vx * lead; F.tz = F.nz + S.vz * lead;
      if (u >= 1) { F.swing = false; F.x = F.tx; F.z = F.tz; F.landT = 0; F.yaw0 = ry; F.tw = 0; fx = F.x; fz = F.z; }
      else {
        F.u = u; const e = u * u * (3 - 2 * u);
        fx = F.sx + (F.tx - F.sx) * e; fz = F.sz + (F.tz - F.sz) * e;
        const step = Math.hypot(F.tx - F.sx, F.tz - F.sz) / sc;
        lift = Math.min(lerp(0.085, 0.2, run), 0.02 + 0.12 * step) * Math.sin(PI * u);
        psi = lerp(F.psi0, lerp(-0.2 * gait, 0.05, run), sstep(0, 0.8, u));
        F.tw = F.tw0 * (1 - e);
      }
    }
    const rx = fx - ax, rz = fz - az, lx = (rx * cr - rz * sr) / sc, lz = (rx * sr + rz * cr) / sc;
    if (!F.swing) {
      F.landT += dt;
      // heel strike just after landing, heel-off once the foot is well behind the hips
      const heel = lerp(0.62, 1.0, run) * gait * sstep(lerp(-0.1, -0.02, run), lerp(-0.42, -0.5, run), lz);
      const strike = -0.2 * gait * (1 - run) * (1 - sstep(0, 0.11, F.landT));
      psi = heel + strike; F.psi = psi;
      F.tw = clamp(wrap(F.yaw0 - ry), -0.8, 0.8);   // a planted foot keeps its heading while the body turns
      comp = Math.max(comp, Math.sin(PI * clamp01(F.landT / stanceT)));
    }
    if (!(S.ankleH > 0)) psi = 0;
    const h = S.ankleH, cp = Math.cos(psi), sp = Math.sin(psi);
    F.lx = lx; F.lz = lz; F.p = psi; F.ax = lx;
    if (psi >= 0) { F.ay = lift + h * cp + TOE * sp; F.az = lz + TOE + h * sp - TOE * cp; }       // rolling over the toe
    else { F.ay = lift + h * cp - HEEL * sp; F.az = lz - HEEL + h * sp + HEEL * cp; }              // rocking on the heel
  }

  // hips: a weight shift over the standing foot, as high as the planted legs allow, a little crouch in a jog
  const sway = (1 - gait) * 0.022 * Math.sin(t * 0.42 + seed) + gait * (1 - run) * 0.014 * Math.cos(TAU * (S.phase - 0.71));
  const roll = sway * 1.5, L = (S.thigh + S.shin) * 0.997;
  let H = S.hipY - 0.006 - 0.012 * gait - run * (0.03 + 0.05 * comp) - (1 - gait) * 0.006 * (1 + Math.sin(t * 0.42 + seed + 1.6));
  for (let i = 0; i < 2; i++) {
    const F = feet[i];
    if (F.swing && F.u < 0.75) continue;
    const side = i ? -1 : 1, jx = sway + side * S.hipX * Math.cos(roll), jy = side * S.hipX * Math.sin(roll);
    const ddx = F.ax - jx, lim = F.ay - jy + Math.sqrt(Math.max(0, L * L - ddx * ddx - F.az * F.az));
    H = Math.min(H, lim + (F.swing ? (1 - sstep(0.75, 1, F.u)) * 0.12 : 0));
  }
  H = Math.max(H, S.hipY - lerp(0.085, 0.13, run));   // never a squat: a foot out of reach straightens its leg instead
  S.H = H < S.H ? H : S.H + (H - S.H) * Math.min(1, dt * 12);
  A[AVY] = ground; A[HX] = sway; A[HY] = S.H; A[HRX] = 0; A[HRY] = 0; A[HRZ] = roll;
  for (let i = 0; i < 2; i++) {
    const F = feet[i], side = i ? -1 : 1, b = LEG[i];
    legIK(S, F.ax - (sway + side * S.hipX * Math.cos(roll)), F.ay - (S.H + side * S.hipX * Math.sin(roll)), F.az, roll, F.p, A, b);
    A[b + 5] = F.tw + side * 0.08;   // slight toe-out
  }

  // upper body: lean into the pace, shoulders counter the hips, arms swing with the opposite foot
  const zl = feet[0].lz, zr = feet[1].lz, breathe = 0.008 * Math.sin(t * 1.45 + seed);
  A[TRX] = 0.02 + 0.015 * gait + 0.13 * run + breathe; A[TRY] = 0.15 * (zl - zr) * gait; A[TRZ] = -roll * 0.7;
  const look = (1 - gait) * (0.5 * Math.sin(t * 0.29 + seed * 1.3) + 0.22 * Math.sin(t * 0.71 + seed * 2.1)) + gait * 0.07 * Math.sin(t * 0.5 + seed);
  A[NRX] = -A[TRX] * 0.45; A[NRY] = look * 0.35 - A[TRY] * 0.4;
  A[HDX] = -A[TRX] * 0.35 + (1 - gait) * 0.05 * Math.sin(t * 0.37 + seed) - 0.1 * S.raise; A[HDY] = look * 0.65 - A[TRY] * 0.5; A[HDZ] = -A[TRZ] * 0.5;
  const kArm = lerp(0.8, 1.15, run) * gait;
  for (let i = 0; i < 2; i++) {
    const b = ARM[i], side = i ? -1 : 1, sw = clamp(-kArm * (i ? zl : zr), -0.75, 0.6) + (1 - gait) * 0.03 * Math.sin(t * 0.6 + seed + i * 2);
    A[b] = sw - 0.03 * run; A[b + 1] = 0; A[b + 2] = side * (0.035 + 0.08 * run);
    A[b + 3] = lerp(-0.12 - 0.32 * Math.max(0, -sw) * gait, -1.45 + 0.3 * sw, run);
    A[b + 4] = 0; A[b + 5] = 0; A[b + 6] = -side * (0.06 + 0.25 * run);
  }
  raisedHand(A, S.raise, t, seed);
}

// ---------- seated at the desk ----------
function seatPose(o, S, t) {
  const B = S.B, seed = o.seed || 0, sc = o.av.scale.x || 1, wk = S.wk, idle = 1 - wk;
  const home = o.home, hz = home ? home.z : -0.2, hy = home ? home.y : -0.4;
  B[AVY] = -0.4; B[HX] = 0; B[HY] = S.hipY; B[HRX] = 0; B[HRY] = 0; B[HRZ] = 0;
  // legs: shins at an angle phi, and the thigh angle that puts the flat feet exactly on the floor
  const reach = S.hipY - 0.4 / sc - S.ankleH, fid = idle * 0.12 * Math.sin(t * 0.19 + seed * 2.3);
  for (let i = 0; i < 2; i++) {
    const b = LEG[i], side = i ? -1 : 1;
    const phi = -0.14 - 0.08 * Math.sin(seed * 3.7 + i * 1.3) + (i ? fid : -fid * 0.6);
    const th = -Math.acos(clamp((reach - S.shin * Math.cos(phi)) / S.thigh, -1, 1));
    B[b] = th; B[b + 1] = 0; B[b + 2] = side * (0.06 + 0.025 * Math.sin(seed * 1.9)); B[b + 3] = phi - th; B[b + 4] = -phi; B[b + 5] = side * 0.12;
  }
  // spine: lean toward the screen while working, upright and shifting while idle, always breathing
  const breathe = 0.011 * Math.sin(t * 1.45 + seed);
  B[TRX] = 0.03 + 0.12 * wk + breathe + idle * 0.025 * Math.sin(t * 0.13 + seed);
  B[TRY] = idle * 0.06 * Math.sin(t * 0.11 + seed * 1.4); B[TRZ] = idle * 0.025 * Math.sin(t * 0.17 + seed * 1.7) + 0.03 * S.raise;
  // head: eyes on the monitor (desk-local (0, 1.12, 0.5)) while working, looking about otherwise
  const eyeY = S.hipY + S.torsoY + 0.6 * Math.cos(B[TRX]), eyeZ = 0.6 * Math.sin(B[TRX]) + 0.08;
  const scrY = (1.12 - hy) / sc, scrZ = (0.5 - hz) / sc, want = Math.atan2(eyeY - scrY, scrZ - eyeZ) - B[TRX];
  const idleLook = 0.45 * Math.sin(t * 0.23 + seed) + 0.2 * Math.sin(t * 0.57 + seed * 2.2);
  const pitch = wk * want + idle * (-0.02 + 0.08 * Math.sin(t * 0.31 + seed)) - 0.12 * S.raise;
  const yaw = wk * (0.07 * Math.sin(t * 0.8 + seed) + 0.03 * Math.sin(t * 2.9 + seed * 3)) + idle * idleLook;
  B[NRX] = pitch * 0.4; B[NRY] = yaw * 0.35; B[HDX] = pitch * 0.6; B[HDY] = yaw * 0.65; B[HDZ] = idle * 0.03 * Math.sin(t * 0.27 + seed);
  // arms: wrists on the desk at the keyboard while working (desk top at y 0.76), hands on the thighs while idle
  const burst = sstep(-0.3, 0.5, Math.sin(t * 0.7 + seed * 1.9)) * wk;
  for (let i = 0; i < 2; i++) {
    const b = ARM[i], side = i ? -1 : 1;
    const tap = Math.pow(Math.max(0, Math.sin(t * (i ? 17.3 : 15.5) + seed * (i ? 1.3 : 1) + i * 1.1)), 2) * burst;
    const kx = side * (0.15 + 0.012 * Math.sin(t * 0.9 + seed + i)) / sc, ky = (0.785 - hy) / sc + 0.007 * tap, kz = (0.23 - hz) / sc;
    const lx = side * 0.12, ly = S.hipY + 0.07, lz = 0.25;
    toShoulder(S, B, i, lerp(lx, kx, wk), lerp(ly, ky, wk), lerp(lz, kz, wk));
    armIK(S, S.D[0], S.D[1], S.D[2], -side * lerp(0.3, 0.42, wk), B, b);
    B[b + 4] = 0; B[b + 5] = -side * 1.45; B[b + 6] = -side * (lerp(0.0, 0.1, wk) + 0.2 * tap);
  }
  raisedHand(B, S.raise, t, seed);
}

// ---------- the frame ----------
const LOD_V = { x: 0, y: 0, z: 0 };
let LOD_GEO = null;
function lodProxy(o) {   // a simple figure for people seen from far away: two meshes instead of ~35
  const find = root => { let m = null; if (root && root.traverse) root.traverse(x => { if (!m && x.isMesh && x.material) m = x.material; }); return m; };
  const shirt = find(o.torso) || find(o.av), skin = find(o.head) || shirt;
  LOD_GEO = LOD_GEO || { body: new THREE.CylinderGeometry(0.2, 0.17, 1.45, 8), head: new THREE.SphereGeometry(0.13, 10, 8) };
  const g = new THREE.Group(), b = new THREE.Mesh(LOD_GEO.body, shirt), h = new THREE.Mesh(LOD_GEO.head, skin);
  b.position.y = 0.73; h.position.y = 1.6; b.castShadow = h.castShadow = !CX.lite; g.add(b, h); g.visible = false; g.userData.noRealize = true;
  o.av.add(g); return g;
}
function lod(o, av) {
  let cam = null; try { cam = HQ.camera; } catch {} if (!cam) return;
  if (!o._lodInit) { o._lodInit = true; if (CX.lite) av.traverse(x => { if (x.isMesh) x.castShadow = false; }); }   // phones: people cast no shadows
  const e = av.matrixWorld.elements; LOD_V.x = e[12]; LOD_V.y = e[13]; LOD_V.z = e[14];
  const p = cam.position, d2 = (LOD_V.x - p.x) ** 2 + (LOD_V.y - p.y) ** 2 + (LOD_V.z - p.z) ** 2, edge = CX.lite ? 45 : 80, was = !!o._far;
  const far = was ? d2 > (edge - 6) * (edge - 6) : d2 > (edge + 6) * (edge + 6);
  if (far === was && o._proxy) return;
  if (!o._proxy) o._proxy = lodProxy(o);
  o._far = far; for (const k of av.children) if (k !== o._proxy) k.visible = !far;
  o._proxy.visible = far;
}
const DESK_KEEP = [[1.8, 0.7, 0.85], [1.9, 0.06, 0.95], [0.6, 0.5, 0.6]];   // the desk, its top and the chair stay; small details go
function deskLod(o) {
  const g = o.grp; if (!g || !g.matrixWorld) return;
  let cam = null; try { cam = HQ.camera; } catch {} if (!cam) return;
  const e = g.matrixWorld.elements, p = cam.position, d2 = (e[12] - p.x) ** 2 + (e[13] - p.y) ** 2 + (e[14] - p.z) ** 2;
  const edge = CX.lite ? 40 : 70, was = !!o._deskFar, far = was ? d2 > (edge - 6) * (edge - 6) : d2 > (edge + 6) * (edge + 6);
  if (far === was && o._deskSeen) return;
  o._deskSeen = true; o._deskFar = far;
  const skip = new Set([o.av, o.tag, o.bubble, o.beam, o.ring].filter(Boolean));
  for (const k of g.children) {
    if (skip.has(k) || k.isSprite) continue;
    const gp = k.geometry && k.geometry.type === "BoxGeometry" && k.geometry.parameters;
    if (gp && DESK_KEEP.some(([w, h, d]) => Math.abs(gp.width - w) < 1e-3 && Math.abs(gp.height - h) < 1e-3 && Math.abs(gp.depth - d) < 1e-3)) continue;
    k.visible = !far;   // the monitor, its stand and screen, plants, lamps, mugs and perks are specks from far away
  }
}
P.pose = function pose(o, t, dt, st) {
  const j = o && o.j, av = o && o.av;
  if (!j || !av || !j.hips) return;
  try { lod(o, av); deskLod(o); } catch {}
  const S = o._pm || init(o);
  st = st || {};
  dt = dt > 0 ? Math.min(dt, 0.1) : 0;
  t = num(t, 0);
  // how the page moved the person since last frame (av.position x/z and rotation.y are the page's)
  const x = av.position.x, z = av.position.z, ry = av.rotation.y;
  const dx = x - S.px, dz = z - S.pz, dr = wrap(ry - S.ry), jump = dx * dx + dz * dz > 0.36;
  S.px = x; S.pz = z; S.ry = ry;
  // the page turns people instantly when a trip starts or heads home: turn the whole person, planted feet included
  const snap = !jump && Math.abs(dr) > 0.5;
  if (snap) {
    const c = Math.cos(dr), s = Math.sin(dr);
    for (let i = 0; i < 2; i++) {
      const F = S.feet[i];
      let ex = F.x - x, ez = F.z - z; F.x = x + ex * c + ez * s; F.z = z - ex * s + ez * c;
      ex = F.sx - x; ez = F.sz - z; F.sx = x + ex * c + ez * s; F.sz = z - ex * s + ez * c;
      F.yaw0 += dr;
    }
    const vx = S.vx; S.vx = vx * c + S.vz * s; S.vz = -vx * s + S.vz * c;
  }
  if (dt > 1e-4) {
    const k = Math.min(1, dt * 9);
    S.vx += ((jump ? 0 : dx / dt) - S.vx) * k; S.vz += ((jump ? 0 : dz / dt) - S.vz) * k;
    S.v = Math.sqrt(S.vx * S.vx + S.vz * S.vz);
    S.w += ((jump || snap ? 0 : Math.abs(dr) / dt) - S.w) * Math.min(1, dt * 6);
  }
  S.wk += ((st.working ? 1 : 0) - S.wk) * Math.min(1, dt * 3.5);
  S.raise += ((st.waiting ? 1 : 0) - S.raise) * Math.min(1, dt * 4);
  // sit or stand (o.sit 1 = seated, about 0.4 s either way)
  let sit = num(o.sit, 1);
  sit = clamp01(sit + (!st.moving && !o.trip ? 1 : -1) * dt / 0.4); o.sit = sit;
  const s = sit * sit * (3 - 2 * sit);
  // the ground: the carpet (0) near home, the street (-grp.y) further out
  const home = o.home, gy = o.grp ? num(o.grp.position.y, 0) : 0;
  const dh = home ? Math.hypot(x - home.x, z - home.z) : 99, ground = -gy * sstep(2.1, 2.9, dh);
  if (jump || s > 0.98) replant(o, S);
  if (s < 0.999) standPose(o, S, t, dt, ground);
  if (s > 0.001) seatPose(o, S, t);
  // blend and apply
  const A = S.A, B = S.B, V = S.V;
  for (let k = 0; k < NDOF; k++) V[k] = s <= 0.001 ? A[k] : s >= 0.999 ? B[k] : A[k] + (B[k] - A[k]) * s;
  av.position.y = V[AVY];
  j.hips.position.x = V[HX]; j.hips.position.y = V[HY]; j.hips.rotation.set(V[HRX], V[HRY], V[HRZ]);
  if (j.torso) j.torso.rotation.set(V[TRX], V[TRY], V[TRZ]);
  if (j.neck) j.neck.rotation.set(V[NRX], V[NRY], 0);
  if (j.head) j.head.rotation.set(V[HDX], V[HDY], V[HDZ]);
  for (let i = 0; i < 2; i++) {
    const b = LEG[i], g = S.legJ[i];
    if (g[0]) g[0].rotation.set(V[b], V[b + 1], V[b + 2]);
    if (g[1]) g[1].rotation.x = V[b + 3];
    if (g[2]) g[2].rotation.set(V[b + 4], V[b + 5], 0);
    const a = ARM[i], m = S.armJ[i];
    if (m[0]) m[0].rotation.set(V[a], V[a + 1], V[a + 2]);
    if (m[1]) m[1].rotation.x = V[a + 3];
    if (m[2]) m[2].rotation.set(V[a + 4], V[a + 5], V[a + 6]);
  }
};
