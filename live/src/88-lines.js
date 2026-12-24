// 88-lines.js: money lines (v53). The crew's work is grouped into the three ways it earns, as Tyler set them
// (2026-12-09): Art prints (Shopify store), Content (his channels) and XMR Bazaar. Each line has one number on the
// Today screen (real dollars this month), a playbook with a "done when" check per step (70-features.js), and a line tag
// on sales. Jobs and sales without a tag are sorted by their words. Nothing here spends, posts or lists: listings still
// go through the owner's Approvals.
const CX = window.CX = window.CX || {};
const L = CX.lines = CX.lines || {};
const DAY = 864e5;

// Order matters: a game gear pack is Game gear wherever it sells, XMR Bazaar printables are not art prints, and an
// art print post is still Art prints.
const LINES = [
  { id: "gear", name: "Game gear", where: "Shopify downloads, XMR Bazaar", playbook: "line-gear",
    test: /\b(game ?gear|game assets?|asset packs?|sprites?|sprite ?sheets?|tilesets?|godot|gdscript|unity|item packs?|loot tables?|weapon packs?|rpg items?|icon sheets?)\b/i },
  { id: "bazaar", name: "XMR Bazaar", where: "xmrbazaar.com, listed by hand", playbook: "line-bazaar",
    test: /\b(xmr|monero|bazaar|xmrbazaar|printables?)\b/i },
  { id: "art", name: "Art prints", where: "Shopify store, Art prints collection", playbook: "line-art",
    test: /\b(art ?prints?|paintings?|art studio|canvas|gicl[eé]e|mockups?|wall art|shopify)\b/i },
  { id: "content", name: "Content", where: "Tyler's channels", playbook: "content",
    test: /\b(posts?|clips?|videos?|captions?|reels?|shorts|youtube|tiktok|instagram|thumbnails?|voiceovers?|content)\b/i },
];
L.LINES = LINES;
L.ORDER = ["art", "content", "bazaar", "gear"];   // how Tyler named them (Game gear added 2026-12-09), and how Today shows them
L.byId = id => LINES.find(l => l.id === id) || null;
L.lineOf = text => { const t = String(text || ""); for (const l of LINES) if (l.test.test(t)) return l.id; return ""; };
L.saleLine = s => (s && L.byId(s.line) ? s.line : L.lineOf(s && s.note));
L.taskLine = t => (t && L.byId(t.line) ? t.line : L.lineOf(t && `${t.prompt || ""} ${t.result || ""}`));
L.pick = (chosen, note) => (L.byId(chosen) ? chosen : L.lineOf(note));

/* ---------- each line's numbers ---------- */
L.stats = function stats(S, now) {
  const d = new Date(now), monthStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime(), week = now - 7 * DAY;
  const out = Object.fromEntries(LINES.map(l => [l.id, { id: l.id, name: l.name, where: l.where, playbook: l.playbook, monthIn: 0, sales: 0, allIn: 0, jobs: 0, waiting: 0, running: 0 }]));
  for (const s of (S && S.sales) || []) {
    const k = s && L.saleLine(s); if (!k) continue;
    const amt = Number(s.amount) || 0; out[k].allIn += amt;
    if ((s.createdAt || 0) >= monthStart) { out[k].monthIn += amt; out[k].sales++; }
  }
  for (const t of (S && S.tasks) || []) {
    const k = t && L.taskLine(t); if (!k) continue;
    if (t.status === "done" && (t.finishedAt || t.createdAt || 0) > week) out[k].jobs++;
    if (t.status === "running" || t.status === "queued") out[k].running++;
  }
  for (const a of (S && S.approvals) || []) {
    if (!a || a.status !== "pending") continue;
    const said = L.lineOf(`${a.summary || ""} ${a.details || ""}`), k = said || (a.kind === "listing" ? "art" : "");
    if (k) out[k].waiting++;
  }
  return L.ORDER.map(id => out[id]);
};

/* ---------- what a line already has (v60) ---------- */
// files = the file index (name, delivered, deliveryNote); runs = playbook runs. -> short lines for a new playbook's
// first step: every product already packed for sale (any line: a kit names its product, not always its line), what
// was delivered for this line, and this line's finished playbooks with their files.
const clipL = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
L.already = function already(files, runs, lineId) {
  if (!L.byId(lineId)) return [];
  const out = [], seen = new Set(), add = s => { if (!seen.has(s)) { seen.add(s); out.push(s); } };
  const fs = [...(files || [])].filter(Boolean).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  for (const f of fs) if (/\.sale\.json$/i.test(String(f.name || ""))) add(`sale kit ${f.name}${f.deliveryNote ? ` (${clipL(f.deliveryNote, 90)})` : ""}`);
  for (const f of fs) if (f.delivered && !/\.sale\.json$/i.test(String(f.name || "")) && L.lineOf(`${f.name} ${f.deliveryNote || ""}`) === lineId) add(`delivered ${f.name}`);
  for (const r of runs || []) if (r && r.line === lineId && r.status === "done")
    add(`finished playbook "${r.name}"${r.topic ? ` on "${clipL(r.topic, 60)}"` : ""}${(r.steps || []).some(x => x && x.file) ? ` (${(r.steps || []).map(x => x && x.file).filter(Boolean).join(", ")})` : ""}`);
  return out.slice(0, 8);
};

/* ---------- the line picker on the sale forms ---------- */
L.select = id => `<select id="${String(id).replace(/[^\w-]/g, "")}" aria-label="Money line" style="max-width:150px"><option value="">Line: guess from note</option>${LINES.map(l => `<option value="${l.id}">${l.name}</option>`).join("")}</select>`;

/* ---------- the line playbooks (added to the Playbooks list) ---------- */
L.PLAYBOOKS = [
  { id: "line-art", line: "art", name: "Sell an art print", note: "Art prints line: research, listing pack, then a listing for you to approve.", ask: "What subject or style? (optional)", steps: [
    ["research", "Find what wall-art prints sell right now for {topic}: 10 subjects or styles, sizes and prices from real shop pages, with URLs. Save it as {file}.", "md"],
    ["product", "From the research, write a listing pack for one Art Studio painting: title (under 70 characters), description, 13 tags, size, a price with the 3 comparable prices behind it, and 3 mockup ideas. Mark it as AI-made art. Save it as {file}.", "md"],
    ["marketing", "Read the listing pack, then use propose_listing so the owner can approve the Shopify listing and its price. Report what you proposed and the price you suggest.", "none"]] },
  { id: "line-bazaar", line: "bazaar", name: "List on XMR Bazaar", note: "XMR Bazaar line: research, make the item, write the listing for you to paste.", ask: "What kind of item? (e.g. a Monero privacy guide)", steps: [
    ["research", "Read xmrbazaar.com listings for {topic} (web_fetch works there): 10 comparable listings with price in XMR and USD, what buyers ask, and what is banned. Save it as {file}.", "md"],
    ["product", "Make the item itself for {topic}, complete and ready to deliver (a guide, template or pack), from the research. Nothing pirated, no accounts, nothing about real people. Save it as {file}.", "md"],
    ["marketing", "Write the XMR Bazaar listing for the item: title, description that says it is AI-made, price in XMR with the USD value, delivery by the site's messenger, and 3 answers to likely buyer questions. Save it as {file}.", "md"],
    ["command", "Report to the owner: the item and listing files, the price, and the exact steps to paste the listing on XMR Bazaar by hand. The owner lists it; the crew never posts.", "none"]] },
];

L.PLAYBOOKS.push(
  { id: "line-gear", line: "gear", name: "Make a game gear pack", note: "Game gear line: research, item data, a drop-in script, an icon sheet, then a listing for you to approve.", ask: "What kind of gear? (e.g. fantasy weapons for Godot 4)", steps: [
    ["research", "Read itch.io's game asset top sellers and 10 packs like {topic}: price, what is inside, engine and version, license, and whether they are marked AI-made. itch.io makes sellers disclose AI and lets buyers filter it out, so note what a code-made pack can win on (clean data, working scripts, fair price). Save it as {file}.", "md"],
    ["product", "Design the gear for {topic}: 16 to 24 items, each with id, name, type, rarity, stats, value and a one-line description, as JSON a game can load. Save it as {file}.", "json"],
    ["product", "Write a drop-in Godot 4 script that loads the item JSON from the earlier step: inventory add and remove, stacking, and a random loot roll by rarity. Check the logic with run_code (port it to Python or JS to test). Save it as {file}.", "gd"],
    ["product", "Draw an icon sheet for every item in the JSON: one SVG, a grid of 64 by 64 cells in the same order, clean flat shapes drawn by code, each cell labelled with the item id in a comment. Save it as {file}.", "svg"],
    ["marketing", "Write the listing: title, what is inside (item count, engine and version, files), how to use it in 3 steps, license (commercial use allowed, no resale of the pack itself), and a clear line that it was made with AI. Suggest a price from the research. Save it as {file}.", "md"],
    ["marketing", "Use propose_listing to bundle the item JSON, the script and the icon sheet from this playbook for the owner's Shopify store, with the listing text and price. It only asks; the owner approves. Report what you proposed.", "none"]] });

L.init = function init() {
  if (L._inited) return; L._inited = true;
  const P = CX.features && CX.features.PLAYBOOKS;
  if (Array.isArray(P)) {
    for (const r of L.PLAYBOOKS) if (!P.some(x => x.id === r.id)) P.push(r);
    const c = P.find(x => x.id === "content"); if (c && !c.line) c.line = "content";   // the existing Content week runs the Content line
  }
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => L.init(), { once: true }); else L.init();
