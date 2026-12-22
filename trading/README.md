# Trading Desk

A day-trading desk for Carcass that runs on a phone. A crew of strategy agents reads live Vembit
prices, votes long, short or flat, and a risk manager checks every setting before anything goes
near real money. Winners are handed to Vembit as **stopped** bot drafts; the owner starts them
himself at vembit.com/bots.

| File | What |
|---|---|
| `desk.js` | The engine: indicators, agents, desk modes, risk manager, backtester, optimizer, leverage lab, Vembit hand-off. Plain JS, no dependencies, runs in a browser and in Node. |
| `index.html` | The phone page. Published as a private claude.ai artifact that uses the owner's Vembit connector (read tools, backtests and `create_bot_draft` only) and Claude for the analyst. |
| `test/desk.test.cjs` | Engine tests: `node --test trading/test/desk.test.cjs` (also run by `tests/test_trading_desk.py`). |

## Where the ideas come from

- **Vembit:** the agents are Vembit's own templates with the same ids and parameter keys
  (`trend-ema`, `zscore-revert`, `supertrend`, `rsi-reversal`, `bollinger-revert`, `breakout`,
  `macd-momentum`, `atr-breakout`), so a solo agent maps one-to-one onto a Vembit bot.
- **Ensemble bots (community):** *council vote* trades only when enough agents agree.
- **Freqtrade / Jesse:** *regime switch* (trend agents in strong trends, reversion agents in ranges,
  by ADX), walk-forward tuning that reports out-of-sample results, and protections: daily loss limit,
  max trades a day, drawdown kill switch, cooldown after a losing streak.
- **Hummingbot:** the kill switch.
- **Multi-agent LLM desks (TradingAgents style):** the analyst argues a bull case and a bear case,
  then a risk-manager verdict, from the agents' numbers only.

## Risk rules the desk enforces

- Fees 0.02% a side, entries at the next candle's open, stops and liquidations checked against each
  candle's high and low (worst case first).
- Cross margin by default, like Vembit: the whole account backs every trade, and every bot and manual
  trade shares it.
- Vembit's own bot rules: the stop must fire before 90% of the margin is lost and must be at least
  4x the 0.04% round-trip cost. Past about 562x no stop fits both, so Vembit refuses the bot and the
  desk does too.
- Vembit's $1 minimum per trade.

## What it never does

It never places, changes or closes an order, and never starts, stops or edits a live bot. Live trading
is switched on by the owner on Vembit. No API keys live in this folder.
