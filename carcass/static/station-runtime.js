/* Carcass station runtime: lets the live station page run on your own Carcass server.
   It provides window.claude.use("db" | "sample" | "mcp" | "downloads" | "user") backed by this
   server. Inside claude.ai the page gets the real runtime and this file does nothing.
   Copyright (c) 2026 tyler33149-boop. All rights reserved. */
(() => {
  if (window.claude) return;
  const KEY = "carcass.station.token";
  const saved = { get() { try { return localStorage.getItem(KEY) || ""; } catch { return ""; } },
    set(v) { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch {} } };
  let token = saved.get(), info = null, signingIn = false;
  const fail = (code, message, extra) => Object.assign(new Error(message || code), { code }, extra || {});
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  async function api(path, { method = "GET", body, signal } = {}) {
    let res;
    try {
      res = await fetch(path, { method, signal, headers: { "Content-Type": "application/json", ...(token ? { "X-Token": token } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (e) {
      if (e && e.name === "AbortError") throw fail("cancelled", "Stopped.");
      throw fail("unavailable", "Can't reach the Carcass server.");
    }
    let data = null; try { data = await res.json(); } catch {}
    if (res.ok) return data;
    const d = data && data.detail, det = d && typeof d === "object" ? d : { message: typeof d === "string" ? d : res.statusText };
    if (res.status === 401) { if (info) signIn(det.message, true); throw fail("session_expired", det.message || "Sign in again."); }
    throw fail(det.code || (res.status === 429 ? "rate_limited" : res.status >= 500 ? "unavailable" : "invalid_argument"), det.message, { reason: det.reason, status: res.status });
  }

  /* ---- sign in ---- */
  async function signIn(message, reloadAfter) {
    if (signingIn) return; signingIn = true;
    if (!document.body) await new Promise(r => document.addEventListener("DOMContentLoaded", r, { once: true }));
    return new Promise(resolve => {
      const box = document.createElement("div");
      box.style.cssText = "position:fixed;inset:0;z-index:99999;display:grid;place-items:center;background:rgba(6,8,12,.94);font:15px/1.5 system-ui,sans-serif;color:#e8ebf0;padding:16px";
      box.innerHTML = `<form style="width:min(380px,100%);background:#141821;border:1px solid #2a3140;border-radius:12px;padding:22px;display:grid;gap:12px">
        <b style="font-size:18px">Sign in to your Carcass station</b>
        <span style="color:#9aa3b2;font-size:13px">Enter your workspace token. The server owner's token is the CARCASS_OWNER_TOKEN setting.</span>
        <input id="crcTok" type="password" autocomplete="current-password" placeholder="Token" style="padding:10px 12px;border-radius:8px;border:1px solid #2f3747;background:#0c0f15;color:inherit;font:inherit">
        <span id="crcMsg" style="color:#ff8a7a;font-size:13px">${message ? String(message).replace(/[<>&]/g, "") : ""}</span>
        <button style="padding:10px;border:0;border-radius:8px;background:#ff7a1a;color:#111;font-weight:700;font:inherit;cursor:pointer">Sign in</button></form>`;
      document.body.appendChild(box);
      box.querySelector("form").addEventListener("submit", e => {
        e.preventDefault(); token = box.querySelector("#crcTok").value.trim(); saved.set(token); box.remove(); signingIn = false;
        if (reloadAfter) location.reload(); else resolve();
      });
      box.querySelector("#crcTok").focus();
    });
  }

  /* ---- db: a local copy of the station's documents, kept in sync with the server ---- */
  const cols = new Map(), pending = new Map(), skipped = new Set(), listeners = new Set(), dirty = new Set();
  let seq = 0, flushing = false;
  const col = c => { let m = cols.get(c); if (!m) cols.set(c, m = new Map()); return m; };
  const freeze = o => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };
  const frozenCopy = v => freeze(JSON.parse(JSON.stringify(v)));
  const merge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = v && typeof v === "object" && !Array.isArray(v) && o[k] && typeof o[k] === "object" && !Array.isArray(o[k]) ? merge(o[k], v) : v; return o; };
  const checkName = (...p) => { for (const x of p) if (!/^[A-Za-z0-9_\-]{1,128}$/.test(String(x))) throw fail("invalid_argument", "Bad collection or document id."); };
  const newId = () => { const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789", r = crypto.getRandomValues(new Uint8Array(20)); return [...r].map(x => a[x % 62]).join(""); };

  function apply(c, id, value) {
    const m = col(c); if (value === undefined) m.delete(id); else m.set(id, value);
    dirty.add(c); if (!flushing) { flushing = true; queueMicrotask(flush); }
  }
  function flush() {
    flushing = false; const touched = new Set(dirty); dirty.clear();
    for (const l of listeners) if (touched.has(l.c)) { try { l.run(); } catch (e) { console.error(e); } }
  }
  const cmp = (x, y, dir) => {
    const mx = x === undefined || x === null, my = y === undefined || y === null;
    if (mx || my) return mx && my ? 0 : mx ? 1 : -1;   // missing values sort last
    const r = typeof x === "number" && typeof y === "number" ? x - y : String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0;
    return dir === "desc" ? -r : r;
  };
  const OPS = { "==": (a, b) => a === b, "!=": (a, b) => a !== b, "<": (a, b) => a < b, "<=": (a, b) => a <= b, ">": (a, b) => a > b, ">=": (a, b) => a >= b,
    "in": (a, b) => Array.isArray(b) && b.includes(a), "array-contains": (a, b) => Array.isArray(a) && a.includes(b) };

  function docRef(c, id) {
    checkName(c, id);
    const key = c + "/" + id, url = `/api/station/docs/${c}/${id}`;
    const write = async (local, req) => {
      const prev = col(c).get(id); apply(c, id, local); pending.set(key, (pending.get(key) || 0) + 1);
      try { const r = await req(); if (r && r.data) apply(c, id, freeze(r.data)); }
      catch (e) { apply(c, id, prev); throw e; }
      finally {
        const n = pending.get(key) - 1; n ? pending.set(key, n) : pending.delete(key);
        if (!n && skipped.delete(key)) api(url).then(r => apply(c, id, r.data === null ? undefined : freeze(r.data))).catch(() => {});
      }
    };
    const snap = () => { const v = col(c).get(id); return { id, exists: v !== undefined, data: () => v, ref }; };
    const ref = { id, path: key,
      async get() { return snap(); },
      async set(data) { const clean = frozenCopy(data); await write(clean, () => api(url, { method: "PUT", body: { data: clean } })); },
      async update(patch) {
        const prev = col(c).get(id); if (prev === undefined) throw fail("invalid_argument", "update needs an existing document; use set to create one.");
        const clean = JSON.parse(JSON.stringify(patch)); await write(freeze(merge(prev, clean)), () => api(url, { method: "PATCH", body: { data: clean } }));
      },
      async delete() { if (col(c).get(id) === undefined) return; await write(undefined, () => api(url, { method: "DELETE" })); },
      onSnapshot(fn) { const l = { c, run: () => fn(snap()) }; listeners.add(l); l.run(); return () => listeners.delete(l); },
    };
    return ref;
  }

  function query(c, o = {}) {
    checkName(c);
    const run = () => {
      let list = [...col(c).entries()];
      for (const [f, op, v] of o.where || []) list = list.filter(([, d]) => (OPS[op] || (() => false))(d[f], v));
      list.sort((a, b) => (o.field ? cmp(a[1][o.field], b[1][o.field], o.dir) : 0) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      if (o.limit) list = list.slice(0, o.limit);
      const docs = list.map(([id, v]) => ({ id, exists: true, data: () => v, ref: docRef(c, id) }));
      return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } };
    };
    return {
      where: (f, op, v) => query(c, { ...o, where: [...(o.where || []), [f, op, v]] }),
      orderBy: (f, dir = "asc") => query(c, { ...o, field: f, dir }),
      limit: n => query(c, { ...o, limit: n }),
      doc: id => docRef(c, id || newId()),
      async add(data) { const r = docRef(c, newId()); await r.set(data); return r; },
      async get() { return run(); },
      onSnapshot(fn) { const l = { c, run: () => fn(run()) }; listeners.add(l); l.run(); return () => listeners.delete(l); },
    };
  }

  async function pull() {
    for (;;) {
      const r = await api(`/api/station/changes?since=${seq}`);
      for (const ch of r.changes) {
        const key = ch.c + "/" + ch.id;
        if (pending.get(key)) { skipped.add(key); continue; }   // our own write is in flight; it wins
        apply(ch.c, ch.id, ch.data === null ? undefined : freeze(ch.data));
      }
      seq = Math.max(seq, r.seq);
      if (!r.more) return;
    }
  }
  async function syncLoop() {
    for (;;) { await sleep(document.hidden ? 6000 : 1500); try { await pull(); } catch (e) { if (e.code === "session_expired") return; } }
  }
  const db = { collection: c => query(c), doc: p => { const [c, id, ...rest] = String(p).split("/"); if (rest.length) throw fail("invalid_argument", "Use collection/id."); return docRef(c, id); } };

  /* ---- sample: the agent tool loop runs here; the server holds the API key ---- */
  async function sample(input, opts = {}) {
    const { tools = [], signal, onText, modelTier = "default", effort } = opts;
    if (signal && signal.aborted) throw fail("cancelled", "Stopped.");
    const tier = modelTier === "inherit" ? "default" : modelTier;
    const messages = typeof input === "string" ? [{ role: "user", content: input }] : input.map(t => ({ role: t.role, content: String(t.content) }));
    if (opts.images) {   // pictures go with the last user turn, as small JPEGs
      if (!(info && info.images)) throw fail("images_unavailable", "This server can't send pictures to the AI.");
      const list = opts.images instanceof Blob ? [opts.images] : [...opts.images];
      if (list.length > 20) throw fail("image_rejected", "Too many pictures in one call.");
      const blocks = [];
      for (const b of list) {
        const bmp = await createImageBitmap(b).catch(() => null); if (!bmp) throw fail("image_rejected", "A picture couldn't be opened.");
        const k = Math.min(1, Math.sqrt(1.2e6 / (bmp.width * bmp.height))), c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k)); c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
        blocks.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: c.toDataURL("image/jpeg", 0.85).split(",")[1] } });
      }
      const last = messages[messages.length - 1]; last.content = [...blocks, { type: "text", text: last.content }];
    }
    if (new TextEncoder().encode(messages.map(m => typeof m.content === "string" ? m.content : "").join("")).length > 262144) throw fail("prompt_too_large", "The job was too big for one run.");
    const defs = tools.map(t => ({ name: t.name, description: t.description, input_schema: t.inputSchema || { type: "object", properties: {} } }));
    const rounds = Math.max(1, (info && info.maxRounds) || 12);
    let text = "", truncated = false;
    try {
      for (let round = 0; round < rounds; round++) {
        const final = round === rounds - 1;
        const r = await api("/api/station/messages", { method: "POST", body: { tier, effort, messages, tools: defs, final }, signal });
        const said = (r.content || []).filter(b => b.type === "text").map(b => b.text).join("");
        if (said.trim()) { const before = text; text = text ? text + "\n\n" + said : said; try { onText && onText({ text, delta: text.slice(before.length) }); } catch (e) { console.error(e); } }
        messages.push({ role: "assistant", content: r.content || [] });
        if (r.stop_reason === "refusal") throw fail("refused", "Claude declined this task.");
        if (r.stop_reason === "max_tokens") { truncated = true; break; }
        const uses = (r.content || []).filter(b => b.type === "tool_use");
        if (r.stop_reason !== "tool_use" || !uses.length) break;
        if (final) { truncated = true; break; }
        const results = await Promise.all(uses.map(async u => {
          const tool = tools.find(t => t.name === u.name), ctl = new AbortController(), stop = () => ctl.abort();
          const timer = setTimeout(stop, 150000); if (signal) signal.addEventListener("abort", stop, { once: true });
          try {
            if (!tool) throw new Error("There is no tool called " + u.name);
            let out = await tool.execute(u.input || {}, { signal: ctl.signal });
            out = typeof out === "string" ? out : JSON.stringify(out === undefined ? null : out);
            if (out.length > 32768) out = out.slice(0, 32768) + "\n[cut at 32 KB]";
            return { type: "tool_result", tool_use_id: u.id, content: out };
          } catch (e) { return { type: "tool_result", tool_use_id: u.id, content: "Error: " + ((e && e.message) || String(e)), is_error: true }; }
          finally { clearTimeout(timer); if (signal) signal.removeEventListener("abort", stop); }
        }));
        if (signal && signal.aborted) throw fail("cancelled", "Stopped.");
        messages.push({ role: "user", content: results });
      }
    } catch (e) { e.text = text; throw e; }
    if (!text.trim()) throw fail("empty_completion", "No answer came back.", { text });
    return { text, truncated, modelTierApplied: tier };
  }

  /* ---- connectors: web search and page reading stand in for TinyFish ---- */
  const mcp = {
    async listTools() {
      const tools = [...(info.web ? [{ name: "search" }] : []), ...(info.fetch ? [{ name: "fetch_content" }] : [])];
      return { servers: tools.length ? [{ server: "TinyFish", authStatus: "connected", tools }] : [] };
    },
    async callTool(server, tool, input = {}, o = {}) {
      if (server === "TinyFish" && tool === "search" && info.web) return { content: [], payload: await api("/api/station/web/search", { method: "POST", body: input, signal: o.signal }) };
      if (server === "TinyFish" && tool === "fetch_content" && info.fetch) return { content: [], payload: await api("/api/station/web/fetch", { method: "POST", body: input, signal: o.signal }) };
      throw fail("server_not_connected", `${server} isn't connected on this Carcass server.`);
    },
  };

  const downloads = {
    async save({ filename, data, mimeType }) {
      const blob = data instanceof Blob ? data : new Blob([data], { type: mimeType || "application/octet-stream" });
      const url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = filename || "download"; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000); return { status: "saved" };
    },
  };
  const user = {
    async can(cap) { return cap === "data.write" ? !!info.canWrite : null; },
    async isOwner() { return !!info.owner; }, async canEdit() { return !!info.canWrite; },
    async me() { return { id: String(info.workspaceId), name: info.workspace || "", email: null }; },
  };

  const ready = (async () => {
    for (;;) {
      try { info = await api("/api/station/info"); break; }
      catch (e) { if (e.code !== "session_expired") { console.error(e); return false; } await signIn(token ? "That token didn't work." : ""); }
    }
    try { await pull(); } catch (e) { console.error(e); return false; }
    syncLoop(); return true;
  })();
  window.claude = { use: async name => {
    if (!(await ready)) return null;
    if (name === "sample" && info.sample && !sample.limits) sample.limits = async () => ({ maxPromptBytes: 262144, tools: { maxCount: 64 },
      ...(info.images ? { images: { maxCount: 20, maxInputBytes: 20 * 1048576, mediaTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"] } } : {}) });
    return { db, sample: info.sample ? sample : null, mcp, downloads, user }[name] || null;
  } };
})();
