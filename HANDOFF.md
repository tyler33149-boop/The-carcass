# Carcass handoff: how to keep using this without the original chat

This zip holds the whole Carcass project. Keep a copy somewhere safe, for example cloud
storage, a USB drive or email to yourself.

## What's inside

| Path | What it is |
|---|---|
| `live/carcass-live.html` | The live station page (3D office, crew, Armory, approvals, money tab, voiceovers, full web access) |
| `carcass/` | The Python server: agents, marketplace, credits, schedules, approvals, offline mode |
| `cloudflare/`, `render.yaml`, `fly.toml`, `Dockerfile` | Ready-made deployment configs |
| `LAUNCH.md`, `OFFLINE.md`, `CLOUDFLARE.md` | Step-by-step deployment guides |
| `IP.md`, `LICENSE` | Your ownership record and proprietary licence |
| `tests/` | Automated tests (`uv run pytest`) |

## Option 1: put the live page back into any Claude chat

The live page runs inside claude.ai as an artifact.
1. Start a new chat in Claude (Claude Code on the web, or a chat with artifacts).
2. Upload `live/carcass-live.html`, or attach this zip.
3. Paste the prompt below.

> Publish `live/carcass-live.html` as an artifact, unchanged. Give it these capabilities:
> db (rules: read "view", write "admin"), sample, downloads, user, and mcp with these servers:
> TinyFish (search, fetch_content, run_web_automation);
> Astral (astral_broker_accounts_list, astral_broker_connect_start, astral_order_preview, astral_order_submit, astral_order_cancel);
> Google Drive (search_files, read_file_content, create_file);
> vidIQ (vidiq_keyword_research, vidiq_trending_videos);
> ElevenLabs (creative_list_voices, creative_generate_speech, creative_get_flow_run_status);
> Claude Docs (batch).
> Then read `HANDOFF.md`, `live/README.md` and `IP.md` so you know the project.

The new artifact gets a new link and starts with an empty crew, because the old artifact's data
stays with the old link. The original keeps working at
https://claude.ai/artifact/S8K6iQNmKHm79ayykzm9q2 for as long as your account can open it.

## Option 2: deploy the server to a hosting site

The Python server runs anywhere that runs Docker or Python 3.13. The guides are in `LAUNCH.md`.
- **Render:** connect the repo, or upload this folder to a new GitHub repo. `render.yaml` sets everything up.
- **Fly.io:** `fly launch` using `fly.toml`.
- **Your own computer:** install uv, then run `uv sync` and `uv run uvicorn carcass.app:app --port 8787`.

You need your own Anthropic API key (`ANTHROPIC_API_KEY`). Set `CARCASS_OWNER_TOKEN` to a long
password before putting it online. All settings are in `README.md`.

The server is the earlier build of Carcass. It has the agents, marketplace, credits, schedules
and approvals, but not everything in the live page (the 3D office, Armory and the latest tools).

## Not built yet: the live page on your own server

The live page needs claude.ai's runtime for its database, Claude access and connectors. The plan
for running it on the Python server is designed but not written:
- a small script that stands in for claude.ai's runtime
- a server-side document store
- a model proxy that uses your API key
- web search and page reading

To continue in any Claude chat or coding assistant, give it this zip and say:

> Read `HANDOFF.md`. Build the standalone station: serve `live/carcass-live.html` at `/station`
> from the FastAPI server, with `carcass/static/station-runtime.js` defining `window.claude.use()`.
> It must provide db (SQLite doc store per workspace, polling for changes, Firestore-style set,
> update and delete), sample (a browser-side tool loop through a `/api/station/messages` proxy:
> quick tier is claude-haiku-5-5, default is claude-sonnet-5-5, complex is claude-opus-5-5),
> TinyFish search and fetch_content equivalents, downloads and user. Reuse the existing token
> auth and daily spend caps.

## GitHub

Everything is also on GitHub in the private repo `tyler33149-boop/The-carcass`, on branch
`claude/autonomous-money-setup-jylp2g`. It is not merged into `main` yet.
