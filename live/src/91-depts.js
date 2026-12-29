// 91-depts.js: department starter kits and Relay, the next-step writer (v56).
//
// Tyler, 9 Dec 2026, about the six departments he had just opened (Frontend, Backend, Mobile Apps, Game Design,
// Gameplay Code, Game Art): "They have no info and no development build within them that benefit their department."
// They were hired with an empty profile, the Knowledge Core held nothing about their area, and their standing order
// was "check in; if nothing is open, stop", so every check-in ended "nothing open" (on the deepest brain).
//
// A department kit fixes that, once per department, for every department outside the founding five:
//   - a charter file "<dept>-charter.md": what the department is for in this company, the money lines it serves,
//     who is in it, the reference notes the owner gave (the Godot 4 repos, the security checklist), and a Backlog
//     of real builds with "- [ ]" boxes the lead ticks as each one ships;
//   - Knowledge Core entries, so ask_knowledge about the area finds the mission, the backlog and the references;
//   - a role for every member whose profile was empty (the listing's role plus the department and its charter);
//   - a lead's standing order that works the Backlog (build, test, tick it off) instead of "check in and stop".
//
// Tyler, same evening: "I need an agent who goes through everyone's work and creates prompts that are along with the
// next step in the process." Relay is a support agent (like Floater and Wrench). The page collects finished jobs
// whose report ends with a "Next:" step and hands them to Relay in batches; Relay writes each next step as a full
// brief (goal, inputs, deliverable, done-when) and gives it to the right agent with delegate_task. Owner-only steps
// are listed for the owner in next-steps.md and never handed to an agent.
//
// Pure helpers (kitFor, charter, roleFor, nextBuild, order, relayPending, relayPrompt) take their data as arguments so
// tests/test_live_depts.py runs them in node. The glue (tick) reads the page's globals when called.
const CX = window.CX = window.CX || {};
const D = CX.depts = CX.depts || {};
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const G = () => { try { return { S, db }; } catch { return { S: null, db: null }; } };

D.LINES = "Art prints (Shopify), Content, XMR Bazaar, Game gear (Godot 4 asset packs on itch.io)";

/* ---------- reference notes the owner shared (Instagram reels, 9 Dec 2026) ---------- */
D.GODOT_REPOS = [
  ["JoltPhysics", "github.com/jrouwe/JoltPhysics", "rigid-body physics; the engine behind Horizon Forbidden West, and Godot 4.4+ can use Jolt for 3D physics"],
  ["Terrain3D", "github.com/TokisanGames/Terrain3D", "sculpt and paint big landscapes in Godot 4"],
  ["Effekseer", "github.com/effekseer/Effekseer", "particle effects: magic spells, hits, auras (has a Godot plugin)"],
  ["godot_voxel", "github.com/Zylann/godot_voxel", "voxel worlds you can dig: tunnels, caves, destructible terrain"],
  ["Recast Navigation", "github.com/recastnavigation/recastnavigation", "pathfinding for enemies and NPCs, and whole crowds"],
];
D.GODOT_NOTE = "From a reel the owner shared (9 Dec 2026, \"GitHub game dev repos\"). It named 5 of 10 repos; the other 5 (textures, character animation, faster 3D models, procedural terrain, a custom engine) weren't named. Open each repo's page and read its licence before anything we sell is built on it.";
// The 20 attacks from the owner's security reel, each with what it is and the fix. Used for anything that takes input,
// signs people in or stores data.
D.SECURITY = [
  ["HTTP/2 Rapid Reset", "a flood of opened-then-cancelled streams knocks a server over (CVE-2023-44487)", "keep the web server and proxy patched; cap streams and requests per connection"],
  ["52-character username", "a long username pushes the password past bcrypt's 72-byte limit when they're hashed together (the 2024 Okta bug)", "never hash username and password together; hash the password alone and cap input lengths"],
  ["SAML bypass", "a signature-wrapping trick makes the app trust an unsigned assertion", "use a maintained SAML library, keep it patched, and use only the assertion whose signature was checked"],
  ["nOAuth email spoof", "the app identifies people by an email claim the user can change at the identity provider", "identify accounts by the provider's fixed subject id, never by email"],
  ["GraphQL aliases", "one request carries hundreds of aliased login or 2FA attempts and slips past rate limits", "limit aliases and query cost; rate-limit per operation, not per request"],
  ["2FA code replay", "a one-time code that was already used is accepted again", "store used codes and refuse them; lock out after a few misses"],
  ["ReDoS regex", "a crafted input makes a backtracking regex run for minutes", "avoid nested quantifiers, cap input length, use a linear-time regex engine or a timeout"],
  ["JWT alg confusion", "a token signed with the public key as an HMAC secret, or alg none, is accepted", "pin the expected algorithm and key type when verifying"],
  ["Request smuggling", "the proxy and the server disagree about where a request ends (Content-Length vs Transfer-Encoding)", "reject ambiguous requests; use the same HTTP parser end to end; keep proxies patched"],
  ["Cache poisoning", "an unkeyed header (like X-Forwarded-Host) is reflected into a cached page everyone then gets", "never reflect unkeyed headers; put everything that changes the response in the cache key"],
  ["Spoofed IP header", "rate limits or allowlists trust X-Forwarded-For, which anyone can set", "trust forwarded IPs only from your own proxy"],
  ["Views bypass RLS", "a Postgres view runs with its owner's rights, so row-level security (Supabase) is skipped", "create views with security_invoker = true (Postgres 15+), or revoke access to them"],
  ["Math.random tokens", "reset links, session ids or keys made with Math.random can be predicted", "use crypto.getRandomValues / crypto.randomUUID (or the server's crypto library)"],
  ["Timing attack", "comparing a secret with == leaks how many characters matched", "compare secrets with a constant-time function"],
  ["Padding oracle", "different errors for bad padding let an attacker decrypt CBC data", "use authenticated encryption (AES-GCM) and one generic error"],
  ["Prototype pollution", "merging user JSON copies a __proto__ key onto every object", "drop __proto__, constructor and prototype keys; validate input against a schema"],
  ["Template injection", "user text is rendered as a template and runs code on the server", "never put user input into template source; pass it as data"],
  ["XXE file read", "an XML upload with an external entity reads files from the server", "turn off DTDs and external entities in the XML parser"],
  ["WebSocket hijack", "another site opens a WebSocket with the visitor's cookies (no Origin check)", "check the Origin header on the handshake and use a token, not just a cookie"],
  ["Unicode usernames (Spotify, 2013)", "two different-looking names normalise to the same account, so one person could take over another's", "normalise usernames once with a stable scheme (NFKC + casefold), store that form, and check it's the same when applied twice"],
];
D.securityFile = () => `# Security checklist\n\nThe 20 attacks from the security reel the owner shared (9 Dec 2026), each with what it is and the fix. Anything the crew builds that takes input, signs people in, stores data or runs on a server goes through this list before it ships. For each item write: applies / doesn't apply / fixed, with the line.\n\n${D.SECURITY.map(([n, what, fix], i) => `${i + 1}. **${n}**: ${what}. Fix: ${fix}.`).join("\n")}\n\nThe reel gave names only; the explanations are general knowledge, so check the official advisory before quoting a CVE or a date to anyone.\n`;

/* ---------- the kits ---------- */
// builds: the starting Backlog, in order. Each one ends in real files, ties to a money line, and says how it's tested.
const KITS = {
  frontend: { serves: "Game gear and every product page",
    mission: "Build the pages buyers and the owner actually use: product demos, store pages and tools, fast, phone-friendly and tested.",
    builds: [
      "gear-pack-demo.html: a try-before-you-buy page for Frontier Starter Gear. Paste the 24 items from developer-equipment-like-ja7px-2.json in, show each icon, stats and rarity, with a rarity filter and a 'roll loot' button. It's also where new itch.io screenshots come from. test_page its main flow.",
      "products-hub.html: one phone-friendly page listing every product the crew has made (name, money line, store, price, status) from the files and the Knowledge Core. The owner publishes it.",
      "A check of every .html the crew has shipped (gear-pack-builder.html first): test_page each one, fix broken buttons and layout, and run the page items of security-checklist.md (Math.random tokens, prototype pollution, template injection).",
    ], refs: ["security"] },
  backend: { serves: "all money lines (the books and the catalogue)",
    mission: "Own the data behind the business: sales records, the product catalogue and anything that stores or checks data, written as small tested scripts.",
    builds: [
      "sales-import.js: turns itch.io, Etsy and Gumroad sales CSV exports into rows for first-sales-ledger.csv. Write sample rows from each platform's documented export columns (marked SAMPLE) and test it with run_code.",
      "catalog.json and catalog-check.js: one record per product (name, money line, files, price, store, status) built from the files, and a checker that flags a listing whose files or price don't match the catalogue. Test with run_code.",
      "security-review.md: go through security-checklist.md for everything the crew has built that takes input or stores data; for each item write applies / doesn't apply / fixed, with the file and line.",
    ], refs: ["security"] },
  mobile: { serves: "XMR Bazaar (Quiet Orange wallpapers) and Game gear",
    mission: "Make what we sell work on phones: phone-sized exports, phone-first pages and touch-friendly demos.",
    builds: [
      "quiet-orange-phone-sizes.md plus a run_code script: the exact wallpaper sizes for current iPhone and Android screens (from official spec pages, with dates) and which Quiet Orange files to export at each size.",
      "A phone check of the Frontend demo page (gear-pack-demo.html) and every product page: test_page at phone width, then list and fix touch, text-size and layout problems.",
      "pocket-shop.html: a phone-first page of every product with a buy link the owner fills in. test_page it.",
    ], refs: ["security"] },
  game_design: { serves: "Game gear",
    mission: "Design the Godot 4 asset packs we sell: what's in each pack, balance, progression and the next pack worth making.",
    builds: [
      "gear-pack-v1-1-design.md: the version 1.1 plan from Ember's review of Frontier Starter Gear (fix the 5 balance points, add items for levels 13-19, add magic weapons), with a stat table Gameplay can load.",
      "next-pack-design.md: a one-page design for the second Godot 4 pack (pick one: potions and consumables, monsters and loot tables, or spell effects built on Effekseer): who buys it, item count, price and what Gameplay and Game Art build.",
      "gear-pack-sampler.md: the 6 items for a free itch.io sampler and why each one sells the full pack.",
    ], refs: ["godot"] },
  gameplay: { serves: "Game gear",
    mission: "Write and test the game code that ships in our packs, so buyers can drop it into Godot 4 (and later Unity) and it works.",
    builds: [
      "gear_demo_scene.gd: a Godot 4 demo scene that shows the pack's items in an inventory grid and rolls loot on a button, so buyers see it working. Mark it untested until the owner runs it in Godot.",
      "gear_pack_check.js: a run_code test that loads the item JSON and checks ids, icon paths, rarity weights and stat ranges, so every future version is checked before the ZIP is built.",
      "GearInventory.cs: the same loader for Unity, to sell the pack to Unity users too (marked untested in Unity).",
    ], refs: ["godot"] },
  game_art: { serves: "Game gear",
    mission: "Make the art in our game packs and on their store pages: icons, covers and screenshots that read at a glance.",
    builds: [
      "Render the 24 icons at 32 px (run_code, from developer-equipment-like-ja7px-4.svg) and check the 9 marked CHECK in frontier-gear-art-direction-and-review.md; fix the ones that don't read.",
      "Icons for the version 1.1 items in the same style and palette, once Game Design saves gear-pack-v1-1-design.md.",
      "Two alternative itch.io covers (630x500) for Frontier Starter Gear, ready for a later test.",
    ], refs: ["godot"] },
};
D.KITS = KITS;
const GROUP_REFS = { eng: ["security"], game: ["godot"] };

// dept id, its display name, its focus line and its group -> the kit (a written one, or one built from the focus)
// mission: undefined = the starter kits written for the owner's own lines; a text (or "") = build for that mission
D.kitFor = function kitFor(dept, name, focus, group, mission) {
  if (mission !== undefined) { const f = focus || name, m = String(mission).trim().replace(/[.\s]+$/, "");
    return { dept, name, focus, serves: m ? "the company's mission" : "whatever the owner asks for", refs: (GROUP_REFS[group] || []).filter(r => r === "security"),
      mission: m ? `Own ${f} for this company, whose mission is: ${m}.` : `Own ${f} for this company. The owner hasn't set a mission yet, so work from what they ask for.`,
      builds: [`${slug(dept)}-plan.md: up to 3 things ${name} can build that move ${m ? "the mission" : "the owner's latest request"} forward now, each with the file it ends in and how it's checked. Read the Knowledge Core and the files first, so nothing is a repeat.`,
        `Build the first item on that plan for real (save the files, test what can be tested), then add the others here as Backlog lines.`] }; }
  const k = KITS[dept];
  if (k) return { ...k, dept, name, focus };
  const f = focus || "its area";
  return { dept, name, focus, serves: "whichever money line its work helps most", refs: GROUP_REFS[group] || [],
    mission: `Own ${f} for this company, and turn it into things the money lines (${D.LINES}) can use.`,
    builds: [
      `${slug(dept)}-plan.md: the 3 most useful things ${name} can build for a money line right now, each with the file it ends in and how it's checked. Read the Knowledge Core and the files first, so nothing is a repeat.`,
      `Build the first item on that plan for real (save the files, test what can be tested), then add the other two here as Backlog lines.`,
    ] };
};
const slug = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "dept";
D.fileFor = dept => slug(dept) + "-charter.md";

// the charter file. team: [{ name, title, lead }]
D.charter = function charter(kit, team, boss) {
  const refs = [];
  if ((kit.refs || []).includes("godot")) refs.push(`### Godot 4 open-source tools\n${D.GODOT_REPOS.map(([n, url, what]) => `- **${n}** (${url}): ${what}.`).join("\n")}\n\n${D.GODOT_NOTE}`);
  if ((kit.refs || []).includes("security")) refs.push(`### Security\nEverything this department builds that takes input, signs people in or stores data goes through **security-checklist.md** (20 attacks and their fixes) before it ships.`);
  return `# ${kit.name}: charter

**Mission:** ${kit.mission}
**Money line it serves:** ${kit.serves}.${kit.serves === "the company's mission" || kit.serves === "whatever the owner asks for" ? "" : ` The company's money lines: ${D.LINES}.`}
**Area:** ${kit.focus || kit.name}
**Team:** ${(team || []).map(m => `${m.name} (${m.title}${m.lead ? ", lead" : ""})`).join(", ") || "nobody yet"}${boss ? `. The lead reports to ${boss}.` : ""}

## How this department works
- The lead takes the first Backlog line still marked "- [ ]", builds it with the team, and ticks it ("- [x] ... → files") when the files are saved and tested.
- Every build ends in real files (save_file), tested where it can be (run_code for code, test_page for pages). Say plainly what couldn't be tested.
- Nothing is published, priced, bought or sent to anyone without the owner's approval.
- When the Backlog is all ticked, the lead adds the next 3 builds that would help a money line.

## Backlog
${kit.builds.map(b => `- [ ] ${b}`).join("\n")}
${refs.length ? `\n## Reference notes from the owner\n${refs.join("\n\n")}\n` : ""}`;
};

// the first unticked Backlog line of a charter, or ""
D.nextBuild = function nextBuild(text) {
  const m = String(text || "").split("## Backlog")[1]; if (!m) return "";
  const line = m.split("\n").find(l => /^\s*[-*]\s*\[\s\]\s*\S/.test(l));
  return line ? line.replace(/^\s*[-*]\s*\[\s\]\s*/, "").trim() : "";
};

// a member's role when the owner hasn't written one
D.roleFor = function roleFor(base, kit, lead, bossName, file) {
  return `${String(base || "").trim()} You work in ${kit.name}${lead ? " as its lead" : ""}${bossName ? `, reporting to ${bossName}` : ""}. ${kit.name}'s mission: ${kit.mission} Your department's charter is ${file}: its Backlog, team and the owner's reference notes. Read it before you start, build the next unticked item, and tick it off when the files are saved and tested.`;
};

// a department lead's standing order once its kit exists
D.order = function order(kit, file, next) {
  return `Work ${kit.name}'s build backlog. 1) read_file ${file} (your charter: mission, team, the owner's reference notes and the Backlog). 2) Take the FIRST Backlog line still marked "- [ ]" that isn't already queued or done (team_status shows the queue)${next ? `. Right now that's: "${clip(next, 320)}"` : ""}. 3) Build it for real: save the actual files with save_file, test code with run_code and pages with test_page, and say plainly what you couldn't test. Brief your team with delegate_task for the parts they do best. 4) Tick it in the charter with edit_file: change its "- [ ]" to "- [x]" and add " → " and the file names. 5) Decide any question waiting from your team with record_decision. If every line is ticked, add the next 3 builds that would help a money line to the Backlog, start the first, and say so. Finish with report_to_owner.`;
};

/* ---------- Relay: the next-step writer ---------- */
D.RELAY_SKIP = /^(qa|qa-fix|studio|webstudio|wander|curiosity|relay|closer|autopilot|chain|foreman|lead:answer|owner:answer|library)/;
D.RELAY_BATCH = 6;
D.RELAY_WAIT = 15 * 60e3;   // one finished job waits at most this long for others to join its batch
// finished jobs since the cursor whose report names a next step -> oldest first
D.relayPending = function relayPending(tasks, relayId, cursor) {
  const seen = new Set();
  return (tasks || []).filter(t => t && !seen.has(t.id) && seen.add(t.id) && t.status === "done" && t.agentId !== relayId && (t.finishedAt || 0) > (cursor || 0)
      && !D.RELAY_SKIP.test(String(t.source || "")) && /(^|\n)\s*\**next\**:/i.test(String(t.result || "")))
    .sort((a, b) => (a.finishedAt || 0) - (b.finishedAt || 0));
};
D.relayDue = function relayDue(pending, now) {
  if (!pending.length) return false;
  return pending.length >= 3 || now - (pending[0].finishedAt || 0) >= D.RELAY_WAIT;
};
const nextOf = r => { const s = String(r || ""), i = s.search(/(^|\n)\s*\**next\**:/i); return i < 0 ? "" : s.slice(i).replace(/^\s*\**next\**:\**\s*/i, "").trim(); };
D.nextOf = nextOf;
// the job Relay gets: its standing order, then the finished work, one block per job
D.relayPrompt = function relayPrompt(order, jobs, deptName) {
  const dn = deptName || (() => "");
  return `${order}

FINISHED WORK WAITING FOR ITS NEXT STEP (${jobs.length}, oldest first):
${jobs.map((t, i) => `${i + 1}. ${t.agent}${dn(t) ? ` (${dn(t)})` : ""}, job: "${clip(String(t.prompt || "").replace(/^\[[^\]]*\]\n/, ""), 160)}"
   What they did: ${clip(String(t.result || "").split(/\n\s*\n/)[0], 320)}
   Their next step: ${clip(nextOf(t.result), 420)}`).join("\n")}`;
};
D.RELAY_ORDER = `You're Relay, the crew's next-step writer. You go through everyone's finished work and write the prompt for the next step in the process, then hand it to the agent who should do it. You never do the work yourself.
Each run:
1) team_status: see what's already queued or running, so you never hand out a duplicate.
2) For each job under FINISHED WORK below, read its "next step". If it needs files, read_file the newest ones it names so your prompt is exact.
3) Owner-only steps (publishing, prices, money, accounts, contacting people, legal, uploading to a store) never go to an agent: list each once under "Waiting on the owner" in next-steps.md.
4) For every other next step that isn't already queued or done, write the prompt as a full brief and give it to the best agent with delegate_task (the department whose charter covers it; a check goes to a tester, not the maker):
   GOAL: one sentence, and the money line it serves.
   INPUTS: the exact file names to read.
   DELIVERABLE: the file name and what must be in it.
   DONE WHEN: a check anyone can run (a test that passes, a field that's filled, a page that loads).
   RULES: what not to do (no publishing, no invented facts, don't redo saved work).
   Judge each step by what the last one actually produced: if the work it builds on isn't saved yet, the next step is to finish that, not to start something new.
5) save_file next-steps.md: each finished job, the prompt you wrote and who got it, plus "Waiting on the owner". At most ${D.RELAY_BATCH} hand-offs a run.
Finish with report_to_owner: who got which next step, in one line each.`;

/* ---------- glue ---------- */
D.state = { kits: {}, next: {}, nextAt: {}, busy: false, relayCursor: null };
const nameOf = d => { try { return (DEPTS[d] || [d])[0]; } catch { return d; } };
const groupOf = d => { try { return DEPT_CAT[d] || ""; } catch { return ""; } };
const focusOf = d => { try { return DEPT_FOCUS[d] || ""; } catch { return ""; } };
const dOf = a => { try { return deptOf(a); } catch { return a.department || "command"; } };
const leadOf = a => { try { return isLead(a); } catch { return false; } };
const titleOf = a => { try { return (LISTINGS[a.listing] || {}).name || a.listing; } catch { return a.listing || ""; } };
const kitDepts = st => [...new Set((st.agents || []).filter(a => !a.retired && !a.support && a.tier !== "apex" && !a.rank).map(dOf))]
  .filter(d => d && d !== "command" && groupOf(d) !== "core");

// What the company is for, in the owner's words. A station that already runs on the starter kits and has no mission keeps them.
const missionOf = () => { let m = ""; try { m = String(S.ops?.mission || "").trim(); } catch {} return m || (Object.values(D.state.kits).some(k => k.status === "ready" && k.mission === undefined) ? undefined : ""); };
const kitNow = d => D.kitFor(d, nameOf(d), focusOf(d), groupOf(d), missionOf());

// the standing order the page uses for a department lead ("" = the page's own check-in)
D.orderFor = function orderFor(a) {
  if (!a || a.support || a.tier === "apex" || !leadOf(a)) return "";
  const d = dOf(a), k = D.state.kits[d]; if (!k) return "";
  return D.order(kitNow(d), k.file, D.state.next[d] || "");
};

async function readText(name) {
  try { const e = await indexEntry(name); if (!e) return null; const f = await fileBody({ id: e.fileId, createdAt: e.createdAt, name: e.name }); return f ? String(f.content || "") : null; } catch { return null; }
}

async function seed(st, db, d, anew) {   // anew: the owner's mission changed, so the charter is written again (older versions stay in the file's history)
  const ref = db.doc("deptkits/" + slug(d)), snap = await ref.get().catch(() => null);
  if (snap && snap.exists && !anew) { D.state.kits[d] = snap.data(); return false; }
  const mission = missionOf(), kit = kitNow(d), file = D.fileFor(d);
  await ref.set({ dept: d, file, status: "seeding", at: Date.now() });   // claim it first, so a second tab doesn't seed twice
  const members = (st.agents || []).filter(a => !a.retired && !a.support && dOf(a) === d);
  const lead = members.find(leadOf) || members[0], boss = lead && lead.boss;
  if (anew || !(await readText(file))) await addFile({ name: file, content: D.charter(kit, members.map(a => ({ name: a.name, title: titleOf(a), lead: a === lead })), boss), agent: "Carcass", createdAt: Date.now() });
  if ((kit.refs || []).includes("security") && !(await readText("security-checklist.md"))) await addFile({ name: "security-checklist.md", content: D.securityFile(), agent: "Carcass", createdAt: Date.now() });
  const kb = [{ q: `What is the ${kit.name} department for, and what is it building?`, a: `${kit.mission} It serves ${kit.serves}. Its charter, team and build Backlog are in ${file}; the lead builds the first unticked Backlog line and ticks it off.`, tags: [d, "department", "charter"] }];
  if ((kit.refs || []).includes("godot")) kb.push({ q: "Which open-source tools can our Godot 4 game packs build on?", a: D.GODOT_REPOS.map(([n, url, what]) => `${n} (${url}): ${what}`).join("; ") + ". " + D.GODOT_NOTE, tags: ["godot", "game", "repos"], source: "owner's reel, 9 Dec 2026" });
  if ((kit.refs || []).includes("security")) kb.push({ q: "How do we check that something we build is secure?", a: "Go through security-checklist.md (20 attacks from the owner's security reel, each with its fix) for anything that takes input, signs people in, stores data or runs on a server, and write applies / doesn't apply / fixed with the line.", tags: ["security", "checklist"], source: "owner's reel, 9 Dec 2026" });
  for (const e of kb) { try { await kbAdd({ kind: "fact", by: "Carcass", dept: d, source: e.source || file, ...e }); } catch {} }
  const named = [];
  for (const a of members) {
    const c = a.custom || {}; if (String(c.role || "").trim() && !(anew && /Your department's charter is /.test(c.role))) continue;   // a role the owner wrote stays
    const base = (() => { try { return (LISTINGS[a.listing] || {}).role || ""; } catch { return ""; } })();
    const custom = { ...c, role: D.roleFor(base, kit, a === lead, a.boss, file), updatedAt: Date.now() };
    try { await db.doc("agents/" + a.id).update({ custom }); a.custom = custom; named.push(a.name); } catch {}
  }
  const rec = { dept: d, file, status: "ready", at: Date.now(), roles: named, builds: kit.builds.length, started: false, ...(mission === undefined ? {} : { mission }) };
  await ref.set(rec); D.state.kits[d] = rec;
  try { await post("Carcass", `${kit.name} has its starter kit: ${file} (mission, team, ${kit.builds.length} builds to start on${(kit.refs || []).length ? ", the owner's reference notes" : ""}) and Knowledge Core entries.${named.length ? ` Roles filled in for ${named.join(", ")}.` : ""} ${lead ? lead.name + " starts on the first build when the crew has time to spare." : ""}`, "general"); } catch {}
  return true;
}
// A department starts its backlog on its own only with time to spare, one at a time, and never before it knows what the company is for.
async function startOne(st, db, now) {
  if (!CX.first?.spare(st.tasks, now) || missionOf() === "" || (st.tasks || []).some(t => t.source === "deptkit" && t.status === "queued")) return;
  const d = kitDepts(st).find(x => D.state.kits[x]?.status === "ready" && D.state.kits[x].started === false); if (!d) return;
  const m = (st.agents || []).filter(a => !a.retired && !a.support && dOf(a) === d), lead = m.find(leadOf) || m[0];
  if (lead && !unavailable(lead)) await addTask(lead, orderOf(lead), "deptkit", 0);
  D.state.kits[d] = { ...D.state.kits[d], started: true }; await db.doc("deptkits/" + slug(d)).update({ started: true }).catch(() => {});
}

async function relayTick(st, db, now) {
  let relay = null; try { relay = supportAgent("relay"); } catch {}
  if (!relay || unavailable(relay)) return;
  if ((st.tasks || []).some(t => t.agentId === relay.id && (t.status === "queued" || t.status === "running"))) return;
  if (D.state.relayCursor == null) {
    try { const s = await db.doc("settings/relay").get(); D.state.relayCursor = s.exists ? (s.data().cursor || 0) : now - 2 * 3600e3; } catch { D.state.relayCursor = now - 2 * 3600e3; }
  }
  const pending = D.relayPending(st.tasks, relay.id, D.state.relayCursor);
  if (!D.relayDue(pending, now)) return;
  const jobs = pending.slice(0, D.RELAY_BATCH);
  await addTask(relay, D.relayPrompt(D.RELAY_ORDER, jobs, t => { const a = (st.agents || []).find(x => x.id === t.agentId); return a ? nameOf(dOf(a)) : ""; }), "relay", 0, jobs.find(t => CX.first?.mine(t, st.tasks)) || jobs[0]);
  D.state.relayCursor = jobs[jobs.length - 1].finishedAt || now;
  await db.doc("settings/relay").set({ cursor: D.state.relayCursor, at: now }).catch(() => {});
}

D.tick = async function tick() {
  const { S: st, db } = G(); if (!st || !db || !st.loaded || !st.canWrite || D.state.busy) return;
  D.state.busy = true;
  try {
    const now = Date.now();
    for (const d of kitDepts(st)) {
      const m = missionOf(), k = D.state.kits[d];
      if (k?.status === "ready" && m && k.mission !== m) { await seed(st, db, d, true); D.state.nextAt[d] = 0; }
      if (D.state.kits[d]?.status === "ready") {   // refresh the next Backlog line every 10 minutes
        if (now - (D.state.nextAt[d] || 0) > 10 * 60e3) { D.state.nextAt[d] = now; const t = await readText(D.state.kits[d].file); if (t != null) D.state.next[d] = D.nextBuild(t); }
        continue;
      }
      await seed(st, db, d);
    }
    await relayTick(st, db, now);
    await startOne(st, db, now);
  } catch (e) { console.warn("depts", e); }
  finally { D.state.busy = false; }
};

D.init = function init() {
  if (D._on) return; D._on = true;
  setTimeout(() => D.tick(), 25000); setInterval(() => D.tick(), 60e3);
};
if (typeof document !== "undefined" && document.addEventListener) {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => D.init(), { once: true }); else D.init();
}
