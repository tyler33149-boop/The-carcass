# AGENTS.md: instructions for any AI working on Carcass

Read this first. It's the handoff for whichever AI picks this project up (Claude Code, Codex, Cursor,
Gemini, Jules, or any other). `CLAUDE.md` points here.

## What this is

Carcass is an AI-agent factory the owner sells: a crew of AI agents in departments, a task queue, a
message board, an approvals queue (the human's gate), credits and a money ledger. Two forms:
- **Server** (this repo, Python 3.13 + FastAPI + SQLite): `carcass/`. Runs on Cloudflare Containers
  (`wrangler.jsonc`, `cloudflare/src/index.js`, `Dockerfile`, guide `CLOUDFLARE.md`), Render or Fly.
- **Live page** `live/carcass-live.html`: the full 3D station, made for the claude.ai artifact
  runtime, also served by this server at `/station` (`carcass/station.py` + `static/station-runtime.js`).

## Run and test (use uv)

```bash
uv sync
uv run pytest                      # must stay green
CARCASS_ALLOW_ANONYMOUS_OWNER=1 uv run uvicorn carcass.app:app --port 8787
```

## Map

Where every folder, branch and outside repo should go: `docs/CODE-MAP.md`.

| File | What |
|---|---|
| `carcass/app.py` | HTTP API, auth (`workspace()`; a cut subscription gets 402), routers |
| `carcass/db.py` | SQLite schema, migrations (`_migrate`), task queue (`claim_task`) |
| `carcass/runtime.py`, `scheduler.py`, `tools.py` | how an agent runs a task, the worker, agent tools |
| `carcass/config.py` | every setting (env vars), plans, model ceilings |
| `carcass/checkoutpage.py` | CheckoutPage subscriptions (Base/Mid-tier/Lux, and Crash Test's own plan) and the master shut-off |
| `carcass/practice.py`, `coin_prices.py`, `static/practice-runtime.js` | Crash Test for customers at `/practice`: the `practice/` page without its private parts, closed until there's a price key. Read "The version for customers" in `practice/README.md` before touching `practice/index.html` |
| `carcass/orders.py`, `sales_web.py`, `static/sales.html` | e-Transfer shop `/buy`, download gate, owner page `/sales` |
| `carcass/console.py`, `static/console.html` | the iPhone console at `/console`: chat, approvals, quotes, view-only trading (`docs/CONSOLE.md`) |
| `live/console/index.html` | the same console as a private claude.ai artifact, no server needed (`docs/CONSOLE.md`) |
| `carcass/trades_store.py`, `takeoff.py`, `quote.py`, `change_order.py`, `schedule.py`, `invoice.py` | contractor tools; prices, rates and jobs are kept per workspace in the database |
| `carcass/mcp_server.py` | `/mcp`: any AI app connects with an AI key from `/connect` |
| `carcass/local_llm.py` | any OpenAI-compatible AI as the brain (`CARCASS_PROVIDER=openai`) |
| `carcass/payments.py`, `STRIPE-PLAN.md` | Stripe credit packs and the plan for Payments, Invoicing and Tax |
| `trading/` | the Trading Desk page, the bot factory and the hourly watch (`trading/README.md`). Two assistants share it: read `trading/TEAMWORK.md` first |
| `carcass/learning_db.py`, `evolution_worker.py`, `rbac.py`, `shop_floor.py`, `eng_sandbox.py` | handoff modules (lessons, skill evolution, seats, shop floor, engineering sandbox) |

## Seeing and using a screen

`tools/desktop.sh` gives you a virtual screen on this machine: `start`, `open <url>`, `run <app>`,
`shot` (then view the PNG), `click x y`, `type`, `key`, `scroll`, `stop`. It is not the owner's own computer.

## Claude Code plugins (installed for this repo)

`.claude/settings.json` turns these on for every Claude Code session in this repo (checked 2026-12-09):

| Plugin | Source | Use it for |
|---|---|---|
| `claude-code-setup` | Anthropic, `anthropics/claude-plugins-official` | Read-only scan that suggests hooks, skills, MCP servers and subagents for this repo. Changes no files. |
| `ponytail` | `DietrichGebert/ponytail` (MIT) | Keeps code changes minimal: reuse what exists, standard library first, no extra abstractions. Hooks run locally; its webhook is off unless set. |
| `unslop` | `heydamir/unslop` (CC BY 4.0) | Audit and fix generic, AI-looking UI (station page, Web Studio sites). Its snapshot scripts need Playwright. |
| `egm` (Elephant-Goldfish Model) | `google/elephant-goldfish-model` (Apache 2.0, "not an officially supported Google product") | One agent drafts the spec with full context, fresh-context reviewers check it before building. `/egm:egm-draft`, `/egm:egm-review`. |
| `gstack` | Garry Tan, `garrytan/gstack` (MIT) | Review panel, QA, `/careful` destructive-command guard, `/office-hours`, `/ship`, `/retro`. The plugin is an installer: `/gstack:gstack-setup` runs its `./setup` (needs Bun), which adds global hooks to `~/.claude/settings.json`. Run it only on a machine you own. Added 2026-12-10. |
| `pstack` | poteto (Lauren Tan), `cursor/plugins` (MIT) | `/pstack:poteto-mode` for rigorous work; `interrogate`, `arena`, `unslop`, `reflect` and the principle skills (prove it works, laziness protocol, fix root causes). `/pstack:setup-pstack` picks models first. Added 2026-12-10. |
| `mattpocock-skills` | Matt Pocock, `mattpocock/skills` (MIT) | `ask-matt` router, `grilling`/`grill-with-docs`, spec and ticket flows, `diagnosing-bugs`, `triage`, `improve-codebase-architecture`, `domain-modeling` (GLOSSARY.md, ADRs). Added 2026-12-10. |

The crew on the station gets the same methods in its own form (`live/src/84-stack.js`): an Engineering method
shelf in the Library, a WORK HABITS block in work runs, and Andrej Karpathy's LLM Wiki pattern as a Wiki day job
that keeps `wiki-index.md`, `wiki-log.md` and `wiki-<topic>.md` files current.

Not installed: Agent Reach (`panniantong/agent-reach`). It copies browser logins into its own browser and scrapes social sites; the crew already reads the web through TinyFish.

## Rules you must keep

1. **Humans approve real-world actions.** Agents never spend money, publish, post, contact people
   or open accounts without an approval the owner decides. Never let an AI decide approvals, mark
   orders paid or flip the sales switches (the MCP endpoint deliberately can't).
2. **Secrets** live in environment variables or Cloudflare secrets, never in code, commits, logs or
   chat. Don't send the owner's personal details to outside services.
3. **The shut-off is "read, never trust":** CheckoutPage webhooks only trigger a re-read from its
   API. A failed read must never cut anyone off.
4. **Money and spend:** keep the daily caps (`CARCASS_DAILY_CAP_USD`, `CARCASS_PLATFORM_CAP_USD`)
   working; any new paid AI needs `CARCASS_AI_PRICE` so its spend counts.
5. Add tests with every change (`tests/`), keep `uv run pytest` green, and keep the existing style:
   plain-English user messages, small modules, no new dependencies without a reason.
6. **Branches:** two long-lived branches. `main` is standard Carcass. `trades` is Carcass plus the
   contractor department (takeoff, quotes, change orders, scheduling, invoices: Tally and Ledger) and
   must always run the same as main. Work on general Carcass goes to `main`, then `main` is merged into
   `trades` the same day so it never falls behind. Trades work goes to `trades`. For a change, make one
   short branch named `claude/<what-it-does>` from the branch it belongs to, keep `uv run pytest` green,
   merge it back the same day the owner approves, then delete it. Never leave work sitting on a side
   branch, never stack side branches on each other, and don't rewrite history.

## State (2026-11-23) and what's next

Done: crew, city, market, credits, approvals, station page, learning and skill evolution,
CheckoutPage plans with the master shut-off, the e-Transfer shop and download gate, the MCP endpoint
for any AI, any OpenAI-compatible brain, R2 backups, Cloudflare deploy.

Next, in order:
1. **CheckoutPage:** the owner makes a Test-mode purchase; confirm the real subscription fields
   match what `checkoutpage.upsert()` reads, and the webhook signature format
   (`verify_signature`: HMAC-SHA256 hex of the raw body in `x-webhook-signature`, from a third-party
   guide; check CheckoutPage's own docs).
2. **Stripe** (paused for manual sales): needs the head office address for Tax, then Payment Links,
   a webhook and Invoicing. See `STRIPE-PLAN.md`. Never create tax registrations or invent tax codes
   without the owner.
3. **Handoff endpoints not yet in `app.py`:** seats/RBAC admin, engineering artifacts download, shop
   floor API and `/shop` page, share snapshots, ad-spend, skill versions.
4. **Real MCP client check:** connect Claude Code or another client to `/mcp` and run a task end to end.
