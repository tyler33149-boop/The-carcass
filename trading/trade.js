/* The Trade tab: a price, the order book around it, and one handle to slide: up for long, down for short.
   The rules live in ladder.js, the look in trade.css. Paper money only: nothing here can place an order.

   Two pages use it. The Trading Desk, inside Claude, reads prices and the order book through the owner's
   connectors. live.html stands alone and streams them straight from the exchange (live.js). */
(function (root) {
  "use strict";
  const $ = (id) => document.getElementById(id), L = root.Ladder, MIN = 6e4;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const num = (x, d) => Number(x).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
  const money = (x) => (L.cents(x) < 0 ? "-$" : "$") + num(Math.abs(L.cents(x)), 2);
  const gain = (x) => (L.cents(x) > 0 ? "+" : "") + money(x);
  const tone = (x) => (L.cents(x) > 0 ? "long" : L.cents(x) < 0 ? "short" : "flat");
  const cost = (m, x) => num(x, m.digits), sideName = (s) => (s > 0 ? "Long" : "Short");
  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const when = (t) => (new Date(t).toDateString() === new Date().toDateString() ? "" : new Date(t).toLocaleDateString([], { month: "short", day: "numeric" }) + ", ") + clock(t);
  const keep = (key, value) => { try { if (value === undefined) return JSON.parse(localStorage.getItem(key)); localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* only a convenience */ } return null; };

  const was = keep("trade") || {};
  let sym = L.market(was.sym) ? was.sym : "BTCUSD", stake = L.STAKES.includes(was.stake) ? was.stake : 100, lever = L.LEVERS.includes(was.lever) ? was.lever : 3;
  let api = null, stream = false, toast = () => {}, markets = L.MARKETS, line = ""; // line: what the live feed is up to, when it isn't running
  let store = null, ready = false, showing = false, busy = "", drag = null, touched = Date.now(), n = 6;
  let docs = [], since = 0, checked = 0, book = null, step = null, used = keep("trade-reads"), saveNote = "", offNote = "", sure = 0, nudged = false;
  const tick = {}, bars = {}, barsAt = {}, shut = {}, pending = new Map(), stopping = {}, seen = {};

  const on = () => showing && !!api && !document.hidden;
  const all = () => docs.filter((p) => !pending.has(p.id)).concat([...pending.values()]).filter((p) => p.openedAt >= since).sort((a, b) => b.openedAt - a.openedAt);
  const live = () => all().filter((p) => p.open), mine = () => live().find((p) => p.symbol === sym) || null;
  const worthNow = (p) => (tick[p.symbol] ? L.worth(p, tick[p.symbol].price) : null);
  const total = () => L.account(all(), since).cash + live().reduce((s, p) => s + ((worthNow(p) || {}).pnl || 0), 0); // open trades at today's price

  // ---- the paper account: one document per trade, so two devices never overwrite each other
  const whole = (p) => p && p.id && L.market(p.symbol) && p.entry > 0 && p.stake > 0 && p.notional > 0 && Math.abs(p.side) === 1;
  function openStore(db) {
    const slow = setTimeout(() => { if (!ready) { saveNote = "Your paper account is slow to load. You can trade once it does."; draw(); } }, 10000);
    const local = (why) => { clearTimeout(slow); store = null; ready = true; saveNote = why; draw(); };
    if (!db) return local(stream ? "This browser won't save anything for a page, so your paper trades last until you close it." : "This view can't save. Open the page in the Claude app to keep your paper trades.");
    store = db;
    let list = false, start = false;
    const go = () => { if (list && start && !ready) { clearTimeout(slow); ready = true; saveNote = ""; if (tick[sym]) guard(Date.now()); } draw(); };
    const failed = () => local("Your saved trades can't be read right now, so trades made here won't be kept. Reload to try again.");
    db.collection("trades").orderBy("openedAt", "desc").limit(1000).onSnapshot((s) => {
      if (s.metadata.fromCache && !list) return; // not answered yet
      list = true; docs = s.docs.map((d) => d.data()).filter(whole); go();
    }, failed);
    db.doc("settings/trade").onSnapshot((d) => {
      if (!d.exists && d.metadata && d.metadata.fromCache) return;
      start = true; since = (d.exists && +d.data().since) || 0; go();
    }, failed);
  }
  async function save(p) {
    pending.set(p.id, p); draw();
    try { if (store) await store.doc("trades/" + p.id).set(p); docs = docs.filter((x) => x.id !== p.id).concat(p); }
    catch (e) { throw new Error("That couldn't be saved, so nothing has changed. Check your connection and try again."); }
    finally { pending.delete(p.id); draw(); }
  }

  // ---- reading while the tab is on screen: by itself no faster than Claude's own pace for a page, and at once
  // when the owner touches the screen
  const ASK = new Set(["approval_required", "consent_required", "needs_reauth", "server_not_connected", "selection_required", "blocked_by_policy", "not_in_manifest", "not_granted", "capability_disabled", "capability_removed", "held_export", "no_mcp"]);
  function loop(read, rest, tries) {
    let timer = 0, running = false, again = false, fails = 0, begun = 0;
    const me = { error: null, dead: false, go, retry() { fails = 0; me.error = null; me.dead = false; go(); }, touch() { if (!running && Date.now() - begun > 2000) go(); } };
    async function go() {
      clearTimeout(timer); timer = 0;
      if (running) { again = true; return; }
      if (!on() || me.dead) return;
      running = true; again = false; begun = Date.now();
      let ms;
      try { await read(); fails = 0; me.error = null; ms = rest(); } catch (e) {
        fails += 1; me.error = e || {}; me.dead = ASK.has(me.error.code) || fails >= tries;
        ms = me.error.retryable && fails === 1 ? Math.max(+me.error.retryAfterMs || 0, 1500 + 1500 * Math.random()) : rest(); // one quick second try, if the answer says that may help
      }
      running = false; draw();
      if (!me.dead && on() && (again || ms !== null)) timer = setTimeout(go, again ? 0 : ms);
    }
    return me;
  }
  const prices = loop(readPrices, () => L.AUTO, Infinity);
  const chart = loop(() => readBars(sym), () => MIN, Infinity);
  const books = loop(readBook, () => (!stream && L.market(sym).book && L.left(used, Date.now()) ? L.pace(Date.now() - touched) : null), 5);

  async function readPrices() {
    const p = await api.call("get_ticker", { symbols: markets.map((m) => m.symbol).join(",") }), now = Date.now(), first = !tick[sym];
    for (const t of (p && p.tickers) || []) {
      const price = Number(t.price), old = tick[t.symbol];
      if (!L.market(t.symbol) || !(price > 0)) continue;
      tick[t.symbol] = { price, at: now, change: Number(t.change24h), dir: old ? Math.sign(price - old.price) || old.dir : 0 };
      grow(t.symbol, price, now);
    }
    if (!tick[sym] || tick[sym].at !== now) throw { code: "no_price", message: "Vembit sent no price." };
    if (first) { chart.go(); books.go(); } // one permission question at a time: Vembit's comes first
    if (ready) await guard(now);
  }
  // The candle still forming follows the live price between reads.
  function grow(symbol, price, now) {
    const list = bars[symbol], t = Math.floor(now / MIN) * MIN;
    if (!list || !list.length) return;
    const last = list[list.length - 1];
    if (t > last.t) { list.push({ t, o: price, h: price, l: price, c: price }); if (list.length > 60) list.shift(); } else { last.c = price; last.h = Math.max(last.h, price); last.l = Math.min(last.l, price); }
  }
  async function candles(symbol, interval, limit) {
    const p = await api.call("get_candles", { symbol, interval, limit });
    return ((p && p.candles) || []).slice().sort((a, b) => a.t - b.t);
  }
  async function readBars(symbol) {
    const list = await candles(symbol, "1m", 60);
    bars[symbol] = list; barsAt[symbol] = Date.now(); shut[symbol] = L.shut(list, Date.now());
  }
  async function readBook() {
    const m = L.market(sym);
    if (stream || !m.book || !L.left(used, Date.now()) || L.pace(Date.now() - touched) === null) return;
    used = L.spend(used, Date.now()); keep("trade-reads", used);
    const b = L.readBook(await api.call("fetch_content", { urls: [L.bookUrl(m)], ttl: 0 }, "TinyFish"));
    if (m.symbol !== sym) return; // the owner has moved on to another market
    if (!b) throw { code: "no_book" };
    book = Object.assign(b, { at: book && book.id === b.id ? book.at : Date.now() });
  }

  // live.js hands over every change as it happens: a price, a new book, or how the feed is doing.
  let soon = 0;
  function push(u) {
    const now = Date.now(), old = tick[u.symbol];
    if (u.price > 0) {
      tick[u.symbol] = { price: u.price, at: now, change: u.change === undefined ? (old ? old.change : NaN) : u.change, dir: old ? Math.sign(u.price - old.price) || old.dir : 0 };
      grow(u.symbol, u.price, now);
      if (!old && u.symbol === sym) { prices.go(); chart.go(); }
      if (ready) for (const p of live()) if (p.symbol === u.symbol && L.hit(p, u.price)) stopOut(L.close(p, u.price, now, "safety stop"));
    }
    if (u.book && u.symbol === sym) book = Object.assign({ at: now }, u.book);
    if (u.line !== undefined) line = u.line;
    if (!soon) soon = setTimeout(() => { soon = 0; draw(); }, 100); // ten pictures a second is plenty
  }

  // ---- the safety stop: at the price now, and for the time between two reads or while the page was closed, when
  // the candles show how far the price went
  async function guard(now) {
    if (now - checked > L.AUTO - 5000) await catchUp(now);
    for (const p of live()) if (tick[p.symbol] && !shut[p.symbol] && L.hit(p, tick[p.symbol].price)) stopOut(L.close(p, tick[p.symbol].price, now, "safety stop"));
  }
  async function catchUp(now) {
    try {
      for (const p of live()) {
        const f = L.frame(now - Math.max(p.openedAt, seen[p.id] || 0)), done = L.catchUp(p, await candles(p.symbol, f.interval, f.limit), f.ms, Date.now());
        if (done) await stopOut(done); else seen[p.id] = now;
      }
      checked = now;
    } catch (e) { /* the next read tries again */ }
  }
  async function stopOut(p) {
    if (Date.now() - (stopping[p.id] || 0) < 15000) return;
    stopping[p.id] = Date.now();
    try { await save(p); toast(`Your ${L.market(p.symbol).name} ${sideName(p.side).toLowerCase()} hit its safety stop at ${when(p.closedAt)}: ${gain(p.pnl)}`); } catch (e) { /* it's still open, so the next price tries again */ }
  }

  // ---- opening and closing
  async function fresh(symbol) { // the price right now, not the one on screen
    const none = "No live price came back, so nothing has changed. Try again.", late = new Promise((_, no) => setTimeout(() => no({}), 6000));
    const soon = (job) => Promise.race([job, late]).catch((e) => { throw new Error(ASK.has(e && e.code) ? api.explain(e) : none); });
    if (!(Date.now() - barsAt[symbol] < 3 * MIN)) await soon(readBars(symbol));
    if (shut[symbol]) throw new Error(`${L.market(symbol).name} isn't trading right now, so nothing has changed.`);
    const p = await soon(api.call("get_ticker", { symbols: symbol })), t = ((p && p.tickers) || []).find((x) => x.symbol === symbol);
    if (!t || !(Number(t.price) > 0)) throw new Error(none);
    return Number(t.price);
  }
  async function act(does, p) {
    if (busy || !does) return;
    const m = L.market(p ? p.symbol : sym);
    if (!api) return toast("There's no live price here, so nothing was opened.");
    if (!ready) return toast("Your paper account is still loading. Try again in a moment.");
    if (does === "close" && !live().some((x) => p && x.id === p.id)) return toast("That trade has already closed.");
    busy = does; draw();
    try {
      const price = await fresh(m.symbol), now = Date.now();
      if (does === "close") {
        const done = L.close(p, price, now, "you");
        await save(done); toast(`Closed your ${m.name} ${sideName(p.side).toLowerCase()}: ${gain(done.pnl)}`);
      } else {
        const t = L.open({ market: m, side: does === "long" ? 1 : -1, price, stake, lever, free: L.account(all(), since).free, now });
        await save(Object.assign({ id: `${now}-${m.symbol}` }, t)); toast(`${sideName(t.side)} ${m.name} from ${cost(m, t.entry)}`);
      }
    } catch (e) { toast(e.message); }
    busy = ""; draw();
  }

  // ---- the slide
  function wireSlide() {
    const g = $("tGrab"), side = () => (mine() ? mine().side : 0);
    const read = () => L.slide(drag.by, drag.room, drag.side);
    const drop = () => { drag = null; g.style.transform = ""; g.classList.remove("drag"); drawHandle(); };
    g.addEventListener("pointerdown", (e) => {
      if (drag || busy || (e.button || 0) > 0 || !tick[sym] || shut[sym]) return;
      drag = { id: e.pointerId, y: e.clientY, by: 0, room: $("tAsks").offsetHeight, side: side(), was: mine() };
      try { g.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ }
      g.classList.remove("nudge"); g.classList.add("drag"); drawHandle();
    });
    g.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.by = Math.max(-drag.room, Math.min(drag.room, drag.y - e.clientY));
      const s = read(), by = s.dir && !s.does ? s.dir * Math.min(16, Math.abs(drag.by) * 0.2) : drag.by; // the wrong way barely gives
      if (s.ready && !drag.ready) try { navigator.vibrate(12); } catch (err) { /* not on this phone */ }
      drag.ready = s.ready; g.style.transform = `translateY(${-by}px)`; drawHandle(by);
    });
    g.addEventListener("pointerup", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const s = read(), same = drag.side === side(), p = drag.was; drop();
      if (s.ready && same) act(s.does, s.does === "close" ? p : null);
      else if (s.dir && !s.does) toast(`You're already ${s.dir > 0 ? "long" : "short"}. Slide ${s.dir > 0 ? "down" : "up"} to close.`);
    });
    g.addEventListener("pointercancel", (e) => { if (drag && e.pointerId === drag.id) drop(); });
    // a downward slide must not pull the app's own sheet or scroll the page
    for (const k of ["touchstart", "touchmove"]) g.addEventListener(k, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  }

  // ---- drawing
  let queued = false;
  function draw() { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; if (!showing) return; drawHead(); drawChart(); drawLadder(); drawHandle(); drawNotes(); drawAccount(); }); }
  const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  const html = (el, text) => { if (el.dataset.was !== text) { el.dataset.was = text; el.innerHTML = text; } };

  function drawHead() {
    const m = L.market(sym), t = tick[sym];
    put($("tName"), m.name);
    $("tChange").className = t ? tone(t.change) : "mute";
    put($("tChange"), t && Number.isFinite(t.change) ? `${t.change > 0 ? "+" : t.change < 0 ? "-" : ""}${num(Math.abs(t.change), 1)}% in 24h` : "");
    put($("tCash"), money(total()));
    for (const x of markets) {
      const p = live().find((q) => q.symbol === x.symbol), dot = $("tDot-" + x.symbol);
      dot.className = p ? tone(p.side) : ""; dot.hidden = !p; put(dot, p ? `, ${sideName(p.side).toLowerCase()} now` : "");
    }
  }

  // The handle is the live price. Its colour is only ever the direction; the result has a pill of its own.
  function drawHandle(by) {
    const g = $("tGrab"), m = L.market(sym), t = tick[sym], p = mine(), w = p && worthNow(p), s = drag ? L.slide(drag.by, drag.room, drag.side) : null;
    const going = s && s.does, plan = `$${stake} at ${lever}x`;
    let look = p ? tone(p.side) : "", big, right, hint, sub = "";
    if (going) {
      look = going;
      big = going === "close" ? "Close" : sideName(going === "long" ? 1 : -1); right = p ? (w ? gain(w.pnl) : "–") : plan;
      hint = s.ready ? (going === "close" ? "Let go to close" : `Let go to go ${going}`) : "Keep sliding";
    } else {
      big = t ? cost(m, t.price) : "–"; right = p ? (w ? gain(w.pnl) : "–") : plan;
      sub = p ? `${sideName(p.side).toLowerCase()} from ${cost(m, p.entry)}` : "paper";
      hint = !t ? (offNote || prices.dead ? "No live price here" : "Getting the live price…") : busy ? (busy === "close" ? "Closing…" : `Going ${busy}…`) : shut[sym] ? "Not trading right now"
        : s && s.dir ? `Already ${s.dir > 0 ? "long" : "short"}` : p ? `Slide ${p.side > 0 ? "down" : "up"} to close` : "Slide up for long, down for short";
    }
    const trail = $("tTrail");
    for (const c of ["long", "short", "close"]) { g.classList.toggle("is-" + c, look === c); trail.classList.toggle("is-" + c, look === c); }
    g.classList.toggle("ready", !!(s && s.ready)); g.classList.toggle("off", !t || !!shut[sym]); g.classList.toggle("in", !!p);
    put($("tPrice"), big); put($("tRight"), right); $("tRight").className = p && w ? tone(w.pnl) : ""; put($("tHint"), hint); put($("tSub"), sub);
    if (!nudged && ready && t && !shut[sym] && !all().length) { nudged = true; g.classList.add("nudge"); } // shows once that it moves
    $("tDir").className = !going && t && t.dir ? (t.dir > 0 ? "up" : "down") : "";
    const far = going ? Math.abs(by === undefined ? drag.by : by) : 0, half = g.offsetHeight / 2;
    trail.hidden = !far; // the track runs from the handle back to where it started
    if (far) { trail.style.height = far + half + "px"; trail.style.top = g.offsetTop + (s.dir > 0 ? half - far : 0) + "px"; }
  }

  function size() { // as many rows a side as the screen has room for
    n = innerHeight < 690 ? 5 : innerHeight < 790 ? 6 : 8;
    $("tLad").parentNode.style.setProperty("--rows", n);
    for (const id of ["tAsks", "tBids"]) if ($(id).children.length !== n) $(id).innerHTML = "<li><i></i><span></span><em></em><span></span></li>".repeat(n);
  }
  function drawLadder() {
    const m = L.market(sym), r = book ? L.rows(book, m, n, step) : null, t = tick[sym], p = mine();
    if (r) step = r.step;
    $("tLad").classList.toggle("none", !r);
    for (const [id, dir] of [["tAsks", 1], ["tBids", -1]]) {
      const list = r ? (dir > 0 ? r.asks.slice().reverse() : r.bids) : [];
      [...$(id).children].forEach((li, i) => {
        const row = list[i], [bar, at, tag, size] = li.children;
        li.className = row && t && L.passed(row, dir, t.price) ? "gone" : "";
        bar.style.width = row && row.usd ? Math.max(1.5, (row.usd / r.top) * 100).toFixed(1) + "%" : "0";
        put(at, row ? num(row.price, L.digits(r.step)) : ""); put(size, row ? (row.usd === null ? "?" : L.short(row.usd)) : "");
        const holds = (x) => row && t && Math.sign(x - t.price) === dir && (dir > 0 ? x > row.price - r.step && x <= row.price : x >= row.price && x < row.price + r.step);
        put(tag, !p ? "" : holds(p.entry) ? "you got in" : holds(p.stop) ? "safety stop" : "");
      });
    }
    // Its room is kept while a book loads, so the buttons below never move under a finger.
    $("tShare").hidden = !m.book; $("tShare").style.visibility = r && r.buyers !== null ? "" : "hidden";
    if (r && r.buyers !== null) {
      $("tBuyBar").style.width = r.buyers + "%"; put($("tBuy"), `Buyers ${r.buyers}%`); put($("tSell"), `Sellers ${100 - r.buyers}%`);
    }
  }

  // One line on where the order book stands, and a button only when a tap would help. This runs every second, so an
  // order book that has stopped coming in fades by itself.
  function drawNotes() {
    const m = L.market(sym), now = Date.now(), c = (books.error || {}).code, ago = book ? Math.max(0, Math.round((now - book.at) / 1000)) : 0;
    $("tLad").classList.toggle("old", !!book && now - book.at > (stream ? 5000 : 1.5 * L.AUTO));
    let text = "", button = "", age = "";
    if (stream) { if (!book) text = line ? "" : "Getting the order book…"; else age = ago < 3 ? "Live" : `${ago}s behind`; }
    else if (!m.book) text = `${m.name} has no public order book, so there's no Level 2 for it. The price and the slide work the same.`;
    else if (!L.left(used, now)) text = `That's today's free Level 2 used up. It's back at ${clock(Math.ceil(now / 864e5) * 864e5)}, and the price and the slide still work.`;
    else if (books.dead) {
      button = "Try again";
      if (c === "approval_required" || c === "consent_required") { text = "Level 2 needs your OK to read the order book through TinyFish."; button = "Show Level 2"; }
      else if (c === "needs_reauth") text = "TinyFish needs you to sign in again, in claude.ai Settings, Connectors. Level 2 comes through it.";
      else if (ASK.has(c)) text = "Level 2 comes through your TinyFish connector, and this view can't reach it. Check claude.ai Settings, Connectors.";
      else text = "The order book isn't loading right now.";
    } else if (!book) text = tick[sym] ? "Getting the order book from Binance. If Claude asks, allow TinyFish: it does the reading, for free." : "";
    else if (L.pace(now - touched) === null) text = "Level 2 is resting. Touch the screen to carry on.";
    else age = ago < 3 ? "Just now" : `${ago < 90 ? ago + "s" : Math.round(ago / 60) + " min"} ago, touch to refresh`;
    put($("tAge"), age); put($("tBookNote"), text); $("tBookBtn").hidden = !button; if (button) put($("tBookBtn"), button);

    const pe = prices.error, bad = !stream && pe && (prices.dead || !tick[sym] || now - tick[sym].at > 1.5 * L.AUTO);
    put($("tNote"), offNote || line || (bad ? (prices.dead ? api.explain(pe) : "Vembit isn't sending prices right now. Trying again…") : saveNote));
    $("tRetry").hidden = !bad;
  }

  function drawChart() {
    const svg = $("tChart"), W = svg.clientWidth, H = svg.clientHeight, m = L.market(sym), list = bars[sym] || [], t = tick[sym], p = mine();
    if (!W) return;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    if (list.length < 2 || !t) return html(svg, `<text x="0" y="20">${offNote || line || prices.error ? "" : chart.error ? "The chart isn't loading right now." : "Loading the last hour…"}</text>`);
    const right = W - 8 * cost(m, t.price).length - 8, w = right / 60;
    let lo = Math.min(t.price, ...list.map((b) => b.l)), hi = Math.max(t.price, ...list.map((b) => b.h));
    const near = p && p.entry > lo - (hi - lo) * 1.5 && p.entry < hi + (hi - lo) * 1.5;
    if (near) { lo = Math.min(lo, p.entry); hi = Math.max(hi, p.entry); }
    const gap = (hi - lo) * 0.06 || t.price * 1e-4, y = (v) => +(8 + (1 - (v - lo + gap) / (hi - lo + 2 * gap)) * (H - 28)).toFixed(1), x = (i) => +((i + 60 - list.length + 0.5) * w).toFixed(1);
    const part = { up: "", dn: "" }, now = y(t.price);
    list.forEach((b, i) => {
      const k = b.c >= b.o ? "up" : "dn", a = y(Math.max(b.o, b.c)), z = Math.max(a + 1, y(Math.min(b.o, b.c))), half = Math.max(1, w * 0.34);
      part[k] += `M${x(i) - 0.5},${y(b.h)}h1V${Math.max(y(b.l), y(b.h) + 1)}h-1zM${(x(i) - half).toFixed(1)},${a}h${(half * 2).toFixed(1)}V${z}h${(-half * 2).toFixed(1)}z`;
    });
    const mark = (v) => (Math.abs(y(v) - now) < 21 ? "" : `<line x1="0" x2="${right}" y1="${y(v)}" y2="${y(v)}"/><text x="${right + 7}" y="${y(v) + 4}">${esc(cost(m, v))}</text>`);
    html(svg, `<g class="grid">${mark(hi)}${mark(lo)}</g><path class="up" d="${part.up}"/><path class="dn" d="${part.dn}"/>` +
      (near ? `<line class="in" x1="0" x2="${right}" y1="${y(p.entry)}" y2="${y(p.entry)}"/><text class="in" x="0" y="${y(p.entry) > 26 ? y(p.entry) - 5 : y(p.entry) + 15}">You got in here</text>` : "") +
      `<line class="px" x1="0" x2="${right}" y1="${now}" y2="${now}"/><rect class="px" x="${right + 1}" y="${now - 11}" width="${W - right - 1}" height="22" rx="5"/><text class="px" x="${right + 7}" y="${now + 4.5}">${esc(cost(m, t.price))}</text>` +
      `<text x="0" y="${H - 3}">1 hour ago</text><text x="${right}" y="${H - 3}" text-anchor="end">now</text>`);
    svg.setAttribute("aria-label", `${m.name}, the last hour: from ${cost(m, list[0].o)} to ${cost(m, t.price)}, lowest ${cost(m, lo)}, highest ${cost(m, hi)}`);
    drawChart.x = x; drawChart.w = w;
  }
  function wireChart() {
    const box = $("tChart").parentNode, tip = $("tTip"), hair = $("tHair"), hide = () => { tip.hidden = hair.hidden = true; };
    const at = (e) => {
      const list = bars[sym] || [], m = L.market(sym), w = drawChart.w;
      if (list.length < 2 || !w) return;
      const i = Math.max(0, Math.min(list.length - 1, Math.floor((e.clientX - box.getBoundingClientRect().left) / w) - 60 + list.length)), b = list[i], x = drawChart.x(i);
      tip.hidden = hair.hidden = false; hair.style.left = x + "px"; tip.style.left = Math.max(74, Math.min(box.clientWidth - 74, x)) + "px";
      tip.firstChild.textContent = cost(m, b.c); tip.lastChild.textContent = `${clock(b.t)}, ${cost(m, b.l)} to ${cost(m, b.h)}`;
    };
    box.addEventListener("pointermove", at); box.addEventListener("pointerdown", at); box.addEventListener("pointerleave", hide); box.addEventListener("pointercancel", hide);
    document.addEventListener("pointerdown", (e) => { if (!box.contains(e.target)) hide(); });
  }

  function drawAccount() {
    const list = all(), a = L.account(list, since), open = live(), p = mine(), done = list.filter((x) => !x.open).sort((x, y) => y.closedAt - x.closedAt), m = L.market(sym);
    put($("tRisk"), `$${stake} at ${lever}x moves like $${num(stake * lever, 0)} of ${m.name}. A trade closes itself once it's down ${money(stake * L.CUT)}.`);
    $("tLong").hidden = $("tShort").hidden = !!p; $("tClose").hidden = !p;
    $("tLong").disabled = $("tShort").disabled = $("tClose").disabled = !!busy || !tick[sym] || !!shut[sym];
    html($("tTrio"), `<div><b>${esc(money(total()))}</b><span>paper money</span></div><div><b>${a.count ? `${a.won} of ${a.count}` : "0"}</b><span>${a.count ? "trades won" : "trades closed"}</span></div><div><b>${esc(money(a.fees))}</b><span>paid in fees</span></div>`);
    const line = (x, extra, right, side) => `<li><div><b>${esc(sideName(x.side))} ${esc(L.market(x.symbol).name)}</b><span>${esc(extra)}</span></div><b class="${side}">${esc(right)}</b>${x.open ? `<button class="ghost" data-close="${esc(x.id)}">Close</button>` : ""}</li>`;
    // A row is built once and then only its result changes: a Close button swapped out mid-tap would ignore the tap.
    html($("tOpen"), open.map((x) => line(x, `$${x.stake} at ${x.lever}x from ${cost(L.market(x.symbol), x.entry)}, ${when(x.openedAt)}`, "", "")).join(""));
    open.forEach((x, i) => { const w = worthNow(x), b = $("tOpen").children[i].children[1]; b.className = tone(w ? w.pnl : 0); put(b, w ? gain(w.pnl) : "–"); });
    html($("tLog"), done.slice(0, 20).map((x) => line(x, `$${x.stake} at ${x.lever}x, ${cost(L.market(x.symbol), x.entry)} to ${cost(L.market(x.symbol), x.exit)}, ${x.why === "you" ? "closed" : "safety stop"} ${when(x.closedAt)}`, gain(x.pnl), tone(x.pnl))).join("") || (open.length ? "" : `<li class="mute">Your trades will be listed here.</li>`));
    $("tReset").hidden = !list.length; put($("tReset"), Date.now() - sure < 6000 ? "Tap again to clear every trade" : `Start again with $${num(L.START, 0)}`);
  }

  // ---- controls
  const pick = () => { keep("trade", { sym, stake, lever }); draw(); };
  function choose(symbol) {
    if (sym === symbol || !L.market(symbol)) return;
    sym = symbol; book = step = null; pick();
    if (stream) api.watch(sym); else if (books.dead && !ASK.has((books.error || {}).code)) books.retry(); else books.go();
    if (!(Date.now() - barsAt[sym] < MIN)) chart.go();
  }
  // Any touch brings the latest price and order book. A tap on another market reads that one instead.
  function awake(e) { touched = Date.now(); if (tick[sym] && !e.target.closest("#tPick")) { prices.touch(); books.touch(); } }
  const layout = () => `
    <fieldset class="seg" id="tPick"><legend class="sr">Market</legend></fieldset>
    <div class="tgrid">
      <div>
        <div class="thead"><p><b id="tName"></b> <span id="tChange"></span></p><p class="mute">Paper <b id="tCash">$1,000.00</b></p></div>
        <div class="tchart"><svg id="tChart" role="img" aria-label="Price over the last hour"></svg><i class="hair" id="tHair" hidden></i><span class="tip" id="tTip" hidden><b></b><small></small></span></div>
        <div class="tnote"><p id="tNote" role="status"></p><button class="ghost" id="tRetry" hidden>Try again</button></div>
      </div>
      <div class="tright">
        <div class="lad none" id="tLad">
          <ol class="asks" id="tAsks" aria-label="Sellers waiting above the price"></ol>
          <i id="tTrail" hidden></i>
          <div class="grab off" id="tGrab"><p><b><span id="tPrice">–</span><i id="tDir"></i></b><b id="tRight"></b></p><p><span id="tHint">Getting the live price…</span><span id="tSub">paper</span></p></div>
          <ol class="bids" id="tBids" aria-label="Buyers waiting below the price"></ol>
        </div>
        <div class="tmsg"><p id="tBookNote"></p><button class="ghost" id="tBookBtn" hidden>Try again</button></div>
        <div class="tshare" id="tShare" hidden><i aria-hidden="true"><b id="tBuyBar"></b><b></b></i><p><span id="tBuy">Buyers</span><span id="tAge"></span><span id="tSell">Sellers</span></p></div>
        <div class="tset"><fieldset class="seg join" id="tStake"><legend>Put in</legend></fieldset><fieldset class="seg join" id="tLever"><legend>Leverage</legend></fieldset></div>
        <p class="note" id="tRisk"></p>
        <div class="acts"><button class="ghost buy" id="tLong">Long</button><button class="ghost sell" id="tShort">Short</button><button class="ghost" id="tClose" hidden>Close this trade</button></div>
        <details class="thelp"><summary>How to read the ladder</summary>
          <p>Each row is money waiting at a price. Sellers sit above the live price, buyers below, and a longer bar is more money.</p>
          <p>A big row can slow the price down, or give way. Traders can pull their orders at any moment, so treat it as a clue, not a promise.</p>
          <p>${stream ? "Prices and orders come straight from Binance's public feed as they happen. Vembit's crypto prices follow it closely."
            : "Prices are Vembit's. The order book is Binance's public one, because Vembit doesn't share its own. Both refresh every 30 seconds, as often as Claude lets a page do by itself, and at once when you touch the screen."}</p>
          <p>A trade opens and closes at the price the moment you let go.</p></details>
      </div>
      <section class="tacct"><h2>Your paper account</h2>
        <div class="trio" id="tTrio"></div>
        <ul class="plain" id="tOpen"></ul>
        <ul class="plain" id="tLog"></ul>
        ${stream ? `<p class="note">Kept in this browser only.</p>` : ""}
        <button class="ghost" id="tReset" hidden></button></section>
    </div>`;
  function wire(o) {
    toast = o.toast; stream = !!o.stream; markets = L.MARKETS.filter((m) => m.book || !stream);
    if (!markets.some((m) => m.symbol === sym)) sym = markets[0].symbol;
    $("view-trade").innerHTML = layout();
    const chips = (id, name, list, value, text) => { $(id).insertAdjacentHTML("beforeend", list.map((x) => `<label><input type="radio" name="${name}" id="${name}-${x}" value="${x}"${x === value ? " checked" : ""}><span>${text(x)}</span></label>`).join("")); };
    chips("tPick", "tSym", markets.map((m) => m.symbol), sym, (s) => `${s === "XAUUSD" ? "Gold" : s.slice(0, 3)}<i id="tDot-${s}" hidden></i>`);
    chips("tStake", "tPut", L.STAKES, stake, (x) => "$" + x); chips("tLever", "tLev", L.LEVERS, lever, (x) => x + "x");
    $("tPick").addEventListener("change", (e) => choose(e.target.value));
    $("tStake").addEventListener("change", (e) => { stake = +e.target.value; pick(); });
    $("tLever").addEventListener("change", (e) => { lever = +e.target.value; pick(); });
    $("tLong").addEventListener("click", () => act("long")); $("tShort").addEventListener("click", () => act("short")); $("tClose").addEventListener("click", () => act("close", mine()));
    $("tOpen").addEventListener("click", (e) => { const b = e.target.closest("[data-close]"), p = b && live().find((x) => x.id === b.dataset.close); if (p) act("close", p); });
    $("tBookBtn").addEventListener("click", () => { touched = Date.now(); books.retry(); }); $("tRetry").addEventListener("click", () => { prices.retry(); chart.retry(); });
    $("tReset").addEventListener("click", async () => {
      if (Date.now() - sure > 6000) { sure = Date.now(); draw(); return setTimeout(draw, 6100); }
      const at = Date.now(); sure = 0;
      try { if (store) await store.doc("settings/trade").set({ since: at }); since = at; toast(`A fresh $${num(L.START, 0)} of paper money`); } catch (e) { toast("That couldn't be saved, so nothing has changed. Try again."); }
      draw();
    });
    for (const k of ["pointerdown", "keydown"]) $("view-trade").addEventListener(k, awake, true);
    document.addEventListener("visibilitychange", wake);
    addEventListener("resize", () => { if (showing) { size(); draw(); } });
    setInterval(() => { if (on()) drawNotes(); }, 1000);
    wireSlide(); wireChart(); size();
  }
  function wake() { if (!on()) return; touched = Date.now(); prices.go(); if (tick[sym]) { chart.go(); books.go(); } draw(); }
  function show(is) { showing = is; if (is) { size(); draw(); wake(); } }
  function start(a) { api = a; if (stream) api.watch(sym); wake(); draw(); }
  function offline(why) { api = null; offNote = why; draw(); }
  // For the link to the price window (together.js): the market on screen, and your open trades once they've been read.
  const now = () => ({ sym, ready, open: live() });

  root.Trade = { wire, openStore, show, start, offline, push, now };
})(self);
