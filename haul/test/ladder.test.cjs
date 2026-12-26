// What a gain would buy, from a piece of candy up to a house.
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../ladder.js");

const all = L.steps([]), say = (x) => { const a = L.at(x, all); return [a.got && a.got.name, a.next && a.next.name]; };
const goal = (name, price, o) => Object.assign({ id: name, name, price, pot: 0 }, o);

test("two dollars is a cup of coffee and twenty is a meal from Subway", () => {
  assert.equal(say(2)[0], "a cup of coffee");
  assert.equal(say(20)[0], "a meal from Subway");
});

test("the things go up in price, and each has a name, a label short enough for a phone and a drawing", () => {
  for (let i = 1; i < L.THINGS.length; i++) assert.ok(L.THINGS[i].price > L.THINGS[i - 1].price, L.THINGS[i].name);
  for (const t of L.THINGS) {
    assert.match(t.name, /^an? [a-z]/); assert.ok(t.short.length <= 9, t.short);
    const a = L.ART[t.art]; assert.match((a && a.d) || "", /^M/, `${t.art} has no drawing`); assert.ok(a.top >= 0 && a.top < a.foot && a.foot <= 70, t.art);
  }
  assert.ok(L.THINGS[0].price <= 0.1, "small wins count too");
});

test("what's been gained is the dearest thing covered, and what's next is the one after it", () => {
  assert.deepEqual(say(2.4), ["a cup of coffee", "a chocolate bar"]);
  assert.deepEqual(say(0.04), [null, "a piece of candy"]);
  const a = L.at(2.4, all); assert.equal(a.left, 0.6); assert.ok(Math.abs(a.part - 0.8) < 1e-9);
});

test("a cent short isn't there yet, and what the screen rounds to two dollars counts as two dollars", () => {
  assert.equal(say(1.99)[0], "a cookie");
  assert.equal(say(1.996)[0], "a cup of coffee");
  assert.equal(say(0.1 + 0.2 - 0.05)[0], "a gumball"); // 0.25, but for how computers add
});

test("past the dearest thing there's nothing left to fill", () => {
  const a = L.at(5e6, all); assert.equal(a.next, null); assert.equal(a.part, 1); assert.equal(a.left, 0);
});

test("behind, nothing is gained and nothing fills, and it says what the loss would have bought", () => {
  const a = L.at(-2.1, all); assert.equal(a.got, null); assert.equal(a.part, 0); assert.equal(a.lost.name, "a cup of coffee");
  assert.equal(L.at(-0.05, all).lost, null); assert.equal(L.at(3, all).lost, null);
});

test("your own goals take their place by price, and stand in for anything that costs about the same", () => {
  const l = L.steps([goal("Track saw", 640), goal("Air fryer", 95)], (n) => "the " + n), names = l.map((s) => s.name);
  assert.ok(names.includes("the Track saw") && names.includes("the Air fryer"));
  assert.ok(!names.includes("a week of groceries")); // $100, too close to the $95 air fryer to show both
  for (let i = 1; i < l.length; i++) assert.ok(l[i].price >= l[i - 1].price);
  assert.equal(l.find((s) => s.goal && s.goal.name === "Track saw").short, "Track saw");
});

test("a goal never pushes out the coffee or the Subway meal, and one without a price is left out", () => {
  const names = L.steps([goal("Mug", 2), goal("Serum", 20), goal("Nothing yet", 0), goal("Odd", NaN)]).map((s) => s.name);
  assert.ok(names.includes("a cup of coffee") && names.includes("a meal from Subway"));
  assert.ok(names.includes("Mug") && names.includes("Serum")); assert.ok(!names.includes("Nothing yet") && !names.includes("Odd"));
});

test("the shelf holds what's been gained, the one filling and the ones ahead, each filled by its own share", () => {
  const r = L.shelf(2.4, all, 5);
  assert.deepEqual(r.list.map((x) => x.step.short), ["Cookie", "Coffee", "Choc bar", "Ice cream", "Slice"]);
  assert.deepEqual(r.list.map((x) => +x.fill.toFixed(2)), [1, 1, 0.8, 0.48, 0.3]);
});

test("the shelf stops at each end, and holds nothing but empty things when you're behind", () => {
  assert.equal(L.shelf(0, all, 5).list[0].step, all[0]);
  const top = L.shelf(9e6, all, 5).list; assert.equal(top[4].step, all[all.length - 1]); assert.ok(top.every((x) => x.fill === 1));
  assert.deepEqual(L.shelf(-7, all, 5).list.map((x) => x.fill), [0, 0, 0, 0, 0]);
  assert.equal(L.shelf(3, all.slice(0, 3), 5).list.length, 3);
});

test("a gain that hovers around a price doesn't slide the shelf back and forth", () => {
  let from = L.shelf(1.95, all, 5).from; const seen = new Set([from]);
  for (const x of [2.02, 1.97, 2.05, 1.9, 2.1, 1.99, 2.01]) { from = L.shelf(x, all, 5, from).from; seen.add(from); }
  assert.equal(seen.size, 1);
  // It still moves when the gain really has.
  const far = L.shelf(12.5, all, 5, from); assert.ok(far.list.some((x) => x.step.short === "Burger" && x.fill === 1) && far.list.some((x) => x.fill < 1));
  const back = L.shelf(0.02, all, 5, far.from); assert.equal(back.list[0].step, all[0]);
});

test("each price passed on the way up is something gained, and coming back down gains nothing", () => {
  assert.deepEqual(L.gained(0.9, 3.2, all).map((s) => s.short), ["Cookie", "Coffee", "Choc bar"]);
  assert.deepEqual(L.gained(3.2, 0.9, all), []); assert.deepEqual(L.gained(2, 2, all), []);
  assert.deepEqual(L.gained(-4, 0.12, all).map((s) => s.short), ["Candy"]);
});

test("it says it in words, the thing first and then what's next", () => {
  const w = (x) => L.words(x, all);
  assert.deepEqual(w(2.4), ["A cup of coffee", "60¢ more is a chocolate bar"]);
  assert.deepEqual(w(20), ["A meal from Subway", "$10 more is a large pizza"]);
  assert.deepEqual(w(101.5), ["A week of groceries", "$78.50 more is a pair of work boots"]);
  assert.deepEqual(w(0.04), ["Filling a piece of candy", "6¢ to go"]);
  assert.deepEqual(w(0), ["Nothing gained yet", "First up is a piece of candy, at 10¢"]);
  assert.deepEqual(w(-0.03), ["A little behind", "First up is a piece of candy, at 10¢"]);
  assert.deepEqual(w(-2.1), ["Down a cup of coffee", "These fill once you're ahead"]);
  assert.deepEqual(w(1e7), ["A house", ""]);
});

test("four fit on a phone: the last thing gained, the one filling and two ahead", () => {
  assert.deepEqual(L.shelf(2.4, all, 4).list.map((x) => x.step.short), ["Coffee", "Choc bar", "Ice cream", "Slice"]);
  let from = L.shelf(1.95, all, 4).from; const seen = new Set([from]);
  for (const x of [2.02, 1.97, 2.05]) { from = L.shelf(x, all, 4, from).from; seen.add(from); }
  assert.equal(seen.size, 1);
});
