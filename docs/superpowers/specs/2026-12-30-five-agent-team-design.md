# Five agents, and trading through the customer's own account

Approved by the owner on 30 December 2026, with Vembit trading included from the start. Private preview only.

## Why

The first crew had 39 agents. In the watched session 12 of them finished anything, 19 of 30 finished jobs were agents
talking to each other, and the owner's game was never playable. The owner wants a team that understands what it is told
and finishes things.

## What it is

A new page, `live/carcass-team.html`, built from `live/team/`. It uses the same files, sales and database as the
old page and leaves the old crew's records alone.

- **Five agents.** Atlas listens and plans. Builder makes things. Researcher finds facts. Checker tests finished work once.
  Trader looks at markets and prepares trades.
- **No middlemen.** Whoever does a job reads the owner's exact words, stored word for word on the job. Atlas's brief comes
  second, and where they disagree the owner's words win. No agent can hand work to another agent.
- **Said back first.** Each job opens with the agent saying what it understood, shown to the owner. More than one job, or
  anything unclear, waits for the owner's yes. An agent that can't start without an answer asks once and the job waits.
- **One job at a time, finished.** A job counts as done only when there is a file to open or play, a prepared trade, or (Trader
  only) an answer. Checker runs a page for real, compares it with the owner's words, and sends it back once at most.
- **Nothing starts by itself.** Work comes from the owner: a message, a yes to a week's plan, or a button.
- **Four screens:** Home, Work, Trading, Money.

## Trading

- **One socket, one plug per platform.** `trade.js` holds the rules and knows no platform. `plug-vembit.js` translates.
  Another platform is another plug, added after its rules are checked.
- **Each customer uses their own Vembit connection.** Carcass holds no keys and no money.
- **Only a tap places an order.** The page accepts a real click by a person and nothing else. Agents get reading tools and
  `prepare_trade`, which fills in a ticket. There is no agent tool that places, closes or changes anything.
- **Every order has a stop**, and is checked against the customer's own limits (loss per trade, borrowing, loss per day).
- **The ticket says it in plain words:** what they put up, what it controls, what they lose at the stop, what they make at the
  target, and that a fast market can jump the stop and take more than they put up.
- **An order is sent once.** Prices and the account are read again at the tap; if the price has moved, the customer looks again.
  A lost answer is never sent again: the app reads the account and says what it found, or that it can't tell.
- The owner's own Vembit bots are not touched. No automatic trading for customers.

## Ways considered

1. **Switch the old machinery off inside the old page.** Quickest, but 2 MB of code stays underneath and every old timer is one
   mistake away from starting work. More moving parts, which is the complaint.
2. **A small new page on the same data (chosen).** The files and sales carry over, the old page stays whole as the way back,
   and there is little enough code to read in one sitting. Cost: older extras are left behind until wanted.
3. **Move everything to the server.** Best in the long run (it works with the page closed) but costs money each month, and the
   owner hasn't agreed to that.

## Left out for now

The 3D world, departments, credits and shares, playbooks, art and web studios, roof takeoff tools, Google Drive and vidIQ lookups,
paper trading, other trading platforms, limit orders (existing ones are shown and can be cancelled). All stay in the old page or for later.
