# Haul

A trading game for a phone, run as a private claude.ai page. It starts with play money. Its owner can turn on real
money in the page, which then trades the owner's own Vembit account through the owner's own connector. The page can't
move money in or out of Vembit.

| File | What |
|---|---|
| `core.js` | The rules: goals, trades at any leverage, fees, stops and honest odds. Pure functions. |
| `team.js` | The team's two ideas (below), its sizes and its limits. |
| `engine.js` | Steps through every finished quarter-hour in order and says when the team gets in or out. |
| `desk.js` | What happens in the account when it does, and the reasons each trade shows. |
| `real.js` | Real money. The only file that asks Vembit to do anything. An order is sent once and never resent. |
| `pit.js` | Forty small play-money traders to watch. |
| `ladder.js`, `hot.js` | What a gain would buy, and the starter shop list. |
| `app.js`, `index.html` | The page. |
| `prices/` | A separate page with real-time prices to the millisecond and a grid of trading tiles. It has its own README. |
| `link.js` | What the apps hand each other, in links. `prices/site/` and `../trading/` have copies, and a test checks they match. |
| `prices-url.js` | Where that page is online, and the ids of Haul and the Trading Desk. Empty here, and then there's no link. Only the live copy has them filled in. |

Tests: `node --test haul/test/*.test.cjs`. The page tests need Playwright and are skipped without it.

## The team's two ideas

- **Jumps.** A lone coin that jumps while the rest of the market is calm usually gives some of it back. Two traders sell
  the jump short and buy back in three pieces, with a stop at three times the jump and eight hours at most.
- **Breakouts.** A price that breaks every high or low of the last few days sometimes keeps going. The other two go with
  it and let a stop follow, for ten days at most.

The team never uses more than 10x. When the bank is 10% under its best, bets are cut in half.

## Checking prices

The page checks prices every 30 seconds by itself, and always once more right before an order goes. **Watch closely**
checks every three seconds or so for one minute, when it's tapped, with or without a trade open. Vembit answers 120
questions a minute, for everything on your account together. The team stops at 100, which leaves room for orders, your own
taps and the Trading Desk. Just after each quarter-hour it needs nearly all of its share, so then the button waits and says
so. A page inside Claude can't hold a live stream. That's what the price window (`prices/`) is for.

## Haul and the price window

**Real-time prices** under the market's name, and **See them in real time** on the Live page, open the price window. It gets
the market, your whole balance, every open trade (yours, the team's and ones opened outside Haul) and what each market has
been seen to cost. So it can show what each trade is worth as the price moves, by the same sums Haul uses.

A trade sized up there comes back with **Fill in Haul's ticket**. Haul picks the market, opens the order ticket and fills in
the way, the share of your balance, the leverage and the stop. The target goes twice as far away as the stop, the same as in
Haul's own suggestions. **It never places it.** You check it, change what you like and tap the button.

- **It waits for your account**, because the amount is a share of what you have right now.
- **Your leverage limit still counts.** It says so when it had to lower the leverage.
- **If the price has gone past that stop**, it says so and puts in Haul's own.
- **If Haul opens without it**, copy the link in the price window and paste it in the amount box.
- **Everything goes after the `#` of an address**, which a browser doesn't send to any site. The balance and the trades stay
  between Haul and the device that opened the link. No key or password is ever in it.

An order still on its way in or out isn't in the link. The window can't see what happens after it was opened, so tap
**Real-time prices** again for the latest.

## Inside the Trading Desk

The Trading Desk (`../trading`) has Haul on a tab of its own. It's this same page and the same account, so what you do in
one place is there in the other.

- **A trade sized up in the price window** goes to whichever app opened the window last. If that's the Trading Desk, it
  passes the trade on, and Haul fills in its ticket the same way. It takes one only once, and only if it's under two
  minutes old.
- **On its own,** Haul has a link to the Trading Desk next to **Real-time prices**. Inside it, that link isn't there.
- **Open twice at once,** a trade by the team still goes in only once: both copies give the order the same name
  (`idOf` in `real.js`), and Vembit opens a name only once. They do share Vembit's 120 answers a minute, so both are slower.

## What a trade costs

On the big coins, Vembit takes 0.02% of the full size the moment a trade opens and the same again when it closes. The order
ticket shows two things that follow from that:

- **The price has to move 0.04% just to pay for the trade.** That distance is the same at any leverage.
- **The fee's share of what you put in grows with leverage:** 0.4% at 10x, 4% at 100x, 40% at 1000x.

**Many small coins cost more.** They have no fee. Vembit has one price to buy at and a lower one to sell at, and the gap
between the two is what a trade costs. Each market has its own, it can be several times the fee, and Vembit only shows it
as you order. With real money, Haul remembers the gap on every market you've traded and counts it in the ticket, the stop
and the wipe-out price. On a coin you haven't traded yet it counts the usual fee and says it may be more.

With real money, a trade's result has everything Vembit takes off it from the first second, both ways (`Real.cost` in
`real.js`). It can say a little less than Vembit's own screen, which leaves the fees out until the end.

Here is what that does to short trades. Bitcoin, one-minute prices, December 1, 2025 to December 25, 2026, picking up or
down with a coin flip:

| Held for | Makes money after the fee | The fee, as a share of the average move |
|---|---|---|
| 1 minute | 17 times in 100 | 99% |
| 5 minutes | 31 | 43% |
| 15 minutes | 38 | 25% |
| 1 hour | 44 | 13% |
| 4 hours | 47 | 6% |

## 20% of the balance on every trade

The **20%** button on the order ticket puts a fifth of the whole balance on a trade and keeps to it as the balance moves.
This is what a fifth on every trade did with the jump trades, the team's short ones. Each year starts with $100. Costs are
Vembit's fee plus 0.05% for getting a slightly worse price. "Worst drop" is the furthest the balance fell from its best.

**Up to five trades at once**

| Leverage | Dec 2023 to Dec 2024 | Dec 2024 to Dec 2025 | Dec 2025 to Dec 2026 | Worst drop in each year |
|---|---|---|---|---|
| None | $85 | $226 | $683 | 21%, 20%, 45% |
| 2x | $70 | $434 | $2,434 | 39%, 37%, 72% |
| 3x | $56 | $610 | $3,921 | 54%, 53%, 78% |
| 5x | $42 | $101 | $16 | 66%, 85%, 97% |
| 10x | $9 | $47 | $0 | 94%, 93%, 100% |

**One trade at a time**

| Leverage | Dec 2023 to Dec 2024 | Dec 2024 to Dec 2025 | Dec 2025 to Dec 2026 | Worst drop in each year |
|---|---|---|---|---|
| None | $92 | $232 | $531 | 20%, 21%, 30% |
| 2x | $82 | $479 | $2,077 | 37%, 40%, 53% |
| 3x | $70 | $872 | $6,444 | 52%, 55%, 70% |
| 5x | $53 | $245 | $36 | 59%, 77%, 91% |

**Getting out sooner** (no leverage, up to five at once)

| Longest hold | Dec 2023 to Dec 2024 | Dec 2024 to Dec 2025 | Dec 2025 to Dec 2026 |
|---|---|---|---|
| 15 minutes | $94 | $132 | $211 |
| 1 hour | $94 | $98 | $195 |
| 4 hours | $85 | $148 | $613 |
| 8 hours | $85 | $226 | $683 |

What to take from it:

- A fifth of the balance held up with little or no leverage. At 5x it lost most of the money in two of the three years. At
  10x it lost more than half in all three.
- **Every version lost money in the first year,** even though about two trades in three won.
- Getting out sooner made less. These jumps need hours to come back.
- The rule was picked on some of these same prices, so real results should be expected to be worse than the tables.

**Small balances.** Vembit's smallest coin trade is $2, so a fifth needs $10. A jump goes in as three pieces of at least
$2 each, so the team needs about $18 for one, and $30 before three pieces are an even fifth. One piece in place of three,
buying back at half the jump, did about as well: $94, $241 and $674, with worst drops of 18%, 20% and 38%. The team
doesn't do that today.
