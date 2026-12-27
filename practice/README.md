# Crash Test

A practice page for trading bots, made for a phone and run as a private claude.ai page. Pretend money only: it never places,
changes or closes a trade anywhere, and it only reads prices (`get_candles`, `get_ticker`) through the owner's own Vembit connector.

| Tab | What |
|---|---|
| Test | Pick a bot and a coin, see every year since 2018 and every crash, and a rating out of five. The newest year stays sealed. |
| Practice | The bot on the prices since the day you started it, with a pretend $1,000. Worked out again on every look, so nothing runs in the background. |
| Trade | A live chart you trade yourself: hold the top half to go long, the bottom half to go short, let go to close. A slide (up to buy, down to sell) opens a trade with a stop and target. Steady or Big bets sizes. The bots' suggestions, and the bots trading by themselves while the tab is open. All on a pretend $1,000. |
| Haul | The Haul trading game, inside the page where it can be, else a link. |

| File | What |
|---|---|
| `engine.js` | The rules: seven bots, costs, stops, leverage and wipe-outs, the report, the crashes, the five marks, the sealed year, the leverage ladder, practice. Pure functions. |
| `desk.js` | The Trade tab's pretend account: opening, closing, stops and targets, wipe-outs, suggestions, the bots trading by themselves. Pure functions, no real-money path. |
| `trade.js` | The Trade tab itself. |
| `prices.js` | Daily prices from 2018, paged in one call at a time and kept between visits; live prices. |
| `app.js`, `index.html` | The page. |
| `links.js` | Where Haul is. Empty here because this repo is public; only the live private copy has it filled in. |

Tests: `node --test practice/test/*.test.cjs`. The page tests need Playwright and its browser, and are skipped without them.

## Live prices on Trade

The chart asks Vembit for a price about once a second while the tab is open (every 1.5 s with nothing open). That's as fast as a
page inside Claude can get them; the separate price window (`haul/prices/`) is the one for millisecond prices. Letting go closes at
the latest price the chart has, which can be up to a second old.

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
