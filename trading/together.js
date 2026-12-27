/*
 * Haul and the real-time price window, together with the Trading Desk.
 *
 * Haul runs inside this page, on a tab of its own. The price window is on a site of its own, which a page inside Claude can't show, so it opens
 * beside this one. The link to it carries the trades your bots have open and yours from the Trade tab (link.js), and a trade you size up over
 * there comes back in this page's address and goes on to Haul, which only ever types it into its ticket.
 *
 * The addresses come from apps-url.js. An app whose address isn't in there isn't on the tab bar.
 */
(function (root) {
  "use strict";
  const inNode = typeof module !== "undefined" && module.exports;
  const Link = inNode ? require("./link.js") : root.Link;
  const Factory = inNode ? require("./factory.js") : root.Factory;
  const FactoryView = inNode ? require("./factory-view.js") : root.FactoryView;
  const Ladder = inNode ? require("./ladder.js") : root.Ladder;

  // ---------------------------------------------------------------- what the price window is told
  // What still has to come off a trade on Vembit, as a share of its full size: its fees, or half the gap between that market's prices. It has
  // to be what Haul says (Real.cost in ../haul/real.js).
  const toCome = (p) => (p.halfSpread > 0 ? p.halfSpread / p.entry : 0) + Factory.tolls(p) / (p.margin * p.leverage);
  // A bot's open trades. Pretend ones are in its own record. For real ones that only says how many, and what they are comes from reading the bot by itself.
  function open(b, details) {
    if (!Factory.isRunning(b)) return [];
    if (!Factory.isLive(b)) return (b.paper && b.paper.positions) || [];
    return (b.live && b.live.openCount && details[b.id] && details[b.id].positions) || [];
  }
  // s: { prices: the window's address, desk: this page's own id, sym: the market to open on, at: when the bots were read (0: not yet), bots,
  // details: what reading a bot by itself said, by its id, mine: your open trades from the Trade tab }
  function address(s) {
    if (!/^https:\/\//.test(s.prices || "")) return "";
    const own = s.mine.map((p) => { const m = Ladder.market(p.symbol); return { group: p.id, who: "me", sym: p.symbol, side: p.side, lev: p.lever, stake: p.stake, entry: p.entry, sl: p.stop, cost: 2 * m.fee + m.half / p.entry }; });
    const bots = s.bots.flatMap((b) => open(b, s.details).map((p) => ({ group: b.id + p.id, who: FactoryView.agent(b), sym: p.symbol || p.slug || b.slug, side: p.side === "short" ? -1 : 1, lev: p.leverage, stake: p.margin, entry: p.entry,
      sl: p.sl || 0, tp: p.tp || 0, gone: p.sl ? 0 : Math.max(0, p.liq || 0), cost: toCome(p), real: Factory.isLive(b) })));
    return `${s.prices.replace(/\/*$/, "/")}#${Link.pack({ sym: s.sym, desk: true, at: s.at, id: s.desk, trades: own.concat(bots) })}`;
  }

  // ---------------------------------------------------------------- on the page
  const $ = (id) => document.getElementById(id);
  let io = null, haul = "", view = "", asked = false, box = null, how = { status: "loading" };
  let trip = null, given = null; // trip: { open: what came back from the price window, n: when }. given: the last one Haul was handed

  // o: { use: claude.use, state: () => what address() wants, less the addresses }
  function wire(o) {
    io = o; haul = Link.page(root.HAUL); const bar = document.querySelector(".tabs"), out = to("");
    bar.querySelector('[href="#trade"]').insertAdjacentHTML("afterend", `${haul ? `<a href="#haul">Haul</a>` : ""}${out ? `<a id="toPrices" target="_blank" rel="noopener" aria-label="Prices, opens beside this page">Prices${FactoryView.OUT}</a>` : ""}`);
    if (haul) {
      $("view-trade").insertAdjacentHTML("afterend", `<div id="view-haul" hidden><div id="haulBox" title="Haul"><div class="hcard"><p id="haulSay" role="status"></p><div class="row"><a id="haulGo" target="_blank" rel="noopener">Open Haul</a><button class="ghost" id="haulTry">Try again</button></div></div></div></div>`);
      $("haulGo").addEventListener("click", () => setTimeout(() => { trip = null; draw(); }, 1000)); // it went along
      $("haulTry").addEventListener("click", () => box.update(call())); draw();
    }
    // A link is read as it's tapped, so it's kept right all along.
    if (out) { relink(); setInterval(relink, 1000); for (const k of ["pointerdown", "focusin"]) bar.addEventListener(k, relink); }
  }
  // The price window, on this market or on the one the Trade tab shows. Nothing if it isn't online.
  function to(sym) { const s = io.state(); return address(Object.assign({ prices: root.PRICES, desk: root.DESK }, s, { sym: sym || s.sym })); }
  function relink() { const a = $("toPrices"), x = to(""); if (a._to !== x) a.href = a._to = x; }

  // A trade you sized up in the price window is a name after this page's #. It goes on to Haul, and the address goes back to the tab's own, so
  // opening the page again doesn't bring the trade again. Hands back the tab to show.
  function take(name) {
    if (!haul) return name === "haul" ? "" : name;
    if (!Link.read("#" + name)) return name;
    trip = { open: name, n: Date.now() }; history.replaceState(null, "", "#haul"); if (box) box.update(call()); draw(); return "haul";
  }
  // Haul starts when its tab is first opened, because it asks Vembit for a lot, and from then on it carries on in the background.
  function show(name) {
    view = name; const bar = document.querySelector(".tabs"), a = bar.querySelector("[aria-current]"); if (a) bar.scrollLeft = a.offsetLeft - (bar.clientWidth - a.offsetWidth) / 2;
    if (haul) { $("view-haul").hidden = view !== "haul"; if (view === "haul" && !asked) { asked = true; start(); } }
  }
  const call = () => { given = trip; return { server: "Artifacts", tool: "render_artifact", input: { slug: haul, input: Object.assign({ from: "desk" }, trip) } }; };
  async function start() {
    const embed = await io.use("embed").catch(() => null), no = (reason) => heard({ status: "fallback", reason }); if (!embed || !embed.render) return no("unsupported");
    try { box = await embed.render($("haulBox"), call()); } catch (e) { asked = false; return no("failed"); }
    box.onStatus(heard); if (given !== trip) box.update(call());
  }
  // Claude says how it's going: loading, live, blocked (it asks you itself), or fallback, when what's in the box is all there is.
  function heard(s) {
    how = s; draw(); if (s.status !== "live" || !trip || trip.in) return;
    trip.in = true; if (Date.now() - trip.n > 60000) { trip = { open: trip.open, n: Date.now(), in: true }; box.update(call()); } // Haul leaves an old one alone, and this one's only old because it had to wait
  }
  function draw() {
    const over = how.status === "fallback", lost = over && (how.reason === "failed" || how.cause === "no_answer"), t = trip && Link.read("#" + trip.open);
    $("haulSay").textContent = (lost ? "Haul didn't load. Check your connection, then try again or open it on its own." : over ? "Haul can't run inside this page here, so it opens on its own." : "Opening Haul…") + (over && t && t.side ? " The trade you sized up goes with it." : "");
    $("haulGo").href = haul + (trip ? "#" + trip.open : ""); $("haulTry").hidden = !lost || !box;
  }

  const Together = { address, wire, to, take, show };
  if (inNode) module.exports = Together;
  else root.Together = Together;
})(typeof self !== "undefined" ? self : this);
