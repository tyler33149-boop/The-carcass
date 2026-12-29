# Crash Test

A practice page for trading bots, made for a phone and run as a private claude.ai page. Everything runs on pretend money, except
the Trade tab's real-money switch, which the owner turns on with a full slide and which is off again each time the page opens.
Prices come from the owner's own Vembit connector (`get_candles`, `get_ticker`); real orders go only through `real.js`.

| Tab | What |
|---|---|
| Brain | The home screen. Reads each coin's daily prices one at a time, has six bots vote on it, and draws the votes flowing into a wheel of bots and out to groups of coins. The wheel sweeps from coin to coin and locks on when four bots or more agree, then shows that coin's last 90 days with Trend flip's buys and sells, and a log. Below it: a scoreboard that checks every lock a day later (before costs), controls for which bots vote and how many must agree, why each bot voted with its numbers, a switch to open a trade on each lock through the Trade tab, Your bot (a rule you set: price against an average, RSI, breakouts or momentum, with a quick check on Bitcoin's history, which then votes beside the six), and Ask Claude, which sends your question with the brain's current votes, reasons and scoreboard to Claude (on the owner's own plan). Three looks: pulse (the default), space and workshop. |
| Test | Pick a bot and a coin, see every year since 2018 and every crash, and a rating out of five. The newest year stays sealed. |
| Practice | The bot on the prices since the day you started it, with a pretend $1,000. Worked out again on every look, so nothing runs in the background. |
| Trade | A live chart you trade yourself: hold the top half to go long, the bottom half to go short, let go to close. A slide (up to buy, down to sell) opens a trade with a stop and target. Steady or Big bets sizes. The bots' suggestions, and the bots trading by themselves while the tab is open. All on a pretend $1,000. |
| Vembit | The owner's real Vembit account, read only: money, open positions with live profit and loss, closed trades and every Vembit bot with its results. Account and positions every 30 seconds while open, trades and bots every 2 minutes. |

| File | What |
|---|---|
| `engine.js` | The rules: seven bots, costs, stops, leverage and wipe-outs, the report, the crashes, the five marks, the sealed year, the leverage ladder, practice. Pure functions. |
| `desk.js` | The Trade tab's pretend account: opening, closing, stops and targets, wipe-outs, suggestions, the bots trading by themselves. Pure functions, no real-money path. |
| `trade.js` | The Trade tab itself. |
| `real.js` | Real orders on the Trade tab: one at a time, each sent once with its own id and always a stop, a fixed dollar amount per trade (at most $100), and a daily loss limit that turns real money off. The only file that opens or closes anything on Vembit. |
| `brain.js` | The Brain screen. |
| `crawler.js` | The crawler: every Vembit market from one ticker call every 30 seconds, its 1, 5 and 15 minute and daily moves, and alerts for big moves and the day's highs and lows. The six biggest movers outside the twelve coins get the bots' votes and join the Brain. |
| `vembit.js` | The Vembit tab. |
| `prices.js` | Daily prices from 2018, paged in one call at a time and kept between visits; live prices. |
| `app.js`, `index.html` | The page. |
| `links.js` | Addresses of the owner's other pages. Empty here because this repo is public; only the live private copy has any. |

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
- Two things are kinder than an exchange: a short at 1x pays nothing for the coin it borrows, and a position lasts until its whole
  stake is gone, where an exchange closes it a little sooner. With a stop at 8% the two together moved no result by more than about
  a tenth. At 5x or 10x with no stop the second one can change the answer many times over, so don't trust those runs.
- Checked on 29 December 2026 against a second engine written separately: 1,200 runs on real daily prices (twelve coins, five bots,
  1x to 10x, with and without a stop). With those two choices set the same, every run at 1x, 2x and 3x ended with the same money.
- The newest 365 days are the sealed year. The report never looks at them. You open them once per coin; that first look decides
  the fifth mark for those settings. Any other settings on that coin can earn it only with 90 days of practice in profit.

## Learns from losses

It starts with the trend. Each close gets a pattern (above or below its average; RSI low, middling or high; the last two days both
up, both down or mixed). When a trade loses, it takes the other side the next time that pattern shows up; a win keeps the side.
It only learns from trades that have already closed. The Test tab shows the same bot without the flipping beside it, costs
included, so it's plain whether the flipping pays.

## The five marks (fixed before any results were seen; don't tune them)

1. Pays: at least 4% a year after costs.
2. Holds up: never more than 30% under its best.
3. Survives crashes: never lost more than 10% in one. A crash is any Bitcoin fall of a third or more within 45 days.
4. Isn't luck: 30 trades or more, and still ahead without its three best.
5. Passes the sealed year (above).

## What it isn't

It doesn't tell anyone what to buy, and the past promises nothing. The twelve coins all survived; some coins didn't. Vembit's
prices are for the account holder's own use, so nobody else can be given the private page: customers get the version below.

## The version for customers

The Carcass server can show this same page at `/practice` to customers who pay for it. They get **Test** and **Practice** on pretend
money. No Brain, Trade, Vembit or Heavy hitter, no orders, no AI, and no line saying what a rule wants to do next, because paid buy
and sell signals can count as advice.

- **One page, two readers.** `carcass/practice.py` makes the customers' page from `index.html`: what stands between `own:start` and
  `own:end` is cut, a `customers:` note turns into its words, and only `engine.js`, `prices.js` and `app.js` go with it. Put any new
  private part between those two marks. With a mark missing its partner, or the word Vembit or Claude left in, the page stays shut.
- **Sign-in and storage** come from `carcass/static/practice-runtime.js`, which answers what the page asks `window.claude` for. Each
  customer's settings, opened sealed years and practice runs are kept in their own workspace. A pause loses nothing.
- **Prices** come from CoinGecko through `carcass/coin_prices.py`: read once a day for everyone, live ones at most every 30 seconds,
  held in memory only, never written to disk or kept on the phone. They start on 9 February 2018, so results differ a little from
  the private page's.
- **It opens with `CARCASS_COINGECKO_KEY`.** Until then `/practice` says it isn't open yet, and the plan isn't on the Sales page. The
  key needs CoinGecko's Analyst plan or higher (the smaller one has two years of history). When the key goes, it shuts again.
- **Who gets in:** the owner, and subscribers on a CheckoutPage price named "Crash Test" (or pinned with
  `CARCASS_SUB_PRICE_TIERS="price_id=practice"`). The master, plan and hold switches on `/sales` cut it like any other plan. This
  plan doesn't open the agents, and the agents' plans don't open this.

Before the first customer it needs that key, the server online, a customer agreement and a privacy policy read by a lawyer
(CoinGecko's terms want both, naming CoinGecko), and CoinGecko's word that daily prices may go to signed-in customers' charts. It has
been tested against a stand-in that answers the way CoinGecko's documents say, not yet against the real paid service.

`uv run pytest tests/test_practice.py` checks all of it, and drives the page in a phone-sized browser with `practice/test/site.cjs`.

## Brain views and the amount per trade

The Brain's wheel and log stay on top; under them five views, one at a time: **Live** (the lock, every coin's votes, the scoreboard),
**Inside** (what it's doing this second, a grid of every bot's vote on every coin and mover with each bot's reason a tap away, every
Vembit call this page made with how long it took, and the whole log), **Movers** (the crawler), **Ask** (Ask Claude) and **Bots**
(controls and Your bot). Tapping a coin on the wheel, the wheel itself or the log opens Inside.

The Trade tab's **Amount per trade** sets the dollars each trade puts in: $5 to $250 on buttons, or any amount up to $1,000 typed,
or Mode for the Steady or Big bets share of the account. It shows what the amount controls at the mode's leverage and about what the
stop and target come to. The same amount goes to real trades, which still never use more than $100 each, still need the full slide
to turn on, and still stop for the day at the loss limit.

## Neurons and the inspector

Tap anything on the Brain's wheel. A coin opens every line flowing from it into the brain, each with its bot's vote and reason and a
switch to cut that line for that coin. A line opens the same sheet with that line lit. A bot on the wheel opens its weight (off, 1x,
2x, 3x) and the coins it feeds. Locks count weighted votes. **Neurons** (Bots view) are the owner's own bots: a name, a rule, a weight;
up to eight, each wired into the wheel with a line from every coin. The old single "Your bot" becomes the first neuron.

## Heavy hitter (Test tab)

A burst-chasing bot at up to 1000x, tested on 500 to 2,000 of Vembit's 1-minute to 1-hour candles with pretend money. It shows how often
it's wiped out next to the same rules at 10x to 1000x, and offers a chart stop that cuts leverage so the stop comes before liquidation.

## The Pulse look and the order ticket

Pulse is the new default look (glass panels, violet and cyan); Space and the workshop are a tap away on the Look button. The Trade tab
is laid out like an exchange: the market and live chart, then an order ticket with Long and Short, margin, a leverage slider and quick
picks from 1x to 1000x, take profit and stop loss, and a summary (position size, liquidation price, spread, what the stop and target come
to). Positions and History sit under it. Pretend and real trades both use the ticket's leverage, up to 1000x (the owner chose this on Dec 29). Real orders
are still at most $100 each, stop for the day at the loss limit, and always carry a stop, set inside the liquidation price. The bots'
own real trades keep the mode's leverage. Pretend costs are now 0.02% each way, about the spread Vembit charged.

## Every Vembit market on the Trade tab

The Trade tab trades any market Vembit lists, not only the twelve coins: Gold and Silver have their own buttons, and More markets lists
the rest (currencies, indices, energy, stocks where Vembit has them) from Vembit's market list, with each one's most leverage and whether
it's open. A coin keeps its short name (BTC); any other market goes by Vembit's symbol (XAUUSD). The ticket cuts leverage to the market's
own most, a closed market can't be traded, and suggestions come from its last 300 daily candles. Real orders keep every limit: the full
slide, at most $100 a trade, the daily loss limit. The Brain's movers can be traded from the wheel too.
