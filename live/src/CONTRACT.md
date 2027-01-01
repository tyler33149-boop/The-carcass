# CX modules: the contract

The live page (`live/carcass-live.html`) is one file. Its visual modules live here in `live/src/` and are inlined
into the page by `python3 tools/build_live.py` (slots `<style id="cx-css">` and `<script id="cx-js">`, filled in
file-name order). Each `.js` file is wrapped in its own `(function () { ... })();` and runs BEFORE the page's main
script, so:

- Export only through `window.CX`: start every module with `const CX = window.CX = window.CX || {};`.
- Do nothing at load time except define functions. THREE and the page's globals (`ZONES`, `SYSTEMS`, `FOUNTAIN`,
  `DEPTS`, `OUTER`, `SKIN`, `hashOf`, `isLead`, `campHuts()`, `cityObstacles()`, `S`) exist by the time your
  functions are called.
- No `</script` and no `<!--` anywhere in a `.js` file; no `</style` in a `.css` file. No external URLs, images or
  fonts: everything is procedural (canvas textures, geometry). three.js is r128 (global `THREE`, no ES modules, no
  addons except OrbitControls).
- Tolerate missing sibling modules: `CX.tex?.get?.(...)` with a plain-colour fallback, never a crash.
- Performance: the city must stay smooth on a phone. Share geometries and materials, use `THREE.InstancedMesh` for
  repeated things (trees, windows, lamps, skyline towers), keep textures at 512 px or less, and keep the total of new
  draw calls under about 400.

World facts: 1 unit = 1 metre, y is up. The walled camp spans x in [-92, 92] and z in [-86, 86], with a gate in the
middle of each side (gap +-7). Main streets: north-south along x = 0 (9 m wide) and east-west along z = 4 (9 m wide);
ring roads 7 m wide at x = +-86 and z = +-80. The fountain plaza is at `FOUNTAIN {x, z, r}`. Department zones sit at
`ZONES[id] = [x, z]` (13 x 10 m carpets with desks); `OUTER` (a Set) holds the 59 outer district ids, placed out to
about r 250. Camera: fov 42-55, far plane 900, starts at (0, 120, 170) looking at the origin, orbit distance 5-420.

## CX.tex: textures (10-tex-ground.js, 11-tex-facade.js)
`CX.tex.get(name, opts?) -> THREE.Texture`, cached, RepeatWrapping both ways, `encoding = THREE.sRGBEncoding`,
`anisotropy = 4`, and `texture.userData.tile = [metresX, metresY]` (the real size one repeat covers).
- Ground (10): "grass", "asphalt", "paving" (plaza stone slabs), "sidewalk", "stone" (wall blocks), "stoneLight",
  "stoneDark", "gravel", "dirt", "concrete", "bark", "leaves".
- Facades (11): "facadeOffice", "facadeResidential", "facadeGlass" (a curtain wall with mullions), "roof".
  `opts = { lit: true }` returns a matching night map whose windows glow (for use as an emissiveMap). A facade tile is
  one floor (3.2 m) tall and one bay wide, or a whole number of each, so `repeat = [width / tile[0], height / tile[1]]`
  lines windows up with floors.
- `CX.tex.repeat(tex, w, h) -> THREE.Texture`: a clone (sharing the image) with repeat set from `userData.tile`.
  Put this helper in 10-tex-ground.js.

## CX.mat, CX.realize, CX.label: materials (21-render-materials.js)
- `CX.mat(key, w?, d?) -> THREE.MeshStandardMaterial | null`, cached per key and size. The page asks for "grass",
  "plaza", "asphalt", "lane" (road paint), "stone", "stoneLight", "stoneDark". Also provide "concrete", "metal",
  "glass", "roof", "sidewalk", "wood", "foliage", "bark". With w and d, texture repeat = size / tile. Mark every
  material you make `userData.cx = true`.
- `CX.realize(root, renderer)` walks the scene and converts anything not yet converted (`material.userData.cx !==
  true`): Lambert/Phong become MeshStandardMaterial (keep colour, map, transparent, opacity, side, depthWrite,
  vertexColors; shininess maps to roughness; transparent tinted glass gets roughness 0.08, metalness 0.4); colours
  go sRGB to linear once; canvas maps get sRGBEncoding; Basic and Sprite materials with canvas maps (signs, screens)
  and bright Basic materials (bulbs, flames) get `toneMapped = false`. Shared materials stay shared (map old uuid to
  new). Shadows: `castShadow` for opaque meshes with a bounding radius over 0.3 within 170 m of the origin,
  `receiveShadow` for opaque meshes; none for Points, Lines and Sprites. Cheap enough to run every 1.5 s.
- `CX.label(text, sub, colour, size) -> THREE.Sprite` replaces the page's sign maker with the same return type and
  scale convention (sizeAttenuation false, `h = 0.05 * size`, `scale.set(h * W / H, h, 1)` from the canvas W x H,
  depthTest false, renderOrder 10). Make it read like real wayfinding signage, not a game label: smaller, crisp, with
  a slim colour tick.

## CX.render: atmosphere (20-render-atmosphere.js)
- `CX.render.setup(HQ)`. HQ has `.renderer .scene .camera .controls .el .lights {hemi, sun, fill}`. Switch to sRGB
  output with ACESFilmic tone mapping and PCFSoft shadows; a realistic warm sun at a low afternoon angle with a
  shadow camera covering +-140 m (2048 map on desktop, 1024 on phones); hemisphere sky and ground light; a gradient
  sky dome with a sun glow (fog false, depthWrite false, following the camera); fog matched to the horizon; keep
  `scene.background` a THREE.Color (the page checks `isColor`). Then call `CX.realize(scene, renderer)`.
- `CX.render.tick(HQ, t, dt)`, every frame before rendering: keep the dome on the camera, call
  `CX.backdrop?.tick?.(HQ, t, dt)`, run `CX.realize` every 1.5 s for objects added later, and warm the sky toward
  sunset pinks while `performance.now() < HQ.partyUntil` (the sales party).

## CX.people: people (30-people-body.js, 31-people-motion.js)
- `CX.people.build(agent, hex, { scale }) -> { av, j, torso, hands, head }` (30). `av` is a THREE.Group with its
  origin at the FEET, facing +z, standing about 1.75 m x scale. Joints are THREE.Group pivots, all in `j`:
  `j.hips` (y 0.92), `j.torso` (child of hips), `j.neck`, `j.head`, `j.hipL / j.hipR` (x +-0.1, y 0.92, legs hang
  along -y), `j.kneeL / j.kneeR` (0.45 below the hip), `j.shL / j.shR` (x +-0.2, y 1.45), `j.elL / j.elR` (0.29 below
  the shoulder). Rotating a hip by -PI/2 about x points that leg forward (+z); a knee at +PI/2 then hangs the shin
  straight down. Clothes: a top in a muted version of the department colour `hex`, varied trousers and shoes, skin
  from the page's `SKIN` palette by `hashOf(agent.name)`, a few hair styles. Leads and the CEO (`isLead(agent)`,
  `agent.tier === "apex"`) wear a jacket or blazer, never a halo. `hands` = [left, right] meshes. Meshes cast
  shadows. Share geometries and materials across agents (only colour variants are new materials), at most about 40
  meshes per person.
- `CX.people.pose(o, t, dt, st)` (31), with `st = { working, waiting, moving, selected }`. `o` has `av, j, home`
  (av's seated position in desk-local space), `grp` (the desk group; `grp.position.y` is the floor height), `sit`
  (0..1, starts at 1), `seed` and `trip`. Seated at the desk when `!st.moving && !o.trip`: hips on the chair seat
  (`av.position.y = -0.4` in desk-local space), thighs forward, shins down, forearms on the desk, typing while
  `working`, small idle shifts and head turns otherwise. Walking while `moving`: a proper gait (opposite arm and leg
  swing, knee bend, slight bob) with the feet on the ground, which in desk-local space is `-grp.position.y` once
  more than about 2.5 m from home (on the carpet near home it is 0); blend between the two. Standing (weight shifts,
  looking around) when `o.trip` exists but the agent is not moving. Blend sitting and standing smoothly through
  `o.sit` (about 0.4 s). Raise a hand while `waiting` (the agent has a question for the owner). The page moves
  `av.position.x/z` and `av.rotation.y` itself; pose owns `av.position.y` and the joints.

## CX.camp: the camp (40-camp.js)
- `CX.camp.hut(HQ, x, z, i)` replaces a barracks hut: footprint 12 x 3.4 m centred on (x, z), long side along x.
  Build a real-looking 2-4 storey building (vary it by i): facade texture, a flat roof with a parapet and rooftop
  units, an entrance. There are about 70, so share everything (InstancedMesh or shared geometry and materials).
- `CX.camp.streetscape(HQ, { X, Z, G })`: sidewalks with kerbs along the main streets; real street lights (pole,
  arm, luminaire) where the old lamps were (x = +-6 every 14 m along z from -Z+10; and z in {-2, 10} every 14 m along
  x from -X+12); instanced street trees; benches; a few parked cars along the ring roads. Keep clear of the driving
  lanes, the department zones (ZONES, 13 x 10 m plus 2 m), the fountain plaza, the SYSTEMS landmarks and the huts
  (use the page's `cityObstacles()` when it exists).

## CX.towers: department buildings (41-towers.js)
- `CX.towers.dept(HQ, id, w, d, h)` replaces `building()` for the 5 core departments (command 16 x 14 x 14, the
  others 18 x 15 x 7) at ZONES[id]. Register `HQ.towers[id] = { grp, sign, base: h, level: 1, x, z, hex, name,
  onHeight }` exactly like the original: `grp` is built at UNIT height (y 0..1); the page sets `grp.scale.y = height`
  as the team levels up (+3.2 m a level), then calls `onHeight(height)`. `sign = HQ.label(name, sub, hex, 1.3)` at
  (x, h + 1.4, z), added to the scene; name "HEADQUARTERS" (sub "Atlas · command tower") for command, else
  `DEPTS[id][0].toUpperCase()` (sub "level 1"). `hex = DEPTS[id][1]`. Desks and people are inside, so keep the
  walls clear glass with mullions (a curtain wall) and no opaque roof: the default camera, high and looking down,
  must still see the team. Floor slab edges every 3.2 m (rebuilt in onHeight), a plinth (w+1 x 0.25 x d+1) and an
  entrance canopy on the street side (the front is at +d/2 when z < 4, else -d/2).
- `CX.towers.district(HQ, id, x, z)` replaces `buildDistrict()` for the 59 outer districts: plot 16 x 14, building
  13 x 10. Register `HQ.towers[id] = { grp, sign, base: 4, level: 1, x, z, hex, name: label, size: 1.05,
  sub: "not open yet", open: false, onHeight }` with `sign = HQ.label(label, "not open yet", hex, 1.05)` at
  (x, 5.4, z) and label = `DEPTS[id][0].toUpperCase()`. Same unit-height and scale.y convention. Staff may sit
  inside, so glass walls. While `HQ.towers[id].open` is false it can read as a site under construction. There are
  59: share all geometry and materials and keep each to a handful of meshes.

## CX.backdrop: beyond the walls (50-backdrop-skyline.js, 51-backdrop-terrain.js)
- `CX.backdrop.skyline(HQ)` (50): a distant city skyline ring (r about 330-480): instanced towers of varied
  footprint and height (25-170 m) with facade textures and a few landmark spires, hazy in the fog.
- `CX.backdrop.terrain(HQ)` (51): rolling hills and mountain ridges far out (r 550-850, inside the far plane of
  900); a forest belt on open ground outside the walls where nothing else stands; soft clouds high up.
- `CX.backdrop.build(HQ)` (51) calls both; `CX.backdrop.tick(HQ, t, dt)` (51) drifts the clouds.

## CX.menu and the skin: the app chrome (60-ui-menu.js, 60-ui-menu.css, 61-ui-skin.css)
- The page keeps its original tab buttons (`#nav button[data-tab]`, inside `aside.deck`) and its tab logic. The new
  menu drives them by calling `.click()` on those buttons, and mirrors their `aria-selected` and their badges
  (#inBadge, #moneyBadge, #apBadge, #fileBadge).
- Groups (v61; "more" = behind the group's More button): Home [today] · Crew [station "Agents", live "Live"; more: command
  "Command center", armory "Tools"] · Work [approvals "Approvals", jobs "Jobs", inbox "Inbox", files "Downloads"; more: board
  "Board"] · Money [money "Money", insights "Insights"; more: economy "Economy", golive "Go live"] · World [city "City"; more:
  discover "Discoveries", frontier "Frontier"]. World is set apart (`.cx-world`). The Home badge is #todayBadge, kept by
  87-today.js. `tools/qa/shoot.js` has the same map: change both.

## CX.today: Today (87-today.js, 87-today.css, 87-ask.js, 87-ask.css)
- The first screen: what waits for the owner, the money lines, the last 24 hours, what is connected and the agent log. It never
  writes to the database.
- 87-ask.js adds the request box and the crew card. Both are drawn once (`T.askTop`) and painted on their own (`T.askPaint`), so a
  refresh never touches what the owner is typing. `T.say(state)` draws what CX.brief answers, `T.crewCard(board)` the crew at work,
  `T.title(task)` a job's name and `T.checked(task)` the check's badge. Outside text is always escaped.

## CX.steady: runs that survive (94-steady.js)
Task fields: `beatAt`, `trail` (last 20 steps), `partial` (end of the text), `resumeN`, `retries`. `runTask` calls `begin`,
`step`, `text`, `beat`, `end`; the prompt gets `resumeNote(task)`; `t.prompt` itself never changes. `staleWhy(task, hours)`
decides when a waiting job is too old. `sweep()` runs at start and every minute and never takes a job a cloud shift holds.

## CX.first: the owner's work goes first (98-first.js)
`addTask(agent, prompt, source, depth, from)` marks each job `forOwner`: true when it traces back to something the owner asked
for (`from` = the job it comes from; pass it whenever you know it). `next(tasks, how)` picks the next job: the owner's answers,
then their work, then the crew's own ideas, which wait while any owner work runs or is ready. Before queueing an idea of the
app's own, call `spare(tasks, now)`, and `fits(kind, mission)` if it only suits some companies. `unsaved` and `waitNote` know
which files a job was told to save.

## CX.week: the first week (99-week.js, v63)
Setup conversation, one seven-day plan, one yes, then a day at a time. Pure: `ask`, `parse`, `nextQ`, `planAsk`, `parsePlan`, `day`, `due`, `job`, `dayState`,
`summary`, `jobText`, `parts`, `noteFor`, `facts`, `reviewAsk`, `parseReview`, `view`. `state` is the conversation (kept in localStorage `carcass.week`);
`doc` is the running week, shared through `settings/week` (`status` on, review or ended; `startedAt`, `ahead`, `paused`, `released`, `parts`, `talk`, `plan`, `review`).
`start()` is the only place a plan becomes work. `tick()` (every 20 s) puts the next day in line when its date has come and the day before is finished, with fixed task ids
so two devices can't do it twice, starts the runner for the owner's work (at most `CAP` runs a day) and writes the review after day 7. Jobs have source `owner:week` and a brief,
so CX.brief checks them. `note()` puts the owner's limits in every job's prompt; it never approves anything. Home draws it in `#tdWeek` through `paint(waits)`.

## v63 rules elsewhere
- `CX.first`: `chain` and `lead:` jobs take the mark of the job the question was asked in (pass it as `from` to addTask). `holding(tasks, running, now)` also counts a job left running by a page that just closed. `building(tasks, idx)` is true while a page, game or program the owner asked for isn't saved.
- `CX.steady.draftNote(t, owed)`: long builds save a rough version first. A cut after new saved work starts the count again (`saves`, `cutSaves`, `cuts`; at most `MAX_ALL`).
- `CX.brief.unclear(q, answer)`: one follow-up question when an owner's answer could mean two things; the page keeps it in `question.more`.
- `CX.myc.roundsFor(files)`: documents get one quality check, pages and code three. No document checks start while `CX.first.building()`.
- `flow()`: a lane that ends frees its place, so a spare lane takes over.

## CX.brief: listening to the owner (95-brief.js)
A conversation: `submit(text)` -> one question at a time (at most `MAXQ`), `submit(text, { q, a })` answers it, `{ fix: true }`
corrects what was played back; a big request then waits at `phase: "confirm"` until `confirm(drop)`. Only confirm sets the
mission or takes replaced jobs out of line. `open({ text, question, choices, usual, wait })` starts with a question of the page's
own (starters, recipes, playbooks): never queue a stock first job for the owner. `handed()` checks work passed to a teammate.
`submit` -> brief -> job; `state` = { phase: idle | thinking | ask | confirm, talk, question, draft, sent, error }. Task fields: `ask` (the
owner's words), `brief` { goal, steps, done }, `check` { state: ok | short | fixing | team | unchecked, met, missing }, `fixOf`,
`fixN`. `after()` runs when a job ends: one check, at most one fix round. It never touches approvals.

## CX.lean: focused instructions (96-lean.js)
`focused(task)` is false for free time and city jobs, which keep the full RULES. `rules(ctx)`, `skills(rows, prompt, canOpen)`,
`tools(rows, task, dept)`. The approval, honesty and secrets rules are sent whatever tools a run has (tests pin this).

## CX.crew: many agents on one big request (97-crew.js, 97-gamecraft.js)
- `CX.crew.start(words, brief, extra)` runs after the owner's "Yes, start" on a big brief. One plan makes 3 to 9 parts, each with its
  own agent and file, plus one joining job. Jobs carry `crew: { id, kind: "part" | "join", n, title, file, final, goal, of }`.
- The runner (`flow` in the page) has 12 lines. A line that stopped starts again with the next `flow()`. Crew jobs use no allowance,
  because the owner said yes to them. `ready()` holds the joining job while `CX.crew.waiting()` is true.
- `join_parts` (only on the joining job) puts the .js and .css files inside the page, opens it and says what is broken. The check in
  CX.brief opens the finished page too: a page that is broken, or has a part nobody made (`unmade`), is never called ready.
  Up to three fix rounds, then the owner sees what still isn't right.
- A failed part goes to another agent once (`after`). Work whose agent can't take it moves (`sweep`, every 12 s).
- "Too many requests at once" puts that one job back for 15 to 40 s and runs fewer side by side. A used-up plan still pauses.
- Nothing here approves, spends, posts or publishes.

## CX.jobs: the Jobs list (97-jobs.js, 97-jobs.css)
`open(id)` jumps to a job. Writes only "Try again" (`retry`) and "Take out of line".

- `CX.menu.init()` runs itself on DOMContentLoaded (or at once if the DOM is ready).
- The default look is the desk preset "metro": `body.panel-slate.font-metro` and `:root[data-desk-vibe="metro"]`
  (graphite #0b0d10, amber #f0a14a, Sora headings, Inter body). Under metro the skin switches off the v29 Station
  effects (the `.shell::before` starfield, the `.hq-stage::after` scanlines, pixel and terminal fonts).

## CX.features: owner features (70-features.js, 70-features.css)
The briefing ("while you were away"), playbooks (the `playbooks` collection), schedules (the `schedules` collection), the
search palette (Ctrl/Cmd+K, "/", or the magnifier added before `#bellBtn`), follow cam (rides on `CX.render.tick`),
backup and restore (secret-looking fields removed), and the welcome tour. Day and night live in 20-render-atmosphere.js:
`CX.render.setSky("live" | "day" | "night")`, `CX.render.sky()`; "live" follows the viewer's clock.

## CX.life: life beyond work (75-life.js, 75-life.css)
`CX.life.where(agent)` (a sense of place added to every prompt), free time (curious breaks and Library study, at most 4 a
day from the owner's page; `CX.life.freeTime(force)`), `CX.life.statue(p, g, put, w, d, h)` (statue figures: cat, bird,
dog, person, abstract, obelisk), the gallery wall of the newest SVG drawings near the fountain, and the org chart.
Search actions come in through `CX.features.extraActions`.

## CX.econ: the economy, made visible (80-economy.js, 80-economy.css)
The Economy tab (`section#economy`, in the Money group): credits in circulation, earned / spent / traded today, an hourly
chart, where credits go, net worth, department output, the exchange ticker and a live feed of the `market` collection
(every payment the page logs). In the city: a gold coin flies for each new payment (the Treasury stands in for the
company) with a "+N CR" / "-N CR" pop, and an exchange board stands by the Stock Exchange. Credits are points, not money.

## CX.cityMode: how much city a device carries (05-device.js)
`CX.cityMode()` is "full", "lite" (the default on phones and tablets: half-size textures and signs, two-mesh people beyond
45 m, no people shadows, pixel ratio at most 1.25) or "off" (the page's 2D view). `CX.lite` is true in lite mode.
Search > "City detail" switches it per device.

## 85-command (v38): Command center
`CX.cmd.render(force)` draws the Command tab (`#command`, nav `data-tab="command"`, menu group "Command"). Reads S.agents, S.tasks,
S.approvals, S.reports (owner questions via qOpen/forOwner), S.orders, S.sales, S.files and ORG; the only write is Retry, which calls
the page's addTask with a copy of a failed job. Sections: pulse, Needs you, Money (real dollars vs crew points, pipeline from
sales-pipeline.md), Job board, Teams by division, Failures by cause, Agents this week, Activity log with filters.

## 76-explore (v39): wandering, explorer gear, more builds, Discoveries
Adds 9 gear items to STORE (points only; window.buyItem is wrapped so gear is kept in the agent's perks), 8 BUILD_KINDS
(observatory, museum, park, cafe, studio, greenhouse, amphitheater, lighthouse), and "wander" breaks (source "wander", default
6 a day, localStorage carcass.wander) whose prompt is shaped by the gear the agent owns. `CX.explore.render()` draws the
Discoveries tab (`#discover`, menu City > Discoveries): feed, gallery (SVGs drawn as `<img>` data URLs, so scripts never run),
curious minds, bought and built, gear catalogue, build catalogue. `CX.explore.wander(force)` sends one agent out.

## 32-screens (v40): workstation screens and first-person view
Replaces HQ.drawScreen (after DOMContentLoaded, since the page's script loads after the modules): a 1024x600 desktop (768x450 in lite)
with an app dock from the agent's abilities, the app for its current tool (HQ.visit is wrapped to record it) and a steps/queue panel.
The agent-facing monitor shows the same texture. HQ.select(id, true) moves the camera to the agent's eyes (time-based 0.8 s), hides
their body, lets labels hide behind the monitor and lowers controls.minDistance; CX.screens.exitPov() restores all of it.

## 42-architecture (v40): styles on the towers and civic buildings
Five styles (deco, gothic, modern, beaux, classical) with full facades; pieces merged per material (a few draw calls per building).
Department towers use STYLE_OF, districts a stable hash, civic buildings SYS_STYLE. Rebuilt when position, height or lite mode change.

## 77-art (v41): Art Studio, supplies, painting engine, Etsy trends
`CX.art.paint(recipe, w, h, signer)` paints a ".paint.json" recipe (background, bands, sun/moon, buildings, trees, shapes,
ellipses, flowers/grass/stars/rain/snow, strokes, cats/birds/people) in oil, watercolor, gouache or impasto, seeded so it repaints
identically. Adds SYSTEMS.studio (placed clear of buildings), SYS_SIZE.studio, TOOL_SYSTEM.paint; draws the studio with 4 easels
showing the newest paintings. Supplies join STORE (window.buyItem wrapped again). Studio sessions (source "studio", 4 a day) and a
weekly Etsy trend scout (source "trends", saves etsy-trends.md and Library facts). Recipes may carry "etsy" {niche, listingTitle,
keywords, price}; `CX.art.download(fileId)` saves a 3000x2250 PNG print for the owner to list. Agents never list or post.

## 45-world (v42): rebuilt worlds
`CX.world` lays the city out as one of four worlds: "classic" (the walled camp, unchanged), "garden" (Garden Campus: no walls,
a canal ring, a round plaza, curving tree-lined walks, districts on a parkway loop), "ring" (Ring City: a plaza, ring boulevards
and eight avenues) or "isles" (Sky Isles: islands on a lake joined by glowing bridges). The world comes from `?world=<id>`, then
localStorage `carcass.world` (Search > "World layout" cycles it), then `window.CX_WORLD_DEFAULT` (`tools/build_live.py --world <id>`
writes it into a preview build), else classic. The page calls `layout({ ZONES, SYSTEMS, OUTER })` before DEFAULT_ZONES,
`huts()` in campHuts, `obstacles()` in cityObstacles (streets, water, plazas), `freeLots()`/`plots()` in freePlots, `survey()`
in the city survey, `build(HQ)` in buildOffice (instead of walls, gates, ditch and streets; streetscape gets `noStreets`),
`place(p)` on every cityplan entry and `route(fx, fz, tx, tz)` through `HQ.tripTo`, so walkers follow the path network.
Build lots: every world has 15+ lots for the crew's builds and the rank unlocks; a crew build saved anywhere else is shown on
the next free lot (the plan keeps its saved spot). Crew roads are kept in the plan but not drawn on a rebuilt world.
Checks: `tests/test_live_world.py`.

## 78-web (v42): Web Studio
`CX.web.build(recipe, { settings })` renders a `.site.json` recipe (kind preview|demo|client, name, trade, city, sub, phone,
services, areas, hours, theme, extras, faq) as a single-file site in the Plan A v2 design, with system fonts and nothing loaded
from other sites. `CX.web.check(recipe)` gives a score, a grade, must/should fixes (facts, preview wording rules, contrast,
title and description) and the owner's missing settings (provider, contact, form endpoint; not scored). The page's save_file
appends `CX.web.onSave` (a saved recipe comes back graded) and `allTools` adds `CX.web.agentTools` (check_site, in the Files
ability). Adds SYSTEMS.webstudio (a glass studio whose 3 screens show the newest sites; click it to open the studio), 6 kit
items in STORE (points), "webstudio" sessions (2 a day) and a weekly "webscout". `CX.web.open()` is the studio window: settings,
phone and desktop preview in a no-script sandbox, ask the builder to fix, Download .html. Agents never publish.

## 79-super (v49): Super crew
**Planning.** `CX.super.plan()` sorts the live crew into six areas (`GROUPS`: command, research, build, growth, sales, money). An agent's area comes from, in order: the apex tier, the overseer's division, the manager's area, the support job, then the department (`orgSpec` covers the 64). For each area, plan picks a base agent and returns `[{g, base, members, others, skills, credits, abilities}]`.

**The cut.** `CX.super.apply(progress)`:
1. Saves each base agent to `supercrew/<id>`, and the run to `settings/supercrew`.
2. Merges the area's memory into the base with `mergeNotes`. Notes are kept newest first; repeats and notes under 20 characters are dropped; the total stops at 150 notes or 200k characters.
3. Updates the base agent: superCrew, absorbed, every ability in the area, the top 5 skills, the area's credits and perks, and the daily cap. Its boss becomes Atlas and its rank is cleared.
4. Retires everyone else (`retired`, `mergedInto`).
5. Moves queued tasks and schedules to the base agents.

**Undo.** `CX.super.undo()` restores everything from those saved copies.

**Page hooks.**
- hireCard appends `CX.super.card()`.
- supportAgent falls back to `CX.super.supportFor(k)`.
- orgBoot skips ensureOrg while `CX.super.on()` is true.
- The Hire button and openDept fall back to `CX.super.leadFor(dept)`.
- save_memory caps notes with `noteCap`, so super agents keep `CX.super.NOTES`.
- read_memory also searches the agents in `agent.absorbed`.

## 79-super (v50): The A team
`CX.super.installATeam()` writes the six agents directly, with `superRun: "a-team"`, so there's nothing for undo to bring back. `CX.super.cutOn()` is true only after a real cut, and the undo button is shown only then. `CX.features.startOverPick(fresh)` takes `"ateam"` (the default) or `"company"`. After `wipeAll`, it installs the chosen crew. `supercrew` is now in BACKUP, so it's also included in the wipe.

## 81-frontier (v51): The Frontier, an evolving world
Exports `CX.frontier`: `load`, `state`, `day`, `season`, `year`, `weather`, `event`, `cell(id)`, `frontier()`, `points()`, `era()`,
`context()`, `prompt(cell, agent)`, `expedition(force, {cell, agentId})`, `tick()`, `classify(text)`, `render()`, `init()`.
State is one shared doc, `settings/world` (seed, founded, on, cap, charted, out, rumors, fields, seen, wonders, log, era).
It wraps `CX.life.where` at call time to add one "THE WORLD:" sentence to every run (nothing when switched off).
Expeditions are tasks with source `"expedition"`; `tick()` charts a region when its task is done, counts done wanders and
curious breaks once each, moves the era and unlocks wonders, which it adds to `cityplan` as builds with `byId: "frontier"`.
Page hooks: the `frontier` nav button and section, the `frontier:` entry in `render()`, and the City menu's Frontier tab.

## 82-library (v52): the Library desk
Exports `CX.library`: `act(agent, {action, question, tool}, {offered, inRun, logStep})`, `howto`, `tools`, `borrow`, `giveBack`,
`note(agent, offered, inRun)`, `must(agent, offered, prompt)`, `cardOf(agent)`, `toolsFor(q)`, `skillsFor(q)`.
The page's `skills` tool gains actions howto, tools, borrow and return and hands them to `CX.library.act` (no new tool, so no
extra slot in a run). `fitTools` keeps `CX.library.must(...)` first: tools the task names, then the agent's library card
(`agents/<id>.libraryCard = {tools, at}`, up to 6), then `skills`. Each run's prompt gets `CX.library.note(...)`: one line
listing the tools left out of that run and how to borrow them. A tool behind an ability that's off is never lent: the desk
points to `request_ability`, so the owner still decides.

## CX.lines: money lines (88-lines.js)
The three ways the crew earns, as Tyler named them: Art prints (Shopify), Content (his channels), XMR Bazaar (listed by
hand). `CX.lines.lineOf(text)`, `.saleLine(sale)`, `.taskLine(task)` (a `line` field wins, else the words decide),
`.pick(chosen, note)`, `.stats(S, now)` (per line: real dollars this month, jobs done this week, in progress, waiting on
the owner), `.select(id)` (the picker on both sale forms; sales store `line`). `.init()` adds the line playbooks
("line-art", "line-bazaar"; Content uses "content") to `CX.features.PLAYBOOKS`. Playbook steps that name a file are
done only when that file is saved (`CX.features.fileSaved`): one re-run with a note, then the run stops and says why.
## 83-mind (v58): reasoning upgrades and the game dev shelf
Exports `CX.mind`: `think(agent, t)`, `escalate(agent, t, brain)`, `struggling(agent)`, `install()`, `settings()`, `set(patch)`, `SHELF`, `THINK`.
`think` adds a HOW TO THINK block to work runs (not wanders, breaks or expeditions). `tierFor` calls `escalate` after the
owner's own brain pick: 2+ dead ends in the last hour moves the run up one brain level, never in lean/survival mode, never
for infra jobs or breaks. `install` adds Library skills (category "Game dev": Jolt Physics, Terrain3D, Effekseer,
godot_voxel, Recast/Detour; category "Reasoning": tree of thought, self-verification, best of n, self-improvement)
without overwriting an existing id. Settings live in this browser's localStorage (`carcass.mind`).

## 84-stack (v59): four engineering stacks and the crew wiki
Exports `CX.stack`: `extra(agent, t)`, `hook()`, `fresh(since)`, `prompt(items, day)`, `due(w, nowMs, items)`, `pick(agents, tasks)`,
`tend(force)`, `install()`, `hasWiki()`, `settings()`, `set(patch)`, `state()`, `SHELF`, `HABITS`.
No page hook of its own: `hook()` wraps `CX.mind.think` (83-mind) so work runs (not wanders, breaks, expeditions or
the Wiki day itself) also get the WORK HABITS block and, once `wiki-index.md` exists and the agent has the Library
ability, a line telling them to read it first. `tend()` queues one task with source "wiki" (Karpathy's LLM Wiki:
ingest new knowledge and files into `wiki-<topic>.md` pages, lint for contradictions, update `wiki-index.md` and
append to `wiki-log.md`). It runs at most once per `every` hours (default 24) when 3+ new sources arrived, from a
visible page that can write. `install()` adds the Engineering method shelf (gstack, pstack, Matt Pocock, LLM Wiki).
Shared state: `settings/wiki`. This browser: `carcass.stack`.

## CX.cloud: the cloud shift (93-cloud.js, v60)
`CX.cloud.isFree(task)`, `cloudHeld(task, now)`, `workWaiting(tasks, now, isHeld)`, `summary(cfg, now)`,
`card(cfg, now, canWrite)` are pure. `workFirst()` is what free-time modules ask before queuing a break; `cfg()` is the
last read of `settings/cloudshift` (`on`, `maxJobs`, `runs`, `lastRun`, `runningUntil`). The page beats
`settings/presence` every 2 minutes; `tools/cloudshift.py` keeps the same presence window and free-time pattern.
