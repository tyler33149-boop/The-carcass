// 80-economy.js: the crew economy, made visible (v33).
//   Economy tab (in the Money group): credits in circulation, earned / spent / traded today, an hourly chart, where
//     credits go, a net-worth leaderboard, department output, the exchange ticker, and a live feed of every payment.
//   In the city: every new payment flies as a gold coin from payer to payee (the Treasury stands in for the company),
//     with a "+N CR" pop over whoever got paid (or "-N CR" over whoever spent); an exchange board stands by the Stock
//     Exchange with prices, movers and today's totals.
// Credits are points inside Carcass, not money. Reads the page's globals at call time (S, db, HQ, SYSTEMS, FOUNTAIN, DEPTS,
// walletOf, holdingsValue, listedTickers, stockOf, priceOf, deptOf, cityObstacles, overlaps) and never throws into the page.
const CX = window.CX = window.CX || {};
const E = CX.econ = CX.econ || {};
const pg = () => { try { return { st: S, db }; } catch { return { st: null, db: null }; } };
const H = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = n => Math.round(Number(n) || 0).toLocaleString("en-US");
const deptOfA = a => { try { return deptOf(a); } catch { return a.department || "command"; } };
const deptName = d => { try { return DEPTS[d][0]; } catch { return d; } };
const deptHex = d => { try { return DEPTS[d][1]; } catch { return "#9aa4b2"; } };
const wallet = a => { try { return walletOf(a); } catch { return a.wallet || 0; } };
const holdings = a => { try { return holdingsValue(a); } catch { return 0; } };
const ago = ts => { const s = Math.max(0, (Date.now() - (ts || 0)) / 1000); return s < 60 ? "now" : s < 3600 ? `${Math.round(s / 60)} min` : s < 86400 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} d`; };
const KIND = { earn: "Pay for work", credit: "Teammate credit", contract: "Delegation contracts", hire: "Hired services", gift: "Gifts", commission: "Sales commissions and dividends",
  bond: "Savings bonds", review: "Pay review", fee: "Fees", store: "Crew store", stock: "Share trades", land: "City land" };
const kindName = k => KIND[k] || (k ? k[0].toUpperCase() + k.slice(1) : "Other");

/* ---------- data: the last 24 hours of payments ---------- */
async function load24(force) {
  const { db } = pg(); if (!db) return E.rows || [];
  if (!force && E.rows && Date.now() - (E.rowsAt || 0) < 30000) return E.rows;
  const since = Date.now() - 864e5, rows = []; let cursor = null;
  for (let i = 0; i < 6; i++) {
    let docs;
    try { let q = db.collection("market").orderBy("createdAt", "desc"); if (cursor != null) q = q.where("createdAt", "<", cursor); docs = (await q.limit(200).get()).docs.map(d => ({ id: d.id, ...d.data() })); }
    catch { break; }
    for (const r of docs) if ((r.createdAt || 0) >= since) rows.push(r);
    if (docs.length < 200 || (docs[docs.length - 1].createdAt || 0) < since) break;
    cursor = docs[docs.length - 1].createdAt;
  }
  E.rows = rows; E.rowsAt = Date.now(); return rows;
}
function stats(rows, st) {
  const A = st.agents || [], d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const seen = new Set(), all = [...(st.market || []), ...rows].filter(r => r && r.id && !seen.has(r.id) && seen.add(r.id));
  const R = all.filter(r => (r.createdAt || 0) >= d0.getTime()), sum = f => R.filter(f).reduce((n, r) => n + (r.amount || 0), 0);
  const hours = Array(24).fill(0);
  for (const r of all) if (r.toId && !r.fromId) { const k = 23 - Math.floor((Date.now() - (r.createdAt || 0)) / 36e5); if (k >= 0 && k < 24) hours[k] += r.amount || 0; }
  const byDept = {}, byKind = {};
  for (const r of R) {
    if (r.toId) { const a = A.find(x => x.id === r.toId); if (a) { const d = deptOfA(a); byDept[d] = (byDept[d] || 0) + (r.amount || 0); } }
    const k = r.kind || "other"; byKind[k] = (byKind[k] || 0) + (r.amount || 0);
  }
  return { R, hours, byDept, byKind, earned: sum(r => r.toId && !r.fromId), spent: sum(r => r.fromId && !r.toId), traded: sum(r => r.fromId && r.toId),
    circ: A.reduce((n, a) => n + wallet(a), 0), worth: A.map(a => ({ a, w: wallet(a), h: holdings(a) })).sort((x, y) => (y.w + y.h) - (x.w + x.h)) };
}
E.stats = () => { const { st } = pg(); return st ? stats(E.rows || [], st) : null; };

/* ---------- the Economy tab ---------- */
const PAL = ["#f0a14a", "#5fb0e6", "#3ecf8e", "#c084fc", "#ef6f6c", "#e8c547", "#9aa4b2", "#7dd3c0"];
function tickers() {
  try {
    return Object.entries(listedTickers()).map(([d, tk]) => { const h = stockOf(d).history || [], p = priceOf(d), prev = h.length > 1 ? h[h.length - 2] : p;
      return { d, tk, p, ch: prev ? (p - prev) / prev * 100 : 0 }; });
  } catch { return []; }
}
function view() {
  const { st } = pg(); if (!st) return "";
  const s = stats(E.rows || [], st), top = s.worth[0], kpi = (v, l, sub) => `<div class="ce-kpi"><b>${v}</b><span>${l}</span>${sub ? `<small>${sub}</small>` : ""}</div>`;
  const maxH = Math.max(1, ...s.hours), bars = s.hours.map((v, i) => `<rect x="${i * 10 + 1}" y="${(60 - v / maxH * 56).toFixed(1)}" width="8" height="${Math.max(0.8, v / maxH * 56).toFixed(1)}" rx="1.5"></rect>`).join("");
  const maxW = Math.max(1, ...s.worth.map(x => x.w + x.h));
  const board = s.worth.slice(0, 12).map((x, i) => `<div class="ce-row"><span class="ce-rank">${i + 1}</span><span class="ce-name">${H(x.a.name)}<small>${H(deptName(deptOfA(x.a)))}${x.a.tier === "apex" ? " · CEO" : x.a.rank ? " · " + H(x.a.rank) : ""}</small></span><span class="ce-bar"><i style="width:${(x.w / maxW * 100).toFixed(1)}%;background:${deptHex(deptOfA(x.a))}"></i><i class="sh" style="width:${(x.h / maxW * 100).toFixed(1)}%"></i></span><b>${fmt(x.w + x.h)}</b></div>`).join("") || `<p class="muted small">Hire the company to start the economy.</p>`;
  const depts = Object.entries(s.byDept).sort((a, b) => b[1] - a[1]).slice(0, 8), maxD = Math.max(1, ...depts.map(d => d[1]));
  const deptRows = depts.map(([d, v]) => `<div class="ce-row"><span class="ce-name">${H(deptName(d))}</span><span class="ce-bar"><i style="width:${(v / maxD * 100).toFixed(1)}%;background:${deptHex(d)}"></i></span><b>${fmt(v)}</b></div>`).join("") || `<p class="muted small">No department has earned yet today.</p>`;
  const kinds = Object.entries(s.byKind).sort((a, b) => b[1] - a[1]), totK = kinds.reduce((n, k) => n + k[1], 0) || 1;
  const stack = kinds.map(([k, v], i) => `<i style="width:${(v / totK * 100).toFixed(2)}%;background:${PAL[i % PAL.length]}"></i>`).join("");
  const legend = kinds.map(([k, v], i) => `<span><i style="background:${PAL[i % PAL.length]}"></i>${H(kindName(k))} <b>${fmt(v)}</b></span>`).join("");
  const feed = (st.market || []).slice(0, 30).map(r => { const way = r.fromId && r.toId ? "trade" : r.toId ? "in" : "out";
    return `<div class="ce-tx ${way}"><span class="ce-dot" title="${way === "in" ? "paid by the company" : way === "out" ? "spent" : "between agents"}"></span><span class="ce-who">${H(r.from || "Company")} → ${H(r.to || "Company")}<small>${H(r.memo || kindName(r.kind))}</small></span><b>${fmt(r.amount || 0)} CR</b><span class="ce-ago">${ago(r.createdAt)}</span></div>`; }).join("") || `<p class="muted small">No payments yet. Finished jobs, delegation, the store and the exchange all show up here the moment they happen.</p>`;
  const tk = tickers().sort((a, b) => Math.abs(b.ch) - Math.abs(a.ch));
  return `<div class="page-head"><div><h2>Economy</h2><p class="muted">Live: what the crew earns, spends and trades. Credits (CR) are points inside Carcass, not money.</p></div></div>
    ${tk.length ? `<div class="ce-ticker" aria-label="Crew stock exchange">${tk.map(t => `<span class="ce-tk"><b>${H(t.tk)}</b> ${t.p.toFixed(2)} <em class="${t.ch >= 0 ? "up" : "down"}">${t.ch >= 0 ? "▲" : "▼"} ${Math.abs(t.ch).toFixed(1)}%</em></span>`).join("")}</div>` : ""}
    <div class="ce-kpis">${kpi(fmt(s.circ) + " CR", "in circulation", `${(st.agents || []).length} wallets`)}${kpi("+" + fmt(s.earned), "earned today", "paid for work and sales")}${kpi(fmt(s.spent), "spent today", "store, fees, land, bonds")}${kpi(fmt(s.traded), "traded today", "between agents")}${kpi(fmt(s.R.length), "payments today", "")}${top ? kpi(H(top.a.name), "richest", `${fmt(top.w + top.h)} CR net worth`) : ""}</div>
    <div class="ce-grid">
      <div class="card"><h3>Earned per hour <span class="muted small">last 24 hours</span></h3><svg class="ce-chart" viewBox="0 0 240 62" preserveAspectRatio="none" role="img" aria-label="Credits paid out each hour over the last 24 hours">${bars}</svg><div class="ce-axis"><span>24 h ago</span><span>now</span></div></div>
      <div class="card"><h3>Where credits go <span class="muted small">today</span></h3>${kinds.length ? `<div class="ce-stack">${stack}</div><div class="ce-legend">${legend}</div>` : `<p class="muted small">Nothing has moved yet today.</p>`}</div>
    </div>
    <div class="ce-grid">
      <div class="card"><h3>Net worth <span class="muted small">wallet, plus shares in the lighter part of the bar</span></h3><div class="ce-list">${board}</div></div>
      <div class="card"><h3>Live payments</h3><div class="ce-feed">${feed}</div></div>
    </div>
    <div class="card"><h3>Department output <span class="muted small">credits earned today</span></h3><div class="ce-list">${deptRows}</div></div>`;
}
E.render = function render() {
  const el = document.getElementById("economy"); if (!el || el.hidden) return;
  const html = view(); if (html !== E.lastHtml) { el.innerHTML = html; E.lastHtml = html; }
};

/* ---------- in the city: coins, pops and the exchange board ---------- */
const hq = () => { try { return HQ; } catch { return null; } };
function treasury() { try { const t = SYSTEMS.treasury.at; return new THREE.Vector3(t[0], 4.5, t[1]); } catch { return new THREE.Vector3(0, 4.5, 0); } }
function posOf(name, id, h) {
  const st = pg().st || {}, a = id ? { id } : (st.agents || []).find(x => x.name === name), o = a && h.offices && h.offices[a.id];
  if (o) { const v = o.av.getWorldPosition(new THREE.Vector3()); v.y += 1.7; return v; }
  return treasury();
}
function coinMat() {
  if (E.coinMat) return E.coinMat;
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(0xe8b54a).convertSRGBToLinear(), metalness: 1, roughness: 0.25, emissive: new THREE.Color(0x4a3208).convertSRGBToLinear() });
  m.userData.cx = true; return (E.coinMat = m);
}
function popSprite(text, gain) {
  const c = document.createElement("canvas"); c.width = 256; c.height = 96;
  const g = c.getContext("2d"); g.font = "700 54px Inter, system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.lineWidth = 10; g.strokeStyle = "rgba(10,12,16,0.85)"; g.strokeText(text, 128, 50); g.fillStyle = gain ? "#ffd27a" : "#ff9b8a"; g.fillText(text, 128, 50);
  const tex = new THREE.CanvasTexture(c); tex.encoding = THREE.sRGBEncoding;
  const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, sizeAttenuation: false }); m.toneMapped = false; m.userData.cx = true;
  const s = new THREE.Sprite(m); s.scale.set(0.042 * 256 / 96, 0.042, 1); s.renderOrder = 12; s.userData.noRealize = true; return s;
}
function pop(h, at, text, gain) {
  if ((E.pops || []).length > 10) return;
  const s = popSprite(text, gain); s.position.copy(at); s.position.y += 0.5; h.scene.add(s);
  (E.pops = E.pops || []).push({ s, t: 0, y0: s.position.y });
}
function spawn(h, r) {
  const a = posOf(r.from, r.fromId, h), b = posOf(r.to, r.toId, h), amt = Math.round(r.amount || 0);
  if (r.fromId && !r.toId) pop(h, a, `−${amt} CR`, false);   // spending shows over the spender as the coin leaves
  if (a.distanceTo(b) < 0.5) { if (r.toId) pop(h, b, `+${amt} CR`, true); return; }
  const coin = new THREE.Mesh(E.coinGeo || (E.coinGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.08, 28)), coinMat());
  coin.rotation.x = Math.PI / 2; coin.position.copy(a); coin.userData.noRealize = true; h.scene.add(coin);
  const mid = a.clone().add(b).multiplyScalar(0.5); mid.y += 4 + a.distanceTo(b) * 0.12;
  (E.fly = E.fly || []).push({ coin, a, b, mid, t: 0, dur: Math.min(3.2, 1.1 + a.distanceTo(b) / 55), r, amt });
}
function stepFx(h, dt) {
  E.fly = (E.fly || []).filter(f => {
    f.t += dt / f.dur; const u = Math.min(1, f.t), i = 1 - u, A = f.a, M = f.mid, B = f.b;
    f.coin.position.set(i * i * A.x + 2 * i * u * M.x + u * u * B.x, i * i * A.y + 2 * i * u * M.y + u * u * B.y, i * i * A.z + 2 * i * u * M.z + u * u * B.z);
    f.coin.rotation.z += dt * 9;
    if (u < 1) return true;
    h.scene.remove(f.coin); if (f.r.toId) pop(h, f.b, `+${f.amt} CR`, true); return false;
  });
  E.pops = (E.pops || []).filter(p => {
    p.t += dt; p.s.position.y = p.y0 + p.t * 1.2; p.s.material.opacity = Math.max(0, 1 - p.t / 1.9);
    if (p.t < 1.9) return true;
    h.scene.remove(p.s); if (p.s.material.map) p.s.material.map.dispose(); p.s.material.dispose(); return false;
  });
}
function coinTick(h, dt) {
  const { st } = pg(); if (!st || !h || !h.scene || !window.THREE) return;
  const M = st.market || [];
  if (!E.seen) { if (!M.length && !(st.agents || []).length) return; E.seen = new Set(M.map(r => r.id)); return; }   // no burst for what already happened
  for (const r of M) if (r && r.id && !E.seen.has(r.id)) { E.seen.add(r.id); if ((E.fly || []).length < 14 && Date.now() - (r.createdAt || 0) < 180000) spawn(h, r); }
  stepFx(h, Math.min(0.05, dt || 1 / 60));
}
function buildBoard(h) {
  let obs = []; try { obs = cityObstacles(); } catch {}
  const at = (() => { try { return SYSTEMS.exchange.at; } catch { return [-20, 18]; } })(), F0 = (() => { try { return FOUNTAIN; } catch { return { x: 0, z: 4 }; } })();
  let spot = null;
  for (let r = 9; r <= 24 && !spot; r += 3) for (let k = 0; k < 24 && !spot; k++) {
    const a = k / 24 * Math.PI * 2, c = { x: at[0] + Math.cos(a) * r, z: at[1] + Math.sin(a) * r, w: 6, d: 2 };
    if (!obs.some(o => { try { return overlaps(c, o, 1); } catch { return false; } })) spot = c;
  }
  if (!spot) return null;
  const grp = new THREE.Group(); grp.position.set(spot.x, 0, spot.z); grp.rotation.y = Math.atan2(F0.x - spot.x, F0.z - spot.z);
  const steel = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x2a2d33).convertSRGBToLinear(), roughness: 0.5, metalness: 0.6 }); steel.userData.cx = true;
  const box = (w, hh, dd, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, dd), steel); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; grp.add(m); };
  box(0.16, 4.2, 0.16, -2.7, 2.1, -0.08); box(0.16, 4.2, 0.16, 2.7, 2.1, -0.08); box(5.6, 3, 0.12, 0, 2.75, -0.12);
  const c = document.createElement("canvas"); c.width = 1024; c.height = 512;
  const tex = new THREE.CanvasTexture(c); tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 4;
  const m = new THREE.MeshBasicMaterial({ map: tex }); m.toneMapped = false; m.userData.cx = true;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(5.3, 2.65), m); panel.position.set(0, 2.75, -0.05); panel.userData.noRealize = true; grp.add(panel);
  h.scene.add(grp);
  return { grp, c, ctx: c.getContext("2d"), tex };
}
function drawBoard(B) {
  const { st } = pg(), g = B.ctx; if (!st) return;
  g.fillStyle = "#0b0f14"; g.fillRect(0, 0, 1024, 512);
  g.fillStyle = "#f0a14a"; g.font = "700 46px Inter, system-ui, sans-serif"; g.textBaseline = "top"; g.fillText("CREW EXCHANGE", 40, 30);
  g.fillStyle = "#97a1ad"; g.font = "500 24px Inter, system-ui, sans-serif"; g.fillText("credits are points inside Carcass, not money", 40, 86);
  const tk = tickers().sort((a, b) => b.ch - a.ch).slice(0, 6);
  g.font = "600 34px Inter, system-ui, sans-serif";
  tk.forEach((t, i) => {
    const y = 140 + i * 50; g.fillStyle = "#eef1f4"; g.fillText(t.tk, 40, y); g.fillStyle = "#97a1ad"; g.fillText(deptName(t.d).slice(0, 18), 200, y);
    g.fillStyle = "#eef1f4"; g.fillText(t.p.toFixed(2), 620, y); g.fillStyle = t.ch >= 0 ? "#3ecf8e" : "#ff8a7a"; g.fillText(`${t.ch >= 0 ? "▲" : "▼"} ${Math.abs(t.ch).toFixed(1)}%`, 800, y);
  });
  if (!tk.length) { g.fillStyle = "#97a1ad"; g.fillText("Departments list here once they have staff.", 40, 160); }
  const s = stats(E.rows || [], st);
  g.fillStyle = "#1c222b"; g.fillRect(0, 446, 1024, 66); g.fillStyle = "#eef1f4"; g.font = "600 28px Inter, system-ui, sans-serif";
  g.fillText(`In circulation ${fmt(s.circ)} CR  ·  earned today +${fmt(s.earned)}  ·  ${fmt(s.R.length)} payments`, 40, 464);
  B.tex.needsUpdate = true;
}
function boardTick(h) {
  if (!h || !h.scene || !window.THREE) return;
  const t = performance.now(); if (E.board && t - (E.boardAt || 0) < 10000) return;
  E.boardAt = t; if (!E.board) E.board = buildBoard(h);
  if (E.board) drawBoard(E.board);
}

/* ---------- start ---------- */
if (CX.render && typeof CX.render.tick === "function" && !CX.render._econWrapped) {
  const base = CX.render.tick;
  CX.render.tick = function (h, t, dt) { base(h, t, dt); try { coinTick(h, dt); boardTick(h); } catch (e) { if (!E.warned) { E.warned = true; console.warn("CX economy", e); } } };
  CX.render._econWrapped = true;
}
(CX.features = CX.features || {}).extraActions = (CX.features.extraActions || []).concat([
  () => ({ kind: "Action", label: "Economy: what the crew earns, spends and trades", run: () => document.querySelector('#nav button[data-tab="economy"]')?.click() }),
]);
E.init = function init() {
  if (E._inited) return; E._inited = true;
  setInterval(() => { const el = document.getElementById("economy"); if (el && !el.hidden) { if (Date.now() - (E.rowsAt || 0) > 30000) load24().then(E.render).catch(() => {}); E.render(); } }, 3000);
  setInterval(() => { load24().catch(() => {}); }, 120000);   // the exchange board's totals stay fresh even when the tab is closed
  document.getElementById("nav")?.addEventListener("click", e => { if (e.target.closest('button[data-tab="economy"]')) setTimeout(() => { E.lastHtml = ""; load24(true).then(E.render).catch(() => {}); E.render(); }, 0); });
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => E.init());
else setTimeout(() => E.init(), 0);
