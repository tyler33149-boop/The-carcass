/* 60-ui-menu.js: the app menu. Four groups and the World view, with sub-tabs, replace the old 10-tab deck (v53):
   Today [today, live] · Crew [station, command, armory] · Work [approvals, inbox, board, files] ·
   Money [money, insights, economy, golive] · World [city, discover, frontier].
   The page keeps its original tab buttons (#nav button[data-tab], inside the hidden aside.deck) and its own tab
   logic. This menu only clicks those buttons and mirrors their aria-selected state and their badges, so [data-goto]
   links and the page's own tab switches keep working. Layout: 60-ui-menu.css. Metro look: 61-ui-skin.css. */
const CX = window.CX = window.CX || {};

// A third item "more" puts a section behind the group's More button: still one tap away, but out of the daily row.
const GROUPS = [
  { id: "today", label: "Home", tabs: [["today", "Home"]] },
  { id: "crew", label: "Crew", tabs: [["station", "Agents"], ["live", "Live"], ["command", "Command center", "more"], ["armory", "Tools", "more"]] },
  { id: "work", label: "Work", tabs: [["approvals", "Approvals"], ["jobs", "Jobs"], ["inbox", "Inbox"], ["files", "Downloads"], ["board", "Board", "more"]] },
  { id: "money", label: "Money", tabs: [["money", "Money"], ["insights", "Insights"], ["economy", "Economy", "more"], ["golive", "Go live", "more"]] },
  { id: "world", label: "World", world: true, tabs: [["city", "City"], ["discover", "Discoveries", "more"], ["frontier", "Frontier", "more"]] },
];
// the page's own badge for each section (only these sections carry one). Today's badge counts everything waiting on the
// owner, so the Work group leaves out the Downloads count (a file count is not a job for the owner).
const BADGE_OF = { today: "todayBadge", inbox: "inBadge", approvals: "apBadge", money: "moneyBadge" };
const STORE_KEY = "carcass.menu.v1";

// simple stroked icons on a 24 x 24 grid (stroke, caps and joins come from the CSS)
const ICONS = {
  today: "M3.5 10.5 12 3.75l8.5 6.75M5.75 9v11.25h12.5V9M10 20.25V14.5h4v5.75",
  world: "M12 3.25a8.75 8.75 0 1 0 0 17.5 8.75 8.75 0 0 0 0-17.5zM3.5 12h17M12 3.25c2.4 2.4 3.6 5.3 3.6 8.75S14.4 18.35 12 20.75M12 3.25C9.6 5.65 8.4 8.55 8.4 12s1.2 6.35 3.6 8.75",
  command: "M3.5 5h17v10.5h-17zM8 19.5h8M12 15.5v4M7 12.5l3-3 2.25 2.25L16.5 7.5",
  city: "M3.5 20.5h17M6 20.5V11h4.5M10.5 20.5V5.5H18v15M13 9h2.5M13 12.5h2.5M13 16h2.5M7.75 14h1.25M7.75 17h1.25",
  crew: "M9.5 11a3.25 3.25 0 1 0 0-6.5 3.25 3.25 0 0 0 0 6.5zM3.5 19.5c.6-3.2 3-5 6-5s5.4 1.8 6 5M15.5 4.8a3.25 3.25 0 0 1 0 6M17.6 14.7c1.6.7 2.6 2.2 2.9 4.8",
  work: "M9 3.5h6a1 1 0 0 1 1 1V6H8V4.5a1 1 0 0 1 1-1zM8 5H6.5A1.5 1.5 0 0 0 5 6.5v13A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-13A1.5 1.5 0 0 0 17.5 5H16M9 13.5l2 2 4-4.5",
  money: "M12 3.25a8.75 8.75 0 1 0 0 17.5 8.75 8.75 0 0 0 0-17.5zM14.6 9.3c-.5-.8-1.4-1.3-2.6-1.3-1.6 0-2.6.8-2.6 1.9 0 2.7 5.2 1.4 5.2 4.2 0 1.1-1 1.9-2.6 1.9-1.2 0-2.2-.5-2.8-1.3M12 6.5v11",
  launch: "M12 3c2.5 1.7 4 4.6 4 8v4.5l-1.75 2h-4.5L8 15.5V11c0-3.4 1.5-6.3 4-8zM12 9a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM8 12.6l-2.5 2.2v3.7l2.5-1.3M16 12.6l2.5 2.2v3.7L16 17.2M10.75 20.75h2.5",
};

const M = { ready: false, tab: null, mem: {}, made: [], groupBtns: [], subLists: {}, subBtns: {}, subbar: null, obs: null };

/* ---- remembered sub-tab per group (works without storage: falls back to memory) ---- */
function readMem() {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    const o = raw ? JSON.parse(raw) : null;
    return o && typeof o === "object" && !Array.isArray(o) ? o : {};
  } catch { return {}; }
}
function writeMem() { try { window.localStorage.setItem(STORE_KEY, JSON.stringify(M.mem)); } catch {} }

/* ---- the page's own tabs ---- */
const groupById = id => GROUPS.find(g => g.id === id) || null;
const groupOf = tab => GROUPS.find(g => g.tabs.some(t => t[0] === tab)) || null;
const original = tab => document.querySelector(`#nav button[data-tab="${tab}"]`);
function currentTab() {
  const b = document.querySelector('#nav button[data-tab][aria-selected="true"]');
  return (b && b.dataset.tab) || "city";
}
function toTop() { if ((window.scrollY || window.pageYOffset || 0) > 0) window.scrollTo(0, 0); }

function openTab(tab, fromMenu) {
  const b = original(tab); if (!b) return false;
  if (currentTab() !== tab) { b.click(); if (fromMenu) toTop(); }
  return true;
}
function openGroup(id) {
  const g = groupById(id); if (!g) return false;
  if (groupOf(currentTab()) === g) {   // already here: a second tap goes back to the top, like a phone tab bar
    try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch { window.scrollTo(0, 0); }
    return true;
  }
  const want = g.tabs.some(t => t[0] === M.mem[id]) ? M.mem[id] : g.tabs[0][0];
  return openTab(want, true) || openTab(g.tabs[0][0], true);
}

/* ---- building the menu ---- */
function el(tag, attrs, html) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? "" : String(v));
  if (html) e.innerHTML = html;
  return e;
}
const icon = id => `<svg class="cx-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${ICONS[id]}"/></svg>`;

function arrowKeys(list) {   // roving focus inside a tablist: left/right arrows, Home, End; Enter or Space opens
  list.addEventListener("keydown", e => {
    const tabs = [...list.querySelectorAll('[role="tab"]')].filter(t => t.offsetParent), i = tabs.indexOf(e.target.closest('[role="tab"]'));
    if (i < 0) return;
    const j = e.key === "ArrowRight" ? (i + 1) % tabs.length : e.key === "ArrowLeft" ? (i - 1 + tabs.length) % tabs.length
      : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
    if (j < 0) return;
    e.preventDefault(); tabs[j].focus();
  });
}

function groupButton(g, cls) {   // cls "cx-g": a header tab (desktop); "cx-d": a phone tab bar tab
  const b = el("button", { type: "button", role: "tab", class: cls + (g.world ? " cx-world" : ""), "data-cx-group": g.id, "aria-selected": "false", tabindex: "-1" },
    cls === "cx-d"
      ? `<span class="cx-d-ic">${icon(g.id)}<span class="cx-badge" hidden></span></span><span class="cx-lbl">${g.label}</span>`
      : `${icon(g.id)}<span class="cx-lbl">${g.label}</span><span class="cx-badge" hidden></span>`);
  b.addEventListener("click", () => openGroup(g.id));
  M.groupBtns.push(b);
  return b;
}

function build(header, top) {
  // 1. the groups, centred in the header row (desktop)
  const groups = el("div", { class: "cx-groups", role: "tablist", "aria-label": "Sections" });
  GROUPS.forEach(g => groups.appendChild(groupButton(g, "cx-g")));
  arrowKeys(groups);
  const right = top.querySelector(".hdr-right");
  if (right && right.parentNode === top) top.insertBefore(groups, right); else top.appendChild(groups);
  M.made.push(groups);

  // 2. the sub-tab row under the header, one tablist per group that has more than one section
  const subbar = el("div", { class: "cx-subbar", hidden: true });
  for (const g of GROUPS) {
    if (g.tabs.length < 2) continue;
    const list = el("div", { class: "cx-subs", role: "tablist", "aria-label": `${g.label} sections`, "data-cx-group": g.id, hidden: true });
    for (const [tab, label, more] of g.tabs) {
      const b = el("button", { type: "button", role: "tab", class: "cx-s", "data-cx-tab": tab, "aria-selected": "false", "aria-controls": tab, tabindex: "-1" },
        `<span class="cx-s-in"><span class="cx-lbl">${label}</span><span class="cx-badge" hidden></span></span>`);
      b.addEventListener("click", () => openTab(tab, true));
      if (more) b.dataset.cxMore = "";
      list.appendChild(b); M.subBtns[tab] = b;
    }
    if (g.tabs.some(t => t[2])) {
      const m = el("button", { type: "button", class: "cx-more", "aria-expanded": "false" }, "More");
      m.addEventListener("click", () => { const on = !list.classList.contains("cx-all"); list.classList.toggle("cx-all", on); m.setAttribute("aria-expanded", String(on)); m.textContent = on ? "Less" : "More"; });
      list.appendChild(m);
    }
    arrowKeys(list);
    subbar.appendChild(list); M.subLists[g.id] = list;
  }
  header.appendChild(subbar); M.made.push(subbar); M.subbar = subbar;

  // 3. the phone tab bar: inside .shell (not the header, whose backdrop blur would trap a fixed bar), so overlays
  //    like the Screens wall still cover it
  const dock = el("div", { class: "cx-dock", role: "tablist", "aria-label": "Sections" });
  GROUPS.forEach(g => dock.appendChild(groupButton(g, "cx-d")));
  arrowKeys(dock);
  (document.querySelector(".shell") || document.body).appendChild(dock);
  M.made.push(dock);
}

/* ---- keeping the menu in step with the page ---- */
function readBadge(tab) {
  const b = BADGE_OF[tab] && document.getElementById(BADGE_OF[tab]);
  if (!b || b.hidden) return null;
  const text = (b.textContent || "").trim(); if (!text) return null;
  const n = parseInt(text, 10);
  if (Number.isFinite(n) && n <= 0) return null;
  return { n: Number.isFinite(n) ? n : 1, hot: b.classList.contains("q") || b.id === "apBadge" };
}
function setBadge(node, n, hot) {
  if (!node) return;
  const text = n > 0 ? (n > 99 ? "99+" : String(n)) : "";
  if (node.textContent !== text) node.textContent = text;
  if (node.hidden !== !text) node.hidden = !text;
  node.classList.toggle("is-hot", !!(text && hot));
}
function syncBadges() {
  for (const g of GROUPS) {
    let sum = 0, hot = false;
    for (const [tab] of g.tabs) {
      const b = readBadge(tab);
      if (b) { sum += b.n; hot = hot || b.hot; }
      const sb = M.subBtns[tab]; if (sb) setBadge(sb.querySelector(".cx-badge"), b ? b.n : 0, b && b.hot);
    }
    for (const btn of M.groupBtns) if (btn.dataset.cxGroup === g.id) setBadge(btn.querySelector(".cx-badge"), sum, hot);
  }
}
function reveal(list) {   // keep the open sub-tab in view when the row scrolls sideways (phones)
  const on = list.querySelector('[aria-selected="true"]');
  if (!on || list.scrollWidth <= list.clientWidth + 1) return;
  const left = Math.max(0, on.offsetLeft - (list.clientWidth - on.offsetWidth) / 2);
  try { list.scrollTo({ left, behavior: "smooth" }); } catch { list.scrollLeft = left; }
}
function sync() {
  if (!M.ready) return;
  const tab = currentTab(), g = groupOf(tab) || GROUPS[0], moved = tab !== M.tab;
  if (moved) {
    M.tab = tab;
    if (M.mem[g.id] !== tab) { M.mem[g.id] = tab; writeMem(); }
  }
  const mark = (b, on) => {   // only touch what changed: sync runs on every badge update too
    if (b.getAttribute("aria-selected") !== String(on)) b.setAttribute("aria-selected", String(on));
    if (b.tabIndex !== (on ? 0 : -1)) b.tabIndex = on ? 0 : -1;
  };
  for (const b of M.groupBtns) mark(b, b.dataset.cxGroup === g.id);
  let shown = null;
  for (const [id, list] of Object.entries(M.subLists)) {
    const show = id === g.id;
    if (list.hidden === show) list.hidden = !show;
    if (!show) continue;
    shown = list;
    for (const b of list.querySelectorAll('[role="tab"]')) mark(b, b.dataset.cxTab === tab);
  }
  if (M.subbar.hidden === !!shown) M.subbar.hidden = !shown;
  if (document.documentElement.dataset.cxGroup !== g.id) document.documentElement.dataset.cxGroup = g.id;
  syncBadges();
  if (shown && moved) requestAnimationFrame(() => reveal(shown));
}

function init() {
  if (M.ready) return true;
  const root = document.documentElement;
  const nav = document.getElementById("nav");
  const header = document.querySelector(".shell > header") || document.querySelector("header");
  const top = header && header.querySelector(".top");
  if (!nav || !header || !top) { root.classList.add("cx-menu-off"); return false; }
  try {
    M.mem = readMem();
    build(header, top);
    M.ready = true;
    // one observer on the page's own menu: the selected tab (aria-selected) and the badges (text, hidden, class)
    M.obs = new MutationObserver(sync);
    M.obs.observe(nav, { subtree: true, attributes: true, attributeFilter: ["aria-selected", "hidden", "class"], childList: true, characterData: true });
    sync();
    root.classList.add("cx-menu");
    return true;
  } catch (err) {
    // never leave the page without a menu: take ours away and let the old deck come back
    M.ready = false;
    try { M.obs && M.obs.disconnect(); } catch {}
    for (const n of M.made) { try { n.remove(); } catch {} }
    M.made = []; M.groupBtns = []; M.subLists = {}; M.subBtns = {};
    root.classList.add("cx-menu-off");
    try { console.warn("CX.menu: falling back to the original menu.", err); } catch {}
    return false;
  }
}

CX.menu = {
  init,
  sync,
  open: tab => openTab(tab, true),
  openGroup,
  groups: () => GROUPS.map(g => ({ id: g.id, label: g.label, tabs: g.tabs.map(t => t[0]) })),
};

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => CX.menu.init(), { once: true });
else CX.menu.init();
