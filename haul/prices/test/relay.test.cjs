// The relay: it passes Vembit's public price stream to this page, and nothing else to anyone else.
"use strict";
const t = require("node:test"), a = require("node:assert/strict");
const HERE = "https://prices.example/";
const relay = () => import("../netlify/edge-functions/stream.js");
const ask = (path, site = "same-origin", signal) => new Request(HERE + path, { headers: site ? { "sec-fetch-site": site } : {}, signal });
// Vembit, for a moment: answers with whatever the test gives, and keeps what it was asked.
function vembit(tt, answer) { const asked = []; tt.mock.method(globalThis, "fetch", async (url, o) => { asked.push([String(url), o]); return answer(url, o); }); return asked; }
const flow = (...parts) => new Response(new ReadableStream({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); } }), { headers: { "content-type": "text/event-stream; charset=utf-8", "set-cookie": "x=1", server: "nginx" } });

t("Vembit's prices come through exactly as sent, and never from a cache", async (tt) => {
  const asked = vembit(tt, () => flow("event: snap\n", 'data: {"q":{}}\n\n')), r = await (await relay()).default(ask("stream"));
  a.equal(r.status, 200); a.equal(await r.text(), 'event: snap\ndata: {"q":{}}\n\n');
  a.match(r.headers.get("content-type"), /^text\/event-stream/); a.equal(r.headers.get("cache-control"), "no-store"); a.equal(r.headers.get("set-cookie"), null, "only the prices are passed on");
  a.deepEqual(asked.map((x) => x[0]), ["https://vembit.com/api/market/stream"]);
});
t("nothing about you is sent to Vembit", async (tt) => {
  const asked = vembit(tt, () => flow("")), q = new Request(HERE + "stream?symbols=BTCUSD", { headers: { "sec-fetch-site": "same-origin", cookie: "a=b", authorization: "Bearer x", referer: HERE, "x-forwarded-for": "1.2.3.4" } });
  await (await relay()).default(q); a.deepEqual(asked[0][1].headers, { accept: "text/event-stream" }); a.equal(asked[0][0], "https://vembit.com/api/market/stream");
});
t("other websites can't use it, and neither can someone typing the address", async (tt) => {
  const asked = vembit(tt, () => flow("")), f = (await relay()).default;
  for (const site of ["cross-site", "same-site", "none"]) a.equal((await f(ask("stream", site))).status, 403, site);
  a.equal(asked.length, 0); a.equal((await f(ask("stream", null))).status, 200, "an older phone that doesn't say where it's asking from");
});
t("when Vembit doesn't answer, or answers with something else, it says so instead of passing it on", async (tt) => {
  const f = (await relay()).default, bad = [() => { throw new TypeError("fetch failed"); }, () => new Response("busy", { status: 503 }), () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } })];
  let i = 0; vembit(tt, () => bad[i]());
  for (i = 0; i < bad.length; i++) { const r = await f(ask("stream")); a.equal(r.status, 502); a.equal(await r.text(), "Vembit's price stream isn't answering."); a.equal(r.headers.get("cache-control"), "no-store"); }
});
t("it hangs up on Vembit when you leave", async (tt) => {
  const c = new AbortController(), asked = vembit(tt, () => flow("")); await (await relay()).default(ask("stream", "same-origin", c.signal));
  a.equal(asked[0][1].signal.aborted, false); c.abort(); a.equal(asked[0][1].signal.aborted, true);
});
t("it can tell a phone the exact time", async (tt) => {
  tt.mock.timers.enable({ apis: ["Date"], now: 1798315920123 }); const asked = vembit(tt, () => flow("")), r = await (await relay()).default(ask("clock"));
  a.equal(await r.text(), "1798315920123"); a.equal(r.headers.get("cache-control"), "no-store"); a.equal(asked.length, 0);
});
t("it only answers at its own two addresses", async () => {
  a.deepEqual((await relay()).config, { path: ["/stream", "/clock"], method: "GET" });
});
