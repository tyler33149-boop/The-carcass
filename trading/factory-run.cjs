/*
 * One night of the bot factory. See trading/README.md.
 *   node trading/factory-run.cjs                 dry run: reads and backtests, changes nothing
 *   node trading/factory-run.cjs --go            creates bots and trials them on paper
 *   node trading/factory-run.cjs --go --live --settings FILE
 *                                                also uses real money, if the owner's setting allows it
 *
 *   --settings FILE                              the page's "settings" documents, one JSON object a line: carries the
 *                                                owner's stop switch, whether real money is allowed, and the hourly
 *                                                watch's practice results
 *
 * Every run leaves its report in trading/.factory/last-run.json (not in git) for the page's Factory tab.
 * The key comes from VEMBIT_API_KEY, or from the environment's network secret for vembit.com.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const factory = require("./factory.js");
const { readDocs, valueOf } = require("./watch.js");

const BASE = "https://vembit.com/api/v1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Requests may overlap but start at least 600 ms apart: 100 a minute, under Vembit's limit of 120.
let nextStart = 0;
function turn() {
  const at = Math.max(Date.now(), nextStart);
  nextStart = at + 600;
  return sleep(at - Date.now());
}
// Vembit also runs at most ten bot tests a minute: nine go at once, the next wait until there's room again.
const tests = [];
function slot(starts, now) {
  const at = Math.max(now, (starts[starts.length - 9] || 0) + 61000);
  starts.push(at);
  return at;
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
    if (method === "GET" && (status === 429 || status >= 500) && attempt < 3) { await sleep(status === 429 ? 20000 : 4000 * 2 ** attempt); continue; }
    throw new Error(`Vembit said "${(data.error && data.error.message) || "no details"}" (${status} on ${method} ${path.split("?")[0]})`);
  }
}

const STEP = { "5m": 300000, "15m": 900000, "30m": 1800000, "1h": 3600000, "2h": 7200000, "4h": 14400000 };
const api = {
  account: () => call("GET", "/account"),
  bots: async () => (await call("GET", "/bots")).bots,
  // the list beside the bot has fees taken out of each trade, the one inside it may not
  bot: async (id) => { const d = await call("GET", `/bots/${id}`); return Object.assign({}, d.bot, { history: d.history }); },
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
  async backtest(b) { await sleep(slot(tests, Date.now()) - Date.now()); return call("POST", "/bot-backtests", b); },
  draft: async (d) => (await call("POST", "/bot-drafts", Object.assign({ confirm: true }, d))).bot,
  start: (id, mode) => call("POST", `/bots/${id}/start`, mode === "live" ? { mode, ack: true } : { mode }),
  stop: (id, closeOpen) => call("POST", `/bots/${id}/stop`, { closeOpen }),
};

// Where the page's database keeps this run: one document a night, named by its UTC time.
const documentFor = (report) => "runs/" + new Date(report.at).toISOString().slice(0, 16).replace(/[T:]/g, "-");

// Real money takes two keys: the --live flag, and settings/money saying paperOnly: false. No answer means paper.
function options(flags, docs) {
  const said = (id) => ((docs && docs.get(id)) || { data: {} }).data;
  return { act: flags.includes("--go"), live: flags.includes("--live") && said("money").paperOnly === false,
    hold: flags.includes("--settings") && !docs, halted: !!said("halt").on, practice: said("watch").practice || [] };
}

async function main(flags) {
  const opts = options(flags, readDocs(valueOf(flags, "--settings")));
  if (flags.includes("--live") && !opts.live) console.log("Real money is off in the page's settings, so this run is on paper only.");
  const { log, report, equity, realPnl } = await factory.run(api, opts);
  if (equity !== null) console.log(`Balance $${equity}. Factory real-money result so far: $${realPnl}.`);
  console.log(log.join("\n"));
  const test = (s) => (s ? `${s.returnPct}% (${s.trades} trades, drop ${s.maxDrawdownPct}%)` : "not run");
  for (const c of report.fast) console.log(`FIXED ${c.status.toUpperCase()} ${c.templateId} ${c.symbol} ${c.timeframe} | half a year ${test(c.test)} | Vembit ${test(c.vembit)}${c.why ? " | " + c.why : ""}`);
  for (const c of report.board) {
    console.log(`${c.status.toUpperCase()} ${c.templateId} ${c.symbol} ${c.timeframe} | unseen ${test(c.unseen)} | Vembit ${test(c.vembit)}${c.why ? " | " + c.why : ""}`);
  }
  const file = path.join(__dirname, ".factory", "last-run.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(report));
  console.log(`Report for the Factory tab: ${file} -> document ${documentFor(report)}`);
  if (report.error) process.exitCode = 1;
}

if (require.main === module) main(process.argv.slice(2)).catch((e) => { console.error("Factory run stopped: " + e.message); process.exitCode = 1; });
module.exports = { api, documentFor, options, slot };
