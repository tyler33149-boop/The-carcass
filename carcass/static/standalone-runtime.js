/* Carcass standalone runtime: runs the live station page with no server at all.
   It provides window.claude.use("db" | "sample" | "mcp" | "downloads" | "user") from this browser:
   documents live in this browser's storage (IndexedDB), and agents think by calling the Anthropic
   API directly with the owner's own key, which stays in this browser and is sent only to
   api.anthropic.com. Host the single file anywhere static (Cloudflare Pages, Netlify, GitHub Pages)
   or open it from disk. Inside claude.ai the page gets the real runtime and this file does nothing.
   Copyright (c) 2026 tyler33149-boop. All rights reserved. */
(() => {
  if (window.claude) return;
  const KEY = "carcass.standalone.key", CAP = "carcass.standalone.cap", SPENT = "carcass.standalone.spent";
  const ls = { get(k, d = "") { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
    set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} } };
  const fail = (code, message, extra) => Object.assign(new Error(message || code), { code }, extra || {});
  const API = "https://api.anthropic.com/v1/messages";
  const MODELS = { quick: "claude-haiku-5-5", default: "claude-sonnet-5-5", complex: "claude-opus-5-5" };
  // USD per million tokens (input, output), for the daily spending cap. Haiku is counted at Sonnet's
  // rate, so the cap errs on the safe side.
  const PRICE = { "claude-opus-5-5": [4, 20], "claude-sonnet-5-5": [2, 10], "claude-haiku-5-5": [2, 10] };
  const MAX_DOC = 256 * 1024;
  let apiKey = ls.get(KEY);

  /* ---- first run: the owner pastes their Anthropic key (or skips: the station works, agents don't think) ---- */
  async function askKey(message) {
    if (!document.body) await new Promise(r => document.addEventListener("DOMContentLoaded", r, { once: true }));
    return new Promise(resolve => {
      const box = document.createElement("div");
      box.style.cssText = "position:fixed;inset:0;z-index:99999;display:grid;place-items:center;background:rgba(6,8,12,.95);font:15px/1.5 system-ui,sans-serif;color:#e8ebf0;padding:16px";
      box.innerHTML = `<form style="width:min(420px,100%);background:#141821;border:1px solid #2a3140;border-radius:12px;padding:22px;display:grid;gap:12px">
        <b style="font-size:18px">Welcome to your Carcass station</b>
        <span style="color:#9aa3b2;font-size:14px">Your crew lives in this browser. To let them think, paste an Anthropic API key
          (console.anthropic.com → API Keys). It stays in this browser and is only sent to Anthropic.</span>
        <input id="crcKey" type="password" autocomplete="off" spellcheck="false" placeholder="sk-ant-..." style="font-size:16px;padding:10px 12px;border-radius:8px;border:1px solid #2f3747;background:#0c0f15;color:inherit">
        <label style="font-size:14px;color:#9aa3b2">Daily spending limit, US$ <input id="crcCap" type="number" min="1" max="500" step="1" value="${Number(ls.get(CAP, "5")) || 5}" style="width:80px;font-size:16px;padding:6px 8px;border-radius:8px;border:1px solid #2f3747;background:#0c0f15;color:inherit"></label>
        <span id="crcMsg" style="color:#ff8a7a;font-size:13px">${message ? String(message).replace(/[<>&]/g, "") : ""}</span>
        <button style="padding:11px;border:0;border-radius:8px;background:#ff7a1a;color:#111;font:700 16px system-ui,sans-serif;cursor:pointer">Start</button>
        <button type="button" id="crcSkip" style="padding:8px;border:1px solid #2f3747;border-radius:8px;background:none;color:#9aa3b2;font:inherit;cursor:pointer">Look around first (agents stay idle)</button></form>`;
      document.body.appendChild(box);
      const done = key => { box.remove(); resolve(key); };
      box.querySelector("form").addEventListener("submit", e => {
        e.preventDefault(); const k = box.querySelector("#crcKey").value.trim(), cap = Math.max(1, Math.min(500, Number(box.querySelector("#crcCap").value) || 5));
        if (!/^sk-ant-\S{10,}$/.test(k)) { box.querySelector("#crcMsg").textContent = "That doesn't look like an Anthropic key (it starts with sk-ant-)."; return; }
        ls.set(KEY, k); ls.set(CAP, String(cap)); done(k);
      });
      box.querySelector("#crcSkip").addEventListener("click", () => done(""));
      box.querySelector("#crcKey").focus();
    });
  }

  /* ---- spending: a daily cap, counted in this browser ---- */
  const today = () => new Date().toISOString().slice(0, 10);
  const spentToday = () => { try { const s = JSON.parse(ls.get(SPENT, "{}")); return s.day === today() ? s.usd : 0; } catch { return 0; } };
  const addSpend = (model, u) => {
    const [pi, po] = PRICE[model] || PRICE["claude-opus-5-5"];
    const usd = ((u?.input_tokens || 0) + (u?.cache_creation_input_tokens || 0) * 1.25 + (u?.cache_read_input_tokens || 0) * 0.1) * pi / 1e6
      + (u?.output_tokens || 0) * po / 1e6 + (u?.server_tool_use?.web_search_requests || 0) * 0.01;
    ls.set(SPENT, JSON.stringify({ day: today(), usd: spentToday() + usd }));
  };
  const checkCap = () => { const cap = Number(ls.get(CAP, "5")) || 5; if (spentToday() >= cap) throw fail("rate_limited", `Today's AI spending limit ($${cap}) is used up. It resets at midnight UTC; change it in Search → "AI key".`); };

  async function claudeCall(body, signal) {
    if (!apiKey) throw fail("sampling_disabled", "No Anthropic key yet. Add one in Search → \"AI key\".");
    checkCap();
    let res;
    try {
      res = await fetch(API, { method: "POST", signal, body: JSON.stringify(body), headers: { "content-type": "application/json", "x-api-key": apiKey,
        "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" } });
    } catch (e) {
      if (e && e.name === "AbortError") throw fail("cancelled", "Stopped.");
      throw fail("unavailable", "Couldn't reach Anthropic. Check the connection.");
    }
    let data = null; try { data = await res.json(); } catch {}
    if (res.ok) { addSpend(body.model, data.usage); return data; }
    const msg = data?.error?.message || res.statusText;
    if (res.status === 401 || res.status === 403) throw fail("upstream_error", "Anthropic rejected the API key. Add a new one in Search → \"AI key\".");
    if (res.status === 429 || res.status === 529) throw fail("rate_limited", "Anthropic is busy or rate limiting. Try again shortly.");
    if (res.status === 400 && /too long|too large/i.test(msg)) throw fail("prompt_too_large", "The job was too big for one run.");
    throw fail("upstream_error", `Anthropic answered ${res.status}: ${String(msg).slice(0, 200)}`);
  }

  /* ---- db: documents in memory, saved to IndexedDB, shared live between this browser's tabs ---- */
  const cols = new Map(), listeners = new Set(), dirty = new Set();
  let flushing = false, idb = null;
  const bc = (() => { try { return new BroadcastChannel("carcass-standalone"); } catch { return null; } })();
  const col = c => { let m = cols.get(c); if (!m) cols.set(c, m = new Map()); return m; };
  const freeze = o => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };
  const frozenCopy = v => freeze(JSON.parse(JSON.stringify(v)));
  const merge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) o[k] = v && typeof v === "object" && !Array.isArray(v) && o[k] && typeof o[k] === "object" && !Array.isArray(o[k]) ? merge(o[k], v) : v; return o; };
  const checkName = (...p) => { for (const x of p) if (!/^[A-Za-z0-9_\-]{1,128}$/.test(String(x))) throw fail("invalid_argument", "Bad collection or document id."); };
  const newId = () => { const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789", r = crypto.getRandomValues(new Uint8Array(20)); return [...r].map(x => a[x % 62]).join(""); };

  function openDb() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open("carcass-standalone", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("docs");
      r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
    });
  }
  function store(key, value) {
    if (!idb) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const t = idb.transaction("docs", "readwrite"), s = t.objectStore("docs");
      value === undefined ? s.delete(key) : s.put(value, key);
      t.oncomplete = () => resolve(); t.onerror = () => reject(fail("unavailable", "This browser couldn't save (storage full or blocked)."));
    });
  }
  async function loadAll() {
    try { idb = await openDb(); } catch { console.warn("Carcass: no IndexedDB, nothing will be kept after this tab closes."); return; }
    await new Promise(resolve => {
      const req = idb.transaction("docs").objectStore("docs").openCursor();
      req.onsuccess = () => { const cur = req.result; if (!cur) return resolve(); const k = String(cur.key), i = k.indexOf("/"); col(k.slice(0, i)).set(k.slice(i + 1), freeze(cur.value)); cur.continue(); };
      req.onerror = () => resolve();
    });
    try { await navigator.storage?.persist?.(); } catch {}   // ask the browser not to clear it under pressure
  }

  function apply(c, id, value) {
    const m = col(c); if (value === undefined) m.delete(id); else m.set(id, value);
    dirty.add(c); if (!flushing) { flushing = true; queueMicrotask(flush); }
  }
  function flush() {
    flushing = false; const touched = new Set(dirty); dirty.clear();
    for (const l of listeners) if (touched.has(l.c)) { try { l.run(); } catch (e) { console.error(e); } }
  }
  if (bc) bc.onmessage = e => { const { c, id, v } = e.data || {}; if (c && id) apply(c, id, v === null ? undefined : freeze(v)); };
  const cmp = (x, y, dir) => {
    const mx = x === undefined || x === null, my = y === undefined || y === null;
    if (mx || my) return mx && my ? 0 : mx ? 1 : -1;
    const r = typeof x === "number" && typeof y === "number" ? x - y : String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0;
    return dir === "desc" ? -r : r;
  };
  const OPS = { "==": (a, b) => a === b, "!=": (a, b) => a !== b, "<": (a, b) => a < b, "<=": (a, b) => a <= b, ">": (a, b) => a > b, ">=": (a, b) => a >= b,
    "in": (a, b) => Array.isArray(b) && b.includes(a), "array-contains": (a, b) => Array.isArray(a) && a.includes(b) };

  function docRef(c, id) {
    checkName(c, id);
    const key = c + "/" + id;
    const write = async value => {
      if (value !== undefined && new TextEncoder().encode(JSON.stringify(value)).length > MAX_DOC) throw fail("invalid_argument", "That document is over 256 KB.");
      const prev = col(c).get(id); apply(c, id, value);
      try { await store(key, value); } catch (e) { apply(c, id, prev); throw e; }
      try { bc?.postMessage({ c, id, v: value === undefined ? null : value }); } catch {}
    };
    const snap = () => { const v = col(c).get(id); return { id, exists: v !== undefined, data: () => v, ref }; };
    const ref = { id, path: key,
      async get() { return snap(); },
      async set(data) { await write(frozenCopy(data)); },
      async update(patch) {
        const prev = col(c).get(id); if (prev === undefined) throw fail("invalid_argument", "update needs an existing document; use set to create one.");
        await write(freeze(merge(prev, JSON.parse(JSON.stringify(patch)))));
      },
      async delete() { if (col(c).get(id) !== undefined) await write(undefined); },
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
  const db = { collection: c => query(c), doc: p => { const [c, id, ...rest] = String(p).split("/"); if (rest.length) throw fail("invalid_argument", "Use collection/id."); return docRef(c, id); } };

  /* ---- sample: the agent tool loop, calling Claude directly ---- */
  async function sample(input, opts = {}) {
    const { tools = [], signal, onText, modelTier = "default", effort } = opts;
    if (signal && signal.aborted) throw fail("cancelled", "Stopped.");
    const tier = MODELS[modelTier] ? modelTier : "default", model = MODELS[tier];
    const messages = typeof input === "string" ? [{ role: "user", content: input }] : input.map(t => ({ role: t.role, content: String(t.content) }));
    if (opts.images) {
      const list = opts.images instanceof Blob ? [opts.images] : [...opts.images];
      if (list.length > 20) throw fail("image_rejected", "Too many pictures in one call.");
      const blocks = [];
      for (const b of list) {
        const bmp = await createImageBitmap(b).catch(() => null); if (!bmp) throw fail("image_rejected", "A picture couldn't be opened.");
        const k = Math.min(1, Math.sqrt(1.2e6 / (bmp.width * bmp.height))), cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k)); cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
        blocks.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: cv.toDataURL("image/jpeg", 0.85).split(",")[1] } });
      }
      const last = messages[messages.length - 1]; last.content = [...blocks, { type: "text", text: last.content }];
    }
    if (new TextEncoder().encode(messages.map(m => typeof m.content === "string" ? m.content : "").join("")).length > 262144) throw fail("prompt_too_large", "The job was too big for one run.");
    const defs = tools.slice(0, 64).map(t => ({ name: t.name, description: String(t.description || "").slice(0, 4096), input_schema: t.inputSchema || { type: "object", properties: {} } }));
    const rounds = 12;
    let text = "", truncated = false;
    try {
      for (let round = 0; round < rounds; round++) {
        const final = round === rounds - 1, body = { model, max_tokens: 16000, messages };
        if (defs.length) { body.tools = defs; if (final) body.tool_choice = { type: "none" }; }
        if (effort && ["low", "medium", "high"].includes(effort)) body.output_config = { effort };
        const r = await claudeCall(body, signal);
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
  sample.limits = async () => ({ maxPromptBytes: 262144, tools: { maxCount: 64 },
    images: { maxCount: 20, maxInputBytes: 20 * 1048576, mediaTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"] } });

  /* ---- connectors: Claude's own web search and page reading stand in for TinyFish ---- */
  async function webSearch(input, signal) {
    const q = String(input.query || "").trim().slice(0, 400); if (!q) throw fail("tool_error", "Give a search query.");
    const tool = { type: "web_search_20260209", name: "web_search", max_uses: 1, allowed_callers: ["direct"] };
    const domains = String(input.include_domains || "").split(",").map(d => d.trim()).filter(Boolean); if (domains.length) tool.allowed_domains = domains.slice(0, 64);
    const r = await claudeCall({ model: MODELS.default, max_tokens: 2000, tools: [tool], output_config: { effort: "low" }, messages: [{ role: "user", content:
      `Search the web once for: ${q}\n\nThen list the useful results, one per line, exactly as: URL | one sentence on what that page says about the search. No other text.` }] }, signal);
    const results = [], notes = {};
    for (const b of r.content || []) {
      if (b.type === "web_search_tool_result" && Array.isArray(b.content)) for (const x of b.content) results.push({ title: x.title || "", url: x.url || "", page_age: x.page_age || null });
      if (b.type === "text") for (const line of String(b.text || "").split("\n")) { const i = line.indexOf("|"); if (i > 0) notes[line.slice(0, i).trim().replace(/^<|>$/g, "")] = line.slice(i + 1).trim(); }
    }
    return { results: results.filter(x => x.url).slice(0, 10).map(x => ({ ...x, snippet: notes[x.url] || "" })) };
  }
  async function webFetch(input, signal) {
    const urls = (input.urls || []).map(String).slice(0, 5); if (!urls.length) throw fail("tool_error", "Give at least one url.");
    const results = [], errors = [];
    for (const u of urls) {
      try {
        const r = await claudeCall({ model: MODELS.quick, max_tokens: 200, tools: [{ type: "web_fetch_20260209", name: "web_fetch", max_uses: 1, allowed_callers: ["direct"] }],
          messages: [{ role: "user", content: `Fetch this page once with web_fetch, then reply with just the word done: ${u}` }] }, signal);
        const blk = (r.content || []).find(b => b.type === "web_fetch_tool_result"), c = blk?.content;
        if (!c || c.type === "web_fetch_tool_error" || c.error_code) { errors.push({ url: u, message: `Couldn't load the page (${c?.error_code || "no result"}).` }); continue; }
        const doc = c.content || {}, src = doc.source || {};
        const text = src.type === "text" ? String(src.data || "") : Array.isArray(src.content) ? src.content.map(x => x.text || "").join("\n") : "";
        results.push({ url: u, final_url: c.url || u, title: doc.title || "", text: text.slice(0, 400000) });
      } catch (e) { if (e.code === "cancelled") throw e; errors.push({ url: u, message: e.message }); }
    }
    return { results, errors };
  }
  const mcp = {
    async listTools() { return { servers: apiKey ? [{ server: "TinyFish", authStatus: "connected", tools: [{ name: "search" }, { name: "fetch_content" }] }] : [] }; },
    async callTool(server, tool, input = {}, o = {}) {
      if (server === "TinyFish" && tool === "search") return { content: [], payload: await webSearch(input, o.signal) };
      if (server === "TinyFish" && tool === "fetch_content") return { content: [], payload: await webFetch(input, o.signal) };
      throw fail("server_not_connected", `${server} isn't connected in the standalone station (it works inside claude.ai).`);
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
  const user = { async can(cap) { return cap === "data.write" ? true : null; }, async isOwner() { return true; }, async canEdit() { return true; },
    async me() { return { id: "owner", name: "Owner", email: null }; } };

  // Search → "AI key": add, change or remove the key and the daily limit later.
  window.CX = window.CX || {};
  (window.CX.features = window.CX.features || {}).extraActions = (window.CX.features.extraActions || []).concat([
    () => ({ kind: "Action", label: apiKey ? "AI key: change or remove" : "AI key: add one so agents can think", sub: `standalone station · today's AI spend about $${spentToday().toFixed(2)} of $${Number(ls.get(CAP, "5")) || 5}`,
      run: async () => { const k = await askKey(apiKey ? "Paste a new key, or tap Look around to remove the current one." : ""); ls.set(KEY, k); apiKey = k; location.reload(); } }),
  ]);

  const ready = (async () => {
    await loadAll();
    if (!apiKey && !ls.get("carcass.standalone.asked")) { ls.set("carcass.standalone.asked", "1"); apiKey = await askKey(""); }
    return true;
  })();
  window.claude = { use: async name => {
    await ready;
    return { db, sample: apiKey ? sample : null, mcp, downloads, user }[name] || null;
  } };
})();
