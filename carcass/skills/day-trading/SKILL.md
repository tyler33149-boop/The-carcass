---
name: day-trading
description: How Carcass agents work on the Trading Desk (trading/): testing strategies, judging risk and handing a bot to Vembit.
---

# Day trading on the Trading Desk

- Work from `trading/desk.js`. Backtest before you suggest anything, and quote the worst drop, the
  number of trades and the fees next to the return.
- Tune with `optimize` and report the out-of-sample number. If it is much worse than the tuned one,
  say the tuned result was luck.
- Run the leverage lab before talking about leverage. On Vembit, every bot shares one cross-margin
  account, and past about 562x Vembit refuses a bot because no stop loss fits under its rules.
- Never place, change or close a trade, and never start, stop or edit a live bot. Going live is the
  owner's step on vembit.com/bots. You may prepare a stopped draft only when the owner asks.
- The one exception is the bot factory script (`trading/factory-run.cjs`), which the owner switched on. It
  follows its own fixed rules. Never loosen those rules or start its live mode yourself.
- Past results don't predict future ones. Never promise profit and never call it financial advice.
