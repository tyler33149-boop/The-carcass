"use strict";
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), path = require("node:path");
const G = require("../groups.js"), UI = require("../groupsui.js"), W = require("../watch.js"), Desk = require("../desk.js");
const real = JSON.parse(fs.readFileSync(path.join(__dirname, "prices.json"))).BTCUSD, H = 3600000, DAY = 24 * H, NOW = real[real.length - 1].t + H;
const base = { id: "a", name: "A", markets: ["BTCUSD", "XAUUSD"], frames: ["1h"], agents: ["supertrend", "breakout", "psar-trend", "rsi-reversal"], ideas: 6, goal: "profit" };
const g = (o) => G.clean(Object.assign({}, base, o)).group;

test("every ready-made group is complete, and every strategy number can be tweaked", () => {
  G.PRESETS.forEach((p, i) => { const c = G.clean(G.preset(i, "x")); assert.deepEqual([c.problems, c.notes], [[], []], p[0]); assert.deepEqual(c.group, G.preset(i, "x")); });
  for (const a of Object.values(Desk.AGENTS)) for (const [k, v] of Object.entries(a.defaults)) {
    assert.ok(G.PARAMS[k], k);
    if (typeof v === "number") assert.ok(v >= G.PARAMS[k][1] && v <= G.PARAMS[k][2], k);
  }
});
test("nonsense is kept out and what's missing is said", () => {
  const c = G.clean({ id: "<b>", markets: ["BTCUSD", "BTCUSD", "toString", "X"], agents: ["constructor"], leverage: 9999, slPct: "abc", ideas: -4, pct: "", params: { supertrend: { mult: 99 } } });
  assert.equal(c.group.id, "b"); assert.deepEqual(c.group.markets, ["BTCUSD"]); assert.equal(c.group.leverage, 50); assert.equal(c.group.ideas, 1); assert.equal(c.group.pct, 20);
  assert.equal(c.problems.length, 2); assert.deepEqual(c.group.params, {});
  assert.ok(G.clean(null).problems.length);
  const tight = G.clean(Object.assign({}, base, { leverage: 40, slPct: 5 }));
  assert.ok(tight.group.slPct < 2.25 && Desk.vembitCheck(tight.group).ok); assert.equal(tight.notes.length, 1);
  assert.match(G.clean(Object.assign({}, base, { mode: "regime", agents: ["supertrend"] })).problems[0], /reversal/);
  assert.match(G.clean(Object.assign({}, base, { agents: ["trend-ema"], params: { "trend-ema": { fast: 50 } } })).problems[0], /fast to slow/);
});
test("the settings really change what is tested", () => {
  const t = { templateId: "supertrend", params: G.paramsOf(g(), "supertrend") }, a = G.test(g(), t, real);
  assert.ok(a.trades > 0);
  assert.notEqual(G.test(g({ side: "long" }), t, real).trades, a.trades);
  assert.notEqual(G.test(g({ pct: 40 }), t, real).returnPct, a.returnPct);
  const tuned = g({ params: { supertrend: { mult: 1.5 } } });
  assert.notEqual(G.test(tuned, { templateId: "supertrend", params: G.paramsOf(tuned, "supertrend") }, real).trades, a.trades);
  const vote = (quorum) => G.test(g({ mode: "council", agents: ["supertrend", "breakout", "psar-trend"], quorum }), { templateId: "council" }, real).trades;
  assert.notEqual(vote(2), vote(3));
});
test("groups work apart, on prices since they joined, and a pause keeps the results", async () => {
  const asked = [], candles = async (s, tf, days, now) => { asked.push(s); if (s === "XAUUSD") throw new Error("503"); return real.filter((b) => b.t + H <= now); };
  const list = [g(), g({ id: "b", markets: ["BTCUSD"], leverage: 10, slPct: 3 })];
  const one = await G.work(candles, list, null, NOW - 6 * DAY);
  assert.deepEqual(asked.sort(), ["BTCUSD", "XAUUSD"]); assert.deepEqual(one.missing, ["XAUUSD 1h"]);
  assert.ok(one.groups[0].trials.every((t) => t.trades === 0));
  const two = await G.work(candles, list, one.groups, NOW), [a, b] = two.groups;
  assert.equal(new Set(a.trials.map(G.idOf)).size, 6); assert.ok(b.trials.some((t) => t.trades > 0));
  const keep = await G.work(candles, [Object.assign({}, list[1], { on: false, name: "New name" })], two.groups, NOW + DAY);
  assert.deepEqual(keep.groups, [b]);
  const again = await G.work(candles, [Object.assign({}, list[1], { pct: 30 })], two.groups, NOW);
  assert.ok(again.groups[0].trials.every((t) => t.since === NOW && !t.trades)); assert.match(again.groups[0].log[0].text, /new settings/);
});
test("a review drops the weakest for a tweaked leader and never brings it straight back", () => {
  const grp = g({ ideas: 6 }), w = G.plan(grp, null, NOW);
  w.trials.forEach((t, i) => Object.assign(t, { trades: 5, wins: 2, returnPct: 4 - i * 2 }));
  const worst = G.idOf(w.trials[5]), lead = w.trials[0];
  assert.deepEqual(G.plan(grp, w, NOW + DAY).trials.map(G.idOf), w.trials.map(G.idOf));
  const n = G.plan(grp, w, NOW + 6 * DAY), added = n.trials.find((t) => t.since === NOW + 6 * DAY);
  assert.equal(n.trials.length, 6); assert.ok(!n.trials.some((t) => G.idOf(t) === worst)); assert.ok(n.dropped.includes(worst));
  assert.equal(added.templateId, lead.templateId); assert.notDeepEqual(added.params, lead.params); assert.match(n.log.map((l) => l.text).join(), /tweaked/);
  w.trials.forEach((t) => { t.trades = 1; });
  assert.match(G.plan(grp, w, NOW + 6 * DAY).log[0].text, /kept them all/);
});
test("price reads stay within the limit and everyone gets a turn", async () => {
  let n = 0; const candles = async () => { n++; return real; };
  const list = G.PRESETS.slice(0, G.MAX_GROUPS).map((_, i) => G.preset(i, "g" + i));
  const a = await G.work(candles, list, null, NOW, 20); assert.ok(n <= 10); assert.ok(a.waiting > 0);
  const b = await G.work(candles, list, a.groups, NOW + H, 60); assert.equal(b.waiting, 0);
});
test("the watch works the groups without touching a bot, and a bad list can't stop the guard", async () => {
  const calls = [], live = { id: "l", name: "Factory LIVE", status: "live", mode: "live", live: { realised: -50, trades: 2 } };
  const api = { account: async () => ({ equity: 100 }), bots: async () => [live], candles: async () => real, stop: async (id) => calls.push(id), start: () => assert.fail(), draft: () => assert.fail() };
  const r = await W.watch(api, { act: true, groups: [base] }, NOW); assert.deepEqual(calls, ["l"]); assert.equal(r.doc.groups[0].trials.length, 6);
  const bad = await W.watch(api, { act: true, groups: [null, 5, { id: "z", markets: 7 }] }, NOW); assert.equal(bad.doc.groups.length, 0); assert.equal(calls.length, 2);
  assert.deepEqual((await W.watch(api, { prev: r.doc }, NOW)).doc.groups, r.doc.groups);
});
test("the tab shows results, warns before a restart and escapes names", () => {
  const evil = g({ name: "<img src=x>" }), w = G.plan(evil, null, NOW - DAY); w.trials[0].trades = 3; w.trials[0].returnPct = 9; w.log[0].text = "<img>";
  const s = { now: NOW, list: [evil], watch: { at: NOW, groups: [w] } }, html = UI.cards(s);
  assert.ok(!html.includes("<img")); assert.match(html, /\+1\.5%/); assert.match(html, /1-hour candles/);
  assert.match(UI.cards(Object.assign({}, s, { list: [g({ pct: 50 })] })), /next hourly check/);
  const d = (o) => UI.editor(Object.assign({ group: evil, was: evil.name, key: G.keyOf(evil), problems: [], notes: [] }, o), s);
  assert.ok(!d({}).includes("<img")); assert.ok(!/from zero/.test(d({}))); assert.match(d({ group: g({ pct: 50 }) }), /from zero/);
  const ids = [...d({}).matchAll(/ id="([^"]+)"/g)].map((m) => m[1]); assert.equal(new Set(ids).size, ids.length);
  assert.match(UI.cards(Object.assign({}, s, { list: Array.from({ length: 8 }, (_, i) => g({ id: "q" + i })) })), /the most the hourly check can work/);
});
