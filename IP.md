# Carcass intellectual property register

**Confidential. Keep this file in the private repository: it describes unreleased inventions.**

This is a working record of what Carcass owns, how each part is protected, and the dated
evidence behind it. It is not legal advice. Have an IP attorney review it before you file
anything, sign a sale, or license Carcass to a business.

## Owner

The copyright holder is currently named as `tyler33149-boop`, the GitHub account that owns
this repository. Replace that with your legal name in `LICENSE`, this file and the notices.
If you form a company to sell Carcass, sign a short written IP assignment that moves
everything listed here to the company. Buyers and investors will ask for it.

## What Carcass consists of

| Asset | Where it lives | Main protection |
|---|---|---|
| Live station page (3D office, crew, Armory, approvals, money tab, themes) | `live/carcass-live.html` | Copyright, trade secret |
| Server: agents, marketplace, credits, schedules, approvals, offline mode | `carcass/` | Copyright, trade secret |
| Agent prompts, job descriptions, standing orders, logic packs | inside the page and `carcass/catalog.py` | Trade secret, copyright |
| Skill files | `carcass/skills/` | Trade secret, copyright |
| Visual design: 14 themes, loadouts, HUD effects, office and city scenes, icons | page CSS and scene code, `carcass/icons.py` | Copyright |
| Launch playbook and free sample | `launch/`, `LAUNCH.md` | Copyright (the free sample is shared on purpose) |
| The name "Carcass" | everywhere | Trademark (after a clearance search, below) |
| The system ideas listed under Patents | the code above | Patent (optional, time-sensitive) |

## Dated evidence

| Date | Evidence |
|---|---|
| 2026-10-11 | Repository created, private |
| 2026-11-21 | First Carcass server build committed (`ee971ff`), followed the same day by accounts, Stripe credits, schedules and hosting |
| 2026-11-22 | Live station page committed (`c3e691c`); Armory and customization (`591130c`); ElevenLabs voiceovers, full web access and six new agent tools (`91c82c4`) |

The git history on GitHub and the artifact's version history on claude.ai are timestamped
records of what existed when. Keep both. Don't rewrite or squash this repository's history.

Also keep evidence of your own creative direction: your Base44 prototype, your written
requests and specifications (including your Claude conversations), sketches and notes. See
the next section for why this matters.

## 1. Copyright

Copyright exists automatically once original work is written down; nothing has to be filed.
It protects the expression (the code, text and artwork), not the underlying ideas, so it
stops copying but not someone building a similar product from scratch.

**Done:**
- a proprietary `LICENSE`
- copyright notices in the README files, the server package and the live page (in its source and at the bottom of the screen)

**AI-assisted code.** Much of Carcass was written with an AI assistant. In the United States,
copyright covers human authorship. Material an AI generated without meaningful human
creative control may not be protected, and a registration application has to disclose
AI-generated material and claim only the human-authored parts. Your selection and
arrangement of features, your design decisions, your edits and your own writing do count.
Other countries treat this differently. Because the copyright layer may be thinner than
usual, the trade secret, trademark and contract protections below carry more of the weight.

**Recommended before selling in the US:** register the software with the US Copyright Office.
- Registration is required before you can sue over a US work.
- Statutory damages and attorney's fees are only available if you registered before the infringement began, or within three months of first publication.
- The deposit for software can be identifying portions of the code, with trade secret parts blocked out.

## 2. Trade secrets

A trade secret is protected for as long as you keep it secret and take reasonable steps to do
so. Carcass's secrets are:
- the agent prompts and job descriptions
- the operating-mode and model-routing logic
- the safety rules
- the skill files and logic packs
- the launch playbook

**Already in place:** this repository is private.

**Exposure to fix:** the claude.ai artifact is shared as "Anyone with the link", and anyone who
opens it can read the page's full source, prompts included. Treat that link as public.
- Switch the artifact's sharing off (page menu, Share) except when you are demoing.
- For customers, use the self-hosted server build, which keeps the logic on your machine.

**Other reasonable steps:**
- Keep repository collaborators to the minimum, and remove access nobody uses.
- Have testers, contractors and anyone who contributes sign an NDA, plus an IP assignment for anything they create.
- Give customers a licence (terms of service or an end-user licence), never ownership of the code.

## 3. Trademark

Trademark rights protect the name buyers know you by. They are strongest when registered,
which is done per country and per class of goods: software is usually Class 9 (downloadable
software) and Class 42 (software as a service).

**Caution:** "Carcass" is already widely known as the name of a long-running metal band, and
other businesses may use it too. Before you spend on branding, run a clearance search, or have
an attorney run one, in each market you will sell in:
- USPTO Trademark Search (United States)
- CIPO (Canada)
- UKIPO (United Kingdom)
- EUIPO (European Union)

If the name is crowded in software, rename early, while it is cheap. A coined, distinctive
name is easier to register and to defend than a common word.

You can use ™ after a name you are claiming without registering it. Use ® only once the mark
is registered.

## 4. Patents (optional, time-sensitive)

Software patents are possible, but hard to get and expensive. A claim must be more than an
abstract idea, and it must be new and non-obvious. Get a patent attorney's view on whether
any of the following is worth pursuing.

**Timing.** Public disclosure starts a clock.
- In the US you have one year from your own first public disclosure to file.
- Many other countries require filing before any public disclosure at all.
- The live page has been reachable by anyone with its link; the artifact's version history shows the first date.
- A US provisional application secures a filing date for 12 months at a fraction of the cost of a full application.

If you want patent protection anywhere, talk to an attorney soon.

**Candidates to discuss.** These are described as systems, not as claims:
1. **Risk-tiered autonomy for AI agent crews.** Web access comes in escalating levels (approved sites, open read-only, full access).
   - Full access only turns on after the owner explicitly acknowledges the risks.
   - Every real-world browser action goes through an owner approval queue, unless the owner also enables an auto mode.
   - Even in auto mode, a goal classifier forces approval for purchases, payments, credentials, sign-ups and public posting.
   - Private network addresses are always refused.
2. **Exactly-once paid generation through approvals.** Approving a request triggers a single execution of a credit-spending generation, such as a voiceover.
   - It polls status until the job completes.
   - It never automatically retries.
   - It delivers the result back to the requesting agent as a new task.
3. **Budget-aware model routing for a crew.** Each agent's model tier is chosen automatically from three inputs: the company's operating mode (Survival, Momentum or Dominion), the agent's role, and an optional per-agent override.
   - It is combined with lean context packing and a bounded number of continuations, so the crew works well on smaller AI subscriptions.
4. **Equippable capability lockers.** Per-agent ability grants decide which tools a model is offered.
   - A pre-flight check matches each agent's job to the abilities and connectors it needs.
   - Installable logic packs add skills.

In the US, a design patent can also protect a specific screen design. That is worth it only if
the look itself is what customers pay for.

## 5. Selling or licensing Carcass

A buyer or licensee will ask for:
- proof of ownership: this register, the git history, and signed IP assignments from anyone who contributed
- a list of third-party components and their licences (below)
- your terms of service, and any customer data obligations

Features inspired by your earlier Base44 prototype were rewritten for this codebase. If you
also plan to sell that prototype, check Base44's terms for what you own there.

## Third-party components (not owned by Carcass)

All of these allow commercial use under their licences. Keep their notices if you ever
bundle them.

| Component | Used for | Licence |
|---|---|---|
| three.js r128 (with OrbitControls) | 3D office and city | MIT |
| pptxgenjs 3.12.0 | PowerPoint export | MIT |
| SheetJS xlsx 0.18.5 | Excel export | Apache-2.0 |
| jsPDF 2.5.1 | PDF export | MIT |
| docx 8.5.0 | Word export | MIT |
| Space Grotesk, Inter, JetBrains Mono (Google Fonts) | Type | SIL Open Font License |
| FastAPI, anthropic, stripe | Server | MIT |
| Uvicorn, httpx | Server | BSD-3-Clause |
| boto3 | Backups | Apache-2.0 |
| wrangler | Cloudflare deploys (development only) | MIT or Apache-2.0 |
| pytest | Tests (development only) | MIT |

Connected services (Anthropic, TinyFish, ElevenLabs, Astral, Google Drive, vidIQ, Stripe and
Cloudflare) are used under their own terms. Customers need their own accounts where those
terms require it.

## Next steps, in order

1. Decide who owns Carcass, you personally or a company. If a company, sign the IP assignment.
2. Run a trademark clearance search on "Carcass" for software, then file in your main market or rename.
3. Keep the artifact link private except for demos. Give customers the self-hosted build.
4. Decide on patents soon, with an attorney, because of the public link.
5. Register the copyright before you start selling, if you sell in the US.
6. Put an NDA and IP assignment in place for testers and contractors, and terms of service for customers.
