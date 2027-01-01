/*
 * What the Factory tab shows, as HTML text.
 *
 * Pure functions: the page fetches the bots (from Vembit) and the nightly reports (from its own
 * database), these turn them into words and small charts. Bots are judged with factory.js, the same
 * rules the nightly run uses. Every value that comes from outside goes through esc().
 *
 * The state s: { now, account, bots, details: {id: {bot, positions, history}}, detailError, readAt, error,
 *                runs (newest first), runsNote, schedule: {time: "HH:MM", tz, since},
 *                watch: the last hourly check (watch.js), halt: {on, at}, asking, haltNote,
 *                money: {paperOnly, at}. Anything but paperOnly: false means pretend money only. }
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const Desk = inNode ? require("./desk.js") : root.Desk;
  const F = inNode ? require("./factory.js") : root.Factory;
  const Fast = inNode ? require("./fast.js") : root.Fast;
  const R = F.RULES, DAY = 86400000, MIN = 60000;

  // ---------------------------------------------------------------- words and numbers
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const tidy = (x, d) => Math.round(x * 10 ** d) / 10 ** d || 0; // never "-0.00"
  const num = (x, d = 2) => tidy(x, d).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
  const money = (x) => (tidy(x, 2) < 0 ? "-$" : "$") + num(Math.abs(x));
  const gain = (x) => (tidy(x, 2) > 0 ? "+" : "") + money(x);
  const pct = (x, d = 1) => (tidy(x, d) > 0 ? "+" : "") + num(x, d) + "%";
  const tone = (x) => (tidy(x, 2) > 0 ? "long" : tidy(x, 2) < 0 ? "short" : "flat");
  const many = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
  const upper = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
  const dot = (s) => (/[.!?]$/.test(s) ? s : s + ".");
  const listed = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);

  const MARKETS = { BTCUSD: "BTC/USD", ETHUSD: "ETH/USD", SOLUSD: "SOL/USD", XAUUSD: "Gold", SPX500: "S&P 500", NAS100: "Nasdaq 100" };
  const CANDLES = { "5m": "5-minute candles", "15m": "15-minute candles", "1h": "1-hour candles", "4h": "4-hour candles" };
  const REASONS = { sl: "Stop loss", tp: "Take profit", bot: "Its own signal", manual: "Closed by hand", liquidated: "Liquidated" };
  const market = (slug) => MARKETS[slug] || String(slug);
  const agent = (b) => { const id = F.strategy(b); return Desk.AGENTS[id] ? Desk.AGENTS[id].name : String(id); };
  const where = (b) => `${market(b.slug || b.symbol)}, ${CANDLES[b.timeframe] || b.timeframe}`;

  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const day = (t) => new Date(t).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  function dayName(t, now) {
    const mid = (x) => new Date(x).setHours(0, 0, 0, 0), d = Math.round((mid(t) - mid(now)) / DAY);
    return d === 0 ? "today" : d === -1 ? "yesterday" : d === 1 ? "tomorrow" : day(t);
  }
  const when = (t, now) => `${dayName(t, now)} at ${clock(t)}`;

  // ---------------------------------------------------------------- the nightly schedule
  // It lives in the page's database, not in this public code.
  function wallClock(t, tz) { // tz's clock at t, written as if it were UTC
    const p = {}, f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
    for (const x of f.formatToParts(t)) p[x.type] = +x.value;
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  }
  function nextRun(after, sched) {
    if (!sched || !sched.time || !sched.tz) return null;
    const [h, m] = String(sched.time).split(":").map(Number);
    try {
      const today = new Date(wallClock(after, sched.tz));
      for (let k = 0; k < 3; k++) {
        const guess = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + k, h, m);
        const t = guess - (wallClock(guess, sched.tz) - guess);
        if (t > after) return t;
      }
    } catch (e) { /* not a time zone this browser knows */ }
    return null;
  }
  const realRuns = (s) => (s.runs || []).filter((r) => r.mode !== "dry");
  // When the last nightly run was due, if it should have reported by now and didn't. Otherwise null.
  function missedRun(s) {
    const due = nextRun(s.now - DAY, s.schedule);
    if (!s.runs || !due || due < (s.schedule.since || 0) || s.now - due < 90 * MIN) return null;
    return realRuns(s).some((r) => r.at >= due - 10 * MIN) ? null : due;
  }

  // ---------------------------------------------------------------- small charts
  function meter(label, value, max, text, kind = "") {
    const w = Math.max(0, Math.min(100, (value / max) * 100));
    return `<div class="meter"><span>${esc(label)}</span><i class="${kind}" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(w)}" aria-valuetext="${esc(text)}"><b style="width:${tidy(w, 1)}%"></b></i><span>${esc(text)}</span></div>`;
  }

  const progress = (label, have, need) => meter(label, have, need, have < need ? `${Math.floor(have)} of ${need}` : `${Math.floor(have)}, needs ${need}`);

  // The balance after each closed trade, ending at the balance now. Vembit may keep only the latest trades,
  // so the first point is worked back from what the trades add up to.
  function curve(trades, start, settled, now, value, startedAt) {
    const list = trades.slice().sort((a, b) => a.closeTime - b.closeTime);
    let v = settled - list.reduce((s, t) => s + F.net(t), 0);
    const pts = [[Math.abs(v - start) < 0.02 ? startedAt : list[0].openTime, v]];
    for (const t of list) pts.push([t.closeTime, (v += F.net(t))]);
    pts.push([now, value]);
    return pts;
  }
  function line(pts, base, baseText, now) {
    const t0 = pts[0][0], t1 = pts[pts.length - 1][0], vs = pts.map((p) => p[1]).concat(base);
    const lo = Math.min(...vs), hi = Math.max(...vs), pad = (hi - lo || 1) * 0.12;
    const x = (t) => tidy(((t - t0) / (t1 - t0 || 1)) * 100, 2), y = (v) => tidy((1 - (v - lo + pad) / (hi - lo + 2 * pad)) * 100, 2);
    const at = pts.map(([t, v]) => [x(t), y(v), money(v), when(t, now)]), d = at.map((p, i) => `${i ? "L" : "M"}${p[0]},${p[1]}`).join("");
    const last = at[at.length - 1];
    return `<div class="eq" tabindex="0" role="img" aria-label="${esc(`From ${at[0][2]} to ${last[2]} over ${many(pts.length - 2, "closed trade")}. The trades are listed below.`)}" data-pts="${esc(JSON.stringify(at))}">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="wash" d="${d}L100,100L0,100Z"/><path class="ref" d="M0,${y(base)}H100"/><path class="ln" d="${d}"/></svg>
      <i class="end" style="left:${last[0]}%;top:${last[1]}%"></i><i class="hair" hidden></i><span class="tip" hidden><b></b><small></small></span></div>
      <div class="eqx"><span>${esc(day(t0))}</span><span>Dashed: ${esc(baseText)}</span><span>Now</span></div>`;
  }

  function tradeList(b, trades, now) {
    if (!trades.length) return "";
    const rows = trades.slice().sort((x, y) => y.closeTime - x.closeTime).slice(0, 30);
    return `<details data-k="t-${esc(b.id)}"><summary>${esc(rows.length < trades.length ? `Last ${rows.length} trades` : many(rows.length, "closed trade"))}</summary><div class="scroll"><table><thead><tr><th>Closed</th><th>Side</th><th>After fees</th><th>Why it closed</th></tr></thead><tbody>${rows.map((t) =>
      `<tr><td>${esc(upper(when(t.closeTime, now)))}</td><td>${t.side === "short" ? "Short" : "Long"}</td><td class="${tone(F.net(t))}">${esc(gain(F.net(t)))}</td><td>${esc(REASONS[t.reason] || t.reason || "")}</td></tr>`).join("")}</tbody></table></div></details>`;
  }

  // ---------------------------------------------------------------- one bot
  const chip = (kind, text) => `<span class="tag ${kind}">${esc(text)}</span>`;
  // the list row is the fresher of the two; the detail adds the trades
  const full = (b, d) => (d ? Object.assign({}, d.bot, b, { history: F.closedTrades(Object.assign({}, d.bot, { history: d.history })) }) : b);

  function holding(b, d, now) {
    const p = ((d && d.positions && d.positions.length ? d.positions : b.paper && b.paper.positions) || [])[0];
    if (!p || !p.side) return b.live && b.live.openCount ? "It's in a trade now." : "";
    const up = [p.upnl, p.unrealisedPnl].find(Number.isFinite), made = up - F.tolls(p); // a bot's trade has the first name for it, the account's own have the second
    const u = up === undefined ? "" : `, ${tidy(made, 2) < 0 ? "down" : "up"} ${money(Math.abs(made))} after fees`;
    return dot(`In a trade now: ${p.side}${p.entry ? ` from ${num(p.entry)}` : ""}${p.openTime ? `, since ${when(p.openTime, now)}` : ""}${u}`);
  }
  // To the real-time price window (../haul/prices), where a trade that's open moves with every price. together.js makes the address.
  const OUT = `<svg class="out" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2H10v5.5M10 2 2.5 9.5"/></svg>`; // it opens beside this page
  const watchIt = (b, hold, s) => { const to = hold && s.prices ? s.prices(b.slug) : ""; return to ? `<a class="beside" href="${esc(to)}" target="_blank" rel="noopener">Watch it live${OUT}</a>` : ""; };
  // How often the same settings traded in Vembit's test, so a quiet first few days don't look like a fault.
  function pace(s, b) {
    for (const r of s.runs || []) for (const c of (r.board || []).concat(r.fast || [])) {
      const t = c.test || c.vembit; // a fixed rule's own test is the longer of its two
      if (!t || !t.trades || F.signature(c) !== F.signature(b)) continue;
      const perDay = t.trades / (c.test ? F.limits(c).days : R.checkDays);
      return perDay >= 1.3 ? `about ${tidy(perDay, 1)} times a day` : perDay >= 0.7 ? "about once a day" : `about once every ${Math.round(1 / perDay)} days`;
    }
    return null;
  }
  // When the nightly run first gets to decide on this trial.
  const decisionAt = (b, sched) => { const t = (b.startedAt || 0) + F.limits(b).paperDays * DAY; return nextRun(t, sched) || t; };
  // Gold and the indexes sleep at weekends, from Friday 17:00 to Sunday 18:00 in New York. When this market opens
  // again, or null if it's open now. Coins never close.
  const SLEEPS = ["XAUUSD", "NAS100", "SPX500"], OPENING = { time: "18:00", tz: "America/New_York" };
  function opensAt(symbol, now) {
    const there = (t) => new Date(wallClock(t, OPENING.tz)), d = there(now).getUTCDay(), h = there(now).getUTCHours();
    if (!SLEEPS.includes(symbol) || !(d === 6 || (d === 5 && h >= 17) || (d === 0 && h < 18))) return null;
    let t = now;
    do t = nextRun(t, OPENING); while (there(t).getUTCDay() !== 0);
    return t;
  }
  // A tuned bot that is still running can't pass any more: its trial ends when its time is up or a fixed rule needs the place.
  const leaving = (b) => !R.tunedBots && !Fast.of(b);
  // What would keep this trial from going live today, in words, or null.
  function blockOf(b, s) {
    const why = s.trip && !s.trip.tripped && F.liveBlock(b.slug, F.afterStopping(s.bots, b), s.account.equity, false);
    return why ? why.replace(b.slug, market(b.slug)) : null;
  }

  function trialCard(row, s) {
    const d = s.details[row.id], b = full(row, d), R = F.limits(b), t = F.trial(b, s.now), trades = F.closedTrades(b), notes = [];
    const good = t.returnPct > 0 && t.profitFactor !== null && t.profitFactor >= R.minProfitFactor;
    const opens = opensAt(b.slug, s.now), judged = decisionAt(b, s.schedule);
    const state = !t.trades ? opens ? ["", "Market closed"] : ["good", "Running"] : !d || leaving(b) ? ["", "On trial"] : good ? ["good", "Passing so far"] : ["bad", "Not passing so far"];
    const how = pace(s, b), hold = holding(b, d, s.now), block = s.sharedBlock || s.paperOnly || leaving(b) ? null : blockOf(b, s);
    if (hold) notes.push(hold);
    if (opens) notes.push(dot(`${market(b.slug)} is closed for the weekend. The bot looks for trades once it opens, ${when(opens, s.now)}`));
    if (!t.trades) notes.push(`${hold ? "No trade has closed yet." : "It hasn't traded yet."}${how ? ` In ${Fast.of(b) ? "tests" : "Vembit's test"} it traded ${how}.` : ""}`);
    if (leaving(b)) notes.push("Tuned ideas only practise now, so this trial gives up its place as soon as a fixed rule needs it.");
    else if (t.days < R.paperDays) notes.push(`It keeps trading all along. Its results get judged ${judged - s.now > 7 * DAY ? `on ${day(judged)}` : when(judged, s.now)} at the earliest.`);
    else if (t.trades < R.paperTrades) notes.push(`It needs ${many(R.paperTrades - t.trades, "more trade")}. If they don't come by ${day(b.startedAt + R.paperGiveUpDays * DAY)}, the trial ends.`);
    else notes.push(s.paperOnly && d && F.judgePaper(b, s.now).verdict === "promote" ? "It has passed, and stays on pretend money for now." : "The next nightly run decides on this one.");
    const hasLine = trades.length && Number.isFinite(t.equity), settled = t.equity - ((b.live && +b.live.unrealised) || 0);
    return `<article class="bot">
      <header><div><h3>${esc(agent(b))}</h3><p class="mute">${esc(where(b))}</p></div>${chip(...state)}</header>
      <p class="res"><b class="${tone(t.returnPct || 0)}">${t.returnPct === null ? "–" : esc(pct(t.returnPct, 2))}</b> <span>${Number.isFinite(t.equity) ? esc(money(t.equity)) + " of pretend money" : "Vembit gave no balance"}</span></p>
      ${hasLine ? line(curve(trades, t.start, settled, s.now, t.equity, b.startedAt), t.start, `started with ${money(t.start)}`, s.now) : ""}
      <div class="meters">${progress("Days", t.days, R.paperDays)}${progress("Trades", t.trades, R.paperTrades)}</div>
      ${t.trades && t.profitFactor !== null ? `<p>${t.profitFactor === Infinity ? "No losing trades yet." : `Won <b>$${esc(num(t.profitFactor))}</b> for each $1 it lost. It needs $${esc(num(R.minProfitFactor))}.`}</p>` : ""}
      ${notes.map((n) => `<p>${esc(n)}</p>`).join("")}${watchIt(b, hold, s)}
      ${block ? `<p class="warn">As things stand it couldn't go live: ${esc(block)}.</p>` : ""}
      ${tradeList(b, trades, s.now)}</article>`;
  }

  function liveCard(row, s) {
    const d = s.details[row.id], b = full(row, d), pnl = F.livePnl(b), n = (b.live && b.live.trades) || 0, trades = F.closedTrades(b);
    const limit = s.account ? F.liveLimit(s.account.equity) : null, hold = holding(b, d, s.now), down = Math.max(0, -pnl);
    return `<article class="bot">
      <header><div><h3>${esc(agent(b))}</h3><p class="mute">${esc(where(b))}</p></div>${chip("good", "Real money")}</header>
      <p class="res"><b class="${tone(pnl)}">${esc(gain(pnl))}</b> <span>after fees, over ${esc(many(n, "trade"))}</span></p>
      ${trades.length ? line(curve(trades, 0, (b.live && +b.live.realised) || 0, s.now, pnl, b.startedAt), 0, "break even", s.now) : ""}
      <div class="meters">${limit ? meter("Loss limit", down, limit, `${money(down)} of ${money(limit)}`, down > limit / 2 ? "hot" : "") : ""}${progress("Trades", n, R.liveReviewTrades)}</div>
      ${hold ? `<p>${esc(hold)}</p>` : ""}<p>${n < R.liveReviewTrades ? `It has to be in profit by trade ${R.liveReviewTrades}, or the next hourly check stops it.` : "It stays on while it's in profit."}</p>
      ${watchIt(b, hold, s)}${tradeList(b, trades, s.now)}</article>`;
  }

  function finished(s) {
    const why = (b) => {
      for (const r of (s.runs || []).concat({ stopped: (s.watch && s.watch.events) || [] })) for (const x of r.stopped || []) if (x.id === b.id) return x.why;
      return b.status === "draft" ? "never started" : b.pausedReason || "stopped";
    };
    const rows = s.done.map((b) => {
      const real = b.mode === "live", back = F.trial(b, s.now).returnPct || 0;
      return `<tr><td>${esc(agent(b))}<br><span class="mute">${esc(where(b))}</span></td><td>${real ? "Real" : "Pretend"}</td><td class="${tone(real ? F.livePnl(b) : back)}">${esc(real ? gain(F.livePnl(b)) : pct(back, 2))}</td><td>${esc(upper(why(b)))}</td></tr>`;
    });
    return rows.length ? `<details data-k="done"><summary>${esc(many(rows.length, "finished bot"))}</summary><div class="scroll"><table><thead><tr><th>Bot</th><th>Money</th><th>Result</th><th>Why it stopped</th></tr></thead><tbody>${rows.join("")}</tbody></table></div></details>` : "";
  }

  // ---------------------------------------------------------------- the tab, section by section
  const kpi = (v, label) => `<div class="kpi"><b>${esc(v)}</b><span>${esc(label)}</span></div>`;

  function head(s) {
    if (!s.bots) return s.error ? `<h2 class="lead">Can't read your Vembit bots right now</h2><p>${esc(dot(s.error))}</p>` : `<h2 class="lead">Reading your factory bots…</h2>`;
    const { live, trials, trip } = s, next = nextRun(s.now, s.schedule), lines = [], warn = [];
    const able = trials.filter((b) => !leaving(b)), waiting = able.filter((b) => F.trial(b, s.now).days < F.limits(b).paperDays).sort((a, b) => decisionAt(a, s.schedule) - decisionAt(b, s.schedule));
    const first = waiting.map((b) => decisionAt(b, s.schedule)), needs = waiting.length ? F.limits(waiting[0]).paperTrades : R.paperTrades;
    const onPaper = trials.map((b) => F.trial(b, s.now)).reduce((sum, t) => sum + (Number.isFinite(t.equity) ? t.equity - t.start : 0), 0);
    let title;
    if (trip && trip.tripped && !s.paperOnly) {
      title = "The factory has stopped using real money";
      lines.push(`Its bots have lost ${money(-trip.pnl)} in total, which is past the ${R.factoryMaxLossPct}% limit. Paper trials carry on.`);
    } else if (live.length) {
      const pnl = F.livePnl(live[0]);
      title = `${agent(live[0])} is trading real money`;
      lines.push(`It's ${tidy(pnl, 2) < 0 ? "down" : "up"} ${money(Math.abs(pnl))} on ${market(live[0].slug)}.${trials.length ? ` ${many(trials.length, "more bot")} on paper trial.` : ""}`);
      if (s.account && (s.account.equity * R.pct) / 100 < R.vembitMinUsd) warn.push(`Your balance is too small for its next trade. It needs ${money((R.vembitMinUsd * 100) / R.pct)} or more.`);
      if (s.paperOnly) warn.push("You asked for everything to run on paper, and this bot doesn't. Stop it at vembit.com/bots.");
    } else if (trials.length && s.paperOnly) {
      title = `${many(trials.length, "bot")} running on pretend money`;
      lines.push(`${trials.length === 1 ? "It trades whenever its market is" : "They trade whenever their markets are"} open. A bot that passes its trial stays on pretend money until you ask Claude for real money.`);
      if (first.length && first.length === able.length) lines.push(`The first can pass ${when(first[0], s.now)} at the earliest, with ${needs} trades and a profit.`);
    } else if (trials.length) {
      title = `${many(trials.length, "bot")} on paper trial, none live yet`;
      lines.push(!able.length ? "None of these can go live, because tuned ideas only practise now." : first.length === able.length ? `The first can go live ${when(first[0], s.now)} at the earliest, if it has made ${needs} trades and a profit by then.` : "At least one has done its time. The next nightly run decides on it.");
      if (s.sharedBlock) warn.push(`As things stand, ${["", "it couldn't", "neither could"][able.length] || "none of them could"} go live: ${s.sharedBlock}.`);
    } else {
      title = "No factory bots running right now";
      if (next) lines.push(dot(`The next run looks for new ones ${when(next, s.now)}`));
    }
    const missed = missedRun(s), last = realRuns(s)[0];
    if (missed) warn.push(`The run due ${when(missed, s.now)} hasn't reported. Ask Claude to check on it.`);
    if (last && last.error) warn.push(`The last run stopped early: ${dot(last.error)}`);
    // rules that passed and only lack a place in Vembit's list, as many as their lane has room for: "Slow trend on BTC/USD and ETH/USD"
    const kept = {}, room = {}, fixed = (s.runs || []).find((r) => r.fast && r.fast.length);
    if (s.bots.length >= R.maxBots) for (const c of (fixed && fixed.fast) || []) if (c.why === F.FULL && Fast.of(c)) {
      const k = Fast.of(c).lane;
      room[k] = (room[k] ?? R[k].maxPaper - trials.filter((b) => (Fast.of(b) || {}).lane === k).length) - 1;
      if (room[k] >= 0) (kept[agent(c)] = kept[agent(c)] || []).push(market(c.symbol));
    }
    const names = Object.entries(kept).map(([who, on]) => `${who} on ${listed([...new Set(on)])}`);
    if (names.length) warn.push(`${listed(names)} passed and can't start, because Vembit's bot list is full. Delete ${s.done.length ? "the finished bots listed under Paper trials" : "old bots"} at vembit.com/bots, and the next nightly run starts them.`);
    else if (s.bots.length >= R.maxBots - 2) warn.push(`Your Vembit bot list is nearly full. The factory stops adding bots at ${R.maxBots}, so delete old ones at vembit.com/bots.`);
    if (s.error) warn.push(`${s.readAt ? `Couldn't refresh, so this is from ${when(s.readAt, s.now)}` : "Some of this is missing"}: ${dot(s.error)}`);
    return `<h2 class="lead">${esc(title)}</h2>${lines.map((l) => `<p>${esc(l)}</p>`).join("")}${warn.map((w) => `<p class="warn">${esc(w)}</p>`).join("")}
      <div class="grid">${s.paperOnly ? kpi(gain(onPaper), "made or lost on paper") : kpi(trip ? gain(trip.pnl) : "–", "made or lost with real money")}${kpi(`${trials.length} of ${R.maxPaper}`, "paper trials running")}${next ? kpi(clock(next), `next run, ${dayName(next, s.now)}`) : ""}${kpi(`${s.bots.length} of ${R.maxBots + 1}`, "bot places used on Vembit")}</div>`;
  }

  function bots(s) {
    if (!s.bots) return "";
    return (s.live.length ? `<section><h2>Real money</h2><div class="bots">${s.live.map((b) => liveCard(b, s)).join("")}</div></section>` : "") +
      `<section><h2>Paper trials</h2><p class="mute">Real prices, pretend money. Every bot starts with ${esc(money(R.paperCash))}.</p>
      ${s.trials.length ? `<div class="bots">${s.trials.map((b) => trialCard(b, s)).join("")}</div>` : `<p>No trials running. The nightly run starts one when a rule passes both tests.</p>`}
      ${s.detailError ? `<p class="note">Couldn't read every bot's trade list: ${esc(dot(s.detailError))}</p>` : ""}${finished(s)}</section>`;
  }

  // ---------------------------------------------------------------- the fixed rules, slow and fast
  const PLACE = { live: ["good", "Live"], trial: ["good", "Running"], failed: ["bad", "Not passing"], tried: ["", "Tried before"], error: ["", "No prices"] };
  function lane(name, s) {
    const run = (s.runs || []).find((r) => r.fast && r.fast.length), same = (list, r) => (list || []).find((x) => F.signature(x) === F.signature(r));
    const result = (t) => (t && t.trades ? `<b class="${tone(t.returnPct)}">${esc(pct(t.returnPct))}</b><small>${esc(many(t.trades, "trade"))}</small>` : `<small>${t ? "No trades yet" : "Not yet"}</small>`);
    const row = (r) => {
      const c = same(run && run.fast, r), p = same(s.watch && s.watch.practice, r), now = c || { status: r.held ? "queued" : "practice" };
      const st = PLACE[standing(Object.assign({}, r, now), s)] || ["", "Waiting for a place"];
      return `<tr><td>${esc(agent(r))} ${r.held ? chip(...st) : ""}<br><span class="mute">${esc(where(r))}${c && c.why && st[0] === "bad" ? `. ${esc(upper(dot(c.why)))}` : ""}</span></td><td>${result(c && c.test)}${c && c.test ? `<small>worst drop ${esc(num(c.test.maxDrawdownPct, 1))}%</small>` : ""}</td><td>${result(p)}</td></tr>`;
    };
    const table = (list) => `<div class="scroll"><table class="cells"><thead><tr><th>Bot</th><th>Last ${R[name].days} days</th><th>Practice</th></tr></thead><tbody>${list.map(row).join("")}</tbody></table></div>`;
    const mine = Fast.RECIPES.filter((r) => r.lane === name), able = mine.filter((r) => r.held), rest = mine.filter((r) => !r.held);
    if (name === "slow") return `<section><h2>Slow bots</h2><p>They go with a coin's big moves, up or down, on 4-hour candles, and hold on for days. The rule is fixed: go with the direction that two of three averages agree on (10, 30 and 60 days).</p>
      ${table(able)}
      <p class="note">Most of their trades lose: about four trades in five, sometimes twenty or more in a row. A few big moves pay for the rest. Over all the years the worst drop was ${esc(num(Math.max(...able.map((r) => r.drop)), 0))}%.</p>${yearly(able)}</section>`;
    const winners = [...new Set(able.map((r) => market(r.symbol)))];
    return `<section><h2>Fast bots</h2><p class="mute">Fixed rules on 5- and 15-minute candles, tested every night on the last ${R.fast.days} days, after costs.</p>
      <ul>${Object.values(Fast.KINDS).filter((k) => k.lane === name).map((k) => `<li><b>${esc(k.name)}.</b> ${esc(k.blurb)}</li>`).join("")}</ul>
      ${table(able)}<details data-k="fast"><summary>${esc(`${rest.length} more, practice only`)}</summary>${table(rest)}</details>
      <p class="note">Only the run riders on ${esc(winners.join(" and the "))} made money in the year they were checked on, so only those can get a bot. The rest practise on live prices with pretend money.</p></section>`;
  }

  // Every year a slow rule was tested on, the bad ones too. The last line is the year it was checked on after it had been picked.
  function yearly(list) {
    const years = [...new Set(list.flatMap((r) => r.years.map(([y]) => y)))].sort(), of = (r, y) => (r.years.find(([x]) => x === y) || [])[1];
    const cell = (x) => (x === undefined ? "<td>–</td>" : `<td class="${tone(x)}">${esc(pct(x, 0))}</td>`), last = years[years.length - 1];
    const line = (label, get) => `<tr><td>${esc(label)}</td>${list.map((r) => cell(get(r))).join("")}</tr>`;
    return `<details data-k="years"><summary>Every year since ${esc(years[0])}</summary><div class="scroll"><table><thead><tr><th>Year</th>${list.map((r) => `<th>${esc(market(r.symbol).split("/")[0])}</th>`).join("")}</tr></thead><tbody>${years.map((y) => line(y === last ? `${y}, to November` : String(y), (r) => of(r, y))).join("")}${line("The year after", (r) => r.year.returnPct)}<tr><td>Worst drop</td>${list.map((r) => `<td>${esc(num(r.drop, 0))}%</td>`).join("")}</tr></tbody></table></div>
      <p class="note">After costs, with ${R.pct}% of the balance in each trade at ${R.slow.leverage}x. The rule was picked on the years up to November ${esc(last)} and then checked on the year after. Good years behind it don't promise good ones ahead.</p></details>`;
  }

  const STATUS = { live: ["good", "Live"], trial: ["good", "On trial"], passed: ["good", "Passed"], failed: ["bad", "Failed"],
    queued: ["", "Not checked"], tried: ["", "Tried before"], error: ["", "No answer"] };
  const GROUP = { live: 0, trial: 0, passed: 0, failed: 1 };

  // The run's verdict on an idea, brought up to date with the bots running now.
  function standing(c, s) {
    const same = (s.mine || []).filter((b) => F.signature(b) === F.signature(c));
    if (!same.length) return c.status;
    return same.some(F.isLive) ? "live" : same.some(F.isRunning) ? "trial" : c.status === "trial" || c.status === "live" ? "tried" : c.status;
  }

  function board(s) {
    const run = (s.runs || []).find((r) => r.tested), title = "<h2>Leaderboard</h2>";
    if (!run) return `<section>${title}<p>${esc(s.runsNote || "No results yet. The first ones arrive with the next nightly run.")}</p></section>`;
    const weaker = (c) => (c.vembit ? Math.min(c.unseen.returnPct, c.vembit.returnPct) : c.unseen.returnPct), group = (c) => (c.status in GROUP ? GROUP[c.status] : 2);
    // Vembit's test is only shown for reports from when it still checked new ideas. Since then ideas only practise, so just the ones with a bot get a label.
    const seen = R.tunedBots || run.checked > 0, label = (c) => { const st = standing(c, s); return R.tunedBots || !["queued", "tried"].includes(st) ? st : "practice"; };
    const list = (run.board || []).map((c) => Object.assign({}, c, { status: label(c) }, seen ? {} : { vembit: undefined })).sort((a, b) => group(a) - group(b) || weaker(b) - weaker(a));
    const vals = list.flatMap((c) => [c.unseen.returnPct, c.vembit ? c.vembit.returnPct : 0]).concat(0);
    const lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo || 1) * 0.05, x = (v) => tidy(((v - lo + pad) / (hi - lo + 2 * pad)) * 100, 2);
    const ends = [...new Set([lo, 0, hi])].filter((v) => v === 0 || Math.abs(x(v) - x(0)) > 14);
    const axis = `<div class="ax" aria-hidden="true">${ends.map((v) => `<span style="left:${x(v)}%">${esc(v ? pct(v, 0) : "0%")}</span>`).join("")}</div>`;
    const test = (t, days) => (t ? `<b class="${tone(t.returnPct)}">${esc(pct(t.returnPct))}</b><small>${esc(many(t.trades, "trade"))}<span class="d">, ${esc(days)} days</span></small>` : "<b>–</b>");
    const chips = list.some((c) => c.status !== "practice"); // nothing to say in a column, no column
    const row = (c, i) => {
      const a = x(c.unseen.returnPct), b = c.vembit ? x(c.vembit.returnPct) : a, st = STATUS[c.status] || ["", c.status];
      const settings = Object.entries(c.params || {}).map(([k, v]) => `${k} ${v}`).join(", ");
      const why = c.why || (c.status === "passed" && run.mode === "dry" ? "test run, so not started" : "");
      return `<tr role="row"><td role="cell" class="n">${i + 1}</td>
        <td role="cell" class="who" title="${esc(settings)}"><b>${esc(agent(c))}</b><small>${esc(where(c))}</small></td>
        <td role="cell" class="plot" aria-hidden="true"><div class="db"><i class="zero" style="left:${x(0)}%"></i><i class="gap" style="left:${Math.min(a, b)}%;width:${tidy(Math.abs(a - b), 2)}%"></i><i class="o" style="left:${a}%"></i>${c.vembit ? `<i class="v" style="left:${b}%"></i>` : ""}</div></td>
        <td role="cell" data-l="Unseen, ${esc(c.unseenDays)} days">${test(c.unseen, c.unseenDays)}</td>${seen ? `<td role="cell" data-l="Vembit, ${R.checkDays} days">${test(c.vembit, R.checkDays)}</td>` : ""}
        <td role="cell" data-l="Worst drop"><b>${esc(num(Math.max(c.unseen.maxDrawdownPct, c.vembit ? c.vembit.maxDrawdownPct : 0), 1))}%</b></td>
        ${chips ? `<td role="cell" class="st">${c.status === "practice" ? "" : chip(...st)}${why ? `<small>${esc(upper(why))}</small>` : ""}</td>` : ""}</tr>`;
    };
    const step = (n, text) => `<li><b>${esc(n ?? "–")}</b><span>${esc(text)}</span></li>`;
    const table = (rows, from) => `<table class="lb" role="table"><thead role="rowgroup"><tr role="row"><th role="columnheader">#</th><th role="columnheader">Strategy</th><th role="columnheader" class="plot">${axis}</th><th role="columnheader">Unseen prices</th>${seen ? `<th role="columnheader">Vembit's test</th>` : ""}<th role="columnheader">Worst drop</th>${chips ? `<th role="columnheader">Result</th>` : ""}</tr></thead><tbody role="rowgroup">${rows.map((c, i) => row(c, from + i)).join("")}</tbody></table>`;
    const checked = R.tunedBots || seen ? list.filter((c) => c.vembit) : list.slice(0, 5), rest = list.filter((c) => !checked.includes(c));
    const skips = {};
    for (const k of run.skipped || []) (skips[k.symbol] = skips[k.symbol] || []).push(k.timeframe);
    const missing = Object.entries(skips).map(([sym, tfs]) => market(sym) + (tfs.length < R.frames.length ? ` on ${tfs.map((tf) => CANDLES[tf] || tf).join(" and ")}` : ""));
    return `<section>${title}${R.tunedBots ? "" : `<p>Practice only: none of these gets a bot. They are tuned to past prices every night, and when that was replayed over more than two years, the ones that passed lost money in the month after.</p>`}<p class="mute">${run.mode === "dry" ? "Test run" : "Tested"} ${esc(when(run.at, s.now))}, on $1,000 of pretend money with ${R.pct}% in each trade at ${R.leverage}x.${missing.length ? ` ${esc(missing.join(" and "))} had to be skipped: Vembit didn't give enough prices.` : ""}</p>
      <ol class="steps">${step(run.tested, "ideas tested")}${step(run.heldUp, "held up on unseen prices")}${run.checked || R.tunedBots ? step(run.checked, "new ones checked by Vembit") + step(run.passed, "of those passed") : ""}</ol>
      ${list.length ? `<p class="key" aria-hidden="true"><span><i class="o"></i>On prices it never trained on</span>${seen ? `<span><i class="v"></i>In Vembit's own ${R.checkDays}-day test</span>` : ""}<span class="nar"><i class="z"></i>0%</span></p>
      ${checked.length ? table(checked, 0) : ""}
      ${rest.length ? `<details data-k="rest"><summary>${esc(checked.length ? `${rest.length} more held up${seen ? " but Vembit hasn't checked them" : ""}` : many(rest.length, "idea") + " held up")}</summary>${table(rest, checked.length)}</details>` : ""}
      ${seen ? `<p class="note">Strategies that passed both tests come first, then the rest by the weaker of their two results. When Vembit's number is much worse, the first one was probably luck.${R.tunedBots ? ` Vembit checks the best ${R.shortlist} new ones each night.` : ""}</p>` : ""}` : "<p>Nothing held up this time. Most ideas fail, and no new bot is better than a bad one.</p>"}</section>`;
  }

  // ---------------------------------------------------------------- the hourly watch and the stop switch
  function hourly(s) {
    const w = s.watch, on = !!(s.halt && s.halt.on), late = w && s.now - w.at > 150 * MIN, btn = (d, text, kind = "") => `<button class="${kind}" data-halt="${d}">${esc(text)}</button>`;
    const said = !w ? "The hourly check hasn't reported yet." : late ? `The last hourly check was ${when(w.at, s.now)}, so it's overdue. Ask Claude to look at it.` : `${dot(`Last checked ${when(w.at, s.now)}`)} ${w.live + w.paper ? `${many(w.live + w.paper, "bot")} running, ${w.live ? `${w.live} with real money` : "none with real money"}.` : "No factory bots running."}`;
    const list = ((w && w.practice) || []).filter((p) => !Fast.of(p)), tried = list.filter((p) => p.trades), quiet = list.length - tried.length;
    const row = (p) => `<tr><td>${esc(agent(p))}<br><span class="mute">${esc(where(p))}</span></td><td class="${tone(p.returnPct)}">${esc(pct(p.returnPct))}</td><td>${esc(p.trades)}</td><td>${esc(Math.floor(p.days || 0))}</td></tr>`;
    const table = (rows) => `<div class="scroll"><table><thead><tr><th>Idea</th><th>Result</th><th>Trades</th><th>Days</th></tr></thead><tbody>${rows.map(row).join("")}</tbody></table></div>`;
    const events = ((w && w.events) || []).slice(0, 5);
    return `<section><h2>Round the clock</h2><p${late ? ` class="warn"` : ""}>${esc(said)}</p>${w && w.error ? `<p class="warn">${esc(dot(w.error))}</p>` : ""}
      ${events.length ? `<ul>${events.map((e) => `<li>Stopped ${esc(e.name)}: ${esc(e.why)}. <span class="mute">${esc(when(e.at, s.now))}</span></li>`).join("")}</ul>` : ""}
      <div class="box">${on ? `<p><b>The factory is switched off.</b> ${w && w.at > s.halt.at && w.halted ? w.live + w.paper ? "Some bots are still running. The next check tries again." : "All its bots have stopped." : "Its bots stop at the next hourly check."} Anything the nightly run starts is stopped too.</p><div class="row">${btn("off", "Switch it back on", "ghost")}</div>`
        : s.asking ? `<p>Stop every factory bot and close its trades? It happens at the next hourly check. Your own bots carry on. To stop one right now, use <a href="https://vembit.com/bots" target="_blank" rel="noopener">vembit.com/bots</a>.</p><div class="row">${btn("yes", "Stop the factory")}${btn("no", "Keep it running", "ghost")}</div>`
        : `<div class="row">${btn("ask", "Stop the factory", "ghost")}</div>`}${s.haltNote ? `<p class="warn">${esc(s.haltNote)}</p>` : ""}</div>
      ${list.length ? `<h3>Practice on live prices</h3><p class="mute">${esc(many(list.length, "idea"))} followed with pretend money, each judged only on prices since it joined. ${tried.length ? "" : "None has finished a trade yet."}</p>
      ${tried.length ? table(tried.slice(0, 5)) : ""}${tried.length > 5 ? `<details data-k="practice"><summary>${esc(`${tried.length - 5} more`)}</summary>${table(tried.slice(5))}</details>` : ""}
      ${tried.length && quiet ? `<p class="note">${esc(quiet)} more ${quiet === 1 ? "hasn't" : "haven't"} finished a trade yet.</p>` : ""}` : ""}</section>`;
  }

  function nights(s) {
    const list = realRuns(s);
    if (!list.length) return "";
    const n = (x) => (x || []).length;
    const sum = (r) => [`${r.tested} tested`, `${r.heldUp} held up`, n(r.started) ? `${many(n(r.started), "trial")} started` : "no new trials", n(r.wentLive) ? `${n(r.wentLive)} went live` : "",
      n(r.stopped) > n(r.wentLive) ? `${n(r.stopped) - n(r.wentLive)} stopped` : "", r.error ? "stopped early" : ""].filter(Boolean).join(", ");
    return `<section><h2>Nightly log</h2>${list.map((r, i) => `<details data-k="n-${esc(r.at)}"${i ? "" : " open"}><summary><b>${esc(upper(when(r.at, s.now)))}</b> <span class="mute">${esc(sum(r))}</span></summary><ul>${(r.log || []).map((l) => `<li>${esc(l)}</li>`).join("")}</ul></details>`).join("")}</section>`;
  }

  // What the best-known bots do, and what came of it on these markets. The numbers are in trading/README.md.
  const TESTED = [
    ["Slow trend following, the big trend funds' way", "On bitcoin and ether it made money in every year from 2018, but not in every month", "Yes, the slow bots"],
    ["Bots that don't move together", "Two slow coin bots with the gold and Nasdaq run riders fell 7% at worst. Bitcoin's slow bot alone fell 17%", "Yes, two of each"],
    ["A smaller size where prices swing more", "Smaller falls, and slightly more made for the risk taken", "Yes, slow bots use 2x"],
    ["New settings every night", "Lost 0.6% on average in the month after, and more in the last year", "Practice only"],
    ["Grid bots", "Lost 9% to 18% on all four markets last year", "No"],
    ["Buying more as the price falls (DCA)", "Lost 8% to 23% on all four markets last year", "No"],
    ["Trading only in the busy hours", "Made less than trading all day", "No"],
    ["Trading coins only while bitcoin rises", "Hardly any difference", "No"],
  ];
  const words = (tag, text) => `<${tag} style="text-align:left">${esc(text)}</${tag}>`; // tables here line numbers up on the right
  function rules(s) {
    const agents = Object.values(Desk.AGENTS).filter((a) => a.vembit !== false).length, places = R.markets.map(market), last = places.pop();
    const slow = F.limits(Fast.RECIPES.find((r) => r.lane === "slow")), quick = F.limits(Fast.RECIPES.find((r) => r.lane === "fast"));
    const term = (L) => `${L.paperDays} days and ${L.paperTrades} trades, and a drop of ${L.paperMaxLossPct}% ends it`;
    const steps = [
      ["Check", `Every night each slow and fast rule has to have made money over the last ${slow.days} days, and then again in Vembit's own test. The rules themselves never change.`],
      ["Trial", `Up to ${R.maxPaper} bots trade pretend money: ${slow.maxPaper} slow and ${quick.maxPaper} fast, no more than ${R.maxPaperPerMarket} on one market. A slow one needs ${term(slow)}. A fast one needs ${term(quick)}. Both have to be in profit.`],
      ["Tuned ideas", `Every night it also tunes ${agents} strategies on ${places.join(", ")} and the ${last}, then tests them on the newest 30% of prices, which the tuning never saw. ${R.tunedBots ? `The best ${R.shortlist} new ones also have to pass Vembit's own ${R.checkDays}-day test, and then ${R.paperDays} days and ${R.paperTrades} trades on trial.` : "They only practise on live prices, with no bot."}`],
    ].concat(s.paperOnly ? [["Real money", "Off for now, because you asked for paper only. A bot that passes stays on pretend money until you ask Claude to change that."]] : [
      ["Go live", `One bot at a time, with ${R.pct}% of your balance in each trade: a slow bot at ${slow.leverage}x with its stop ${slow.slPct}% away, the others at ${R.leverage}x with theirs ${R.slPct}% away. All stop for the day after losing ${R.dailyLossPct}%. Never on a market where one of your own bots is live.`],
      ["Stop", `A live bot is stopped once it has lost ${R.liveMaxLossPct}% of your balance, or if it isn't in profit after ${R.liveReviewTrades} trades. If factory bots lose ${R.factoryMaxLossPct}% in total, the factory stops using real money. Both limits count from at least ${money(F.minBalance())}.`],
    ]);
    return `<section><h2>${s.paperOnly ? "How a bot passes its trial" : "How a bot earns real money"}</h2><ol class="rules">${steps.map(([a, b]) => `<li><b>${esc(a)}</b><span>${esc(b)}</span></li>`).join("")}</ol>
      <p class="note">The search runs once a night. The stop rules are checked every hour, so a loss can go a little past them in between. To pause one bot, open <a href="https://vembit.com/bots" target="_blank" rel="noopener">vembit.com/bots</a>.</p>
      <details data-k="tested"><summary>What other bots do, tested here</summary><div class="scroll"><table class="cells"><thead><tr><th>Idea</th>${words("th", "What happened")}${words("th", "Used here")}</tr></thead><tbody>${TESTED.map(([idea, result, used]) => `<tr><td>${esc(idea)}</td>${words("td", result)}${words("td", used)}</tr>`).join("")}</tbody></table></div>
      <p class="note">On real prices, after costs. "Last year" is December 2025 to December 2026.</p></details></section>`;
  }

  // One bad record must not blank the whole tab.
  const safe = (part, s) => { try { return part(s); } catch (e) { return `<section><p class="warn">This part couldn't be shown: ${esc(e.message)}</p></section>`; } };
  function sections(state) {
    const s = Object.assign({ now: Date.now(), details: {}, runs: null }, state), mine = (s.bots || []).filter(F.isFactory);
    Object.assign(s, { mine, paperOnly: !(s.money && s.money.paperOnly === false), live: mine.filter(F.isLive), trials: mine.filter(F.isTrial), done: mine.filter((b) => !F.isRunning(b)),
      trip: s.account && s.bots ? F.factoryTripped(s.bots, s.account.equity) : null });
    const blocks = s.live.length || s.paperOnly ? [] : s.trials.filter((b) => !leaving(b)).map((b) => blockOf(b, s));
    s.sharedBlock = blocks[0] && blocks.every((w) => w === blocks[0]) ? blocks[0] : null; // said once at the top, not on every card
    return { fHead: safe(head, s), fWatch: safe(hourly, s), fBots: safe(bots, s) + safe((x) => lane("slow", x), s) + safe((x) => lane("fast", x), s), fBoard: safe(board, s), fNights: safe(nights, s), fRules: safe(rules, s) };
  }

  // Finger, mouse or arrow keys over a balance line: show the nearest point's balance and time.
  function wire(el) {
    const hide = () => { for (const x of el.querySelectorAll(".hair,.tip")) x.hidden = true; };
    const show = (box, p) => {
      const hair = box.querySelector(".hair"), tip = box.querySelector(".tip");
      hair.hidden = tip.hidden = false;
      hair.style.left = p[0] + "%";
      tip.style.left = Math.max(20, Math.min(80, p[0])) + "%";
      tip.firstChild.textContent = p[2]; tip.lastChild.textContent = upper(p[3]);
    };
    const boxOf = (e) => (e.target.closest ? e.target.closest(".eq") : null), points = (box) => JSON.parse(box.dataset.pts);
    const pick = (box, i) => { box.dataset.i = i; show(box, points(box)[i]); };
    const point = (e) => {
      const box = boxOf(e);
      if (!box) return hide();
      const r = box.getBoundingClientRect(), at = ((e.clientX - r.left) / r.width) * 100, p = points(box);
      pick(box, p.reduce((best, x, i) => (Math.abs(x[0] - at) < Math.abs(p[best][0] - at) ? i : best), 0));
    };
    el.addEventListener("pointermove", point);
    el.addEventListener("pointerdown", point);
    el.addEventListener("pointerleave", (e) => { if (e.pointerType !== "touch") hide(); });
    el.addEventListener("focusout", hide);
    el.addEventListener("focusin", (e) => { const box = boxOf(e); if (box && box.matches(":focus-visible")) pick(box, points(box).length - 1); });
    el.addEventListener("keydown", (e) => {
      const box = boxOf(e), by = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
      if (!box || !by) return;
      e.preventDefault();
      const last = points(box).length - 1;
      pick(box, Math.max(0, Math.min(last, +(box.dataset.i ?? last) + by)));
    });
  }

  const FactoryView = { sections, wire, nextRun, missedRun, opensAt, curve, when, agent, pct, OUT };
  if (inNode) module.exports = FactoryView;
  else root.FactoryView = FactoryView;
})(typeof self !== "undefined" ? self : this);
