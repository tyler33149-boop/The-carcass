# The phone console (`/console`)

One screen to run Carcass from an iPhone: talk to the crew, approve requests, price a roof, watch the
trading bots and read finished work. It's a web app on your own Carcass server, so there's no App Store
and no computer needed. The thinking happens on the server, not on the phone.

## Put it on your iPhone

1. Put the server online: follow [CLOUDFLARE.md](../CLOUDFLARE.md).
2. In **Safari** on the iPhone, open `https://<your-address>/console` and sign in with your owner password.
3. Tap **Share**, then **Add to Home Screen**.
4. Open it from the new icon. It may ask you to sign in once more, because iPhone keeps home-screen apps
   separate from Safari.

To talk instead of type, tap the microphone on the iPhone keyboard.

## What each tab does

| Tab | What it does |
|---|---|
| Console | Ask anything, or hand out a job. Requests waiting for your OK sit at the top; it takes two taps to decide one. |
| Crew | Every agent, a box to give each one a job, and the latest jobs. |
| Quotes | Steel roof takeoff and price, from your own price list and rates. Worked out in code, no AI and no cost. |
| Trading | Your Vembit account and bots. View only. |
| Files | Finished work to share or copy, the browser games, and links to the rest of Carcass. |

## First-time setup

- **Quotes:** open the tab, fill in your rates, enter a roof, then fill in the prices it says are missing.
  Both are remembered. The full sheet shows your cost and markup, so don't send it to a customer.
- **Trading (optional):** make a Vembit key **without** the trade scope and add it on the server as the
  secret `CARCASS_VEMBIT_KEY`.
- **AI model (optional):** `CARCASS_CONSOLE_MODEL` picks the Claude model that answers.

## Limits, on purpose

- The console's AI can't approve anything, spend, publish, contact people, mark orders paid, trade or
  change a bot. It has no tool for any of those.
- One message can hand out at most 3 jobs, and every reply counts toward the daily spending caps.
- It talks to the **server's** crew. The crew inside the claude.ai Carcass page is separate, with its own data.
- It needs an internet connection.

## For developers

`carcass/console.py` (API and AI loop), `carcass/static/console.html` (the page), `carcass/trades_store.py`
(prices, rates and jobs, one business each, in the database so backups include them), `tests/test_console.py`.
The reply is written in a background task and the page polls for it, so locking the phone doesn't lose it.

Why a web app and not a native one: a native iPhone app needs a Mac, Linux or Windows computer, Apple's Xcode
download and signing, and would show this same screen. If that changes, [xtool](https://github.com/xtool-org/xtool)
builds iOS apps without a Mac; keep it outside this repo.
