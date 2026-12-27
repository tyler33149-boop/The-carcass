/* Real money. This is the only file that asks Vembit to do anything with it: it sends the orders, reads back what happened, moves the
   stops and closes trades. What it holds to:
   - An order goes out once, with its own id, a stop and a target, and it's written down before it goes. If the answer is lost, the trade is
     looked for by that id. It is never sent again.
   - Vembit's figures are the ones that count: the price a trade got, what it made, and what's in the bank.
   - Nothing new goes in unless the account was read in the last minute and a half, Vembit is taking orders, no other order is up in the
     air, and today's limit isn't used up.
   Everything outside (the clock, the calls, the account) is handed in, so all of it can be tested without a cent moving. */
(function (root) {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const T = node ? require("./team.js") : root.Team, G = node ? require("./core.js") : root.Goal, Desk = node ? require("./desk.js") : root.Desk;
  const { Q, RULES, LIM } = T, r2 = G.r2, copy = (x) => JSON.parse(JSON.stringify(x)), sum = (l, f) => l.reduce((a, x) => a + f(x), 0);
  const EVERY = 30000; // how often the account is read
  const OLD = 90000; // nothing new goes in on figures older than this
  const SURE = 150000; // an order nobody has answered for could still turn up for this long
  const REST = 6e5; // how long new orders wait after three refusals in a row
  const GIVEUP = 3e5; // how long to wait for the history to list a trade that has ended
  const ODD = 0.5, TWICE = 40000; // money that nothing explains has to be there twice, this far apart, before it counts as put in or taken out

  // ---------------------------------------------------------------- what a call that failed means
  const AGAIN = "Vembit needs you to connect it again, in claude.ai Settings, Connectors.", NOTALLOWED = "This page isn't allowed to place orders on Vembit. Allow it in the page's permissions, then try again.", RELOAD = "This page can't place orders right now. Reload it and try again.", MANY = "There were too many orders at once. Give it a few seconds.", PAUSED = "Vembit has paused trading.";
  const SAID = {
    insufficient_funds: "There isn't enough free money in your Vembit account for it.", market_closed: "That market is closed right now.", price_unavailable: "Vembit has no price for it right now.", forbidden_scope: "Your Vembit connection can only read. It needs permission to trade.",
    trading_halted: PAUSED, api_trading_halted: PAUSED, rate_limited: MANY, not_found: "It isn't open any more.", unauthorized: AGAIN, key_revoked: AGAIN, key_expired: AGAIN, ip_not_allowed: AGAIN, invalid_request: "",
  };
  const PAGE = {
    approval_required: "It needs your OK. Try again and tap Allow when Claude asks, or tell it to always allow this.", consent_required: NOTALLOWED, not_in_manifest: NOTALLOWED, blocked_by_policy: NOTALLOWED, not_granted: NOTALLOWED,
    needs_reauth: "Vembit needs you to sign in again, in claude.ai Settings, Connectors.", server_not_connected: "Vembit isn't connected. Check claude.ai Settings, Connectors.", selection_required: "Vembit isn't connected. Check claude.ai Settings, Connectors.", server_not_found: "Vembit isn't connected. Check claude.ai Settings, Connectors.",
    rate_limited: MANY, bad_request: RELOAD, transform_error: RELOAD, self_only: RELOAD, held_export: RELOAD, capability_disabled: RELOAD, capability_removed: RELOAD, user_changed: RELOAD,
  };
  // no: it certainly wasn't done. Anything else may have been, so it has to be looked up. say: one plain sentence for the owner.
  function kind(e) {
    const c = (e && e.code) || "";
    if (c === "tool_error") {
      const l = [e.message].concat(((e.result && e.result.content) || []).map((x) => x && x.text)), m = l.map((x) => /^([a-z_]+):\s*([\s\S]*)$/.exec(String(x || ""))).find(Boolean), k = m && m[1];
      return k && k in SAID ? { no: true, code: k, say: SAID[k] || `Vembit said: ${m[2].replace(/\s+/g, " ").trim().slice(0, 160).replace(/[.]?$/, ".")}` } : { no: false, code: k || "unclear", say: "Vembit's answer wasn't clear." };
    }
    return c in PAGE ? { no: true, code: c, say: PAGE[c] } : { no: false, code: c || "unclear", say: "Vembit didn't answer." };
  }

  // ---------------------------------------------------------------- order ids. The team's say which rule, coin, quarter-hour and piece it was, so two
  // copies of Haul can't both open the same trade, and a trade whose record was lost can be put back together.
  const isTeam = (t) => !!(t.r && t.r.v === 7), idOf = (t) => `haul-${t.r.rule}-${t.symbol}-${t.b0}-${t.pc}-${t.of}`, mineId = (now) => `haul-me-${now.toString(36)}-${(Math.random() + 1).toString(36).slice(2, 9)}`;
  function read(id) {
    const m = /^haul-(\w+)-([A-Za-z0-9]+)-(\d+)-(\d)-(\d)$/.exec(id || "");
    if (m && RULES[m[1]]) return { team: true, rule: m[1], sym: m[2], b0: +m[3], pc: +m[4], of: +m[5] };
    return /^haul-me-/.test(id || "") ? { team: false } : null;
  }

  // ---------------------------------------------------------------- what the team may use: what you gave it, plus what it has made since, less what it
  // has lost, and never more than there is. rm: {use: what it was given, base: its record when it was given that, lev: your leverage limit}
  const pot = (rm, st) => Math.max(0, r2(Math.min(st.cash, (rm.use || 0) + st.bot.won - st.bot.lost - (rm.base || 0))));
  function money(rm, st, free) {
    const cash = pot(rm, st);
    return { cash, free: Math.max(0, r2(Math.min(free, cash - sum(st.bot.open, (t) => t.stake)))), peak: cash * Math.max(1, (st.peak || 0) / Math.max(st.cash, 0.01)), mult: +st.bot.risk || 1, lev: rm.lev || 0 };
  }
  // The owner's Vembit bots that are trading real money right now, on this same balance.
  const bots = (a) => ((a && a.bots) || []).filter((b) => b.status === "live").map((b) => ({ name: String(b.name || "A bot"), lev: (b.risk && b.risk.leverage) || 0 }));

  const net = (x) => (x.pnl || 0) - (x.fee || 0) - (x.closeFee || 0); // Vembit's own result leaves out what it charged on top
  const tidy = (x) => +x.toPrecision(8);

  // ---------------------------------------------------------------- what Vembit charges, which it does in one of two ways
  // The big coins have a fee: 0.02% of the whole position leaves the balance the moment a trade opens and again when it closes, in whole
  // cents, and Vembit's own running result shows neither. Everything else has a gap between two prices: you get in at the near side of it
  // and out at the far side, and the running result has that in it already.
  const later = (p) => (p.halfSpread > 0 ? 0 : Math.round(p.margin * p.leverage * (p.lockedFeeRate || 0) * 100) / 100); // the fee to get out
  // As shares of the whole position. left: what still has to come off the price's move. both: getting in and out. null: Vembit hasn't said.
  function cost(p) {
    const size = p.margin * p.leverage, half = p.halfSpread > 0 ? p.halfSpread / p.entry : 0, fees = (p.fee || 0) + later(p);
    return size > 0 && p.entry > 0 && (half || p.lockedFeeRate > 0 || p.fee > 0) ? { left: half + fees / size, both: 2 * half + fees / size } : null;
  }
  const made = (p) => (p.unrealisedPnl || 0) - (p.fee || 0) - later(p); // what a trade Vembit has open would come to if it closed now

  function make(io) {
    let acct = null, seen = 0, tried = -Infinity, due = 0, fault = "", outside = [], known = new Set(), refused = 0, hold = 0, reading = null;
    const notes = new Map(); // every order sent from here, as it was when it went, by its id
    const shut = new Set(); // positions known to be closed, so an older answer can't bring one back
    const ended = new Map(); // trades closed from here, until the history lists them too
    const told = new Map(); // when Vembit last said something about a position
    const margins = new Map(); // what went into each open position, Haul's or not, with the fee it took to open
    const lanes = { me: [], team: [], out: [] }, going = {}, moving = new Set(), leaving = new Set(), tries = new Map();

    const all = () => { const b = io.book(); return b ? b.open.concat(b.bot.open).filter((t) => t.oid) : []; };
    const byOid = (id) => all().find((t) => t.oid === id), byPid = (id) => all().find((t) => t.pid === id);
    const soon = (ms = 400) => { const at = io.now() + ms; due = due ? Math.min(due, at) : at; };
    const whose = (t) => (isTeam(t) ? `The team's ${io.name(t.symbol)}` : `Your ${io.name(t.symbol)}`);
    const keep = () => { io.save(); io.change(); };
    // Each lane does one thing at a time, so only one question from Claude is ever waiting in it.
    async function run(k, f) {
      if (going[k]) return; going[k] = true;
      while (lanes[k].length) try { await f(lanes[k].shift()); } catch (e) { console.error(e); soon(); }
      going[k] = false;
    }

    // ---------------------------------------------------------------- getting in
    // The trades are already in the account. o.till: sooner than this, or not at all.
    function send(list, o = {}) {
      for (const t of list) {
        Object.assign(t, { v: "sending", cost: G.FEE, stake: Math.floor(t.stake * 100 + 1e-6) / 100, oid: isTeam(t) ? idOf(t) : mineId(io.now()) }); // Vembit keeps whole cents
        notes.set(t.oid, copy(t)); lanes[isTeam(t) ? "team" : "me"].push({ oid: t.oid, till: o.till || 0 });
      }
      Desk.tie(io.book()); keep(); run("me", put); run("team", put);
    }
    async function put(j) {
      let t = byOid(j.oid); if (!t || t.v !== "sending") return;
      if (j.till && io.now() > j.till) return drop(rest(t), `${isTeam(t) && all().some((x) => x.cs === t.cs && x.pid) ? "The rest" : "It"} waited too long to be sent.`);
      const over = tooBig(t); if (over) return drop([t].concat(rest(t).filter((x) => x !== t)), over);
      t.sent = io.now();
      try {
        const a = await io.call("open_position", { symbol: t.symbol, side: t.side > 0 ? "long" : "short", leverage: t.lev, margin: t.stake, sl: tidy(t.sl), tp: tidy(t.tp), clientOrderId: t.oid }), p = a && a.position;
        if (!p || !p.id) throw new Error("no position in the answer");
        refused = 0; took(j.oid, p);
      } catch (e) {
        const k = kind(e); t = byOid(j.oid); if (!t || t.v !== "sending") return soon();
        if (k.no) {
          const small = /minimum margin is \$(\d+(?:\.\d+)?)/i.exec(k.say); if (small) io.learn(t.symbol, +small[1]); else if (++refused >= 3) hold = io.now() + REST;
          return drop([t].concat(rest(t).filter((x) => x !== t)), k.say);
        }
        t.v = "checking"; t.lost = io.now(); const l = rest(t); if (l.length) drop(l, "Vembit stopped answering partway through."); soon(); keep();
      }
    }
    // The last look before money moves: whatever asked for this order, it has to be inside the limits you set.
    function tooBig(t) {
      const rm = io.rm(), b = io.book(), team = sum(b.bot.open, (x) => x.stake);
      if (!Number.isInteger(t.lev) || t.lev < 1 || t.lev > (rm.lev || 1000)) return `${t.lev}x is over your limit of ${rm.lev || 1000}x.`;
      if (!(t.stake > 0) || !(t.sl > 0) || !(t.tp > 0)) return "It wasn't put together right.";
      const least = io.least(t.symbol); if (t.stake < least - 1e-9) return `Vembit's smallest trade is ${G.plain(least)}.`;
      return (isTeam(t) ? team > pot(rm, b) + 0.005 : sum(b.open, (x) => x.stake) + team > b.cash + 0.005) ? `It's over your limit on how much can go in${isTeam(t) ? " for the team" : ""}.` : "";
    }
    // The pieces of the same idea that haven't gone in yet.
    const rest = (t) => (isTeam(t) ? all().filter((x) => x.cs === t.cs && x.v === "sending") : t.v === "sending" ? [t] : []);
    // Takes orders that never went in back out of the account. why: said out loud, unless it was the owner's own doing.
    function drop(l, why) {
      if (!l.length) return; const t = l[0], r = Desk.scrap(io.book(), l, why); for (const x of l) notes.delete(x.oid);
      if (why) io.say(r.of > 1 && r.in ? `Only ${r.in} of ${r.of} pieces of ${io.name(t.symbol)} went in. ${why}` : `${whose(t)} trade didn't go in. ${why}`, true);
      keep();
    }
    // Vembit has it. If the account on the screen was swapped for another copy meanwhile, it's added to that one.
    function took(oid, p) {
      const b = io.book(), was = byOid(oid); if (was && (shut.has(p.id) || b.done.concat(b.bot.done).some((d) => d.pid === p.id))) return drop([was], ""); // the same order from before, and that trade is over
      const t = was || pick(p); if (!t) return;
      Object.assign(t, { pid: p.id, v: "open" }); if (p.openTime) t.at = p.openTime; delete t.lost; told.set(p.id, io.now()); fit(t, p); soon();
      if (t.want) { const w = t.want; delete t.want; return close(t, w); }
      keep(); if (io.opened) io.opened(t);
    }
    // How Vembit has a trade is how it is.
    function fit(t, p) {
      margins.set(p.id, p.margin + (p.fee || 0)); if (p.entry > 0) t.entry = p.entry; if (p.margin > 0) t.stake = p.margin; if (p.leverage > 0) t.lev = p.leverage;
      const c = cost(p); if (c) Object.assign(t, { cost: c.left, fees: c.both, paid: p.fee || 0 });
      if (t.mv || moving.has(p.id)) return; // it's about to change
      t.vs = [p.sl || 0, p.tp || 0];
      if (p.sl > 0) { delete t.bare; if (Math.abs(p.sl / t.sl - 1) > 1e-7) { t.sl = p.sl; t.wiped = t.side * (t.sl - t.entry * (1 - t.side * G.wipe(t.lev, t.fees))) <= t.entry * 1e-9; } } else if (isTeam(t)) t.mv = 1; else t.bare = true;
      if (p.tp > 0) t.tp = p.tp; else if (isTeam(t)) t.mv = 1;
    }
    // A trade of Haul's that this account has no record of, put back together from its id.
    function pick(p) {
      const b = io.book(), x = read(p.clientOrderId); if (!b || !x || shut.has(p.id)) return null;
      let t = notes.has(p.clientOrderId) ? copy(notes.get(p.clientOrderId)) : null; const side = p.side === "long" ? 1 : -1, far = Math.min(LIM.cap, G.wipe(p.leverage));
      if (!t) {
        t = { id: p.clientOrderId, symbol: p.symbol, tf: x.team ? "15m" : "5m", goal: x.team ? "" : b.active, side, entry: p.entry, stake: p.margin, lev: p.leverage, sl: p.sl || p.entry * (1 - side * far), tp: p.tp || p.entry * (1 + side * far), wiped: false, kind: "market", from: 0, at: p.openTime, seen: io.now() }; t.sl0 = t.sl;
        if (x.team) {
          const mate = b.bot.open.concat(b.bot.done).find((o) => { const y = read(o.oid); return y && y.team && y.rule === x.rule && y.sym === x.sym && y.b0 === x.b0; }), hold2 = RULES[x.rule].fam === "jump" ? LIM.hold : LIM.long;
          Object.assign(t, { tr: T.owner(x.rule), till: (x.b0 + hold2) * Q, cs: mate ? mate.cs : `v${x.b0}${x.sym}${x.rule}`, move: "", risk: r2(t.stake * t.lev * Math.abs(t.sl / t.entry - 1)), b0: x.b0, q: x.b0 - 1, now: true, pc: x.pc, of: x.of, r: { v: 7, rule: x.rule, lost: 1 } });
        }
      }
      delete t.sent; Object.assign(t, { oid: p.clientOrderId, pid: p.id, v: "open", live: true, cost: G.FEE }); told.set(p.id, io.now()); (x.team ? b.bot.open : b.open).push(t); fit(t, p); Desk.tie(b);
      return t;
    }

    // ---------------------------------------------------------------- getting out
    function close(t, why) {
      if (!t || t.v === "closing") return;
      if (t.v === "sending" && !t.sent) return drop([t], "");
      if (!t.pid) { t.want = why; return keep(); } // it's still on its way in, so it's closed as soon as it's there
      Object.assign(t, { v: "closing", why0: why, shutAt: io.now() }); keep(); leave(t.pid);
    }
    function leave(pid) { if (leaving.has(pid)) return; leaving.add(pid); lanes.out.push(pid); run("out", (id) => shutOne(id).finally(() => leaving.delete(id))); }
    // How long to leave it before trying to close the same one again: 15 seconds, then twice as long each time, up to five minutes.
    const wait = (pid) => { const n = (tries.get(pid) || 0) + 1; tries.set(pid, n); return Math.min(3e5, 7500 * 2 ** n); };
    async function shutOne(pid) {
      let t = byPid(pid); if (!t || t.v !== "closing") return;
      try { const a = await io.call("close_position", { id: pid }); done(a && a.closed); cashIs(a && a.cash); }
      catch (e) {
        const k = kind(e); t = byPid(pid); if (!t || t.v !== "closing") return; told.set(pid, io.now()); t.shutAt = io.now();
        if (k.no && k.code !== "not_found") { const first = !tries.has(pid); t.v = "open"; t.again = io.now() + wait(pid); if (t.why0 === "you" || first) io.say(`${whose(t)} trade is still open. ${k.say}`, true); }
      } // already closed, or nobody knows: the next look at the account says which
      soon(); keep();
    }
    async function closeAll() {
      lanes.me.length = lanes.team.length = lanes.out.length = 0; leaving.clear(); for (const t of all()) if (t.v === "sending" && !t.sent) drop([t], "");
      for (const t of all()) if (t.pid) Object.assign(t, { v: "closing", why0: "you", shutAt: io.now() }); else t.want = "you";
      keep();
      try {
        const a = (await io.call("close_all_positions", {})) || {}; for (const c of a.closed || []) done(c);
        for (const x of a.errors || []) { const t = byPid(x.id), k = kind({ code: "tool_error", message: `${x.code}: ${x.message}` }); if (t) t.v = "open"; io.say(`${t ? whose(t) : `The ${io.name(x.symbol)}`} trade is still open. ${k.say}`, true); }
        cashIs(a.cash);
      } catch (e) {
        const k = kind(e); if (k.no) { for (const t of all()) if (t.v === "closing") t.v = "open"; io.say(`Nothing was closed. ${k.say}`, true); }
      } // if nobody answered, the next look at the account finds what's still open and closes it one by one
      soon(); keep();
    }
    // One that was opened outside Haul.
    async function closeOther(id) {
      const p = outside.find((x) => x.id === id); if (!p || leaving.has(id)) return; leaving.add(id); io.change();
      try { const a = await io.call("close_position", { id }); done(a && a.closed); cashIs(a && a.cash); } catch (e) { const k = kind(e); if (k.code !== "not_found") io.say(`The ${io.name(p.symbol)} trade is still open. ${k.say}`, true); } finally { leaving.delete(id); }
      soon(); io.change();
    }
    const REASON = { tp: "target", sl: "stop", liquidated: "wiped" }, whyOf = (t, c) => (c.reason === "sl" && t.wiped ? "wiped" : REASON[c.reason] || (c.reason === "manual" && t.why0) || "site");
    // c: a finished trade as Vembit lists it. l: that, and any part of it that was taken off earlier.
    function finish(t, c, l) { shut.add(c.id); margins.delete(c.id); tries.delete(c.id); io.out(t, c.exit, whyOf(t, c), c.closeTime || io.now(), r2(sum(l, net))); notes.delete(t.oid); }
    function done(c) { if (!c || !c.id) return; shut.add(c.id); ended.set(c.id, c); margins.delete(c.id); const t = byPid(c.id); if (t && !c.parts) finish(t, c, [c]); } // one with parts waits for the history, which has them all
    // What's in the bank, worked out from an answer that only gives the cash.
    function cashIs(x) { const b = io.book(); if (b && isFinite(x) && x !== null && x !== undefined) { b.cash = r2(x + sum([...margins.values()], (m) => m) - extra(b)); Desk.tie(b); } }

    // ---------------------------------------------------------------- stops and targets
    const move = (t) => { if (!t) return; t.mv = 1; delete t.mvAt; io.change(); };
    async function moveOne(pid) {
      let t = byPid(pid); const sl = tidy(t.sl), tp = tidy(t.tp), x = io.price(t.symbol);
      if (x && io.now() - x.at < 60000 && t.side * (x.p - sl) <= 0) { delete t.mv; return close(t, "stop"); } // price is already past where the stop should go
      moving.add(pid);
      try {
        await io.call("set_tp_sl", { id: pid, sl, tp }); t = byPid(pid); told.set(pid, io.now());
        if (t) { t.vs = [sl, tp]; delete t.bare; if (tidy(t.sl) === sl && tidy(t.tp) === tp) delete t.mv; }
      } catch (e) {
        const k = kind(e); t = byPid(pid);
        if (t && k.code === "not_found") { delete t.mv; soon(); }
        else if (t && k.no && k.code !== "rate_limited") {
          delete t.mv; const v = t.vs || []; if (v[1]) t.tp = v[1];
          if (v[0]) { t.sl = v[0]; io.say(`${whose(t)} stop and target are back where they were. ${k.say}`, true); } else if (!t.bare) { t.bare = true; io.say(`${whose(t)} trade has no stop on Vembit. ${k.say}`, true); }
        }
        else if (t) t.mvAt = io.now() + 5000; // the same place either way, so it can be sent again
      } finally { moving.delete(pid); }
      keep();
    }

    // ---------------------------------------------------------------- reading it back
    // What the open trades paid to get in is still part of the bank here, and comes off each one's own result instead. Otherwise it would
    // look like money that left without a trade, and then came back.
    const base = (a, P) => r2(a.equity - a.unrealisedPnl + sum(P, (p) => p.fee || 0)), extra = (b) => (b.led && b.led.odd > 0 ? b.led.odd : 0);
    const account = async () => { const a = await io.call("get_account", {}, true); if (!a || !isFinite(a.equity) || !isFinite(a.unrealisedPnl)) throw new Error("not an account"); return a; };
    const sync = () => reading || (reading = look().finally(() => { reading = null; }));
    async function look() {
      const at = io.now(); tried = at; due = 0; let a, P;
      try { const [x, y] = await Promise.all([account(), io.call("list_positions", {}, true)]); a = x; P = y && y.positions; if (!Array.isArray(P)) throw new Error("not a list"); }
      catch (e) { fault = kind(e).say; io.change(); return false; }
      const b = io.book(); if (!b) return false; acct = a; seen = at; fault = "";
      const was = b.open.length + b.bot.open.length, used = new Set(), gone = [], never = []; let changed = false;
      const like = (t, x) => (x.clientOrderId ? x.clientOrderId === t.oid : x.symbol === t.symbol && (x.side === "long") === t.side > 0 && x.leverage === t.lev && Math.abs(x.margin - t.stake) < 0.011 && x.openTime > (t.sent || t.at) - 60000 && !used.has(x.id) && !byPid(x.id) && !shut.has(x.id));
      for (const id of [...margins.keys()]) if (!((told.get(id) || 0) > at)) margins.delete(id); // one that went in while this was being read stays
      for (const p of P) if (!shut.has(p.id)) margins.set(p.id, p.margin + (p.fee || 0));
      for (const t of all()) {
        const p = t.pid ? P.find((x) => x.id === t.pid) : P.find((x) => x.clientOrderId === t.oid) || (t.v === "checking" && P.find((x) => like(t, x)));
        if (p) {
          used.add(p.id); if (shut.has(p.id)) continue;
          if (!t.pid) { if (t.v === "checking") took(t.oid, p); continue; } // otherwise its own answer is on the way
          if (at < (told.get(p.id) || 0)) continue; // older than what Vembit has said since
          fit(t, p); delete t.away; if (t.v === "closing" && !leaving.has(p.id) && at > t.shutAt && !(t.again > at)) { t.again = at + wait(p.id); leave(p.id); } // still there, so closing it didn't happen
        } else if (t.pid) { if (at > (told.get(t.pid) || 0)) gone.push(t); }
        else if (t.v === "checking" && at > t.lost + SURE) never.push(t);
      }
      const others = [], old = new Set(b.done.concat(b.bot.done).map((d) => d.pid));
      for (const p of P) { if (used.has(p.id) || shut.has(p.id) || old.has(p.id)) continue; if (read(p.clientOrderId)) { if (pick(p)) changed = true; } else others.push(p); }
      outside = others; const left = [...known].filter((id) => !P.some((p) => p.id === id)); known = new Set(P.map((p) => p.id));

      // The history says how a trade ended, and whether money came in or went out without one.
      const L = b.led; let now2 = base(a, P); if (gaps(P)) changed = true;
      if (gone.length || never.length || left.length || !L || Math.abs(now2 - L.base) >= 0.005) {
        let h, a2; try { h = await past(gone.concat(never), L); a2 = await account(); } catch (e) { left.forEach((id) => known.add(id)); soon(5000); io.change(); return false; }
        if (io.book() !== b) { soon(); return false; } // another copy of the account came in while this was being read
        gaps(P.concat(h));
        for (const t of gone) {
          if (!all().includes(t)) continue; const l = h.filter((x) => x.id === t.pid || String(x.id).startsWith(t.pid + "-p")), z = l.find((x) => x.id === t.pid); if (z) { finish(t, z, l); continue; }
          t.away = t.away || at; if (io.now() - t.away <= GIVEUP) continue;
          const x = io.price(t.symbol), p = x ? x.p : t.entry, hit = t.side * (p - t.tp) >= 0 ? "target" : t.side * (p - t.sl) <= 0 ? "stop" : "site"; shut.add(t.pid); io.out(t, hit === "target" ? t.tp : p, hit, io.now()); io.say(`Vembit hasn't listed how ${whose(t).replace(/^The/, "the").replace(/^Your/, "your")} trade ended, so its result is worked out from the price.`, true);
        }
        for (const t of never) {
          if (!all().includes(t) || t.v !== "checking") continue; const z = h.find((x) => like(t, x)); if (z) { t.pid = z.id; finish(t, z, [z]); continue; }
          const team = isTeam(t); Desk.scrap(b, [t], "Vembit has no record of it."); notes.delete(t.oid); io.say(`${team ? `The team's ${io.name(t.symbol)}` : `Your ${io.name(t.symbol)}`} order never went in. Vembit has no record of it.`, true);
        }
        const same = Math.abs(base(a2, P) - now2) < 0.005, waiting = all().some((t) => t.away) || left.some((id) => !shut.has(id) && !h.some((x) => x.id === id)); acct = a2; now2 = base(a2, P);
        for (const id of left) if (!h.some((x) => x.id === id) && !shut.has(id)) known.add(id); // keep looking for it
        if (!same) soon(2000); else if (!waiting || !L || at - (L.slow || (L.slow = at)) > GIVEUP) ledger(b, now2, h); changed = true;
      } else if (L.odd !== undefined) { delete L.odd; delete L.oddAt; }
      const n = b.cash; b.cash = r2(now2 - extra(b)); if (!(b.peak > 0)) b.peak = b.cash; Desk.tie(b);
      if (changed || was !== b.open.length + b.bot.open.length || Math.abs(n - b.cash) >= 0.005) io.save(); io.change(); return true;
    }
    // The gap each market has between its two prices, from the last trade there was on it, so the ticket can say what the next one costs.
    // l: trades, newest first. It's kept with your limits, because a page that has just opened hasn't read any.
    function gaps(l) {
      const rm = io.rm(), was = JSON.stringify(rm.gaps || {}), g = Object.assign({}, rm.gaps), had = new Set();
      for (const p of l) { if (had.has(p.symbol) || !cost(p)) continue; had.add(p.symbol); if (p.lockedFeeRate > 0) delete g[p.symbol]; else if (p.halfSpread > 0) g[p.symbol] = p.halfSpread; }
      if (JSON.stringify(g) === was) return false; rm.gaps = g; return true;
    }
    const gap = (s) => (io.rm().gaps || {})[s] || 0;
    // Finished trades, back to the last one already counted, and further if one that's being looked for isn't there yet.
    async function past(want, L) {
      const out = [], since = L ? L.at - 60000 : Infinity, from = Math.min(...want.map((t) => (t.sent || t.at) - 60000), Infinity); let before;
      for (let i = 0; i < 12; i++) {
        const a = await io.call("get_history", Object.assign({ limit: 100 }, before ? { before } : {}), true), l = a && a.trades; if (!Array.isArray(l)) throw new Error("not a history"); out.push(...l);
        before = a.nextBefore; const last = l.length ? l[l.length - 1].closeTime : 0, all2 = want.every((t) => { const x = out.find((y) => (t.pid ? y.id === t.pid : y.clientOrderId === t.oid)); return x && out.filter((y) => String(y.id).startsWith(x.id + "-p")).length >= (x.parts || 0); });
        if (!before || (last < since && (all2 || last < from))) break;
      }
      return out;
    }
    // What came in or went out without a trade. The bank should have changed by what the finished trades made, and nothing else.
    function ledger(b, cash, list) {
      for (const x of list) ended.delete(x.id); const h = list.concat([...ended.values()]);
      const L = b.led, top = h.reduce((m, x) => Math.max(m, x.closeTime || 0), L ? L.at : 0), next = { base: cash, at: top, ids: h.filter((x) => x.closeTime > top - 60000).map((x) => x.id) };
      if (!L) { b.led = next; return; }
      const fresh = h.filter((x) => x.closeTime > L.at - 60000 && !L.ids.includes(x.id)), odd = r2(cash - L.base - sum(fresh, net));
      if (odd > 0 && cash < ODD && fresh.some((x) => x.reason === "liquidated")) { b.led = next; return; } // the account ran out: what Vembit covered isn't money coming in
      if (Math.abs(odd) >= ODD) { const same = L.odd !== undefined && Math.abs(L.odd - odd) < 0.02; if (!same) { L.odd = odd; L.oddAt = io.now(); return; } if (io.now() - L.oddAt < TWICE) return; }
      b.led = next; if (odd >= ODD) io.put(odd); else if (odd <= -ODD) io.gone(odd);
    }

    // ---------------------------------------------------------------- the clock, and what may go in
    // Opened again: an order that was on its way has to be looked for, and one that was being closed is closed again if it's still there.
    function start() { for (const t of all()) if (t.v === "sending") { t.v = "checking"; t.lost = io.now(); } else if (t.v === "closing") { t.shutAt = 0; delete t.again; } return sync(); }
    function tick() {
      const now = io.now(); if (!io.book()) return; if (now - tried >= EVERY || (due && now >= due)) sync();
      for (const t of all()) { if (t.v !== "open") continue; if (isTeam(t) && t.till && now >= t.till) { if (now >= (t.again || 0)) close(t, "time"); } else if (t.mv && !moving.has(t.pid) && now >= (t.mvAt || 0)) moveOne(t.pid); }
    }
    // Why nothing new can go in right now, or "" if it can.
    function block() {
      const now = io.now(), k = acct && acct.apiKey && acct.apiKey.scopes;
      if (!seen) return fault || "Still reading your Vembit account.";
      if (now - seen > OLD) return "Vembit hasn't answered for a while, so nothing new can go in.";
      if (acct.tradingHalted || acct.apiTradingHalted) return "Vembit has paused trading. What's open can still be closed.";
      if (Array.isArray(k) && !k.includes("trade")) return SAID.forbidden_scope;
      if (all().some((t) => t.v === "checking")) return "Still checking the last order with Vembit. Give it a minute.";
      if (hold > now) return "Three orders in a row were refused, so new ones are waiting ten minutes.";
      return io.bank() < io.floor() ? "Today's loss limit has been reached, so nothing new goes in until tomorrow." : "";
    }
    const again = () => { refused = hold = 0; };
    // What's free for a new trade: what we make it, or what Vembit says, whichever is less.
    function free() { const b = io.book(); if (!b || !acct) return 0; const l = all(), stake = (x) => x.stake + (x.paid || 0); return Math.max(0, r2(Math.min(b.cash - sum(l, stake) - sum(outside, (p) => p.margin + (p.fee || 0)), acct.available - sum(l.filter((t) => !t.pid || (t.sent || 0) >= seen), stake)))); }
    const view = () => ({ seen, fault, account: acct, outside: outside.filter((p) => !shut.has(p.id)), held: hold > io.now(), busy: all().filter((t) => t.v !== "open").length });
    // What the trades opened outside Haul are up or down, fees off, as of the last look.
    const other = () => r2(sum(outside.filter((p) => !shut.has(p.id)), made));
    return { start, sync, tick, send, close, closeAll, closeOther, move, block, again, free, view, other, gap };
  }

  const Real = { make, kind, read, pot, money, bots, cost, made };
  if (node) module.exports = Real; else root.Real = Real;
})(typeof self !== "undefined" ? self : this);
