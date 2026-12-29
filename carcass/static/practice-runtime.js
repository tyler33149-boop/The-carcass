/* Crash Test on the Carcass server: signs a customer in, then answers what the page asks for (prices and their own saved work) from
   /api/practice. There is no AI here and no order to place, and no price is kept on the phone. practice/app.js does the rest. */
(() => {
  "use strict";
  const KEY = "carcass.station.token", WORK = "crash-state"; // the same key as the station's; the work app.js keeps a copy of
  window.CRASH_SITE = { views: ["test", "practice"], signals: false, daily: { store: null, gap: 0, page: 4000, from: Date.UTC(2018, 1, 9) } };

  // ---- the key
  let token = "";
  try { token = localStorage.getItem(KEY) || ""; } catch { /* this browser keeps nothing, so the key lasts until the page closes */ }
  const forget = (k) => { try { localStorage.removeItem(k); } catch { /* nothing was kept */ } };
  function take(text) { // a key, or the whole sign-in link
    let key = String(text).replace(/^.*#key=/s, "");
    try { key = decodeURIComponent(key); } catch { /* it wasn't encoded */ }
    key = key.replace(/[^\x21-\x7e]/g, ""); // spaces and invisible marks that come along when copying
    if (key !== token) forget(WORK); // one person's work is never shown to the next
    token = key;
    try { localStorage.setItem(KEY, key); } catch { /* see above */ }
  }
  if (location.hash.startsWith("#key=")) { take(location.hash); history.replaceState(null, "", location.pathname + location.search); }
  addEventListener("hashchange", () => { if (location.hash.startsWith("#key=")) location.reload(); });
  document.getElementById("signOut").addEventListener("click", () => { forget(KEY); forget(WORK); location.reload(); });

  // ---- the server. Every error it gives is in words fit to show, which `plain` tells app.js.
  async function api(path, body) {
    let r;
    try {
      r = await fetch("/api/practice/" + path, { method: body ? "PUT" : "GET", body: body && JSON.stringify(body), signal: AbortSignal.timeout?.(45000),
        headers: { "Content-Type": "application/json", ...(token && { "X-Token": token }) } });
    } catch { throw Object.assign(new Error("Can't reach the server. Check your connection."), { status: 0, plain: true }); }
    const got = await r.json().catch(() => null), why = got && (got.detail?.message || got.detail);
    if (r.ok) return got;
    throw Object.assign(new Error(typeof why === "string" ? why : "The server couldn't answer. Try again in a minute."), { status: r.status, plain: true });
  }

  // ---- the box over the page: sign in, or why the plan doesn't open it
  const el = (tag, props, ...kids) => { const x = Object.assign(document.createElement(tag), props); x.append(...kids); return x; };
  const TITLE = { 401: "Sign in to Crash Test", 402: "Your plan is paused", 403: "Crash Test isn't in your plan", 404: "Not open yet" };
  let box = null;
  function show(inside) {
    box?.remove(); box = null;
    if (inside) {
      box = el("div", {}, inside);
      box.style.cssText = "position:fixed;inset:0;z-index:99;overflow:auto;display:grid;place-items:center;padding:16px;background:var(--bg)";
      for (const [k, v] of [["role", "dialog"], ["aria-modal", "true"], ["aria-labelledby", "gateT"]]) box.setAttribute(k, v);
      document.body.append(box);
    }
    for (const x of document.body.children) x.inert = !!box && x !== box;
  }
  // Shows why it can't open yet, and resolves when the person wants it tried again. `last` is what stopped it the time before.
  function ask(e, last) {
    return new Promise((again) => {
      const signIn = e.status === 401, same = last && last.status === e.status;
      const key = el("input", { id: "gateKey", type: "password", autocomplete: "current-password", required: true });
      key.style.cssText = "width:100%;min-height:44px;margin-top:6px;padding:0 12px;font-size:16px;border:1px solid var(--line);border-radius:12px;background:var(--bg2)";
      const go = el("button", { className: "go", textContent: signIn ? "Sign in" : TITLE[e.status] ? "Check again" : "Try again" });
      const other = el("button", { type: "button", textContent: "Use another key", onclick: () => again(ask({ status: 401, first: true })) });
      const note = signIn ? (token && !e.first ? "That key doesn't work. Open your newest sign-in link, or paste the key from it." : "") : same ? (e.status === 402 ? "It's still paused." : "No change yet.") : "";
      const form = el("form", { className: "panel", onsubmit: (ev) => { ev.preventDefault(); if (signIn) take(key.value); go.disabled = true; go.textContent = "Checking…"; again(); } },
        el("h2", { id: "gateT", textContent: TITLE[e.status] || "Can't reach the server" }),
        el("p", { textContent: signIn ? "Open the sign-in link you were sent, or paste your key here." : e.message }),
        ...(signIn ? [el("label", { htmlFor: "gateKey", textContent: "Your key" }), key] : []),
        el("p", { className: "bad", role: "alert", textContent: note }),
        el("div", { className: "acts" }, go, ...(e.status === 402 || e.status === 403 ? [other] : [])));
      form.style.cssText = "width:min(420px,100%)";
      show(form); (signIn ? key : go).focus();
    });
  }
  let checking = null;
  const check = () => checking || (checking = (async () => {
    for (let last = null; ;) {
      try { const got = await Promise.all([api("me"), api("saved")]); show(null); return { got, asked: !!last }; }
      catch (e) { await ask(e, last); last = e; }
    }
  })().finally(() => { checking = null; }));

  // ---- what app.js asks for through window.claude on the private page. All of it waits until the customer is in.
  const opened = check().then(({ got: [me, saved] }) => { document.getElementById("who").textContent = `Signed in as ${me.name}.`; return saved.data; });
  async function answer(path, body) {
    try { return await api(path, body); }
    catch (e) { // the plan stopped, or the key was replaced, while the page was open: say so, and start afresh once it's back
      if ([401, 402, 403].includes(e.status)) check().then((r) => { if (r.asked) location.reload(); });
      throw e;
    }
  }
  const has = {
    mcp: { callTool: async (_, tool, ask) => ({ payload: await answer((tool === "get_ticker" ? "ticker?" : "candles?") + new URLSearchParams(ask)) }) },
    db: { doc: () => ({ get: async () => { const d = await opened; return { exists: !!d, data: () => d }; }, set: (v) => answer("saved", { data: v }) }) },
    user: { id: async () => "me" },
  };
  window.claude = { use: async (name) => { await opened; return has[name] || null; } };
})();
