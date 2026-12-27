// The price window on a phone, with stand-ins for Vembit, Binance and Coinbase and a clock moved by hand. Every test of the page starts here.
"use strict";
const assert = require("node:assert/strict");
const { on, phone, fits } = require("../../test/phone.cjs");
const Link = require("../site/link.js");
const T0 = Date.UTC(2026, 11, 26, 20, 12, 0), SKEW = 5000; // this phone's clock is five seconds slow
const ID = "a1B2c3D4e5F6g7H8j9K0mn"; // what Haul's own address ends in, in these tests
// The end of the address Haul opens this page with. It looked at the account a minute ago.
const from = (o) => "#" + Link.pack(Object.assign({ sym: "BTCUSD", real: true, bal: 104.5, rest: 100, at: T0 - 60000, id: ID, gaps: {}, trades: [] }, o));
const BASE = { BTCUSDT: 49430, ETHUSDT: 1576.5, SOLUSDT: 60.18, XRPUSDT: 0.8057, DOGEUSDT: 0.04911, PEPEUSDT: 0.0000038688, GALAUSDT: 0.01612 };

// Runs in the page before anything else: connections that say only what the test tells them to.
function stand(cfg) {
  const N = (window.__net = { es: [], ws: [], got: [], sent: [], rang: 0, lit: 0, cfg });
  if (cfg.noKeep) Storage.prototype.setItem = () => { throw new DOMException("Not here", "QuotaExceededError"); };
  window.EventSource = class { constructor(u) { this.url = String(u); this.f = {}; N.es.push(this); } addEventListener(k, f) { (this.f[k] = this.f[k] || []).push(f); } close() { this.shut = true; } emit(k, data) { if (this.shut) return; for (const f of this.f[k] || []) f({ data }); if (this["on" + k]) this["on" + k]({ data }); } };
  window.WebSocket = class { constructor(u) { this.url = String(u); N.ws.push(this); Promise.resolve().then(() => { if (!this.shut && this.onopen) this.onopen({}); }); } send(x) { N.sent.push(x); } close() { this.shut = true; } emit(d) { if (!this.shut) this.onmessage({ data: JSON.stringify(d) }); } drop() { if (!this.shut && this.onclose) this.onclose({}); } };
  // Binance's open data. Every coin is worth N.cfg.base's price or a dollar, each bar goes N.cfg.wide of that from low to high, and each order waiting is worth $1,000.
  // N.cfg.most: how many questions it answers before the rest have to wait.
  // N.cfg.hops: { GALAUSDT: [[when, times]] } is how many times higher its quarter-hour bars are from then on. "all" is every coin. With it, every coin's bars wander a little too.
  const hum = (s, t) => { const h = N.cfg.hops, id = [...s].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 9973, x = Math.sin((t / 9e5) * 12.9898 + id * 78.233) * 43758.5453; return h ? [...(h[s] || []), ...(h.all || [])].reduce((a, [at, by]) => (t + 9e5 > at ? a * by : a), 1 + (x - Math.floor(x) - 0.5) * 0.002) : 1; };
  const ANSWER = {
    time: () => ({ serverTime: Date.now() + N.cfg.skew }),
    klines: (q, p) => { const step = { "1m": 6e4, "5m": 3e5, "15m": 9e5, "1h": 36e5 }[q.get("interval")], n = +q.get("limit"), end = Math.floor((Date.now() + N.cfg.skew) / step) * step, w = N.cfg.wide / 2; return Array.from({ length: n }, (_, i) => { const t = end - (n - 1 - i) * step, fine = step === 9e5, o = p * (fine ? hum(q.get("symbol"), t - step) : 1), c = p * (fine ? hum(q.get("symbol"), t) : 1); return [t, String(o), String(Math.max(o, c) * (1 + w)), String(Math.min(o, c) * (1 - w)), String(c), "5", 0, String(5 * c)]; }); },
    depth: (q, p) => { const l = (d) => Array.from({ length: +q.get("limit") }, (_, i) => { const x = p * (1 + d * (i + 0.5) * N.cfg.gap); return [String(x), String(1000 / x)]; }); return { bids: l(-1), asks: l(1) }; },
    ticker: (q) => JSON.parse(q.get("symbols")).map((s) => { const p = N.cfg.base[s] || 1; return { symbol: s, openPrice: String(p / (1 + (N.cfg.moved[s] || 0) / 100)), lastPrice: String(p) }; }),
    "ticker/price": () => Object.keys(N.cfg.base).map((symbol) => ({ symbol, price: "1" })),
  };
  window.fetch = async (u, o) => {
    N.got.push([String(u), (o && o.method) || "GET"]); const url = new URL(u, location.href), path = url.pathname.replace("/api/v3/", "");
    if ((N.cfg.noClock && (path === "/clock" || path === "time")) || (N.cfg.noAsk && path !== "/clock" && path !== "time")) throw new TypeError("Failed to fetch");
    while (N.got.length > N.cfg.most) await new Promise((r) => setTimeout(r, 100));
    return new Response(/binance/.test(url.host) ? JSON.stringify(ANSWER[path](url.searchParams, N.cfg.base[url.searchParams.get("symbol")] || 1)) : String(Date.now() + N.cfg.skew));
  };
  window.AudioContext = class { constructor() { this.state = "running"; this.currentTime = 0; this.destination = {}; } resume() { return Promise.resolve(); } createOscillator() { return { frequency: { value: 0 }, connect: (x) => x, start: () => { N.rang += 1; }, stop() {} }; } createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (x) => x }; } };
  Object.defineProperty(navigator, "wakeLock", { value: { request: async () => { N.lit += 1; return { release: async () => { N.lit -= 1; }, addEventListener() {} }; } }, configurable: true });
  window.__hide = (h) => { Object.defineProperty(document, "visibilityState", { value: h ? "hidden" : "visible", configurable: true }); Object.defineProperty(document, "hidden", { value: h, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); };
}
// grid: what this phone saved last time. Its own kinds, or a whole grid as it was kept.
async function open(hash = "", { size, scheme = "light", cfg = {}, grid } = {}) {
  const { ctx, page, base } = await phone(size, { colorScheme: scheme }), wrong = [];
  // The clock is stopped before the page loads, so it makes no difference how long that takes on a busy computer.
  await page.clock.install({ time: T0 - 60000 }); await page.clock.pauseAt(T0 - 300); const p = await tab(page, ctx, base, wrong, hash, cfg, grid); await p.run(600);
  // Another tab of the same browser. The two share a clock, and whatever the browser keeps.
  p.tab = async (h = "") => { const two = await ctx.newPage(); two.setDefaultTimeout(8000); await two.route((u) => !u.href.startsWith(base), (r) => r.abort()); const q = await tab(two, ctx, base, wrong, h, cfg, grid); await q.run(300); return q; };
  return p;
}
async function tab(page, ctx, base, wrong, hash, cfg, grid) {
  page.on("pageerror", (e) => wrong.push(String(e))); page.on("console", (m) => { if (m.type() === "error" && !/ERR_FAILED/.test(m.text())) wrong.push(m.text()); });
  await page.addInitScript(stand, Object.assign({ skew: SKEW, base: BASE, wide: 0.0002, gap: 0.00001, moved: {} }, cfg));
  if (grid) await page.addInitScript((g) => { if (!localStorage.getItem("grid.v1")) localStorage.setItem("grid.v1", g); }, JSON.stringify(Array.isArray(grid) ? { v: 1, tiles: grid.map((k, i) => Object.assign({ id: i + 1 }, typeof k === "string" ? { kind: k } : k)) } : grid));
  await page.goto(`${base}/prices/site/index.html${hash}`);
  // run() plays every frame. skip() jumps ahead the way a busy phone does, for the long waits.
  const p = { page, run: (ms) => page.clock.runFor(ms), skip: async (ms) => { await page.clock.fastForward(ms); await page.clock.runFor(40); }, text: (s) => page.locator(s).innerText(), v: (f, a) => page.evaluate(f, a) };
  p.now = () => p.v(() => Date.now());
  // Vembit says some prices: { BTCUSD: 49430.12 }. Each is stamped `ago` ms before now, by a good clock.
  p.vembit = async (q, ago = 117, ch = 0.5, first = false) => { await p.v(([q, ago, ch, first, skew]) => { const es = window.__net.es.filter((x) => !x.shut).pop(), at = Date.now() + skew - ago, o = {}; for (const s in q) o[s] = [q[s], ch, at, q[s] * 1.01, q[s] * 0.99]; es.emit(first ? "snap" : "message", JSON.stringify({ q: o })); }, [q, ago, ch, first, SKEW]); await p.run(40); };
  p.sock = (host) => p.v((h) => { const l = window.__net.ws.filter((x) => x.url.includes(h) && !x.shut); return l.length ? { url: l[l.length - 1].url, n: l.length } : null; }, host);
  // A trade on Binance, on the line that's listening for that coin. sold: somebody sold into a waiting buyer.
  p.binance = async (s, price, ago = 78, q = 0.001, sold = false) => { await p.v(([s, price, ago, skew, q, m]) => window.__net.ws.filter((x) => x.url.includes(s.toLowerCase() + "@aggTrade") && !x.shut).pop().emit({ stream: "x", data: { e: "aggTrade", s, p: String(price), q: String(q), T: Date.now() + skew - ago, m } }), [s, price, ago, SKEW, q, sold]); await p.run(40); };
  // Binance is there, and nobody's trading the coins this line is for.
  p.still = async () => { await p.v(() => window.__net.ws.filter((x) => /miniTicker/.test(x.url) && !x.shut).forEach((x) => x.emit({ stream: "btcusdt@miniTicker", data: { e: "24hrMiniTicker" } }))); await p.run(40); };
  p.coinbase = async (id, price, ago = 14) => { await p.v(([id, price, ago, skew]) => window.__net.ws.filter((x) => x.url.includes("coinbase") && !x.shut).pop().emit({ type: "match", product_id: id, price: String(price), time: new Date(Date.now() + skew - ago).toISOString() }), [id, price, ago, SKEW]); await p.run(40); };
  p.row = (s) => p.text(`#from label[data-s=${s}]`).then((x) => x.replace(/\s+/g, " ").trim());
  p.tile = (k) => page.locator(`#grid .tile[data-kind=${k}]`); p.say = (k) => p.tile(k).locator(".in").innerText().then((x) => x.replace(/\s+/g, " ").trim()); p.kinds = () => p.v(() => [...document.querySelectorAll("#grid .tile")].map((e) => e.dataset.kind)); p.saved = () => p.v(() => JSON.parse(localStorage.getItem("grid.v1")));
  p.tap = async (l, ms = 60) => { await (typeof l === "string" ? page.locator(l) : l).click(); await p.run(ms); };
  p.asked = (r) => p.v((x) => window.__net.got.map((g) => g[0]).filter((u) => new RegExp(x).test(u)), r.source);
  p.done = async () => { assert.deepEqual([...new Set(wrong)], []); await ctx.close(); };
  return p;
}
const SNAP = { BTCUSD: 49430.12, ETHUSD: 1576.5, SOLUSD: 60.18, XRPUSD: 0.8057, XAUUSD: 3636.4, DOGEUSD: 0.04911 };

module.exports = { on, fits, open, from, ID, SNAP, SKEW, T0 };
