# Live page redesign: design

Approved by the owner on 2026-12-29 ("go, start with the live page"). The server version follows as its own project.

**Why.** The owner wants finished, sellable work out of the crew with less babysitting.

**What the job records show (565 jobs, Dec 6 to 24).** The copies that wasted most of Dec 9 were fixed in v54.3 and
v55. Since Dec 10, 37 of 41 skipped jobs were dropped for "queued N hours ago": they waited while the page was closed.
11 were interrupted and began again from nothing, and 11 hit a dropped connection, which is retried only once.
A one-page writing job is sent about 14,300 characters of instructions and 41 tools.

## What gets built
1. **Steady runs** (`94-steady.js`). A waiting job is not dropped just because the page was closed; only time-bound jobs
   expire on the clock (24 h), the rest after 14 days. A running job saves its trail; when it is cut off it continues
   from the trail. Dropped connections are retried after 1, 3 and 8 minutes. A job cut off 4 times stops and says so.
2. **Briefs and done-checks** (`95-brief.js`). The owner's request becomes a goal, steps, a "done when" list and the
   right agent. One question at most, only if the answer changes the result. When the job ends, its report and files are
   checked against the list. One fix round, then the owner is told what is missing.
3. **Focused instructions** (`96-lean.js`). A work job gets short rules, the skills that match it and the tools it can
   use. City, wallet and weather stay in free-time jobs. Approval, honesty and spending rules are always sent.
4. **Home** (`87-today.js`): ask box, needs your yes, on the bench, finished, this month's money.
5. **Work** (`97-jobs.js`): every job with its state, its check and its files in one list.
6. **Menu and look**: Home, Crew, Work, Money, World. Rare sections sit under More. One style, including Live.

## Unchanged
Approvals are only ever decided by the owner. Caps, job limits and the emergency stop work as before. No new
dependencies, no new outside services. The public page is not republished without the owner's yes.

## Approaches considered
- Restyle only: quick, but the crew would work the same.
- **Improve in place (chosen):** new modules in `live/src/` with small hooks in the page; saved data keeps working.
- Rewrite the page: cleaner, but it would risk a working 399-test app for little the owner would see.
