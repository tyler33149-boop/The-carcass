// 92-closer.js: the Closer (v57), the agent who hands the owner files ready to sell.
//
// Tyler, 10 Dec 2026: "I need a closer someone who hands me files ready to sell."
// The crew makes parts (icons, listing drafts, wallpapers, licences) and reviews them, but nothing ever arrived as one
// finished package he could upload. The Closer is a support agent (like Floater, Wrench and Relay) that:
//   - picks the ONE product closest to sale that has no up-to-date sale kit, reads its files and finishes what the crew
//     can still do (final listing copy, buyer README, licence, the fixes the last quality check asked for), handing a
//     big piece back to its maker with a full brief and waiting for it;
//   - runs the ready-to-sell gate, which the sale_kit tool checks in code: every file exists and has no placeholders,
//     a store, a price, a title, a real description, the AI disclosure, tags, and the owner's remaining steps;
//   - saves "<product>.sale.json" and puts it in the owner's Outbox, where "Download sale kit" builds one ZIP:
//     buyer-files/ (art exported to PNG at full size, plus the originals), LISTING.md (paste-ready) and STEPS.md;
//   - asks the owner to approve the listing (request_human_approval, kind publish). It never uploads, publishes,
//     prices live, signs up or contacts anyone.
// The page queues a Closer run when the Closer is idle: soon after a quality check passes, otherwise every 2 hours.
//
// Pure helpers (gate, kitPlan, listingText, stepsText, due, closerPrompt) take their data as arguments so
// tests/test_live_closer.py runs them in node. The glue (tools, tick, download) reads the page's globals when called.
const CX = window.CX = window.CX || {};
const C = CX.closer = CX.closer || {};
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const G = () => { try { return { S, db }; } catch { return { S: null, db: null }; } };

C.STORES = ["itch.io", "Etsy", "Shopify", "XMR Bazaar", "Gumroad", "Other"];
C.EVERY = 2 * 3600e3;       // a Closer run at least this often while there's work
C.AFTER_PASS = 30 * 60e3;   // and this soon after a quality check passes
const PLACEHOLDER = /\b(TODO|TBD|FIXME|lorem ipsum)\b|\[(insert|your|add|placeholder)[^\]]*\]|\{\{[^}]*\}\}/i;
const TEXT = /\.(md|txt|json|csv|html?|js|gd|cs|py|css|svg|srt)$/i;
C.slug = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "product";

/* ---------- the ready-to-sell gate ---------- */
// m = the kit the Closer proposes; have = { name: text | null (binary / not loaded) } for every file that exists.
// -> a list of problems in plain words (empty = ready)
C.gate = function gate(m, have) {
  const out = [], k = m || {};
  if (!String(k.product || "").trim()) out.push("Name the product.");
  if (!C.STORES.includes(k.store)) out.push(`Pick the store: ${C.STORES.join(", ")}.`);
  const price = Number(k.price);
  if (!(price > 0)) out.push("Give the price as a number above 0.");
  if (!/^[A-Z]{3}$/.test(String(k.currency || ""))) out.push("Give the currency as a 3-letter code (USD, CAD, XMR).");
  const title = String(k.title || "").trim();
  if (title.length < 10 || title.length > 140) out.push("The listing title must be 10 to 140 characters.");
  const desc = String(k.description || "").trim();
  if (desc.length < 200) out.push("Write the full listing description (at least 200 characters), ready to paste.");
  const ai = String(k.ai_disclosure || "").trim();
  if (ai.length < 15 || !/\bAI\b/.test(ai)) out.push("Add the AI disclosure line (it must say the work was made with AI).");
  else if (!desc.includes(ai)) out.push("Put the AI disclosure line in the description itself, word for word.");
  const tags = Array.isArray(k.tags) ? k.tags.filter(t => String(t).trim()) : [];
  if (tags.length < 3) out.push("Add at least 3 tags.");
  if (tags.length > 13) out.push("Use 13 tags at most.");
  const steps = Array.isArray(k.owner_steps) ? k.owner_steps.filter(t => String(t).trim()) : [];
  if (!steps.length) out.push("List the owner's remaining steps (at least: upload the files and publish the listing).");
  const files = Array.isArray(k.files) ? k.files.map(String) : [];
  if (!files.length) out.push("List the files the buyer gets.");
  for (const f of files) {
    if (!(f in (have || {}))) { out.push(`${f} doesn't exist. list_files shows the real names.`); continue; }
    const t = have[f];
    if (typeof t === "string" && TEXT.test(f)) {
      if (!t.trim()) out.push(`${f} is empty.`);
      else if (PLACEHOLDER.test(t)) out.push(`${f} still has a placeholder (${(t.match(PLACEHOLDER) || [""])[0]}). Finish it first.`);
    }
  }
  if (PLACEHOLDER.test(desc) || PLACEHOLDER.test(title)) out.push("The listing text still has a placeholder.");
  return out;
};

/* ---------- what goes in the ZIP ---------- */
// -> [{ from, to, kind }] kind: "paint" (painting recipe -> PNG), "svg" (-> PNG + the .svg), "text" (as is)
C.kitPlan = function kitPlan(m) {
  const out = [];
  for (const f of (m && m.files) || []) {
    const n = String(f);
    if (/\.paint\.json$/i.test(n)) out.push({ from: n, to: "buyer-files/" + n.replace(/\.paint\.json$/i, "-3000x2250.png"), kind: "paint" });
    else if (/\.svg$/i.test(n)) { out.push({ from: n, to: "buyer-files/" + n.replace(/\.svg$/i, ".png"), kind: "svg" }); out.push({ from: n, to: "buyer-files/" + n, kind: "text" }); }
    else out.push({ from: n, to: "buyer-files/" + n, kind: "text" });
  }
  return out;
};
C.listingText = function listingText(m) {
  return `# ${m.title}

**Store:** ${m.store}
**Price:** ${m.price} ${m.currency}${m.price_note ? ` (${m.price_note})` : ""}
**Tags:** ${(m.tags || []).join(", ")}

## Description (paste this)

${m.description}

## Files the buyer gets
${(m.files || []).map(f => `- ${f}`).join("\n")}
`;
};
C.stepsText = function stepsText(m, by, at) {
  return `# ${m.product}: your steps to sell it

Prepared by ${by || "the Closer"} on ${new Date(at || Date.now()).toISOString().slice(0, 10)}. Nothing has been uploaded, published or priced live.

${(m.owner_steps || []).map((s, i) => `${i + 1}. [ ] ${s}`).join("\n")}

The buyer's files are in buyer-files/. Art files are exported to PNG at full size, and the originals are kept next to them.
${m.notes ? `\n## Notes from the crew\n${m.notes}\n` : ""}`;
};

/* ---------- when the page queues a Closer run ---------- */
// last = when the Closer last got a job; passes = quality checks passed since then
C.due = function due(now, last, passes) {
  if (!last) return true;
  if (passes > 0 && now - last >= C.AFTER_PASS) return true;
  return now - last >= C.EVERY;
};
C.ORDER = `You're the Closer. You hand the owner files that are ready to sell: one finished product per run, packed and checked, with the listing written. You never upload, publish, price live, sign up or contact anyone: the owner does that from your kit.
Each run:
1) Look at what's below (Outbox, passed quality checks, existing sale kits) and ask_knowledge "money lines" and "approved prices". Pick the ONE product closest to sale that has no sale kit yet, or whose kit is older than a fix to its files.
2) read_file every file of that product, and the newest quality-check verdict on it. Make a list of what's missing before a stranger could buy it: the buyer's files, a README or how-to for the buyer, the licence, the fixes a check asked for, exports in the right sizes.
3) Finish what you can yourself (save_file / edit_file; run_code to test code). If a piece is big or needs its maker's skills, delegate_task it to the maker with a full brief and stop this run; you'll come back when it's done.
4) Write the listing: a title with keywords first, the full description ready to paste (what's inside, how to use it, the licence in one line, the AI disclosure line word for word), tags, the store and the price the owner approved (or your recommendation with the fee maths, marked as a recommendation).
5) Call sale_kit. It checks the kit in code and tells you exactly what's still wrong; fix each item and call it again. Never paper over a problem in owner_steps: owner_steps are only what truly needs the owner (upload, publish, an account, a tax form, a test only they can run).
6) Once sale_kit accepts it, request_human_approval kind "publish": the product, the store, the price and the kit's file name.
Finish with report_to_owner: what's in the kit, and the owner's steps in one line.`;
C.closerPrompt = function closerPrompt(order, ctx) {
  const c = ctx || {};
  return `${order}

SALE KITS ALREADY MADE: ${(c.kits || []).map(k => `${k.name} (${k.ago})`).join(", ") || "none yet"}
QUALITY CHECKS PASSED RECENTLY: ${(c.passes || []).map(q => `${q.maker}: ${(q.files || []).join(", ")}`).join("; ") || "none"}
IN THE OWNER'S OUTBOX (newest first):
${(c.outbox || []).map(f => `- ${f.name} (by ${f.by}): ${clip(f.note, 140)}`).join("\n") || "- nothing yet"}`;
};

/* ---------- glue ---------- */
const sel = (C.state = C.state || { busy: false, last: null });
async function textOf(name) {
  try { const e = await indexEntry(name); if (!e) return undefined; const f = await fileBody({ id: e.fileId, createdAt: e.createdAt, name: e.name }); return f ? String(f.content || "") : null; } catch { return undefined; }
}

// the Closer's own tool
C.tools = function tools(agent, t, logStep) {
  if (!agent || agent.support !== "closer") return [];
  const log = logStep || (() => {});
  return [{ name: "sale_kit",
    description: "Pack one product as a sale kit for the owner once it's ready to sell. It checks the kit in code (files exist with no placeholders, store, price, title, full description with the AI disclosure, tags, the owner's steps) and lists exactly what's still wrong. When it passes it saves <product>.sale.json and puts it in the owner's Outbox, where the owner downloads one ZIP with the buyer's files (art exported to PNG), LISTING.md and STEPS.md. It never uploads or publishes anything.",
    inputSchema: { type: "object", properties: {
      product: { type: "string" }, store: { type: "string", enum: C.STORES }, price: { type: "number" }, currency: { type: "string", description: "USD, CAD, XMR..." },
      price_note: { type: "string", description: "optional: where the price comes from (the owner's approval, or your recommendation with the fee maths)" },
      title: { type: "string" }, description: { type: "string", description: "the full listing text, ready to paste, with the AI disclosure line in it" },
      ai_disclosure: { type: "string" }, tags: { type: "array", items: { type: "string" } },
      files: { type: "array", items: { type: "string" }, description: "the files the buyer gets, exact names from list_files" },
      owner_steps: { type: "array", items: { type: "string" } }, notes: { type: "string" } },
      required: ["product", "store", "price", "currency", "title", "description", "ai_disclosure", "tags", "files", "owner_steps"] },
    execute: async m => {
      const have = {};
      for (const f of (m.files || []).map(String)) { const x = await textOf(f); if (x !== undefined) have[f] = x; }
      const bad = C.gate(m, have);
      if (bad.length) { log(`checked a sale kit: ${bad.length} thing${bad.length === 1 ? "" : "s"} to fix`); return `Not ready yet. Fix these, then call sale_kit again:\n${bad.map((b, i) => `${i + 1}. ${b}`).join("\n")}`; }
      const name = C.slug(m.product) + ".sale.json", at = Date.now();
      const kit = { ...m, files: m.files.map(String), by: agent.name, at, version: 1 };
      await addFile({ name, content: JSON.stringify(kit, null, 2), agent: agent.name, createdAt: at });
      const note = `Sale kit: ${m.product} for ${m.store} at ${m.price} ${m.currency}. Press "Download sale kit" for the ZIP (buyer files, LISTING.md, STEPS.md).`;
      const patch = { delivered: true, deliveredAt: Date.now(), deliveredBy: agent.name, deliveryNote: clip(note, 240) };
      try { await db.doc("fileindex/" + idxId(name)).update(patch); Object.assign((S.fileIdx || {})[idxId(name)] || {}, patch); } catch {}
      try { await post(agent.name, `Ready to sell: ${m.product} (${m.store}, ${m.price} ${m.currency}). The sale kit is in the Outbox.`, "outbox"); } catch {}
      log(`packed ${m.product} as a sale kit`);
      return `Saved ${name} and put it in the owner's Outbox. Now ask the owner to approve the listing with request_human_approval (kind publish).`;
    } }];
};

// "Download sale kit": one ZIP with the buyer's files, LISTING.md and STEPS.md
C.download = async function download(name) {
  const raw = await textOf(name); if (!raw) throw new Error(name + " couldn't be opened");
  const m = JSON.parse(raw), Z = await libZip(), z = new Z(), base = C.slug(m.product), miss = [];
  const toPng = c => new Promise(res => c.toBlob(res, "image/png"));
  for (const p of C.kitPlan(m)) {
    const text = await textOf(p.from); if (text == null) { miss.push(p.from); continue; }
    if (p.kind === "paint") { let r = {}; try { r = JSON.parse(text); } catch {} z.file(base + "/" + p.to, await toPng(CX.art.paint(r, 3000, 2250, m.by))); }
    else if (p.kind === "svg") {
      const { w, h } = shopSvgSize(text, 3840), img = new Image(), url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
      try { await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
        const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d").drawImage(img, 0, 0, w, h); z.file(base + "/" + p.to, await toPng(c)); }
      catch { miss.push(p.from + " (PNG export)"); } finally { URL.revokeObjectURL(url); }
    } else z.file(base + "/" + p.to, text);
  }
  z.file(base + "/LISTING.md", C.listingText(m));
  z.file(base + "/STEPS.md", C.stepsText(m, m.by, m.at) + (miss.length ? `\n## Missing from this ZIP\n${miss.map(x => "- " + x).join("\n")}\n` : ""));
  await downloads.save({ filename: base + "-sale-kit.zip", data: await z.generateAsync({ type: "blob" }), mimeType: "application/zip" });
  return miss;
};

C.tick = async function tick() {
  const { S: st, db } = G(); if (!st || !db || !st.loaded || !st.canWrite || sel.busy) return;
  sel.busy = true;
  try {
    let cl = null; try { cl = supportAgent("closer"); } catch {}
    if (!cl || unavailable(cl)) return;
    if ((st.tasks || []).some(t => t.agentId === cl.id && (t.status === "queued" || t.status === "running"))) return;
    const now = Date.now();
    if (sel.last == null) { try { const s = await db.doc("settings/closer").get(); sel.last = s.exists ? (s.data().last || 0) : 0; } catch { sel.last = 0; } }
    const passes = (st.myc || []).filter(q => q && q.kind === "qa" && q.status === "passed" && (q.doneAt || q.updatedAt || 0) > sel.last);
    if (!C.due(now, sel.last, passes.length)) return;
    const files = Object.values(st.fileIdx || {});
    const ctx = { kits: files.filter(f => /\.sale\.json$/i.test(f.name)).map(f => ({ name: f.name, ago: ago(f.createdAt) })),
      passes: passes.slice(-8), outbox: files.filter(f => f.delivered && !/\.sale\.json$/i.test(f.name)).sort((a, b) => (b.deliveredAt || 0) - (a.deliveredAt || 0)).slice(0, 25)
        .map(f => ({ name: f.name, by: f.deliveredBy || f.agent || "", note: f.deliveryNote || "" })) };
    if (!ctx.kits.length && !ctx.passes.length && !ctx.outbox.length) return;   // nothing finished yet, so nothing to pack
    await addTask(cl, C.closerPrompt(C.ORDER, ctx), "closer", 0);
    sel.last = now; await db.doc("settings/closer").set({ last: now }).catch(() => {});
  } catch (e) { console.warn("closer", e); }
  finally { sel.busy = false; }
};

C.init = function init() {
  if (C._on) return; C._on = true;
  setTimeout(() => C.tick(), 40000); setInterval(() => C.tick(), 60e3);
  document.addEventListener("click", async e => {
    const b = e.target && e.target.closest && e.target.closest("[data-salekit]"); if (!b) return;
    e.preventDefault(); b.disabled = true; const was = b.textContent; b.textContent = "Packing…";
    try { const miss = await C.download(b.getAttribute("data-salekit")); try { toast(miss.length ? `Saved the kit. Missing: ${miss.join(", ")}` : "Saved the sale kit ZIP."); } catch {} }
    catch (err) { if (err?.code !== "declined") try { toast("Couldn't build the sale kit: " + (err?.message || err)); } catch {} }
    finally { b.disabled = false; b.textContent = was; }
  });
};
if (typeof document !== "undefined" && document.addEventListener) {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => C.init(), { once: true }); else C.init();
}
