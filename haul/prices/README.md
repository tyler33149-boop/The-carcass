# Real-time prices

A web page that shows one market's price each time it changes, stamped to the millisecond, with how late the price was when
it arrived. Coins come from three places at once (Vembit, Binance and Coinbase), and you tap the one to show. Everything
else Vembit lists, gold and currencies included, comes from Vembit.

Under the price is a grid you fill yourself: charts, the order book, who's buying and selling, a trade-size calculator,
alerts and more. Tiles can be added, removed, moved and resized, and pinned to a market of their own.

Opened from Haul or from the Trading Desk, it also shows what your open trades and your bots' are worth right now, and it
can hand back a trade that's ready to check and place.

It can't place a trade itself. It has no key and can't see an account: it knows what was in the link, and prices.

| File | What |
|---|---|
| `site/feed.js` | Reads each source, works out delays, keeps the last few minutes, and knows how far a price must move to cover the fee. No screen code. |
| `site/page.js`, `index.html`, `page.css` | The page: the price on top, the ticker, and the lines to each source. |
| `site/grid.js` | The rules of the grid: every kind of tile, its sizes, and what adding, moving and saving do. No screen code. |
| `site/board.js` | The grid on the screen: the add list, each tile's menu, moving and undoing. |
| `site/tiles.js` | What goes in each tile. |
| `site/sums.js` | The sums behind the tiles: candles, movers, the order book, buyers and sellers, trade size. No screen code. |
| `site/ask.js` | Asks Binance for past prices, only what's on the screen, and slows down when told to. |
| `site/haul.js` | Keeps what each app handed over, and tells when a price has got to a trade's stop or target. No screen code. |
| `site/link.js` | The links between the apps, both ways. It's a copy of `haul/link.js`, and a test checks the two are the same. |
| `site/jumps.js`, `team.js` | The Jumps tile's rule. `team.js` is a copy of Haul's, and a test checks the two are the same. |
| `site/names.js` | What each market is called, and what it's called at Binance and Coinbase. |
| `netlify/edge-functions/stream.js` | The relay. Vembit streams prices to anyone, but not straight into another web page, so the page asks its own address and this passes the stream through. |
| `netlify.toml` | Where the files are, and what the page is allowed to talk to. |
| `serve.cjs` | Runs all of it on this computer, relay included. |

```bash
node haul/prices/serve.cjs 8080
node --test haul/prices/test/*.test.cjs
```

## The grid

| Tile | What it's for |
|---|---|
| Price | Another market's price with its last hour. A tap puts it on top. |
| Live chart | Every change in the last 15 seconds, minute or 5 minutes, with how far it must go to pay for the fee. |
| Candles | 1, 5, 15 or 60-minute bars with two averages. |
| Movers | Coins that rose and fell the most in 15 minutes, an hour or a day. |
| Order book | Orders waiting on Binance, and how much has to trade before a move covers the fee. |
| Buyers and sellers | How much is being bought and sold on Binance, and the biggest trades. |
| Room for the fee | Whether the price is moving enough to beat the fee. |
| Trade size | What to put in, what the fee takes, where the stop goes, and what being wrong costs. |
| Jumps | The short trade Haul's team makes: which coins jumped alone, the stop, and where to buy back. |
| Your trades | What's open in Haul: what each trade is worth right now, its stop and its target. It shows up by itself the first time Haul sends a trade. |
| Trading Desk | The trades your bots have open, and your paper trade from the Trade tab, each with what it's worth right now. It shows up by itself too. |
| Price alert | Rings when a price gets where you said, while the page is open. |
| Notes, Where it comes from, Every change | Your own words, the three sources side by side, and the full list. |

- **It's kept in the browser** (`localStorage`), on that one device. Nothing about it is sent anywhere. Safari clears it
  after a week without a visit, unless the page is on the home screen.
- **A new kind of tile** needs an entry in `KINDS` (`grid.js`) and a function of the same name in `tiles.js`. The add
  list, the sizes and the tests pick it up from there: one test draws every kind at every size on a small phone.
- **Up to 24 tiles, on up to 11 markets of their own.** That's as many as Vembit's stream takes along with the ticker.
- **A tile only works while it can be seen**, apart from the bells: alerts, Jumps and Your trades.
- **Trade size counts your whole balance as the backing**, because that's how Vembit does it. Without a stop, one trade
  can take everything, and the tile says at what price.

**Jumps isn't a promise.** On three separate years of prices, $100 ended at $85, $226 and $683 after fees, a fifth of it
on each trade. The rule was picked on some of those same prices, so expect worse (`haul/README.md`). The tile says this.

## Opened from Haul

**Real-time prices** in Haul opens this page with everything after the `#` of the address, which a browser keeps to
itself. It reads that once, keeps it on the device (`localStorage`), and cleans the address.

| Haul sends | What this page does with it |
|---|---|
| The market | Puts it on top. |
| Your whole balance | Fills it into every Trade size tile. |
| Every open trade: yours, the team's, and ones opened outside Haul | Shows what each is worth now in Your trades, and draws the way in, the stop and the target on the charts. |
| What each market's gap costs, once Haul has seen it | Counts that in place of the plain fee, in every tile. |
| Haul's own address | Makes **Fill in Haul's ticket** under Trade size, and **Open Haul**. |

- **The news is as old as the link.** This page can't see a trade you close or open after that, so it always says when
  Haul looked. When a price gets to a stop or a target, it says the trade should be closed, and stops counting there.
- **It uses Haul's own sums** (`worth` in `link.js`), so both apps show the same figure at the same price.
- **Haul opens a new tab each time.** Several can be open. They share what they know, and the newest link wins.
- **Fill in Haul's ticket places nothing.** It opens Haul with the market, the way, the size, the leverage and the stop
  typed in. If an app on the way drops that, the same link can be pasted into Haul's amount box.
- **From the Trading Desk** come the market, each bot's open trade under the bot's name, and your own paper trade. There's no
  balance in it. The two apps' trades are kept apart and never added together, and neither are real and pretend money. A bot
  can also get out by its own rule, which this page can't see, and it says so.
- **A trade sized up here goes to the app that opened this page last.** The Trading Desk has Haul inside, and passes it on.
- **Anyone can make up a link**, so every piece is checked and anything odd is left out. The worst one can do is show
  made-up trades, on the device that opened it.

## How it behaves

- **It only asks for what it shows:** the markets in the ticker, the ones you have a trade in, any tile pinned to one, and
  the last few you picked. Vembit takes 24 at a time, so with a lot of them the ones you picked go first. The
  whole page takes 10 to 12 MB an hour. The order book is about 7 of that, and Jumps takes 2 MB to start, then 1 an hour.
- **It stops by itself** when the page is out of sight, and after an hour with nobody touching it. A tap carries on.
- **If Vembit goes quiet** for three seconds, it says so, shows Binance's price, and goes back when Vembit returns.
- **A quiet coin isn't a dropped line.** On a slow evening Bitcoin itself went 15 seconds without a trade on Binance. So the
  page listens to Bitcoin's ticker there too, which speaks every second or two, and only calls again when that stops.
- **Delays** are worked out against the site's own clock, because a phone's can be off by seconds.

Measured on December 26, 2026 from a data centre: Bitcoin took about 120 ms from Vembit, 75 to 87 ms from Binance and 10
to 50 ms from Coinbase. A phone adds its own connection to that. Vembit's price runs about a fifth of a second behind
Binance's.

**Don't trade on that gap.** Vembit's terms don't allow using delays in its prices, and it can cancel those trades and
close the account. The page says so, and it gives no signal from it.

## Putting it online

It's made for Netlify: publish this folder as it is. `netlify.toml` does the rest. A new site needs the owner's yes
first, because it shares the monthly allowance with every other site on that account. On the free plan each upload costs
15 of the 300 credits a month, so test here first.

Haul links to it from its price row once the address is in `haul/prices-url.js`, and the Trading Desk from its tab bar once
it's in `trading/apps-url.js`. Both files are empty here, because this repo is public, and filled in only in the live copies.
The two apps' own ids go in there too, for the way back.
