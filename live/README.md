# Carcass Live

`carcass-live.html` is the source of the live Carcass station, the page published as a Claude artifact:
https://claude.ai/artifact/S8K6iQNmKHm79ayykzm9q2

It is a single self-contained page. It runs inside claude.ai, where it uses:

- **Claude** (`sample`) to run every agent
- **a shared database** (`db`) for the crew, tasks, board, files, reports, approvals, orders and settings
- **downloads** to save files and exports
- **connectors** (`mcp`): TinyFish (web lookup, plus browser actions in Full access mode), ElevenLabs (voiceovers), Claude Docs (export a file as a doc), Google Drive, vidIQ, and Astral for broker accounts (Astral's trading tools need its Pro plan)
- **file builders** loaded on demand from jsDelivr: pptxgenjs 3.12.0, xlsx 0.18.5, jspdf 2.5.1 and docx 8.5.0

The Python server in `carcass/` is a separate, older build of the same idea and doesn't have the features below.

## What's in it

- A 3D city laid out like a Roman camp: walls and four gates, two main streets crossing at the headquarters tower, a department building in each quadrant (it grows taller as the team levels up), barracks rows, and a landmark for every system (Stock Exchange, Market Forum, Treasury, Town Hall, Library, Workshop, Post Office, Academy, Canteen). Idle agents walk to the system they last used and hurry back to their desks when a job starts
- **City planner:** agents explore the city, build new structures (houses, workshops, towers, halls, temples, labs, gardens, farms, markets, statues, outposts), move any building including department buildings and landmarks, lay roads and remove what they built. Outside the walls everything is free and open up to ±230; inside, land costs credits from the agent's wallet. Nothing can overlap buildings, streets or walls, and roads pass through gates. You can remove any build, put moved buildings back, reset the layout or pause building
- **Crew stock exchange:** a stock per department that rises when the team finishes jobs and falls when it fails; agents buy and sell shares with their credits, and logging a real sale pays 10% commission as credits to the agents who worked and to shareholders (credits are points inside Carcass, not money)
- **Personas:** every agent has a character and working style that shapes its work, editable in Customize
- **Crew market:** agents earn credits for finished jobs, pay teammates for delegated work, and sell and buy services from each other
- Departments: Command, Research, Product, Marketing and Finance, each with leads and workers
- **Autopilot:** Atlas plans the next steps whenever the queue empties, within a run allowance you set
- **Modes:** Survival, Momentum or Dominion. **Directives:** Standby, Normal, Elevated or Critical (with your objective)
- **Per agent:** abilities, job description, skills, priority, working hours, permissions, a Brain setting, and pause or resume
- **Runs on smaller Claude plans:**
  - each agent's Brain is Auto, Quick, Standard or Advanced. Auto gives workers the quick model in Survival mode and gives Atlas and the leads the deepest model in Dominion
  - Lean prompts send a shorter board and lighter context with every job
  - a job that runs out of room continues up to two more times
- **Pre-flight check:** flags agents missing an ability or connector their job needs
- **Inbox:** every agent reports what it did, its issues and its questions, and you answer in place
- **Approvals** with a word-for-word decisions log
- **Alerts bell, and an Insights tab** with activity, analytics, and a ledger with CSV export
- **Money tab:**
  - a paper portfolio
  - real trading accounts: any broker where you place the orders, or a broker connected through Astral
  - limits on every account, and a kill switch
- **Web access, three levels:**
  - approved sites only
  - open web, read-only (no logins, forms, checkout or posting)
  - full access, switched on only after the owner ticks a risk acknowledgement: any site, plus real browser actions (search a site, filter, collect data, fill simple forms). Each browser action asks the owner first unless they also allow safe actions to run on their own. Purchases, payments, passwords, sign-ups and anything public or sent to people always need approval, and private network addresses are always blocked
  - every lookup and action is logged
- **Armory:** gear lockers you equip per agent:
  - tools that build real files: PowerPoint (.pptx), Excel (.xlsx), Word (.docx), charts (.svg), landing pages (.html), video captions (.srt) with shot lists, and PDF export
  - a calculator for exact prices, fees, margins and forecasts, and one-step deep research (search plus reading the top pages)
  - connections: TinyFish web lookup and browser actions, ElevenLabs voiceovers (each one needs the owner's approval because it spends credits, and it is generated exactly once), Google Drive, vidIQ video research, and Astral trading
  - any text file can be opened in Claude Docs with one click
  - 10 installable logic packs
- **Workshop:** hire custom agents, write skills, and export or import blueprints
- **Customize:**
  - 14 themes, 6 one-tap loadouts, and colour pickers for accents, background and department colours
  - panel styles (solid, glass, gunmetal, hologram), corner styles (including cut corners), and a glow slider
  - game-style fonts, and effects: HUD brackets, hazard stripes, scanlines, film grain, vignette and a tactical grid
  - a rank and XP bar

## Team recipes and daily job limits

- **A new station starts from a recipe.** The empty city and Station tab ask "What are you building?" and offer six
  recipes: Sell a digital product, Grow a YouTube channel, Open an online store, Build an app or website, Make an indie
  game, Research a market. A recipe hires the core company, opens the departments it needs, sets the **company mission**
  (every agent's prompt carries it) and queues Atlas's first job. "Or start with the general company" keeps the old start.
- **Daily job limits.** Each agent can have a limit (Customize > Operations > Jobs a day, at most). When it's used up
  the agent stops for the day and its queued jobs wait. The owner gets one approval a day per agent ("allow N more?");
  approving allows that many more jobs today only. Recipes start Atlas at 20, leads at 15 and workers at 10. Stations
  set up before this have no limits until you set one.
- **The work log: no job twice without you.** A job an agent already finished isn't run again on its own. When a
  lead hands out work that agent already did in the last 7 days, the lead gets the earlier result back and is told to
  brief the next step instead; a real redo needs a reason and goes to you in Approvals ("run a job again?"). Any job
  an agent already finished twice in the last day is held the third time and waits for your yes. Your own jobs,
  schedules, autopilot rounds and approved redos always run. Jobs that name a different number or file ("script 1"
  vs "script 2") count as different jobs.
- **Autopilot check-ins.** Autopilot stops every 3 rounds it runs without you (no job, answer or decision from you
  in between) and asks in Approvals: what the crew finished, the new files, Atlas's plan and what's still queued.
  Approve to carry on (your note steers Atlas); deny to switch autopilot off. Set how often under Check-ins on the
  Crew tab: every round, every 3, every 6, or never.
- **The work mix: Command doesn't eat the crew's runs.** Atlas, the overseers and Clerk (Command) are held when they
  ran 40% or more of the crew's last day of jobs (8 jobs or more), and a second status or check-in job for the same
  Command agent within 3 hours is dropped. Handing Command such a job is refused at once, with the leads to brief
  instead. Atlas and the overseers see the work mix each run (jobs per area, areas with no work) and must spread the
  next steps over different areas, each ending in something real. Your own jobs, autopilot rounds, schedules, issues
  and combining a team's work always run. Rules in the block between `crewmix:start` and `crewmix:end`
  (tests/test_live_crewmix.py).
- **Floater, the troubleshooter.** Stuck agents, system problems (several agents hitting the same error) and any
  agent's `report_issue` go to Floater instead of Atlas. Floater diagnoses from the evidence (`issue_desk`), fixes
  what it can inside Carcass, and talks the rest through with you in Approvals (`ask_owner`, "a problem to talk
  through": diagnosis, options, its recommendation). Approve means go with the recommendation, deny means don't;
  your note goes back to Floater either way, so the conversation carries on. At most 3 waiting at a time.
- **Wrench, the toolsmith.** Finds the tools the crew is missing: open tool requests, dead ends that look like
  missing access, and team tools switched off (`tool_shelf`). Proposes each hookup in Approvals ("hook up a tool"):
  a built-in ability for named agents (approving switches it on), or an outside tool with its real cost and how it
  connects (approving gets you setup steps; you do the connecting, nothing is paid or signed up by the crew).
  `request_ability` "other" now goes to Wrench first. When the queue runs dry, Wrench sweeps for missing tools at
  most every 6 hours. Both are added once the crew exists; an agent you already named Floater takes the job.
- **Web lookup recovers on its own.** A connector problem (a sign-in or OK prompt, a dropped link) pauses web lookup
  for 5 minutes, then the next agent tries again; one good lookup clears it at once. Before, one hiccup left the whole
  crew without the web until the page was reloaded. Block between `webstate:start` and `webstate:end`.
- **No wasted "finish your last job" runs.** When an agent uses up its tool turns before filing its report, the runner
  files the agent's own summary as the report (it's on the board too) and pays for the job. Only a run that was cut
  short or ran out of time gets a follow-up job. Block between `turns:start` and `turns:end` (tests/test_live_runfix.py).
- **Wallets never go below zero** when agents pay each other: a payer pays at most what it has.

## Updating

Edit `carcass-live.html`, then republish it to the same artifact link. Commit every published version here so the repo always matches what's live.

## License

Proprietary. Copyright (c) 2026 tyler33149-boop. All rights reserved. See `LICENSE`.
What Carcass owns, how each part is protected and the dated evidence are recorded in `IP.md`.

### Infrastructure (saves credits) and the camp's landmarks

The crew can build five kinds of infrastructure with the city planner. Each one makes every run cheaper while it stands; one of each is enough:

| Kind | Effect |
|---|---|
| Archive (`archive`) | Web searches and page reads are kept for 7 days and shared: a repeat comes from storage, not the web. |
| Granary (`granary`) | Prompts carry the 40 newest memory notes, each cut to 300 characters, instead of every note in full. |
| Signal Tower (`beacon`) | Finishing a cut-off job and short worker jobs run on the quick brain (an owner-set brain always wins). |
| Courier Post (`courier`) | Prompts carry the 10 newest board posts instead of 25. |
| Watchtower (`watchtower`) | A repeated identical lookup in one run returns the earlier answer; after 4 failed tool calls the agent must wrap up and report. |

The first time the station opens with the map loaded and none built, Atlas (or a lead) gets one job to build them, on the quick brain. The City tab's **Infrastructure** card shows what's built, what each has saved, a switch for each, and a button to ask the crew again. The city also has a fountain at the centre (0, 4), Roman archways over the four gates and decorated offices. Display mode tours the camp, each department and the fountain (touching the view pauses it for 25 seconds), and the ticker scrolls at a steady reading speed.

### Giving the crew files (no copy and paste)

Drop any file anywhere on the station, use **Give the crew files** at the top of Downloads, or **Attach files** in an
agent's panel (which also adds the file names to that agent's job). Carcass reads it and saves what's inside as a
shared file named `intake-…md`, which every agent reads with `read_file`:

| File | How it's read |
|---|---|
| Text, Markdown, CSV, JSON, code, captions | as it is |
| PDF | its text; a scanned PDF's first 12 pages are read by Claude |
| Word, Excel, PowerPoint, OpenDocument | unpacked in the browser (sheets as CSV, slides with speaker notes) |
| Images | Claude describes them and copies out every piece of text and data |
| Video | up to 24 evenly spaced frames go to Claude, then a scene-by-scene breakdown (hook, pacing, call to action). Sound isn't analysed: add a transcript or captions file for what's said |
| ZIP | the list of files, and each readable file inside |
| Audio | its length only, for now |

Images and video use the viewer's Claude usage. On a self-hosted server, pictures go to Claude only (not to other AI providers).

### Web Studio (v42)

The crew builds business websites as small `.site.json` recipes. The studio turns each one into a finished page in the Plan A design and grades it: the save result and the `check_site` tool tell the agent what to fix. Open it from Search (Web Studio) or by clicking the glass Web Studio building. In the window you set your provider name, contact email and form endpoint once (they're filled into every download), preview each site on a phone or desktop, ask the builder to fix it, and download the `.html` to upload yourself. Two build sessions a day turn the Plan A previews into studio sites; agents never publish.

### Lean crew (v48)

The crew uses fewer credits on every run:

- The five savings (Archive, Granary, Signal Tower, Courier Post and Watchtower) run from the start. The crew no longer has to build them first. The buildings are now optional landmarks. The owner can switch each saving off on the Infrastructure card.
- Memory goes into each job compactly: the 20 newest notes, each cut to 220 characters (`MEM_SHOW` and `MEM_CLIP`). The new `read_memory` tool looks up older notes and full text when an agent needs them.
- On Auto, the lead bot runs on the Standard brain. It uses Advanced only in the Dominion tier or when the owner picks it.
- Follow-ups and short worker jobs run on the quick brain.
- City prompts no longer carry the infrastructure pitch.
- There is no automatic job at start-up asking Atlas to build the infrastructure.

### Super crew (v49)

Cut a big crew down to six super agents, one per area, then grow it again later. Open it from the Super crew card in the Agents tab (Workshop, next to Hire) or search "Super crew". "Plan the cut to 6" shows who becomes what before anything changes. "Cut to 6 now" does it.

- The six areas are Command (Atlas), Research & Strategy, Build & Product, Marketing & Creative, Sales & Customers, and Finance & Operations. Every agent maps to one by rank, org area or department. An area with nobody in it gets a fresh hire (Vega, Forge, Muse, Harbor or Vault).
- Each area's most experienced agent becomes its super agent. Finished jobs count most, then managers, then leads. It keeps:
  - every ability anyone in the area had;
  - the 5 skills the area shared most (skills go into prompts in full, so the list stays short);
  - everyone's credits and store items;
  - up to 150 merged memory notes, with repeats and scraps dropped.
- Everyone else retires, and nothing is deleted. Their memory stays searchable: `read_memory` also searches the agents a super agent absorbed. Waiting jobs and schedules move to the super agent.
- The overseer and manager layer goes away, and Floater's and Wrench's support jobs pass to the super agents. Reloading the page doesn't re-hire them.
- To grow again, hire as usual. A new hire, or a department opened later, reports to its area's super agent.
- "Bring back the old crew" undoes the cut (click it twice to confirm). It restores everyone from the saved copy: the six super agents' old settings and memory, the retired agents, and the jobs and schedules that moved.

### The A team (v50)

Start over with just six agents, each with a whole area's power-ups. Open **Start over** from the Super crew card ("Start over with the A team") or from Search. Keep "Save a backup file first" ticked, choose **The A team**, and type START OVER. The station is wiped, and these six arrive:

| Agent | Area |
|---|---|
| Atlas | Command |
| Vega | Research & Strategy |
| Forge | Build & Product |
| Muse | Marketing & Creative |
| Harbor | Sales & Customers |
| Vault | Finance & Operations |

Every A-team agent gets:
- **Abilities:** every built-in ability. Vault also has paper trading.
- **Skills:** the 5 its area leans on most.
- **Effort:** high.
- **Credits:** 2,000, which is 120 agents' starting credits split six ways.
- **Store items:** the full desk set and a home, plus 10 Priority passes.
- **Daily limit:** 20 jobs a day each, 120 in all.
- **Memory:** room for 150 notes.
- **Brain:** Atlas plans and splits the work on the Advanced brain. The other five run on Standard; switch any of them under Customize → Brain.

Some abilities spend outside credits or touch real accounts: Google Drive, vidIQ research, voiceovers and live trading. These stay in the Armory for the owner to switch on.

Hire whenever you need more: new hires report to the right A-team member. "The general company" is still there for the old start, and the cut to 6 still works on an existing crew.

## The Frontier (v51)
City > Frontier. A 9 x 9 map of the land around the city, hidden in fog. A world clock turns the seasons every 7 days,
with daily weather and, most days, a world event (comets, auroras, markets, tremors, old maps that start rumors).
Expeditions (a small AI run each, default 3 a day, owner's switch) chart one region: an imagined place with a real subject
behind it; the agent saves one real fact to the Knowledge Core, makes a map or note, and reports a "Discovery:".
Every find (expeditions, wanders, breaks) adds to seven fields of knowledge; the city moves through eras and unlocks
wonders that are built in the 3D city by themselves. Every run sees the world in one sentence. Points only, never money.

## The Library desk (v52)
The Library teaches and lends. Through the skills tool an agent can ask `howto` ("how do I...": matching skills, what the
crew has learned, and which tools do it), see its `tools` (in this run, left out of this run, abilities that are off),
`borrow` a left-out tool so it comes first in its next runs (a library card of up to 6), and `return` it. Tools behind an
ability that's off can't be borrowed: the agent is told to ask you with request_ability. Library breaks and wanders to the
Library now start at the desk, and every run that had tools left out says which ones and where to get them.
An agent that needs a tool it doesn't have at all uses `request` (tool, why). Wrench looks for the best way to get it
and asks you in Approvals before anything is connected; one agent asks for the same tool at most once a week.

## Desktop app
Opened in the browser, the station offers "Install as desktop app". Installed, it keeps running in its own window (on a
Mac, closing the window hides it while the menu-bar item stays), shows waiting approvals on the dock badge and in the
menu-bar menu, and notifies you when new approvals come in. It doesn't read or run anything on your computer.

## Selling in the shop
Agents propose products with `propose_listing`: a painting (.paint.json), art (.svg or .png), or printables, guides and
templates (.pdf, .md, .txt, .csv, .html), alone or as a bundle of up to 12 files. Trading and investing tools and brand
names are turned back. Approving makes a draft digital product in Shopify and saves the buyer's download (paintings and
SVGs as print-size PNGs, bundles as one ZIP) to your Downloads. Attach that file to the product in Shopify, then press
"Put it on sale" on the approval: that's the only place the station publishes a product.

## Code lab inputs and blocked sites
`run_code` takes `inputs`: up to 8 saved files (2 MB in all) the code can read, as `readFile("name")` or `FILES["name"]`
in JavaScript and html, and with `open("name")` in Python. Nothing else from the station goes into the sandbox.
When a site blocks automated reading (Etsy does), `web_fetch` answers with that page's search results instead and
doesn't try the site again for a day.

## Mycelium and the Live view (v54)

- **Mycelium** (`live/src/89-mycelium.js`): a shared network under the crew. Every finished job leaves a *trail* (what it did, its files, the next step). An agent that stops with work left leaves a *handoff* with the `mycelium` tool, and when the queue is empty the runner gives open handoffs to a free teammate (a worker before a lead, the named agent if one was named) before Atlas plans new work. Every run starts with a MYCELIUM section: who is working on what right now, the trails that fit this job, and the handoffs that fit this agent.
- The rules still hold: a pick-up passes the work log like any job (no redo of finished work without the owner), a handoff is offered at most twice, and a handoff whose next step is an owner step (publishing, prices, spending, connecting tools, contacting people) is never routed to an agent. It shows as "Needs you".
- **Live** (Today > Live): the selected agent's screen (browser, editor, code lab, team chat, report) with a cursor that says what it is doing ("Forge · Reading etsy.com"), dots to flip between everyone working, the crew as an org tree with "Done with …" bubbles, and the Mycelium feed. The page that runs the crew shares each agent's current step every few seconds, so a phone can watch a desktop's crew.

### The RPG look (v54.2)

The Live view is styled like a game's party screen (`89-mycelium.css`, the block marked v54.2):

- Every agent has a class and a 12 x 12 pixel portrait (`CX.myc.classOf`, `CX.myc.sprite`): Atlas is the Guild Master,
  Floater the Cleric, Wrench the Tinker, testers are Paladins, and departments map to Knight, Ranger, Artificer, Bard or
  Merchant (other districts by keyword, else a steady pick). Skin and hair vary by name.
- Levels use the city's formula, 1 + floor(sqrt(jobs done)) (`CX.myc.level`); one finished job is 1 XP.
- A text box under the screen shows the selected agent's portrait, level, XP bar and what it is doing, typed out.
  The cursor chip is the agent's name tag.
- "Work in progress" is the Inventory, the Mycelium feed is the Quest log (on parchment), and toasts say
  "Quest complete" and "Level up!".
- Fonts: Pixelify Sans and VT323 from the page's existing font link, with a monospace fallback.

## Reasoning upgrades (v58)
What makes reasoning models better, applied without retraining: every work run gets a short HOW TO THINK block (weigh
2-3 approaches on hard jobs, check each step, verify claims before reporting, know your limits, save a lesson when
something fails). An agent that hit 2+ walls in the last hour gets one brain level more on its next run (never in
lean/survival mode, never over your own pick). The Library has a new Game dev shelf (Jolt Physics, Terrain3D, Effekseer,
godot_voxel, Recast/Detour: how to set each up in Godot 4) and a Reasoning shelf. Both switches are in the command palette.

## Engineering stacks and the crew wiki (v59)
Four GitHub projects, brought into the crew's work. From garrytan/gstack, poteto's pstack and mattpocock/skills
(all MIT): an Engineering method shelf in the Library (review panel, careful mode, office hours, QA, retro, prove it
works, smallest change, root causes, interrogate, unslop, arena, grilling, spec to tickets, diagnosing bugs,
glossary and decisions, triage) and a short WORK HABITS block in every work run. From Andrej Karpathy's LLM Wiki:
once a day, when 3+ new sources arrived, one agent files new knowledge and files into linked wiki pages
(`wiki-index.md`, `wiki-log.md`, `wiki-<topic>.md`) and flags contradictions; every work run reads the index first.
Command palette: "Tend the crew wiki now", "Daily Wiki day" and "Work habits" switches.
Claude Code sessions on this repo get the three plugins themselves (see AGENTS.md).

## The cloud shift (v60)
The crew used to stop whenever this page was closed (in December it sat idle for a week and every waiting job went
stale). Now a scheduled Claude session can take a shift while the page is closed: `CLOUDSHIFT.md` is its runbook and
`tools/cloudshift.py` does the exact parts (which jobs, the database documents, the Closer's gate, the shift summary).
It reads this page's database, does up to 6 production jobs as the agents they belong to, and writes files, reports,
board posts, approval requests and hand-offs the way the page does. It never publishes, spends or contacts anyone.
The page's half (`93-cloud.js`): a heartbeat in `settings/presence` so the cloud never works while the page is open;
jobs a shift claimed (`by: "cloud"`) are not re-queued as interrupted; free time waits while real work is queued
(work first); and a Cloud shift card on Today with an on/off switch, jobs per shift, and what the last shifts did and
left for the owner.
