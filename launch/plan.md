# Getting Carcass to first revenue on free channels

The app is now safe to expose. This is the money side: what actually pays, in order of how fast
it can pay, and what each path costs.

## The honest economics

1 credit = 1 cent. Customers' AI usage is charged at cost × 1.5, so you keep about a third of what
they spend on model calls, and 100% of what they spend on agents (an apex agent costs 2,500
credits = $25 with no marginal cost to you).

A typical run, at Anthropic's published prices (Opus 5.5 $4/$20 per M tokens, Sonnet 5.5 $2/$10,
Haiku 5.5 $0.10/$0.50):

| Run | Model | Rough cost to you | Charged to a customer |
|---|---|---|---|
| Daily brief, 3 turns | Haiku 5.5 | ~$0.003 | ~1 credit |
| Research task, 5 turns + 3 searches | Sonnet 5.5 | ~$0.13 | ~20 credits |
| Full business plan, 12 turns | Opus 5.5 | ~$0.90 | ~135 credits |

So a $20 credit pack is roughly 14 heavy Opus runs. That is the real unit of value, and it is
cheap enough that the product has to be sold on outcomes, not on tokens.

## Path A: sell credits on your own station (needs ~$7/mo, not free)

Free traffic, paid hosting. Render starter + 1 GB disk is the cheapest always-on option that keeps
the workers alive; free tiers sleep and stop scheduled runs.

1. Deploy (LAUNCH.md steps 1-3), set `CARCASS_OPEN_SIGNUP=1`.
2. Stripe account (free), two webhook events, paste the two keys.
3. Post where the buyers already are, with a real demo, not an ad.

Realistic first month: 0-5 paying users unless you post consistently. The bottleneck is traffic,
not the product.

## Path B: sell the kit, not the station (free to start, sellable today)

No hosting, no API bill, no waiting. A downloadable kit sold through a free storefront (Gumroad
and Payhip both charge per sale, no monthly fee). The kit is the thing LAUNCH.md already has Atlas
building: setup guide, skill files, workflow recipes, cost cheat sheet, prompt pack.

Price it $19-29. You keep ~90%. It sells to the same people who would never self-host a server.

`launch/free-sample/` has the free teaser: the cost cheat sheet and one skill file. Give those
away to build the list, sell the rest.

## Path C: use the crew for client work (highest dollars per hour, no product needed)

Point the crew at one paid outcome for one business: lead lists with verified emails, competitor
teardowns, a month of content. Charge $300-1,500 per engagement. Your cost is a few dollars of
API. This is the only path that pays this week without an audience, and it needs outbound, which
needs your email account connected.

## The free traffic play (7 days, no ad spend)

Post the result, not the product. "I built a self-hosted agent crew that runs a business while I
sleep, here is the bill" outperforms "check out my SaaS" every time.

- **Day 1-2:** publish the free sample (cost cheat sheet + one skill) as a public page or repo.
  Everything else links here.
- **Day 3:** one short video: screen recording of Atlas posting a real plan to the board, with the
  actual cost on screen. Hook: "this cost me 94 cents."
- **Day 4-5:** post the same story as a text post in two communities that allow it, following each
  one's self-promotion rules exactly (r/ClaudeAI and r/SideProject allow project posts with
  context; most others do not, and getting banned is worse than not posting).
- **Day 6-7:** reply to every comment with the free sample link. Comments are where the sales are.

## What blocks what

| Need | Blocks | Cost |
|---|---|---|
| Anthropic API key | Everything. Nothing runs without it. | ~$10 of credit to start |
| Render account + card | Path A only | $7-8/mo |
| Stripe account | Path A revenue | free, takes a cut |
| Gumroad/Payhip account | Path B revenue | free, takes a cut |
| Email account connected | Path C outreach | free |

Path B and Path C need no hosting and no server. If the goal is money this week, do C while B
sells in the background, and treat A as the slow build.
