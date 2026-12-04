# Trades handoff (for the autonomous session)

Owner: Tyler, a general contractor in PEI. Read `AGENTS.md` first and follow it.

## Where things are

- Branch `trades` = full Carcass + the contractor department. It must always run the same as `main`.
- Server side (Python, `carcass/`): `takeoff.py` (steel roof takeoff), `quote.py` (GC quote from the owner's
  price list and rates), `change_order.py` (adds, credits, job contract log), `schedule.py` (working-day
  schedule), `invoice.py` (draws, payments, statements). Tools in `tools.py`: `roof_takeoff`, `quote_build`,
  `change_order`, `job_schedule`, `invoice_preview`. Agents Tally and Ledger in `catalog.py`. Skills
  `takeoff` and `quote-writing`. Tests in `tests/test_takeoff.py`, `test_quote.py`, `test_change_order.py`,
  `test_schedule.py`, `test_invoice.py`.
- Live page (`live/carcass-live.html`, the app Tyler actually opens in Claude): a Trades department
  (internal id `construction`, because `trades` is already the stock-trading collection) with Estimator
  and Quote Writer, the `TR` engine (same maths as the Python, money in cents), and tools `roof_takeoff`,
  `quote_build`, `change_order`, `job_schedule`. The price list is the shared file `price-list.csv`.
- Published as the artifact **Carcass Trades**, slug `64bf8aaf-ccba-46fc-9d15-d31857fd9bc4`
  (https://claude.ai/artifact/DSZuyXLWAFLCNqT8v947h5). Capabilities: db, downloads, sample, user only.
  To republish: copy the page, add `<!DOCTYPE html>` as the first line and title `Carcass Trades`,
  publish with publish_files to that slug. Do NOT declare connectors: Tyler has to approve those.
- Tracker Sheet of all 64 mandala squares: https://claude.ai/artifact/AvD9JsjEv37aEu6kqjKX5o
  (Sheets type, slug `505026ba-f4f2-4380-9e03-7169e59dcffe`). Update a square's Status and Next step
  when it changes.

## Hard rules

- Every number from code. Never invent a price, rate, markup, code clause or customer fact.
- Nothing goes to a customer, and nothing is marked approved, signed or paid, by an agent. Tyler does that.
- Customer-facing text is in Tyler's plain, first-person contractor voice.
- Money: Decimal in Python, whole cents in JavaScript. Check new JS against the Python to the cent.
- After editing the live page, syntax-check every inline script with `node --check` before committing.
- `uv run pytest` stays green. Boot check: `CARCASS_DRY_RUN=1 CARCASS_OWNER_TOKEN=x uv run uvicorn carcass.app:app`.
- Branches: work on one branch `claude/trades-autopilot` made from `trades`, one commit per square,
  push it, don't merge. Tyler reviews and merges. Never stack branches.
- Post a short progress note after each square.

## Remaining squares Claude can build (in this order)

1. Quotes-sent counter + Results page: log each takeoff, quote and change order the trades tools
   produce (live page: a `tradelog` db collection), and show counts and quoted value on an Insights tab.
2. Revenue check daily: a daily summary of sales logged, quotes out and work done.
3. AI cost vs revenue: show job counts and any recorded usage beside revenue. Don't invent costs: if the
   page has no per-call cost, say so and show jobs per dollar of revenue instead.
4. Free trial tier, Credit top-ups, Referral credits: check what the credits system already does first.
5. Follow up in 48h: remind Tyler (never the customer) when a quote has had no reply for 48 hours.
6. Product polish: works on a phone, plain-English screens, clear the crash list, first-run tour,
   help page, fast to load. Measure before and after.
7. Trust and safety: customer data audit, activity log check, backup restore drill.
8. Drafts for Tyler to approve: refund policy, plain terms of use, demo video script.
9. Agency arm: starter site template, outreach drafts, AI caller script (drafts only; nobody contacted).
10. List 50 PEI contractors from public business listings only, for Tyler to review. No contact.

## Waiting on Tyler (don't build around these)

Price list, labour rate, crew size, markup (quotes), the Coyote Cabins change order (test case), the
quote-engine workbook, man-kits site access, the Stripe tax address, the monthly price, and deleting
the 9 old branches on GitHub.
