// 40-trade.js: the trading socket. It holds the rules and the arithmetic and knows no platform by name.
// A plug (see 41-plug-vembit.js) turns one platform's answers into the plain shapes used here:
//   account  {equity, cash, free, pnl, currency, halted}
//   market   {symbol, name, kind, open, maxLeverage, minMargin, maxMargin}
//   position {id, symbol, side, margin, leverage, entry, price, liq, stop, target, pnl}     side: "buy" | "sell"
//   order    {id, symbol, side, type, price, margin, leverage, status}
//   closed   {id, symbol, side, margin, leverage, entry, exit, pnl, openedAt, closedAt, reason}
// A platform that counts in lots gives {lots, perPoint} in place of margin and leverage; perPoint is what one whole step in
// price is worth in the account's own money. A plug that can only look says looks: true, and nothing can be placed there.
// A plug's writing calls (open, close, protect, cancel) throw {ran: "no"} when the order certainly didn't happen and
// {ran: "unknown"} when it might have. An order is sent once. After any answer but a clear no, the account is read.
const CX = window.CX = window.CX || {};
const K = CX.core, TR = CX.trade = {};
TR.LIMITS = { lossPct: 2, maxLeverage: 20, dayLossPct: 5 };   // where a new customer starts; theirs to change
TR.COST = 0.0004;   // about 0.04% of the size, in and out
TR.limits = l => { const o = { ...TR.LIMITS }; for (const k of Object.keys(o)) { const n = K.num((l || {})[k]); if (n != null && n > 0) o[k] = n; } o.lossPct = Math.min(100, o.lossPct); o.dayLossPct = Math.min(100, o.dayLossPct); return o; };

// Dollars won or lost when a position of this size goes from one price to another
TR.move = (symbol, side, size, from, to) => {
  const d = (side === "sell" ? -1 : 1) * (to - from) * size;
  return /^USD[A-Z]{3}$/.test(symbol) ? d / to : d / from;   // priced in the other currency: worth less in dollars as it rises
};
TR.ticket = t => ({ symbol: K.str(t?.symbol, 24).toUpperCase(), side: t?.side === "sell" ? "sell" : "buy", margin: K.num(t?.margin), leverage: K.num(t?.leverage), stop: K.num(t?.stop), target: K.num(t?.target) });

// Everything the customer should know before they tap, and every reason not to let them.
TR.check = function check(raw, { market, price, account, positions, limits, lostToday }) {
  const t = TR.ticket(raw), L = TR.limits(limits), problems = [], warnings = [], p = K.num(price), up = t.side === "buy";
  if (!market) return { ok: false, t, problems: [t.symbol ? `${t.symbol} isn't on your platform's list of markets.` : "Pick a market."], warnings };
  if (!market.open) problems.push(`${market.name} is closed right now.`);
  if (!(p > 0)) problems.push("There's no live price right now.");
  if (!(t.margin > 0)) problems.push("Say how much you want to put up.");
  else { if (market.minMargin && t.margin < market.minMargin) problems.push(`The smallest amount here is ${K.usd(market.minMargin)}.`); if (market.maxMargin && t.margin > market.maxMargin) problems.push(`The largest amount here is ${K.usd(market.maxMargin)}.`); }
  if (!(t.leverage >= 1) || !Number.isInteger(t.leverage)) problems.push("Borrowing must be a whole number, 1 or more.");
  else if (market.maxLeverage && t.leverage > market.maxLeverage) problems.push(`The most you can borrow here is ${market.maxLeverage} times.`);
  else if (t.leverage > L.maxLeverage) problems.push(`Your own limit is ${L.maxLeverage} times. Change it under Your limits if you mean it.`);
  if (!account) problems.push("Your account can't be read right now, so the trade can't be checked.");
  else { if (account.halted) problems.push("Your platform has stopped trading on this account.");
    if (account.free == null || account.equity == null) problems.push("Your platform didn't say how much is free to trade with.");
    else if (t.margin > account.free) problems.push(`You have ${K.usd(account.free)} free to trade with.`); }
  if (!(t.stop > 0)) problems.push("Set a stop: the price where the trade closes itself if you're wrong.");
  else if (p > 0 && (up ? t.stop >= p : t.stop <= p)) problems.push(`A stop on a ${up ? "buy" : "sell"} goes ${up ? "below" : "above"} the price now (${K.price(p)}).`);
  if (t.target != null && !(t.target > 0)) problems.push("The target must be a price.");
  else if (t.target != null && p > 0 && (up ? t.target <= p : t.target >= p)) problems.push(`A target on a ${up ? "buy" : "sell"} goes ${up ? "above" : "below"} the price now (${K.price(p)}).`);
  const out = { t, market, price: p, limits: L, problems, warnings };
  if (p > 0 && t.margin > 0 && t.leverage >= 1) {
    out.size = t.margin * t.leverage; out.cost = out.size * TR.COST; out.wipePct = 100 / t.leverage;
    if (t.stop > 0) { out.stopPct = Math.abs(t.stop - p) / p * 100; out.loss = Math.max(0, -TR.move(t.symbol, t.side, out.size, p, t.stop)) + out.cost; }
    if (t.target > 0) { out.targetPct = Math.abs(t.target - p) / p * 100; out.gain = TR.move(t.symbol, t.side, out.size, p, t.target) - out.cost; }
    const eq = account?.equity;
    if (out.loss != null && eq > 0) {
      out.lossPct = out.loss / eq * 100; out.most = eq * L.lossPct / 100;
      if (out.loss > out.most) problems.push(`You'd lose about ${K.usd(out.loss)} at the stop. Your own limit is ${L.lossPct}% of your account, ${K.usd(out.most)}. Put up less, borrow less or move the stop closer.`);
      const day = eq * L.dayLossPct / 100;
      if (lostToday == null) problems.push("Today's losses can't be read right now, so your daily limit can't be checked.");
      else if (lostToday >= day) problems.push(`You're down ${K.usd(lostToday)} today and your own daily limit is ${L.dayLossPct}% (${K.usd(day)}). Trading here opens again tomorrow.`);
      else if (lostToday + out.loss > day) warnings.push(`If this one loses too, you reach your daily limit of ${K.usd(day)}.`);
    }
    if (out.loss != null && out.loss > t.margin * 0.9) warnings.push("The stop is further away than the money you put up. Your platform may refuse it, or close the trade before the stop.");
    if (out.stopPct != null && out.stopPct < TR.COST * 400) warnings.push("The stop is so close that ordinary wobble will probably hit it.");
    if (out.gain != null && out.gain <= 0) warnings.push("The target is so close that fees eat the win.");
    else if (out.gain != null && out.loss != null && out.gain < out.loss) warnings.push(`You'd risk ${K.usd(out.loss)} to make ${K.usd(out.gain)}.`);
  }
  const same = (positions || []).filter(x => x.symbol === t.symbol);
  if (same.length) warnings.push(`You already have ${same.length === 1 ? "a trade" : same.length + " trades"} open in ${market.name}.`);
  out.ok = !problems.length; return out;
};
// The ticket in sentences. Only numbers from check() go in.
TR.words = function words(c) {
  if (!c.market || c.size == null) return [];
  const n = c.market.name, up = c.t.side === "buy", out = [`You put up ${K.usd(c.t.margin)} and ${up ? "buy" : "sell"} ${K.usd(c.size)} worth of ${n}. You make money if it goes ${up ? "up" : "down"}.`];
  if (c.loss != null) out.push(`If the price ${up ? "falls" : "rises"} ${c.stopPct.toFixed(2)}% to ${K.price(c.t.stop)}, the trade closes itself and you lose about ${K.usd(c.loss)}${c.lossPct != null ? `, ${c.lossPct.toFixed(1)}% of your account` : ""}.`);
  if (c.gain != null) out.push(`If it ${up ? "rises" : "falls"} ${c.targetPct.toFixed(2)}% to ${K.price(c.t.target)}, it closes and you make about ${K.usd(Math.max(0, c.gain))}.`);
  out.push(`Fees are about ${K.usd(c.cost)}, already counted. A fast market can jump past your stop. Then you lose more than this, and more than you put up.`);
  return out;
};
TR.lostToday = (closed, positions, now = Date.now()) => { if (!Array.isArray(closed)) return null; const from = K.dayStart(now), sum = closed.filter(x => x.closedAt >= from).reduce((n, x) => n + (x.pnl || 0), 0) + (positions || []).reduce((n, x) => n + Math.min(0, x.pnl || 0), 0); return Math.max(0, -sum); };
// How far the price may drift between the last look and the tap: a tenth of the way to the stop, at least 0.02%
TR.moved = (seen, price, stop) => Math.abs(price - seen) > Math.max(seen * 0.0002, Math.abs(seen - stop) * 0.1);

const near = (a, b) => a != null && b != null && Math.abs(a - b) <= Math.max(0.02, Math.abs(b) * 0.02);
TR.find = (t, rows, before, since) => (rows || []).find(x => !before.has(x.id) && x.symbol === t.symbol && x.side === t.side && (x.margin == null || near(x.margin, t.margin)) && (!x.openedAt || x.openedAt >= since - 60e3));
// Is the order in the account? Looks at open trades, then at ones that opened and already closed.
TR.look = async function look(plug, t, before, since, tries = 3, wait = 1500) {
  let read = false;
  for (let i = 0; i < tries; i++) {
    if (i) await K.sleep(wait);
    const [pos, hist] = await Promise.all([plug.positions().catch(() => null), plug.closed(20).catch(() => null)]);
    const open = TR.find(t, pos, before, since); if (open) return { found: "open", row: open };
    const gone = TR.find(t, (hist || []).filter(x => x.openedAt), before, since); if (gone) return { found: "closed", row: gone };
    if (pos && hist) read = true;
  }
  return { found: "", read };
};
let busy = false;
// Place one trade. seen = the price on screen when the customer tapped. save(patch) records each step before it is taken.
// Resolves {state, ...}: blocked | moved | placed | closed | refused | unsure. Only "placed" and "closed" mean it happened.
TR.place = async function place({ plug, ticket, seen, limits, save, wait }) {
  if (plug.looks) return { state: "blocked", problems: ["Carcass can only look at this account."] };
  if (busy) return { state: "blocked", problems: ["Another order is being placed. Wait for it to finish."] };
  busy = true;
  try {
    const t = TR.ticket(ticket); let price, account, positions, closed, markets;
    try { [price, account, positions, closed, markets] = await Promise.all([plug.quote(t.symbol), plug.account(), plug.positions(), plug.closed(100), plug.markets()]); }
    catch (e) { return { state: "blocked", problems: [`Your account couldn't be read, so nothing was sent. ${e.say || ""}`.trim()] }; }
    const c = TR.check(t, { market: markets.find(m => m.symbol === t.symbol), price: price.price, account, positions, limits, lostToday: TR.lostToday(closed, positions) });
    if (!c.ok) return { state: "blocked", problems: c.problems, check: c };
    if (!(seen > 0) || TR.moved(seen, c.price, t.stop)) return { state: "moved", price: c.price, check: c };
    const before = new Set([...positions, ...closed].map(x => x.id)), since = Date.now(), key = ("cx-" + K.id() + K.id()).slice(0, 40);
    try { await save({ status: "placing", key, sentAt: since, before: [...before].slice(0, 200), at: c.price }); }
    catch { return { state: "blocked", problems: ["This trade couldn't be written down first, so nothing was sent. Try again."] }; }
    let err = null; try { await plug.open(t, key); } catch (e) { err = e || {}; }   // once. never again for this ticket.
    if (err && err.ran === "no") { await save({ status: "refused", say: err.say || "" }).catch(() => {}); return { state: "refused", say: err.say || "Your platform said no." }; }
    const r = await TR.look(plug, t, before, since, 4, wait);
    const state = r.found === "open" ? "placed" : r.found === "closed" ? "closed" : "unsure";
    await save({ status: state, posId: r.row?.id || "", entry: r.row?.entry || null, doneAt: Date.now() }).catch(() => {});
    return { state, row: r.row || null, read: !!r.read, ...(state === "unsure" && err?.say ? { say: err.say } : {}) };
  } finally { busy = false; }
};
// A ticket whose answer got lost, looked at again. Reading only.
TR.again = async function again({ plug, saved, save, wait }) {
  const r = await TR.look(plug, TR.ticket(saved), new Set(saved.before || []), saved.sentAt || 0, 2, wait);
  if (!r.found) return { state: "unsure", read: r.read };
  const state = r.found === "open" ? "placed" : "closed"; await save({ status: state, posId: r.row.id, entry: r.row.entry || null, doneAt: Date.now() }); return { state, row: r.row };
};
// What an open position stands to lose at its stop, in words
TR.risk = (x, money = K.usd) => {
  if (x.stopUnknown) return "Your platform didn't say whether this has a stop. Look there.";
  const lots = x.lots != null, size = (x.margin || 0) * (x.leverage || 0); if (!lots && (!size || !x.entry)) return "";
  if (!(x.stop > 0)) return "No stop. This can lose more than you put up.";
  if (lots && !(x.perPoint > 0 && x.entry)) return `The stop is at ${K.price(x.stop)}.`;
  const v = lots ? (x.side === "sell" ? -1 : 1) * (x.stop - x.entry) * x.perPoint : TR.move(x.symbol, x.side, size, x.entry, x.stop); return v >= 0 ? `The stop at ${K.price(x.stop)} keeps about ${money(v)}.` : `At the stop, ${K.price(x.stop)}, you lose about ${money(-v)}.`;
};
// The market in numbers, for Trader. No opinion in it.
TR.read = function read(candles) {
  const c = (candles || []).filter(x => x && x.c > 0); if (c.length < 20) return null;
  const last = c[c.length - 1].c, w = c.slice(-14), tr = w.map((x, i) => { const p = c[c.length - 14 + i - 1]; return Math.max(x.h - x.l, p ? Math.abs(x.h - p.c) : 0, p ? Math.abs(x.l - p.c) : 0); }), avg = n => c.slice(-n).reduce((s, x) => s + x.c, 0) / Math.min(n, c.length);
  return { last, bars: c.length, high: Math.max(...c.map(x => x.h)), low: Math.min(...c.map(x => x.l)), changePct: +((last / c[0].c - 1) * 100).toFixed(2), usualMove: tr.reduce((a, b) => a + b, 0) / 14, average20: avg(20), average50: avg(50), recent: c.slice(-12).map(x => x.c) };
};
