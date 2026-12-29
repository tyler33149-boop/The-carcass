// Real money on the Trade tab, against a stand-in for Vembit, so no cent moves.
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../real.js");

const NOW = Date.UTC(2026, 11, 27, 20);
function vembit(o = {}) {
  const v = { calls: [], open: [] };
  v.call = async (tool, x) => {
    v.calls.push([tool, x]);
    if (tool === "open_position") {
      if (o.refuse) { const e = new Error("insufficient_funds: not enough"); e.code = "tool_error"; throw e; }
      const p = { id: "p" + (v.open.length + 1), entry: 101, margin: x.margin, clientOrderId: x.clientOrderId, symbol: x.symbol, side: x.side };
      v.open.push(p); if (o.lose) throw Object.assign(new Error("timeout"), { code: "timeout" }); return { position: p };
    }
    if (tool === "list_positions") return { positions: v.open };
    if (tool === "close_position") { const p = v.open.find((q) => q.id === x.id); if (!p) { const e = new Error("not_found: gone"); e.code = "tool_error"; throw e; } v.open = v.open.filter((q) => q !== p); return { closed: { pnl: o.pnl ?? -3, fee: 0.05, closeFee: 0.05, exit: 99 } }; }
    throw new Error("unexpected " + tool);
  };
  return v;
}

test("off means nothing is sent", async () => {
  const v = vembit(), r = R.fresh();
  assert.equal((await R.open(v.call, r, { coin: "BTC", side: 1, lev: 2, price: 100, now: NOW })).err, "Real money is off.");
  assert.equal(v.calls.length, 0);
});

test("an order goes out once, with the set amount, its own id and always a stop", async () => {
  const v = vembit(), r = Object.assign(R.fresh(), { on: true, per: 7 });
  const a = await R.open(v.call, r, { coin: "ETH", side: -1, lev: 5, price: 200, now: NOW });
  assert.equal(a.pid, "p1"); assert.equal(a.entry, 101);
  const [tool, x] = v.calls[0];
  assert.equal(tool, "open_position"); assert.deepEqual([x.symbol, x.side, x.leverage, x.margin, x.tp], ["ETHUSD", "short", 5, 7, null]);
  assert.equal(x.sl, 210); assert.match(x.clientOrderId, /^crash-[a-z0-9]+-[a-z0-9]+$/);
  const b = await R.open(v.call, r, { coin: "ETH", side: 1, lev: 2, price: 200, stop: 2, take: 4, now: NOW });
  assert.deepEqual([v.calls[1][1].sl, v.calls[1][1].tp], [196, 208]);
  assert.notEqual(v.calls[1][1].clientOrderId, x.clientOrderId); assert.ok(b.pid);
});

test("a lost answer is looked up by its id and never sent again", async () => {
  const v = vembit({ lose: true }), r = Object.assign(R.fresh(), { on: true });
  const a = await R.open(v.call, r, { coin: "BTC", side: 1, lev: 2, price: 100, now: NOW });
  assert.equal(a.pid, "p1"); assert.equal(v.calls.filter((c) => c[0] === "open_position").length, 1);
});

test("a refusal says why in plain words, and frees the page for the next order", async () => {
  const v = vembit({ refuse: true }), r = Object.assign(R.fresh(), { on: true });
  const a = await R.open(v.call, r, { coin: "BTC", side: 1, lev: 2, price: 100, now: NOW });
  assert.match(a.err, /isn't enough free money/); assert.equal(r.busy, false);
});

test("closing counts Vembit's result, fees included, and the day's loss limit turns real money off", async () => {
  const v = vembit({ pnl: -12 }), r = Object.assign(R.fresh(), { on: true, limit: 20 });
  let a = await R.open(v.call, r, { coin: "BTC", side: 1, lev: 2, price: 100, now: NOW });
  let c = await R.close(v.call, r, a.pid, NOW); assert.equal(c.pnl, -12.1); assert.equal(r.on, true);
  a = await R.open(v.call, r, { coin: "BTC", side: 1, lev: 2, price: 100, now: NOW });
  c = await R.close(v.call, r, a.pid, NOW); assert.equal(r.on, false); assert.ok(r.lost >= 20);
  r.on = true; assert.match(R.check(r, NOW), /limit/);
  assert.equal(R.check(r, NOW + 864e5), ""); // a new day starts fresh
  assert.equal((await R.close(v.call, r, "nope", NOW)).gone, true);
});

test("stored settings are kept inside their limits", () => {
  const r = R.tidy({ on: 1, per: 9999, limit: -5, busy: true });
  assert.deepEqual([r.on, r.per, r.limit, r.busy], [true, 100, 1, false]);
});

test("a real order carries the leverage picked, never past Vembit's 1000x", async () => {
  const sent = []; const call = async (tool, input) => { sent.push([tool, input]); return { position: { id: "p1", entry: 100, margin: input.margin } }; };
  const R = require("../real.js"), now = Date.UTC(2026, 11, 29);
  await R.open(call, Object.assign(R.fresh(), { on: true, per: 50 }), { coin: "BTC", side: 1, lev: 1000, price: 100, stop: null, take: null, now });
  await R.open(call, Object.assign(R.fresh(), { on: true, per: 50 }), { coin: "BTC", side: -1, lev: 5000, price: 100, stop: 1, take: null, now });
  assert.equal(sent[0][1].leverage, 1000); assert.equal(sent[1][1].leverage, 1000); assert.equal(sent[0][1].margin, 50);
  assert.ok(Math.abs(sent[0][1].sl / 100 - 1) < 0.001 && Math.abs(sent[1][1].sl / 100 - 1) < 0.001, "the stop sits inside liquidation");
});
