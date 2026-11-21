# Launch Carcass: copy, paste, go

Everything below is in order. Each grey box is something to copy.
Total time: about 15 minutes. Running cost: Render ~$7-8/month + whatever your agents use in AI.

---

## 1. Get your Claude API key (3 min)

1. Go to **console.anthropic.com** and sign in.
2. **Settings -> Billing**: add $10-20 of credit.
3. **Settings -> API keys -> Create key**. Name it `carcass`. Copy the key (starts with `sk-ant-`).
   Keep it somewhere private. You'll paste it once, in step 2.

## 2. Put it online with Render (7 min)

1. Go to **render.com** and sign up with GitHub (this connects your repos).
2. Click **New +** -> **Blueprint**.
3. Pick the repo **the-carcass**, branch **main**. Render reads `render.yaml` and shows one service: `carcass`.
4. It asks for `ANTHROPIC_API_KEY`: paste your key from step 1.
5. Click **Apply** (or **Deploy Blueprint**). Wait for it to say **Live** (3-5 minutes).

## 3. Get your login (1 min)

1. In Render, open the **carcass** service -> **Environment**.
2. Find `CARCASS_OWNER_TOKEN` and click the eye icon. Copy it. **This is your password.** Save it.
3. At the top of the service page, click your site address (looks like `https://carcass-xxxx.onrender.com`).
4. Paste the token into the sign-in box. Done: you're in.

Your crew is already installed: **Scout, Scribe, Clerk, Market Analyst, Product Smith and Atlas**
(the Business Architect).

## 4. Give Atlas its first job (1 min)

Open **Station**, find **Atlas**, paste this into its box, press **Send task**:

```
Build me a small online business that can make its first sale within 7 days, using free channels first.

Start with the "AI Agent Starter Kit" idea: a downloadable kit (setup guide, ready-made agent
skill files, workflow recipes, cost cheat sheet, prompt pack) for people who watch AI-agent
videos and want their own setup. If your research shows a better niche with clear evidence of
paying demand, tell me and propose it instead.

Do this:
1. Have Market Analyst check demand, 3-5 competitors and pricing. Pick the price.
2. Write the offer to memory: one buyer, one promise, one price.
3. Have Product Smith write the full kit contents (real content, no placeholders).
4. Have Scribe write the sales page and 5 short-video scripts.
5. Make a 7-day launch plan using free channels (TikTok/Reels/Shorts, Reddit, a free GitHub sample).
6. Ask my approval for anything I need to do in the real world (accounts, posting, payments).

Post every deliverable to the board. Finish with a status update and my next 3 actions.
```

Watch the **Board** tab fill up. Anything that needs you appears in **Approvals** (the orange badge).

## 5. Make it run every day by itself (1 min)

In **Station**, paste this into **Atlas**'s box, then press **Repeat...** and enter `24`:

```
Daily business review. Read the board and your memory. Check what moved since yesterday:
approvals I decided, sales I logged, deliverables your crew posted. Pick the 1-3 most valuable
actions for today, delegate them, and post a short status: what happened, money in vs AI cost,
what you need from me.
```

Optional, also with **Repeat...** `24`, on **Clerk**:

```
Write my morning brief from the board: decisions waiting on me first, then what the crew did
yesterday, then today's plan. 5 bullets max.
```

When you make a sale, go to **Money -> Log revenue** so Atlas can see it.

## 6. Later: let other people pay you (optional, 10 min)

Only when you want strangers to sign up and buy credits:

1. Create a **Stripe** account (stripe.com) and finish activation.
2. Stripe -> **Developers -> API keys**: copy the **Secret key** (`sk_live_...`).
3. Stripe -> **Developers -> Webhooks -> Add endpoint**:
   - Endpoint URL: `https://YOUR-SITE.onrender.com/api/stripe/webhook`
   - Events: `checkout.session.completed` and `checkout.session.async_payment_succeeded`
   - Copy its **Signing secret** (`whsec_...`).
4. Render -> carcass -> **Environment** -> add:

```
STRIPE_SECRET_KEY = sk_live_...
STRIPE_WEBHOOK_SECRET = whsec_...
CARCASS_OPEN_SIGNUP = 1
CARCASS_SIGNUP_CODE = your-invite-code    # optional: keeps strangers out until you are ready
```

5. Save (Render restarts it). New users sign up from the login page with an email, get 50 free
   credits ($0.50), and buy packs ($5 / $20 / $50) in **Money**. You earn the 1.5x markup on their
   AI use plus whatever they spend on agents. You see everyone under **Money -> Workspaces**.

Before you post the sign-up link anywhere public, know the three limits that protect your API
bill: `CARCASS_SIGNUPS_PER_IP_HOUR` (3), `CARCASS_SIGNUPS_PER_DAY` (20) and
`CARCASS_PLATFORM_CAP_USD` ($50/day, all workspaces). If a customer ever loses their token, you
reset it for them with `POST /api/admin/workspaces/{id}/token` from your own station. Their data
is untouched; the old token stops working.

---

## If something goes wrong

| Problem | Fix |
|---|---|
| Site says "Sign in with your token" and the token doesn't work | Copy `CARCASS_OWNER_TOKEN` again from Render -> Environment (no spaces). |
| Tasks sit in the queue | Check Render -> Logs. "authentication" = wrong API key; "credit balance" = top up at console.anthropic.com. |
| "Spent today" hit the cap | It resets at midnight UTC. Raise it with `CARCASS_DAILY_CAP_USD` in Render -> Environment. |
| Want to stop everything | Press **Pause** on each agent, or suspend the service in Render. |

Safety rails that are always on: $10/day per workspace, $50/day across the site, $1 per run
($3 for Atlas), max 12 steps per run, agents can't spend money, create accounts or message
anyone. They ask you first.
