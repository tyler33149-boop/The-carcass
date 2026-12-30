# Watch notes, 29 December 2026

Read-only watch of the owner's session in the Carcass Live preview. Source: the page's saved records (jobs, files,
reports, answers, settings). Clicks and what was on screen are not recorded, so nothing here covers them.

## First check: 21:16 to 21:25 UTC

Set-up: "Make an indie game" recipe, Dominion mode (3 jobs at once), full web access. 37 agents hired.
22 jobs existed at 21:25. 8 came from the owner's request or answer, 2 checked that work, and 12 were started by the
app or were follow-ups to those.

| # | Seen | Why it happens | Fix to consider |
|---|---|---|---|
| 1 | Cobalt spent its first run on files for Frontier Starter Gear, an older product, while the owner's game build waited 268 s | `flow()` picks by agent priority, then oldest first. It ignores who asked. Department backlogs are queued about a minute after opening | Owner's work and its hand-offs always run before work the app starts itself |
| 2 | A brand-new company got charters about Godot packs, Shopify art prints and XMR Bazaar | `D.LINES` in `91-depts.js`, `88-lines.js` and the Etsy and web scouts have this owner's business written into the code | Move money lines and backlogs into a business profile filled in at set-up. Must be done before selling |
| 3 | The Etsy scout, web design scout and Closer all started before anything existed to sell | Each runs on its own timer with no check on the mission | Start them only when the profile or plan calls for them |
| 4 | The game is on course to be built twice: Atlas's hand-off to Cobalt, and step 2 of the "Build a mini game" playbook | The recipe and the playbook don't know about each other | Join a playbook to the running mission, or ask which one to keep |
| 5 | The owner's idea (thousands of levels, coins, ads) is only in the playbook topic. The company mission is still the recipe's stock sentence | The recipe never asks what the owner wants | Ask first, then write the mission from the answers |
| 6 | The owner answered "Split the team in two best product gets launched" at 21:23. At the 21:25 check that job was still queued while a single game was being built | An answer is an ordinary job, in age order | An owner's answer goes to the front and holds the work it affects |
| 7 | Nova's web design job saved the game's balance table instead, and ended "Tool use is off, so I stopped here" with no report. Its real balance-table job is still queued | The job drifted to the mission, then ran out of tool rounds | Check the saved file against the brief before "done"; close a queued job whose file already exists |
| 8 | Three running jobs restarted when the page's tab changed | The crew runs inside the open page | The work resumed, but unattended running needs a server |
| 9 | Arcade and Lyra used three runs discussing a missing review of the older product | Stock backlog refers to files a new company doesn't have | Goes away with fix 2 |

Working well: Atlas's design and hand-offs were specific; it flagged the wrong charters itself; hand-offs named files;
reports said plainly what was untested; interrupted jobs resumed.

## The public page's history

Of its 200 most recent jobs (9 to 24 December), 87 were skipped, 50 of them playbook steps. 6 of its 13 approvals asked
whether to repeat an old job, and 5 of those 6 were free-time expeditions.

## What stops it being push and forget today

- The crew works only while the page is open, or while a separately scheduled Claude session takes a shift.
- The Claude route asks the buyer to upload a file and paste a list of connectors (`customer/START-HERE.md`).
- The server has a business profile, but its defaults describe an "AI Agent Starter Kit". The live page has none.
- The plans (Base 27.88, Mid-tier 48.33, Lux 99.67 in `carcass/config.py`) differ by AI model and credits, not by results.

## Where paid features could go

| Feature | Where it would appear | Plan idea |
|---|---|---|
| Tailored set-up and first-week plan | First screen | Every plan |
| Works while you're away | After the first finished job | Mid-tier and up |
| Morning summary by email or text | Home | Mid-tier and up |
| Business packs (trades, shop, creator, games) | Set-up, Work | One included, more as add-ons |
| More work at once and deeper checking | Work, when jobs are waiting | Lux |
| Connected accounts (calendar, email, store) | When a job first needs one | Mid-tier and up |
| Monthly results report | Money | Lux |

Prices and plan contents are ideas for the owner to decide. Approvals and spending caps stay the same on every plan.

## Step 1, built the same evening (preview only)

The owner approved "your work first, and better done checks", and asked that the crew listens and works out what they want instead of running a preset.

- The crew asks one question at a time (five at most), says back what it understood, and starts a big job only on "Yes, start". The mission comes from the owner's words. Recipes, starters and playbooks open that conversation; a playbook can still be run as it is.
- Findings 1 and 2: every job knows whether it traces back to the owner. Answers run first, then the owner's work, then the crew's own ideas once none of the owner's work is running or ready.
- Department charters follow the mission. Trend and design scouts and the Closer hold until there is time and something to do.
- Work handed to a teammate is checked against its brief and sent back once. A run that ends with no report and without its file is not called done.

Not proven yet: how good the questions are with the real AI. The tests use a stand-in for Claude, so watch the first real conversations.

## Check 2, 21:42 UTC

No activity since 21:25: the page was closed. It was updated to step 1 at 21:42, so this check says nothing about step 1 yet.

- "Split the team in two" hasn't been acted on. Atlas's job with that answer never started, and `bounce-bank.html` doesn't exist. The game hasn't been built twice, but both routes to it are still in line.
- New: the answer was read in different ways. The Closer took it as two products and now asks which two. The crew should check what an unclear answer means before passing it on. Step 1 does this for requests typed on Home, but not for answers given to an agent's question.
- New: a studio lead tried to settle "mission first or backlog first?" and was refused, because the app treats that as a question only the owner can decide. It shouldn't be: the mission already answers it.

## Check 3, 21:59 UTC (first use of step 1)

The page was in use from about 21:46 to 21:55. 23 jobs finished. The last sign of the open page was at 21:54, and of Cobalt's job at 21:55.

What worked:
- Both new answers from the owner started within two seconds. The first answer, before step 1, was still waiting half an hour later.
- Leads now settle priority questions themselves. The gear packs and the Etsy scout were parked as off-mission.
- No approvals were raised and nothing was published.

What didn't:
- **The game still isn't built.** Cobalt's build job was cut off twice when the page closed, and shows no progress since 21:55. A job stops for good on its fourth cut. Long builds need the server, or have to save in smaller pieces.
- **"Split the team in two" was settled as one product.** Atlas decided on Bounce Bank alone and didn't check with the owner. That job also ran after two newer answers.
- **Bug: some of the app's own ideas count as owner work.** Any job started by a lead's answer is marked `forOwner` (`DIRECT` in `98-first.js` includes `lead:` and `chain`), even when the question came from the app's own Etsy scout. It should follow the job that asked.
- **Bug: the app's own jobs can run too early after a reload.** Jobs cut off by a closed page stay "running" for up to four minutes, and `F.next` ignores them. The Etsy scout ran at 21:50, before the interrupted owner jobs were back in line. This is the likely cause, from the times and the code; it wasn't reproduced.
- **A lot of talk for little product.** 18 of the 23 finished jobs were answers between agents, checks and check fixes. The document checks went two rounds while the game waited.

Not tested yet: nobody has started a request on Home, so the new questions haven't been used with the real AI. The mission is still the stock one.

## Check 4, 22:16 UTC

- The page woke for a few seconds at 22:04, in the same tab as before, then went quiet again.
- `bounce-bank.html` still isn't saved. Cobalt's connection had dropped while the page was asleep, after about 12 minutes on the job. The job is back in line, on try 2 of 4, and it has to write the game again because nothing was saved along the way.
- Sable's art plan started at 22:04:30 and has shown no progress since.
- A sleeping page is as bad as a closed one for long jobs. The game build has now been lost three times: two cuts and one dropped connection. This is the strongest case so far for running on the server, and for saving a first playable version early.
- No request has been started on Home, and there are no approvals waiting.

## Check 5, 22:37 UTC (last)

- The page woke briefly at 22:18:57 and has been quiet since. The same thing happened to Sable's art plan as to the game: its connection dropped while the page slept, and it's back in line on try 2 of 4.
- Cobalt started the game again at 22:18:57 and has shown no progress since. `bounce-bank.html` isn't saved.
- No request was started on Home during the watch, so the new questions are still unproven with the real AI. No approvals were raised.

### What to do next, most important first

1. Save a rough playable version early, then improve it, so a dropped connection costs minutes.
2. Run on the server. A page that sleeps can't be sold as push and forget.
3. Fix the two "owner's work first" bugs from check 3.
4. Check unclear answers with the owner before acting on them.
5. Cut the talk: fewer rounds of checks on documents while the main product isn't built.

## What was done about it (30 December, private preview)

- Long builds save a small working version first, then improve it. A cut after new saved work no longer counts toward the four.
- A lead's decision takes its place in line from the job the question was asked in, and a job left "running" by a closed page holds the app's own ideas back until it is in line again.
- An owner's answer that could mean two things gets one follow-up question before it becomes work.
- What comes first is a lead's call. "Mission first or backlog first?" was refused because the game is called Bounce Bank and "bank" counted as a money word.
- Documents get one quality check instead of three, and none start while the main thing isn't built.
- Found on the way: when the working lane ended just before a new job arrived, the spare lanes waited forever and the line stood still. Fixed, with a test that fails on the old runner.
- New: the first-week setup (`live/src/99-week.js`), tried with three made-up buyers (gamer, tradesperson, parent at home).

Not proven yet: all checks use a stand-in for Claude, so the quality of the real questions and plans is still to be seen. The crew still works only while a page is open.
