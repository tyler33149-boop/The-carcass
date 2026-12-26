// The desk: what happens in the account when the engine says get in or get out, and the reasons each trade shows.
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../team.js");
const G = require("../core.js");
const Desk = require("../desk.js");

const Q = T.Q, NOW = 2000000 * Q + 5000, near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const f = { px: (x) => x.toFixed(4), pc: (x) => (x * 100).toFixed(1) + "%", brief: (x) => (x < 0 ? "-$" : "$") + Math.abs(x).toFixed(2), num: (x, d) => x.toFixed(d), name: (s) => s.replace(/USD$/, "") };
const D = Desk.make(f);
const account = (o) => Object.assign(G.blank(), { goals: [{ id: "g1", name: "Drill", price: 200, pot: 0 }], active: "g1", bot: G.hatch("Firm"), team: Desk.fresh(4, 1999999), peak: 0, day: null, tied: 0 }, o);
const jump = (o) => Object.assign({ sym: "GALAUSD", rule: "j2", side: -1, price: 10, at: NOW, live: true, stop: 0.18, tgs: [0.0198, 0.0396, 0.06], b0: 2000000, till: 2000032 * Q, w: 8, size: { stake: 1.2, lev: 3, parts: 3, half: false, risk: 0.648 }, move: 0.06, mz: 0.4, usd: 3e6, usual: 0.0075 }, o);
const breakout = (o) => Object.assign({ sym: "LINKUSD", rule: "b4", side: 1, price: 20, at: NOW, live: true, stop: 0.03, tgs: [0.18], b0: 2000000, till: 2000960 * Q, w: 2.4, size: { stake: 1, lev: 3, parts: 1, half: false, risk: 0.09 }, lvl: 19.9, atr: 0.01, vol: 2.4 }, o);
const ctx = (o) => Object.assign({ by: "Finch", whales: { any: false }, event: "", bank: 100, floor: 80 }, o);

// ---- the team as it is kept in the account
test("a new team has four traders on the new rules and starts from now", () => {
  const t = Desk.fresh(4, 1999999);
  assert.equal(t.v, 7);
  assert.deepEqual([t.traders.length, t.scouts.length, t.size, t.from], [4, 24, 4, 1999999]);
  assert.deepEqual([t.did, t.last, t.rules], [{}, {}, {}]);
});

test("an older team moves to the new rules, keeps how many trade, and picks up from the last save", () => {
  const t = Desk.renew({ v: 6, size: 2, hour: 123, traders: [{ id: 0, name: "Mercer", n: 9, w: 3, made: -2, p: { n: 55 } }] }, NOW - 5 * Q, NOW);
  assert.deepEqual([t.v, t.size, t.from], [7, 2, 1999994]);
  assert.deepEqual(t.traders.map((x) => [x.n, x.w, x.made]), [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]); // that record was made on other rules
  assert.ok(!("hour" in t) && t.traders.every((x) => !("p" in x)));
});

test("an older team goes back two days at most, and never ahead of the clock", () => {
  assert.equal(Desk.renew({ v: 6, size: 4 }, NOW - 5000 * Q, NOW).from, 1999999 - 192);
  assert.equal(Desk.renew({ v: 6, size: 4 }, NOW + 50 * Q, NOW).from, 1999999);
  assert.equal(Desk.renew({ v: 6, size: 4 }, 0, NOW).from, 1999999);
  assert.equal(Desk.renew(null, 0, NOW).size, 4);
  assert.equal(Desk.renew({ v: 6, size: 9 }, 0, NOW).size, 4);
});

test("a team already on the new rules keeps its place, its record and anything sitting out", () => {
  const was = Desk.fresh(3, 1999000);
  Object.assign(was.traders[1], { n: 12, w: 8, made: 1.5, name: "Old name", style: "Old words" });
  was.did = { j: { at: 1999990, x: { GALAUSD: 1999980 } } }; was.last = { "j2|GALAUSD": 1999970 }; was.rules = { j2: { n: 30, sit: 2000100, rs: [1] } };
  const t = Desk.renew(JSON.parse(JSON.stringify(was)), NOW - 3 * Q, NOW);
  assert.deepEqual([t.size, t.from, t.did, t.last, t.rules], [3, 1999000, was.did, was.last, was.rules]);
  assert.deepEqual([t.traders[1].n, t.traders[1].w, t.traders[1].made], [12, 8, 1.5]);
  assert.equal(t.traders[1].name, T.DESK[1][0]);
  assert.equal(t.traders[1].style, T.DESK[1][1]);
});

// ---- getting in
test("a jump is sold in three pieces, each with its own price to buy back at and the same stop", () => {
  const st = account(), r = D.enter(st, jump(), ctx());
  assert.equal(r.trades.length, 3);
  assert.deepEqual(st.bot.open, r.trades);
  r.trades.forEach((t, i) => {
    assert.deepEqual([t.symbol, t.side, t.entry, t.stake, t.lev, t.tr, t.pc, t.of, t.live], ["GALAUSD", -1, 10, 1.2, 3, 0, i + 1, 3, true]);
    near(t.sl, 11.8); near(t.tp, 10 * (1 - jump().tgs[i])); near(t.risk, 0.648);
    assert.deepEqual([t.at, t.till, t.b0, t.q, t.now], [NOW, 2000032 * Q, 2000000, 1999999, true]);
    assert.deepEqual([t.r.v, t.r.rule, t.r.by, t.r.move], [7, "j2", "Finch", 0.06]);
  });
  assert.equal(new Set(r.trades.map((t) => t.id)).size, 3);
  near(st.tied, 3.6);
  near(G.free(st), 96.4);
});

test("a breakout is one trade that aims a long way off", () => {
  const st = account(), r = D.enter(st, breakout(), ctx());
  assert.equal(r.trades.length, 1);
  const t = r.trades[0];
  near(t.sl, 19.4); near(t.tp, 23.6);
  assert.deepEqual([t.tr, t.of, t.r.lvl, t.r.vol], [3, 1, 19.9, 2.4]);
});

test("more than twenty trades can be open at once", () => {
  const st = account({ cash: 1000 });
  for (let i = 0; i < 40; i++) assert.ok(D.enter(st, breakout({ sym: T.ALL[i] }), ctx({ bank: 1000 })).trades, `trade ${i + 1}`);
  assert.equal(st.bot.open.length, 40);
});

test("every trade keeps a file of who checked what, and the file is filled in as the pieces finish", () => {
  const st = account(), r = D.enter(st, jump(), ctx()), c = st.bot.cases[0];
  assert.equal(c, r.c);
  assert.deepEqual(c.steps.map((s) => s.d), ["research", "whales", "fed", "risk", "floor"]);
  assert.ok(c.steps.every((s) => s.ok));
  assert.match(c.steps[0].t, /Finch saw GALA jump 6\.0% in 30 minutes/);
  assert.equal(c.state, "live");
  D.leave(st, r.trades[0], r.trades[0].tp, "target", NOW + 60000);
  assert.equal(c.state, "live");
  D.leave(st, r.trades[1], r.trades[1].tp, "target", NOW + 60000);
  D.leave(st, r.trades[2], 10.1, "time", NOW + 90000);
  assert.equal(c.state, "won");
  near(c.pnl, st.cash - 100);
});

test("big money going the other way stops a breakout but not a jump", () => {
  const w = { any: true, v: -0.8, text: "80% selling" };
  const st = account(), r = D.enter(st, breakout(), ctx({ whales: w }));
  assert.equal(r.no, "big");
  assert.equal(st.bot.open.length, 0);
  assert.equal(st.bot.cases[0].state, "refused");
  assert.equal(D.enter(st, jump(), ctx({ whales: { any: true, v: 0.8, text: "80% buying" } })).trades.length, 3);
});

test("nothing goes in around a Fed announcement, or once the day's loss limit is reached", () => {
  const st = account();
  assert.equal(D.enter(st, jump(), ctx({ event: "Fed rate decision" })).no, "fed");
  assert.equal(D.enter(st, jump(), ctx({ bank: 79.9, floor: 80 })).no, "limit");
  assert.equal(st.bot.open.length, 0);
});

test("the same idea turned down again and again is only filed once an hour", () => {
  const st = account(), d = Desk.make(f), x = ctx({ whales: { any: true, v: -0.8, text: "" } });
  for (let i = 0; i < 5; i++) d.enter(st, breakout({ at: NOW + i * Q }), x);
  assert.equal(st.bot.cases.length, 2); // the first, and the one an hour later
});

// ---- getting out
test("a finished trade goes into the one bank, the goal and that trader's record", () => {
  const st = account(), [a] = D.enter(st, breakout(), ctx()).trades, d = D.leave(st, a, 20.4, "stop", NOW + 60000);
  near(d.pnl, 3 * (0.02 - 0.0004));
  near(st.cash, 100 + d.pnl);
  near(st.goals[0].pot, d.pnl);
  near(st.bot.cash, st.cash);
  assert.equal(st.tied, 0);
  assert.deepEqual([st.team.traders[3].n, st.team.traders[3].w], [1, 1]);
  near(st.team.traders[3].made, d.pnl);
  assert.deepEqual([st.bot.n, st.bot.wins, st.bot.done.length], [1, 1, 1]);
});

test("a trade from the old rules pays into the bank but isn't put on the new traders' records", () => {
  const st = account(), t = { id: "old", symbol: "JTOUSD", side: 1, entry: 2, stake: 5, lev: 10, sl: 1.9, tp: 2.2, live: true, at: NOW - 9e6, seen: NOW - 9e6, tr: 2, r: { b: [], k: [] } };
  st.bot.open.push(t);
  D.leave(st, t, 1.9, "stop", NOW - 8e6);
  near(st.cash, 100 - 5 * 10 * (0.05 + 0.0004));
  assert.deepEqual([st.team.traders[2].n, st.team.traders[2].made], [0, 0]);
  assert.equal(st.peak, 0); // and what it lost doesn't cut the new team's bets in half
});

test("the best the bank has been counts from just before the new team's first result", () => {
  const st = account(), [a] = D.enter(st, breakout(), ctx()).trades;
  D.leave(st, a, 19.4, "stop", NOW + 60000);
  near(st.peak, 100);
});

test("today's results only count what finished today", () => {
  const st = account(), day = Desk.day(st, 100, NOW), start = new Date(NOW).setHours(0, 0, 0, 0);
  assert.equal(day, 100);
  const [a, b, c] = D.enter(st, jump({ at: start - 9e6 }), ctx()).trades;
  D.leave(st, a, a.tp, "target", start - 60000); // last night
  near(st.day.from, st.cash); // moves where today started from
  assert.deepEqual([st.day.n, st.day.w], [0, 0]);
  const was = st.cash;
  D.leave(st, b, b.tp, "target", start + 60000);
  D.leave(st, c, 10.5, "time", start + 90000);
  assert.deepEqual([st.day.n, st.day.w], [2, 1]);
  near(st.cash - Desk.day(st, st.cash, NOW), st.cash - was);
  Desk.day(st, 55, NOW + 864e5);
  assert.deepEqual([st.day.from, st.day.n, st.day.w, st.day.put], [55, 0, 0, 0]);
});

test("the finished list stays in the order things finished, even when an older one is added late", () => {
  const st = account(), [a, b, c] = D.enter(st, jump(), ctx()).trades;
  D.leave(st, a, 9.9, "target", NOW + 500000);
  D.leave(st, b, 9.9, "target", NOW + 100000);
  D.leave(st, c, 9.9, "target", NOW + 300000);
  assert.deepEqual(st.bot.done.map((d) => d.end - NOW), [500000, 300000, 100000]);
});

test("a trade that isn't open any more can't be closed twice", () => {
  const st = account(), [a] = D.enter(st, breakout(), ctx()).trades;
  assert.ok(D.leave(st, a, 20.4, "stop", NOW + 60000));
  const cash = st.cash;
  assert.equal(D.leave(st, a, 20.4, "stop", NOW + 60000), null);
  assert.equal(st.cash, cash);
});

// ---- money in and out of the bank that isn't a trade
test("buying something for the shelf isn't a loss, and adding money isn't a win", () => {
  const st = account({ cash: 300, peak: 320 });
  Desk.day(st, 300, NOW);
  Desk.move(st, -200);
  assert.deepEqual([st.cash, st.peak], [100, 120]);
  near(100 - Desk.day(st, 100, NOW), 0);
  Desk.move(st, 50);
  assert.deepEqual([st.cash, st.peak], [150, 170]);
  near(150 - Desk.day(st, 150, NOW), 0);
});

// ---- time away
test("it can say what happened while nobody was looking", () => {
  const st = account(), m = Desk.mark(st, NOW - 4 * 36e5);
  assert.equal(Desk.away(m, st, NOW), null); // nothing finished
  const l = D.enter(st, jump({ at: NOW - 3 * 36e5 }), ctx()).trades;
  D.leave(st, l[0], l[0].tp, "target", NOW - 36e5); D.leave(st, l[1], 10.4, "time", NOW - 36e5);
  const a = Desk.away(m, st, NOW);
  assert.deepEqual([a.n, a.won, a.ms], [2, 1, 4 * 36e5]);
  near(a.made, st.cash - 100);
  assert.equal(Desk.away(Desk.mark(st, NOW - 60000), st, NOW), null); // a minute away is nothing to report
});

test("what the team made while you were away leaves out money you moved yourself", () => {
  const st = account(), m = Desk.mark(st, NOW - 4 * 36e5), l = D.enter(st, jump({ at: NOW - 3 * 36e5 }), ctx()).trades, d = D.leave(st, l[0], l[0].tp, "target", NOW - 36e5);
  Desk.move(st, 500); // play money added
  st.cash -= 3; // and one of your own trades lost
  near(Desk.away(m, st, NOW).made, d.pnl);
});

// ---- the reasons
const shown = (st, t, all = [t]) => ({ all, sym: t.symbol, side: t.side, entry: t.entry, sl: t.sl, tp: t.tp, stake: t.stake, lev: t.lev, r: t.r, raw: t, who: st.team.traders[t.tr].name });
const clean = (r) => { for (const k of ["why", "lev2", "time"]) { assert.ok(r[k].length > 40, k); assert.doesNotMatch(r[k], /NaN|undefined|Infinity|null/, r[k]); } };

test("a jump trade explains what it saw, where it buys back and what it can lose", () => {
  const st = account(), l = D.enter(st, jump(), ctx()).trades, r = D.reasons(shown(st, l[0], l));
  clean(r);
  assert.match(r.why, /Finch saw GALA jump 6\.0% in 30 minutes, about 8 times what it usually does/);
  assert.match(r.why, /rest of the market was calm/);
  assert.match(r.lev2, /3 equal pieces/);
  assert.match(r.lev2, /a third of the jump.*two thirds.*the whole jump/);
  assert.match(r.lev2, /18\.0%/);
  assert.match(r.lev2, /loses about \$1\.94 in all/);
  assert.match(r.time, /8 hours/);
  const d = D.leave(st, l[0], l[0].tp, "target", NOW + 36e5);
  assert.match(D.reasons(shown(st, l[1], [d, l[1], l[2]])).lev2, /the 2 pieces left lose about \$1\.30/);
  const e = D.leave(st, l[1], l[1].tp, "target", NOW + 37e5), g = D.leave(st, l[2], l[2].tp, "target", NOW + 38e5);
  assert.match(D.reasons(shown(st, g, [d, e, g])).lev2, /would have lost about \$1\.94/);
});

test("a breakout explains its line, its stop and that most of them lose", () => {
  const st = account(), [t] = D.enter(st, breakout(), ctx()).trades, r = D.reasons(shown(st, t));
  clean(r);
  assert.match(r.why, /close above every price of the last 2 days/);
  assert.match(r.why, /19\.9000/);
  assert.match(r.why, /2\.4 times normal/);
  assert.match(r.why, /6 in 10/);
  assert.match(r.lev2, /1\.0% in an hour/);
  assert.match(r.lev2, /3 times that/);
  t.sl = 20.5; t.moved = 4;
  assert.match(D.reasons(shown(st, t)).lev2, /moved 4 times.*can't lose/);
  const s = account(), [d] = D.enter(s, breakout({ side: -1, rule: "b16", lvl: 20.1 }), ctx()).trades, z = D.reasons(shown(s, d));
  clean(z);
  assert.match(z.why, /close below every price of the last 20 days/);
  assert.match(z.time, /6 days/);
});

test("half-size bets say so", () => {
  const st = account(), l = D.enter(st, jump({ size: { stake: 1, lev: 2, parts: 3, half: true, risk: 0.36 } }), ctx()).trades;
  assert.match(D.reasons(shown(st, l[0])).lev2, /half the usual size/);
});

// ---- practising, and which copy of the account counts
test("practising on made-up prices leaves the real money alone and keeps the choices made meanwhile", () => {
  const real = account({ at: 5, cash: 81.5, n: 3, look: { main: "#111111" }, how: "slide", resets: 1 });
  real.goals.push({ id: "g2", name: "Saw", price: 90, pot: 12 }); real.goals[0].pot = -4;
  real.team.traders[0].made = 2; real.bot.n = 12;
  const shown = JSON.parse(JSON.stringify(real));
  D.enter(shown, jump({ size: { stake: 5, lev: 3, parts: 3, half: false, risk: 1 } }), ctx());
  D.leave(shown, shown.bot.open[0], 9.5, "target", NOW + 5000);
  Object.assign(shown, { at: 9, look: { main: "#ffd60a" }, how: "ticket", active: "g3" });
  shown.goals = [{ id: "g3", name: "Bike", price: 400, pot: 50 }, Object.assign(shown.goals[0], { name: "New drill" })];
  shown.team.size = 2; shown.bot.risk = 0.5; shown.bot.on = false;
  const st = Desk.choices(real, shown);
  assert.deepEqual([st.cash, st.n, st.bot.n, st.bot.open.length, st.bot.done.length, st.team.traders[0].made, st.at], [81.5, 3, 12, 0, 0, 2, 9]);
  assert.deepEqual(st.goals.map((g) => [g.id, g.name, g.pot]), [["g3", "Bike", 0], ["g1", "New drill", -4]]);
  assert.deepEqual([st.look.main, st.how, st.active, st.team.size, st.bot.risk, st.bot.on], ["#ffd60a", "ticket", "g3", 2, 0.5, false]);
});

test("the account you saved wins over one this phone started before it had read it", () => {
  // first: nothing has come back from storage yet. base: when the copy this page started with was saved.
  assert.equal(Desk.theirs({ at: 1000 }, { base: 0, at: 9000, first: true }), true);
  assert.equal(Desk.theirs({ at: 1000 }, { base: 1000, at: 9000, first: true }), false);
  assert.equal(Desk.theirs({ at: 1000 }, { base: 2000, at: 2000, first: true }), false);
  // later: only a newer one, from another phone, say
  assert.equal(Desk.theirs({ at: 9500 }, { base: 1000, at: 9000, first: false }), true);
  assert.equal(Desk.theirs({ at: 8000 }, { base: 1000, at: 9000, first: false }), false);
});

test("a copy saved by the older app never replaces one the new team has traded on", () => {
  const six = { at: 9500, team: { v: 6 } }, seven = { at: 9500, team: { v: 7 } };
  for (const first of [true, false]) {
    assert.equal(Desk.theirs(six, { base: 1000, at: 9000, first, moved: true }), false);
    assert.equal(Desk.theirs(seven, { base: 1000, at: 9000, first, moved: true }), true);
    assert.equal(Desk.theirs(six, { base: 1000, at: 9000, first, moved: false }), true); // the new team has nothing to lose yet
  }
});

test("the pieces of one jump are shown as one trade, along with the ones already bought back", () => {
  const st = account(), l = D.enter(st, jump(), ctx()).trades, b = D.enter(st, breakout({ at: NOW + 1000 }), ctx()).trades[0];
  D.leave(st, l[0], l[0].tp, "target", NOW + 36e5);
  const a = Desk.ideas(st.bot);
  assert.deepEqual(a.map((x) => [x.open.length, x.done.length]), [[1, 0], [2, 1]]); // newest first
  assert.equal(a[0].open[0], b);
  assert.deepEqual(a[1].open.map((t) => t.pc), [2, 3]);
  assert.equal(a[1].done[0].id, l[0].id);
  assert.deepEqual(Desk.ideas({ open: [{ id: "x", at: 1 }, { id: "y", at: 2 }], done: [] }).map((x) => x.open[0].id), ["y", "x"]); // older trades have no idea to belong to
});

test("every trade says why in one line", () => {
  const st = account(), l = D.enter(st, jump({ move: 0.182 }), ctx()).trades, b = D.enter(st, breakout(), ctx()).trades[0];
  assert.match(D.line(l[0]), /^Up 18\.2% in 30 minutes while the market was calm\.$/);
  assert.match(D.line(b), /^Closed above every price of the last 2 days\.$/);
  assert.match(D.line(Object.assign({}, b, { side: -1 })), /^Closed below every price/);
  assert.equal(D.line({ id: "old", side: 1 }), "");
});

test("all the pieces of a jump can be found from any one of them", () => {
  const st = account(), l = D.enter(st, jump(), ctx()).trades, b = D.enter(st, breakout({ at: NOW + 1000 }), ctx()).trades[0], d = D.leave(st, l[1], l[1].tp, "target", NOW + 36e5);
  for (const t of [l[0], d, l[2]]) assert.deepEqual(Desk.pieces(st.bot, t).map((x) => [x.pc, !!x.end]), [[1, false], [2, true], [3, false]]);
  assert.deepEqual(Desk.pieces(st.bot, b), [b]);
  assert.equal(Desk.pieces({ open: [], done: [] }, { id: "old", at: 1 }).length, 1); // an older trade stands alone
});

test("labels on prices that sit close together are moved apart and stay on the chart", () => {
  assert.deepEqual(Desk.spread([10, 50, 90], 18, 9, 99), [10, 50, 90]); // nothing to do
  assert.deepEqual(Desk.spread([50, 52, 54], 18, 9, 99), [50, 68, 86]);
  assert.deepEqual(Desk.spread([95, 90, 97], 18, 9, 99), [81, 63, 99]); // pushed back up from the bottom, in the order of their prices
  const l = Desk.spread([-40, 200, 1, 2, 3], 18, 9, 99); assert.ok(Math.min(...l) >= 9 && Math.max(...l) <= 99);
});

test("a target close by is drawn to scale, and one a long way off doesn't squash the rest of the chart flat", () => {
  assert.deepEqual(Desk.fit(95, 105, 108), { lo: 95, hi: 108, cut: 0 });
  assert.deepEqual(Desk.fit(95, 105, 90), { lo: 90, hi: 105, cut: 0 });
  assert.deepEqual(Desk.fit(95, 105, 100), { lo: 95, hi: 105, cut: 0 });
  const up = Desk.fit(95, 105, 160), down = Desk.fit(95, 105, 40);
  assert.equal(up.cut, 1); assert.equal(up.lo, 95); assert.ok(up.hi > 105 && up.hi < 112);
  assert.equal(down.cut, -1); assert.equal(down.hi, 105); assert.ok(down.lo < 95 && down.lo > 88);
  assert.deepEqual(Desk.fit(100, 100, 130), { lo: 100, hi: 130, cut: 0 }); // nothing else to show yet
});

test("the times under a trade's chart fall on its candles", () => {
  const Q15 = 9e5, a = 1800000000000 - (1800000000000 % Q15) + 7 * 6e4; // seven minutes into a quarter-hour
  const l = Desk.marks(a, a + 10 * 36e5, Q15);
  assert.equal(l.length, 3);
  for (const t of l) assert.equal(t % Q15, 0);
  assert.ok(l[0] > a && l[0] < l[1] && l[1] < l[2] && l[2] < a + 10 * 36e5);
  assert.deepEqual(Desk.marks(0, 1e9, 864e5), [0.18e9, 0.5e9, 0.82e9]); // days are written as dates, so those stay where they are
});

// ---- real money
test("what Vembit says a real trade made is what goes in the books", () => {
  const st = account({ bot: Object.assign(G.hatch("Firm"), { cash: 100 }) }), [t] = D.enter(st, breakout(), ctx()).trades;
  const was = st.cash, d = Desk.leave(st, t, 19.1, "wiped", NOW + 60000, -1.317);
  assert.equal(d.pnl, -1.317);
  near(st.cash, was - 1.317); near(st.goals[0].pot, -1.317); near(st.team.traders[t.tr].made, -1.317);
});

test("the two accounts share how the app looks and what you're saving for, and nothing about money", () => {
  const play = account({ cash: 80, look: "dark", how: "slide" }), cash = account({ cash: 12, look: "light", how: "ticket", reads: { d: "today", n: 7 } });
  play.goals[0].pot = 30; cash.goals = [{ id: "g1", name: "Bigger drill", price: 260, pot: 1.5 }, { id: "g2", name: "Saw", price: 90, pot: 0.5 }]; cash.active = "g2";
  Object.assign(play.bot, { name: "Old", risk: 2, limit: 50, on: true }); Object.assign(cash.bot, { name: "New", risk: 0.5, limit: 10, on: false });
  cash.team.size = 2; cash.at = 99; play.at = 5;
  const to = Desk.shared(play, cash);
  assert.deepEqual(to.goals.map((g) => [g.id, g.name, g.price, g.pot]), [["g1", "Bigger drill", 260, 30], ["g2", "Saw", 90, 0]]);
  assert.deepEqual([to.active, to.look, to.how, to.at, to.reads], ["g2", "light", "ticket", 99, { d: "today", n: 7 }]);
  assert.deepEqual([to.cash, to.bot.name, to.bot.risk, to.bot.limit, to.bot.on, to.team.size], [80, "New", 2, 50, true, 4]);
  assert.deepEqual([play.look, play.goals[0].name, play.bot.name], ["dark", "Drill", "Old"]); // a new one, the old one is left as it was
});

test("the account that isn't on the screen is kept without what both share, so nothing is stored twice", () => {
  const st = account({ cash: 12, look: { main: "#111111" }, how: "slide", hot: { at: 1 }, past: [{ id: 1 }], reads: { d: "x", n: 1 }, rm: { on: true }, led: { base: 12 } });
  st.goals = [{ id: "g1", name: "Drill", price: 200, pot: 1.5, photo: "data:image/jpeg;base64,AAAA" }]; st.bot.risk = 0.5;
  const kept = Desk.pack(st);
  assert.deepEqual(kept.goals, [{ id: "g1", pot: 1.5 }]);
  for (const k of ["look", "hot", "over", "cmp", "how", "follow", "brief", "past", "reads", "rm"]) assert.ok(!(k in kept), k);
  assert.deepEqual([kept.cash, kept.led.base, kept.bot.risk, kept.team.size], [12, 12, 0.5, 4]);
  assert.equal(st.goals[0].photo.length > 5 && !!st.look, true); // the one it was made from is left as it was
  // Put back with the other account, it's whole again.
  const back = Desk.shared(kept, account({ look: { main: "#222222" }, goals: [{ id: "g1", name: "Bigger drill", price: 260, pot: 9, photo: "data:x" }] }));
  assert.deepEqual([back.goals[0], back.look.main, back.cash], [{ id: "g1", name: "Bigger drill", price: 260, pot: 1.5, photo: "data:x" }, "#222222", 12]);
});

test("a trade picked up from Vembit without its notes says so, instead of making reasons up", () => {
  const t = { id: "x", symbol: "GALAUSD", side: -1, entry: 10, sl: 12, tp: 9.4, sl0: 12, stake: 1, lev: 2, live: true, tr: 0, pc: 1, of: 3, risk: 0.4, r: { v: 7, rule: "j2", lost: 1 } };
  const r = D.reasons({ r: t.r, raw: t, all: [t], on: [t], sym: t.symbol, side: -1, entry: 10, sl: 12, tp: 9.4, stake: 1, lev: 2, who: "Mercer" });
  assert.match(r.why, /notes/i);
  assert.ok(!/NaN|undefined|Infinity/.test(JSON.stringify(r)));
  assert.match(D.line(t), /notes/i);
});

test("orders that never went in come back out of the account, and the file says how many did", () => {
  const st = account({ cash: 100 }), r = D.enter(st, jump(), ctx()), [one, two, three] = r.trades;
  assert.deepEqual(Desk.scrap(st, [two, three], "That market is closed right now."), { in: 1, of: 3 });
  assert.deepEqual([st.bot.open.map((t) => t.id), r.c.left, r.c.state], [[one.id], 1, "live"]); near(st.tied, one.stake);
  assert.match(r.c.steps[r.c.steps.length - 1].t, /Only 1 of 3 pieces went in\. That market is closed right now\./);
});

test("a file with nothing in it is closed as turned away, and one whose only piece is done keeps its result", () => {
  const a = account({ cash: 100 }), r = D.enter(a, jump(), ctx()); assert.deepEqual(Desk.scrap(a, r.trades, "No."), { in: 0, of: 3 });
  assert.deepEqual([a.bot.open.length, r.c.state, a.tied], [0, "refused", 0]);
  const b = account({ cash: 100 }), q = D.enter(b, jump(), ctx()); Desk.leave(b, q.trades[0], 9.8, "target", NOW + 1000); Desk.scrap(b, q.trades.slice(1), "");
  assert.deepEqual([b.bot.open.length, q.c.left, q.c.state], [0, 0, "won"]);
  const c = account({ cash: 100 }), t = G.place(c, G.plan({ side: 1, entry: 100, stake: 5, lev: 10, stop: 0.02, target: 0.04 }, []), { symbol: "BTCUSD", tf: "5m", goal: "g1", waits: false, market: 100 }, NOW);
  assert.deepEqual(Desk.scrap(c, [t], "No."), { in: 0, of: 1 }); assert.deepEqual([c.open.length, c.cash], [0, 100]);
});
