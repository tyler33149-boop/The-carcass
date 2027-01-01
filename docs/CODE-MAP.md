# Where all the code goes

Checked 2026-12-24. One base, everything else either merged into it, linked from it, or kept apart on purpose.

## Folders in this repo

| Folder | What | Direction |
|---|---|---|
| `carcass/` | The server: crew, approvals, money, quotes, console | The base. New server features go here |
| `carcass/console.py`, `static/console.html` | The iPhone console | The front door on a phone |
| `live/` | The station page: Today, crew, work, money and the 3D world. Big requests run on many agents at once (`live/src/97-crew.js`) | Edit `live/src/`, then run `tools/build_live.py` |
| `live/carcass-team.html`, `live/team/` | Parked, not in use (the original station page above is the product). The small app: opens on mission control, a map of a standing fleet (seven teams of agents, each with a lead that checks its work; `32-fleet.js`, `52-map.js`), several jobs at once with one agent each, a crew for anything big (parts made at the same time in their own files to one shared plan, then joined; `F.join` puts them inside the page), checks that go round until it is right or say what isn't, game-making know-how for each Game studio agent with starter code that the tests run (`33-gamecraft.js`), agents that message and wake each other within one request, and trading through the customer's own account | Edit `live/team/`, then `python3 tools/build_live.py --page live/carcass-team.html --src live/team`. Never add a call that places, closes or changes a trade outside `40-trade.js` and `62-trade-ui.js`. A new platform is one file like `41-plug-vembit.js`; one that can only look says `looks: true` (`43-plug-mt5.js`: MetaTrader 5 through the Claude desktop app, sized in lots, places on practice accounts only); one that only takes drafts says `drafts: true` (`44-plug-ibkr.js`: Interactive Brokers, sized in shares, the customer approves each draft there, and the boxes are read from the tools themselves). The map (`52-map.js`) and the factory view (`50-floor.js`) may only show what the jobs and their logs really say |
| `trading/` | Trading Desk, bot factory, hourly watch | Stays separate. The console only reads Vembit |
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
