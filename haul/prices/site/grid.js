/*
 * The grid: which tiles are on it, in what order, how big, and each one's own settings. Nothing here touches the page.
 *
 * A grid is never changed in place. Every step hands back a new one, so the old one is still there to go back to.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const Names = inNode ? require("./names.js") : root.Names;
  const real = new Set(Object.values(Names).flat().map((x) => x[0]));
  const MOST = 24; // tiles on one page
  const PINS = 11; // markets beyond the quick picks: Vembit is asked for 24 at most, twelve are the quick picks and one is at the top

  // ---------------------------------------------------------------- what a setting can be
  const one = (...l) => (v) => (l.includes(v) ? v : l[0]); // one of these, or the first
  const num = (d, lo, hi) => (v) => (typeof v === "number" && v >= lo && v <= hi ? v : d);
  const yes = (d) => (v) => (typeof v === "boolean" ? v : d);
  const words = (most) => (v) => (typeof v === "string" ? v.slice(0, most) : "");

  // ---------------------------------------------------------------- the tiles
  // sizes: columns by rows, its usual one first. mkt: "any" follows the top market or can be pinned to one, "own" starts on
  // one of its own, "top" is always about the top one, "none" isn't about a market. o: its own settings.
  const SIZES = { small: "Small", tall: "Tall", wide: "Wide", big: "Big", huge: "Extra big" };
  const GROUPS = [["watch", "Watch prices"], ["who", "See who's buying and selling"], ["plan", "Before you trade"], ["keep", "While you wait"], ["source", "How good the prices are"]];
  const KINDS = {
    price: { in: "watch", name: "Price", mkt: "own", why: "Another market's price, live, with its last hour. Tap it to put it at the top.", sizes: { small: [1, 2], wide: [2, 2] } },
    chart: { in: "watch", name: "Live chart", mkt: "any", why: "Every change over the last 15 seconds, minute or 5 minutes, with the reach of the fee marked.", sizes: { big: [2, 5], wide: [2, 4], huge: [2, 7] }, o: { span: one(60000, 15000, 300000) } },
    candles: { in: "watch", name: "Candles", mkt: "any", why: "The last few hours in bars of 1, 5 or 15 minutes or an hour, with two averages.", sizes: { big: [2, 5], wide: [2, 4], huge: [2, 7] }, o: { tf: one("5m", "1m", "15m", "1h"), avg: yes(true) } },
    movers: { in: "watch", name: "Movers", mkt: "none", why: "The coins that rose and fell the most in the last 15 minutes, hour or day.", sizes: { big: [2, 5], tall: [1, 5], wide: [2, 4] }, o: { win: one("15m", "1h", "1d") } },
    book: { in: "who", name: "Order book", mkt: "any", most: 3, why: "The orders waiting on Binance, and how much has to trade before a move covers the fee.", mb: 7, sizes: { tall: [1, 5], big: [2, 5] } },
    flow: { in: "who", name: "Buyers and sellers", mkt: "any", why: "How much is being bought and sold on Binance right now, and the biggest trades.", sizes: { tall: [1, 5], wide: [2, 3], big: [2, 5] }, o: { win: one(60000, 300000) } },
    room: { in: "plan", name: "Room for the fee", mkt: "any", why: "Whether the price is moving enough to beat Vembit's fee.", sizes: { wide: [2, 3], small: [1, 2] } },
    plan: { in: "plan", name: "Trade size", mkt: "any", why: "What to put in, what the fee takes, where to put the stop, and what it costs you if you're wrong.", sizes: { big: [2, 6] }, o: { bal: num(100, 0.01, 1e7), share: one(20, 5, 10, 50, 100), lev: one(10, 1, 2, 5, 20, 50, 100, 200, 500, 1000), side: one(1, -1), risk: one(50, 25, 100) } },
    jumps: { in: "plan", name: "Jumps", mkt: "none", once: true, why: "Coins that jumped alone: the short trade Haul's team makes, with its stop and where to buy back. Takes 2 MB to start.", mb: 1, sizes: { wide: [2, 4], big: [2, 6] }, o: { ring: yes(false) } },
    trades: { in: "keep", name: "Your trades", mkt: "none", once: true, why: "What's open in Haul: what each trade is worth right now, and how far it is from its stop and its target.", sizes: { wide: [2, 3] }, o: { ring: yes(false) } },
    desk: { in: "keep", name: "Trading Desk", mkt: "none", once: true, why: "What your bots have open on the Trading Desk, and your own paper trades there: what each is worth, and how far off its stop is.", sizes: { wide: [2, 3] }, o: { ring: yes(false) } },
    alert: { in: "keep", name: "Price alert", mkt: "any", why: "Rings and flashes when a price gets where you said. This page has to be open.", sizes: { small: [1, 2], wide: [2, 2] }, o: { to: num(0, 0, 1e9), up: yes(true), set: yes(false), hit: num(0, 0, 1e14) } },
    notes: { in: "keep", name: "Notes", mkt: "none", why: "Your plan, your rules, what you learned. Kept on this device.", sizes: { wide: [2, 2], small: [1, 2], tall: [1, 4], big: [2, 4] }, o: { text: words(4000) } },
    from: { in: "source", name: "Where it comes from", mkt: "top", once: true, why: "The price at Vembit, Binance and Coinbase side by side, and how late each one gets here.", sizes: { wide: [2, 3] } },
    log: { in: "source", name: "Every change", mkt: "any", why: "Every single change, with its time to the millisecond.", sizes: { wide: [2, 4], tall: [1, 5], big: [2, 6] } },
  };
  const START = ["chart", "room", "book", "flow", "plan", "candles", "jumps", "from", "log"];

  // ---------------------------------------------------------------- one tile, made right
  function made(id, kind, was = {}) {
    const d = KINDS[kind], o = {}, had = was.o && typeof was.o === "object" ? was.o : {};
    for (const k of Object.keys(d.o || {})) o[k] = d.o[k](had[k]);
    return { id, kind, size: Object.hasOwn(d.sizes, was.size) ? was.size : Object.keys(d.sizes)[0], sym: (d.mkt === "any" || d.mkt === "own") && real.has(was.sym) ? was.sym : "", o };
  }
  const next = (g) => Math.max(g.next || 1, ...g.tiles.map((t) => t.id + 1));
  const start = () => START.reduce((g, k) => add(g, k).g, { v: 1, next: 1, tiles: [] });

  // ---------------------------------------------------------------- changing it
  // Each hands back the new grid. If it can't be done, it's the same grid, and `no` says why.
  function add(g, kind) {
    if (!Object.hasOwn(KINDS, kind)) return { g };
    const d = KINDS[kind], n = g.tiles.filter((t) => t.kind === kind).length;
    if (d.once && n) return { g, no: "It's already there." };
    if (d.most && n >= d.most) return { g, no: "Three is the most of these this page can follow at once." };
    if (g.tiles.length >= MOST) return { g, no: `That's ${MOST} tiles, the most this page can keep up with. Take one off first.` };
    const id = next(g);
    return { g: { v: 1, next: id + 1, tiles: g.tiles.concat(made(id, kind)) }, id };
  }
  const drop = (g, id) => (g.tiles.some((t) => t.id === id) ? { v: 1, next: next(g), tiles: g.tiles.filter((t) => t.id !== id) } : g);
  function move(g, id, to) {
    const from = g.tiles.findIndex((t) => t.id === id), at = Math.max(0, Math.min(g.tiles.length - 1, to));
    if (from < 0 || from === at) return g;
    const l = g.tiles.slice(); l.splice(at, 0, l.splice(from, 1)[0]);
    return { v: 1, next: next(g), tiles: l };
  }
  // While one is being dragged: does it go after the tile under your finger, or before it? me, over: where they are on the page.
  // Two side by side go by left and right, the rest by up and down.
  const after = (me, over, x, y) => (me.top < over.bottom && over.top < me.bottom && (me.right <= over.left || over.right <= me.left) ? x > (over.left + over.right) / 2 : y > (over.top + over.bottom) / 2);
  function put(g, id, by, late) { const i = g.tiles.filter((t) => t.id !== id).findIndex((t) => t.id === by); return i < 0 ? g : move(g, id, i + (late ? 1 : 0)); }
  const set = (g, id, v) => ({ v: 1, next: next(g), tiles: g.tiles.map((t) => (t.id === id ? made(id, t.kind, { size: v.size === undefined ? t.size : v.size, sym: v.sym === undefined ? t.sym : v.sym, o: Object.assign({}, t.o, v.o) }) : t)) });
  const pins = (g) => [...new Set(g.tiles.map((t) => t.sym).filter(Boolean))];
  // Puts a tile on a market of its own. quick: the markets the page always follows, which are free.
  function pin(g, id, sym, quick) {
    const to = set(g, id, { sym });
    return pins(to).filter((s) => !quick.includes(s)).length > PINS ? { g, no: `That's ${PINS} markets besides the quick picks, the most this page can follow at once.` } : { g: to };
  }

  // ---------------------------------------------------------------- what was saved
  // It's only text that was lying around, so every piece is checked. Null means there's nothing here to use.
  function read(text) {
    let d = null; try { d = JSON.parse(text); } catch (e) { /* not a grid */ }
    if (!d || d.v !== 1 || !Array.isArray(d.tiles)) return null;
    const l = [], used = new Set(); let top = Number.isInteger(d.next) && d.next > 0 && d.next < 1e9 ? d.next : 1;
    for (const t of d.tiles) if (t && Number.isInteger(t.id) && t.id > 0 && t.id < 1e9) top = Math.max(top, t.id + 1);
    for (const t of d.tiles) {
      if (!t || typeof t !== "object" || !Object.hasOwn(KINDS, t.kind) || l.length >= MOST) continue;
      const k = KINDS[t.kind], n = l.filter((x) => x.kind === t.kind).length; if ((k.once && n) || (k.most && n >= k.most)) continue;
      const id = Number.isInteger(t.id) && t.id > 0 && t.id < 1e9 && !used.has(t.id) ? t.id : top++;
      used.add(id); l.push(made(id, t.kind, t));
    }
    return { v: 1, next: top, tiles: l };
  }

  const Grid = { MOST, PINS, SIZES, GROUPS, KINDS, start, read, add, drop, move, after, put, set, pin, pins };
  if (inNode) module.exports = Grid;
  else root.Grid = Grid;
})(typeof self !== "undefined" ? self : this);
