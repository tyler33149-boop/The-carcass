/*
 * The city's rules: where things stand, how people get around, what you can build and how a race is run.
 * No drawing here (see city.js), and nothing that can reach an account.
 * Bearings start at north and go clockwise. x is east, z is south. One unit is about a metre.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const Learn = inNode ? require("./learn.js") : root.Learn;
  const Deck = inNode ? require("./deck.js") : root.Deck;

  const R = { plaza: 9, civic: 17, inner: 25, market: 36, outer: 48, edge: 80 }, ROAD = 2.2, SPOKE = 1.6, CELL = 2, GIFT = 100, MOST = 300;
  const at = (deg, r) => [Math.sin(deg * Math.PI / 180) * r, -Math.cos(deg * Math.PI / 180) * r];

  const CIVIC = [
    { id: "hall", name: "Town Hall", sub: "Leaderboard and promotions" },
    { id: "school", name: "The School", sub: "What past trades taught" },
    { id: "arena", name: "Arena", sub: "Race the agents" },
    { id: "forge", name: "Bot Forge", sub: "Make a new bot" },
    { id: "trophy", name: "Trophy Hall", sub: "Your badges" },
    { id: "yard", name: "Builder's Yard", sub: "Build your own city" },
    { id: "cards", name: "Card Room", sub: "Your next move" },
    { id: "factory", name: "Factory", sub: "Nightly bot tests" },
  ].map((p, i) => { const [x, z] = at(i * 45, R.civic), [dx, dz] = at(i * 45, 22.3); return Object.assign(p, { type: "civic", deg: i * 45, x, z, r: 4.4, door: [dx, dz], face: Math.atan2(x, z) }); });
  const MARKETS = Deck.MARKETS.map((m, i) => { const [x, z] = at(i * 45, R.market), [dx, dz] = at(i * 45, 28.3); return { id: m.symbol, name: m.name, type: "market", deg: i * 45, x, z, r: 5.6, door: [dx, dz], face: Math.atan2(-x, -z) }; });
  const PLACES = CIVIC.concat(MARKETS), place = (id) => PLACES.find((p) => p.id === id);

  // ---------------------------------------------------------------- getting around: two ring roads and eight avenues
  const NODES = [], LINKS = [];
  for (let i = 0; i < 16; i++) { NODES.push(at(i * 22.5, R.inner)); }
  for (let i = 0; i < 16; i++) { NODES.push(at(i * 22.5, R.outer)); }
  for (let i = 0; i < 8; i++) NODES.push(at(i * 45 + 22.5, R.plaza - 1.5));
  for (let i = 0; i < 16; i++) { LINKS.push([i, (i + 1) % 16], [16 + i, 16 + (i + 1) % 16]); if (i % 2) LINKS.push([i, 16 + i], [i, 32 + (i - 1) / 2]); }
  for (let i = 0; i < 8; i++) LINKS.push([32 + i, 32 + (i + 1) % 8]);
  const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const near = (p) => { let k = 0; NODES.forEach((n, i) => { if (gap(p, n) < gap(p, NODES[k])) k = i; }); return k; };
  function route(from, to) {
    const a = near(from), b = near(to), dist = NODES.map(() => Infinity), prev = [], open = new Set(NODES.keys());
    dist[a] = 0;
    while (open.size) {
      let u = -1; for (const i of open) if (u < 0 || dist[i] < dist[u]) u = i;
      open.delete(u); if (u === b) break;
      for (const [p, q] of LINKS) { const v = p === u ? q : q === u ? p : -1; if (v < 0) continue; const d = dist[u] + gap(NODES[u], NODES[v]); if (d < dist[v]) { dist[v] = d; prev[v] = u; } }
    }
    const path = []; for (let k = b; k !== undefined; k = prev[k]) path.unshift(NODES[k]);
    return path.concat([to]);
  }

  // ---------------------------------------------------------------- building
  // w, d: footprint in cells. solid: people walk round it.
  const SHOP = {
    path: { name: "Path", cost: 2, w: 1, d: 1 }, flowers: { name: "Flowers", cost: 5, w: 1, d: 1 }, tree: { name: "Tree", cost: 5, w: 1, d: 1, solid: true },
    lamp: { name: "Street lamp", cost: 10, w: 1, d: 1, solid: true }, bench: { name: "Bench", cost: 10, w: 1, d: 1, solid: true }, pond: { name: "Pond", cost: 30, w: 3, d: 3, solid: true },
    house: { name: "House", cost: 40, w: 3, d: 3, solid: true }, cafe: { name: "Café", cost: 60, w: 3, d: 3, solid: true }, bull: { name: "Bull statue", cost: 80, w: 2, d: 2, solid: true },
    mill: { name: "Windmill", cost: 100, w: 3, d: 3, solid: true }, tower: { name: "Office tower", cost: 150, w: 3, d: 3, solid: true }, wheel: { name: "Big wheel", cost: 250, w: 5, d: 3, solid: true },
  };
  const foot = (it) => { const s = SHOP[it.k], turn = it.r % 2; return { w: (turn ? s.d : s.w) * CELL, d: (turn ? s.w : s.d) * CELL }; };
  const snap = (v, size) => (size / CELL) % 2 ? Math.round((v - CELL / 2) / CELL) * CELL + CELL / 2 : Math.round(v / CELL) * CELL;
  const snapTo = (k, x, z, r) => { const f = foot({ k, r }); return { k, x: snap(x, f.w), z: snap(z, f.d), r }; };
  const good = (it) => it && SHOP[it.k] && Number.isFinite(it.x) && Number.isFinite(it.z) && [0, 1, 2, 3].includes(it.r);
  const clean = (list) => (Array.isArray(list) ? list : []).filter(good).slice(0, MOST).map(({ k, x, z, r }) => ({ k, x, z, r }));
  const spent = (items) => items.reduce((s, it) => s + SHOP[it.k].cost, 0);
  const coins = (points, items) => GIFT + points - spent(items);

  // Why something can't stand here, or null. skip: the item being moved.
  function blocked(items, it, skip) {
    const f = foot(it), hw = f.w / 2 - 0.05, hd = f.d / 2 - 0.05, pts = [];
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) pts.push([it.x - hw + i / 4 * 2 * hw, it.z - hd + j / 4 * 2 * hd]);
    for (const p of pts) {
      const r = Math.hypot(p[0], p[1]);
      if (r > R.edge - 1) return "That's off the island.";
      if (r < R.plaza + 1) return "The plaza stays clear.";
      if (Math.abs(r - R.inner) < ROAD || Math.abs(r - R.outer) < ROAD) return "That's on the road.";
      if (r < R.outer) { const deg = (Math.atan2(p[0], -p[1]) * 180 / Math.PI + 360) % 45 - 22.5; if (Math.abs(Math.sin(deg * Math.PI / 180) * r) < SPOKE) return "That's on the road."; }
      for (const q of PLACES) if (gap(p, [q.x, q.z]) < q.r + 0.4 || gap(p, q.door) < 1.4) return `${q.name} is in the way.`;
    }
    for (const o of items) { if (o === skip) continue; const g = foot(o); if (Math.abs(o.x - it.x) < (f.w + g.w) / 2 - 0.1 && Math.abs(o.z - it.z) < (f.d + g.d) / 2 - 0.1) return `Your ${SHOP[o.k].name.toLowerCase()} is in the way.`; }
    return null;
  }
  function add(items, it, points, skip) {
    const why = blocked(items, it, skip); if (why) throw new Error(why);
    if (skip) return items.map((o) => (o === skip ? it : o));
    if (items.length >= MOST) throw new Error(`The city is full at ${MOST} things. Remove something first.`);
    const short = SHOP[it.k].cost - coins(points, items); if (short > 0) throw new Error(`You need ${short} more coin${short === 1 ? "" : "s"}.`);
    return items.concat(it);
  }

  // Where feet can go: slides round anything solid.
  function step(items, x, z, me = 0.5) {
    const push = (cx, cz, r) => { const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz), min = r + me; if (d < min) { const k = d > 1e-6 ? min / d : 0; x = d > 1e-6 ? cx + dx * k : cx + min; z = d > 1e-6 ? cz + dz * k : cz; } };
    for (let i = 0; i < 2; i++) {
      push(0, 0, 3.2);
      for (const p of PLACES) push(p.x, p.z, p.r);
      for (const o of items) if (SHOP[o.k].solid) { const f = foot(o); push(o.x, o.z, Math.min(f.w, f.d) / 2 * 0.8); }
    }
    const r = Math.hypot(x, z); if (r > R.edge - 1.5) { x *= (R.edge - 1.5) / r; z *= (R.edge - 1.5) / r; }
    return [x, z];
  }

  // ---------------------------------------------------------------- races: each agent's practice balance over the same past prices
  function race(bars, ids, steps = 60) {
    const from = bars[50].t, to = bars[bars.length - 1].t;
    const runners = ids.map((id) => {
      const trades = Learn.practice(bars, [{ id }], 1), path = [];
      for (let i = 0; i <= steps; i++) { const t = from + (to - from) * i / steps; path.push(Math.round(trades.filter((x) => x.closeT <= t).reduce((s, x) => s + x.r * 10, 0) * 100) / 100); }
      return { id, path, end: path[steps], trades: trades.length };
    });
    const best = Math.max(...runners.map((r) => r.end)), first = runners.filter((r) => r.end === best);
    return { runners, winner: first.length === 1 ? first[0].id : null, from, to };
  }

  const floors = (symbol, plays) => 4 + Math.min(10, plays.filter((p) => p.symbol === symbol).length);
  // Who stands where. Bots work at their market, rest in the plaza when paused, and wait by the Forge as drafts.
  const post = (b) => (b.status === "paper" || b.status === "live" || b.status === "running" ? (place(b.slug) ? b.slug : "factory") : b.status === "draft" || b.status === "stopped" ? "forge" : "plaza");

  const Town = { R, CIVIC, MARKETS, PLACES, SHOP, CELL, GIFT, MOST, NODES, LINKS, at, gap, place, route, foot, snapTo, clean, spent, coins, blocked, add, step, race, floors, post };
  if (inNode) module.exports = Town; else root.Town = Town;
})(typeof self !== "undefined" ? self : this);
