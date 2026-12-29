# Deploy Carcass on Cloudflare

Carcass runs on Cloudflare as a **Container** (the same Docker image Render uses) with a small
**Worker** in front that starts it, forwards traffic, and pings it every 10 minutes so agents,
schedules and backups keep running.

Cloudflare wipes a container's disk whenever it restarts or redeploys, so the Worker keeps a copy of
the database in **R2** (Cloudflare's file storage), bucket `carcass-backups`, through its own bucket
binding: no R2 keys to make. The app saves it every 5 minutes and at shutdown and restores it on start,
and if the backup can't be reached it refuses to start empty (so a hiccup can't overwrite your crew).

**No secrets to type into Cloudflare.** The first time you open the site it shows a setup page: pick
the owner password (your login) and paste your Anthropic API key. Do this right after the first deploy:
the first visitor to finish it owns the station, and then the page closes for good. Forgot the
password? Add a `CARCASS_OWNER_TOKEN` secret (step 3) and it replaces it.

**Cost:** Workers Paid plan $5/month (required for Containers) + container time. One `basic`
instance (1 GiB) running all month is roughly $6-7 on top; R2 for a small database is free-tier.
Change `CARCASS_INSTANCE` in `wrangler.jsonc` to `lite` (256 MiB) to halve that, or
`standard-1` if agents feel slow.

Files: `wrangler.jsonc` (config), `cloudflare/src/index.js` (Worker), `Dockerfile` (the app),
`carcass/backup.py` (backup), `carcass/setup_web.py` (first-visit setup).

---

## 1. Turn on Workers Paid and R2 (2 min)

1. dash.cloudflare.com -> **Workers & Pages** -> **Plans** -> subscribe to **Workers Paid** ($5/mo).
2. Left menu -> **R2 Object Storage** -> **Enable R2**, then **Create bucket** named `carcass-backups`.

## 2. Connect the repo (3 min)

1. **Workers & Pages** -> **Create application** -> **Import a repository** -> GitHub ->
   pick **the-carcass**. (Already done if a Worker called `the-carcass` exists.)
2. Project name: `the-carcass` (must match `name` in `wrangler.jsonc`).
3. Branch: `claude/autonomous-money-setup-jylp2g` (where all the latest work is), or `main` once it's merged. Root directory: leave empty (the repo root). Deploy command: `npx wrangler deploy`.

## 2b. Give the build permission to use Containers (2 min)

The token Cloudflare creates for builds can't publish containers by default, so the build fails
with `A request to the Cloudflare API (/accounts/.../containers/me) failed`.

1. Top right avatar -> **My Profile** -> **API Tokens**.
2. Find the token named like **the-carcass build token** (or "Workers Builds") -> **...** -> **Edit**.
3. **Add more** -> **Account** -> **Containers** -> **Edit**. (While you're there, make sure
   **Workers Scripts: Edit**, **Workers R2 Storage: Edit** and **Account Settings: Read** are on the list.)
4. **Continue to summary** -> **Update token**.

If you can't find it: **Create Token** -> template **Edit Cloudflare Workers** -> add
**Account / Containers / Edit** -> Create. Then **the-carcass** Worker -> **Settings** -> **Build**
-> **API token** -> pick the new token -> Save.

Containers also need the **Workers Paid** plan from step 1; on the free plan this same error appears.
Then **Deployments** -> **Retry build**.

## 3. Optional secrets

None are needed. **the-carcass** Worker -> **Settings** -> **Variables and Secrets** -> **Add** -> type **Secret**:

| Name | Value |
|---|---|
| `CARCASS_OWNER_TOKEN` | replaces the setup password (use it if you forget yours) |
| `ANTHROPIC_API_KEY` | instead of pasting the key on the setup page |
| `CARCASS_VEMBIT_KEY` | shows your Vembit bots on the console's Trading tab (use a key without the trade scope) |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | old-style backups with R2 keys (not needed) |

**The AI brain** (pick one):
- Claude: `ANTHROPIC_API_KEY` (as above).
- Any other AI with an OpenAI-compatible API: set `CARCASS_PROVIDER` = `openai`, `CARCASS_AI_BASE_URL`,
  `CARCASS_AI_MODEL`, `CARCASS_AI_API_KEY`, and `CARCASS_AI_PRICE` (USD per million tokens, "input,output")
  so the daily spending caps count it. Examples of `CARCASS_AI_BASE_URL`:
  OpenAI `https://api.openai.com/v1` · Gemini `https://generativelanguage.googleapis.com/v1beta/openai` ·
  OpenRouter `https://openrouter.ai/api/v1` · Groq `https://api.groq.com/openai/v1` ·
  Cloudflare Workers AI `https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/ai/v1`.
  Web search tools only work with Claude.

**Sales (optional):** `CARCASS_CHECKOUTPAGE_KEY` (plans and the shut-off; webhook URL
`https://<your-worker-url>/api/checkoutpage/webhook`), `CARCASS_ETRANSFER_EMAIL` (opens the `/buy` shop),
`CARCASS_COINGECKO_KEY` (opens Crash Test for customers at `/practice`),
`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (webhook URL `https://<your-worker-url>/api/stripe/webhook`).
Every variable starting with `CARCASS_`, `ANTHROPIC_`, `R2_` or `STRIPE_` is passed to the app.

## 3b. Connect any AI to run it while you're away

Open `https://<your-worker-url>/connect`, sign in with your owner token, and press **Make a key**. Give
the AI app the address it shows (`.../mcp`) and the key: ChatGPT and claude.ai take the URL-with-key,
Claude Code takes the `claude mcp add` line, Cursor and others take the JSON. The AI can then read the
factory, give agents work and read results. It can't approve requests, mark orders paid or flip the
sales switches; those stay with you. Revoke a key there at any time.

Then **Deployments** -> **Retry build** (or push any commit).

## 4. Open it

Your address is shown on the Worker page, like `https://the-carcass.<you>.workers.dev`.
The first visit takes ~10-30 seconds while the container starts, then shows the setup page.
After that, sign in with the password you picked. On an iPhone, open `/console` in Safari and add it to the
home screen ([docs/CONSOLE.md](docs/CONSOLE.md)). The starter crew (including Atlas) is already installed.

---

## From a computer instead (optional)

Needs Docker running locally.

```bash
npm install
npx wrangler login
npx wrangler r2 bucket create carcass-backups
npx wrangler deploy
```

## If something goes wrong

| Problem | Fix |
|---|---|
| Build says the name doesn't match | The Worker must be called `the-carcass`, or change `name` in `wrangler.jsonc`. |
| `.../containers/me) failed` | The build token lacks **Containers: Edit**, or the account isn't on Workers Paid. See step 2b. |
| Page shows an error on first visit | Wait 30 seconds and refresh; the container is starting. Check **Logs** on the Worker. |
| Agents and data vanished after a deploy | The `carcass-backups` bucket is missing or renamed. Check the container logs for "Backup upload failed". |
| Setup page says "already set up" and you didn't do it | Add a `CARCASS_OWNER_TOKEN` secret (step 3) to take it back, then retry the build. |
| Tasks sit in the queue | Wrong or empty `ANTHROPIC_API_KEY`, or no credit at console.anthropic.com. |
