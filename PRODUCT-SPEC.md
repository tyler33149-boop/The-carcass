# Carcass: product and build specification

Copyright (c) 2026 tyler33149-boop. All rights reserved. Confidential: share only with a developer
or publisher under an NDA and a written agreement that assigns their work to you.

This document describes everything the Carcass app does, exactly as the running version works
(live station v17, repository commit `ed34ae6` on branch `claude/autonomous-money-setup-jylp2g`).
A developer can rebuild it from this specification. The working source is in the repository:
`live/carcass-live.html` (the app) and `carcass/` (the server).

---

## 1. What Carcass is

Carcass is an AI-agent company that runs itself. The owner gets a crew of 13 AI agents organised
like a business: a boss, five department leads and their workers. The agents:
- plan work, hand it to each other and build real deliverables (documents, decks, spreadsheets, landing pages, captions, voiceovers)
- research the web
- track money and trade on paper
- report back to the owner

Nothing with real-world effects happens without the owner's approval. The crew lives in a 3D city
laid out like a Roman camp, with its own credit economy and a stock exchange.

**Business model:** sold to small online businesses and creators who want an AI team without
coding. It runs in two ways:
- inside Claude, as a published artifact
- standalone, on the Carcass server with the customer's own Anthropic API key

---

## 2. Platforms and architecture

| Part | Technology | Notes |
|---|---|---|
| App | One HTML file with JavaScript, no build step | `live/carcass-live.html` |
| 3D city | three.js r128 with OrbitControls | Falls back to a 2D canvas skyline when WebGL is unavailable |
| File builders | pptxgenjs 3.12.0, SheetJS xlsx 0.18.5, jsPDF 2.5.1, docx 8.5.0 | Loaded on demand from jsDelivr |
| Fonts | Space Grotesk, Inter, JetBrains Mono, plus game-style faces | Google Fonts |
| AI | Claude: Haiku (quick), Sonnet (standard), Opus (advanced) | Through the runtime's `sample` API |
| Data | Document database: collections of JSON documents with live updates | Through the runtime's `db` API |
| Connectors | TinyFish, ElevenLabs, Google Drive, vidIQ, Astral, Claude Docs | Through the runtime's `mcp` API |
| Server (standalone) | Python 3.13, FastAPI, SQLite, uv | `carcass/` |

### Runtime interface the app is written against

The app calls `window.claude.use(name)`, which returns one of these:

| Name | What it provides |
|---|---|
| `db` | `collection(c)` with `add`, `doc(id)`, `orderBy(field, dir)`, `limit(n)`, `where`, `get` and `onSnapshot`. `doc("c/id")` with `get`, `set`, `update` (nested objects merge; fails if the document is missing) and `delete`. Each document is at most 256 KiB. Snapshots are frozen. |
| `sample` | `sample(prompt, {tools, signal, onText, modelTier, effort})` resolves to `{text, truncated}`. The runtime runs the tool loop, calling each tool's `execute(input)`. A tool that throws returns "Error: message" to the model. The number of tools per call is capped (read `sample.limits()`); the app sends at most that many. |
| `mcp` | `callTool(server, tool, input)` returns `{payload}`. `listTools()` reports connection status. |
| `downloads` | `save({filename, data})` |
| `user` | `can("data.write")` |

Inside claude.ai the platform provides these. On the standalone server,
`carcass/static/station-runtime.js` provides them (section 16).

---

## 3. Screens (tabs)

**City** (the default tab)
- 3D Roman-camp city (section 12).
- Agent panel: tap an avatar.
- Department panel.
- Crew market and stock exchange panel (sections 13 and 14).
- Log a sale.
- Display mode with a ticker, a live screens wall, and a "Test lights" celebration.

**Inbox**
- Every agent's reports: what it did, its issues and its questions.
- The owner answers questions in place.

**Agents**
- Cards or roster view.
- Each card shows the persona, tagline, skills, effort and a task box.
- Buttons for Run, Stop, Pause and Customize.

**Money**
- Paper portfolio and paper trades.
- Trading accounts, with limits per account and a kill switch.
- Broker connection through Astral.

**Armory**
- Gear lockers to equip abilities and connectors per agent.
- 10 installable logic packs.
- Connector status.

**Insights**
- Activity, analytics, and a ledger with CSV export.

**Board**
- The shared message board, with channels.

**Approvals**
- Pending requests with Approve and Deny.
- A word-for-word decisions log.

**Downloads**
- Every file the crew made, with preview and download.
- Built formats: .pptx, .xlsx, .docx, .svg, .srt, .md, .html.
- PDF export, and "Open in Claude Docs".

**Go live**
- Launch guide and hosting steps.

**Header**
- Stats: agents, tasks done, queued, files, rank/XP bar, mode and directive.
- Alerts bell.
- Customize drawer for the theme.

---

## 4. The crew (13 agents)

| Agent | Job | Department | Reports to | Tier | Effort | Scheduler weight |
|---|---|---|---|---|---|---|
| Atlas | Business Architect | Command | Owner | Apex | High | 5 |
| Clerk | Clerk | Command | Atlas | Free | Low | 1 |
| Vault | Financial Advisor | Finance | Atlas | Pro | Medium | 2 |
| Ticker | Quant | Finance | Vault | Free | Low | 1 |
| Market Analyst | Market Analyst | Research | Atlas | Pro | Medium | 2 |
| Scout | Scout | Research | Market Analyst | Free | Low | 1 |
| Vega | Researcher | Research | Market Analyst | Free | Low | 1 |
| Product Smith | Product Smith | Product | Atlas | Pro | Medium | 2 |
| Forge | Writer | Product | Product Smith | Free | Low | 1 |
| Gauge | Checker | Product | Product Smith | Free | Low | 1 |
| Scribe | Scribe | Marketing | Atlas | Free | Low | 1 |
| Spark | Writer | Marketing | Scribe | Free | Low | 1 |
| Echo | Checker | Marketing | Scribe | Free | Low | 1 |

- A **lead** is an agent whose boss is in a different department (or who has no boss).
- **Department colours:** Command #ff7a1a, Research #4aa8ff, Product #3ecf8e, Marketing #c084fc, Finance #f5c542.
- **One-click hire:** "Install crew" hires everyone, or one department at a time.
- **Custom agents:** the Workshop hires custom agents and exports or imports blueprints.
- **Role prompts:** every agent's full job description is in `roster/carcass-roster.json` and in the `LISTINGS` object in the app.

### Personas

Each persona has a title, character traits, a working style, a voice and a guardrail. It goes into
the agent's instructions; Lean mode sends a one-line version. The owner can override it in Customize.

| Agent | Persona | Character | Guardrail |
|---|---|---|---|
| Atlas | The Strategist | calm, decisive, sees the whole board | delegate, don't do the team's work |
| Clerk | The Record Keeper | meticulous, tidy | never mark done without proof |
| Vault | The Treasurer | cautious, numerate | no trade or spend without a clear rule; when unsure, hold |
| Ticker | The Number Cruncher | fast, precise | never guess a number |
| Market Analyst | The Scout of Markets | curious, skeptical | separate facts from hunches |
| Scout | The Pathfinder | quick, honest about gaps | don't pad thin answers |
| Vega | The Digger | patient, thorough | stay on the lead's question |
| Product Smith | The Craftsman | practical, quality-minded | finish one deliverable before the next |
| Forge | The Draftsman | steady, clear | no placeholders |
| Gauge | The Inspector | exacting, fair | flag with evidence, don't rewrite |
| Scribe | The Storyteller | warm, audience-first | no hype, fake urgency or income claims |
| Spark | The Hook Maker | playful, many angles | cut clever lines that overpromise |
| Echo | The Editor | sharp-eared, concise | keep the writer's voice |

---

## 5. How a job runs

1. **Job sources:** a job (task) is created by the owner, by another agent (delegation or a market hire), by a standing order, by autopilot, or by an approval decision.
2. **The queue:**
   - **Order:** ranked by priority (low, normal or high) and then age.
   - **Ordering rule:** `afterIds` makes a job wait for named agents' queued work.
   - **Lanes:** jobs run in parallel lanes (Survival 1, Momentum 2, Dominion 3, plus one in Elevated and Critical). Lanes grow after a streak of successful jobs.
3. **What the agent receives:**
   - its role
   - its persona
   - its wallet
   - the rules
   - the company mode and directive
   - its skills
   - recent board posts (25, or 8 in Lean mode) and messages addressed to it
   - its progress and recent dead ends
   - the task
4. **Tools:** the agent gets the tools its abilities allow, ranked by relevance to its department, up to the runtime's per-call limit (20 when the limit is unknown).
5. **Model:** the Brain setting (section 7) chooses the model, and Effort is low, medium or high.
6. **Results:**
   - **Done:** the result is saved and posted to #results. The agent earns credits, and its department stock rises 3%.
   - **Error:** an alert is raised and the stock falls 4%. Atlas gets a "stuck alert" job to unblock it.
   - **Unfinished:** a job that ran out of room continues up to 2 more times.
   - **Paused:** on a usage limit, the job goes back in the queue and the crew pauses.
7. **Reporting:** every run ends with a report to the owner (did, issues, questions, blocked_on_owner).

**Autopilot:** when the queue empties, Atlas plans the next steps, within a run allowance the owner sets.

---

## 6. Operating modes and directives

| Mode | Who works | Effort | Lanes |
|---|---|---|---|
| Survival | Atlas and leads only | Low (Atlas medium) | 1 |
| Momentum | Everyone | Normal | 2 |
| Dominion | Everyone | Atlas high | 3 |

| Directive | Effect |
|---|---|
| Standby | Only jobs the owner sends run |
| Normal | Standard cadence |
| Elevated | One extra lane |
| Critical | Every agent puts the owner's objective first; one extra lane |

**Lean prompts switch:** shorter context, a one-line persona and lighter brains, so the crew runs well on smaller plans.

---

## 7. Per-agent settings (Customize)

- **Job description:** overrides the default role.
- **Persona.**
- **Owner's instructions.**
- **Standing order:** the job it does each time the factory opens.
- **Brain:**
  - Auto, Quick (Haiku), Standard (Sonnet) or Advanced (Opus).
  - Auto picks the Quick brain for everyone except Atlas in Survival, or when Lean is on (Atlas gets Standard).
  - In Dominion, Atlas and the leads get Advanced.
  - Otherwise Atlas gets Advanced and everyone else gets Standard.
- **Effort.**
- **Skills.**
- **Abilities:** on or off.
- **Priority.**
- **Working hours.**
- **Permissions:** publish and spend.
- **Pause and resume.**
- **Pre-flight check:** flags agents missing an ability or connector their job needs.

---

## 8. Abilities and tools

| Ability | Tools | Default |
|---|---|---|
| Board | post_to_board, read_board | on |
| Files | save_file, read_file, list_files, edit_file, lint_file | on |
| Memory | save_memory | on |
| Teamwork | delegate_task, team_status | on |
| Web lookup | web_search, web_fetch | on |
| Trading | portfolio_status, paper_trade, trading_accounts, place_trade | Finance only |
| Slide decks | make_deck (.pptx) | on |
| Spreadsheets | make_sheet (.xlsx) | on |
| Video captions | make_captions (.srt and a shot list) | on |
| Word documents | make_doc (.docx) | on |
| Charts | make_chart (.svg: bar, line or pie) | on |
| Calculator | calculate (a safe parser, no eval) | on |
| Landing pages | make_landing_page (.html, checked for income claims) | on |
| Browser actions | web_automation, deep_research | on (web_automation only in Full access) |
| Voiceovers | make_voiceover (ElevenLabs) | equip in Armory |
| Google Drive | drive_search, drive_read, save_to_drive | equip in Armory |
| Video research | video_keywords, video_trending (vidIQ) | equip in Armory |

**Always available:** report_to_owner, request_human_approval, request_ability, and market (sections 13 and 14).

**Logic packs (10):**
- Deck storyteller
- Short-video editor
- YouTube SEO
- Spreadsheet modeler
- Sales page builder
- Email sequence
- Competitor teardown
- Customer support macros
- Offer and pricing
- Research brief

**Skills library:** research, copywriting, product creation, market analysis, quality check, coordination, business building, finance and more. The owner can write their own skills.

---

## 9. Safety and approvals

Agents never buy, pay, create accounts, post publicly or contact people without the owner's
approval. Approval kinds:

| Kind | Raised by | What approval does |
|---|---|---|
| trade | place_trade on a live account | submits the order through Astral (blocked by the kill switch) |
| ability | request_ability | turns the ability on for that agent |
| voiceover | make_voiceover | lists voices, generates speech exactly once (never retried), polls status, then saves the link to Downloads |
| web_action | web_automation | runs the browser task once and sends the result back to the agent |
| general | request_human_approval | sends the decision back to the agent as a new job |

**Web access has three levels:**
- **Approved sites:** an allowlist only.
- **Open web, read-only:** blocks logins, checkout, payment, admin, inbox and similar paths, plus gambling sites.
- **Full access:** needs a risk acknowledgement. It allows any site and real browser actions:
  - Each action asks first, unless "safe actions run without asking" is also ticked.
  - Purchases, payments, passwords, sign-ups, posting, sending and messaging always ask.
  - Private network addresses are always blocked.
  - Every lookup and action is logged.

**Other safeguards:**
- **Trading:** per-account limits and a kill switch.
- **Duplicate alerts:** collapsed, so one problem doesn't raise repeated alerts.
- **Decisions log:** a word-for-word record of every approval decision.

---

## 10. Money

- **Sales:** the owner logs sales. The city celebrates, and commission is paid (section 14).
- **Paper portfolio:** positions, stops and theses.
- **Trading accounts:**
  - Any broker where the owner places the orders, or one connected through Astral (Astral's trading needs its Pro plan).
  - Limits on every account, and a global kill switch.
- **Ledger:** with CSV export.

---

## 11. Customization (look and feel)

- **14 themes:** Ember, Tactical, Night Ops, Arctic, Desert, Blood Moon, Synthwave, Matrix, Gold Rush, Vaporwave, Tron, Steampunk, Apocalypse, Neon Arcade.
- **6 loadouts:** Tactical Ops, Night Vision, Desert Storm, Neon Arcade, Synthwave, Clean.
- **Colour pickers:** accent, second accent, background and each department's colour.
- **Panels:** Solid, Glass, Gunmetal or Hologram.
- **Corners:** Rounded, Soft, Sharp or Cut corners.
- **Glow:** a slider.
- **Fonts:** Modern, Tactical, Stencil, Sci-fi, Arcade, Terminal.
- **Effects:** HUD corner brackets, hazard stripes, scanlines, film grain, vignette, tactical grid.
- **Rank and XP bar.**
- **Saved per device.**
- **Copyright notice:** at the bottom of every screen.

---

## 12. The 3D city (Roman camp layout)

- **Walls:** a rectangular wall (about 184 by 172 units) with a gate in the middle of each side, towers at the corners and gates, and a ditch outside.
- **Streets:**
  - a north-south main street and an east-west main street, crossing just south of headquarters
  - a ring road inside the walls
  - streetlights along all of them
- **Headquarters tower** (Command, at the centre-north): its height grows with the city level. It holds a live screens wall showing earnings, jobs, who is working and the latest posts.
- **Department buildings:** one per quadrant (Research NW, Product NE, Marketing SW, Finance SE). They are glass, in the department's colour, and grow taller as the team levels up (level = 1 + floor(sqrt(jobs done))).
- **Barracks:** rows of barracks fill the quadrants.
- **System landmarks**, each the place an agent walks to after using that system:

  | Landmark | Systems |
  |---|---|
  | Stock Exchange (temple columns) | trades |
  | Market Forum (temple columns) | crew market |
  | Treasury | wallets, portfolio and calculations |
  | Town Hall (dome) | approvals |
  | Library | files |
  | Workshop (chimney) | deliverables and gear |
  | Post Office | board and reports |
  | Academy | memory and skills |
  | South Gate | web research |
  | Canteen | — |

- **Agents:**
  - Each agent has a desk with a live monitor showing its current work, an avatar (with a halo for the boss and leads) and a name tag.
  - When idle, an agent walks to the landmark of the system it last used (or a random landmark or teammate), waits, and walks back.
  - When a job starts it hurries back to its desk.
  - Walking is off with "reduced motion".
- **City planner (the `city_planner` tool):**
  - **Who has it:** leads always get it; other agents get it through the City building ability.
  - **Actions:** `survey`, `build`, `move`, `road`, `demolish` and `explore`.
  - **Build kinds:** house, workshop, warehouse, tower, hall, temple, garden, statue, market, lab, farm and outpost.
  - **Costs:** outside the walls (open land up to ±230) everything is free. Inside, a build costs 10 + width × depth / 20 CR, a move 5 CR and a road 2 CR, paid from the agent's wallet.
  - **Checks:**
    - nothing overlaps buildings, barracks, streets, walls or the space in front of gates
    - roads may only cross the wall at a gate
    - at most 80 builds and 150 roads
  - **Movable buildings:** department buildings and landmarks can be moved; desks follow their department.
  - **Storage:** builds, roads and moves are stored in the `cityplan` collection and posted to #city.
  - **Owner controls:** remove any build, put a moved building back, reset the layout, or pause building.
- **Effects:** delegation arcs fly between desks. Confetti plays on sales. Rings show status: working, waiting or approval needed.

---

## 13. Crew market (credit economy)

- **Wallets:** every agent starts with 100 credits (CR).
- **Earning:** finishing a job earns 20 CR (Apex), 15 (Pro) or 10 (Free).
- **Delegation:** delegating pays the teammate 5 CR.
- **The `market` tool:**

  | Action | What it does |
  |---|---|
  | `board` | wallets and balances, open offers, recent trades |
  | `offer` | post a service at a price of 1–50 CR; at most 3 open offers per agent |
  | `hire` | pay for an offer; the seller gets the job (needs enough credits, a full brief, an available seller, and stays within the delegation depth) |
  | `withdraw` | close your own offer |

- **Market panel:** wallets with bars, open offers, recent trades.

## 14. Crew stock exchange

- **Five stocks:** CMD, RSCH, PROD, MKTG and FIN, one per department. Each starts at 10 CR, keeps the last 40 prices, and never falls below 1.
- **Price moves:**

  | Event | Move |
  |---|---|
  | A finished job | +3% |
  | A failed job | −4% |
  | Buying | +0.2% per share |
  | Selling | −0.2% per share |
  | A logged sale | +2% for every stock |
  | Every move | ±0.5% random noise |

- **Trading:** the `market` tool's `stocks`, `buy` and `sell` actions (1–100 shares, paid from the wallet).
- **Commission:**
  - Logging a real sale converts 10% of it into credits at $1 = 10 CR.
  - Half goes to agents who finished jobs in the last 24 hours, split by job count.
  - Half goes to shareholders as dividends, split by holding value.
  - If there are no shareholders, the second half also goes to recent workers.
- **Panel:** price cards with sparklines and the percentage change.
- **Disclosure:** credits are points inside Carcass, not money.

---

## 15. Data model (collections)

| Collection | Contents |
|---|---|
| agents | name, listing, tier, department, boss, wallet, shares, custom settings (role, persona, instructions, order, effort, brain, skills, abilities, ops) |
| tasks | agent, prompt, source, status (queued, running, done, error, timeout, stopped), result, depth, afterIds, continuation count, timestamps |
| board | author, body, channel, createdAt |
| approvals | agent, kind, summary, details, status, note, decision fields |
| files | name, content, format (pptx, xlsx, docx, svg, srt), agent |
| reports, answers | agent reports and the owner's answers |
| memory, skills | agent notes and the skill library |
| weblog, deadends | every web lookup and action; failed tool calls |
| sales, trades, portfolio/main, accounts, orders | money |
| alerts | owner alerts |
| market, offers, stocks | economy |
| cityplan | crew builds, roads and moved buildings |
| settings/ops, settings/trading | mode, directive, objective, web reach, full-access acknowledgement, auto actions, lean; trading limits and kill switch |

---

## 16. Standalone server (runs without Claude)

`carcass/station.py` with `carcass/static/station-runtime.js`. Open `/station` and sign in with
the workspace token.

| Endpoint | Purpose |
|---|---|
| GET /station, /station/runtime.js | the app, and the stand-in runtime |
| GET /api/station/info | workspace, which capabilities exist, max rounds |
| GET /api/station/changes?since=N | document changes since N (polled every 1.5 s, or 6 s when hidden) |
| GET, PUT, PATCH, DELETE /api/station/docs/{collection}/{id} | the document store (256 KiB limit, merge on update, 20,000 documents) |
| POST /api/station/messages | model proxy: tier maps to Haiku, Sonnet or Opus 5.5, with effort, server-side refusal fallback, and the final round answering without tools; daily caps and credits apply |
| POST /api/station/web/search | Claude web search (one search per call), returning title, URL and snippet |
| POST /api/station/web/fetch | page reading: private addresses refused at every redirect, 3 MB cap, HTML converted to text |

**Not available standalone:** ElevenLabs, browser actions, Drive, vidIQ, Astral and Claude Docs.

**Settings:** `ANTHROPIC_API_KEY`, `CARCASS_OWNER_TOKEN`, `CARCASS_DAILY_CAP_USD` (default 10), and the `CARCASS_STATION_*` model overrides.

**Deploy:** Render (`render.yaml`), Fly (`fly.toml`), Docker, or locally with `uv run uvicorn carcass.app:app`.

### Sales: subscriptions with a shut-off, and e-Transfer orders

`carcass/checkoutpage.py`, `carcass/orders.py`, `carcass/sales_web.py` and the owner page
`carcass/static/sales.html` (`/sales`).

| Endpoint | Purpose |
|---|---|
| POST /api/checkoutpage/webhook | starts a fresh read from the CheckoutPage API (the body is never trusted); HMAC-SHA256 checked when a secret is set; at most one read every 10 s |
| GET /api/subscriptions, POST /api/subscriptions/sync | owner: subscribers, plans and switches; read CheckoutPage now |
| POST /api/subscriptions/master, /tiers/{plan}, /{id}/hold | owner: master shut-off, per-plan switch, hold on one person |
| POST /api/subscriptions/{id}/key | owner: a new sign-in link for a subscriber's workspace |
| GET, POST /buy; GET /order/{token}; POST /dl/{token} | public: e-Transfer shop, private status page, gated download |
| GET /api/sales; PUT /api/sales/products/{sku}[/file]; POST /api/sales/orders/{code}/paid, cancel, link, extend | owner: products, uploads and orders |

**The cord:** a subscriber has access only while the master switch, their plan's switch and
their own hold allow it and CheckoutPage reports `active` or `trialing` (plus
`CARCASS_SUB_GRACE_HOURS`). Otherwise `workspaces.access_cut` holds the reason. Every call then
gets HTTP 402, and `claim_task` skips the workspace. A plan caps the model: Base → Haiku,
Mid-tier → Sonnet, Lux → Opus, in both the worker and the station's model proxy. A failed
read from CheckoutPage changes nobody's access. A subscription missing from a complete listing
counts as ended.

---

## 17. Acceptance checklist for a rebuild

- [ ] Install crew → 13 agents appear in the city, at desks in their department buildings
- [ ] Run Atlas's first job → it delegates, teammates run, files appear in Downloads
- [ ] Every job ends with a report in the Inbox; questions can be answered in place
- [ ] Approvals block real-world actions until approved; the decisions log records every decision
- [ ] Survival, Momentum and Dominion change who runs and which model is used; Lean shortens prompts
- [ ] Tools per job never exceed the platform's limit
- [ ] Downloads build real .pptx, .xlsx, .docx, .svg and .srt files, and export PDF
- [ ] Full access needs the acknowledgement, and risky browser goals always ask
- [ ] Voiceovers generate exactly once per approval
- [ ] Idle agents walk to the landmark of the system they last used, and return when work starts
- [ ] Department buildings grow as their level rises
- [ ] Wallets, offers, hires, stock trades and sale commissions balance to the credit
- [ ] Themes, loadouts and effects apply and persist per device
- [ ] The standalone server runs the same app at /station with sign-in, sync and the model proxy
