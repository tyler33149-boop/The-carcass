/*
 * Your grid on the page: puts the tiles in their places, and lets you add, pin, size, move and take them off.
 * grid.js knows the rules, tiles.js knows what goes in each one. What you make is kept in this browser and nowhere else.
 */
(function (root) {
  "use strict";
  const F = root.Feed, G = root.Grid, Tiles = root.Tiles, KEY = "grid.v1", $ = (id) => document.getElementById(id), esc = (t) => String(t).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`), put = (e, t) => { if (e.textContent !== t) e.textContent = t; };
  const icon = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">${d}</svg>`;
  const CROSS = icon(`<path d="M6 6l12 12M18 6L6 18"/>`), DOTS = icon(`<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.6"/>`), GRIP = icon(`<path d="M5 9h14M5 15h14"/>`), PLUS = icon(`<path d="M12 5v14M5 12h14"/>`);
  const sizesOf = (d) => Object.keys(G.SIZES).filter((s) => d.sizes[s]); // small to large
  const GROUP = { coin: "Coins", metal: "Metals and oil", index: "Indexes", money: "Currencies" };

  // quick: the markets that are always followed. E: the engine, in page.js.
  function start(E, quick) {
    const box = $("grid"), mine = $("mine"), sheet = $("sheet"), all = new Map(); let g = null, kept = true, laying = false, drag = null, menu = 0;
    try { g = G.read(localStorage.getItem(KEY)); } catch (e) { /* it won't show what it kept, if anything */ } g = g || G.start();
    function save() { try { localStorage.setItem(KEY, JSON.stringify(g)); } catch (e) { if (kept) E.toast("This browser isn't keeping anything, so your grid won't be here next time."); kept = false; } }
    const say = (t) => put($("said"), t), kindOf = (id) => G.KINDS[all.get(id).t.kind], place = (id) => `${g.tiles.findIndex((t) => t.id === id) + 1} of ${g.tiles.length}`;

    // ---------------------------------------------------------------- one tile's place on the page
    function make(t) {
      const el = document.createElement("article"), d = G.KINDS[t.kind], x = { id: t.id, kind: t.kind, t, el, see: false }; el.className = "tile"; el.dataset.id = t.id; el.dataset.kind = t.kind; el.tabIndex = -1; el.setAttribute("aria-labelledby", "h" + t.id);
      el.innerHTML = `<header><h3 id="h${t.id}"></h3><span class="head"></span><button type="button" class="dots">${DOTS}</button></header><div class="in"></div><div class="tools"><button type="button" class="off">${CROSS}</button><button type="button" class="fit"></button><button type="button" class="grip">${GRIP}</button></div>`;
      x.name = el.querySelector("h3"); x.head = el.querySelector(".head"); x.box = el.querySelector(".in"); x.s = () => x.t.sym || E.top(); x.fit = el.querySelector(".fit");
      x.set = (o) => { g = G.set(g, x.id, { o }); x.t = g.tiles.find((y) => y.id === x.id); save(); E.soon(); }; x.pin = (sym) => { g = G.set(g, x.id, { sym }); save(); show(); };
      el.querySelector(".dots").onclick = () => options(x.id); el.querySelector(".off").onclick = () => off(x.id); x.fit.onclick = () => { const l = sizesOf(d), to = l[(l.indexOf(x.t.size) + 1) % l.length]; change(G.set(g, x.id, { size: to })); say(`${d.name}: ${G.SIZES[to].toLowerCase()}`); };
      const grip = el.querySelector(".grip"); grip.onpointerdown = (e) => lift(e, x, grip); grip.onkeydown = (e) => { const by = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key]; if (by && !drag) { e.preventDefault(); shift(x.id, by); grip.focus(); } };
      for (const [c, w] of [["dots", "market, size and more"], ["off", "take it off"], ["grip", "move it. Drag, or use the arrow keys"]]) el.querySelector("." + c).setAttribute("aria-label", `${d.name}: ${w}`);
      Object.assign(x, (Tiles[t.kind] || (() => ({})))(x, E) || {}); return x;
    }
    // Takes one off the page. If it's still in the grid, show() makes it again from its settings.
    function wipe(id) { const x = all.get(id); all.delete(id); if (x.gone) x.gone(); x.el.remove(); }
    // Makes the page match the grid.
    function show() {
      const keep = new Map(g.tiles.map((t) => [t.id, t.kind])); for (const [id, x] of [...all]) if (keep.get(id) !== x.kind) wipe(id);
      g.tiles.forEach((t, i) => {
        let x = all.get(t.id); if (!x) all.set(t.id, (x = make(t))); x.t = t; const d = G.KINDS[t.kind], [w, h] = d.sizes[t.size], sizes = Object.keys(d.sizes).length;
        x.el.style.gridColumn = `span ${w}`; x.el.style.gridRow = `span ${x.rows ? x.rows(h) : h}`; x.el.style.order = ""; x.el.dataset.w = w; x.el.dataset.size = t.size; put(x.fit, G.SIZES[t.size]); x.fit.disabled = sizes < 2; x.fit.setAttribute("aria-label", `${d.name}: ${G.SIZES[t.size].toLowerCase()}${sizes < 2 ? "" : ". Change the size"}`);
        const own = d.mkt === "own", tag = own || t.sym ? E.tag(x.s()) : "", n = `${esc(own ? F.name(x.s()) : d.name)}${tag && !(own && F.name(x.s()) === tag) ? ` <span class="mk">${esc(tag)}</span>` : ""}`; if (x.name.said !== n) x.name.innerHTML = x.name.said = n; if (box.children[i] !== x.el) box.insertBefore(x.el, box.children[i] || null);
      });
      $("more2").classList.toggle("alone", !g.tiles.length); E.follow(G.pins(g)); E.lamp(); look();
    }
    // Everything slides from where it was to where it is, unless you've asked your phone for less movement.
    const spots = () => new Map([...all].map(([id, x]) => [id, x.el.getBoundingClientRect()]));
    function glide(was, not) { if (E.calm.matches) return; for (const [id, x] of all) { const a = was.get(id), b = x.el.getBoundingClientRect(); if (a && x !== not && (Math.abs(a.left - b.left) > 1 || Math.abs(a.top - b.top) > 1)) x.el.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px)` }, { transform: "none" }], { duration: 190, easing: "cubic-bezier(.2,.7,.3,1)" }); } }
    function change(to) { if (to === g) return; const was = spots(); g = to; save(); show(); glide(was); }
    function shift(id, by) { const i = g.tiles.findIndex((t) => t.id === id); change(G.move(g, id, i + by)); say(`${kindOf(id).name}, ${place(id)}`); }
    function off(id) { const was = g, n = kindOf(id).name; close(); change(G.drop(g, id)); E.toast(`${n} is off your grid.`, 8000, () => change(was)); }

    // ---------------------------------------------------------------- the sheet: what to add, and one tile's own menu
    function open(title, h) { sheet.innerHTML = `<div class="sh"><h2 id="sh">${title}</h2><button type="button" class="x" aria-label="Close">${CROSS}</button></div><div class="sb">${h}</div>`; if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0; }
    function close() { if (sheet.open) sheet.close(); menu = 0; }
    const markets = (first, on) => `<select class="mk" aria-label="Market"><option value="">${first}</option>${Object.keys(GROUP).map((k) => `<optgroup label="${GROUP[k]}">${F.Names[k].map(([s, n]) => `<option value="${esc(s)}"${s === on ? " selected" : ""}>${esc(n)}${k === "coin" ? ` (${esc(F.short(s))})` : ""}</option>`).join("")}</optgroup>`).join("")}</select>`;
    function list() { open("Add a tile", G.GROUPS.map(([id, n]) => `<h3>${n}</h3>${Object.entries(G.KINDS).filter(([, d]) => d.in === id).map(([k, d]) => { const there = d.once && g.tiles.some((t) => t.kind === k); return `<button type="button" class="opt" data-add="${k}"${there ? " disabled" : ""}><b>${d.name}</b><span>${d.why}${d.mb ? ` Uses about ${d.mb} MB an hour while you can see it.` : ""}</span><i>${there ? "On your grid" : PLUS}</i></button>`; }).join("")}`).join("")); }
    const which = () => open("Which market?", `<div class="chips">${quick.map((s) => `<button type="button" data-mk="${s}">${esc(E.tag(s))}</button>`).join("")}</div><div class="other">${markets("Any other market…")}<button type="button" class="add" disabled>Add it</button></div><p class="no" role="alert"></p>`);
    function add(kind, sym) {
      const r = G.add(g, kind); if (r.no) return no(r.no); let to = r.g; if (sym) { const p = G.pin(to, r.id, sym, quick); if (p.no) return no(p.no); to = p.g; } if (kind === "plan" && E.haul.bal()) to = G.set(to, r.id, { o: { bal: E.haul.bal() } }); close(); change(to); const { el } = all.get(r.id);
      el.scrollIntoView({ block: "center" }); el.focus({ preventScroll: true }); el.classList.add("new"); setTimeout(() => el.classList.remove("new"), 1600); look(); say(`${G.KINDS[kind].name} added, ${place(r.id)}`);
    }
    function no(why) { const e = sheet.querySelector(".no"); if (e) put(e, why); else E.toast(why); }
    function options(id) {
      menu = id; const x = all.get(id), d = G.KINDS[x.kind], i = g.tiles.findIndex((t) => t.id === id), sizes = sizesOf(d), own = d.mkt === "own";
      open(d.name, `<p class="why">${d.why}</p>${d.mkt === "any" || own ? `<h3>Market</h3>${markets(own ? "Pick a market…" : `Same as the top (${esc(E.tag(E.top()))})`, x.t.sym)}` : ""}${sizes.length > 1 ? `<h3>Size</h3><fieldset class="seg"><legend class="sr">Size</legend>${sizes.map((s) => `<label><input type="radio" name="size" value="${s}"${s === x.t.size ? " checked" : ""}><span>${G.SIZES[s]}</span></label>`).join("")}</fieldset>` : ""}${"avg" in x.t.o ? `<h3>Lines</h3><label class="tick"><input type="checkbox" name="avg"${x.t.o.avg ? " checked" : ""}>Show the two averages</label>` : ""}<h3>Place</h3><div class="two"><button type="button" data-do="up"${i ? "" : " disabled"}>Move up</button><button type="button" data-do="down"${i < g.tiles.length - 1 ? "" : " disabled"}>Move down</button></div><p class="no" role="alert"></p><button type="button" class="take" data-do="off">Take it off</button>`);
    }
    sheet.onclick = (e) => {
      const b = e.target.closest("button"); if (e.target === sheet || (b && b.classList.contains("x"))) return close(); if (!b) return;
      if (b.dataset.add) return G.KINDS[b.dataset.add].mkt === "own" ? which() : add(b.dataset.add); if (b.dataset.mk) return add("price", b.dataset.mk); if (b.classList.contains("add")) return add("price", sheet.querySelector(".mk").value);
      if (b.dataset.do === "off") return off(menu); if (b.dataset.do) { const id = menu, was = b.dataset.do; shift(id, was === "up" ? -1 : 1); options(id); const again = sheet.querySelector(`[data-do=${was}]`); if (!again.disabled) again.focus(); }
    };
    sheet.onchange = (e) => {
      const v = e.target.value; if (!menu) { const b = sheet.querySelector(".add"); if (b) b.disabled = !v; return; } if (e.target.name === "size") return change(G.set(g, menu, { size: v })); if (e.target.name === "avg") return all.get(menu).set({ avg: e.target.checked });
      if (kindOf(menu).mkt === "own" && !v) return; const r = G.pin(g, menu, v, quick); if (r.no) { put(sheet.querySelector(".no"), r.no); e.target.value = all.get(menu).t.sym; } else { put(sheet.querySelector(".no"), ""); change(r.g); }
    };
    sheet.addEventListener("close", () => { menu = 0; });

    // ---------------------------------------------------------------- arranging
    function arrange(on) { laying = on; mine.classList.toggle("laying", on); $("arrange").setAttribute("aria-pressed", String(on)); put($("arrange"), on ? "Done" : "Arrange"); $("over").hidden = !on; $("more").hidden = on; if (on) { mine.scrollIntoView({ block: "start" }); say("Drag a tile by its lines to move it. Tap its size to change it."); } look(); }
    $("arrange").onclick = () => arrange(!laying); $("more").onclick = $("more2").onclick = list; $("over").onclick = () => { const was = g; change(G.start()); E.toast("Your grid is back to the way it started.", 8000, () => change(was)); };
    const rect = (el) => ({ left: el.offsetLeft, top: el.offsetTop, right: el.offsetLeft + el.offsetWidth, bottom: el.offsetTop + el.offsetHeight });
    function lift(e, x, grip) {
      if (drag || e.button) return; e.preventDefault(); grip.focus({ preventScroll: true }); try { grip.setPointerCapture(e.pointerId); } catch (y) { /* it's gone already */ } const b = x.el.getBoundingClientRect(); drag = { x, was: g, to: g, px: e.clientX, py: e.clientY, ox: e.clientX - b.left, oy: e.clientY - b.top }; x.el.classList.add("held"); mine.classList.add("dragging");
      grip.onpointermove = (m) => { if (drag) { drag.px = m.clientX; drag.py = m.clientY; follow(); } }; grip.onpointerup = grip.onpointercancel = grip.onlostpointercapture = () => land(true); requestAnimationFrame(crawl);
    }
    // Where everything goes while your finger is here. Only the order on the screen changes until you let go.
    function follow() {
      const d = drag, o = box.getBoundingClientRect(), px = d.px - o.left - box.clientLeft, py = d.py - o.top - box.clientTop, over = [...all.values()].find((y) => { const r = rect(y.el); return y !== d.x && px >= r.left && px <= r.right && py >= r.top && py <= r.bottom; });
      if (over) { const to = G.put(d.to, d.x.id, over.id, G.after(rect(d.x.el), rect(over.el), px, py)); if (to !== d.to) { const was = spots(); d.to = to; to.tiles.forEach((t, i) => { all.get(t.id).el.style.order = i; }); glide(was, d.x); } }
      const r = rect(d.x.el); d.x.el.style.transform = `translate(${px - d.ox - r.left}px,${py - d.oy - r.top}px)`;
    }
    function crawl() { if (!drag) return; const up = drag.py < 110, down = drag.py > innerHeight - 90; if (up || down) { scrollBy(0, up ? -9 : 9); follow(); } requestAnimationFrame(crawl); }
    function land(keep) { if (!drag) return; const d = drag, grip = d.x.el.querySelector(".grip"); drag = null; const was = spots(); grip.onpointermove = grip.onpointerup = grip.onpointercancel = grip.onlostpointercapture = null; d.x.el.style.transform = ""; d.x.el.classList.remove("held"); mine.classList.remove("dragging"); g = keep ? d.to : d.was; if (g !== d.was) save(); show(); glide(was); grip.focus({ preventScroll: true }); say(`${kindOf(d.x.id).name}, ${place(d.x.id)}`); }
    addEventListener("keydown", (e) => { if (e.key === "Escape" && drag) land(false); });

    // ---------------------------------------------------------------- what came from outside this page
    // Changes the settings of tiles that are on the page already, so they're made again to show them.
    function take(to) { for (const t of to.tiles) { const x = all.get(t.id); if (x && JSON.stringify(x.t.o) !== JSON.stringify(t.o)) wipe(t.id); } if (menu && !to.tiles.some((t) => t.id === menu)) close(); g = to; }
    // Haul or the Trading Desk has sent something. Its tile goes to the front the first time there's a trade to show, and only then, so taking it off is for good. Your balance goes into every tile that works from one.
    function arrived() {
      let to = g; for (const [kind, from] of [["trades", E.haul], ["desk", E.desk]]) {
        const has = () => to.tiles.some((t) => t.kind === kind), d = from.get(); if (!d || !d.trades.length || from.placed()) continue;
        const r = G.add(to, kind); if (r.id) to = G.move(r.g, r.id, 0); else if (!has()) E.toast(`Your trades have no room here. ${r.no}`); if (has()) from.place();
      }
      if (E.haul.bal()) for (const t of to.tiles) if (t.kind === "plan" && t.o.bal !== E.haul.bal()) to = G.set(to, t.id, { o: { bal: E.haul.bal() } }); if (to !== g) { take(to); save(); } show();
    }
    // Another tab of this page may have changed the grid.
    function sync() { let n = null; try { n = G.read(localStorage.getItem(KEY)); } catch (e) { /* this one goes on with what it has */ } if (n && !drag && JSON.stringify(n) !== JSON.stringify(g)) take(n); show(); }

    // ---------------------------------------------------------------- what the engine calls
    function look() { for (const x of all.values()) { const r = x.el.getBoundingClientRect(); x.see = !laying && r.bottom > -150 && r.top < innerHeight + 150; } }
    show();
    return {
      slow() { look(); for (const x of all.values()) if (x.see && x.slow) x.slow(); }, draw(t, news) { for (const x of all.values()) if (x.see && x.draw) x.draw(t, news); },
      heard(s, p) { for (const x of all.values()) if (x.heard) x.heard(s, p); }, beat() { for (const x of all.values()) if (x.beat) x.beat(); }, armed: () => [...all.values()].some((x) => x.armed && x.armed()), retop: show, arrived, sync,
      met(l, from) { for (const x of all.values()) if (x.met) x.met(l, from); show(); }, // these trades have just got to where they end
    };
  }
  root.Board = { start };
})(self);
