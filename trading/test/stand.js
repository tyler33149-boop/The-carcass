/* What stands around the Trading Desk when it's tested in a browser. Haul's own stand-in (haul/test/stub.js) comes first, and gives every page
   the same market and a clock the test moves by hand. This adds the Desk's database, its bots on Vembit, and Claude's way of showing one page
   inside another. It runs in every page of the tab and only does something in the ones that need it. window.__cfg sets it up. */
(() => {
  "use strict";
  const C = window.__cfg, copy = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x))), gate = new MessageChannel(), waiting = [];
  gate.port1.onmessage = () => { const f = waiting.shift(); if (f) f(); };
  const soon = () => new Promise((go) => { waiting.push(go); gate.port2.postMessage(0); });

  // ---- one clock for everything in the tab, moved on in small steps so that nothing gets ahead of the rest. A page that's just been opened
  // inside another is waited for.
  if (window === window.top) {
    window.__inside = [];
    const pages = (w = window) => [w, ...Array.from({ length: w.frames.length }, (_, i) => w.frames[i]).flatMap(pages)].filter((x) => x.__run);
    window.__all = async (ms, step = 250) => {
      for (let t = 0; t < ms; t += step) {
        while (window.__inside.some((f) => f.isConnected && !f.__here)) await soon();
        for (const w of new Set([...pages(), ...window.__inside.filter((f) => f.isConnected).map((f) => f.contentWindow)])) await w.__run(Math.min(step, ms - t));
      }
    };
  }
  if (!C || !C.desk) return;
  const later = (ms) => new Promise((go) => setTimeout(go, ms)), claude = window.claude.use;

  // ---- the bots. C.bots is what Vembit lists. A test can change window.__bots as it goes.
  window.__bots = copy(C.bots || []);
  const own = {
    get_account: () => ({ equity: 0, available: 0, unrealisedPnl: 0, openPositions: 0 }),
    list_bots: () => ({ bots: window.__bots }),
    get_bot: ({ id }) => { const b = window.__bots.find((x) => x.id === id); return { bot: b, positions: ((b.paper || {}).positions || []).map((p) => Object.assign({ upnl: 0 }, p)), history: [] }; },
  };
  // ---- the database: what C.docs has in it, by path
  const docs = (window.__desk = copy(C.docs || {})), hear = [], one = (ref) => ({ exists: ref in docs, metadata: { fromCache: false }, data: () => copy(docs[ref]) });
  const list = (name, by, n) => { const l = Object.keys(docs).filter((k) => k.startsWith(name + "/")).map((k) => docs[k]).sort((a, b) => b[by] - a[by]).slice(0, n).map((d) => ({ data: () => copy(d) })); return { docs: l, empty: !l.length, metadata: { fromCache: false } }; };
  const listen = (tell) => { hear.push(tell); setTimeout(tell, 120); return () => {}; }, db = {
    doc: (ref) => ({ onSnapshot: (cb) => listen(() => cb(one(ref))), set: async (v) => { await later(80); docs[ref] = copy(v); for (const f of hear) f(); } }),
    collection: (name) => ({ orderBy: (by) => ({ limit: (n) => ({ onSnapshot: (cb) => listen(() => cb(list(name, by, n))) }) }) }),
  };

  // ---- one page inside another, the way the viewer does it: what's in the element is on screen until the other page starts and again if it
  // can't, and it only starts once the element can be seen. C.embed: how each try goes in turn, the last one for good. "live" or a status.
  const tries = [].concat(C.embed === undefined ? "live" : C.embed), embed = { render: async (el, call) => {
    await later(60); const room = el.attachShadow({ mode: "open" }), hears = new Set(); let now = { status: "loading" }, frame = null, went = "", wait = null; room.innerHTML = "<slot></slot>";
    const say = (s) => { now = s; for (const f of hears) f(copy(s)); };
    const start = (c) => {
      clearInterval(wait); wait = null; if (!el.checkVisibility()) { wait = setInterval(() => el.checkVisibility() && start(c), 250); return; }
      const how = tries.length > 1 ? tries.shift() : tries[0]; if (how !== "live") { room.innerHTML = "<slot></slot>"; return say(how); }
      frame = document.createElement("iframe"); frame.title = el.title; frame.style.cssText = "display:block;width:100%;height:100%;border:0"; frame.__given = copy(c.input.input); frame.src = C.haulAt; went = JSON.stringify(c.input.input);
      frame.addEventListener("load", () => { frame.__here = true; say({ status: "live" }); }); window.top.__inside.push(frame); room.replaceChildren(frame); say({ status: "loading" });
    };
    window.__calls_in = (window.__calls_in || []).concat(copy(call)); start(call);
    return { get status() { return now.status; }, onStatus: (f) => { hears.add(f); f(copy(now)); return () => hears.delete(f); }, onMessage: () => () => {}, remove: () => { if (frame) frame.remove(); }, update: (c) => {
      window.__calls_in.push(copy(c)); if (!frame) return start(c); const s = JSON.stringify(c.input.input); if (s === went) return; went = s; frame.__given = copy(c.input.input); if (frame.__here) frame.contentWindow.__into(c.input.input); } };
  } };

  window.claude = { use: async (name) => {
    if (name === "db") { await later(40); return db; } if (name === "embed") { await later(40); return C.embed === null ? null : embed; }
    const x = await claude(name); if (name !== "mcp") return x;
    return { callTool: async (server, tool, input, how) => {
      if (!own[tool]) return x.callTool(server, tool, input, how);
      window.__calls.push({ at: Date.now(), tool, s: input && input.id }); await later(700); return { payload: copy(own[tool](input || {})) };
    } };
  } };
})();
