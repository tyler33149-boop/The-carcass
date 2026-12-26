# Real-time prices

A web page that shows one market's price each time it changes, stamped to the millisecond, with how late the price was when
it arrived. Coins come from three places at once (Vembit, Binance and Coinbase), and you tap the one to show. Everything
else Vembit lists, gold and currencies included, comes from Vembit.

Under the price is a grid you fill yourself: charts, the order book, who's buying and selling, a trade-size calculator,
alerts and more. Tiles can be added, removed, moved and resized, and pinned to a market of their own.

It only shows prices. It has no key and no account, and it can't place a trade.

| File | What |
|---|---|
| `site/feed.js` | Reads each source, works out delays, keeps the last few minutes, and knows how far a price must move to cover the fee. No screen code. |
| `site/page.js`, `index.html`, `page.css` | The page: the price on top, the ticker, and the lines to each source. |
| `site/grid.js` | The rules of the grid: every kind of tile, its sizes, and what adding, moving and saving do. No screen code. |
| `site/board.js` | The grid on the screen: the add list, each tile's menu, moving and undoing. |
| `site/tiles.js` | What goes in each tile. |
| `site/sums.js` | The sums behind the tiles: candles, movers, the order book, buyers and sellers, trade size. No screen code. |
| `site/ask.js` | Asks Binance for past prices, only what's on the screen, and slows down when told to. |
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
| Price alert | Rings when a price gets where you said, while the page is open. |
| Notes, Where it comes from, Every change | Your own words, the three sources side by side, and the full list. |

- **It's kept in the browser** (`localStorage`), on that one device. Nothing about it is sent anywhere. Safari clears it
  after a week without a visit, unless the page is on the home screen.
- **A new kind of tile** needs an entry in `KINDS` (`grid.js`) and a function of the same name in `tiles.js`. The add
  list, the sizes and the tests pick it up from there: one test draws every kind at every size on a small phone.
- **Up to 24 tiles, on up to 11 markets of their own.** That's as many as Vembit's stream takes along with the ticker.
- **A tile only works while it can be seen**, apart from alerts and the Jumps bell.
- **Trade size counts your whole balance as the backing**, because that's how Vembit does it. Without a stop, one trade
  can take everything, and the tile says at what price.

**Jumps isn't a promise.** On three separate years of prices, $100 ended at $85, $226 and $683 after fees, a fifth of it
on each trade. The rule was picked on some of those same prices, so expect worse (`haul/README.md`). The tile says this.

## How it behaves

- **It only asks for what it shows:** the markets in the ticker, the last few you picked, and any tile pinned to one. The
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

Haul links to it from its price row once the address is in `haul/prices-url.js`. That file is empty here, because this
repo is public, and filled in only in the live copy of Haul.
