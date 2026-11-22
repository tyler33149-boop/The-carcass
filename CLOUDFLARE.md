# Deploy Carcass on Cloudflare

Carcass runs on Cloudflare as a **Container** (the same Docker image Render uses) with a small
**Worker** in front that starts it, forwards traffic, and pings it every 10 minutes so agents,
schedules and backups keep running.

Cloudflare wipes a container's disk whenever it restarts or redeploys, so Carcass backs its
database up to **R2** (Cloudflare's file storage) every 5 minutes and at shutdown, and restores
it on start. Without the R2 settings below you would lose your agents, board and ledger on every
restart, so the deploy refuses to go out until they're set.

**Cost:** Workers Paid plan $5/month (required for Containers) + container time. One `basic`
instance (1 GiB) running all month is roughly $6-7 on top; R2 for a small database is free-tier.
Change `CARCASS_INSTANCE` in `wrangler.jsonc` to `lite` (256 MiB) to halve that, or
`standard-1` if agents feel slow.

Files: `wrangler.jsonc` (config), `cloudflare/src/index.js` (Worker), `Dockerfile` (the app),
`carcass/backup.py` (R2 backup).

---

## 1. Turn on Workers Paid and R2 (3 min)

1. dash.cloudflare.com -> **Workers & Pages** -> **Plans** -> subscribe to **Workers Paid** ($5/mo).
2. Left menu -> **R2 Object Storage** -> **Enable R2** (asks for a payment method; small use is free).
3. In R2: **Create bucket** -> name it `carcass-backups` -> Create.
4. Still in R2: **Manage API tokens** -> **Create API token** -> permission **Object Read & Write**,
   apply to bucket `carcass-backups` -> Create. Copy the **Access Key ID** and **Secret Access Key**
   (shown once). Your **Account ID** is on the R2 overview page.

## 2. Connect the repo (3 min)

1. **Workers & Pages** -> **Create application** -> **Import a repository** -> GitHub ->
   pick **the-carcass**.
2. Project name: `the-carcass` (must match `name` in `wrangler.jsonc`).
3. Branch: `main`. Root directory: leave empty (the repo root). Deploy command: `npx wrangler deploy`.
4. **Save and Deploy**. The first build will stop. That's expected until steps 2b and 3 are done.

## 2b. Give the build permission to use Containers (2 min)

The token Cloudflare creates for builds can't publish containers by default, so the build fails
with `A request to the Cloudflare API (/accounts/.../containers/me) failed`.

1. Top right avatar -> **My Profile** -> **API Tokens**.
2. Find the token named like **the-carcass build token** (or "Workers Builds") -> **...** -> **Edit**.
3. **Add more** -> **Account** -> **Containers** -> **Edit**. (While you're there, make sure
   **Workers Scripts: Edit** and **Account Settings: Read** are on the list.)
4. **Continue to summary** -> **Update token**.

If you can't find it: **Create Token** -> template **Edit Cloudflare Workers** -> add
**Account / Containers / Edit** -> Create. Then **the-carcass** Worker -> **Settings** -> **Build**
-> **API token** -> pick the new token -> Save.

Containers also need the **Workers Paid** plan from step 1; on the free plan this same error appears.

## 3. Add your secrets (3 min)

**the-carcass** Worker -> **Settings** -> **Variables and Secrets** -> **Add** -> type **Secret** for each:

| Name | Value |
|---|---|
| `ANTHROPIC_API_KEY` | your Claude API key (`sk-ant-...`) |
| `CARCASS_OWNER_TOKEN` | a long password you make up. **This is your login.** |
| `R2_ACCOUNT_ID` | Account ID from step 1 |
| `R2_ACCESS_KEY_ID` | Access Key ID from step 1 |
| `R2_SECRET_ACCESS_KEY` | Secret Access Key from step 1 |

Optional, for card payments later: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`
(webhook URL: `https://<your-worker-url>/api/stripe/webhook`).

Then **Deployments** -> **Retry build** (or push any commit).

## 4. Open it

Your address is shown on the Worker page, like `https://the-carcass.<you>.workers.dev`.
The first visit takes ~10-30 seconds while the container starts. Sign in with your
`CARCASS_OWNER_TOKEN`. The starter crew (including Atlas) is already installed.

---

## From a computer instead (optional)

Needs Docker running locally.

```bash
npm install
npx wrangler login
npx wrangler r2 bucket create carcass-backups
for s in ANTHROPIC_API_KEY CARCASS_OWNER_TOKEN R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY; do
  npx wrangler secret put $s
done
npx wrangler deploy
```

## If something goes wrong

| Problem | Fix |
|---|---|
| Build says required secrets are missing | Add them in step 3, then retry the build. |
| Build says the name doesn't match | The Worker must be called `the-carcass`, or change `name` in `wrangler.jsonc`. |
| `.../containers/me) failed` | The build token lacks **Containers: Edit**, or the account isn't on Workers Paid. See step 2b. |
| Page shows an error on first visit | Wait 30 seconds and refresh; the container is starting. Check **Logs** on the Worker. |
| Agents and data vanished after a deploy | The R2 settings are wrong or missing. Check the container logs for "Backup upload failed". |
| Tasks sit in the queue | Wrong or empty `ANTHROPIC_API_KEY`, or no credit at console.anthropic.com. |
