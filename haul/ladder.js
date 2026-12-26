/* What a gain would buy. Everyday things from a piece of candy up to a house, at rough prices, with your own goals slotted in among
   them, so a few dollars reads as a cup of coffee and every cent more fills something. No screen code in here, so it can be tested. */
(function (root) {
  "use strict";
  const T = (price, name, short, art) => ({ price, name, short, art });
  const THINGS = [
    T(0.1, "a piece of candy", "Candy", "candy"), T(0.25, "a gumball", "Gumball", "gum"), T(0.5, "a lollipop", "Lollipop", "pop"), T(1, "a cookie", "Cookie", "cookie"),
    T(2, "a cup of coffee", "Coffee", "cup"), T(3, "a chocolate bar", "Choc bar", "bar"), T(5, "an ice cream cone", "Ice cream", "cone"), T(8, "a slice of pizza and a drink", "Slice", "slice"),
    T(12, "a burger and fries", "Burger", "burger"), T(20, "a meal from Subway", "Subway", "sub"), T(30, "a large pizza", "Pizza", "pizza"), T(45, "a haircut", "Haircut", "scissors"),
    T(70, "a tank of gas", "Gas", "pump"), T(100, "a week of groceries", "Groceries", "bag"), T(180, "a pair of work boots", "Boots", "boot"), T(300, "a cordless drill set", "Drill set", "drill"),
    T(800, "a set of tires", "Tires", "wheel"), T(1300, "a new phone", "Phone", "phone"), T(2000, "a week in the sun", "Sun trip", "trip"), T(5000, "a utility trailer", "Trailer", "trailer"),
    T(12000, "an older used car", "Used car", "car"), T(35000, "a good used truck", "Truck", "truck"), T(75000, "a new truck", "New truck", "truck"), T(250000, "a cottage", "Cottage", "cottage"), T(700000, "a house", "House", "house"),
  ];
  const KEEP = new Set([2, 20]); // the owner's own examples: these two always stay
  // Drawings, 100 wide and 70 high, with where each one starts and ends from the top, so a half-paid thing is lit to half its own
  // height. Where two shapes overlap, the overlap is cut out.
  const A = (top, foot, d) => ({ top, foot, d });
  const ART = {
    candy: A(17, 53, "M33 35a17 17 0 1 0 34 0 17 17 0 1 0-34 0zM30 33L8 17l5 18-5 18 22-16zM70 33l22-16-5 18 5 18-22-16zM43 22l7-3-7 31-6-5zM56 20l6 5-7 26-7 1z"),
    gum: A(4, 68, "M28 26a22 22 0 1 0 44 0 22 22 0 1 0-44 0zM37 22a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0zM50 17a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0zM43 34a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0zM56 30a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0zM36 49h28l7 19H29zM45 55h10v8H45z"),
    pop: A(2, 69, "M28 24a22 22 0 1 0 44 0 22 22 0 1 0-44 0zM35 25c0-9 7-15 15-15 9 0 14 6 14 13 0 6-4 11-11 11-5 0-9-4-9-8s3-7 7-7c3 0 5 2 5 5h-4c0-1-1-1-2-1-2 0-3 1-3 3s2 4 5 4c4 0 7-3 7-7 0-5-4-9-9-9-6 0-10 5-10 11 0 4 1 7 3 10l-4 2c-3-3-4-7-4-12zM47 48h6v21h-6z"),
    cookie: A(5, 65, "M50 5a30 30 0 1 0 30 31c-5 1-9-1-11-5-6 1-10-4-9-10-6-2-10-8-10-16zM36 24a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0zM29 41a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0zM47 38a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0zM42 54a4 4 0 1 0 8 0 4 4 0 1 0-8 0zM60 50a4 4 0 1 0 8 0 4 4 0 1 0-8 0z"),
    cup: A(2, 68, "M34 2h32l3 8h4v7H27v-7h4zM29 20h42l-6 48H35zM33 32l2 18h30l2-18z"),
    bar: A(12, 60, "M10 12h34l6 6-6 6 6 6-6 6 6 6-6 6 6 6-6 6H10zM54 12h16v20H54zM74 12h16v20H74zM54 36h16v24H54zM74 36h16v24H74z"),
    cone: A(2, 69, "M50 2c12 0 21 9 21 19 4 1 6 4 6 7 0 4-3 6-7 6H30c-4 0-7-2-7-6 0-3 2-6 6-7 0-10 9-19 21-19zM32 38h36L50 69zM41 42l4 8 5-8zM51 42l5 8 4-8zM46 52l4 8 4-8z"),
    slice: A(5, 69, "M10 14c24-12 56-12 80 0l-4 10c-22-10-50-10-72 0zM17 28c20-8 46-8 66 0L50 69zM35 36a5 5 0 1 0 10 0 5 5 0 1 0-10 0zM56 34a5 5 0 1 0 10 0 5 5 0 1 0-10 0zM46 50a5 5 0 1 0 10 0 5 5 0 1 0-10 0z"),
    burger: A(4, 68, "M16 28C16 12 32 4 50 4s34 8 34 24zM12 33h76v5c-5 0-6 5-11 5s-6-5-11-5-6 5-11 5-6-5-11-5-6 5-11 5-6-5-11-5-5 3-10 3zM16 47h68v7H16zM16 58h68c0 6-4 10-10 10H26c-6 0-10-4-10-10zM36 16l6-3 2 3-6 3zM50 12h7v3h-7zM62 16l2-3 6 4-2 3z"),
    sub: A(14, 60, "M4 34c0-14 10-20 22-20h48c12 0 22 6 22 20zM2 38h96v4c-5 0-6 5-12 5s-7-5-12-5-6 5-12 5-7-5-12-5-6 5-12 5-7-5-12-5-6 5-12 5-7-5-12-5zM5 51h90c0 7-6 9-14 9H19c-8 0-14-2-14-9zM27 20l9 10h5l-9-10zM44 20l9 10h5l-9-10zM61 20l9 10h5l-9-10z"),
    pizza: A(3, 67, "M18 35a32 32 0 1 0 64 0 32 32 0 1 0-64 0zM24 35a26 26 0 1 0 52 0 26 26 0 1 0-52 0zM52 33V11a24 24 0 0 1 22 22zM48 33H26a24 24 0 0 1 22-22zM48 37v22a24 24 0 0 1-22-22zM52 37h22a24 24 0 0 1-22 22zM58 24a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0zM35 24a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0zM35 46a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0zM58 46a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0-7 0z"),
    scissors: A(6, 64, "M12 18a12 12 0 1 0 24 0 12 12 0 1 0-24 0zM18 18a6 6 0 1 0 12 0 6 6 0 1 0-12 0zM12 52a12 12 0 1 0 24 0 12 12 0 1 0-24 0zM18 52a6 6 0 1 0 12 0 6 6 0 1 0-12 0zM36 21l12 8 34-20c4-2 8-2 11 1L38 47l-6-6 9-6-11-7zM56 39l37 21c-3 3-7 3-11 1L50 43z"),
    pump: A(4, 68, "M22 4h36a4 4 0 0 1 4 4v52h4v8H14v-8h4V8a4 4 0 0 1 4-4zM26 12v18h28V12zM66 34h4c4 0 7 3 7 7v13a3 3 0 0 0 6 0V26l-9-9 5-5 11 12v30a10 10 0 0 1-20 0V41h-4z"),
    bag: A(1, 69, "M22 26h56l4 43H18zM30 22C27 10 32 2 42 1c3 8 2 15-3 21zM46 22V8c0-7 11-7 11 0v14zM61 22l9-17 7 4-7 13zM38 34h24v6H38z"),
    boot: A(3, 68, "M26 3h32v25c0 5 3 7 9 9 11 3 21 7 21 17v3H26zM24 60h66v8H24zM46 12h12v4H46zM46 20h12v4H46zM48 28h12v4H48z"),
    drill: A(11, 68, "M8 11h50l7 5v13l-7 5H36l-6 21H15l5-21H8zM67 18h9v9h-9zM78 21h19v3H78zM6 57h33v11H6zM16 17h3v11h-3zM23 17h3v11h-3zM30 17h3v11h-3z"),
    wheel: A(2, 68, "M17 35a33 33 0 1 0 66 0 33 33 0 1 0-66 0zM27 35a23 23 0 1 0 46 0 23 23 0 1 0-46 0zM47 33V15a20 20 0 0 0-16 11zM53 33V15a20 20 0 0 1 16 11zM44 38l-15 7a20 20 0 0 0 15 10zM56 38l15 7a20 20 0 0 1-15 10zM45 35a5 5 0 1 0 10 0 5 5 0 1 0-10 0z"),
    phone: A(4, 66, "M34 4h32v62H34zM38 10h24v44H38zM47 60a3 3 0 1 0 6 0 3 3 0 1 0-6 0z"),
    trip: A(12, 54, "M6 40l10-3 9 6 18-5L24 14l8-2 27 21 19-6c9-3 15 3 6 8L30 53c-8 2-13 0-16-4z"),
    trailer: A(14, 64, "M4 14h6v22h54V14h6v26h24v6H70v6H51a12 12 0 0 0-24 0H4zM16 14h6v18h-6zM28 14h6v18h-6zM40 14h6v18h-6zM52 14h6v18h-6zM29 54a10 10 0 1 0 20 0 10 10 0 1 0-20 0zM35 54a4 4 0 1 0 8 0 4 4 0 1 0-8 0z"),
    car: A(19, 56, "M6 48V38l12-4 14-15h30l16 15 14 4v10h-8a8 8 0 0 1-16 0H32a8 8 0 0 1-16 0zM30 34h38L58 24H37z"),
    truck: A(12, 60, "M3 30h43V12h22l14 18 15 4v16h-8a11 11 0 0 0-22 0H35a11 11 0 0 0-22 0H3zM52 18v12h22L65 18zM15 51a9 9 0 1 0 18 0 9 9 0 1 0-18 0zM20 51a4 4 0 1 0 8 0 4 4 0 1 0-8 0zM69 51a9 9 0 1 0 18 0 9 9 0 1 0-18 0zM74 51a4 4 0 1 0 8 0 4 4 0 1 0-8 0z"),
    cottage: A(2, 68, "M50 2l34 60h8v6H8v-6h8zM50 22L37 44h26zM42 50v12h16V50z"),
    house: A(5, 66, "M50 5l42 30-5 6-5-3v28H18V38l-5 3-5-6zM42 44h16v22H42z"),
  };

  // What the screen shows is what counts: from ten cents up, amounts are read to the cent.
  const cents = (x) => (Math.abs(x) < 0.0995 ? x : Math.round(x * 100) / 100);
  const money = (x) => { const c = Math.max(0.01, Math.round(x * 100) / 100); return c < 1 ? `${Math.round(c * 100)}¢` : "$" + c.toLocaleString(undefined, c % 1 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 }); };
  const cap = (s) => s[0].toUpperCase() + s.slice(1);

  // The whole ladder: everyday things with the goals in among them. A goal stands in for a thing that costs about the same.
  function steps(goals, called) {
    const own = (goals || []).filter((g) => g && g.price > 0 && isFinite(g.price)).map((g) => ({ price: +g.price, name: called ? called(g.name) : g.name, short: g.name, goal: g }));
    return THINGS.filter((t) => KEEP.has(t.price) || !own.some((g) => Math.abs(g.price / t.price - 1) <= 0.1)).concat(own).sort((a, b) => a.price - b.price);
  }
  const reached = (x, L) => { let i = -1; while (i + 1 < L.length && L[i + 1].price <= x) i++; return i; }; // the dearest one this much covers
  // Where a gain stands: the dearest thing it covers, the next one up, how full that is and what's left to go. Behind, what's been lost.
  function at(x, L) {
    const v = cents(x), i = reached(v, L), next = L[i + 1] || null, j = v < 0 ? reached(-v, L) : -1;
    return { got: i < 0 ? null : L[i], next, part: next ? Math.max(0, v) / next.price : 1, left: next ? Math.round((next.price - Math.max(0, v)) * 100) / 100 : 0, lost: j < 0 ? null : L[j] };
  }
  // The few to show, each filled by its own share. It only slides along when the one filling is about to leave it, so a gain that
  // hovers around a price doesn't shuffle them. from: where it stood last time.
  function shelf(x, L, n, from) {
    const v = Math.max(0, cents(x)), c = Math.min(L.length - 1, reached(v, L) + 1), end = Math.max(0, L.length - n);
    const i = from >= 0 && c - from >= 1 && c - from <= n - 2 ? Math.min(from, end) : Math.max(0, Math.min(end, c - Math.min(2, n - 3)));
    return { from: i, list: L.slice(i, i + n).map((step) => ({ step, fill: Math.min(1, v / step.price) })) };
  }
  const gained = (a, b, L) => { const lo = cents(a), hi = cents(b); return L.filter((s) => s.price > lo && s.price <= hi); };
  function words(x, L) { // the thing, then what's next
    const v = cents(x), a = at(x, L), first = `First up is ${L[0].name}, at ${money(L[0].price)}`;
    if (v < 0) return a.lost ? [`Down ${a.lost.name}`, "These fill once you're ahead"] : ["A little behind", first];
    if (a.got) return [cap(a.got.name), a.next ? `${money(a.left)} more is ${a.next.name}` : ""];
    return v > 0 ? [`Filling ${a.next.name}`, `${money(a.left)} to go`] : ["Nothing gained yet", first];
  }

  const Ladder = { THINGS, ART, steps, at, shelf, gained, words, money };
  if (typeof module !== "undefined" && module.exports) module.exports = Ladder; else root.Ladder = Ladder;
})(typeof self !== "undefined" ? self : this);
