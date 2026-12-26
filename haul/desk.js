/* The desk: what happens in the account when the engine says get in or get out, and the reasons each trade shows. The account,
   the clock and the way numbers are written are all handed in, so every bit of it can be tested. Nothing here places an order. */
(function (root) {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const T = node ? require("./team.js") : root.Team, G = node ? require("./core.js") : root.Goal;
  const { Q, RULES, LIM } = T, BACK = 192, r2 = G.r2; // BACK: two days of quarter-hours, the longest time away it plays through
  const dayOf = (t) => new Date(t).toDateString(), ours = (t) => !!(t.r && t.r.v === 7);

  // ---- the team as it is kept in the account
  const crew = (n) => (n >= 1 && n <= 4 ? Math.round(n) : 4);
  // from: the last quarter-hour the team doesn't need to look at.
  const fresh = (size, from) => ({ v: 7, size: crew(size), traders: T.traders(), scouts: T.scouts(), from, did: {}, last: {}, rules: {} });
  // A team on older rules moves to these. It picks up from when the account was last saved, so the time since then is played
  // through. Its record was made on other rules, so that starts again. A team already on these rules keeps everything.
  function renew(old, savedAt, now) {
    const o = old || {}, q = Math.floor(now / Q) - 1;
    if (o.v !== 7) return fresh(o.size, savedAt > 0 ? Math.max(q - BACK, Math.min(q, Math.floor(savedAt / Q) - 1)) : q);
    const t = fresh(o.size, o.from >= 0 ? o.from : q);
    t.traders.forEach((x, i) => { const w = (o.traders || [])[i] || {}; for (const k of ["n", "w", "made"]) x[k] = +w[k] || 0; });
    return Object.assign(t, { did: o.did || {}, last: o.last || {}, rules: o.rules || {} });
  }

  // ---- one bank: what the team is holding is taken out of what's free, for you and for them
  const stakes = (l) => l.reduce((a, t) => a + t.stake, 0);
  const tie = (st) => { st.tied = r2(stakes(st.bot.open)); st.bot.cash = r2(st.cash - stakes(st.open)); };
  // What the bank stood at when today began. bank: what everything is worth now.
  function day(st, bank, now) {
    if (!st.day || st.day.d !== dayOf(now)) st.day = { d: dayOf(now), from: bank, put: 0, n: 0, w: 0 };
    return st.day.from + st.day.put;
  }
  // Money that goes in or out without being a trade. It isn't a win or a loss.
  function move(st, x) {
    st.cash = r2(st.cash + x);
    if (st.peak) st.peak = Math.max(0, r2(st.peak + x));
    if (st.day) st.day.put = r2((st.day.put || 0) + x);
  }

  // ---- practising, and two copies of the account
  // The play account and the real one share how the app looks and what's being saved for. Nothing about money crosses over: each keeps its
  // own bank, trades, pots, records and limits.
  const BOTH = ["look", "hot", "over", "cmp", "how", "follow", "brief", "past", "reads"];
  function shared(to, from) {
    const pots = new Map(to.goals.map((g) => [g.id, g.pot || 0])), st = Object.assign({}, to, { goals: from.goals.map((g) => Object.assign({}, g, { pot: pots.get(g.id) || 0 })) });
    for (const k of ["at", "active"].concat(BOTH)) if (k in from) st[k] = from[k];
    st.bot = Object.assign({}, to.bot, { name: from.bot.name });
    return st;
  }
  // The account that's put away, less what the other one already keeps: two copies of every photo would soon fill the space there is.
  function pack(st) {
    const kept = Object.assign({}, st, { goals: (st.goals || []).map((g) => ({ id: g.id, pot: g.pot || 0 })) });
    for (const k of BOTH.concat("rm")) delete kept[k];
    return kept;
  }
  // Practising on made-up prices leaves the account alone. The choices made meanwhile carry over, how the team trades among them.
  function choices(real, shown) {
    const st = shared(real, shown);
    st.team = Object.assign({}, real.team, { size: shown.team.size });
    for (const k of ["risk", "limit", "on"]) st.bot[k] = shown.bot[k];
    return st;
  }
  // Does the copy in storage count over the one on the screen? Until storage has answered once, anything this page has done
  // rests on a copy that may be old or brand new, so the one in storage wins if it was saved after the copy this page began with.
  // Once the new team has traded on this one (moved), a copy saved by the older app never counts: it knows nothing of those trades.
  const older = (s) => !(s.team && s.team.v === 7), theirs = (s, { base, at, first, moved }) => !(moved && older(s)) && s.at > (first ? base : at);

  // ---- time away
  const mark = (st, at) => ({ at, n: st.bot.n, w: st.bot.wins, net: r2(st.bot.won - st.bot.lost) });
  const away = (m, st, now) => (now - m.at < 6e5 || st.bot.n === m.n ? null : { ms: now - m.at, n: st.bot.n - m.n, won: st.bot.wins - m.w, made: r2(st.bot.won - st.bot.lost - m.net) });

  // ---- out of a trade. at: when it ended, which can be a while ago. net: what Vembit says it made, for a real one. Gives back the finished
  // trade, or null if it was already out.
  function leave(st, t, price, why, at, net) {
    if (!st.bot.open.includes(t)) return null;
    tie(st);
    const was = st.cash, d = G.settle(st.bot, t, price, why, at, net); if (!d) return null;
    st.cash = r2(st.cash + d.pnl);
    const g = (st.goals || []).find((x) => x.id === st.active) || (st.goals || [])[0]; if (g) g.pot = r2((g.pot || 0) + d.pnl);
    tie(st);
    if (ours(t)) {
      const w = st.team.traders[t.tr]; w.n++; if (d.pnl > 0) w.w++; w.made = r2(w.made + d.pnl);
      st.peak = Math.max(st.peak || 0, was, st.cash);
    }
    if (st.day) {
      if (dayOf(at) === st.day.d) { st.day.n = (st.day.n || 0) + 1; if (d.pnl > 0) st.day.w = (st.day.w || 0) + 1; }
      else if (at < new Date(st.day.d).getTime()) st.day.from = r2(st.day.from + d.pnl); // it finished before today began
    }
    const c = st.bot.cases.find((x) => x.id === t.cs);
    if (c) { c.pnl = r2((c.pnl || 0) + d.pnl); c.left = (c.left || 1) - 1; if (c.left < 1) c.state = c.pnl > 0 ? "won" : "lost"; }
    const l = st.bot.done; if (l[1] && l[1].end > d.end) l.sort((a, b) => b.end - a.end);
    return d;
  }

  // Orders that never went in: they come back out of the account, and the file says so. in: how many pieces of the idea did go in.
  function scrap(st, list, why) {
    const out = new Set(list), t = list[0]; st.open = st.open.filter((x) => !out.has(x)); st.bot.open = st.bot.open.filter((x) => !out.has(x)); tie(st);
    const n = t.cs ? st.bot.open.concat(st.bot.done).filter((x) => x.cs === t.cs).length : 0, c = t.cs && st.bot.cases.find((x) => x.id === t.cs);
    if (c) { c.left = Math.max(0, (c.left || 0) - list.length); if (!c.left) c.state = !n ? "refused" : c.pnl > 0 ? "won" : "lost"; if (why) c.steps.push({ d: "floor", ok: 0, t: `${n ? `Only ${n} of ${t.of} pieces went in.` : "It didn't go in."} ${why}` }); }
    return { in: n, of: t.of || 1 };
  }

  // ---- how trades are laid out on the screen
  // One line for each idea, newest first: the pieces of a jump together, with the ones that have already been bought back.
  function ideas({ open, done }) {
    const m = new Map(), key = (t) => t.cs || t.id;
    for (const t of open) { const k = key(t); if (!m.has(k)) m.set(k, { open: [], done: [] }); m.get(k).open.push(t); }
    for (const d of done) if (d.cs && m.has(d.cs)) m.get(d.cs).done.push(d);
    return [...m.values()].sort((a, b) => b.open[0].at - a.open[0].at);
  }
  // Every piece of the idea a trade belongs to, finished ones too, in the order they were meant to be bought back.
  const pieces = (bot, t) => (t.cs && t.of > 1 ? bot.open.concat(bot.done).filter((x) => x.cs === t.cs).sort((a, b) => a.pc - b.pc) : [t]);
  // Where to write a label for each height in ys, so none sit closer than gap and all stay between lo and hi.
  function spread(ys, gap, lo, hi) {
    const a = ys.map((y, i) => ({ i, y, at: Math.max(lo, Math.min(hi, y)) })).sort((p, q) => p.y - q.y), n = a.length, out = [];
    for (let k = 1; k < n; k++) a[k].at = Math.max(a[k].at, a[k - 1].at + gap);
    if (n) a[n - 1].at = Math.min(a[n - 1].at, hi);
    for (let k = n - 2; k >= 0; k--) a[k].at = Math.min(a[k].at, a[k + 1].at - gap);
    for (const x of a) out[x.i] = x.at;
    return out;
  }

  // The prices a chart has to show: lo and hi cover everything but the target, t. One a long way past them would squash the rest flat, so
  // it's cut off instead (cut is 1 when that's above, -1 below) and the chart shows a break there.
  function fit(lo, hi, t) {
    const r = hi - lo, over = Math.max(t - hi, lo - t); if (!(r > 0) || over <= r) return { lo: Math.min(lo, t), hi: Math.max(hi, t), cut: 0 };
    return t > hi ? { lo, hi: hi + r * 0.3, cut: 1 } : { lo: lo - r * 0.3, hi, cut: -1 };
  }
  // The times written along the bottom of a chart: three of them, each where a candle starts, unless they're so far apart that dates do.
  function marks(t0, t1, ms) { return [0.18, 0.5, 0.82].map((f) => { const t = t0 + (t1 - t0) * f; return ms < 144e5 ? Math.round(t / ms) * ms : t; }); }

  // f: how the app writes numbers and names. px a price, pc a share, brief dollars, num a plain number, name a market.
  function make(f) {
    const told = new Map(); // ideas turned down lately, so the same one isn't filed over and over

    // Get in. d: the engine's idea. x: {by: the scout, whales: {any, v, text}, event: an announcement close by, bank, floor}.
    // Gives back {trades, c}, or {no, c} when somebody turned it down. c is the file on it.
    function enter(st, d, x) {
      const R = RULES[d.rule], jump = R.fam === "jump", tr = T.owner(d.rule), who = st.team.traders[tr].name, z = d.size;
      const c = { id: `c${d.at}${d.sym}${d.rule}`, at: d.at, sym: d.sym, tf: "15m", rule: d.rule, side: d.side, stop: d.stop, target: d.tgs[d.tgs.length - 1], state: "open", steps: [] };
      const note = (k, ok, t) => c.steps.push({ d: k, ok, t }), file = () => { st.bot.cases = [c].concat(st.bot.cases).slice(0, 25); };
      const no = (k, why, t) => {
        note(k, 0, t); c.state = "refused";
        const id = d.sym + d.side + d.rule; if (!(d.at - told.get(id) < 3e6)) { told.set(id, d.at); file(); }
        return { no: why, c };
      };
      note("research", 1, saw(d, x.by));
      const ag = x.whales.any ? x.whales.v * d.side : 0;
      if (!jump && ag < -0.5) return no("whales", "big", `Big money is going the other way (${x.whales.text}).`);
      note("whales", 1, !x.whales.any ? "No sign of big money either way." : jump && ag < -0.5 ? `Big money is still buying (${x.whales.text}). That's normal in a jump, so it doesn't stop this one.` : `${ag > 0.15 ? "Going the same way" : "Split"} (${x.whales.text}).`);
      if (x.event) return no("fed", "fed", `Too close to the ${x.event}.`);
      note("fed", 1, "No announcement close by.");
      if (x.bank < x.floor) return no("risk", "limit", "Today's loss limit has been reached.");
      tie(st);
      const trades = [];
      for (let i = 0; i < d.tgs.length; i++) {
        const p = G.plan({ side: d.side, entry: d.price, stake: z.stake, lev: z.lev, stop: d.stop, target: d.tgs[i] }, []);
        const o = G.place(st.bot, p, { symbol: d.sym, tf: "15m", goal: "", waits: false, market: d.price }, d.at, LIM.most);
        if (typeof o === "string") break;
        trades.push(Object.assign(o, { id: `${d.at}-${d.sym}-${d.rule}-${i + 1}`, tr, till: d.till, cs: c.id, move: "", risk: r2(z.risk), b0: d.b0, q: d.b0 - 1, now: d.live, pc: i + 1, of: d.tgs.length, r: { v: 7, rule: d.rule, by: x.by, move: d.move, usual: d.usual, mz: d.mz, usd: d.usd, lvl: d.lvl, atr: d.atr, vol: d.vol, half: z.half } }));
      }
      tie(st);
      if (!trades.length) return no("risk", "size", "There isn't enough free money for it.");
      const n = trades.length, last = trades[n - 1];
      note("risk", 1, `Approved ${f.brief(z.stake * n)} at ${z.lev}x${n > 1 ? `, in ${n} pieces` : ""}. If the first stop is hit it loses about ${f.brief(z.risk * n)}.${z.half ? " Bets are half size until the bank recovers." : ""}`);
      note("floor", 1, `${who} ${d.side > 0 ? "bought" : "sold"} at ${f.px(d.price)}. Stop ${f.px(last.sl)}, ${n > 1 ? `buying back at ${trades.map((t) => f.px(t.tp)).join(", ")}` : `target ${f.px(last.tp)}`}.`);
      c.state = "live"; c.left = n; file();
      return { trades, c };
    }

    // ---- the reasons, written from the numbers that were true when the trade went in
    const saw = (d, by) => {
      const R = RULES[d.rule], n = f.name(d.sym);
      if (R.fam === "jump") return `${by} saw ${n} jump ${f.pc(d.move)} in ${R.say}, about ${Math.max(2, Math.round(d.move / d.usual))} times what it usually does. The rest of the market was calm.`;
      return `${by} saw ${n} close ${d.side > 0 ? "above" : "below"} every price of the last ${R.say}. The line it had to beat was ${f.px(d.lvl)}.${d.vol > 1.5 ? ` Volume was ${f.num(d.vol, 1)} times normal.` : ""}`;
    };
    const HALF = " The bet is half the usual size, because the bank is well below its best.", LOST = "The team opened this one, but its notes were lost, so it was picked up again from Vembit.";
    // How long each kind lasted on average, and how often a jump got to its price, in three years of tests.
    const LASTS = { b1: "10 hours", b2: "8 hours", b4: "18 hours", b16: "6 days" }, GOT = { j2: "about half", j4: "about half", j8: "about 4 in 10", j16: "about a third" };
    const risked = (all) => {
      const l = all.filter((t) => !t.end), sum = (z) => f.brief(z.reduce((a, t) => a + t.risk, 0));
      return !l.length ? `Had it got there, it would have lost about ${sum(all)}.` : l.length === all.length ? `If it does, the trade loses about ${sum(l)} in all.` : `If it does, ${l.length > 1 ? `the ${l.length} pieces left lose` : "the last piece loses"} about ${sum(l)}.`;
    };
    // x: the trade as the windows show it. x.all: every piece of it.
    function reasons(x) {
      const lost = x.r.lost && RULES[x.r.rule].fam;
      if (lost) return { why: `${LOST} ${lost === "jump" ? "It's a sudden jump that was sold to buy back lower." : "It went with a price that broke out."}`, lev2: "Its stop and its target are the ones Vembit is holding.", time: lost === "jump" ? "It gets up to 8 hours, like every jump." : "It gets up to 10 days, like every breakout." };
      const r = x.r, R = RULES[r.rule], o = x.raw, first = Math.abs((o.sl0 || x.sl) / x.entry - 1), idea = saw({ rule: r.rule, sym: x.sym, side: x.side, move: r.move, usual: r.usual, lvl: r.lvl, vol: r.vol }, r.by);
      if (R.fam === "jump") return {
        why: `${idea} That makes it one coin on its own, and a jump like that usually gives some back, so ${x.who} sold it to buy back lower. In three years of tests about 7 in 10 of these made money. The ones that lose cost more than twice what a win makes.`,
        lev2: `It was sold in ${o.of} equal pieces. The first buys back once a third of the jump has come off, the second at two thirds, and the last once the whole jump has. The stop is ${f.pc(first)} above, ${first < r.move * LIM.wide * 0.999 ? "the widest it's allowed to be" : "three times the jump"}, so a bit more climbing shouldn't reach it. ${risked(x.all)}${r.half ? HALF : ""}`,
        time: `It gets up to 8 hours. By then the jump has either given something back or settled at its new price, so it buys back either way. In tests ${GOT[r.rule]} got to their price first, and most of the rest ran out of time.`,
      };
      const mv = o.moved || 0, safe = G.worth(x, x.sl) > 0;
      return {
        why: `${idea} A move like that sometimes keeps going, so ${x.who} went with it. About 6 in 10 of these lose, so the ones that run have to pay for them.`,
        lev2: `${f.name(x.sym)} normally covers ${f.pc(r.atr)} in ${R.tf}. The stop started ${f.pc(first)} away, ${R.m} times that, so everyday wobble shouldn't reach it. The bet was sized to lose about ${f.brief(o.risk)} there.${r.half ? HALF : ""} ${mv ? `The stop has moved ${mv === 1 ? "once" : `${mv} times`} behind the best price${safe ? ", and this trade can't lose now unless price jumps past it" : ""}.` : "It moves behind the price as the trade goes well, and never back."} The far price is ${LIM.far} times the first stop. Few get there; most winners are closed by the stop.`,
        time: `There's no rush. It stays in while the move lasts, up to 10 days. In tests these lasted about ${LASTS[r.rule]} on average.`,
      };
    }
    // The same reason in one line, for the list of open trades.
    const line = (t) => { const r = t.r, R = ours(t) && RULES[r.rule]; return !R ? "" : r.lost ? "Picked up again from Vembit, without its notes." : R.fam === "jump" ? `Up ${f.pc(r.move)} in ${R.say} while the market was calm.` : `Closed ${t.side > 0 ? "above" : "below"} every price of the last ${R.say}.`; };
    return { enter, leave, reasons, saw, line };
  }

  const Desk = { make, fresh, renew, tie, day, move, shared, pack, choices, theirs, mark, away, leave, scrap, ours, ideas, pieces, spread, fit, marks, older };
  if (node) module.exports = Desk; else root.Desk = Desk;
})(typeof self !== "undefined" ? self : this);
