/*
 * One night of the bot factory. See trading/README.md.
 *   node trading/factory-run.cjs                 dry run: reads and backtests, changes nothing
 *   node trading/factory-run.cjs --go            creates bots and trials them on paper
 *   node trading/factory-run.cjs --go --live     also uses real money
 *
 * The key comes from VEMBIT_API_KEY, or from the environment's network secret for vembit.com.
 */
"use strict";
const { execFile } = require("node:child_process");
const factory = require("./factory.js");

const BASE = "https://vembit.com/api/v1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Requests may overlap but start at least 600 ms apart: 100 a minute, under Vembit's limit of 120.
let nextStart = 0;
function turn() {
  const at = Math.max(Date.now(), nextStart);
  nextStart = at + 600;
  return sleep(at - Date.now());
}
const curl = (args, input) => new Promise((ok, fail) => {
  const p = execFile("curl", args, { encoding: "utf8", maxBuffer: 5e7 }, (e, out) => (e ? fail(new Error("Vembit could not be reached (curl " + e.code + ")")) : ok(out)));
  p.stdin.end(input);
});

// curl, because it already honours this machine's proxy. The key goes in on stdin, never in the process list.
async function call(method, path, body) {
  for (let attempt = 0; ; attempt++) {
    const cfg = [`header = "Authorization: Bearer ${process.env.VEMBIT_API_KEY || "vbk_from_proxy"}"`];
    if (body) cfg.push(`header = "Content-Type: application/json"`, `data = ${JSON.stringify(JSON.stringify(body))}`);
    await turn();
    const out = await curl(["-sS", "-m", "90", "-X", method, "-K", "-", "-w", "\n%{http_code}", BASE + path], cfg.join("\n"));
    const cut = out.lastIndexOf("\n"), status = +out.slice(cut + 1);
    let data = {};
    try { data = JSON.parse(out.slice(0, cut)); } catch { /* reported below */ }
    if (status >= 200 && status < 300) return data;
    // only reads are ever repeated: a repeated write could trade twice
    if (method === "GET" && (status === 429 || status >= 500) && attempt < 3) { await sleep(15000 * (attempt + 1)); continue; }
    throw new Error(`Vembit answered ${status} to ${method} ${path.split("?")[0]}: ${(data.error && data.error.message) || "no details"}`);
  }
}

const STEP = { "15m": 900000, "1h": 3600000, "4h": 14400000 };
const api = {
  account: () => call("GET", "/account"),
  bots: async () => (await call("GET", "/bots")).bots,
  bot: async (id) => (await call("GET", `/bots/${id}`)).bot,
  async candles(symbol, tf, days, now) {
    const from = now - days * 86400000, seen = new Map();
    for (let end = now; end > from; ) {
      const { candles } = await call("GET", `/candles?symbol=${symbol}&interval=${tf}&limit=1000&end=${end}`);
      if (!candles || !candles.length || candles[0].t >= end) break;
      for (const c of candles) if (c.t >= from && c.t + STEP[tf] <= now) seen.set(c.t, c);
      end = candles[0].t;
    }
    return [...seen.values()].sort((a, b) => a.t - b.t);
  },
  backtest: (b) => call("POST", "/bot-backtests", b),
  draft: async (d) => (await call("POST", "/bot-drafts", Object.assign({ confirm: true }, d))).bot,
  start: (id, mode) => call("POST", `/bots/${id}/start`, mode === "live" ? { mode, ack: true } : { mode }),
  stop: (id, closeOpen) => call("POST", `/bots/${id}/stop`, { closeOpen }),
};

if (require.main === module) {
  const has = (f) => process.argv.includes(f);
  factory.run(api, { act: has("--go"), live: has("--live"), detail: true }).then(({ log, report }) => {
    console.log(log.join("\n"));
    for (const c of report.board || []) {
      console.log(`${c.ok ? "PASS" : "fail"} ${c.templateId} ${c.symbol} ${c.timeframe} ${JSON.stringify(c.params)} | unseen ${c.unseen.returnPct}% (${c.unseen.trades} trades, drop ${c.unseen.maxDrawdownPct}%), nudged settings that still won ${Math.round(c.nudgeWins * 100)}% | Vembit 90d ${c.vembit.returnPct}% (${c.vembit.trades} trades, drop ${c.vembit.maxDrawdownPct}%, PF ${c.vembit.profitFactor})`);
    }
  }).catch((e) => { console.error("Factory run stopped: " + e.message); process.exitCode = 1; });
}
module.exports = { api };
