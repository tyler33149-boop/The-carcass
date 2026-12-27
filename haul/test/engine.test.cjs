// The engine that runs the team: what it reads, when it acts, and what it does about the time nobody was watching.
const test = require("node:test");
const assert = require("node:assert/strict");
const { world, START, Q, T } = require("./world.cjs");
const Engine = require("../engine.js");

const make = (w) => Engine.make(w.io);
const MIN = 60000, near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);

test("it reads several markets at once, but never more than four, and never quite two a second", async () => {
  const w = world({ slow: 1800 }), E = make(w);
  await w.run(E, 30000);
  assert.ok(w.most > 1 && w.most <= 4, `${w.most} at once`);
  assert.ok(w.reads.length >= 45 && w.reads.length < 60, `${w.reads.length} in half a minute`);
});

test("slow answers never pile up", async () => {
  const w = world({ slow: 9000 }), E = make(w);
  await w.run(E, 60000);
  assert.equal(w.most, 4);
});

test("a candle asked for before its quarter-hour was over is never kept as the finished one", async () => {
  const w = world({ slow: 4000 }), E = make(w);
  await w.run(E, 4 * MIN);
  for (const s of T.UNI) w.kick(s, START, 1.01).kick(s, START + 1, 1.01);
  w.now = (START + 1) * Q - 1500;
  for (const c of E.markets.values()) c.real--; // so every one of them is wanted right now
  await w.run(E, 12000);
  for (const [s, c] of E.markets) if (T.UNI.includes(s)) for (let q = START - 20; q <= c.real; q++) near(c.c[q - c.q0], w.close(s, q), 1e-9);
});

test("it trades each market as its candles arrive, even if another market never answers", async () => {
  const w = world({ st: { team: { v: 7, size: 4, from: START - 4 } } });
  w.kick("LINKUSD", START - 2, 1.02);
  w.stuck.add("BTCUSD"); w.stuck.add("ETHUSD");
  const E = make(w);
  await w.run(E, 40000);
  assert.ok(w.opened("LINKUSD").length >= 1);
});

test("a missed breakout goes in at the price the next quarter-hour opened at", async () => {
  const w = world({ st: { team: { v: 7, size: 3, from: START - 9 } } });
  w.kick("LINKUSD", START - 6, 1.02);
  const E = make(w);
  await w.run(E, 40000);
  const t = w.opened("LINKUSD")[0];
  assert.equal(t.rule, "b1");
  assert.equal(t.at, (START - 5) * Q);
  near(t.price, w.close("LINKUSD", START - 6));
  assert.equal(t.live, false);
});

test("a breakout that just happened goes in at the price now", async () => {
  const w = world({ st: { team: { v: 7, size: 3, from: START - 2 } } });
  w.kick("BTCUSD", START - 1, 1.02);
  const E = make(w);
  await w.run(E, 20000);
  const t = w.opened("BTCUSD")[0];
  assert.equal(t.live, true);
  assert.ok(t.at > START * Q && t.at < START * Q + 25000);
});

test("opened ten minutes late, it goes in where it would have at the quarter-hour", async () => {
  const w = world({ st: { team: { v: 7, size: 3, from: START - 2 } } });
  w.kick("BTCUSD", START - 1, 1.02);
  w.now = START * Q + 10 * MIN;
  const E = make(w);
  await w.run(E, 20000);
  const t = w.opened("BTCUSD")[0];
  assert.equal(t.live, false);
  assert.equal(t.at, START * Q);
});

const lone = (w, q, x = 1.08, s = "GALAUSD") => w.kick(s, q, x);
test("a lone jump in the missed time is sold, and bought back piece by piece as it falls", async () => {
  const w = world({ st: { team: { v: 7, size: 4, from: START - 50 } } });
  lone(w, START - 40);
  w.kick("GALAUSD", START - 35, 0.97).kick("GALAUSD", START - 30, 0.975);
  const E = make(w);
  await w.run(E, 90000);
  const i = w.opened("GALAUSD")[0], o = w.closed("GALAUSD");
  assert.equal(i.side, -1);
  assert.equal(i.at, (START - 39) * Q);
  near(i.price, w.close("GALAUSD", START - 40));
  assert.deepEqual(o.map((x) => x.why), ["target", "target", "time"]);
  assert.equal(o[0].at, (START - 34) * Q);
  assert.equal(o[1].at, (START - 29) * Q);
  assert.equal(o[2].at, (START - 7) * Q); // eight hours after it went in
});

test("the same jump is left alone when the whole market jumped with it", async () => {
  const w = world({ st: { team: { v: 7, size: 4, from: START - 40 } } });
  for (const s of T.ALL) w.kick(s, START - 30, 1.08);
  const E = make(w);
  await w.run(E, 120000);
  assert.equal(w.opened().filter((x) => x.rule[0] === "j").length, 0);
});

test("no jump is sold until enough markets are in to tell if it's calm", async () => {
  const w = world({ st: { team: { v: 7, size: 2, from: START - 40 } } });
  lone(w, START - 30, 1.08, "SUPERUSD");
  for (const s of T.CALM.slice(1, 60)) if (s !== "SUPERUSD") w.stuck.add(s);
  const E = make(w);
  await w.run(E, 60000);
  assert.equal(w.opened().length, 0);
});

test("a market with no 5% range in the last day is not read just to look for jumps", async () => {
  const w = world({ st: { team: { v: 7, size: 4, from: START - 40 } } }), E = make(w);
  lone(w, START - 30);
  await w.run(E, 150000);
  const calm = new Set(T.CALM), read = new Set(w.reads.map((x) => x.s));
  assert.ok(read.has("GALAUSD"));
  const idle = T.ALL.filter((s) => !calm.has(s) && s !== "GALAUSD");
  assert.equal(idle.filter((s) => read.has(s)).length, 0);
});

test("a quarter-hour passing during the first load doesn't start it over", async () => {
  const w = world(), E = make(w);
  w.now = START * Q + 14.5 * MIN;
  await w.run(E, 4 * MIN);
  const big = w.reads.filter((x) => x.tf === "15m" && x.limit > 100), twice = big.filter((x, i) => big.findIndex((y) => y.s === x.s) !== i);
  assert.equal(twice.length, 0);
  assert.ok(E.view().ready);
});

test("at each quarter-hour it reads only what it needs: the main markets, not the quiet ones", async () => {
  const w = world(), E = make(w);
  await w.run(E, 4 * MIN);
  const before = w.reads.length;
  w.now = (START + 1) * Q - 20000;
  await w.run(E, 2 * MIN);
  const l = w.reads.slice(before).filter((x) => x.tf === "15m");
  assert.ok(l.length >= 45 && l.length <= 60, `${l.length} reads`);
  assert.ok(l.every((x) => x.limit <= 6));
});

test("a jump seen in the live prices is checked against the real candles, then sold at the price now", async () => {
  const w = world(), E = make(w);
  await w.run(E, 4 * MIN);
  lone(w, START);
  w.now = (START + 1) * Q - 40000;
  await w.run(E, 60000);
  const t = w.opened("GALAUSD")[0];
  assert.ok(t, "not sold");
  assert.equal(t.live, true);
  assert.ok(t.at - (START + 1) * Q < 12000, `${t.at - (START + 1) * Q} ms after the mark`);
  assert.equal(w.opened("GALAUSD").length, 1);
});

test("a coin that jumps out of nowhere is read ahead of the main markets", async () => {
  const w = world(), E = make(w), mark = (START + 1) * Q, quote = w.io.quote;
  await w.run(E, 4 * MIN);
  lone(w, START);
  w.io.quote = (s) => (s === "GALAUSD" && w.now < mark ? { p: 100, hi: 100.3, lo: 99.8, at: w.now } : quote(s));
  w.now = mark - 40000;
  await w.run(E, 60000);
  const t = w.opened("GALAUSD")[0];
  assert.ok(t, "not sold");
  assert.ok(t.at - mark < 12000, `${t.at - mark} ms after the mark`);
});

test("a trade goes in at the newest price there is, not the one from when its candles were read", async () => {
  const w = world({ st: { team: { v: 7, size: 2, from: START - 2 } } });
  lone(w, START - 1, 1.08, "SUPERUSD");
  w.kick("SUPERUSD", START, 0.7); // falling fast all through this quarter-hour
  await w.run(make(w), 70000);
  const t = w.opened("SUPERUSD")[0];
  assert.ok(t && t.live, "not sold at the price now");
  w.now = t.at;
  near(t.price, w.price("SUPERUSD"), 1e-9);
});

test("a coin listed only days ago doesn't stop older jumps being judged", async () => {
  const w = world({ born: { ASTERUSD: START - 250 }, st: { team: { v: 7, size: 4, from: START - 90 } } });
  lone(w, START - 80);
  await w.run(make(w), 2 * MIN);
  assert.equal(w.opened("GALAUSD")[0].at, (START - 79) * Q);
});

test("if the candle in progress is missing, it still goes in, at the price now", async () => {
  const w = world({ nocur: true, st: { team: { v: 7, size: 3, from: START - 2 } } });
  w.kick("BTCUSD", START - 1, 1.02);
  w.now = START * Q + 10 * MIN;
  await w.run(make(w), 20000);
  const t = w.opened("BTCUSD")[0];
  assert.ok(t, "not bought");
  assert.equal(t.live, true);
});

test("closing the app halfway and coming back gives the same trades as never closing it", async () => {
  const plan = (w) => { lone(w, START - 30); w.kick("GALAUSD", START - 20, 0.97); w.kick("LINKUSD", START - 33, 1.02).kick("LINKUSD", START - 12, 0.96); w.kick("SUPERUSD", START - 8, 0.95); lone(w, START - 15, 1.07, "MEMEUSD"); return w; };
  const st = () => ({ team: { v: 7, size: 4, from: START - 40 } });
  const a = plan(world({ st: st() }));
  await a.run(make(a), 5 * MIN);
  const b = plan(world({ st: st() }));
  for (let i = 0; i < 12; i++) { await b.run(make(b), 9000 + i * 3000); b.st = JSON.parse(JSON.stringify(b.st)); }
  await b.run(make(b), 5 * MIN);
  const key = (w) => w.log.filter((x) => x.k !== "no").map((x) => [x.k, x.s, x.rule, x.at, x.why || "", x.pc || ""].join()).sort();
  assert.ok(key(a).length >= 6, key(a).join("\n"));
  assert.deepEqual(key(b), key(a));
});

const short = (o) => Object.assign({ id: "x1", symbol: "GALAUSD", side: -1, entry: 100, stake: 2, lev: 3, sl: 110, tp: 97, live: true, at: (START - 20) * Q, seen: (START - 20) * Q, till: (START + 12) * Q, risk: 0.6, b0: START - 20, q: START - 21, now: false, r: { v: 7, rule: "j4" }, pc: 1 }, o);
test("a trade left open is closed at the stop it hit overnight, not at the better price it has now", async () => {
  const w = world({ st: { open: [short()] } });
  w.wick("GALAUSD", START - 10, { h: 112 }).kick("GALAUSD", START - 5, 0.94);
  const E = make(w);
  await w.run(E, 5000);
  const c = w.closed("GALAUSD")[0];
  assert.equal(c.why, "stop");
  assert.equal(c.price, 110);
  assert.equal(c.at, (START - 9) * Q);
});

test("open trades are looked after first, before any new ones", async () => {
  const w = world({ st: { open: [short(), short({ id: "x2", symbol: "NOTUSD" })] } });
  await w.run(make(w), 3000);
  assert.deepEqual(w.reads.slice(0, 2).map((x) => x.s).sort(), ["GALAUSD", "NOTUSD"]);
});

test("when time is up the trade gets out at that candle's close", async () => {
  const w = world({ st: { open: [short({ at: (START - 40) * Q, b0: START - 40, q: START - 41, till: (START - 8) * Q })] } });
  await w.run(make(w), 5000);
  const c = w.closed("GALAUSD")[0];
  assert.equal(c.why, "time");
  assert.equal(c.at, (START - 8) * Q);
  near(c.price, w.close("GALAUSD", START - 9));
});

test("away for more than five days, an open trade is still settled on what really happened", async () => {
  const w = world({ st: { open: [short({ symbol: "BTCUSD", side: 1, sl: 95, tp: 130, r: { v: 7, rule: "b4" }, at: (START - 900) * Q, b0: START - 900, q: START - 901, till: (START + 60) * Q })] } });
  w.wick("BTCUSD", START - 700, { l: 94 });
  await w.run(make(w), 20000);
  const c = w.closed("BTCUSD")[0];
  assert.equal(c.why, "stop");
  assert.equal(c.price, 95);
  assert.ok(Math.abs(c.at - (START - 700) * Q) <= 4 * Q);
});

test("a breakout's stop follows the price through the hours nobody watched", async () => {
  const w = world({ st: { open: [short({ symbol: "BTCUSD", side: 1, sl: 99.3, tp: 130, best: 100, r: { v: 7, rule: "b1" }, at: (START - 20) * Q, b0: START - 20, q: START - 21, till: (START + 900) * Q })] } });
  w.kick("BTCUSD", START - 15, 1.05);
  const E = make(w);
  await w.run(E, 5000);
  const t = w.st.open.find((x) => x.id === "x1");
  assert.ok(t.sl > 102, `stop at ${t.sl}`);
  assert.equal(t.q, START - 1);
});

test("the part of a quarter-hour nobody watched counts too", async () => {
  const w = world({ st: { open: [short({ tp: 95, b0: START - 1, q: START - 1, at: (START - 1) * Q, seen: START * Q + 1000 })] } });
  w.now = START * Q + 8 * MIN;
  w.kick("GALAUSD", START, 0.9); // by now it's a little past halfway there
  const E = make(w);
  await w.run(E, 3000);
  const c = w.closed("GALAUSD")[0];
  assert.equal(c.why, "target");
  assert.equal(c.price, 95);
});

test("a market is never traded twice at once", async () => {
  const w = world({ st: { team: { v: 7, size: 4, from: START - 30 } } });
  w.kick("LINKUSD", START - 20, 1.02).kick("LINKUSD", START - 10, 1.02);
  await w.run(make(w), 2 * MIN);
  assert.equal(w.opened("LINKUSD").length, 1);
});

test("switched off, the team opens nothing but still looks after what's open", async () => {
  const w = world({ st: { on: false, open: [short()], team: { v: 7, size: 4, from: START - 30 } } });
  w.kick("LINKUSD", START - 6, 1.02).wick("GALAUSD", START - 10, { h: 112 });
  const E = make(w);
  await w.run(E, 2 * MIN);
  assert.equal(w.opened().length, 0);
  assert.equal(w.closed("GALAUSD")[0].why, "stop");
});

test("switched back on, it starts from now and doesn't make up trades for the time it was off", async () => {
  const w = world({ st: { on: false, team: { v: 7, size: 4, from: START - 30 } } }), E = make(w);
  await w.run(E, MIN);
  w.kick("LINKUSD", START - 6, 1.02);
  w.st.on = true; E.restart();
  await w.run(E, 2 * MIN);
  assert.equal(w.opened("LINKUSD").filter((x) => x.at < START * Q).length, 0);
});

test("with one trader, only quick jumps are traded", async () => {
  const w = world({ st: { team: { v: 7, size: 1, from: START - 40 } } });
  lone(w, START - 30);
  w.kick("LINKUSD", START - 20, 1.02);
  await w.run(make(w), 2 * MIN);
  assert.ok(w.opened("GALAUSD").length >= 1);
  assert.equal(w.opened("LINKUSD").length, 0);
});

test("told to slow down, it waits and then carries on more slowly", async () => {
  const w = world(), E = make(w);
  await w.run(E, 5000);
  const n = w.reads.length;
  w.fail.all = { code: "rate_limited", retryAfterMs: 20000 };
  await w.run(E, 15000);
  const m = w.reads.length;
  assert.ok(m - n <= 5, `${m - n} more reads while told to wait`);
  delete w.fail.all;
  await w.run(E, 30000);
  const t = w.reads.slice(m).map((x) => x.at);
  assert.ok(t.length > 5);
  const rate = ((t.length - 1) / (t[t.length - 1] - t[0])) * 1000;
  assert.ok(rate <= 1.1, `${rate.toFixed(2)} a second, when full speed is 1.8`);
});

test("while the app has asked for as much as it should in a minute, the team waits, and it carries on as that minute passes", async () => {
  const w = world(), E = make(w), upTo = (at) => w.reads.filter((x) => x.at > at - MIN && x.at <= at).length;
  w.io.full = () => upTo(w.now) >= 30;
  await w.run(E, 3 * MIN);
  assert.equal(Math.max(...w.reads.map((x) => upTo(x.at))), 30);
  assert.ok(w.reads.length >= 80, `${w.reads.length} in three minutes`);
});

test("a market that keeps failing is skipped, and the rest are ready", async () => {
  const w = world();
  w.fail.DOGEUSD = { code: "tool_error" };
  const E = make(w);
  await w.run(E, 4 * MIN);
  assert.ok(E.view().ready);
  assert.ok(w.reads.filter((x) => x.s === "DOGEUSD").length <= 3);
});

test("trades from before these rules are left for the app to settle", async () => {
  const old = Object.assign(short(), { id: "old", r: { v: 6 } });
  const w = world({ st: { open: [old] } });
  w.wick("GALAUSD", START - 10, { h: 112 });
  await w.run(make(w), 5000);
  assert.equal(w.st.open[0].id, "old");
});

test("after a bad run a rule sits out, and the others carry on", async () => {
  const w = world({ st: { team: { v: 7, size: 4, from: START - 40, rules: { j2: { sit: START + 100 }, j4: { sit: START + 100 } } } } });
  lone(w, START - 30);
  await w.run(make(w), 2 * MIN);
  const l = w.opened("GALAUSD");
  assert.ok(l.length >= 1);
  assert.ok(l.every((x) => ["j8", "j16"].includes(x.rule)));
});

test("a finished trade counts for its rule's off switch", () => {
  const w = world(), E = make(w);
  for (let i = 0; i < 29; i++) assert.equal(E.scored({ risk: 1, r: { v: 7, rule: "b4" } }, -1, w.now), false);
  assert.equal(E.scored({ risk: 1, r: { v: 7, rule: "b4" } }, -1, w.now), true);
  assert.equal(w.st.team.rules.b4.sit, Math.floor(w.now / Q) + 192);
});

test("it never holds more than ninety trades", async () => {
  const w = world({ st: { cash: 1e6, peak: 1e6, team: { v: 7, size: 4, from: START - 6 } } });
  for (const s of T.UNI) w.kick(s, START - 4, 1.02);
  w.st.open = Array.from({ length: 70 }, (_, i) => short({ id: "p" + i, symbol: "ZETAUSD", b0: START - 1, q: START - 1, seen: 9e15 }));
  await w.run(make(w), 2 * MIN);
  assert.ok(w.st.open.length <= 90, String(w.st.open.length));
  assert.ok(w.opened().length >= 15);
});

test("the saved progress stays small once everything is caught up", async () => {
  const w = world({ st: { team: { v: 7, size: 4, from: START - 10 } } }), E = make(w);
  await w.run(E, 4 * MIN);
  assert.ok(JSON.stringify(w.st.team.did).length < 200, JSON.stringify(w.st.team.did).slice(0, 300));
});

test("it shows what's closest to a trade, at the price right now", async () => {
  const w = world(), E = make(w);
  await w.run(E, 4 * MIN);
  w.now = START * Q + 14 * MIN;
  lone(w, START, 1.045, "SUPERUSD");
  const n = E.near();
  const g = n.find((x) => x.s === "SUPERUSD" && x.k === "jump");
  assert.ok(g.move > 0.035 && g.move < 0.045);
  const b = n.find((x) => x.k === "break");
  assert.ok(b.gap >= 0 && b.gap < 0.01);
  assert.ok(b.lvl > 0);
});

test("it says which way a market is going on three candle sizes, from the candles it already has", async () => {
  const w = world(), E = make(w);
  w.kick("BTCUSD", START - 15, 1.1).kick("ETHUSD", START - 30, 0.9);
  assert.equal(E.trends("BTCUSD"), null); // nothing read yet
  await w.run(E, 5 * MIN);
  assert.deepEqual(E.trends("BTCUSD"), { "15m": 1, "1h": 1, "4h": 1 });
  assert.deepEqual(E.trends("ETHUSD"), { "15m": -1, "1h": -1, "4h": -1 });
  const other = [...E.markets.keys()].find((s) => !T.UNI.includes(s));
  assert.equal(E.trends(other)["4h"], 0); // it doesn't read enough four-hour candles for this one to say
});

test("reads that never come back are given up on, so the rest carry on", async () => {
  const w = world(), E = make(w);
  for (const s of ["BTCUSD", "ETHUSD", "SOLUSD", "XRPUSD"]) w.stuck.add(s);
  await w.run(E, 4 * MIN);
  assert.ok(E.view().ready);
  assert.ok(new Set(w.reads.map((x) => x.s)).size >= 70, `${new Set(w.reads.map((x) => x.s)).size} markets read`);
});

test("an answer that comes back after it was given up on is thrown away", async () => {
  const w = world({ list: ["BTCUSD"] }), E = make(w), read = w.io.read, late = [];
  w.io.read = (s, tf, n) => (tf === "15m" && !late.length ? new Promise((go) => late.push(go)) : read(s, tf, n));
  await w.run(E, 60000);
  const c = E.markets.get("BTCUSD"), was = c.c.slice();
  late[0]([{ t: (START - 2) * Q, o: 1, h: 1, l: 1, c: 1, v: 1 }, { t: (START - 1) * Q, o: 1, h: 1, l: 1, c: 1, v: 1 }]);
  await w.run(E, 1000);
  assert.deepEqual(E.markets.get("BTCUSD").c.slice(0, was.length), was);
});

test("when another copy of the account comes in, its missed time is played through right away", async () => {
  const w = world({ st: { team: { v: 7, size: 4, from: START - 1 } } }), E = make(w);
  lone(w, START - 30);
  w.kick("LINKUSD", START - 20, 1.02);
  await w.run(E, 3 * MIN);
  assert.equal(w.opened().filter((x) => x.at < START * Q).length, 0);
  w.st = Object.assign({}, w.st, { open: [], done: [], team: { v: 7, size: 4, from: START - 40 } }); // saved earlier, on another phone
  E.again();
  assert.ok(w.opened("GALAUSD").some((x) => x.at === (START - 29) * Q));
  assert.ok(w.opened("LINKUSD").some((x) => x.at === (START - 19) * Q));
});

test("a long catch-up still knows a market was busy, even once that trade is off the record", async () => {
  const w = world({ st: { team: { v: 7, size: 4, from: START - 160 } } }), after = T.UNI.slice(T.UNI.indexOf("SUPERUSD") + 1)[0];
  // Bought at a new high and still held when it jumps. The jump is only looked at later, once the market's mood is known.
  w.kick("SUPERUSD", START - 156, 1.02).kick("SUPERUSD", START - 140, 1.08).kick("SUPERUSD", START - 120, 0.9).kick("SUPERUSD", START - 100, 1.06);
  w.kick(after, START - 156, 1.02).kick(after, START - 150, 0.95).kick(after, START - 140, 1.06).kick(after, START - 130, 0.94); // read next, with trades of its own
  const leave = w.io.leave;
  w.io.leave = (...a) => { leave(...a); w.st.done = w.st.done.slice(0, 2); }; // the record only keeps the last few
  await w.run(make(w), 3 * MIN);
  assert.ok(w.closed(after).length >= 2);
  assert.ok(w.opened("SUPERUSD").some((x) => x.rule[0] === "b" && x.at === (START - 139) * Q));
  assert.equal(w.opened("SUPERUSD").filter((x) => x.rule[0] === "j" && x.at === (START - 139) * Q).length, 0);
});

test("it says how many markets still have to be read for this quarter-hour", async () => {
  const w = world(), E = make(w);
  await w.run(E, 4 * MIN);
  assert.equal(E.view().behind, 0);
  w.now = (START + 1) * Q - 20000;
  await w.run(E, 24000);
  const n = E.view().behind;
  assert.ok(n > 20 && n <= 75, `${n} behind just after the mark`);
  await w.run(E, 2 * MIN);
  assert.equal(E.view().behind, 0);
});

test("with only a dozen markets to practise on, breakouts still trade and it says when it's ready", async () => {
  const w = world({ list: T.UNI.slice(0, 11) }), E = make(w);
  w.kick("LINKUSD", START + 1, 1.02);
  await w.run(E, 60000);
  assert.equal(E.view().ready, true);
  assert.equal(E.view().behind, 0);
  w.now = (START + 2) * Q - 20000;
  await w.run(E, 60000);
  assert.ok(w.opened("LINKUSD").length >= 1);
});

test("while it waits for the first markets it doesn't claim to be ready", async () => {
  const w = world(), E = make(w);
  await w.run(E, 5000);
  assert.equal(E.view().ready, false);
});

// ---- real money: Vembit closes real trades at their stop or target by itself, so the engine must never do it from the candles
const really = (w) => { w.io.real = () => true; return w; };

test("with real money it never closes a trade from the candles, whatever they say", async () => {
  const w = really(world({ st: { open: [
    short(), // its stop was passed overnight
    short({ id: "x2", symbol: "NOTUSD", tp: 99 }), // so was this one's target
    short({ id: "x3", symbol: "SANDUSD", at: (START - 40) * Q, b0: START - 40, q: START - 41, till: (START - 8) * Q }), // and this one's time is up
    short({ id: "x4", symbol: "BTCUSD", side: 1, sl: 95, tp: 130, r: { v: 7, rule: "b4" }, at: (START - 900) * Q, b0: START - 900, q: START - 901, till: (START + 60) * Q }), // older than the candles
  ] } }));
  w.wick("GALAUSD", START - 10, { h: 112 }).kick("NOTUSD", START - 5, 0.94).wick("BTCUSD", START - 700, { l: 94 });
  await w.run(make(w), 30000);
  assert.deepEqual(w.log.filter((x) => x.k === "out"), []);
  assert.equal(w.st.open.length, 4);
  for (const t of w.st.open) assert.equal(t.q, START - 1, `${t.symbol} is up to date`);
});

test("with real money the part of a quarter-hour nobody watched doesn't close anything either", async () => {
  const w = really(world({ st: { open: [short({ tp: 95, b0: START - 1, q: START - 1, at: (START - 1) * Q, seen: START * Q + 1000 })] } }));
  w.now = START * Q + 8 * MIN;
  w.kick("GALAUSD", START, 0.9);
  await w.run(make(w), 3000);
  assert.deepEqual(w.closed("GALAUSD"), []);
  assert.ok(w.st.open[0].seen >= START * Q + 8 * MIN, "and it isn't read again and again");
});

const rider = (o) => short(Object.assign({ symbol: "BTCUSD", side: 1, sl: 99.3, tp: 130, best: 100, r: { v: 7, rule: "b1" }, at: (START - 20) * Q, b0: START - 20, q: START - 21, till: (START + 900) * Q }, o));

test("with real money a stop still catches up with the hours nobody watched, and is passed on once", async () => {
  const w = really(world({ st: { open: [rider()] } })), sent = [];
  w.io.moved = (t, now) => sent.push([t.id, t.sl, now]);
  w.kick("BTCUSD", START - 15, 1.05);
  await w.run(make(w), 5000);
  const t = w.st.open[0];
  assert.ok(t.sl > 102, `stop at ${t.sl}`);
  assert.equal(sent[sent.length - 1][1], t.sl);
});

test("with real money, a dip hours ago that has come back doesn't close the trade now", async () => {
  const w = really(world({ st: { open: [rider({ sl: 90 })] } }));
  w.kick("BTCUSD", START - 15, 1.05).kick("BTCUSD", START - 10, 0.97).kick("BTCUSD", START - 6, 1.04); // up, down through where the stop would have been, up again
  await w.run(make(w), 5000);
  assert.deepEqual(w.closed("BTCUSD"), []);
  assert.ok(w.st.open[0].sl > 90);
});

test("with real money, if price is under where the stop should be by now, it gets out at the price now", async () => {
  const w = really(world({ st: { open: [rider({ sl: 90 })] } }));
  w.kick("BTCUSD", START - 15, 1.05).kick("BTCUSD", START - 10, 0.97);
  w.now += 6 * MIN; // opened well after the quarter-hour
  await w.run(make(w), 5000);
  const c = w.closed("BTCUSD");
  assert.equal(c.length, 1);
  assert.equal(c[0].why, "stop");
  assert.ok(Math.abs(c[0].at - w.now) < 6000, "now, not back then");
  near(c[0].price / w.price("BTCUSD"), 1, 0.002);
});
