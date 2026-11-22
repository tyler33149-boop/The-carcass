# Carcass Live

`carcass-live.html` is the source of the live Carcass station, the page published as a Claude artifact:
https://claude.ai/artifact/S8K6iQNmKHm79ayykzm9q2

It is a single self-contained page. It runs inside claude.ai, where it uses:

- **Claude** (`sample`) to run every agent
- **a shared database** (`db`) for the crew, tasks, board, files, reports, approvals, orders and settings
- **downloads** to save files and exports
- **connectors** (`mcp`): TinyFish for read-only web lookup, and Astral for broker accounts (Astral's trading tools need its Pro plan)

The Python server in `carcass/` is a separate, older build of the same idea and doesn't have the features below.

## What's in it

- A 3D office where every agent has a desk, with live screens and a monitor wall
- Departments: Command, Research, Product, Marketing and Finance, each with leads and workers
- **Autopilot:** Atlas plans the next steps whenever the queue empties, within a run allowance you set
- **Modes:** Survival, Momentum or Dominion. **Directives:** Standby, Normal, Elevated or Critical (with your objective)
- **Per agent:** abilities, job description, skills, priority, working hours, permissions, and pause or resume
- **Pre-flight check:** flags agents missing an ability or connector their job needs
- **Inbox:** every agent reports what it did, its issues and its questions, and you answer in place
- **Approvals** with a word-for-word decisions log
- **Alerts bell, and an Insights tab** with activity, analytics, and a ledger with CSV export
- **Money tab:**
  - a paper portfolio
  - real trading accounts: any broker where you place the orders, or a broker connected through Astral
  - limits on every account, and a kill switch
- **Read-only web lookup:** open web or approved sites only, with no logins, forms, checkout or posting, and every lookup logged
- **Workshop:** hire custom agents, write skills, and export or import blueprints
- **Desk setup:** themes and accents that unlock with your company level

## Updating

Edit `carcass-live.html`, then republish it to the same artifact link. Commit every published version here so the repo always matches what's live.
