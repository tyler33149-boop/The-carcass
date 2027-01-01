# Trading Desk

A day-trading desk for Carcass that runs on a phone. A crew of strategy agents reads live Vembit
prices, votes long, short or flat, and a risk manager checks every setting before anything goes
near real money. Winners are handed to Vembit as **stopped** bot drafts, which only the owner starts,
at vembit.com/bots. Only the bot factory can trade real money by itself, and only with a bot that has
passed its paper trial (see "Bot factory").

| File | What |
|---|---|
| `desk.js` | The engine: indicators, agents, desk modes, risk manager, backtester, optimizer, leverage lab, Vembit hand-off. Plain JS, no dependencies, runs in a browser and in Node. |
| `index.html` | The phone page. Published as a private claude.ai artifact that uses the owner's Vembit connector (read tools, backtests and `create_bot_draft` only) and Claude for the analyst. |
| Arena (in `desk.js` and the page) | The game: every agent tunes itself on older prices, then all of them, plus a council of the top three and a regime desk, race on the newest prices none of them trained on. You pick a champion; the winner can be promoted to the desk and saved to Vembit as a stopped draft. |
| `together.js`, `together.css` | Puts Haul on a tab of this page and links to the real-time price window (below). |
| `link.js` | What the three apps hand each other, in links. A copy of `haul/link.js`; a test checks the copies match. |
| `apps-url.js` | Where the other two are. Empty here, and then neither is on the tab bar. Only the live copy has it filled in. |
| `ladder.js` | The Trade tab's rules (below): the order book ladder, what a slide means, paper trades, fees and the safety stop. Pure functions. |
| `trade.js`, `trade.css` | The Trade tab itself: the handle, the chart, the ladder and the paper account. |
| `live.html`, `live.js` | The same screen as a page of its own, outside Claude, with the price and the order book streaming (below). |
| `factory.js`, `factory-run.cjs` | The bot factory (below): a nightly script that finds, trials and promotes Vembit bots by fixed rules. |
| `fast.js` | The factory's fixed rules (below): a slow lane on 4-hour candles that follows big moves in coins, and a fast lane on 5- and 15-minute ones that rides the runs and buys the dips. |
| `rules.js` | Reads Vembit's "Custom Rules" wording and runs it here, so the rule that gets tested is word for word the rule the bot runs. |
| `watch.js`, `watch-run.cjs` | The hourly watch (below): looks after the factory's bots between nightly runs and follows practice trials. |
| `lab.js` | The Bot Lab on the Desk tab: five sweep and breakout agents that place their own stops, paper-traded side by side at several leverages, next to Vembit's own simulator results. Vembit can't run them, so the factory never uses them. |
| `learner.js` | The Bot Lab's learning engine: tunes a bot on older prices, scores the pick on prices it never saw, reshuffles its trades to show the range of luck, and says what each bot wants on the latest candle. |
| `groups.js`, `groupsui.js` | The Groups tab (below): teams of ideas, their settings and the editor. |
| `factory-view.js` | What the page's Factory tab shows. Pure functions that turn bots and nightly reports into HTML, judged by the same rules in `factory.js`. |
| `deck.js`, `play.js` | The Play tab: market cards the agents vote on, played with play money, plus the Bot Forge, levels and badges. |
| `learn.js` | The School: reviews finished trades, decides which lessons change the next cards, and ranks agents and bots. Pure functions. |
| `town.js`, `city.js`, `cityui.js` | The City tab: the town plan and building rules (pure), the 3D drawing and walking, and the panels, leaderboard and builder. |
| `three.min.js` | Three.js r128 (MIT), loaded only when the City tab opens. |
| `test/` | Tests for the engine, the Trade tab's rules, the live feed, the factory (against a fake Vembit), the Factory tab, all three apps in one browser (needs Playwright, and is skipped without it), the Play cards, the School and the town plan: `node --test trading/test/*.test.cjs` (also run by `tests/test_trading_desk.py`). |

## The Trade tab

The page opens on it. One handle sits on the order book: slide it up for long, down for short, and the other
way to close. Paper money only: the page has no tool that can place an order.

- **Price:** Vembit's own, through the owner's connector.
- **Level 2:** Binance's public order book, read through the owner's TinyFish connector, because Vembit has none
  to read. Vembit's crypto prices follow Binance's closely. Gold has no public order book, so it has no ladder.
- **Pace:** Claude lets a page refresh itself every 30 seconds at most. A touch reads at once, and the screen says
  how old the book is. A trade opens and closes at a price read when the finger lifts, never the one on screen.
- **Costs:** crypto pays 0.02% of the position each side and gold a $0.10 spread each side, like Vembit's bots.
- **Safety stop:** a trade closes itself once half of what was put in is gone. For the time between two reads, or
  while the page was closed, the candles show whether the price got there.
- **Allowance:** TinyFish reads 1,000 pages a day for free. The tab stops at 800.
- **Saved:** one document a trade in `trades/<time>-<market>`, so two devices never overwrite each other, and
  `settings/trade {since}` for "Start again".

### The live page

Claude's 30-second pace is too slow for a real Level 2 screen, so `live.html` is the same tab as a page of its
own. It needs `trade.css`, `ladder.js`, `live.js` and `trade.js` beside it and any plain web host. It isn't put
online anywhere until the owner asks.

- **Feed:** one connection to Binance's public stream carries every market's price each second and the chosen
  market's order book ten times a second, about 20 MB an hour on bitcoin. The price is the middle between the
  best buyer and the best seller.
- **Order book:** kept the way Binance describes, one full read and then every numbered change. A missed change
  throws it away until the next full read, so a book with a hole in it is never shown.
- **Dropped line:** the page says so, fades the ladder and reconnects, waiting up to 15 seconds between tries.
  Eight silent seconds count as dropped. Nothing opens at an old price. Out of sight, it hangs up.
- **Paper only:** no key, no account and no link to Vembit. Trades are kept in that browser, apart from the
  Trading Desk's. Gold isn't on it, because it has no public feed.
- **Look:** its shared styles are copied from `index.html`, and a test fails if the two drift apart.

## Haul and the price window

Haul (`../haul`) and the real-time price window (`../haul/prices`) are on the tab bar next to Trade.

- **Haul runs inside this page.** It starts the first time you open its tab, because it asks Vembit for a lot, and from
  then on it carries on while you're on the others. It's the same Haul with the same account as on its own, and it asks for
  its own permissions.
- **Where it can't run inside,** as in some phone apps, the tab has a link that opens Haul on its own.
- **Prices opens beside this page,** because a page inside Claude can't show another website. It opens on the Trade tab's
  market and shows what each of your bots' open trades is worth as the price moves, and your own from the Trade tab. A
  bot's card in the Factory has the same link, **Watch it live**, while it's in a trade.
- **A trade sized up there comes back here** and goes on to Haul's ticket. Haul only types it in. You check it and place it.
- **The window knows what this page knew when you tapped.** The bots are read every five minutes, and again when you open
  the Factory tab. The window says what time it was, and a newer tap brings it up to date.
- **Everything goes after the `#` of an address**, which a browser doesn't send to any site. No key or password is in it.
- **Vembit answers 120 times a minute, for everything on the account together.** Haul's team stops at 100, so this page
  always gets its answers. Two copies of Haul on screen at once, one in here and one on its own, share those 120: each trade
  still goes in once, but both get slower and can miss one. A copy that's out of sight stops asking.

## Where the ideas come from

- **Vembit:** most agents are Vembit's own templates with the same ids and parameter keys
  (`trend-ema`, `zscore-revert`, `supertrend`, `rsi-reversal`, `bollinger-revert`, `breakout`,
  `macd-momentum`, `atr-breakout`, `triple-ema`, `psar-trend`, `adx-trend`, `keltner-breakout`), so a solo
  agent maps one-to-one onto a Vembit bot.
- **Public strategy tests:** a 49-strategy BTC test (2023 to Feb 2026, daily candles) had trend
  followers such as EMA crossover, triple moving average, Parabolic SAR and MACD at the top, and mean
  reversion at the bottom. On Vembit's last 6 months of hourly BTC it was the other way round
  (Z-Score +7.9%, Parabolic SAR on 4h -7.2%, ADX trend -3.4% at 3x). Markets change regime, which is
  why the arena retunes and races on recent prices instead of trusting one old winner.
- **Trend-following funds:** the slow bots. See "The slow lane" and "What other bots do, tested here" below.
- **FreqAI / Qlib:** the Learner agent, a small logistic regression trained online on closed bars only.
- **StarNet by androoAGI (MIT):** rooms as teams. The arena groups agents into a Trend room, a
  Reversion room, a Learner lab and a Council chamber. See `NOTICE-STARNET.md`.
- **Ensemble bots (community):** *council vote* trades only when enough agents agree.
- **Freqtrade / Jesse:** *regime switch* (trend agents in strong trends, reversion agents in ranges,
  by ADX), walk-forward tuning that reports out-of-sample results, and protections: daily loss limit,
  max trades a day, drawdown kill switch, cooldown after a losing streak.
- **Hummingbot:** the kill switch.
- **TradingAgents (multi-agent LLM firm):** "Ask the firm" runs a technical analyst, a bull and a bear
  researcher, a trader, aggressive / neutral / conservative risk managers and a fund manager, from the
  desk's numbers only.

## The City and how it learns

- **Reviews:** each finished trade gets a reason (too much leverage, fought the trend, stop too close,
  gave the win back, and so on) and what to do next time.
- **Rules:** a lesson changes the next cards only after three sightings, and only if the fix helped on
  both the older 60% and the newer 40% of prices.
- **Agents:** 12 compete for five seats. At most one swap a day; a clear leader becomes Chief with two votes.
- **Bots:** ranked from their own finished trades. Anything over 10x leverage is benched.
- **Limits:** a rank never starts, stops or changes a bot on Vembit. The city places no orders; the most it
  can save is a stopped bot draft, after the owner confirms. Coins come from play points, never from
  bigger or more trades.

## Risk rules the desk enforces

- Fees 0.02% a side, entries at the next candle's open, stops and liquidations checked against each
  candle's high and low (worst case first).
- Cross margin by default, like Vembit: the whole account backs every trade, and every bot and manual
  trade shares it.
- Vembit's own bot rules: the stop must fire before 90% of the margin is lost and must be at least
  4x the 0.04% round-trip cost. Past about 562x no stop fits both, so Vembit refuses the bot and the
  desk does too.
- Vembit's $1 minimum per trade.

## Bot factory

`node trading/factory-run.cjs` is a dry run. `--go` creates bots and trials them on paper. Real money takes two
keys: the `--live` flag, and `settings/money` in the page's database saying `{paperOnly: false}`. Anything else,
or no answer, means paper. Both have been on since 2027-01-01, when the owner asked for real money. A bot still has
to pass its trial first. Every limit is in `RULES` at the top of `factory.js`; no AI makes a trading decision.

1. **Test:** the bots follow fixed rules (`fast.js`) in two lanes, slow and fast. Every night each rule is run over
   the last 180 days of prices, at the size its bot would trade. It has to have made money after costs.
2. **Check:** it must also pass Vembit's own 180-day backtest.
3. **Trial:** up to four bots on paper, two slow and two fast, two at most on any one market. A slow one needs 90+
   days and 12+ trades, and ends at -20%. A fast one needs 56+ days and 40+ trades, and ends at -10%. A rule that is
   losing in the hourly watch's practice trials doesn't get a place.
4. **Go live:** only with real money on; until then a bot that passes stays on paper. One live factory bot at a
   time, 20% of the balance per trade (slow: 2x with an 8% stop, fast: 3x with a 5% stop), 8% daily loss limit, 6
   trades a day, and never on a market where one of the owner's own bots is live. 20% of the balance has to be $6 or
   more, because Vembit's smallest trade is $5.
5. **Retire:** a live bot stops, and its position closes, once it has lost 10% of the balance or is not in
   profit after 20 trades. If the factory's bots together lose 25%, it stops using real money. Both limits count from
   at least $30, so an empty account doesn't read as the factory's loss.

Limits are checked every night and by the hourly watch; in between, only Vembit's own stop and daily limit
protect the balance.
It only touches bots whose name starts with "Factory". It never retries a write. The key needs the trade
scope and is read from `VEMBIT_API_KEY` or the environment's network secret for `vembit.com`.

**Tuned ideas only practise.** Every strategy is still tuned each night on the older 70% of prices and tested on the
newest 30% (30+ trades, profit factor 1.1+, a drop of 15% or less, a profit in both halves and in 70% of the runs with
one setting nudged about 15%). The ones that hold up are shown and followed on live prices, but get no bot
(`tunedBots: false`), because that search was replayed and lost money. A tuned bot still on trial gives up its place
when a fixed rule needs it. The new bot is saved first, then the old one stops, so nothing stops for a bot that can't
start. When Vembit's list of bots is full, nothing changes until the owner deletes some.

### What other bots do, tested here

On 2026-12-27 the best-known ideas were tested on real prices, after costs and half as much again for slipping.
"Before" is up to November 2025, "the year after" December 2025 to December 2026. That year is now used up here too.

| Idea | Who does it | What happened | Used |
|---|---|---|---|
| Follow slow trends | Trend funds, and [published tests on coins](https://concretumgroup.com/catching-crypto-trends-a-tactical-approach-for-bitcoin-and-altcoins/) | Bitcoin and ether made money in every year from 2018 | Yes, the slow lane |
| Bots that don't move together | Most large funds | Two slow coin bots plus the gold and Nasdaq run riders: worst drop 6.8% before, 5.7% the year after. Bitcoin's slow bot alone: 17.4% and 10.2% | Yes, two of each |
| Size by how much prices swing | [Funds that target volatility](https://people.duke.edu/~charvey/Research/Published_Papers/P135_The_impact_of.pdf) | Smaller falls, slightly more made for the risk. Vembit can't resize each trade | As a fixed 2x for slow bots |
| Retune every night | This factory, FreqAI | Replayed every three weeks from June 2024 to November 2026 on 10 markets: the picks that passed lost 0.6% on average in the next 30 days (517 picks, 41% made money), and 1.9% in the last year. Untuned settings lost about the same. How good a pick had looked said almost nothing about its next month | Practice only |
| Grid | 3Commas, Bitsgap, Pionex | Vembit's defaults, the year after: BTC -18%, ETH -17%, SOL -17%, gold -9% | No |
| Buy more as it falls (DCA) | 3Commas, Cryptohopper | Vembit's defaults, the year after: BTC -20%, ETH -12%, SOL -23%, gold -8% | No |
| Trade only in busy hours | Day-trading bots | The gold run rider made 19.0% and 9.9% all day, 9.6% and -2.5% in New York's hours | No |
| Trade coins only while bitcoin is above its average | Many coin bots | Hardly any difference, and Vembit's rules can't look at another market | No |

Good results in a test say little about live ones: across [888 strategies on Quantopian](https://quantpedia.com/quantopians-academic-paper-about-in-vs-out-of-sample-performance-of-trading-alg/)
the two were barely related. That is why the trials are long, and why one bad year is shown next to the good ones.

### The slow lane

One fixed rule on bitcoin, ether and Solana, on 4-hour candles: go long when price is above two of its 10-, 30- and
60-day averages, short when it's below two of them. It's in a trade nearly all the time, for about six days at a time,
with 20% of the balance at 2x and an 8% stop. After costs:

| | 2018 | 2019 | 2020 | 2021 | 2022 | 2023 | 2024 | 2025, to Nov | The year after | Worst drop, all years |
|---|---|---|---|---|---|---|---|---|---|---|
| BTC | +10% | +49% | +85% | +26% | +11% | +28% | +24% | +4% | +22.9%, 74 trades, drop 10.2% | 44% |
| ETH | +52% | +48% | +87% | +65% | +9% | +10% | +29% | +49% | +24.1%, 77 trades, drop 12.3% | 41% |
| SOL | | | -37% | +817% | +35% | +164% | +6% | +30% | +6.6%, 114 trades, drop 26.7% | 42% |

- **It loses about four trades in five.** The longest losing runs were 19, 17 and 26 trades. The best five trades make
  up more than half of the gain, so stopping a slow bot because it keeps losing is how to miss them.
- **The settings hardly matter,** which is a good sign: every set of averages from 5, 15 and 30 days up to 30, 90 and 180
  days made money before December 2025, and so did every stop from 8% to 25%.
- **Coins only.** Tried over decades on other markets, it made about what holding the Nasdaq did with half the fall, lost
  on oil, and has made nothing on currencies since 2010.
- **Both ways.** Going long only made about as much with smaller falls, but lost in 2018 and 2022 and made nothing in the
  year after.
- **The trial is long because luck is big.** Even a good bitcoin or ether bot is up after 90 days only about two times in
  three, and falls 10% at some point in those days about one time in five. A fall of 20% happened in 1% to 2% of them.
- Vembit's simulator and `desk.js` made the same number of trades on all three coins over the last 180 days, with
  results within a percentage point.
- Vembit lists no overnight fee. If it ever charges the usual 0.01% every 8 hours, that takes about 4% a year.
- The older prices are Binance's public files. Its terms allow personal use of them, not commercial use.

### The fast lane

Bots on 5- and 15-minute candles that ride the runs and buy the dips (`fast.js`). They're never tuned: each is one
fixed rule. The rules were picked on prices up to November 2025, then checked once on December 2025 to December
2026. That year is now used up: don't pick or tune a rule on it. Results are after costs and half as much again for
slipping, with 20% of the balance in each trade at 3x:

| Rule | Market | Two years to Nov 2025 | The year after | Worst drop that year |
|---|---|---|---|---|
| Run rider | Gold, 5m | +19.0%, 1,046 trades | +9.9%, 534 trades | 7.0% |
| Run rider | Nasdaq 100, 5m | +26.7%, 1,145 trades | +7.8%, 576 trades | 8.7% |
| Run rider | Gold, 15m | +9.2%, 182 trades | +2.5%, 63 trades | 4.8% |
| Run rider | BTC, ETH, SOL, 15m | +20%, +31%, +18% | -6.7%, -7.6%, -14.8% | 7.5% to 18.2% |
| Dip buyer | BTC, ETH, SOL, 15m | +2.8%, -1.2%, +1.4% | -2.9%, -4.4%, +1.7% | 2.9% to 7.3% |

- **Runs on gold held up.** 92% of 270 versions of the 5-minute rule made money in the year after, while gold fell
  14%. They win about one trade in three; the winners are bigger. On the Nasdaq it's weaker, and just holding the
  Nasdaq made more. On silver, the euro, oil and the S&P 500 it isn't there, so gold may be partly luck.
- **No dip rule held up.** About a thousand versions on gold and the indexes did no better than holding, and selling
  the drop didn't hold up either. The dip buyers are here to be watched, not because they work.
- Only the rules that made money in the year after may get a bot, two at a time at most. They need a profit over the
  last 180 days and in Vembit's longest test, then 56+ days and 40+ trades on paper. Over three years even the gold
  rule would have passed a two-week trial only half the time.
- Vembit's simulator and `rules.js` gave the same number of trades in six runs out of six, and results within about
  a percentage point.
- `costs()` in `factory.js` charges each market what Vembit really takes, measured in its simulator: gold 0.0054% of
  the position in and out, the Nasdaq 0.0056%, coins about 0.04%.

### The hourly watch

`node trading/watch-run.cjs` looks and changes nothing. `--go` lets it stop factory bots. It never starts,
creates or edits a bot and never touches the owner's own. A Claude scheduled task runs it each hour in a new
session with `--settings FILE --runs FILE`, saved listings of the page's `settings` and `runs` documents.

1. **Guard:** stops a live factory bot, and closes its position, on the same limits as step 5 above.
2. **Stop switch:** the owner's button on the Factory tab writes `settings/halt {on, at}`. While it is on, the
   watch stops every factory bot and the nightly run (given `--settings FILE`) starts nothing. If the nightly
   run can't read the switch it starts nothing either.
3. **Practice:** the fixed rules and up to 40 other ideas followed on live prices with pretend money, no Vembit bot
   needed. Each is judged only on prices after it joined, for 45 days (a slow rule: a year). Losers stay on the list
   until then.

The result goes to `settings/watch`. If the settings can't be read, the bots are still checked but nothing is
saved, so old practice results are never overwritten. After 2.5 hours without a check the tab says so.

### Groups

Up to eight teams, each with its own markets (31 to pick from), candle sizes, strategies and their numbers, money
rules and goal. A group's strategies trade alone, vote, or switch with the market. The page saves them in
`settings/groups {list, at}`; the hourly watch works them on live prices and keeps the results in
`settings/watch`, field `groups`. Pretend money only: a group never creates or starts a bot, and its settings
never reach the factory's rules.

- Each idea is judged only on prices since it joined, for up to 45 days.
- At each review the weakest quarter of the ideas with three or more finished trades is dropped, for a tweaked copy of the
  leader or an idea not tried yet. Changing how a group trades starts its results again.
- One check reads at most 60 pages of prices for the groups. The markets read longest ago go first.

### The Factory tab

It shows the factory's trials, live bot, slow and fast bots, leaderboard and nightly log, and says whether real money is on
(`settings/money`). It has two sources:

- **Vembit**, read each time the tab opens and every five minutes after: what each bot is doing now.
- **The page's own database**, which only the owner can read: `runs/<time>` holds each night's report, and
  `settings/schedule` holds `{time, tz, since}`, when the nightly run is due.

A run writes its report to `.factory/last-run.json` (not in git, and without the account balance) and prints
the document it belongs in. Claude saves it there after each nightly run. If no report turns up 90 minutes
after a run was due, the tab says so. When the schedule changes, change `settings/schedule` too.

## What the page never does

The page never places, changes or closes an order, and never starts, stops or edits a live bot. Live trading
is switched on by the owner on Vembit. No API keys live in this folder.
