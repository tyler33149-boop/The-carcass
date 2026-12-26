# Real-time prices

A web page that shows one market's price each time it changes, stamped to the millisecond, with how late the price was when
it arrived. Coins come from three places at once (Vembit, Binance and Coinbase), and you tap the one to show. Everything
else Vembit lists, gold and currencies included, comes from Vembit.

It only shows prices. It has no key and no account, and it can't place a trade.

| File | What |
|---|---|
| `site/feed.js` | Reads each source, works out delays, keeps the last few minutes, and knows how far a price must move to cover the fee. No screen code. |
| `site/page.js`, `index.html`, `page.css` | The page. |
| `site/names.js` | What each market is called, and what it's called at Binance and Coinbase. |
| `netlify/edge-functions/stream.js` | The relay. Vembit streams prices to anyone, but not straight into another web page, so the page asks its own address and this passes the stream through. |
| `netlify.toml` | Where the files are, and what the page is allowed to talk to. |
| `serve.cjs` | Runs all of it on this computer, relay included. |

```bash
node haul/prices/serve.cjs 8080
node --test haul/prices/test/*.test.cjs
```

## How it behaves

- **It only asks for what it shows:** the markets in the ticker and the last few you picked. For 13 markets that's about
  4 MB an hour. The full list would be about 20 MB.
- **It stops by itself** when the page is out of sight, and after an hour with nobody touching it. A tap carries on.
- **If Vembit goes quiet** for three seconds, it says so, shows Binance's price, and goes back when Vembit returns.
- **Delays** are worked out against the site's own clock, because a phone's can be off by seconds.

Measured on December 26, 2026 from a data centre: Bitcoin took about 120 ms from Vembit, 75 to 87 ms from Binance and 10
to 50 ms from Coinbase. A phone adds its own connection to that. Vembit's price runs about a fifth of a second behind
Binance's.

**Don't trade on that gap.** Vembit's terms don't allow using delays in its prices, and it can cancel those trades and
close the account. The page says so, and it gives no signal from it.

## Putting it online

It's made for Netlify: publish this folder as it is. `netlify.toml` does the rest. A new site needs the owner's yes
first, because it shares the monthly allowance with every other site on that account.
