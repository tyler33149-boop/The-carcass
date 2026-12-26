// The local server gives the page and the relay the way the real site does, and the security rules let the page do its job and no more.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { start, rules } = require("../serve.cjs");
const SITE = path.join(__dirname, "../site"), real = globalThis.fetch;

test("it serves the page and its files with the site's rules, and nothing outside its folder", async () => {
  const { server, url } = await start(); try {
    for (const f of ["", "page.js", "feed.js", "names.js", "page.css", "icon.png"]) { const r = await real(url + f); assert.equal(r.status, 200, f); assert.equal(r.headers.get("content-security-policy"), rules()["Content-Security-Policy"]); await r.arrayBuffer(); }
    for (const f of ["serve.cjs", "..%2fserve.cjs", "%2e%2e/netlify.toml", "nothing.js"]) assert.equal((await real(url + f)).status, 404, f);
    assert.match(await (await real(url + "clock")).text(), /^\d{13}$/);
  } finally { server.close(); }
});
test("the stream comes through it, and hanging up hangs up on Vembit too", async () => {
  const { server, url } = await start(); let signal = null;
  globalThis.fetch = async (u, o) => { signal = o.signal; return new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('event: snap\ndata: {"q":{}}\n\n')); } }), { headers: { "content-type": "text/event-stream" } }); };
  try {
    const stop = new AbortController(), r = await real(url + "stream?s=BTCUSD", { signal: stop.signal }), got = await r.body.getReader().read(); assert.match(new TextDecoder().decode(got.value), /event: snap/);
    stop.abort(); for (let i = 0; i < 50 && !signal.aborted; i++) await new Promise((ok) => setTimeout(ok, 20)); assert.ok(signal.aborted);
  } finally { globalThis.fetch = real; server.close(); }
});
test("the page has nothing in it that the rules would block", () => {
  const csp = rules()["Content-Security-Policy"], html = fs.readFileSync(path.join(SITE, "index.html"), "utf8"), js = ["page.js", "feed.js", "names.js"].map((f) => fs.readFileSync(path.join(SITE, f), "utf8")).join("\n");
  assert.doesNotMatch(csp, /unsafe|\*/); assert.doesNotMatch(html, /<style|style="|<script>|\son\w+="/); assert.doesNotMatch(js, /style="|\beval\(|new Function/);
  for (const [, h] of js.matchAll(/["'](?:https|wss):\/\/([\w.-]+)/g)) assert.ok(csp.includes(h), h);
  for (const f of html.matchAll(/(?:src|href)="([\w.-]+\.(?:js|css|png))"/g)) assert.ok(fs.existsSync(path.join(SITE, f[1])), f[1]);
});
