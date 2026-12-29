#!/usr/bin/env node
/*
 * shoot.js: the Carcass QA harness. It starts the station server on a built copy of the live page, drives the page in
 * headless Chromium and records what the city looks like and whether it works.
 *
 *   python3 tools/build_live.py --out /tmp/qa/page.html
 *   node tools/qa/shoot.js --page /tmp/qa/page.html --out /tmp/qa/shots [--port 8871] [--keep-server]
 *                          [--three <three.min.js>] [--orbit <OrbitControls.js>]
 *
 * It logs in as the owner and installs the starter crew, then takes desktop (1360 x 860) screenshots of the City view,
 * an office close-up and every section tab, and phone (390 x 844) screenshots of the City and the Inbox. It samples the
 * frame rate for 5 s, lists the CX modules present, counts draw calls and triangles, and checks that people walking far
 * from their desks keep their feet on the ground. Everything goes into <out>/report.json (plus <out>/server.log), and a
 * short summary is printed.
 *
 * Exit 0: no page errors and nothing failed. 1: page errors, a CX module threw (the page caught it and fell back to its
 * own code), or walking people float or sink. 2: the harness itself could not finish (server, browser or login), so
 * there is no verdict. The server runs on a fresh temporary data dir and is always stopped at the end, even on failure,
 * unless --keep-server is given.
 *
 * An ES module (the repo's package.json says "type": "module"). Playwright is loaded with require() so NODE_PATH and
 * global installs still work.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import net from 'net';
import http from 'http';
import { spawn } from 'child_process';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const THREE_DIR = '/tmp/claude-0/-home-user/8404e8db-a46a-5a29-a205-716614987dde/scratchpad/three/package';
const USAGE = `usage: node tools/qa/shoot.js --page <built.html> --out <dir> [--port 8871] [--keep-server]
                         [--three <three.min.js>] [--orbit <OrbitControls.js>] [--views <json>]
  --page         a built copy of the live page (python3 tools/build_live.py --out <file>)
  --out          where report.json, server.log and the screenshots go (created if missing)
  --port         port for the station server this run starts (default 8871)
  --views        extra City shots: [{"name":"aerial","pos":[0,300,300],"target":[0,0,0]}] saves desk-view-aerial.png
  --keep-server  leave that server running afterwards (prints its pid and how to stop it)
  --three        local three.js r128 served in place of the CDN copy
                 (default ${THREE_DIR}/build/three.min.js)
  --orbit        local OrbitControls.js served in place of the CDN copy
                 (default ${THREE_DIR}/examples/js/controls/OrbitControls.js)
exit: 0 pass, 1 the page failed a check (see report.json), 2 the harness could not finish (no verdict)`;

const TOKEN = 'owner-secret';
const DESKTOP = { width: 1360, height: 860 };
const PHONE = { width: 390, height: 844 };
const BROWSER_ARGS = ['--no-proxy-server', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const DEFAULT_CAM = { pos: [0, 120, 170], target: [0, 0, 0] };   // where the page starts the camera (CONTRACT.md)
// The menu groups in live/src/CONTRACT.md. A tab missing here is still shot, as group "other".
const GROUPS = { today: 'Home', live: 'Crew', station: 'Crew', command: 'Crew', armory: 'Crew', approvals: 'Work', inbox: 'Work', jobs: 'Work', board: 'Work', files: 'Work', money: 'Money', insights: 'Money', economy: 'Money', golive: 'Money', city: 'World', discover: 'World', frontier: 'World' };
// The functions each CX module must export (CONTRACT.md), and the file that owns each.
const CX_API = {
  'tex.get': '10-tex-ground.js', 'tex.repeat': '10-tex-ground.js', 'render.setup': '20-render-atmosphere.js', 'render.tick': '20-render-atmosphere.js',
  mat: '21-render-materials.js', realize: '21-render-materials.js', label: '21-render-materials.js', 'people.build': '30-people-body.js',
  'people.pose': '31-people-motion.js', 'camp.hut': '40-camp.js', 'camp.streetscape': '40-camp.js', 'towers.dept': '41-towers.js',
  'towers.district': '41-towers.js', 'backdrop.skyline': '50-backdrop-skyline.js', 'backdrop.terrain': '51-backdrop-terrain.js',
  'backdrop.build': '51-backdrop-terrain.js', 'backdrop.tick': '51-backdrop-terrain.js', 'menu.init': '60-ui-menu.js',
};
// What the page logs when it catches an exception from a CX module and falls back to its own code.
const CX_CATCH = ['CX render setup', 'CX label', 'CX hut', 'CX tower', 'CX backdrop', 'CX streetscape', 'CX district', 'CX people', 'CX onHeight', 'CX pose', 'CX tick'];
// CONTRACT.md: walking feet are on the ground "once more than about 2.5 m from home". Sample for 6 s; on a slow
// (software-rendered) run the page advances at most 0.05 s per frame, so keep sampling up to 25 s until someone has
// walked that far.
const FEET = { far: 3.0, tol: 0.15, minMs: 6000, maxMs: 25000 };
const MAX_ITEMS = 200;

class Fatal extends Error {}
const wait = ms => new Promise(r => setTimeout(r, ms));
const r3 = v => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1000) / 1000);
let SERVER = null, KEEP = false, MAP = null;

function usage(msg) { if (msg) console.error(`shoot.js: ${msg}`); console.error(USAGE); process.exit(2); }

function parseArgs(argv) {
  const a = { port: 8871, three: path.join(THREE_DIR, 'build/three.min.js'), orbit: path.join(THREE_DIR, 'examples/js/controls/OrbitControls.js'), keepServer: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], val = () => (i + 1 < argv.length ? argv[++i] : usage(`${k} needs a value`));
    if (k === '--page') a.page = val(); else if (k === '--out') a.out = val(); else if (k === '--port') a.port = Number(val());
    else if (k === '--three') a.three = val(); else if (k === '--orbit') a.orbit = val(); else if (k === '--keep-server') a.keepServer = true;
    else if (k === '--views') { try { a.views = JSON.parse(val()); } catch { usage('--views takes JSON: [{"name":"x","pos":[x,y,z],"target":[x,y,z]}]'); } }
    else if (k === '-h' || k === '--help') { console.log(USAGE); process.exit(0); } else usage(`unknown option ${k}`);
  }
  if (!a.page || !a.out) usage('--page and --out are required');
  if (!Number.isInteger(a.port) || a.port < 1 || a.port > 65535) usage('--port must be a port number');
  for (const k of ['page', 'out', 'three', 'orbit']) a[k] = path.resolve(a[k]);
  if (!fs.existsSync(a.page)) usage(`no page at ${a.page} (build one: python3 tools/build_live.py --out <file>)`);
  return a;
}

// ---- the server -------------------------------------------------------------------------------------------------

function portOpen(port) {
  return new Promise(res => {
    const s = net.connect({ host: '127.0.0.1', port }), done = v => { s.destroy(); res(v); };
    s.once('connect', () => done(true)); s.once('error', () => done(false)); s.setTimeout(1500, () => done(false));
  });
}

function getStatus(url, ms = 3000) {   // a plain GET to the local server, never through a proxy; 0 = no answer
  return new Promise(res => {
    const rq = http.get(url, { timeout: ms }, resp => { resp.resume(); res(resp.statusCode); });
    rq.on('timeout', () => { rq.destroy(); res(0); }); rq.on('error', () => res(0));
  });
}

const tail = (file, n = 15) => { try { return fs.readFileSync(file, 'utf8').trim().split('\n').slice(-n).join('\n'); } catch { return ''; } };
const groupAlive = pid => { try { process.kill(-pid, 0); return true; } catch { return false; } };

async function startServer(o, R) {
  if (await portOpen(o.port)) throw new Fatal(`port ${o.port} is already in use by another process; pick a free one with --port`);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carcass-qa-'));
  const logFile = path.join(o.out, 'server.log'), fd = fs.openSync(logFile, 'w');
  const env = { ...process.env, CARCASS_DATA_DIR: dataDir, CARCASS_NO_WORKER: '1', CARCASS_OWNER_TOKEN: TOKEN, CARCASS_BOOTSTRAP: '0',
    ANTHROPIC_API_KEY: 'fake', CARCASS_LIVE_PAGE: o.page };
  const code = `import uvicorn; from carcass import app; uvicorn.run(app.app, host='127.0.0.1', port=${o.port}, log_level='warning')`;
  // detached: the server gets its own process group, so uv and the python it starts are stopped together
  const child = spawn('uv', ['run', '--no-sync', 'python', '-c', code], { cwd: REPO, env, detached: true, stdio: ['ignore', fd, fd] });
  fs.closeSync(fd);
  const srv = SERVER = { child, pid: child.pid, port: o.port, dataDir, logFile, exited: null, stopped: false };
  child.on('exit', (c, sig) => { srv.exited = { code: c, signal: sig }; });
  child.on('error', e => { srv.exited = { error: e.message }; });
  Object.assign(R.server, { port: o.port, log: logFile, data_dir: dataDir, command: `uv run --no-sync python -c "${code}"` });
  const until = Date.now() + 90000;
  while (Date.now() < until) {
    if (srv.exited) throw new Fatal(`the server stopped before it answered (${JSON.stringify(srv.exited)}); ${logFile}:\n${tail(logFile)}`);
    const st = await getStatus(`http://127.0.0.1:${o.port}/station`);
    if (st === 200) { R.server.pid = srv.pid; return srv; }
    if (st) throw new Fatal(`the server answered /station with HTTP ${st}; ${logFile}:\n${tail(logFile)}`);
    await wait(500);
  }
  throw new Fatal(`the server did not answer /station within 90 s; ${logFile}:\n${tail(logFile)}`);
}

async function stopServer(srv) {
  if (!srv || srv.stopped || !srv.pid) return;
  const signal = s => { try { process.kill(-srv.pid, s); } catch {} };
  signal('SIGTERM');
  for (let i = 0; i < 60 && groupAlive(srv.pid); i++) await wait(100);
  if (groupAlive(srv.pid)) { signal('SIGKILL'); for (let i = 0; i < 30 && groupAlive(srv.pid); i++) await wait(100); }
  srv.stopped = !groupAlive(srv.pid);
  srv.portClosed = !(await portOpen(srv.port));
  try { fs.rmSync(srv.dataDir, { recursive: true, force: true }); } catch {}
}

// The last line of defence: whatever happens, never leave the server running (unless --keep-server).
process.on('exit', () => {
  if (SERVER && SERVER.pid && !SERVER.stopped && !KEEP) {
    try { process.kill(-SERVER.pid, 'SIGKILL'); } catch {}
    try { fs.rmSync(SERVER.dataDir, { recursive: true, force: true }); } catch {}
  }
});
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { console.error(`shoot.js: ${sig}, stopping`); process.exit(2); });
process.on('uncaughtException', e => { console.error(`shoot.js: ${e && e.stack || e}`); process.exit(2); });
process.on('unhandledRejection', e => { console.error(`shoot.js: ${e && e.stack || e}`); process.exit(2); });

// ---- where an error comes from: a line of the served page -> "page line N" or "NN-module.js line M (as built)" --------

function slotMap(text) {
  const start = text.indexOf('<script id="cx-js">');
  if (start < 0) return null;
  const end = text.indexOf('</script', start), lineAt = off => text.slice(0, off).split('\n').length;
  const mods = [], re = /^\/\* (\d\d-[\w.-]+\.js) \*\/$/gm;
  re.lastIndex = start;
  for (let m; (m = re.exec(text)) && m.index < end;) mods.push({ name: m[1], line: lineAt(m.index) });
  return { first: lineAt(start), last: lineAt(end), mods };
}

function whereLine(pageLine) {
  if (MAP && pageLine >= MAP.first && pageLine <= MAP.last) {
    let mod = null;
    for (const x of MAP.mods) if (x.line <= pageLine) mod = x;
    return mod ? `${mod.name} line ${pageLine - mod.line - 1} (as built)` : `cx-js slot, page line ${pageLine}`;
  }
  return `page line ${pageLine}`;
}

// The server wraps the page in a one-line shell, so served line N is page line N - 1.
const whereText = s => { const m = /\/station:(\d+):(\d+)/.exec(String(s || '')); return m ? whereLine(Number(m[1]) - 1) : null; };
function whereLoc(loc) {
  if (!loc || !loc.url) return null;
  if (/\/station$/.test(loc.url.split(/[?#]/)[0])) return whereLine(loc.lineNumber);   // lineNumber is 0-based
  return `${loc.url.slice(0, 200)}:${loc.lineNumber + 1}`;
}

// ---- the browser --------------------------------------------------------------------------------------------------

const push = (list, item, R) => { if (list.length < MAX_ITEMS) list.push(item); else R.errors.dropped++; };

async function openPage(browser, label, ctxOpts, o, R) {
  const ctx = await browser.newContext({ reducedMotion: 'no-preference', ...ctxOpts });
  const three = fs.readFileSync(o.three), orbit = fs.readFileSync(o.orbit);
  await ctx.route(/.*/, route => {
    const url = route.request().url(), quiet = pr => pr.catch(() => {});   // a request can outlive its page; that's fine
    if (/three\.min\.js/.test(url)) return quiet(route.fulfill({ body: three, contentType: 'text/javascript' }));
    if (/OrbitControls\.js/.test(url)) return quiet(route.fulfill({ body: orbit, contentType: 'text/javascript' }));
    if (/fonts\.googleapis\.com/.test(url)) return quiet(route.fulfill({ body: '', contentType: 'text/css' }));
    let host = '';
    try { host = new URL(url).hostname; } catch {}
    if (/^(127\.0\.0\.1|localhost|\[::1\])$/.test(host)) return quiet(route.continue());
    const seen = R.external_requests.find(x => x.url === url.slice(0, 300));   // CONTRACT.md: no external URLs
    if (seen) seen.count++; else if (R.external_requests.length < MAX_ITEMS) R.external_requests.push({ ctx: label, url: url.slice(0, 300), count: 1 });
    return quiet(route.abort());
  });
  // the app opens on Today (87-today.js); the city checks below need the City first, as the owner can pick it
  await ctx.addInitScript(() => { try { localStorage.setItem('carcass.home', 'city'); } catch {} });
  const page = await ctx.newPage();
  page.on('pageerror', e => push(R.errors.page, { ctx: label, message: String(e && e.message || e).slice(0, 2000),
    where: whereText(e && e.stack), stack: String(e && e.stack || '').split('\n').slice(0, 6).join('\n') }, R));
  page.on('crash', () => push(R.errors.page, { ctx: label, message: 'the page crashed', where: null }, R));
  page.on('console', m => {
    const type = m.type(), text = m.text(), loc = m.location();
    if (type !== 'error' && !text.startsWith('CX')) return;
    // the runtime asks /api/station/info before anyone has signed in; that 401 is expected
    const signInProbe = /status of 401/.test(text) && /\/api\/station\/info/.test(loc && loc.url || '');
    const kind = CX_CATCH.some(p => text.startsWith(p)) ? 'cx-exception' : text.startsWith('CX') ? 'cx' : signInProbe ? 'expected' : 'error';
    push(R.errors.console, { ctx: label, type, kind, text: text.slice(0, 2000), where: whereText(text) || whereLoc(loc) }, R);
  });
  return { ctx, page };
}

// The sign-in box appears once the page has parsed (DOMContentLoaded). On a busy machine (other software-rendered
// browsers) that can take a while, so allow up to 2.5 minutes and try a second load before giving up; a retry is
// reported, with whether the server itself was answering.
async function login(page, o, label, R) {
  const url = `http://127.0.0.1:${o.port}/station`;
  let err = null, server = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await page.goto(url, { waitUntil: 'commit', timeout: 60000 });
      await page.waitForSelector('#crcTok', { timeout: 90000 });
      if (attempt > 1) R.warnings.push(`${label}: the page loaded only on the second try (first try: ${err.message.split('\n')[0]}; ${server})`);
      err = null;
      break;
    } catch (e) {
      err = e;
      const st = await getStatus(url, 10000);
      server = st ? `the server answered /station with HTTP ${st} from outside the browser` : 'the server did not answer /station either';
    }
  }
  if (err) throw new Fatal(`${label}: the sign-in box (#crcTok) never appeared, twice: ${err.message.split('\n')[0]}; ${server}`);
  await page.fill('#crcTok', TOKEN);
  await page.click('form button');
  try { await page.waitForFunction(() => typeof db !== 'undefined' && db, null, { timeout: 60000 }); }
  catch (e) { throw new Fatal(`${label}: signed in, but the page's database (db) never became ready: ${e.message.split('\n')[0]}`); }
}

async function settleOffices(page, maxMs) {   // wait until the number of desks in the 3D city stops changing
  const t0 = Date.now();
  let last = -2, same = 0, n = -1;
  while (Date.now() - t0 < maxMs) {
    n = await page.evaluate(() => (typeof HQ !== 'undefined' && HQ.ok ? Object.keys(HQ.offices).length : -1));
    if (n > 0 && n === last) { if (++same >= 4) break; } else same = 0;
    last = n;
    await wait(500);
  }
  return n;
}

// A screenshot waits for a fresh frame; under software WebGL on a busy machine that can be slow. Allow 90 s, try once
// more, and if it still fails note it and carry on: one missing picture shouldn't cost the whole run.
async function shot(page, o, R, file, view, what) {
  await page.evaluate(() => (document.fonts ? document.fonts.ready.then(() => true) : true)).catch(() => {});
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await page.screenshot({ path: path.join(o.out, file), timeout: 90000 });
      R.screenshots.push({ file, view, what });
      if (attempt > 1) R.warnings.push(`${file}: the screenshot needed a second try`);
      return;
    } catch (e) {
      if (attempt > 1) R.warnings.push(`${file}: no screenshot (${e.message.split('\n')[0]})`);
    }
  }
}

const setCamera = (page, cam) => page.evaluate(c => {
  HQ.flyTo = null; HQ.displayMode = false;
  HQ.camera.position.set(...c.pos); HQ.controls.target.set(...c.target); HQ.controls.update();
}, cam);

const renderInfo = page => page.evaluate(() => {
  const i = HQ.renderer.info;
  return { calls: i.render.calls, triangles: i.render.triangles, points: i.render.points, lines: i.render.lines,
    geometries: i.memory.geometries, textures: i.memory.textures, programs: (i.programs || []).length };
});

const pageInfo = page => page.evaluate(api => {
  const out = { hq: typeof HQ !== 'undefined' && !!HQ.ok }, CX = window.CX;
  out.cx = { present: !!CX && typeof CX === 'object', modules: {}, api: {} };
  if (out.cx.present) for (const k of Object.keys(CX)) {
    const v = CX[k];
    out.cx.modules[k] = { type: typeof v, keys: v && (typeof v === 'object' || typeof v === 'function') ? Object.keys(v) : [] };
  }
  for (const p of api) { const [a, b] = p.split('.'), v = b ? CX?.[a]?.[b] : CX?.[a]; out.cx.api[p] = typeof v === 'function'; }
  if (!out.hq) return out;
  const r = HQ.renderer, gl = r.getContext(), name = (v, ks) => ks.find(k => THREE[k] === v) || String(v);
  let glName = '';
  try { const ext = gl.getExtension('WEBGL_debug_renderer_info'); glName = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); } catch {}
  const bg = HQ.scene.background;
  out.renderer = { gl: glName, webgl2: typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext,
    outputEncoding: name(r.outputEncoding, ['LinearEncoding', 'sRGBEncoding']),
    toneMapping: name(r.toneMapping, ['NoToneMapping', 'LinearToneMapping', 'ReinhardToneMapping', 'CineonToneMapping', 'ACESFilmicToneMapping']),
    shadows: r.shadowMap.enabled ? name(r.shadowMap.type, ['BasicShadowMap', 'PCFShadowMap', 'PCFSoftShadowMap', 'VSMShadowMap']) : 'off',
    pixelRatio: r.getPixelRatio(), background: bg && bg.isColor ? '#' + bg.getHexString() : bg ? 'not a THREE.Color' : 'none',
    fog: HQ.scene.fog ? (HQ.scene.fog.isFogExp2 ? 'FogExp2' : 'Fog') : 'none' };
  let objects = 0, meshes = 0, instanced = 0, instances = 0;
  const mats = new Set();
  HQ.scene.traverse(x => {
    objects++;
    if (x.isMesh) { meshes++; if (x.isInstancedMesh) { instanced++; instances += x.count; } }
    if (x.material) [].concat(x.material).forEach(m => mats.add(m));
  });
  const all = [...mats];
  out.scene = { objects, meshes, instanced_meshes: instanced, instances, materials: all.length,
    cx_materials: all.filter(m => m.userData && m.userData.cx === true).length, standard_materials: all.filter(m => m.isMeshStandardMaterial).length,
    offices: Object.keys(HQ.offices).length, towers: Object.keys(HQ.towers || {}).length };
  return out;
}, Object.keys(CX_API));

const sampleFrames = (page, ms) => page.evaluate(ms => new Promise(res => {   // count requestAnimationFrame callbacks
  const ts = [];
  const step = t => { ts.push(t); if (t - ts[0] < ms) requestAnimationFrame(step); else res(ts); };
  requestAnimationFrame(step);
}), ms);

function frameStats(ts) {
  if (!ts || ts.length < 2) return { seconds: 0, frames: 0, fps: 0 };
  const d = [];
  for (let i = 1; i < ts.length; i++) d.push(ts[i] - ts[i - 1]);
  const s = [...d].sort((a, b) => a - b), q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))], secs = (ts[ts.length - 1] - ts[0]) / 1000;
  return { seconds: +secs.toFixed(2), frames: d.length, fps: +(d.length / secs).toFixed(1), ms_avg: +(1000 * secs / d.length).toFixed(1),
    ms_p50: +q(0.5).toFixed(1), ms_p95: +q(0.95).toFixed(1), ms_max: +s[s.length - 1].toFixed(1) };
}

// For every desk: does it have CX.people joints (o.j)? Then, over at least 6 s, the world y of each person's feet (the
// av origin) and of the ground under them while they are out on a walk more than FEET.far metres from home. Idle people
// with joints are sent on a walk first (the page's own trip logic, started now instead of after a random delay).
const samplePeople = (page, F) => page.evaluate(F => new Promise(res => {
  const offices = Object.entries(HQ.offices), wp = new THREE.Vector3(), gp = new THREE.Vector3();
  const rows = offices.map(([id, o]) => ({ id, name: o.agent && o.agent.name || id, dept: typeof deptOf === 'function' && o.agent ? deptOf(o.agent) : null,
    has_j: !!o.j, samples: 0, trip_samples: 0, far_samples: 0, max_dist: 0, min_y: Infinity, max_y: -Infinity,
    far_min_y: null, far_max_y: null, ground_y: null, min_dev: null, max_dev: null }));
  let nudged = 0;
  for (const [, o] of offices) if (o.j && !o.trip && o.state !== 'working') { o.nextTrip = 0; nudged++; }
  const t0 = performance.now();
  const step = () => {
    offices.forEach(([, o], k) => {
      const r = rows[k];
      if (!o.av || !o.grp) return;
      o.av.getWorldPosition(wp);   // updates the world matrices of av and its parents first
      const dist = Math.hypot(o.av.position.x - o.home.x, o.av.position.z - o.home.z);
      r.samples++; r.max_dist = Math.max(r.max_dist, dist); r.min_y = Math.min(r.min_y, wp.y); r.max_y = Math.max(r.max_y, wp.y);
      if (!o.trip) return;
      r.trip_samples++;
      if (dist <= F.far) return;
      const g = o.grp.localToWorld(gp.set(o.av.position.x, -o.grp.position.y, o.av.position.z)).y, dev = wp.y - g;   // CONTRACT: ground = -grp.position.y, desk-local
      r.far_samples++; r.ground_y = g;
      r.far_min_y = r.far_min_y == null ? wp.y : Math.min(r.far_min_y, wp.y); r.far_max_y = r.far_max_y == null ? wp.y : Math.max(r.far_max_y, wp.y);
      r.min_dev = r.min_dev == null ? dev : Math.min(r.min_dev, dev); r.max_dev = r.max_dev == null ? dev : Math.max(r.max_dev, dev);
    });
    const el = performance.now() - t0, someoneFar = rows.some(r => r.has_j && r.far_samples > 0), someoneOut = offices.some(([, o]) => o.j && o.trip);
    if (el >= F.maxMs || (el >= F.minMs && (someoneFar || !someoneOut))) res({ rows, nudged, ms: Math.round(el) }); else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}), F);

function judgePeople(raw) {
  const agents = raw.rows.map(r => {
    let status;
    if (!r.has_j) status = 'no CX.people joints (original figure): not checked';
    else if (!r.far_samples) status = r.trip_samples ? `walked only ${r.max_dist.toFixed(1)} m from home: not checked` : 'stayed at the desk: not checked';
    else if (r.max_dev > FEET.tol) status = 'FLOATS';
    else if (r.min_dev < -FEET.tol) status = 'SINKS';
    else status = 'ok';
    return { ...r, min_y: r3(r.min_y), max_y: r3(r.max_y), far_min_y: r3(r.far_min_y), far_max_y: r3(r.far_max_y), ground_y: r3(r.ground_y),
      min_dev: r3(r.min_dev), max_dev: r3(r.max_dev), max_dist: r3(r.max_dist), status };
  });
  const withJ = agents.filter(a => a.has_j), checked = withJ.filter(a => a.far_samples), bad = checked.filter(a => a.status !== 'ok');
  const verdict = bad.length ? 'FAIL' : checked.length ? 'PASS' : 'NOT VERIFIED';
  return { offices: agents.length, with_j: withJ.length, without_j: agents.filter(a => !a.has_j).map(a => a.name), nudged: raw.nudged,
    window_ms: raw.ms, far_threshold_m: FEET.far, tolerance_m: FEET.tol, checked: checked.length, ok: checked.length - bad.length,
    floating: bad.map(a => `${a.name} ${a.status.toLowerCase()} (feet ${a.min_dev} to ${a.max_dev} m from the ground)`), verdict, agents };
}

// ---- the run ------------------------------------------------------------------------------------------------------

async function run(o, R) {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch (e) { throw new Fatal(`can't load playwright (${e.message.split('\n')[0]}); install it or set NODE_PATH to where it lives`); }
  try { R.env.playwright = require('playwright/package.json').version; } catch { R.env.playwright = 'unknown'; }
  for (const f of [o.three, o.orbit]) if (!fs.existsSync(f)) throw new Fatal(`missing ${f} (pass --three / --orbit)`);
  MAP = slotMap(fs.readFileSync(o.page, 'utf8'));
  R.page_modules = MAP ? MAP.mods.map(m => m.name) : null;
  if (!MAP) R.warnings.push('the page has no <script id="cx-js"> slot: is it a built copy of live/carcass-live.html?');

  let t = Date.now();
  const lap = name => { R.timings_ms[name] = Date.now() - t; t = Date.now(); };   // how long each step took (a busy machine shows here)
  await startServer(o, R);
  lap('server_start');
  console.log(`shoot.js: server up on 127.0.0.1:${o.port} (pid ${SERVER.pid}); driving Chromium...`);
  // One browser per viewport: software WebGL runs in the browser's GPU process, and after a heavy desktop scene a new
  // page in the same browser can stall for a long time. A fresh browser for the phone starts clean.
  const launch = async () => { const b = await chromium.launch({ args: BROWSER_ARGS }); R.env.chromium = b.version(); return b; };
  const close = b => Promise.race([b.close().catch(() => {}), wait(15000)]);
  let browser = await launch();
  try {
    // ---- desktop
    const d = await openPage(browser, 'desktop', { viewport: DESKTOP }, o, R), p = d.page;
    await login(p, o, 'desktop', R);
    lap('desktop_sign_in');
    const crewErr = await p.evaluate(async () => { try { await installCrew(); return null; } catch (e) { return String(e && e.stack || e); } });
    if (crewErr) R.warnings.push(`installCrew() threw: ${crewErr.split('\n')[0]}`);
    const n = await settleOffices(p, 30000);
    await wait(2500);
    lap('crew_install');
    const info = await pageInfo(p);
    if (!info.hq) throw new Fatal('the 3D city did not start (HQ.ok is false): WebGL or three.js failed to load in this browser');
    R.cx = { present: info.cx.present, modules: info.cx.modules, missing_api: Object.keys(CX_API).filter(k => !info.cx.api[k]).map(k => `CX.${k} (${CX_API[k]})`) };
    R.renderer = info.renderer; R.scene = info.scene;
    if (n <= 0) R.warnings.push('no desks appeared in the city after installing the crew');

    await setCamera(p, DEFAULT_CAM); await wait(1500);
    await shot(p, o, R, 'desk-city.png', 'desktop 1360x860', 'City, default camera');
    R.render.city = await renderInfo(p);
    R.fps = { ...frameStats(await sampleFrames(p, 5000)), view: 'City, default camera',
      note: 'headless Chromium with SwiftShader (software WebGL): compare builds with it, not devices' };
    lap('city_and_fps');
    if ((o.views || []).length) await p.evaluate(() => { try { CX.features.closeModal(); } catch {} });   // the welcome tour would cover the view
    for (const v of o.views || []) {
      await setCamera(p, { pos: v.pos, target: v.target || [0, 0, 0] }); await wait(v.wait || 2000);
      await shot(p, o, R, `desk-view-${String(v.name).replace(/[^\w-]/g, '')}.png`, 'desktop 1360x860', `City, ${v.name}`);
    }

    const office = await p.evaluate(() => {
      const e = Object.entries(HQ.offices)[0];
      if (!e) return null;
      const [id, o] = e, w = o.grp.getWorldPosition(new THREE.Vector3()), target = [w.x, w.y + 0.9, w.z + 0.2];
      HQ.flyTo = null; HQ.displayMode = false;
      HQ.controls.target.set(...target); HQ.camera.position.set(w.x + 4, w.y + 5.4, w.z + 4.2); HQ.controls.update();
      return { id, name: o.agent && o.agent.name || id, desk: [w.x, w.y, w.z].map(v => Math.round(v * 100) / 100) };
    });
    if (office) {
      await wait(1800);
      await shot(p, o, R, 'desk-office.png', 'desktop 1360x860', `close-up of ${office.name}'s desk at (${office.desk.join(', ')})`);
      R.render.office = await renderInfo(p);
    } else R.warnings.push('no office to fly to: HQ.offices is empty');
    await setCamera(p, DEFAULT_CAM); await wait(500);
    lap('office_close_up');

    R.people = judgePeople(await samplePeople(p, FEET));
    lap('people_check');

    const tabs = await p.evaluate(() => [...document.querySelectorAll('#nav button[data-tab]')].map(b => ({ tab: b.dataset.tab,
      label: (b.textContent || '').trim().replace(/\s+/g, ' ') || b.getAttribute('aria-label') || '' })));
    if (!tabs.length) R.warnings.push('no section tabs (#nav button[data-tab]) found');
    for (const t of tabs) {
      // a DOM click, as the CX menu does it: the original buttons may be hidden behind the new menu
      const found = await p.evaluate(id => { const b = document.querySelector(`#nav button[data-tab="${CSS.escape(id)}"]`); if (b) b.click(); return !!b; }, t.tab);
      if (!found) { R.warnings.push(`tab button "${t.tab}" disappeared before it could be clicked`); continue; }
      await wait(1300);
      const st = await p.evaluate(id => { const b = document.querySelector(`#nav button[data-tab="${CSS.escape(id)}"]`);
        return { selected: !!b && b.getAttribute('aria-selected') === 'true', body_tab: document.body.dataset.tab || null }; }, t.tab);
      const file = `desk-tab-${t.tab.replace(/[^\w-]/g, '_')}.png`;
      await shot(p, o, R, file, 'desktop 1360x860', `tab ${t.tab} (${GROUPS[t.tab] || 'other'})`);
      R.tabs.push({ ...t, group: GROUPS[t.tab] || 'other', ...st, file });
    }
    lap('tabs');
  } finally {
    await close(browser);
  }

  browser = await launch();
  try {
    // ---- phone
    const m = await openPage(browser, 'phone', { viewport: PHONE, isMobile: true, hasTouch: true }, o, R), q = m.page;
    await login(q, o, 'phone', R);
    lap('phone_sign_in');
    await settleOffices(q, 30000);
    await wait(2500);
    await shot(q, o, R, 'phone-city.png', 'phone 390x844', 'City');
    const before = await q.evaluate(() => ({ hq: typeof HQ !== 'undefined' && !!HQ.ok, scroll_width: document.documentElement.scrollWidth, width: innerWidth }));
    await q.evaluate(() => document.querySelector('#nav button[data-tab="inbox"]')?.click());
    await wait(1300);
    await shot(q, o, R, 'phone-tab-inbox.png', 'phone 390x844', 'tab inbox (Work)');
    const after = await q.evaluate(() => ({ selected: document.querySelector('#nav button[data-tab="inbox"]')?.getAttribute('aria-selected') === 'true',
      scroll_width: document.documentElement.scrollWidth }));
    R.phone = { hq: before.hq, width: before.width, city_scroll_width: before.scroll_width, inbox_scroll_width: after.scroll_width, inbox_selected: after.selected };
    lap('phone_shots');
  } finally {
    await close(browser);
  }
}

function judge(R) {
  for (const e of R.errors.page) R.failures.push(`page error (${e.ctx}): ${e.message.split('\n')[0]}${e.where ? ` [${e.where}]` : ''}`);
  for (const e of R.errors.console.filter(x => x.kind === 'cx-exception')) R.failures.push(`a CX module threw and the page fell back (${e.ctx}): ${e.text.split('\n')[0]}${e.where ? ` [${e.where}]` : ''}`);
  if (R.people && R.people.verdict === 'FAIL') {
    const n = R.people.floating.length;
    R.failures.push(`${n} of ${R.people.checked} people float or sink while walking: ${R.people.floating.slice(0, 4).join('; ')}${n > 4 ? `; and ${n - 4} more (people.agents in report.json)` : ''}`);
  }
  if (R.people && R.people.verdict === 'NOT VERIFIED') R.warnings.push(R.people.with_j ? 'feet check not verified: nobody with CX.people joints walked far enough from home' : 'feet check not verified: no desk has CX.people joints (o.j)');
  if (R.cx && R.cx.missing_api.length) R.warnings.push(`CX API missing (${R.cx.missing_api.length} of ${Object.keys(CX_API).length}): ${R.cx.missing_api.join(', ')}`);
  const plainErrors = R.errors.console.filter(x => x.kind === 'error').length;
  if (plainErrors) R.warnings.push(`${plainErrors} console error(s); see errors.console in report.json`);
  if (R.external_requests.length) R.warnings.push(`blocked ${R.external_requests.length} request(s) to outside hosts: ${R.external_requests.slice(0, 3).map(x => x.url).join(', ')}`);
  for (const t of R.tabs) if (!t.selected) R.warnings.push(`clicking tab "${t.tab}" did not select it (aria-selected is not true)`);
  if (R.phone && R.phone.city_scroll_width > R.phone.width + 1) R.warnings.push(`phone City view scrolls sideways (${R.phone.city_scroll_width}px wide in a ${R.phone.width}px screen)`);
  if (R.phone && R.phone.inbox_scroll_width > R.phone.width + 1) R.warnings.push(`phone Inbox scrolls sideways (${R.phone.inbox_scroll_width}px wide in a ${R.phone.width}px screen)`);
  if (R.phone && !R.phone.hq) R.warnings.push('the 3D city did not start on the phone (HQ.ok is false)');
  if (R.server.stopped === false) R.warnings.push(`the server (pid ${R.server.pid}) would not stop`);
}

function summary(R) {
  const f = v => (v == null ? '?' : Number(v).toLocaleString('en-US')), L = [];
  L.push(`shoot.js ${R.verdict} (exit ${R.exit_code})  page ${R.page}`);
  const s = R.server;
  if (!s.port) L.push('  server    not started');
  else L.push(`  server    127.0.0.1:${s.port}${s.pid ? `, pid ${s.pid}` : ''}, ${s.kept ? 'LEFT RUNNING (--keep-server)' : s.stopped ? `stopped${s.port_closed ? ', port closed' : ', PORT STILL ANSWERS'}` : 'not stopped'}; log ${s.log || '-'}`);
  if (R.renderer) L.push(`  renderer  ${R.renderer.gl || '?'} | ${R.renderer.webgl2 ? 'WebGL2' : 'WebGL1'} | ${R.renderer.outputEncoding} | ${R.renderer.toneMapping} | shadows ${R.renderer.shadows} | fog ${R.renderer.fog}`);
  if (R.fps) L.push(`  frames    ${R.fps.fps} fps over ${R.fps.seconds} s (p50 ${R.fps.ms_p50} ms, p95 ${R.fps.ms_p95} ms) in software WebGL; machine load ${R.env.load_start[0]} on ${R.env.cpus} CPUs`);
  if (R.render.city) L.push(`  draws     city ${f(R.render.city.calls)} calls / ${f(R.render.city.triangles)} triangles${R.render.office ? `; office ${f(R.render.office.calls)} / ${f(R.render.office.triangles)}` : ''}`);
  if (R.scene) L.push(`  scene     ${f(R.scene.objects)} objects, ${f(R.scene.meshes)} meshes (${R.scene.instanced_meshes} instanced, ${f(R.scene.instances)} instances), ${R.scene.materials} materials (${R.scene.cx_materials} cx, ${R.scene.standard_materials} standard), ${R.scene.offices} desks, ${R.scene.towers} towers`);
  if (R.cx) {
    const mods = Object.entries(R.cx.modules).map(([k, v]) => (v.keys.length ? `${k}[${v.keys.join(',')}]` : k)).join(' ');
    L.push(`  CX        ${R.cx.present && mods ? mods : 'no modules loaded'}`);
    if (R.cx.missing_api.length) L.push(`            missing ${R.cx.missing_api.length}: ${R.cx.missing_api.map(x => x.split(' ')[0]).join(', ')}`);
  }
  if (R.people) L.push(`  people    ${R.people.offices} desks, ${R.people.with_j} with joints (o.j); feet check over ${(R.people.window_ms / 1000).toFixed(1)} s: ${R.people.checked} walked > ${FEET.far} m, ${R.people.ok} ok, ${R.people.checked - R.people.ok} float/sink -> ${R.people.verdict}`);
  if (R.tabs.length) L.push(`  tabs      ${R.tabs.length} shot: ${R.tabs.map(t => t.tab + (t.selected ? '' : '(!)')).join(' ')}`);
  if (R.phone) L.push(`  phone     City + Inbox shot; page ${R.phone.city_scroll_width}px wide in ${R.phone.width}px`);
  L.push(`  errors    ${R.errors.page.length} page errors, ${R.errors.console.filter(x => x.kind === 'cx-exception').length} CX exceptions, ${R.errors.console.filter(x => x.kind === 'error').length} console errors, ${R.errors.console.filter(x => x.kind === 'cx').length} other CX messages, ${R.external_requests.length} outside requests blocked`);
  L.push(`  output    ${R.screenshots.length} screenshots + report.json in ${R.out}`);
  if (R.fatal) L.push(`  NO VERDICT: ${R.fatal}`);
  for (const x of R.failures) L.push(`  FAIL  ${x}`);
  for (const x of R.warnings) L.push(`  warn  ${x}`);
  console.log(L.join('\n'));
}

function finish(R) {   // verdict, report.json, summary; returns the exit code
  R.env.load_end = os.loadavg().map(v => +v.toFixed(2));
  judge(R);
  R.exit_code = R.fatal ? 2 : R.failures.length ? 1 : 0;
  R.verdict = R.fatal ? 'NO VERDICT' : R.failures.length ? 'FAIL' : 'PASS';
  R.finished = new Date().toISOString();
  fs.writeFileSync(path.join(R.out, 'report.json'), JSON.stringify(R, null, 2) + '\n');
  summary(R);
  return R.exit_code;
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  KEEP = o.keepServer;
  fs.mkdirSync(o.out, { recursive: true });
  const R = { tool: 'tools/qa/shoot.js', started: new Date().toISOString(), finished: null, page: o.page, out: o.out, verdict: null, exit_code: null,
    fatal: null, failures: [], warnings: [], env: { node: process.version, cpus: os.cpus().length, load_start: os.loadavg().map(v => +v.toFixed(2)) },
    timings_ms: {}, server: {}, page_modules: null, screenshots: [], tabs: [],
    fps: null, render: {}, renderer: null, scene: null, cx: null, people: null, phone: null,
    errors: { page: [], console: [], dropped: 0 }, external_requests: [] };
  const watchdog = setTimeout(() => {   // a hung browser must not keep the server alive: report what we have and stop
    R.fatal = 'gave up after 15 minutes (the page or the browser hung)';
    try { finish(R); } catch {}
    process.exit(2);   // the exit hook stops the server
  }, 15 * 60000);
  try { await run(o, R); }
  catch (e) { R.fatal = e instanceof Fatal ? e.message : String(e && e.stack || e); }
  finally {
    if (SERVER) {
      if (KEEP) { R.server.kept = true; if (SERVER.child) SERVER.child.unref(); }
      else { await stopServer(SERVER); R.server.stopped = SERVER.stopped; R.server.port_closed = SERVER.portClosed; }
    }
    clearTimeout(watchdog);
  }
  const code = finish(R);
  if (KEEP && SERVER && SERVER.pid) {
    console.log(`  the server is still running: http://127.0.0.1:${o.port}/station (token ${TOKEN})\n  stop it with: kill -- -${SERVER.pid} && rm -rf ${SERVER.dataDir}`);
  }
  process.exit(code);
}

main();
