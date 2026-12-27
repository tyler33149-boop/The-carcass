# Crash Test

A practice page for trading bots, made for a phone and run as a private claude.ai page. Pretend money only: it never places,
changes or closes a trade anywhere, and it only reads prices (`get_candles`, `get_ticker`) through the owner's own Vembit connector.

| Tab | What |
|---|---|
| Test | Pick a bot and a coin, see every year since 2018 and every crash, and a rating out of five. The newest year stays sealed. |
| Practice | The bot on the prices since the day you started it, with a pretend $1,000. Worked out again on every look, so nothing runs in the background. |
| Haul | The Haul trading game, inside the page where it can be, else a link. |

| File | What |
|---|---|
| `engine.js` | The rules: seven bots, costs, stops, leverage and wipe-outs, the report, the crashes, the five marks, the sealed year, the leverage ladder, practice. Pure functions. |
| `prices.js` | Daily prices from 2018, paged in one call at a time and kept between visits; live prices. |
| `app.js`, `index.html` | The page. |
| `links.js` | Where Haul is. Empty here because this repo is public; only the live private copy has it filled in. |

Tests: `node --test practice/test/*.test.cjs`. The page tests need Playwright and its browser, and are skipped without them.

## How a test runs

- A bot decides on a day's close and acts at the next day's open. Stops are checked inside the day; a day that opens past the stop sells at the open.
- Costs: 0.1% of every buy and sale by default, and 0.03% a night on borrowed money. A loss bigger than the stake wipes the stake out.
- After a stop, a bot waits for its rule to change its mind before going the same way again.
- Grid and Buys more as it falls act inside a day: each day is walked from the open to the nearer of the high and low, then the
  other, then the close. On daily prices these two come out a little worse than on hourly ones, so their steps start at 8% and 5%.
- The newest 365 days are the sealed year. The report never looks at them. You open them once per coin; that first look decides
  the fifth mark for those settings. Any other settings on that coin can earn it only with 90 days of practice in profit.

## The five marks (fixed before any results were seen; don't tune them)

1. Pays: at least 4% a year after costs.
2. Holds up: never more than 30% under its best.
3. Survives crashes: never lost more than 10% in one. A crash is any Bitcoin fall of a third or more within 45 days.
4. Isn't luck: 30 trades or more, and still ahead without its three best.
5. Passes the sealed year (above).

## What it isn't

It doesn't tell anyone what to buy, and the past promises nothing. The twelve coins all survived; some coins didn't. Before any
version is offered to other people it needs licensed prices (Vembit's are for the account holder's own use), its own hosting and
a lawyer's read: see `selling/` and `trading/README.md`.
