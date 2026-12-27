// Real money: every order, answer, lost answer and closing that can go right or wrong, against a stand-in Vembit.
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../team.js");
const G = require("../core.js");
const Desk = require("../desk.js");
const Real = require("../real.js");
const Vembit = require("./vembit.js");

const Q = T.Q, Q0 = 2000000, START = Q0 * Q + 5000, MIN = 60000, near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const f = { px: (x) => x.toFixed(4), pc: (x) => (x * 100).toFixed(1) + "%", brief: (x) => (x < 0 ? "-$" : "$") + Math.abs(x).toFixed(2), num: (x, d) => x.toFixed(d), name: (s) => s.replace(/USD$/, "") };
const D = Desk.make(f), copy = (x) => JSON.parse(JSON.stringify(x));
const blank = (o) => Object.assign(G.blank(), { cash: 0, goals: [{ id: "g1", name: "Drill", price: 200, pot: 0 }], active: "g1", bot: Object.assign(G.hatch("Firm"), { cash: 0, put: 0, risk: 0.5, limit: 10 }), team: Desk.fresh(4, Q0 - 1), peak: 0, day: null, tied: 0 }, o);

// An account, a Vembit to trade on, and a clock moved by hand. Every call takes 0.6 of a second there and back unless w.slow says otherwise.
function world(o = {}) {
  const w = { now: START, prices: Object.assign({ BTCUSD: 100, GALAUSD: 10, SOLUSD: 50 }, o.prices), timers: [], said: [], outs: [], put: [], lost: [], saves: 0, slow: 600, book: o.book || blank(), rm: Object.assign({ use: 50, base: 0, lev: 10 }, o.rm) };
  const V = (w.V = Vembit.make({ now: () => w.now, price: (s) => w.prices[s], cash: o.cash === undefined ? 100 : o.cash, bots: o.bots, fees: o.fees, gap: o.gap }));
  const wait = (ms) => new Promise((go) => w.timers.push([w.now + ms, go]));
  w.io = {
    now: () => w.now, book: () => w.book, rm: () => w.rm, price: (s) => (w.prices[s] ? { p: w.prices[s], at: w.stale || w.now } : null), name: f.name,
    call: async (tool, input) => { const s = (w.slowFor || {})[tool] || w.slow; await wait(s / 2); let r, bad; try { r = V.call(tool, input); } catch (e) { bad = e; } await wait(s / 2); if (bad) throw bad; return r; },
    save: () => { w.saves++; w.kept = copy(w.book); }, change: () => {}, say: (text, bad) => w.said.push(text), put: (x) => { w.put.push(x); Desk.move(w.book, x); }, gone: (x) => w.lost.push(x),
    out: (t, price, why, at, net) => { const d = w.book.bot.open.includes(t) ? Desk.leave(w.book, t, price, why, at, net) : G.settle(w.book, t, price, why, at, net); if (d) w.outs.push(d); return d; },
    bank: () => w.book.cash, floor: () => w.floor || 0, least: () => w.least || 1, learn: (s, x) => { w.least = x; },
  };
  const settle = async () => { for (let i = 0; i < 25; i++) await null; };
  w.R = Real.make(w.io);
  w.run = async (ms, step = 100) => { const end = w.now + ms; await settle(); while (w.now < end) { w.now = Math.min(end, w.now + step); V.tick(); const due = w.timers.filter((x) => x[0] <= w.now); w.timers = w.timers.filter((x) => x[0] > w.now); for (const x of due) { x[1](); await settle(); } w.R.tick(); await settle(); } };
  w.did = (tool) => V.calls.filter((c) => c.tool === tool);
  w.all = () => w.book.open.concat(w.book.bot.open);
  // Your own order, the way the ticket places it.
  w.own = (x = {}) => { const p = w.prices[x.symbol || "BTCUSD"], z = Object.assign({ symbol: "BTCUSD", side: 1, entry: p, stake: 5, lev: 10, stop: 0.02, target: 0.04 }, x), t = G.place(w.book, G.plan(z, []), { symbol: z.symbol, tf: "5m", goal: "g1", waits: false, market: p }, w.now); if (typeof t === "string") throw new Error(t); w.R.send([t], x.till ? { till: w.now + x.till } : {}); return t; };
  // The team's, the way the desk does.
  w.jump = (x = {}) => { const d = Object.assign({ sym: "GALAUSD", rule: "j2", side: -1, price: w.prices.GALAUSD, at: w.now, live: true, stop: 0.18, tgs: [0.0198, 0.0396, 0.06], b0: Q0, till: (Q0 + 32) * Q, w: 8, size: { stake: 1.2, lev: 3, parts: 3, half: false, risk: 0.648 }, move: 0.06, mz: 0.4, usd: 3e6, usual: 0.0075 }, x), r = D.enter(w.book, d, { by: "Finch", whales: { any: false }, event: "", bank: 100, floor: 0 }); if (r.trades) w.R.send(r.trades, { till: d.at + 9e4 }); return r; };
  w.ride = (x = {}) => { const d = Object.assign({ sym: "SOLUSD", rule: "b4", side: 1, price: w.prices.SOLUSD, at: w.now, live: true, stop: 0.03, tgs: [0.18], b0: Q0, till: (Q0 + 960) * Q, w: 2.4, size: { stake: 2, lev: 3, parts: 1, half: false, risk: 0.18 }, lvl: 49.9, atr: 0.01, vol: 2.4 }, x), r = D.enter(w.book, d, { by: "Finch", whales: { any: false }, event: "", bank: 100, floor: 0 }); if (r.trades) w.R.send(r.trades, { till: d.at + 9e4 }); return r; };
  w.ready = async () => { w.R.start(); await w.run(3000); w.said = []; return w; };
  return w;
}
const ready = (o) => world(o).ready();

// ---------------------------------------------------------------- getting in
test("your order goes out once, with its size, leverage, stop, target and an id, and takes the price Vembit gave it", async () => {
  const w = await ready(), t = w.own({ stake: 5, lev: 10 });
  assert.equal(t.v, "sending");
  assert.ok(w.saves > 0 && w.kept.open[0].oid === t.oid, "it's written down before it goes");
  await w.run(5000);
  const c = w.did("open_position");
  assert.equal(c.length, 1);
  assert.deepEqual([c[0].input.symbol, c[0].input.side, c[0].input.margin, c[0].input.leverage], ["BTCUSD", "long", 5, 10]);
  near(c[0].input.sl, 98); near(c[0].input.tp, 104); assert.match(c[0].input.clientOrderId, /^haul-me-[a-z0-9-]+$/);
  assert.deepEqual([w.book.open.length, w.book.open[0].v, w.book.open[0].pid, w.V.open.length], [1, "open", w.V.open[0].id, 1]);
  near(w.book.open[0].entry, 100.02); near(w.book.open[0].cost, 0.0002);
});

test("what goes in is whole cents, rounded down, because that's what Vembit keeps", async () => {
  const w = await ready(), t = w.own({ stake: 7.6789 });
  assert.equal(t.stake, 7.67);
  await w.run(3000); assert.equal(w.did("open_position")[0].input.margin, 7.67); near(w.book.cash, 100, 0.02);
  const j = w.jump({ size: { stake: 1.239, lev: 3, parts: 3, half: false, risk: 0.6 } }).trades; assert.deepEqual(j.map((x) => x.stake), [1.23, 1.23, 1.23]);
  near(w.book.tied, 3.69); await w.run(9000); assert.deepEqual(w.did("open_position").slice(1).map((c) => c.input.margin), [1.23, 1.23, 1.23]);
});

test("it says when a trade is in, once for each order, and not for one that's only being closed again", async () => {
  const w = world(), got = []; w.io.opened = (t) => got.push([t.symbol, t.pid, t.v]); await w.ready();
  w.own(); assert.deepEqual(got, []); await w.run(40000); assert.deepEqual(got, [["BTCUSD", "p1", "open"]]);
  w.V.fail.open_position = { when: "after", times: 1 }; w.own({ symbol: "SOLUSD" }); await w.run(40000); assert.deepEqual(got.slice(1), [["SOLUSD", "p2", "open"]]); // found by its id
  const t = w.own({ symbol: "GALAUSD" }); await w.run(200); w.R.close(t, "you"); await w.run(6000); assert.equal(got.length, 2);
});

test("a sell goes out as a short", async () => {
  const w = await ready(); w.own({ side: -1 }); await w.run(3000);
  const c = w.did("open_position")[0].input;
  assert.equal(c.side, "short"); near(c.sl, 102); near(c.tp, 96);
});

test("an order Vembit refuses leaves nothing behind, and says why in plain words", async () => {
  const w = await ready();
  for (const [code, say] of [["insufficient_funds", /enough free money/i], ["market_closed", /closed right now/i], ["price_unavailable", /no price/i], ["forbidden_scope", /only read/i], ["api_trading_halted", /paused/i], ["rate_limited", /too many/i]]) {
    w.R.again(); w.said = []; w.V.fail.open_position = { when: "before", tool: code, times: 1 };
    w.own(); await w.run(4000);
    assert.deepEqual([w.book.open.length, w.V.open.length], [0, 0], code);
    assert.equal(w.said.length, 1, code); assert.match(w.said[0], say); assert.ok(!/undefined|_/.test(w.said[0]), w.said[0]);
  }
});

test("if you don't allow the order when Claude asks, nothing goes in and it says how to allow it", async () => {
  const w = await ready(); w.V.fail.open_position = { when: "before", code: "approval_required", times: 1 }; w.own(); await w.run(4000);
  assert.deepEqual([w.book.open.length, w.V.open.length], [0, 0]);
  assert.match(w.said[0], /allow/i);
});

test("when the answer is lost on the way back, the trade is found by its id, and the order is never sent twice", async () => {
  const w = await ready(); w.V.fail.open_position = { when: "after", times: 1 }; w.own();
  await w.run(800); assert.equal(w.book.open[0].v, "checking");
  await w.run(8000);
  assert.deepEqual([w.did("open_position").length, w.V.open.length, w.book.open.length, w.book.open[0].v, w.book.open[0].pid], [1, 1, 1, "open", "p1"]);
  assert.deepEqual(w.said.filter((s) => /never went in|refused/i.test(s)), []);
});

test("when nothing says whether an order went in, it only gives up once it's sure, and says so", async () => {
  const w = await ready(); w.V.fail.open_position = { when: "before", code: "server_unavailable", times: 1 }; w.own();
  await w.run(100 * 1000); assert.equal(w.book.open[0].v, "checking", "it could still be on its way");
  await w.run(120 * 1000);
  assert.deepEqual([w.book.open.length, w.did("open_position").length], [0, 1]);
  assert.match(w.said.join(" "), /never went in/i);
});

test("an order that turns up late, after its answer was lost, is still picked up", async () => {
  const w = await ready(); w.V.fail.open_position = { when: "later", ms: 70000, times: 1 }; w.own(); await w.run(140 * 1000);
  assert.deepEqual([w.book.open.length, w.book.open[0].v, w.V.open.length], [1, "open", 1]);
});

test("an answer nobody expected is checked, not taken as a no", async () => {
  const w = await ready(); w.V.fail.open_position = { when: "after", code: "some_new_code", times: 1 }; w.own(); await w.run(9000);
  assert.deepEqual([w.book.open.length, w.book.open[0].v], [1, "open"]);
  w.V.fail.open_position = { when: "before", tool: "internal", times: 1 }; const t = w.own({ symbol: "SOLUSD" }); await w.run(3000);
  assert.equal(w.book.open.find((x) => x.id === t.id).v, "checking");
});

test("without the id in Vembit's list, an order whose answer was lost is still found by what it was", async () => {
  const w = await ready(); w.V.echo = false; w.V.fail.open_position = { when: "after", times: 1 }; w.own(); await w.run(9000);
  assert.deepEqual([w.book.open.length, w.book.open[0].v, w.book.open[0].pid], [1, "open", "p1"]);
});

test("a jump goes in as three orders, one after the other, each with its own target and the same stop", async () => {
  const w = await ready(), r = w.jump(); assert.equal(r.trades.length, 3); await w.run(1000);
  assert.equal(w.did("open_position").length, 2, "one at a time"); await w.run(4000);
  const c = w.did("open_position").map((x) => x.input);
  assert.deepEqual(c.map((x) => [x.side, x.margin, x.leverage]), [["short", 1.2, 3], ["short", 1.2, 3], ["short", 1.2, 3]]);
  c.forEach((x, i) => { near(x.tp, 10 * (1 - [0.0198, 0.0396, 0.06][i])); near(x.sl, 11.8); assert.equal(x.clientOrderId, `haul-j2-GALAUSD-${Q0}-${i + 1}-3`); });
  assert.deepEqual(w.book.bot.open.map((t) => t.v), ["open", "open", "open"]);
});

test("if one piece is refused the rest aren't sent, and the file says how much went in", async () => {
  const w = await ready(), r = w.jump(); await w.run(700); w.V.fail.open_position = { when: "before", tool: "insufficient_funds" }; await w.run(6000);
  assert.deepEqual([w.did("open_position").length, w.book.bot.open.length, w.V.open.length], [2, 1, 1]);
  assert.equal(w.said.length, 1); assert.match(w.said[0], /1 of 3/);
  assert.deepEqual([r.c.left, r.c.state], [1, "live"]);
  assert.match(r.c.steps[r.c.steps.length - 1].t, /1 of 3/);
});

test("if none of it goes in, the file is closed as refused", async () => {
  const w = await ready(); w.V.fail.open_position = { when: "before", tool: "market_closed" }; const r = w.jump(); await w.run(5000);
  assert.deepEqual([w.book.bot.open.length, r.c.state, w.book.bot.n, w.book.tied], [0, "refused", 0, 0]);
});

test("the team doesn't go in late: pieces still waiting after a minute and a half are left out", async () => {
  const w = await ready(); w.slowFor = { open_position: 100000 }; w.jump(); await w.run(220 * 1000);
  assert.deepEqual([w.did("open_position").length, w.book.bot.open.length], [1, 1]); assert.match(w.said[0], /^Only 1 of 3 pieces of GALA went in\. The rest waited too long to be sent\.$/);
});

test("your own order that waits too long behind another is left out, and it says so", async () => {
  const w = await ready(); w.slowFor = { open_position: 60000 }; w.own(); await w.run(300); w.own({ symbol: "SOLUSD", till: 30000 }); await w.run(130 * 1000);
  assert.deepEqual([w.did("open_position").length, w.book.open.map((t) => t.symbol)], [1, ["BTCUSD"]]); assert.deepEqual(w.said, ["Your SOL trade didn't go in. It waited too long to be sent."]);
});

test("your own order doesn't wait behind one of the team's", async () => {
  const w = await ready(); w.slowFor = { open_position: 60000 }; w.ride(); await w.run(300); w.own(); await w.run(40000);
  assert.equal(w.did("open_position").length, 2);
});

test("an order that breaks your own limits never goes out, whatever asked for it", async () => {
  const w = await ready({ rm: { use: 5, lev: 10 } });
  w.own({ lev: 11 }); await w.run(2000); w.own({ stake: 5, lev: 10 }); await w.run(2000);
  assert.deepEqual(w.did("open_position").map((c) => c.input.leverage), [10]); assert.match(w.said[0], /over your limit/i);
  w.jump({ size: { stake: 2.5, lev: 3, parts: 3, half: false, risk: 1 } }); await w.run(5000); // three of these is more than the team has
  assert.equal(w.did("open_position").length, 1); assert.equal(w.book.bot.open.length, 0);
  w.jump({ b0: Q0 + 1, size: { stake: 1.2, lev: 12, parts: 3, half: false, risk: 1 } }); await w.run(5000); assert.equal(w.did("open_position").length, 1);
  w.rm.lev = 0; w.own({ symbol: "SOLUSD", lev: 50, stop: 0.01 }); await w.run(3000); assert.equal(w.did("open_position").length, 2, "no limit set means no limit");
});

test("an order under Vembit's smallest trade never goes out, and it says what the smallest is", async () => {
  const w = await ready(); w.V.min = w.least = 2; w.own({ stake: 1 }); await w.run(3000);
  assert.equal(w.did("open_position").length, 0); assert.equal(w.book.open.length, 0); assert.match(w.said[0], /smallest trade is \$2\./);
  w.own({ stake: 2 }); await w.run(3000); assert.equal(w.V.open.length, 1);
});

test("if Vembit's smallest trade goes up while Haul is open, the first order it turns down is the last one that small", async () => {
  const w = await ready(); w.V.min = 2.5; w.own({ stake: 1 }); await w.run(3000);
  assert.deepEqual([w.did("open_position").length, w.book.open.length, w.least], [1, 0, 2.5]); assert.match(w.said[0], /Minimum margin is \$2\.50\./);
  w.said = []; w.own({ stake: 2 }); await w.run(3000); assert.equal(w.did("open_position").length, 1); assert.match(w.said[0], /smallest trade is \$2\.50\./);
});

test("being told an order is too small doesn't count toward the ten-minute wait", async () => {
  const w = await ready(); w.V.min = 2; w.io.learn = () => {}; // it never finds out
  for (let i = 0; i < 4; i++) { w.own({ stake: 1 }); await w.run(3000); }
  assert.equal(w.did("open_position").length, 4); assert.equal(w.R.block(), "");
});

test("sending an order again after its trade has closed doesn't count it twice", async () => {
  const w = await ready(), one = w.jump({ size: { stake: 1.2, lev: 3, parts: 1, half: false, risk: 0.2 }, tgs: [0.02] }); await w.run(3000); w.prices.GALAUSD = 9.7; await w.run(35000);
  assert.deepEqual([w.outs.length, one.trades.length], [1, 1]); const cash = w.book.cash; w.prices.GALAUSD = 10; w.now = START + 60000;
  w.jump({ size: { stake: 1.2, lev: 3, parts: 1, half: false, risk: 0.2 }, tgs: [0.02] }); await w.run(40000);
  assert.deepEqual([w.outs.length, w.book.bot.open.length, w.V.open.length, w.book.bot.n], [1, 0, 0, 1]); near(w.book.cash, cash);
});

// ---------------------------------------------------------------- when nothing new may go in
test("nothing new goes in until the account has been read", async () => {
  const w = world(); assert.match(w.R.block(), /reading your Vembit account/i); w.R.start(); await w.run(3000); assert.equal(w.R.block(), "");
});

test("nothing new goes in while an order is still being checked", async () => {
  const w = await ready(); w.V.fail.open_position = { when: "before", code: "server_unavailable", times: 1 }; w.own(); await w.run(5000);
  assert.match(w.R.block(), /still checking/i);
});

test("nothing new goes in when Vembit has stopped answering, and it carries on by itself when it's back", async () => {
  const w = await ready(); w.V.fail.get_account = { when: "before", code: "server_unavailable" }; await w.run(100 * 1000);
  assert.match(w.R.block(), /hasn't answered/i); delete w.V.fail.get_account; await w.run(35000); assert.equal(w.R.block(), "");
});

test("nothing new goes in while Vembit has paused trading, but closing still works", async () => {
  const w = await ready(); w.own(); await w.run(3000); w.V.apiHalted = true; await w.run(32000);
  assert.match(w.R.block(), /paused/i); w.R.close(w.book.open[0], "you"); await w.run(3000); assert.equal(w.V.open.length, 0);
});

test("nothing new goes in once today's limit has been reached", async () => {
  const w = await ready(); w.floor = 101; assert.match(w.R.block(), /limit/i); w.floor = 99; assert.equal(w.R.block(), "");
});

test("after three refusals in a row new orders wait ten minutes, or until you say go again", async () => {
  const w = await ready(); w.V.fail.open_position = { when: "before", tool: "insufficient_funds" };
  for (let i = 0; i < 3; i++) { assert.equal(w.R.block(), ""); w.own(); await w.run(3000); }
  assert.match(w.R.block(), /three orders/i); w.R.again(); assert.equal(w.R.block(), "");
  for (let i = 0; i < 3; i++) { w.own(); await w.run(3000); }
  assert.match(w.R.block(), /three orders/i); await w.run(10 * MIN); assert.equal(w.R.block(), "");
});

// ---------------------------------------------------------------- reading it back
test("the bank is what Vembit says it is, and what's free is what's really free", async () => {
  const w = await ready({ cash: 80 }); near(w.book.cash, 80); assert.equal(w.R.free(), 80);
  w.V.site({ symbol: "SOLUSD", side: "long", margin: 30, leverage: 2 }); w.own({ stake: 5 }); near(w.R.free(), 75); await w.run(32000);
  near(w.book.cash, 80); near(w.R.free(), 45, 0.05); // less what closing them now would cost
});

test("a trade Vembit closed at its target is found in its history and booked at what it really made", async () => {
  const w = await ready(); w.own({ stake: 5, lev: 10 }); await w.run(3000); w.prices.BTCUSD = 104.2; await w.run(35000);
  assert.deepEqual([w.book.open.length, w.outs.length, w.outs[0].why], [0, 1, "target"]);
  near(w.outs[0].exit, 104); near(w.outs[0].pnl, 1.99); near(w.book.cash, 101.99); near(w.book.goals[0].pot, 1.99); assert.ok(w.outs[0].end <= w.now && w.outs[0].end > START);
});

// ---------------------------------------------------------------- what Vembit charges: a fee each way on some coins, and a gap between two prices on the rest
const bankOf = (w) => w.book.cash + w.all().reduce((a, t) => a + G.worth(t, w.prices[t.symbol]), 0) + w.R.other();
test("a coin with a fee: an open trade shows its result with both fees off, and the bank never forgets one", async () => {
  const w = await ready({ fees: ["BTCUSD"], rm: { lev: 0 } }); w.own({ stake: 5, lev: 1000, stop: 0.0008, target: 0.01 }); await w.run(35000);
  const t = w.book.open[0]; assert.deepEqual([t.entry, w.V.open[0].fee, w.V.cash], [100, 1, 94], "$1 of the $5,000 went the moment it opened");
  near(G.worth(t, 100), -2); near(bankOf(w), 98);
  w.prices.BTCUSD = 100.1; await w.run(3 * MIN); near(G.worth(w.book.open[0], 100.1), 3); near(bankOf(w), 103);
  assert.deepEqual([w.put, w.lost], [[], []], "a fee isn't money you took out");
  w.R.close(w.book.open[0], "you"); await w.run(3 * MIN);
  near(w.outs[0].pnl, 3); near(w.book.cash, 103); assert.equal(w.V.cash, 103); assert.deepEqual([w.put, w.lost], [[], []]);
});

test("closing one of two trades that had fees leaves the bank right straight away", async () => {
  const w = await ready({ fees: ["BTCUSD", "SOLUSD"], rm: { lev: 0 } }); w.own({ stake: 5, lev: 500, stop: 0.0015 }); w.own({ symbol: "SOLUSD", stake: 4, lev: 500, stop: 0.0015 }); await w.run(35000);
  near(bankOf(w), 100 - 1 - 0.8); w.R.close(w.book.open[0], "you"); await w.run(700); assert.equal(w.book.open.length, 1); near(w.book.cash, 99); near(bankOf(w), 98.2); await w.run(35000); near(bankOf(w), 98.2);
});

test("a coin with a wide gap: an open trade shows what it would really come out at", async () => {
  const w = await ready({ gap: { GALAUSD: 0.0011 }, rm: { lev: 0 } }); w.own({ symbol: "GALAUSD", stake: 5, lev: 200, stop: 0.004, target: 0.02 }); await w.run(35000);
  const t = w.book.open[0]; near(t.entry, 10.011); near(t.cost, 0.0011, 2e-6); near(G.worth(t, 10), -2.2, 0.005); near(bankOf(w), w.V.tools.get_account().equity, 0.006);
  w.R.close(t, "you"); await w.run(5000); near(w.outs[0].pnl, -2.2, 0.006);
});

test("a fee too small to be a cent isn't charged, so it isn't shown", async () => {
  const w = await ready({ fees: ["BTCUSD"] }); w.own({ stake: 2, lev: 10 }); await w.run(5000); assert.equal(w.V.open[0].fee, 0); assert.equal(w.book.open[0].cost, 0);
});

test("a trade opened outside Haul counts with its fees off too, and they're not money that went missing", async () => {
  const w = await ready({ fees: ["BTCUSD"] }); w.V.site({ symbol: "BTCUSD", side: "long", margin: 5, leverage: 1000 }); await w.run(3 * MIN);
  near(w.R.other(), -2); near(bankOf(w), 98); assert.deepEqual([w.put, w.lost], [[], []]);
  w.V.shutAt(w.V.open[0].id); await w.run(3 * MIN); near(w.book.cash, 98); assert.deepEqual([w.put, w.lost], [[], []]);
});

test("the gap a coin has is remembered from any trade on it, open or finished, and forgotten once it has a fee instead", async () => {
  const w = await ready({ gap: { GALAUSD: 0.0011 } }); assert.equal(w.R.gap("GALAUSD"), 0);
  const p = w.V.site({ symbol: "GALAUSD", side: "long", margin: 2, leverage: 50 }); w.V.shutAt(p.id); await w.run(35000); near(w.R.gap("GALAUSD"), 0.011); near(w.rm.gaps.GALAUSD, 0.011); assert.ok(w.saves > 0);
  w.V.site({ symbol: "SOLUSD", side: "long", margin: 2, leverage: 5 }); await w.run(32000); near(w.R.gap("SOLUSD"), 0.01);
  Object.assign(w.V.open[0], { halfSpread: 0, lockedFeeRate: 0.0002 }); await w.run(32000); assert.equal(w.R.gap("SOLUSD"), 0);
});

test("a stop is a stop, and at the wipe-out price it's a wipe-out", async () => {
  const w = await ready(); w.own({ stake: 5, lev: 10, stop: 0.02 }); w.own({ symbol: "SOLUSD", stake: 5, lev: 10, stop: 0.5 }); await w.run(4000); w.prices.BTCUSD = 97.9; w.prices.SOLUSD = 45; await w.run(35000);
  assert.deepEqual(w.outs.map((d) => [d.symbol, d.why]).sort(), [["BTCUSD", "stop"], ["SOLUSD", "wiped"]]);
});

test("when the account runs out, everything open is booked as Vembit closed it", async () => {
  const w = await ready({ cash: 10 }); w.own({ stake: 4, lev: 10, stop: 0.08 }); await w.run(3000); w.V.site({ symbol: "SOLUSD", side: "long", margin: 5, leverage: 100 }); await w.run(1000); w.prices.SOLUSD = 48.9; await w.run(40000);
  assert.deepEqual([w.outs.length, w.outs[0].why, w.book.cash], [1, "wiped", 0]);
  await w.run(3 * MIN); assert.deepEqual([w.put, w.lost, w.book.cash], [[], [], 0], "what Vembit covered isn't money you put in");
  w.V.deposit(25); await w.run(100000); assert.deepEqual([w.put, w.book.cash], [[25], 25], "but what you put in after that is");
});

test("a trade that was opened somewhere else is shown as that, and never counted as yours", async () => {
  const w = await ready(); w.V.site({ symbol: "SOLUSD", side: "short", margin: 2, leverage: 84, bot: { id: "b1", name: "Some bot" } }); await w.run(32000);
  const o = w.R.view().outside; assert.equal(o.length, 1);
  assert.deepEqual([o[0].symbol, o[0].side, o[0].margin, o[0].leverage, o[0].bot.name, w.book.open.length, w.book.bot.open.length], ["SOLUSD", "short", 2, 84, "Some bot", 0, 0]);
});

test("a trade of Haul's that the account has lost its record of is picked up again, with its time limit", async () => {
  const w = await ready(); w.jump(); w.own(); await w.run(5000); w.book = Object.assign(blank(), { cash: 100, led: w.book.led }); w.R = Real.make(w.io); await w.ready();
  assert.deepEqual([w.book.bot.open.length, w.book.open.length, w.did("open_position").length], [3, 1, 4]);
  const t = w.book.bot.open.find((x) => x.pc === 2);
  assert.deepEqual([t.symbol, t.side, t.stake, t.lev, t.tr, t.of, t.till, t.b0, t.r.v, t.r.rule, t.r.lost, t.v], ["GALAUSD", -1, 1.2, 3, 0, 3, (Q0 + 32) * Q, Q0, 7, "j2", 1, "open"]);
  assert.equal(new Set(w.book.bot.open.map((x) => x.cs)).size, 1, "all one idea"); near(t.sl, 11.8);
});

test("another copy of the account arriving halfway through an order doesn't lose the trade or its reasons", async () => {
  const w = await ready(), was = copy(w.book); w.jump(); await w.run(400); w.book = was; await w.run(6000);
  assert.equal(w.book.bot.open.length, w.V.open.length); assert.ok(w.book.bot.open.length >= 1);
  assert.ok(w.book.bot.open.every((t) => !t.r.lost && t.r.move === 0.06));
});

test("an answer from before a trade went in can't make it look closed", async () => {
  const w = await ready(); w.slowFor = { list_positions: 4000, get_account: 4000 }; w.R.sync(); await w.run(2500); w.slowFor.open_position = 200; w.own(); await w.run(2000);
  assert.deepEqual([w.book.open.length, w.outs.length], [1, 0]); await w.run(40000); assert.deepEqual([w.book.open.length, w.outs.length], [1, 0]);
});

test("an answer from before a trade was closed can't bring it back", async () => {
  const w = await ready(); w.own(); await w.run(3000); w.slowFor = { list_positions: 6000, get_account: 600 }; w.R.sync(); await w.run(3200); w.R.close(w.book.open[0], "you"); await w.run(8000);
  assert.deepEqual([w.book.open.length, w.outs.length, w.V.open.length], [0, 1, 0]);
});

test("when the history is slow it waits for it, and after five minutes it uses the last price and says so", async () => {
  const w = await ready(); w.own({ stake: 5, lev: 10 }); await w.run(3000); w.V.slowBooks = 60000; w.prices.BTCUSD = 104.2; await w.run(35000);
  assert.deepEqual([w.book.open.length, w.outs.length], [1, 0]); await w.run(60000); assert.deepEqual([w.outs.length, w.outs[0].why], [1, "target"]); near(w.outs[0].pnl, 1.99);
  w.V.slowBooks = 864e5; w.said = []; w.own({ stake: 5, lev: 10 }); await w.run(3000); w.prices.BTCUSD = 109; await w.run(7 * MIN);
  assert.deepEqual([w.book.open.length, w.outs.length], [0, 2]); assert.match(w.said.join(" "), /hasn't listed/i);
});

test("part of a trade taken off on Vembit's own site changes its size, and counts in its result", async () => {
  const w = await ready(); w.own({ stake: 4, lev: 10 }); await w.run(3000); w.prices.BTCUSD = 102; w.V.part("p1", 0.5); await w.run(32000);
  near(w.book.open[0].stake, 2); w.prices.BTCUSD = 104.1; await w.run(35000);
  near(w.outs[0].pnl, 0.39 + 0.8, 0.011); assert.equal(w.outs.length, 1);
});

test("a part taken off long before the rest still counts, with a lot of other trades in between", async () => {
  const w = await ready(); w.own({ stake: 4, lev: 10 }); await w.run(3000); w.prices.BTCUSD = 102; w.V.part("p1", 0.5); await w.run(32000);
  for (let i = 0; i < 230; i++) { const p = w.V.site({ symbol: "SOLUSD", side: "long", margin: 1, leverage: 1 }); w.V.shutAt(p.id); if (i % 40 === 0) await w.run(32000); }
  w.prices.BTCUSD = 104.1; await w.run(35000); assert.equal(w.outs.length, 1); near(w.outs[0].pnl, 0.39 + 0.8, 0.011); assert.deepEqual([w.put, w.lost], [[], []]);
});

// ---------------------------------------------------------------- money in and out
test("money you put in isn't a win", async () => {
  const w = await ready({ cash: 20 }); w.V.deposit(50); await w.run(32000); assert.deepEqual(w.put, []); near(w.book.cash, 20); // not until it's sure what it is
  await w.run(65000); assert.deepEqual(w.put, [50]); near(w.book.cash, 70); await w.run(90000); assert.deepEqual(w.put, [50]); near(w.book.cash, 70);
});

test("a win the history hasn't listed yet isn't taken for money you put in", async () => {
  const w = await ready(); w.V.slowBooks = 20000; w.own({ stake: 20, lev: 10 }); await w.run(29000); w.prices.BTCUSD = 104.2; await w.run(3 * MIN);
  assert.deepEqual([w.put, w.outs.length], [[], 1]);
});

test("money that leaves is pointed out, and counts against today until you say it was you", async () => {
  const w = await ready(); w.V.deposit(-30); await w.run(32000); near(w.book.cash, 70); await w.run(65000);
  assert.deepEqual([w.put, w.lost], [[], [-30]]); near(w.book.cash, 70);
});

test("a trade made outside Haul moves the bank, and isn't taken for money in or out", async () => {
  const w = await ready(); const p = w.V.site({ symbol: "SOLUSD", side: "long", margin: 10, leverage: 20 }); await w.run(32000); w.prices.SOLUSD = 51; await w.run(1000); w.V.shutAt(p.id); await w.run(100000);
  assert.deepEqual([w.put, w.lost, w.outs.length], [[], [], 0]); near(w.book.cash, w.V.cash);
});

test("the first look at an account takes it as it stands", async () => {
  const w = world({ cash: 40 }); const p = w.V.site({ symbol: "SOLUSD", side: "long", margin: 10, leverage: 20 }); w.prices.SOLUSD = 52; w.V.shutAt(p.id); await w.ready(); await w.run(70000);
  assert.deepEqual([w.put, w.lost], [[], []]); near(w.book.cash, w.V.cash);
});

// ---------------------------------------------------------------- getting out
test("cashing out closes that one trade, once, and books what Vembit says it made", async () => {
  const w = await ready(); w.own({ stake: 5, lev: 10 }); w.own({ symbol: "SOLUSD" }); await w.run(4000); w.prices.BTCUSD = 101; const t = w.book.open[0];
  w.R.close(t, "you"); w.R.close(t, "you"); assert.equal(t.v, "closing"); await w.run(4000);
  assert.deepEqual(w.did("close_position").map((c) => c.input), [{ id: "p1" }]); assert.deepEqual([w.book.open.length, w.outs.length, w.outs[0].why, w.V.open.length], [1, 1, "you", 1]);
  near(w.outs[0].pnl, 0.48); near(w.book.cash, 100.48);
});

test("cashing out a trade that had just hit its stop books the stop", async () => {
  const w = await ready(); w.own({ stake: 5, lev: 10 }); await w.run(3000); w.prices.BTCUSD = 97.5; await w.run(200); w.R.close(w.book.open[0], "you"); await w.run(5000);
  assert.deepEqual([w.book.open.length, w.outs.length, w.outs[0].why], [0, 1, "stop"]);
});

test("if closing is refused the trade stays open, says so, and can be tried again", async () => {
  const w = await ready(); w.own(); await w.run(3000); w.V.fail.close_position = { when: "before", tool: "price_unavailable", times: 1 }; w.R.close(w.book.open[0], "you"); await w.run(4000);
  assert.deepEqual([w.book.open.length, w.book.open[0].v, w.outs.length], [1, "open", 0]); assert.match(w.said[0], /still open/i);
  w.R.close(w.book.open[0], "you"); await w.run(4000); assert.equal(w.outs.length, 1);
});

test("if the answer to closing is lost, it looks before it does anything else", async () => {
  const w = await ready(); w.own(); await w.run(3000); w.V.fail.close_position = { when: "after", times: 1 }; w.R.close(w.book.open[0], "you"); await w.run(9000);
  assert.deepEqual([w.did("close_position").length, w.outs.length, w.outs[0].why, w.book.open.length], [1, 1, "you", 0]);
  w.own(); await w.run(3000); w.V.fail.close_position = { when: "before", code: "server_unavailable", times: 1 }; w.R.close(w.book.open[0], "you"); await w.run(20000);
  assert.deepEqual([w.did("close_position").length, w.outs.length, w.V.open.length], [3, 2, 0]);
});

test("an order still waiting its turn is just dropped when you cash it out", async () => {
  const w = await ready(), r = w.jump(); await w.run(200); w.R.close(r.trades[2], "you"); await w.run(6000);
  assert.deepEqual([w.did("open_position").length, w.book.bot.open.length, w.did("close_position").length], [2, 2, 0]);
});

test("cashing out while the order is still on its way closes it as soon as it's in", async () => {
  const w = await ready(), t = w.own(); await w.run(200); w.R.close(t, "you"); await w.run(6000);
  assert.deepEqual([w.did("open_position").length, w.did("close_position").length, w.V.open.length, w.outs.length], [1, 1, 0, 1]);
});

test("a jump's eight hours are up: every piece left is bought back", async () => {
  const w = await ready(), r = w.jump(); await w.run(5000); w.now = r.trades[0].till - 1000; await w.run(9000);
  assert.deepEqual([w.outs.map((d) => d.why), w.V.open.length, w.book.bot.open.length], [["time", "time", "time"], 0, 0]);
});

test("a time limit that can't be kept right away is tried again, not over and over", async () => {
  const w = await ready(), r = w.ride({ till: START + 20000 }); await w.run(5000); w.V.fail.close_position = { when: "before", tool: "price_unavailable", times: 3 }; await w.run(5 * MIN);
  assert.deepEqual([w.outs.length, w.outs[0].why, w.V.open.length], [1, "time", 0]); assert.equal(w.did("close_position").length, 4); assert.equal(r.trades.length, 1);
});

test("close everything is one call that clears the lot, and nothing waiting goes in after it", async () => {
  const w = await ready(); w.own(); await w.run(2000); w.V.site({ symbol: "SOLUSD", side: "long", margin: 3, leverage: 5 }); w.jump(); await w.run(700); w.R.closeAll(); await w.run(9000);
  assert.deepEqual([w.did("close_all_positions").length, w.V.open.length, w.book.open.length, w.book.bot.open.length], [1, 0, 0, 0]);
  assert.ok(w.did("open_position").length <= 3, "the last pieces never went out"); near(w.book.cash, w.V.cash);
});

test("whatever close everything couldn't close stays open and is named", async () => {
  const w = await ready(); w.own(); w.own({ symbol: "SOLUSD" }); await w.run(4000); const was = w.prices.SOLUSD; w.prices.SOLUSD = 0; w.R.closeAll(); await w.run(4000); w.prices.SOLUSD = was;
  assert.deepEqual([w.book.open.length, w.book.open[0].symbol, w.book.open[0].v], [1, "SOLUSD", "open"]); assert.match(w.said.join(" "), /SOL/);
});

test("a win you cash out isn't taken for money you put in, however long the history takes to list it", async () => {
  const w = await ready(); w.V.slowBooks = 20 * MIN; w.own({ stake: 20, lev: 10 }); await w.run(3000); w.prices.BTCUSD = 103; w.R.close(w.book.open[0], "you"); await w.run(5000);
  const won = w.outs[0].pnl; near(won, 5.92, 0.011); near(w.book.cash, 100 + won); await w.run(4 * MIN);
  assert.deepEqual([w.put, w.lost], [[], []]); near(w.book.cash, 100 + won); await w.run(20 * MIN); assert.deepEqual([w.put, w.lost, w.outs.length], [[], [], 1]); near(w.book.cash, 100 + won);
});

test("the bank never jumps about while one trade goes in and another comes out", async () => {
  const w = await ready(); w.own(); await w.run(3000); w.slowFor = { list_positions: 5000 }; w.R.sync(); await w.run(2700); w.own({ symbol: "SOLUSD", stake: 30, lev: 2 }); await w.run(2500);
  w.R.close(w.book.open[0], "you"); for (let i = 0; i < 80; i++) { await w.run(100); near(w.book.cash, 100, 0.05); }
});

// ---------------------------------------------------------------- stops and targets
test("moving a stop sends one change, with where it ended up", async () => {
  const w = await ready(), t = w.own(); await w.run(3000); const z = w.book.open[0]; assert.equal(z.id, t.id);
  z.sl = 98.5; w.R.move(z); z.sl = 98.9; w.R.move(z); await w.run(5000);
  const c = w.did("set_tp_sl"); assert.equal(c.length, 1); near(c[0].input.sl, 98.9); near(w.V.open[0].sl, 98.9); assert.ok(!z.mv);
});

test("a stop moved again while the first change is on its way ends up in the right place", async () => {
  const w = await ready(); w.own(); await w.run(3000); const z = w.book.open[0]; z.sl = 98.5; w.R.move(z); await w.run(300); z.sl = 99.1; w.R.move(z); await w.run(5000); near(w.V.open[0].sl, 99.1); near(w.book.open[0].sl, 99.1);
});

test("if price has already passed where the stop should go, the trade gets out now", async () => {
  const w = await ready(); w.ride(); await w.run(3000); const z = w.book.bot.open[0]; w.prices.SOLUSD = 52; z.sl = 52.5; w.R.move(z); await w.run(5000);
  assert.deepEqual([w.did("set_tp_sl").length, w.outs.length, w.outs[0].why], [0, 1, "stop"]);
});

test("a stop Vembit won't take goes back to where it was, and says so", async () => {
  const w = await ready(); w.own(); await w.run(3000); const z = w.book.open[0]; w.V.fail.set_tp_sl = { when: "before", tool: "invalid_request", message: "Too close", times: 1 }; z.sl = 99.5; w.R.move(z); await w.run(4000);
  near(w.book.open[0].sl, 98); near(w.V.open[0].sl, 98); assert.match(w.said[0], /where they were/i);
});

test("a stop change whose answer was lost is sent again, because it's the same place either way", async () => {
  const w = await ready(); w.own(); await w.run(3000); const z = w.book.open[0]; w.V.fail.set_tp_sl = { when: "after", times: 1 }; z.sl = 99; w.R.move(z); await w.run(15000);
  near(w.V.open[0].sl, 99); near(w.book.open[0].sl, 99); assert.ok(!w.book.open[0].mv);
});

test("a stop moved on Vembit's own site moves here too", async () => {
  const w = await ready(); w.own(); await w.run(3000); w.V.tools.set_tp_sl({ id: "p1", sl: 97, tp: 108 }); await w.run(32000); near(w.book.open[0].sl, 97); near(w.book.open[0].tp, 108);
});

test("if the team's stop has gone missing at Vembit it's put back; if you took your own off, it says there isn't one", async () => {
  const w = await ready(); w.ride(); w.own(); await w.run(4000); for (const p of w.V.open) w.V.tools.set_tp_sl({ id: p.id, sl: null }); await w.run(40000);
  near(w.V.open.find((p) => p.symbol === "SOLUSD").sl, 48.5); assert.equal(w.V.open.find((p) => p.symbol === "BTCUSD").sl, undefined); assert.equal(w.book.open[0].bare, true);
  w.book.open[0].sl = 98.2; w.R.move(w.book.open[0]); await w.run(4000); near(w.V.open.find((p) => p.symbol === "BTCUSD").sl, 98.2); assert.ok(!w.book.open[0].bare);
});

test("if Vembit won't take a missing stop back, it says so once and keeps trying", async () => {
  const w = await ready(); w.ride(); await w.run(4000); w.V.tools.set_tp_sl({ id: "p1", sl: null }); w.V.fail.set_tp_sl = { when: "before", tool: "price_unavailable", times: 3 }; await w.run(3 * MIN);
  assert.equal(w.said.length, 1); assert.match(w.said[0], /no stop on Vembit/i); near(w.V.open[0].sl, 48.5); assert.ok(!w.book.bot.open[0].bare);
});

// ---------------------------------------------------------------- opened again
test("shut in the middle of an order, it looks for it when it's opened again and doesn't send another", async () => {
  const w = await ready(); w.own(); await w.run(350); assert.equal(w.V.open.length, 1); w.book = copy(w.kept); w.timers = []; assert.equal(w.book.open[0].v, "sending"); w.R = Real.make(w.io); w.R.start(); await w.run(5000);
  assert.deepEqual([w.did("open_position").length, w.book.open.length, w.book.open[0].v, w.book.open[0].pid], [1, 1, "open", "p1"]);
});

test("shut in the middle of closing, it sorts it out when it's opened again", async () => {
  const w = await ready(); w.own(); await w.run(3000); w.R.close(w.book.open[0], "you"); w.book = copy(w.book); w.timers = []; w.R = Real.make(w.io); w.R.start(); await w.run(20000);
  assert.deepEqual([w.book.open.length, w.outs.length, w.outs[0].why], [0, 1, "you"]);
});

test("trades that ended while Haul was shut are booked with when they ended and what they made", async () => {
  const w = await ready(); w.own({ stake: 5, lev: 10 }); await w.run(3000); w.book = copy(w.book); w.timers = []; w.now += 5 * 36e5; w.prices.BTCUSD = 104.2; w.V.tick(); const at = w.now; for (let i = 0; i < 130; i++) { const p = w.V.site({ symbol: "SOLUSD", side: "long", margin: 1, leverage: 1 }); w.V.shutAt(p.id); } w.now += 9 * 36e5; w.R = Real.make(w.io); w.R.start(); await w.run(6000);
  assert.equal(w.outs.length, 1); assert.deepEqual([w.outs[0].why, w.outs[0].end], ["target", at]); near(w.outs[0].pnl, 1.99); assert.deepEqual(w.put, []);
});

// ---------------------------------------------------------------- what the team may use
test("the team gets what you give it, plus what it makes, less what it loses, and never more than there is", () => {
  const st = blank({ cash: 100 }), rm = { use: 25, base: 0, lev: 5 };
  assert.equal(Real.pot(rm, st), 25); st.bot.won = 6; st.bot.lost = 10; assert.equal(Real.pot(rm, st), 21); st.bot.lost = 90; assert.equal(Real.pot(rm, st), 0);
  assert.equal(Real.pot({ use: 500, base: -84 }, st), 100); assert.equal(Real.pot({ use: 25, base: -84 }, st), 25, "given again from here");
});

test("how much the team can put in is held to its share, and its bets still halve when the bank is well down", () => {
  const st = blank({ cash: 80, peak: 100 }), rm = { use: 25, base: 0, lev: 5 }; st.bot.open = [{ stake: 4 }, { stake: 3 }];
  const m = Real.money(rm, st, 60); assert.deepEqual([m.cash, m.free, m.mult, m.lev], [25, 18, 0.5, 5]); near(m.peak / m.cash, 1.25);
  assert.equal(Real.money(rm, st, 9).free, 9); assert.equal(Real.money({ use: 500, base: 0, lev: 0 }, st, 60).free, 60);
});

test("an order id says which rule, coin, quarter-hour and piece it was, so a lost record can be rebuilt", () => {
  assert.deepEqual(Real.read("haul-j16-1000PEPEUSD-2000123-2-3"), { team: true, rule: "j16", sym: "1000PEPEUSD", b0: 2000123, pc: 2, of: 3 });
  assert.deepEqual(Real.read("haul-me-lk3j2-ab12"), { team: false }); assert.equal(Real.read("site7"), null); assert.equal(Real.read(undefined), null); assert.equal(Real.read("haul-zz-BTCUSD-1-1-1"), null);
});

test("which bots are trading real money on the same balance", () => {
  const l = Real.bots({ bots: [{ name: "A", status: "live", mode: "live", risk: { leverage: 84 } }, { name: "B", status: "paper", mode: "paper" }, { name: "C", status: "paused", mode: "live" }, { name: "D", status: "live", mode: "live", risk: { leverage: 3 } }] });
  assert.deepEqual(l, [{ name: "A", lev: 84 }, { name: "D", lev: 3 }]); assert.deepEqual(Real.bots(null), []);
});
