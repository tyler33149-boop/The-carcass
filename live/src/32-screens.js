// 32-screens.js: real workstation screens and the over-the-shoulder view (v40).
// 1. Every desk monitor shows a desktop: a dock of the apps (tools) this agent can use, the app it is
//    using right now open in a window (editor, browser, terminal, office, board, mail, library, trading,
//    team chat), its live work inside, and a side panel with its steps and queue. The same picture is on
//    the side the agent faces, so you can read it from behind their chair.
// 2. Selecting an agent flies the camera over their shoulder to their screen, with a small bar to open
//    the full screen or go back to the city. "Over the shoulder" can be switched off in Search.
// The page's main script loads after this one, so everything hooks in on DOMContentLoaded.
const CX = window.CX = window.CX || {};
const SC = CX.screens = CX.screens || {};
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const POVKEY = "carcass.pov";
SC.povOn = () => ls.get(POVKEY, true) !== false;
const TOOL = {};   // agent id -> the last tool it used
const APPS = {   // app: [label, colour, glyph]
  editor: ["Editor", "#4aa8ff", "{ }"], browser: ["Browser", "#22c3a6", "www"], terminal: ["Code lab", "#3ecf8e", ">_"], office: ["Office", "#f5a524", "▤"],
  board: ["Board", "#c084fc", "#"], mail: ["Reports", "#ff7a59", "✉"], library: ["Library", "#e4c16f", "📚"], trading: ["Trading", "#f5c542", "$"],
  team: ["Team chat", "#7aa7ff", "@"], memory: ["Notes", "#a3e635", "✎"], city: ["City planner", "#fb7185", "⌂"], console: ["Console", "#94a3b8", "AI"],
};
const ABILITY_APP = { board: "board", files: "editor", memory: "memory", team: "team", web: "browser", trading: "trading", slides: "office", sheets: "office", docs: "office", charts: "office",
  code: "terminal", pages: "editor", drive: "office", browser: "browser", city: "city", voice: "office", captions: "office", calc: "office" };
function appFor(tool, step) {
  const t = String(tool || ""), s = String(step || "").toLowerCase();
  if (/web_search|web_fetch|deep_research|web_automation|check_site/.test(t) || /search|web|fetch|browse|looked up|checked site/.test(s)) return "browser";
  if (/run_code|lint_file/.test(t) || /code|lint|script|test/.test(s)) return "terminal";
  if (/save_file|read_file|edit_file|list_files|deliver/.test(t) || /saved|file|draft|wrote|edit/.test(s)) return "editor";
  if (/make_(deck|sheet|doc|chart|captions|voiceover|landing_page)/.test(t) || /deck|sheet|doc|chart/.test(s)) return "office";
  if (/post_to_board|read_board/.test(t) || /board|posted/.test(s)) return "board";
  if (/report_to_owner|request_human_approval/.test(t) || /report|approval/.test(s)) return "mail";
  if (/ask_knowledge|save_knowledge|skills/.test(t) || /library|knowledge|skill/.test(s)) return "library";
  if (/trade|portfolio|market/.test(t) || /trade|bought|sold/.test(s)) return "trading";
  if (/delegate_task|team_status|steer/.test(t) || /delegat|brief|steer|team/.test(s)) return "team";
  if (/save_memory|read_memory/.test(t) || /memory|note/.test(s)) return "memory";
  if (/city_planner/.test(t) || /built|build|city/.test(s)) return "city";
  return "console";
}
const clipS = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
function wrap(g, text, w) { const words = String(text || "").replace(/\s+/g, " ").trim().split(" "), out = []; let line = ""; for (const x of words) { if (line && g.measureText(line + " " + x).width > w) { out.push(line); line = x; } else line = line ? line + " " + x : x; } if (line) out.push(line); return out; }
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

function drawDesktop(o) {
  const a = S.agents.find(x => x.id === o.agent.id) || o.agent, { c, g, tex } = o.scr;
  const big = !(window.CX?.lite), W0 = big ? 1024 : 768, H0 = big ? 600 : 450;
  if (c.width !== W0) { c.width = W0; c.height = H0; tex.dispose(); o.scr.key = ""; }
  const W = c.width, H = c.height, k = W / 1024;
  const working = !!S.running[a.id], queued = S.tasks.filter(x => x.agentId === a.id && x.status === "queued");
  const t = S.tasks.find(x => x.agentId === a.id && x.status === "running") || queued[0] || S.tasks.find(x => x.agentId === a.id);
  const text = working ? (S.live[a.id] || "Thinking…") : (t?.result || "");
  const steps = (S.logs[a.id] || []).slice(-5), app = working ? appFor(TOOL[a.id], steps.at(-1)) : (t ? appFor("", t.result) : "console");
  const blink = working && Math.floor(performance.now() / 500) % 2;
  const key = [W, working, text.length, text.slice(-50), steps.join("|"), t?.id, t?.status, app, queued.length, blink, new Date().getMinutes()].join("~");
  if (key === o.scr.key) return; o.scr.key = key;
  g.save(); g.scale(k, k);
  const w = 1024, h = 600;
  // wallpaper in the department colour
  const bg = g.createLinearGradient(0, 0, w, h); bg.addColorStop(0, "#0b1020"); bg.addColorStop(1, "#141a2e"); g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = o.hex; g.globalAlpha = 0.18; g.beginPath(); g.arc(w * 0.85, h * 0.1, 260, 0, 7); g.fill(); g.globalAlpha = 1;
  // menu bar
  g.fillStyle = "rgba(255,255,255,.07)"; g.fillRect(0, 0, w, 34); g.textBaseline = "middle";
  g.fillStyle = "#e8ecf3"; g.font = "700 17px system-ui, sans-serif"; g.fillText(a.name, 14, 17);
  g.fillStyle = "#9aa4b2"; g.font = "500 15px system-ui, sans-serif"; g.fillText(APPS[app][0] + "   File   Edit   View   Tools", 14 + g.measureText(a.name).width + 34, 17);
  const pill = working ? ["● WORKING", "#3ecf8e"] : queued.length ? ["IN LINE", "#7aa7ff"] : ["IDLE", "#9aa4b2"];
  g.textAlign = "right"; g.fillStyle = pill[1]; g.font = "700 14px system-ui, sans-serif"; g.fillText(pill[0], w - 92, 17);
  g.fillStyle = "#e8ecf3"; g.font = "600 15px system-ui, sans-serif"; g.fillText(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), w - 14, 17); g.textAlign = "left";
  // dock: the apps this agent can use
  const have = new Set(["console", "mail"]);
  try { for (const k2 of Object.keys(ABILITIES)) if (abilityOn(a, k2) && ABILITY_APP[k2]) have.add(ABILITY_APP[k2]); } catch {}
  have.add(app);
  const dock = Object.keys(APPS).filter(x => have.has(x)).slice(0, 10);
  g.fillStyle = "rgba(255,255,255,.06)"; rr(g, 10, 46, 62, 542, 14); g.fill();
  dock.forEach((id, i) => { const y = 58 + i * 52, on = id === app; g.fillStyle = on ? APPS[id][1] : "rgba(255,255,255,.08)"; rr(g, 19, y, 44, 44, 11); g.fill();
    g.fillStyle = on ? "#0b1020" : APPS[id][1]; g.font = "700 15px ui-monospace, Menlo, monospace"; g.textAlign = "center"; g.fillText(APPS[id][2], 41, y + 23); g.textAlign = "left";
    if (on) { g.fillStyle = "#fff"; g.fillRect(12, y + 18, 4, 8); } });
  // main window
  const X0 = 84, Y0 = 46, WW = 660, WH = 542;
  g.fillStyle = "#0f1424"; rr(g, X0, Y0, WW, WH, 12); g.fill(); g.strokeStyle = "rgba(255,255,255,.1)"; g.lineWidth = 1; g.stroke();
  g.fillStyle = "rgba(255,255,255,.06)"; rr(g, X0, Y0, WW, 34, 12); g.fill(); g.fillRect(X0, Y0 + 20, WW, 14);
  ["#ff5f57", "#febc2e", "#28c840"].forEach((col, i) => { g.fillStyle = col; g.beginPath(); g.arc(X0 + 18 + i * 18, Y0 + 17, 6, 0, 7); g.fill(); });
  const task = t ? clipS(t.prompt.replace(/^Brief from [^:]+:\s*/, "").replace(/^FREE TIME[^\n]*\n?/i, "Free time: "), 70) : "No job yet";
  g.fillStyle = "#cdd5e1"; g.font = "600 14px system-ui, sans-serif"; g.fillText(APPS[app][0] + " — " + task, X0 + 76, Y0 + 17);
  const bx = X0 + 16, by = Y0 + 48, bw = WW - 32;
  const body = (font, colour, lh, top, txt, left = bx, width = bw) => { g.font = font; g.fillStyle = colour; const lines = wrap(g, txt, width), max = Math.floor((Y0 + WH - 14 - top) / lh); const vis = lines.slice(-max); vis.forEach((l, i) => g.fillText(l, left, top + i * lh + lh / 2)); return vis; };
  if (app === "browser") {
    g.fillStyle = "rgba(255,255,255,.08)"; rr(g, bx, by, bw, 32, 16); g.fill(); g.fillStyle = "#9fd8cc"; g.font = "15px system-ui, sans-serif"; g.fillText("🔒 " + clipS(steps.at(-1) || "search", 70), bx + 14, by + 16);
    for (let i = 0; i < 3; i++) { g.fillStyle = "rgba(255,255,255,.04)"; rr(g, bx, by + 46 + i * 64, bw, 54, 8); g.fill(); g.fillStyle = "#7cc4ff"; g.fillRect(bx + 14, by + 60 + i * 64, 180 + (i * 71) % 160, 9); g.fillStyle = "rgba(255,255,255,.18)"; g.fillRect(bx + 14, by + 78 + i * 64, 420 - i * 40, 7); }
    body("17px system-ui, sans-serif", "#e6ebf2", 24, by + 250, text);
  } else if (app === "terminal") {
    g.fillStyle = "#050807"; g.fillRect(bx - 6, by - 6, bw + 12, WH - 54);
    const lines = body("16px ui-monospace, Menlo, monospace", "#7ee2a8", 22, by + 4, "$ " + (steps.at(-1) || "run") + " … " + text);
    if (blink) { g.fillStyle = "#7ee2a8"; g.fillRect(bx + g.measureText(lines.at(-1) || "").width + 4, by + 4 + (lines.length - 1) * 22 + 3, 9, 17); }
  } else if (app === "editor" || app === "memory" || app === "mail" || app === "console" || app === "library") {
    const lines = wrap((g.font = "16px ui-monospace, Menlo, monospace", g), text || (working ? "…" : "Waiting for the next job."), bw - 50), max = Math.floor((WH - 70) / 22), vis = lines.slice(-max), first = Math.max(1, lines.length - max + 1);
    vis.forEach((l, i) => { g.fillStyle = "#4b5568"; g.textAlign = "right"; g.fillText(String(first + i), bx + 30, by + i * 22 + 11); g.textAlign = "left"; g.fillStyle = i === vis.length - 1 && working ? "#ffffff" : app === "editor" ? "#d6deeb" : "#c7d2e3"; g.fillText(l, bx + 44, by + i * 22 + 11); });
    if (blink) { g.fillStyle = "#e6ebf2"; g.fillRect(bx + 44 + g.measureText(vis.at(-1) || "").width + 3, by + (vis.length - 1) * 22 + 2, 9, 18); }
  } else if (app === "office") {
    g.fillStyle = "#f8fafc"; rr(g, bx, by, bw, WH - 64, 6); g.fill();
    g.fillStyle = "#1f2937"; g.font = "700 20px system-ui, sans-serif"; g.fillText(clipS(task, 48), bx + 22, by + 28);
    for (let i = 0; i < 5; i++) { g.fillStyle = ["#93c5fd", "#fcd34d", "#86efac", "#fca5a5", "#c4b5fd"][i]; const bh = 40 + ((i * 53 + text.length) % 110); g.fillRect(bx + 30 + i * 60, by + 220 - bh, 40, bh); }
    body("15px system-ui, sans-serif", "#334155", 21, by + 250, text, bx + 22, bw - 44);
  } else if (app === "board" || app === "team") {
    const msgs = [...steps.slice(-3).map(s2 => [a.name, s2]), ["", text.slice(-260)]];
    let y = by; for (const [who, m] of msgs) { if (!m) continue; g.font = "15px system-ui, sans-serif"; const ls2 = wrap(g, m, bw - 70).slice(-5), bh = 26 + ls2.length * 20;
      g.fillStyle = who ? "rgba(122,167,255,.14)" : "rgba(255,255,255,.07)"; rr(g, bx + (who ? 0 : 50), y, bw - 50, bh, 10); g.fill();
      g.fillStyle = APPS[app][1]; g.font = "700 13px system-ui, sans-serif"; g.fillText(who || "#status", bx + 12 + (who ? 0 : 50), y + 13);
      g.fillStyle = "#e6ebf2"; g.font = "15px system-ui, sans-serif"; ls2.forEach((l, i) => g.fillText(l, bx + 12 + (who ? 0 : 50), y + 33 + i * 20)); y += bh + 10; if (y > Y0 + WH - 60) break; }
  } else {   // trading, city: a chart and the notes
    g.strokeStyle = APPS[app][1]; g.lineWidth = 3; g.beginPath(); for (let i = 0; i <= 30; i++) { const x = bx + i * (bw / 30), y = by + 140 - Math.sin(i * 0.5 + text.length) * 40 - i * 2; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
    body("16px system-ui, sans-serif", "#e6ebf2", 22, by + 200, text);
  }
  // side panel: steps and queue
  const PX = 756, PW = 258;
  g.fillStyle = "rgba(255,255,255,.06)"; rr(g, PX, 46, PW, 542, 12); g.fill();
  g.fillStyle = "#e8ecf3"; g.font = "700 15px system-ui, sans-serif"; g.fillText("Steps", PX + 14, 66);
  steps.forEach((s2, i) => { const y = 92 + i * 46; g.fillStyle = i === steps.length - 1 && working ? "#f5a524" : "#3ecf8e"; g.beginPath(); g.arc(PX + 22, y, 6, 0, 7); g.fill();
    g.fillStyle = "#cdd5e1"; g.font = "13px system-ui, sans-serif"; wrap(g, s2, PW - 50).slice(0, 2).forEach((l, j) => g.fillText(l, PX + 36, y + j * 16)); });
  if (!steps.length) { g.fillStyle = "#7c8798"; g.font = "13px system-ui, sans-serif"; g.fillText(working ? "Starting…" : "No steps yet", PX + 14, 92); }
  const qy = 340; g.fillStyle = "#e8ecf3"; g.font = "700 15px system-ui, sans-serif"; g.fillText(`Queue (${queued.length})`, PX + 14, qy);
  queued.slice(0, 3).forEach((q, i) => { g.fillStyle = "rgba(255,255,255,.07)"; rr(g, PX + 12, qy + 16 + i * 44, PW - 24, 38, 8); g.fill(); g.fillStyle = "#cdd5e1"; g.font = "13px system-ui, sans-serif"; g.fillText(clipS(q.prompt.replace(/^Brief from [^:]+:\s*/, ""), 30), PX + 22, qy + 35 + i * 44); });
  let wallet = ""; try { wallet = walletOf(a) + " CR"; } catch {}
  g.fillStyle = "#7c8798"; g.font = "13px system-ui, sans-serif"; g.fillText(`${(DEPTS[deptOf(a)] || [""])[0]}${wallet ? " · " + wallet : ""}`, PX + 14, 574);
  g.restore(); tex.needsUpdate = true;
}

/* the side of the monitor the agent faces shows the same desktop, sized like the front */
function faceAgent(o) {
  if (o._faced || !o.monitor || !o.scr?.tex) return; o._faced = true;
  o.monitor.material = new THREE.MeshBasicMaterial({ map: o.scr.tex, toneMapped: false });
  o.monitor.scale.set(1.64, 1.67, 1); o.monitor.position.set(0, 1.32, 0.52);
}

/* first person: the camera sits where their eyes are, and their own body is hidden while you look */
let hidden = null, hideIv = 0;
const DT = new Map();   // sprites whose labels normally draw over everything: in first person they hide behind the monitor
function depthOn(on) { try { if (on) HQ.scene.traverse(x => { if (x.isSprite && x.material && x.material.depthTest === false) { DT.set(x.material, false); x.material.depthTest = true; } });
  else { for (const m of DT.keys()) m.depthTest = false; DT.clear(); } } catch {} }
function showSelf() { depthOn(false); if (hidden) { try { hidden.av.visible = true; hidden.tag.visible = true; } catch {} } hidden = null; clearInterval(hideIv); hideIv = 0; }
function hideSelf(o) { showSelf(); depthOn(true); hidden = o; const f = () => { try { if (hidden) { hidden.av.visible = false; if (hidden.tag) hidden.tag.visible = false; } } catch {} }; f(); hideIv = setInterval(f, 150); }
/* over the shoulder */
let bar = null;
function showBar(id) {
  const host = document.getElementById("hq"); if (!host) return;
  if (!bar) { bar = document.createElement("div"); bar.className = "cx-pov"; host.style.position ||= "relative"; host.appendChild(bar);
    bar.addEventListener("click", e => { if (e.target.closest("[data-povx]")) SC.exitPov(); if (e.target.closest("[data-povfull]")) { try { openWall(bar.dataset.id); } catch {} } }); }
  const a = S.agents.find(x => x.id === id); bar.dataset.id = id; bar.hidden = false;
  bar.innerHTML = `<span><b>${String(a?.name || "").replace(/[<>&]/g, "")}'s screen</b> · live</span><button type="button" data-povfull>Full screen</button><button type="button" data-povx>Back to city</button>`;
}
SC.exitPov = function () { if (bar) bar.hidden = true; showSelf(); try { if (HQ._minD != null) HQ.controls.minDistance = HQ._minD; const p = HQ.controls.target.clone(); HQ.flyTo = p; HQ.flyOff = new THREE.Vector3(0, 9, 13); } catch {} SC.pov = null; };
SC.pov = null; SC._tween = 0;
function hook() {
  if (typeof HQ === "undefined" || !HQ || HQ._screens) return !!(typeof HQ !== "undefined" && HQ && HQ._screens);
  HQ._screens = true;
  const baseDraw = HQ.drawScreen;
  HQ.drawScreen = function (o) { try { faceAgent(o); drawDesktop(o); } catch (e) { if (!SC._warned) { SC._warned = true; console.warn("CX screens", e); } try { baseDraw.call(this, o); } catch {} } };
  const baseVisit = HQ.visit; HQ.visit = function (agentId, tool) { TOOL[agentId] = tool; return baseVisit.call(this, agentId, tool); };
  const baseSelect = HQ.select;
  HQ.select = function (id, fly) {
    baseSelect.call(this, id, fly);
    const o = this.offices?.[id];
    if (fly && o && SC.povOn()) {
      const grp = o.grp; grp.updateMatrixWorld(true);
      const target = grp.localToWorld(new THREE.Vector3(0, 1.3, 0.55)), eye = grp.localToWorld(new THREE.Vector3(0, 1.52, -1.08));   // their eyes, at the chair
      if (this._minD == null) this._minD = this.controls.minDistance;
      this.controls.minDistance = 0.3;   // the city view keeps people from zooming into walls; over the shoulder needs to be close
      this.flyTo = null; SC.pov = id; showBar(id); hideSelf(o);
      // a time-based move (0.8 s), so it arrives on any device, however slow its frame rate
      const cam = this.camera, ctl = this.controls, p0 = cam.position.clone(), t0 = ctl.target.clone(), start = performance.now(), me = ++SC._tween;
      const step = () => { if (me !== SC._tween) return; const k = Math.min(1, (performance.now() - start) / 800), e = k * k * (3 - 2 * k);
        cam.position.lerpVectors(p0, eye, e); ctl.target.lerpVectors(t0, target, e); ctl.update(); if (k < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    } else { if (bar) bar.hidden = true; showSelf(); if (this._minD != null) this.controls.minDistance = this._minD; }
  };
  return true;
}
function start() { if (!hook()) { let n = 0; const iv = setInterval(() => { if (hook() || ++n > 120) clearInterval(iv); }, 500); } }
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
(CX.features = CX.features || {}).extraActions = (CX.features.extraActions || []).concat([
  () => ({ kind: "Action", label: `Over the shoulder: ${SC.povOn() ? "on" : "off"}`, sub: "tapping someone shows their screen from behind their chair (tap to switch)",
    run: () => { ls.set(POVKEY, !SC.povOn()); try { toast(`Over the shoulder is ${SC.povOn() ? "on" : "off"}.`); } catch {} } }),
]);
