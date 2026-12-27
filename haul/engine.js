/* The engine room. It reads each market's candles, steps through every finished quarter-hour in order, and tells the app when
   the team gets in or out. Three things keep it honest and quick:
   - A step only ever sees candles that had finished by then, so time nobody was watching is played through as it really went.
   - Every market keeps its own place in the queue. One slow market never holds up the rest, and closing the app halfway
     neither repeats a trade nor skips one.
   - It asks for as little as it can: the main markets each quarter-hour, and any other market only when it could have jumped.
   Everything outside (the clock, the prices, the account) is handed in, so all of it can be tested.
   With real money (io.real) Vembit closes a trade at its stop or its target by itself, whoever is watching, so the candles never close one
   here. The engine still finds the trades and still moves the stops. */
(function (root) {
  "use strict";
  const T = typeof module !== "undefined" && module.exports ? require("./team.js") : root.Team;
  const { Q, RULES, ORDER, LIM, WARM } = T;
  const SETTLE = 2500; // how long after the quarter-hour its candle is taken as final
  const LATE = 75000; // sooner than this a trade goes in at the price now; later, at the price it would have had
  const SEEN = 50000; // an open trade nobody has looked at for this long needs its candles
  const WAIT = 25000; // a read that takes longer than this is given up on, so it can't hold up the others
  const BASE = 400, FULL = 500, CATCH = 192, KEEP = 1000, MOST = 4, GAP = 550;
  const ENOUGH = 40; // markets it takes to say whether the whole market is calm
  const RANGE = 0.05, DAYQ = 76; // the ticker's 24-hour range rules a jump out for anything in the last 19 hours
  const famOf = (id) => (id[0] === "j" ? "j" : id === "b16" ? "s" : "b"); // s: needs four-hour candles, which take longer to read
  const JUMPS = ORDER.filter((id) => id[0] === "j"), QUICK = ORDER.filter((id) => famOf(id) === "b");

  function make(io, opts = {}) {
    const C = new Map(), bad = new Map(), wide = new Map(), flying = new Map();
    const main = new Set(T.UNI), calmSet = opts.calm || T.CALM;
    let mid = null, nextAt = 0, gap = GAP, ready = false, past = [];

    const lastQ = (at = io.now()) => Math.floor((at - SETTLE) / Q) - 1;
    const end = (c) => c.q0 + c.c.length - 1;
    const ours = (t) => !!(t.r && t.r.v === 7 && RULES[t.r.rule]);
    const real = () => !!(io.real && io.real());
    const mineOn = (s) => io.open().filter((t) => t.symbol === s && ours(t));

    // ---- how far each market has been played through, for each kind of rule
    const team = () => { const t = io.team(); t.did = t.did || {}; t.last = t.last || {}; t.rules = t.rules || {}; return t; };
    const book = (f) => { const t = team(); return (t.did[f] = t.did[f] || { at: t.from === undefined ? lastQ() - 1 : t.from, x: {} }); };
    const done = (f, s) => { const b = book(f); return b.x[s] === undefined ? b.at : b.x[s]; };
    const did = (f, s, q) => { book(f).x[s] = q; };
    // Once nearly everything is level, only the markets that aren't are written down.
    function tidy() {
      const L = lastQ(), t = team();
      for (const f of ["j", "b", "s"]) {
        const b = book(f), names = f === "j" ? io.list() : io.list().filter((s) => main.has(s)), late = names.filter((s) => done(f, s) !== L);
        if (late.length > names.length / 2) continue;
        b.x = Object.fromEntries(late.map((s) => [s, done(f, s)]));
        b.at = L;
      }
      for (const k in t.last) if (L - t.last[k] > LIM.rest + CATCH) delete t.last[k];
    }
    const active = (id, q) => { const t = team(), r = t.rules[id]; return io.money().on && T.owner(id) < (t.size || 4) && !(r && r.sit > q); };

    // ---- candles
    // sent: when they were asked for. A quarter-hour still running then isn't a finished candle, however late the answer comes.
    function put(s, list, asked, sent) {
      const L = lastQ(sent), bars = [], old = C.get(s);
      let cur = null;
      for (const b of list) {
        if (!(b.c > 0)) continue;
        const q = Math.round(b.t / Q), x = { q, o: b.o, h: b.h, l: b.l, c: b.c, v: (b.v || 0) * b.c };
        if (q > L) { if (q === Math.floor(sent / Q)) cur = x; continue; }
        const p = bars[bars.length - 1];
        if (p && q <= p.q) continue;
        for (let g = p ? p.q + 1 : q; g < q; g++) bars.push({ q: g, o: p.c, h: p.c, l: p.c, c: p.c, v: 0 }); // nothing traded
        bars.push(x);
      }
      if (!bars.length) return null;
      let c = old;
      if (!c || bars[0].q > end(c) + 1 || bars[0].q < c.q0) { c = { s, q0: bars[0].q, o: [], h: [], l: [], c: [], v: [], ver: old ? old.ver : 0, slow: old ? old.slow : null, young: bars.length < asked - 2 }; C.set(s, c); }
      for (const b of bars) { const i = b.q - c.q0; c.o[i] = b.o; c.h[i] = b.h; c.l[i] = b.l; c.c[i] = b.c; c.v[i] = b.v; }
      c.real = bars[bars.length - 1].q;
      c.cur = cur; c.sent = sent;
      if (cur) { c.rq = cur.q; c.ro = cur.o; c.rh = cur.h; c.rl = cur.l; c.rc = cur.c; }
      trim(c);
      return c;
    }
    function trim(c) { const k = c.c.length - (opts.keep || KEEP); if (k > 0) { for (const f of ["o", "h", "l", "c", "v"]) c[f] = c[f].slice(k); c.q0 += k; } c.ver++; }
    const memo = (c, k, make1) => { const m = (c.memo = c.memo || {}); if (!m[k] || m[k].ver !== c.ver) m[k] = { ver: c.ver, x: make1() }; return m[k].x; };
    const movesOf = (c, w) => memo(c, "m" + w, () => T.moves(c.c, w));
    // Dollars traded a day, over up to the last five days.
    function dollars(c, i) {
      const sum = memo(c, "usd", () => { const s = new Float64Array(c.v.length + 1); for (let k = 0; k < c.v.length; k++) s[k + 1] = s[k] + (c.v[k] || 0); return s; }), n = Math.min(480, i + 1);
      return n < WARM ? NaN : ((sum[i + 1] - sum[i + 1 - n]) / n) * 96;
    }
    const framesOf = (c, id) => {
      const k = RULES[id].k;
      if (k < 16) return memo(c, "f" + k, () => T.frames(c, k));
      if (!c.slow) return c.c.length >= 16 * 125 ? memo(c, "f16", () => T.frames(c, 16)) : null;
      return memo(c, "f16", () => { // the four-hour candles as read, then newer ones built from quarter-hours
        const f = { i0: c.slow.i0 }, late = T.frames(c, 16);
        for (const x of ["h", "l", "c", "v", "a"]) f[x] = c.slow[x].slice();
        for (let i = 0; i < late.c.length; i++) {
          const n = f.i0 + f.c.length; if (late.i0 + i < n) continue; if (late.i0 + i > n) return null;
          const p = f.c[f.c.length - 1], a = f.a[f.a.length - 1], reach = Math.max(late.h[i], p) - Math.min(late.l[i], p);
          for (const x of ["h", "l", "c", "v"]) f[x].push(late[x][i]);
          f.a.push(a + (reach - a) / 20);
        }
        return f;
      });
    };

    // ---- is the whole market moving?
    function judge(L) {
      const names = calmSet.filter((s) => io.list().includes(s)), set = names.map((s) => C.get(s)).filter((c) => c && end(c) >= L && c.q0 <= L - WARM - 20), waiting = names.filter((s) => !C.has(s) && !bad.has(s)).length;
      if (set.length < ENOUGH || (waiting && set.length < names.length * 0.9)) return false;
      const q0 = Math.min(...set.map((c) => c.q0)), z = {};
      const lined = (c, w) => { const r = new Float64Array(L - q0 + 1); r.set(movesOf(c, w).r.subarray(0, L - c.q0 + 1), c.q0 - q0); return r; };
      for (const id of JUMPS) { const w = RULES[id].w; z[w] = T.middle(set.map((c) => lined(c, w))); }
      mid = { q0, L, z };
      return true;
    }
    // Too few markets to ever judge it, as when practising: no jumps are sold, and there's nothing to wait for.
    const few = () => { const l = new Set(io.list()); return calmSet.filter((s) => l.has(s)).length < ENOUGH; };
    const calmAt = (w, q) => (mid && q >= mid.q0 && q <= mid.L ? mid.z[w][q - mid.q0] : NaN);

    // Out of a trade. When it ended is kept here too, because the account's own record only holds the last few.
    function leave(t, price, why, at) {
      past.push({ s: t.symbol, end: at });
      if (past.length > 600) past = past.slice(-400);
      io.leave(t, price, why, at);
    }
    // ---- one finished quarter-hour for one open trade: the stop first, then the target, then the clock
    function bar(t, c, q) {
      const i = q - c.q0, up = t.side > 0, at = Math.min((q + 1) * Q, io.now());
      t.q = q; t.seen = Math.max(t.seen || 0, at);
      if (real()) return false;
      if (up ? c.l[i] <= t.sl : c.h[i] >= t.sl) return leave(t, up ? Math.min(t.sl, c.o[i]) : Math.max(t.sl, c.o[i]), "stop", at), true;
      // It went in partway through its first quarter-hour, so that candle's best price may have come before it did.
      if (!(t.now && q === t.b0) && (up ? c.h[i] >= t.tp : c.l[i] <= t.tp)) return leave(t, t.tp, "target", at), true;
      if ((q + 1) * Q >= t.till) return leave(t, c.c[i], "time", at), true;
      return false;
    }
    // The newest price there is: the live one, unless the candles were read since.
    const fresh = (c) => { const x = io.quote(c.s); return c.cur && !(x && x.p > 0 && x.at >= c.sent) ? c.cur.c : x ? x.p : 0; };
    // The price a trade gets for a signal on quarter-hour q: the next one's opening price, or the price now if that's right now.
    function nextPrice(c, q) {
      const i = q + 1 - c.q0, mark = (q + 1) * Q, now = io.now();
      if (i < c.c.length) return { p: c.o[i], at: mark, live: false };
      if (now - mark > LATE && c.cur && c.cur.q === q + 1) return { p: c.cur.o, at: mark, live: false };
      return { p: fresh(c), at: now, live: true };
    }
    // Taken now, or by a trade that was still open at the time.
    const held = (s, q) => io.open().some((t) => t.symbol === s) || past.some((x) => x.s === s && (x.end - 1) / Q > q + 1) || (io.done() || []).some((t) => t.symbol === s && ours(t) && (t.end - 1) / Q > q + 1);

    // Step through the finished quarter-hours for these markets. trading: false looks after open trades and nothing else.
    function sweep(names, fams, trading = true) {
      const L = lastQ(), rules = ORDER.filter((id) => fams.includes(famOf(id))), cs = [];
      let q = Infinity;
      for (const s of names) {
        const c = C.get(s); if (!c) continue;
        const own = mineOn(s).filter((t) => fams.includes(famOf(t.r.rule)) && t.q + 1 >= c.q0), top = Math.min(L, main.has(s) || c.hot || own.length ? c.real : end(c));
        if (trading) for (const f of fams) { if (f !== "j" && !main.has(s)) continue; const low = Math.max(L - (opts.back || CATCH), c.q0 - 1); if (done(f, s) < low) did(f, s, low); if (done(f, s) < top) q = Math.min(q, done(f, s) + 1); }
        for (const t of own) if (t.q < top) q = Math.min(q, Math.max(t.q + 1, t.b0));
        cs.push({ c, top, own: new Set(own) });
      }
      for (; q <= L; q++) {
        const here = cs.filter((x) => q <= x.top && q >= x.c.q0), at = new Map(here.map((x) => [x.c.s, x])), stepped = new Set();
        if (!here.length) continue;
        for (const t of io.open().slice()) { const x = at.get(t.symbol); if (!x || !ours(t) || !fams.includes(famOf(t.r.rule)) || t.q >= q || t.b0 > q || t.q + 1 < x.c.q0) continue; if (!bar(t, x.c, q)) stepped.add(t); }
        for (const id of rules) {
          const R = RULES[id], f = famOf(id), ideas = [];
          if (R.fam === "break") {
            if ((q + 1) % R.k) continue;
            for (const t of stepped) {
              if (t.r.rule !== id) continue;
              const c = at.get(t.symbol).c, F = framesOf(c, id), i = F ? (q + 1) / R.k - 1 - F.i0 : -1; if (i < 0) continue;
              const was = t.moved || 0, r = T.trail(t, R.m, { h: F.h[i], l: F.l[i], c: F.c[i] }, F.a[i]), now = real() ? q + R.k > L : q === L && io.now() - (q + 1) * Q <= LATE; // a real trade can only get out now, so only the newest candle counts
              if (r.out && real() && !now) continue;
              if (r.out) { stepped.delete(t); leave(t, now ? fresh(c) || r.out : r.out, "stop", now ? io.now() : (q + 1) * Q); } else if ((t.moved || 0) > was) io.moved(t, now);
            }
          }
          if (!trading || !active(id, q)) continue;
          for (const { c } of here) {
            if (done(f, c.s) >= q || (f !== "j" && !main.has(c.s))) continue;
            const d = f === "j" ? jumpAt(c, id, q) : breakAt(c, id, q); if (d) ideas.push(d);
          }
          ideas.sort((a, b) => b.w - a.w);
          for (const d of ideas) take(d, id, q);
        }
        if (trading) for (const { c } of here) for (const f of fams) if ((f === "j" || main.has(c.s)) && done(f, c.s) < q) did(f, c.s, q);
      }
    }
    function jumpAt(c, id, q) {
      const R = RULES[id], m = movesOf(c, R.w), i = q - c.q0, last = team().last, k = id + "|" + c.s;
      if (!(m.z[i] >= LIM.odd)) return null;
      const d = T.jump({ r: m.r[i], z: m.z[i], mz: calmAt(R.w, q), usd: dollars(c, i) });
      if (!d || q - last[k] < LIM.rest) return null;
      last[k] = q;
      return held(c.s, q) ? null : Object.assign(d, { c, usd: dollars(c, i), usual: m.r[i] / m.z[i] });
    }
    function breakAt(c, id, q) {
      const R = RULES[id], F = framesOf(c, id), i = F ? (q + 1) / R.k - 1 - F.i0 : -1; if (i < 0 || (i < R.n && !c.young && !c.slow)) return null;
      const b = T.broke(R, F, i); if (!b || !b.side || held(c.s, q)) return null;
      return { c, side: b.side, away: R.m * b.atr, w: b.vol, lvl: b.lvl, atr: b.atr };
    }
    function take(d, id, q) {
      const c = d.c, R = RULES[id], x = nextPrice(c, q); if (!(x.p > 0)) return;
      const jumps = R.fam === "jump", stop = jumps ? d.stop : d.away / x.p, size = T.size(io.money(c.s), stop, R), hold = jumps ? LIM.hold : LIM.long;
      const idea = { sym: c.s, rule: id, side: d.side, price: x.p, at: x.at, live: x.live, stop, tgs: jumps ? d.tgs : [stop * LIM.far], b0: q + 1, till: (q + 1 + hold) * Q, w: d.w, size, move: d.move, mz: d.mz, usd: d.usd, usual: d.usual, lvl: d.lvl, atr: d.atr ? d.atr / x.p : 0, vol: jumps ? 0 : d.w };
      if (!(stop > 0 && stop < 1) || !size) return io.refused(idea, "size");
      if (io.open().length + size.parts > LIM.most) return io.refused(idea, "most");
      io.enter(idea);
    }
    // The quarter-hour that isn't finished yet, for trades nobody has been watching.
    function partial(c) {
      const now = io.now(), k = c.cur && c.cur.q === c.real + 1 ? c.cur : null;
      for (const t of mineOn(c.s)) {
        if (t.q < c.real || (k && t.b0 > k.q)) continue;
        const alone = now - t.seen > 45000, up = t.side > 0; t.seen = Math.max(t.seen, now);
        if (!k || !alone || real()) continue;
        if (up ? k.l <= t.sl : k.h >= t.sl) leave(t, up ? Math.min(t.sl, k.o) : Math.max(t.sl, k.o), "stop", now);
        else if (!(t.now && k.q === t.b0) && (up ? k.h >= t.tp : k.l <= t.tp)) leave(t, t.tp, "target", now);
        else if (now >= t.till) leave(t, k.c, "time", now);
      }
    }
    // A trade older than the candles on hand: hourly ones settle it up to where they start.
    function longAgo(c, hours) {
      for (const t of mineOn(c.s)) {
        if (t.q + 1 >= c.q0) continue;
        const up = t.side > 0;
        let out = false;
        if (!real()) for (const b of hours) {
          const q = Math.round(b.t / Q), at = (q + 4) * Q; if (q + 3 <= t.q || q < t.b0 || q >= c.q0) continue;
          if (up ? b.l <= t.sl : b.h >= t.sl) { leave(t, up ? Math.min(t.sl, b.o) : Math.max(t.sl, b.o), "stop", at); out = true; break; }
          if (up ? b.h >= t.tp : b.l <= t.tp) { leave(t, t.tp, "target", at); out = true; break; }
          if (at >= t.till) { leave(t, b.c, "time", Math.min(at, io.now())); out = true; break; }
        }
        if (!out) t.q = c.q0 - 1;
      }
    }

    // ---- what to do with a market once its candles are in
    function catchUp(c) {
      const L = lastQ(), slow = c.slow || c.c.length >= 16 * 125, fams = main.has(c.s) ? (slow ? ["b", "s"] : ["b"]) : [], first = !mid || mid.L < L;
      if (first && judge(L)) return everyone();
      if (mid && mid.L >= L) sweep([c.s], ["j"].concat(fams));
      else { sweep([c.s], ["j"], false); if (fams.length) sweep([c.s], fams); }
    }
    // The first time the market's mood is known, every market already read gets its missed jumps played through, in order.
    function everyone() {
      const l = [...C.keys()], M = l.filter((s) => main.has(s));
      sweep(l, ["j"]);
      sweep(M, ["b"]);
      sweep(M.filter((s) => C.get(s).slow), ["s"]);
    }
    const couldJump = (s, L) => { const x = io.quote(s); return !x || !(x.hi / x.lo < 1 + RANGE) || L - done("j", s) > DAYQ; };

    // ---- each time the live prices come in
    function tick() {
      const now = io.now(), q = Math.floor(now / Q), L = lastQ(), on = io.money().on;
      for (const c of C.values()) {
        const x = io.quote(c.s), p = x && x.p; if (!(p > 0)) continue;
        if (c.rq === q) { c.rh = Math.max(c.rh, p); c.rl = Math.min(c.rl, p); c.rc = p; continue; }
        // The first price after the quarter-hour closes the rough candle made from the prices before it.
        if (c.rq === q - 1 && end(c) === q - 2 && now - q * Q < 60000) { c.o.push(c.ro); c.h.push(Math.max(c.rh, p)); c.l.push(Math.min(c.rl, p)); c.c.push(p); c.v.push(dollars(c, c.v.length - 1) / 96 || 0); trim(c); }
        c.rq = q; c.ro = c.rh = c.rl = c.rc = p;
      }
      if (!on) return;
      for (const c of C.values()) if (c.real < L && end(c) >= L && c.checked !== L) { c.checked = L; c.hot = looksHot(c, L); }
      const news = (!mid || mid.L < L) && judge(L);
      for (const s of io.list()) {
        const c = C.get(s);
        if (!c) { const w = couldJump(s, L); wide.set(s, w); if (!w) did("j", s, L); }
      }
      if (news) everyone();
      tidy();
    }
    // Close enough to a signal on the rough candles that the real ones should be read first.
    function looksHot(c, L) {
      const i = L - c.q0;
      for (const id of JUMPS) { const m = movesOf(c, RULES[id].w); if (m.r[i] >= LIM.least * 0.8 && m.z[i] >= LIM.odd * 0.8) return true; }
      if (main.has(c.s)) for (const id of QUICK) { if ((L + 1) % RULES[id].k) continue; const F = framesOf(c, id), b = T.broke(RULES[id], F, (L + 1) / RULES[id].k - 1 - F.i0); if (b && b.side) return true; }
      return false;
    }

    // ---- what still has to be read, and how much it matters: 0 open trades, 1 what looks like a signal, 2 to 4 the rest, 5 can wait
    function wants(offer) {
      const now = io.now(), L = lastQ(), on = io.money().on, quick = QUICK.some((id) => active(id, 0)), slow = active("b16", 0), own = new Map();
      for (const t of io.open()) if (ours(t)) own.set(t.symbol, (own.get(t.symbol) || []).concat(t));
      for (const s of io.list()) {
        const b = bad.get(s); if (flying.has(s) || (b && b.again > now)) continue;
        const c = C.get(s), t = own.get(s), is = main.has(s), e = c ? end(c) : -1, r = c ? c.real : -1, late = t && t.some((x) => famOf(x.r.rule) === "s");
        if (c && t && t.some((x) => x.q + 1 < c.q0)) { offer(0, s, "1h", FULL); continue; }
        const p = t && (r < L || t.some((x) => now - x.seen > SEEN)) ? 0 : !on ? 9 : c && c.hot && r < L ? 1 : !c && ready && wide.get(s) ? 1 : is && (quick || slow) && r < L ? 2 : calmSet.includes(s) && e < L ? 3 : (c ? e < L : wide.get(s)) ? 4 : 9;
        if (p < 9) { const gone = L - Math.min(...["j"].concat(is ? ["b"] : []).map((f) => done(f, s)), ...(t || []).map((x) => x.q)); offer(p, s, "15m", c && L - r < 90 ? L - r + 2 : Math.min(FULL, BASE + Math.max(0, gone))); }
        if (is && c && !c.slow && ((on && slow) || late)) offer(late ? 0.5 : 5, s, "4h", 220);
      }
    }
    const want = () => { let best = null; wants((p, s, tf, limit) => { if (!best || p < best.p) best = { p, s, tf, limit }; }); return best; };
    const behind = () => { const l = new Set(); wants((p, s) => { if (p < 5) l.add(s); }); for (const [s, f] of flying) if (f.p < 5) l.add(s); return l.size; };
    // Twice in a row: leave it until the next quarter-hour.
    const missed = (s, now) => { const b = bad.get(s) || { n: 0 }; bad.set(s, { n: b.n + 1, again: b.n ? (lastQ() + 2) * Q + 5000 : now + 15000 }); };
    async function fetchOne(j) {
      const sent = io.now(), me = { at: sent, p: j.p }, gone = () => flying.get(j.s) !== me;
      flying.set(j.s, me);
      try {
        const l = await io.read(j.s, j.tf, j.limit), c = C.get(j.s), L = lastQ(sent);
        if (gone()) return;
        gap = Math.max(GAP, gap * 0.996); // after a refusal it speeds up again over a few minutes
        if (j.tf === "4h") { if (c) { const f = T.frames({ q0: 0, o: [], h: l.map((b) => b.h), l: l.map((b) => b.l), c: l.map((b) => b.c), v: l.map((b) => (b.v || 0) * b.c) }, 1), n = l.filter((b) => b.t + 16 * Q <= (L + 1) * Q).length; if (n < 20) throw new Error("no candles"); for (const x of ["h", "l", "c", "v", "a"]) f[x] = f[x].slice(0, n); f.i0 = Math.round(l[0].t / (16 * Q)); c.slow = f; c.ver++; catchUp(c); } }
        else if (j.tf === "1h") { if (c) { longAgo(c, l); catchUp(c); partial(c); } }
        else {
          const n = put(j.s, l, j.limit, sent); if (!n) throw new Error("no candles");
          if (n.real < L) { const b = bad.get(j.s) || { n: 0 }; bad.set(j.s, { n: b.n + 1, again: io.now() + 8000 }); if (b.n < 1) return; while (end(n) < L) { const p = n.c[n.c.length - 1]; for (const x of ["o", "h", "l", "c"]) n[x].push(p); n.v.push(0); } n.real = L; n.ver++; } // nothing traded in it
          bad.delete(j.s); n.hot = false; catchUp(n); partial(n);
        }
        if (j.tf !== "15m") bad.delete(j.s);
        io.change();
      } catch (e) {
        if (gone()) return;
        const now = io.now(), code = (e && e.code) || "", b = bad.get(j.s) || { n: 0 };
        if (code === "rate_limited" || /\b429\b|too many|rate limit/i.test((e && e.message) || "")) { nextAt = now + Math.max(15000, (e && e.retryAfterMs) || 0); gap = Math.min(1600, Math.max(gap, 800) * 1.25); bad.set(j.s, { n: b.n, again: now + 15000 }); }
        else if (/connect|reauth|consent|approval|granted|manifest|policy|selection/.test(code)) nextAt = now + 60000;
        else missed(j.s, now);
        if (io.failed) io.failed(e, j.s);
      } finally { if (!gone()) flying.delete(j.s); }
    }
    // Called a few times a second. Never two reads a second, never right on the quarter-hour, while candles are still closing, and not while
    // the app has asked for as much as it should this minute (io.full).
    function pump() {
      const now = io.now();
      for (const [s, f] of flying) if (now - f.at > WAIT) { flying.delete(s); missed(s, now); }
      if (now < nextAt || flying.size >= MOST || now % Q < SETTLE + 200 || (io.full && io.full())) return;
      const j = want();
      if (!j || j.p >= 5) ready = ready || (!flying.size && !!C.size && (!!mid || few())) || (!!C.size && !io.money().on);
      if (!j) return;
      nextAt = Math.max(nextAt + gap, now + gap * 0.8); // keeps to the average even though this is only called now and then
      fetchOne(j);
    }

    // The team was switched on again: the time it was off doesn't count.
    function restart() { const t = team(); t.from = lastQ(); t.did = {}; past = []; mid = null; ready = false; }
    // Another copy of the account came in, from another phone, say. What it has missed is played through on the candles already here.
    function again() { past = []; if (mid && mid.L >= lastQ()) everyone(); }
    function scored(t, pnl, at) {
      const k = team().rules, r = (k[t.r.rule] = k[t.r.rule] || {});
      r.n = (r.n || 0) + 1; if (pnl > 0) r.w = (r.w || 0) + 1;
      return T.score(r, pnl / (t.risk || 1), Math.floor((at - 1) / Q));
    }

    // ---- for the screens
    function view() {
      const L = lastQ(), names = io.list(), on = io.money().on, need = names.filter((s) => calmSet.includes(s) || C.has(s) || wide.get(s));
      return { L, ready, on, left: (Math.floor(io.now() / Q) + 1) * Q - io.now(), read: need.filter((s) => C.has(s) || bad.has(s)).length, need: need.length, behind: behind(), calm: mid ? mid.z[4][mid.z[4].length - 1] : NaN };
    }
    // What's closest to a trade at the price right now: lines about to be broken, and coins partway through a jump.
    function near() {
      const L = lastQ(), out = [], busy = new Set(io.open().map((t) => t.symbol));
      for (const c of C.values()) {
        const x = io.quote(c.s), p = x && x.p, i = Math.min(L, end(c)) - c.q0; if (!(p > 0) || i < WARM) continue;
        if (main.has(c.s)) {
          let b = null;
          for (const id of QUICK) {
            if (!active(id, L)) continue;
            const v = memo(c, "lv" + id, () => { const F = framesOf(c, id), n = F.c.length, R = RULES[id]; if (n < Math.min(R.n, 100) + 2) return null; let hi = -Infinity, lo = Infinity, s = 0; for (let k = Math.max(0, n - R.n); k < n; k++) { hi = Math.max(hi, F.h[k]); lo = Math.min(lo, F.l[k]); } for (let k = n - 21; k < n - 1; k++) s += F.v[k]; return { hi, lo, atr: F.a[n - 1], vol: s > 0 ? F.v[n - 1] / (s / 20) : 0 }; });
            if (!v) continue;
            const up = v.hi / p - 1, dn = 1 - v.lo / p, side = up < dn ? 1 : -1, g = Math.max(0, Math.min(up, dn));
            if (!b || g < b.gap) b = { k: "break", s: c.s, rule: id, side, gap: g, lvl: side > 0 ? v.hi : v.lo, atr: v.atr / p, vol: v.vol, lean: p > (v.hi + v.lo) / 2 ? 1 : -1, busy: busy.has(c.s) };
          }
          if (b) out.push(b);
        }
        let j = null;
        for (const id of JUMPS) {
          if (!active(id, L)) continue;
          const w = RULES[id].w, m = movesOf(c, w), usual = m.z[i] ? Math.abs(m.r[i] / m.z[i]) : 0, from = c.c[i + 1 - w]; if (!usual || !(from > 0)) continue;
          const move = p / from - 1, needs = Math.max(LIM.least, LIM.odd * usual); if (move < needs * 0.5) continue;
          if (!j || move / needs > j.part) j = { k: "jump", s: c.s, rule: id, side: -1, move, part: move / needs, lvl: from * (1 + needs), gap: Math.max(0, (from * (1 + needs)) / p - 1), usual, busy: busy.has(c.s) };
        }
        if (j && dollars(c, i) < LIM.quiet) out.push(j);
      }
      return out.sort((a, b) => a.gap - b.gap);
    }
    // Which way a market is going on three candle sizes: the last 20 candles' average against the last 50's. 1 is up, -1 down, and 0
    // means there aren't enough candles to say.
    function trends(s) {
      const c = C.get(s); if (!c) return null;
      return memo(c, "trend", () => Object.fromEntries([["15m", "b1"], ["1h", "b4"], ["4h", "b16"]].map(([f, id]) => {
        const F = framesOf(c, id), l = F ? [...F.c.slice(-50)] : [], avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
        return [f, l.length < 50 ? 0 : avg(l.slice(-20)) > avg(l) ? 1 : -1];
      })));
    }
    // The candles on hand for a market, for the charts, so they needn't be read twice.
    function bars(s) {
      const c = C.get(s); if (!c) return null;
      const out = c.c.map((x, i) => ({ t: (c.q0 + i) * Q, o: c.o[i], h: c.h[i], l: c.l[i], c: x }));
      if (c.rq === end(c) + 1) out.push({ t: c.rq * Q, o: c.ro, h: c.rh, l: c.rl, c: c.rc });
      return out;
    }
    return { tick, pump, restart, again, scored, view, near, trends, bars, ours, sweep, put, judge, calmAt, markets: C };
  }
  const Engine = { make };
  if (typeof module !== "undefined" && module.exports) module.exports = Engine; else root.Engine = Engine;
})(typeof self !== "undefined" ? self : this);
