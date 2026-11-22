# Welcome to Carcass

Thanks for being one of our first customers. Carcass gives you a crew of 13 AI agents that work
like a small company: a boss (Atlas), five department leads, and their workers. They research,
build products, write marketing and track money, and nothing real happens without your OK.

Pick one of the three ways to run it. Most people start with option A.

## A. Run it in Claude (easiest, about 5 minutes)

You need a Claude account.
1. Open a new chat in Claude.
2. Upload `carcass-station.html` from this kit.
3. Paste this message:

   > Publish carcass-station.html as an artifact, unchanged, with these capabilities:
   > db (read "view", write "admin"), sample, downloads, user, and mcp with TinyFish
   > (search, fetch_content, run_web_automation), ElevenLabs (creative_list_voices,
   > creative_generate_speech, creative_get_flow_run_status), Google Drive (search_files,
   > read_file_content, create_file), vidIQ (vidiq_keyword_research, vidiq_trending_videos),
   > Astral (astral_broker_accounts_list, astral_broker_connect_start, astral_order_preview,
   > astral_order_submit, astral_order_cancel) and Claude Docs (batch).

4. Open the link Claude gives you. That is your station.

Connectors you haven't connected in Claude simply show as "not connected". The station works
without them.

## B. Run it on your own server (no Claude account needed)

You need an Anthropic API key from console.anthropic.com. You pay Anthropic for what the agents
use; the station's daily limits keep that in check.

**On Render (no coding):**
1. Put this folder in a new private GitHub repository.
2. In Render, choose New, then Blueprint, and pick that repository. `render.yaml` sets it up.
3. Render asks for `ANTHROPIC_API_KEY`: paste your key. It also creates your password
   (`CARCASS_OWNER_TOKEN`) automatically.
4. When it's live, copy that password from the app's Environment tab in Render, open
   `https://<your-app>.onrender.com/station` and sign in with it.

**On your own computer:**
1. Install uv from astral.sh/uv.
2. In this folder, run:
   ```
   uv sync
   ANTHROPIC_API_KEY=your-key CARCASS_OWNER_TOKEN=your-password uv run uvicorn carcass.app:app --port 8787
   ```
3. Open http://localhost:8787/station and sign in.

On your own server, the database, agents, web search, page reading and downloads all work.
Voiceovers, browser actions, Google Drive, vidIQ, Astral and Claude Docs need option A.

## C. Your first 10 minutes in the station

1. **Hire the crew:** on the Station tab, press the button to install your crew. All 13 agents appear in the 3D office.
2. **Set your mode:** start in **Survival**. It's the cheapest, with only Atlas and the five leads working. Switch to Momentum once you like the results.
3. **Give Atlas the first job:** it's already typed in. Press run and Atlas plans the work and hands it out.
4. **Check the Inbox:** every agent reports what it did, what went wrong and any questions, and you answer there.
5. **Approve or deny:** anything that spends money or touches the outside world waits in Approvals.
6. **Make it yours:** open Customize for themes and colours, and the Armory to equip agents with tools.

`ROSTER.md` explains every agent and setting in plain words.

## Staying safe and in budget

- Agents never buy, pay, sign up, post publicly or message people without your approval.
- Web access starts read-only. "Full access" asks you to accept the risks first.
- Use Survival mode and "Lean prompts" to keep AI costs low.
- On your own server, daily spending stops at $10 per workspace by default (`CARCASS_DAILY_CAP_USD`).

## What's in this kit

| File | What it is |
|---|---|
| `START-HERE.md` | This guide |
| `carcass-station.html` | The station (for option A) |
| `ROSTER.md` | Your team, explained |
| `carcass/`, `live/`, `pyproject.toml`, `uv.lock`, `Dockerfile`, `render.yaml`, `fly.toml` | The server (for option B) |
| `README.md` | Every server setting |
| `LICENSE.md` | Your licence to use Carcass |
