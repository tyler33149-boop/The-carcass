/*
 * The hourly watch: looks after the factory's bots between nightly runs. See trading/README.md.
 *
 * It can stop a factory bot. It never starts, creates or edits one, never opens a trade, and never touches
 * the owner's own bots. Practice trials are worked out here from live prices and need no bot on Vembit.
 */
"use strict";
const fs = require("node:fs");
const Desk = require("./desk.js");
const F = require("./factory.js");
const G = require("./groups.js");
const Fast = require("./fast.js");

const HOUR = 3600000, DAY = 24 * HOUR;
const PRACTICE = { max: Fast.RECIPES.length + 40, warm: 300, days: 45, events: 30 };
// candles before the first one that counts: three days of 5-minute ones, so that a weekend's closed market doesn't leave a fast rule cold,
// and the sixty days a slow rule's longest average needs
const WARM = { "5m": 864, "4h": 370 };
const stays = (p) => ((Fast.of(p) || {}).lane === "slow" ? 365 : PRACTICE.days) * DAY; // a slow rule trades about once a week
const STEP = { "5m": HOUR / 12, "15m": 0.25 * HOUR, "1h": HOUR, "4h": 4 * HOUR };
const r2 = (x) => Math.round(x * 100) / 100;

const valueOf = (flags, name) => (flags.includes(name) ? flags[flags.indexOf(name) + 1] : undefined);

// A saved listing of the page's documents, one {id, data, version} a line, in among lines of plain text.
// Answers null when it can't be read, so that "no switch" is never mistaken for "couldn't look".
function readDocs(file) {
  if (!file) return null;
  let text;
  try { text = fs.readFileSync(file, "utf8"); } catch { return null; }
  const docs = new Map();
  for (const line of text.split("\n")) {
    try { const o = JSON.parse(line); if (o && typeof o.id === "string" && o.data && typeof o.data === "object") docs.set(o.id, o); } catch { /* not a document */ }
  }
  return docs.size ? docs : null;
}

// ---------------------------------------------------------------- practice trials
// The fixed rules (fast.js) always have a place. Then come ideas that held up in the nightly tests, then every
// strategy on its usual settings, one for each strategy, market and candle size. Each keeps the time it joined and is only ever judged on prices after that.
// Losers stay listed until their time is up, so an idea can't lose, drop off and come back with a clean slate.
function roster(old, runs, now, R = F.RULES) {
  const keep = old.filter((p) => now - p.since <= stays(p)), ended = old.length - keep.length;
  const add = (c, held) => {
    if (!Desk.AGENTS[c.templateId] || Desk.AGENTS[c.templateId].vembit === false || !STEP[c.timeframe]) return;
    const same = keep.findIndex((p) => F.spot(p) === F.spot(c));
    if (same >= 0) { if (!held || keep[same].held) return; keep.splice(same, 1); } // a tested idea replaces usual settings
    if (keep.length >= PRACTICE.max) {
      const spare = held ? keep.findIndex((p) => !p.held) : -1;
      if (spare < 0) return;
      keep.splice(spare, 1);
    }
    keep.push({ templateId: c.templateId, symbol: c.symbol, timeframe: c.timeframe, params: c.params, held, since: now, days: 0, trades: 0, returnPct: 0 });
  };
  for (const r of Fast.RECIPES) add(r, true);
  for (const r of runs) for (const c of r.board || []) add(c, true);
  for (const symbol of R.markets) for (const id of Object.keys(Desk.AGENTS)) add({ templateId: id, symbol, timeframe: "1h", params: Desk.AGENTS[id].defaults }, false);
  return { keep, ended };
}

function practise(p, bars, R = F.RULES) {
  const t = Desk.backtest(bars, Object.assign(F.setup(p, R), { from: p.since }));
  const done = t.trades.filter((x) => x.why !== "end"), sum = (f) => done.filter(f).reduce((s, x) => s + Math.abs(x.pnl), 0), lost = sum((x) => x.pnl <= 0);
  return { returnPct: t.stats.returnPct, trades: done.length, wins: done.filter((x) => x.pnl > 0).length, maxDrawdownPct: t.stats.maxDrawdownPct,
    profitFactor: lost > 0 ? r2(sum((x) => x.pnl > 0) / lost) : null };
}

async function practice(api, old, runs, now, say) {
  const { keep, ended } = roster(old, runs, now), sets = new Map();
  for (const p of keep) {
    const k = p.symbol + "|" + p.timeframe, days = (now - p.since + (WARM[p.timeframe] || PRACTICE.warm) * STEP[p.timeframe]) / DAY;
    sets.set(k, Math.max(sets.get(k) || 0, days));
  }
  const names = [...sets.keys()], got = await Promise.allSettled(names.map((k) => api.candles(...k.split("|"), sets.get(k), now)));
  const missing = names.filter((_, i) => got[i].status === "rejected" || got[i].value.length < 60);
  for (const p of keep) {
    const i = names.indexOf(p.symbol + "|" + p.timeframe);
    if (missing.includes(names[i])) continue; // keeps its last result
    Object.assign(p, practise(p, got[i].value), { days: r2((now - p.since) / DAY) });
  }
  if (missing.length) say(`No prices this time for ${missing.map((k) => k.replace("|", " ")).join(", ")}.`);
  return { list: keep.sort((a, b) => b.returnPct - a.returnPct), ended };
}

// ---------------------------------------------------------------- one check
// o: act = really stop bots; halted = the owner's switch is on; prev = the last check's document; runs = nightly reports.
async function watch(api, o = {}, now = Date.now(), R = F.RULES) {
  const prev = o.prev || {}, log = [], events = [], say = (s) => log.push(s), act = !!o.act;
  const doc = { at: now, halted: !!o.halted, live: 0, paper: 0, error: null, events: prev.events || [], practice: prev.practice || [], groups: prev.groups || [], ended: prev.ended || 0 };
  const note = (b, why) => { events.push({ at: now, id: b.id, name: b.name, why }); say(`${act ? "Stopped" : "Would stop"} ${b.name}: ${why}.`); };

  // 1. real money first
  try {
    const [account, bots] = await Promise.all([api.account(), api.bots()]), mine = bots.filter((b) => F.isFactory(b) && F.isRunning(b));
    let failed = [], stopped = 0;
    if (o.halted) {
      const r = await F.stopAll(api, bots, act, "you stopped the factory");
      r.done.forEach((b) => note(b, b.why)); failed = r.failed; stopped = r.done.length;
    } else {
      const trip = F.factoryTripped(bots, account.equity, R);
      for (const b of mine.filter(F.isLive)) {
        const j = trip.tripped ? { verdict: "retire", why: "the factory's total loss limit was reached" } : F.judgeLive(b, account.equity, R);
        if (j.verdict !== "retire") continue;
        try { if (act) await api.stop(b.id, true); note(b, j.why); stopped++; } catch (e) { failed.push(`${b.name}: ${e.message}`); }
      }
    }
    const gone = new Set(act ? events.map((e) => e.id) : []), left = mine.filter((b) => !gone.has(b.id));
    doc.live = left.filter(F.isLive).length; doc.paper = left.length - doc.live;
    if (failed.length) doc.error = `Could not stop ${failed.join("; ")}`;
    say(`Checked ${mine.length} factory bot${mine.length === 1 ? "" : "s"}. ${stopped ? "" : "None needed stopping."}`.trim());
  } catch (e) { doc.error = e.message; }

  // 2. practice trials: a problem here never hides what happened above
  try {
    const p = await practice(api, doc.practice.map((x) => Object.assign({}, x)), o.runs || [], now, say);
    doc.practice = p.list; doc.ended += p.ended;
    say(`${p.list.length} practice trials followed.`);
  } catch (e) { say(`Practice trials weren't updated: ${e.message}`); }

  // 3. the owner's groups. Pretend money too, and they never reach Vembit's bots.
  try {
    if (o.groups) {
      const w = await G.work(api.candles, o.groups, doc.groups, now);
      doc.groups = w.groups;
      say(`${w.groups.length} group${w.groups.length === 1 ? "" : "s"} worked.${w.missing.length ? ` No prices this time for ${w.missing.join(", ")}.` : ""}${w.waiting ? ` ${w.waiting} markets wait for the next check.` : ""}`);
    }
  } catch (e) { say(`The groups weren't worked: ${e.message}`); }

  if (act) doc.events = events.concat(doc.events).slice(0, PRACTICE.events);
  return { doc, log, events };
}

module.exports = { watch, roster, practise, readDocs, valueOf, PRACTICE, WARM };
