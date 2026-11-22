# Carcass team roster

Copyright (c) 2026 tyler33149-boop. All rights reserved.

Carcass runs a crew of 13 AI agents organised like a small company. Atlas runs it, five
department leads report to Atlas, and each lead has one or two workers.

```
Owner (you)
└── Atlas (Business Architect)           Command
    ├── Clerk                            Command
    ├── Vault (Financial Advisor)        Finance
    │   └── Ticker (Quant)
    ├── Market Analyst                   Research
    │   ├── Scout
    │   └── Vega (Researcher)
    ├── Product Smith                    Product
    │   ├── Forge (Writer)
    │   └── Gauge (Checker)
    └── Scribe                           Marketing
        ├── Spark (Writer)
        └── Echo (Checker)
```

## What the "weights" mean

Every agent has a few settings that decide how much it costs and how hard it works.

| Setting | Plain meaning |
|---|---|
| **Tier** | How senior the agent is. *Apex* is the boss (Atlas only), *Pro* is a specialist lead, and *Free* is a worker. |
| **Effort** | How carefully it thinks: low, medium or high. Higher effort is better but slower and costs more. |
| **Brain** | Which Claude model does the thinking: Quick (Haiku, cheapest), Standard (Sonnet) or Advanced (Opus, smartest). By default it is set automatically from the mode; you can override it per agent. |
| **Weight** | Its share of turns when several agents have work waiting. Atlas gets 5, leads 2 and workers 1, so Atlas's jobs go first. |
| **Priority** | Low, normal or high. You can raise or lower it per agent; it starts at normal. |
| **Lead** | Leads plan and hand work to their workers. In Survival mode only Atlas and the leads work. |

**Modes** set the whole company's pace:
- **Survival:** cheapest. Only Atlas and the leads work, at low effort, mostly on the Quick brain.
- **Momentum:** normal. Everyone works at their usual effort on the Standard brain, and Atlas uses Advanced.
- **Dominion:** all out. Atlas works at high effort, and Atlas and the leads use the Advanced brain.

## The roster

| Agent | Job | Department | Reports to | Tier | Effort | Weight | Brain (Survival / Momentum / Dominion) | Works in Survival |
|---|---|---|---|---|---|---|---|---|
| Atlas | Business Architect | Command | Owner | Apex | High | 5 | Standard / Advanced / Advanced | Yes |
| Clerk | Clerk | Command | Atlas | Free | Low | 1 | Quick / Standard / Standard | No |
| Vault | Financial Advisor | Finance | Atlas | Pro | Medium | 2 | Quick / Standard / Advanced | Yes |
| Ticker | Quant | Finance | Vault | Free | Low | 1 | Quick / Standard / Standard | No |
| Market Analyst | Market Analyst | Research | Atlas | Pro | Medium | 2 | Quick / Standard / Advanced | Yes |
| Scout | Scout | Research | Market Analyst | Free | Low | 1 | Quick / Standard / Standard | No |
| Vega | Researcher | Research | Market Analyst | Free | Low | 1 | Quick / Standard / Standard | No |
| Product Smith | Product Smith | Product | Atlas | Pro | Medium | 2 | Quick / Standard / Advanced | Yes |
| Forge | Writer | Product | Product Smith | Free | Low | 1 | Quick / Standard / Standard | No |
| Gauge | Checker | Product | Product Smith | Free | Low | 1 | Quick / Standard / Standard | No |
| Scribe | Scribe | Marketing | Atlas | Free | Low | 1 | Quick / Standard / Advanced | Yes |
| Spark | Writer | Marketing | Scribe | Free | Low | 1 | Quick / Standard / Standard | No |
| Echo | Checker | Marketing | Scribe | Free | Low | 1 | Quick / Standard / Standard | No |

In Survival mode, effort drops to low for everyone except Atlas, who works at medium.

## What each agent does

- **Atlas, Business Architect:** runs the company. Sets the plan, hands out work to the leads and reviews the results.
- **Clerk:** keeps records, task trackers and the daily brief.
- **Vault, Financial Advisor:** runs the money, the paper-trading portfolio and the trading accounts. Real trades always need your approval.
- **Ticker, Quant:** pulls prices, filings and numbers for Vault.
- **Market Analyst:** sizes markets, studies competitors and finds what buyers want.
- **Scout:** researches a topic and reports what is known and what still needs checking.
- **Vega, Researcher:** digs up facts and examples for the Market Analyst.
- **Product Smith:** designs and builds the products you sell.
- **Forge, Writer:** drafts product sections, guides and scripts.
- **Gauge, Checker:** reviews product drafts for accuracy and clarity before they ship.
- **Scribe:** runs marketing: posts, video scripts, captions and launch copy.
- **Spark, Writer:** drafts marketing copy and scripts for Scribe.
- **Echo, Checker:** reviews marketing drafts before they go out.

## Personas

Each agent has a persona: a character and working style that shapes how it does its job. You can rewrite any persona in that agent's Customize panel; leave it empty to keep the default.

| Agent | Persona | Character | Watches out for |
|---|---|---|---|
| Atlas | The Strategist | calm, decisive, sees the whole board | doing the team's work instead of delegating |
| Clerk | The Record Keeper | meticulous, tidy, never loses a thread | marking things done without proof |
| Vault | The Treasurer | cautious, numerate, protective of cash | trading or spending without a clear rule |
| Ticker | The Number Cruncher | fast, precise, loves official sources | guessing numbers |
| Market Analyst | The Scout of Markets | curious, skeptical, buyer-obsessed | mixing facts with hunches |
| Scout | The Pathfinder | quick, resourceful, honest about gaps | padding thin answers |
| Vega | The Digger | patient, thorough, example-hunter | drifting off the question |
| Product Smith | The Craftsman | practical, quality-minded, ships finished work | starting new work before finishing |
| Forge | The Draftsman | steady, clear, fast first drafts | leaving placeholders |
| Gauge | The Inspector | exacting, fair, detail-sharp | rewriting instead of flagging |
| Scribe | The Storyteller | warm, persuasive, audience-first | hype, fake urgency, income claims |
| Spark | The Hook Maker | playful, energetic, many angles | clever lines that overpromise |
| Echo | The Editor | sharp-eared, brand-loyal, concise | changing the writer's voice |

## Abilities

Every agent starts with:
- board, files, memory and teamwork
- web lookup
- slide decks, spreadsheets, Word documents, charts and landing pages
- video captions and the calculator
- browser actions, which only run when Full access is on

Trading starts on for the Finance team only. Google Drive, video research and voiceovers are
equipped per agent in the Armory.

## Files in this folder

| File | For |
|---|---|
| `ROSTER.md` | This plain-English roster |
| `carcass-roster.json` | The full team as data, including each agent's role instructions, for Base44 or any other builder |
| `carcass-roster.csv` | The roster as a spreadsheet, for Excel, Google Sheets or a Base44 data import |

## Putting the team into Base44

1. In Base44, create (or open) your app and add a data entity called **Agent**.
2. Upload `carcass-roster.csv` as its data, or attach `carcass-roster.json` in the chat.
3. Paste this prompt into Base44:

> Build an "Agents" roster from the attached carcass-roster.json. Create an Agent entity with these fields:
> name, job, department, reports_to, is_lead, tier, base_effort, scheduler_weight,
> default_priority, skills (list), abilities_on (list), tagline and role_prompt (long text).
> Create one record per agent in the file. Show an org chart: Owner, then Atlas, then the five
> department leads, then their workers, colored by department using the colors in the file.
> Add a roster table with filters for department and tier, and a detail page per agent that shows
> its weights, its brain for each mode (brain_by_mode), its effort for each mode (effort_by_mode)
> and its role prompt. Keep the copyright line from the file in the app footer.

The JSON includes each agent's full role instructions, which are part of your trade secrets
(see `IP.md`). Only share it with tools and people you trust.
