# Where all the code goes

Checked 2026-12-24. One base, everything else either merged into it, linked from it, or kept apart on purpose.

## Folders in this repo

| Folder | What | Direction |
|---|---|---|
| `carcass/` | The server: crew, approvals, money, quotes, console | The base. New server features go here |
| `carcass/console.py`, `static/console.html` | The iPhone console | The front door on a phone |
| `live/` | The 3D station page | Edit `live/src/`, then run `tools/build_live.py` |
| `trading/` | Trading Desk, bot factory, hourly watch | Stays separate. The console only reads Vembit |
| `haul/` | Haul, a trading game, as a claude.ai page. Play money, or real money on the owner's own Vembit account once they turn it on in the page. What each file does, what trades cost and how 20% of the balance on each trade did in tests: `haul/README.md`. Tests: `node --test haul/test/*.test.cjs` | Stays separate. `real.js` is the only file that asks Vembit to do anything. Real money starts off, only the owner turns it on, and the page can't move money in or out |
| `haul/prices/` | Real-time prices to the millisecond, with a grid of tiles the owner arranges (charts, order book, trade size, alerts), as a web page of its own. Opened from Haul, it shows what each open trade is worth right now and can fill in Haul's order ticket. No key, no account, and it can't place an order (`haul/prices/README.md`). Tests: `node --test haul/prices/test/*.test.cjs` | Stays separate, because a page inside Claude can't hold a live stream. The two only share links (`haul/link.js`). Going online needs the owner's yes |
| `practice/` | Crash Test: tests trading bots on past prices and runs them on pretend money. The owner's private claude.ai page, and, with its private parts cut out, the customers' page at `/practice` on the server | One copy of the code for both. Stays separate from `trading/` and `haul/` |
| `game/` | Browser games | Stays separate. The console links to the ones that need no build step |
| `game/runworld/` | A Vite game | Needs a build before it can be linked |
| `foundry/` | CRM sheet builder | Stand-alone tool, leave as is |
| `tools/`, `CLOUDSHIFT.md` | Build scripts and the cloud shift | Used by Claude sessions, not by the server |

## Branches

| Branch | Direction |
|---|---|
| `claude/autonomous-money-setup-jylp2g` | Has everything. Should become `main` |
| `main`, `trades` | Fully contained in the branch above. `trades` no longer differs, so decide whether to keep it |
| `claude/project-thread-ovfzmz` (cloud shift) | Merged |
| `claude/takeoff-roof`, `gc-quote-writer`, `change-orders`, `job-scheduler`, `invoices` | Merged, safe to delete |
| `claude/trading-desk`, `claude/security-and-launch-fixes`, `docs/ollama-local-setup` | Merged, safe to delete |
| The other ten `claude/project-thread-*` | Merged, safe to delete |
| `claude/foundry-ai-services-qd0h0r` | Its one file is already in `foundry/`, unchanged. Safe to delete |

## Outside this repo

| Code | Direction |
|---|---|
| The Base44 build of Carcass | A different system (React on Base44). Keep for screen ideas; don't merge |
| The two Mintlify starter-template repos | Unedited templates. This repo already has its own docs pages; archive them |
| `xtool-org/xtool` | Somebody else's tool. Never copy it in |

## Order from here

1. Put the server online and use the console for real (`docs/CONSOLE.md`).
2. Merge the branch at the top into `main`, then delete the merged branches.
3. Fill in the price list and rates.
4. Later: job start, signed change orders and invoices as console screens. The maths is done
   (`change_order.py`, `invoice.py`); the owner has no screen for them yet.
