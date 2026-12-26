/*
 * The Jumps tile's rule. A lone coin that jumps while the rest of the market is calm usually gives some of it back, so Haul's
 * team sells it short and buys back in thirds. team.js is Haul's own, letter for letter. This lines up the bars, finds the
 * last day's jumps the way the team does, and follows each one to where it would have got out. Numbers in, numbers out.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const T = inNode ? require("./team.js") : root.Team;
  const { Q, LIM, RULES, WARM } = T, IDS = T.ORDER.filter((id) => RULES[id].fam === "jump"); // Q: a quarter-hour. Bars are numbered from 1970, so the same number is the same quarter-hour for every coin
  const FIRST = 330, KEEP = 400, DAY = 96; // bars to begin with, bars kept, bars in a day
  const ENOUGH = 40; // coins it takes to say whether the whole market is calm
  const end = (c) => c.q0 + c.c.length - 1;

  // ---------------------------------------------------------------- the bars
  // x: Vembit sells a few coins by the thousand. v: dollars traded.
  const rows = (list, x) => (Array.isArray(list) ? list : []).filter(Array.isArray).map((r) => ({ q: Math.round(r[0] / Q), o: r[1] * x, h: r[2] * x, l: r[3] * x, c: r[4] * x, v: r[5] * r[4] || 0 })).filter((b) => b.q > 0 && b.o > 0 && b.h > 0 && b.l > 0 && b.c > 0);
  // Puts new bars onto a coin's, and hands the coin back. L: the last quarter-hour that was over when they were asked for. The one after it is still going, so it's kept apart.
  function join(c, fresh, L) {
    const push = (b) => { c.o.push(b.o); c.h.push(b.h); c.l.push(b.l); c.c.push(b.c); c.v.push(b.v); }, flat = () => { const p = c.c[c.c.length - 1]; push({ o: p, h: p, l: p, c: p, v: 0 }); };
    let cur = null;
    for (const b of fresh) {
      if (b.q > L) { if (b.q === L + 1) cur = b; continue; }
      if (!c || b.q > end(c) + KEEP) c = { q0: b.q, o: [], h: [], l: [], c: [], v: [], cur: null };
      while (c.c.length && end(c) < b.q - 1) flat(); // nothing traded
      const i = b.q - c.q0; if (i === c.c.length) push(b); else if (i >= 0) { c.o[i] = b.o; c.h[i] = b.h; c.l[i] = b.l; c.c[i] = b.c; c.v[i] = b.v; }
    }
    if (!c || !c.c.length) return null;
    while (end(c) < L) flat();
    const k = c.c.length - KEEP; if (k > 0) { for (const f of ["o", "h", "l", "c", "v"]) c[f] = c[f].slice(k); c.q0 += k; }
    c.cur = cur; return c;
  }

  // ---------------------------------------------------------------- finding them
  // "Usual" is an average that starts from nothing, so on a few days of bars it comes out low and everything looks odder than it is.
  // This puts it where it would be with years of them, which is how the rule was tested. n: how many it's been fed.
  const fair = (z, n) => z * Math.sqrt(1 - Math.pow(0.5, n / DAY));
  function find(coins, L) {
    const level = [...coins].filter(([, c]) => c && end(c) === L && c.c.length > WARM + 20), calm = new Set(T.CALM), main = level.filter(([s]) => calm.has(s));
    if (main.length < ENOUGH) return { list: [], calm: null, way: 0, judged: 0, L };
    const q0 = Math.min(...level.map(([, c]) => c.q0)), n = L - q0 + 1, mid = {}, went = {};
    for (const id of IDS) {
      const w = RULES[id].w; went[id] = new Map(level.map(([s, c]) => [s, T.moves(c.c, w)]));
      mid[id] = T.middle(main.map(([s, c]) => { const r = new Float64Array(n); r.set(went[id].get(s).r, c.q0 - q0); return r; })).map((z, i) => fair(z, i - w));
    }
    const sums = new Map(level.map(([s, c]) => { const l = new Float64Array(c.v.length + 1); c.v.forEach((v, i) => { l[i + 1] = l[i] + v; }); return [s, l]; })), usd = (s, i) => { const k = Math.min(480, i + 1), l = sums.get(s); return ((l[i + 1] - l[i + 1 - k]) / k) * DAY; }; // dollars a day
    const list = [], last = {}, held = (s, c, q) => list.some((j) => { if (j.s !== s) return false; const f = fate(j, c); return f.open || f.until > q; }); // the team never sells a coin it's already in
    for (let q = Math.max(q0 + WARM, L - DAY - LIM.hold - LIM.rest); q <= L; q++) for (const id of IDS) for (const [s, c] of level) {
      const i = q - c.q0, w = RULES[id].w; if (i <= WARM + w) continue; const { r, z } = went[id].get(s); if (!(r[i] >= LIM.least && z[i] >= LIM.odd)) continue;
      const d = T.jump({ r: r[i], z: fair(z[i], i - w), mz: mid[id][q - q0], usd: usd(s, i) }), k = id + s; if (!d || q - last[k] < LIM.rest) continue; last[k] = q; if (held(s, c, q)) continue;
      const entry = i + 1 < c.o.length ? c.o[i + 1] : c.cur ? c.cur.o : c.c[i]; list.push({ s, id, q, at: (q + 1) * Q, say: RULES[id].say, move: d.move, z: d.w, entry, stop: d.stop, sl: entry * (1 + d.stop), tps: d.tgs.map((g) => entry * (1 - g)) });
    }
    // calm: over all four lengths of time. Each jump is only held to its own.
    const now = IDS.map((id) => mid[id][n - 1]).filter(isFinite), far = now.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
    return { list: list.filter((j) => j.q > L - DAY).sort((a, b) => b.q - a.q || b.z - a.z), calm: now.length ? Math.abs(far) < LIM.calm : null, way: Math.sign(far), judged: level.length, L };
  }

  // ---------------------------------------------------------------- what became of one
  // Bar by bar. When one bar touched the stop and a target, the stop counts, because nobody can say which came first.
  // outs: the price each third went out at. got: what the whole trade made with no leverage, after Vembit's fee, with what's still in at the price now.
  function fate(j, c) {
    const last = end(c), outs = []; let left = j.tps, how = "", until = 0, now = j.entry;
    for (let q = j.q + 1; q <= last + 1 && left.length; q++) {
      const i = q - c.q0, b = q <= last ? { o: c.o[i], h: c.h[i], l: c.l[i], c: c.c[i] } : c.cur; if (!b || !(b.c > 0)) break; now = b.c;
      if (b.h >= j.sl) { outs.push(...left.map(() => Math.max(j.sl, b.o))); left = []; how = "stop"; }
      else {
        for (const p of left) if (b.l <= p) outs.push(p); left = left.filter((p) => b.l > p); if (!left.length) how = "target";
        else if (q <= last && q >= j.q + LIM.hold) { outs.push(...left.map(() => b.c)); left = []; how = "time"; }
      }
      if (how) until = q;
    }
    return { open: !!left.length, parts: j.tps.length - left.length, outs, how, until, now, got: outs.concat(left.map(() => now)).reduce((a, p) => a + 1 - p / j.entry, 0) / j.tps.length - T.FEE };
  }

  const Jumps = { Q, FIRST, ALL: T.ALL, end, rows, join, find, fate };
  if (inNode) module.exports = Jumps;
  else root.Jumps = Jumps;
})(typeof self !== "undefined" ? self : this);
