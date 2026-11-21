# What AI agents actually cost (November 2026)

Prices are Anthropic's published rates per million tokens. Everything below is real arithmetic,
not a guess: input price × tokens in, plus output price × tokens out.

| Model | Input | Output | Use it for |
|---|---|---|---|
| Claude Opus 5.5 | $4.00 | $20.00 | hard planning, long agent runs |
| Claude Sonnet 5.5 | $2.00 | $10.00 | most agent work |
| Claude Haiku 5.5 | $0.10 | $0.50 | briefs, sorting, routing |

Web search adds about $0.01 per search on top.

## The three numbers that matter

**A daily brief** (Haiku, 3 turns, ~6k in / 800 out per turn): **$0.003**. Run it every morning
for a month and you have spent about nine cents.

**A research task** (Sonnet, 5 turns, ~8k in / 1k out per turn, 3 searches): **$0.13**. That is a
real deliverable with sources for a dime.

**A full business plan** (Opus, 12 turns, ~12k in / 1.5k out per turn): **$0.94**. This is the
expensive one, and it is still under a dollar.

## Why agents feel expensive anyway

Three ways people burn money without noticing:

1. **Long context, every turn.** The whole conversation is re-sent each turn. Turn 12 costs far
   more than turn 1. Cap turns (`CARCASS_MAX_TURNS`) and cap the run budget (`CARCASS_RUN_CAP_USD`).
2. **Cache misses.** Reordering the system prompt on every call throws away the cache and pays full
   input price for text you already sent.
3. **Web search in a loop.** Eight searches per run is $0.08. An agent that researches "just one
   more source" forever is the classic runaway.

## The rule of thumb

Set the per-run cap to about 10x your expected run cost. If a run normally costs $0.10, cap it at
$1.00 and you will never be surprised. Then set the daily cap to whatever you can lose in a day
without caring, because that is exactly what an abuse attempt will cost you.

## What this means if you resell agent time

Charge at 1.5x cost and a heavy Opus run bills at about 135 credits ($1.35) against $0.90 of real
spend. The margin is thin on tokens and healthy on agents and skills, which is why marketplaces
price the agent, not the token.
