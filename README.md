# The Carcass

An AI document-services shop built on OpenRouter. It runs transcription, PDF conversion and
extraction, summaries, and proofreading. The bots do the work, and nothing goes to a client
until you approve it.

```
 data/inbox/  ─►  INTAKE (light model)   classifies the file, writes a work plan + acceptance criteria
                    │
                    ▼
                 WORKERS (mid model)     transcribe / OCR / convert / summarize / proofread
                    │      ▲
                    ▼      │ fails QA → revision with the heavy model (max 2)
                 QA (heavy model)        independent grader, scores 1-10 against the criteria
                    │
                    ▼
                 MANAGER                 budget caps, error handling, report, phone alerts
                    │
                    ▼
                 YOU  ── approve / reject-with-feedback ──►  data/done/  ──► deliver to client
 SALES division: drafts gig listings + proposals for you to post (never auto-posts)
```

## Setup (about 10 minutes)

1. Get an OpenRouter key at https://openrouter.ai/keys and add about $10 of credit.
2. Install `uv`: https://docs.astral.sh/uv/getting-started/installation/
   (and `ffmpeg` if you want transcription of audio files over 15 MB).
3. ```bash
   git clone <this repo> && cd The-carcass
   cp .env.example .env        # paste your key, set NTFY_TOPIC
   uv run carcass check        # verifies the key and that all 4 models exist
   ```
4. Phone alerts: install the free **ntfy** app, then subscribe to the topic you set in `NTFY_TOPIC`.

## Running it

```bash
uv run carcass run      # leave this running; it checks the inbox every 60s
```

Drop jobs in `data/inbox/`. You can also add them with instructions:

```bash
uv run carcass add interview.mp3 --task "Verbatim transcript, 2 speakers, timestamps" --price 5 --client fiverr-bob
uv run carcass add invoice.pdf  --task "Extract every line item to CSV: date,description,qty,amount" --price 4
uv run carcass add scan.pdf                      # no task = sensible default for the file type
```

Files the shop handles: audio (`mp3 wav m4a ogg flac aac webm`), PDF (text or scanned), and text (`txt md csv json html`).

## Reviewing (your part)

```bash
uv run carcass status            # job board; also written to data/REPORT.md
uv run carcass show 3            # read the deliverable + QA notes
uv run carcass approve 3         # → data/done/, counts toward revenue
uv run carcass reject 3 "speaker 2 is actually two people; split them"
uv run carcass retry 5           # restart a failed job
uv run carcass ask "what failed today and why?"   # talk to the manager
```

## Getting the work (the sales division)

```bash
uv run carcass gigs                       # writes data/GIGS.md: ready-to-post listings, $3-5 entry tiers
uv run carcass pitch jobpost.txt --price 5   # tailored proposal for a job post you paste in
```

## Cloud mode (no computer left on)

`.github/workflows/carcass.yml` runs the pipeline every 30 minutes on GitHub. **Only use it in a
private repo**, because client files get committed. Add `OPENROUTER_API_KEY` (and `NTFY_TOPIC`)
under *Settings → Secrets → Actions*, merge to the default branch, then upload files to
`data/inbox/` from the GitHub app.

## Costs and safety rails

- `DAILY_BUDGET_USD` (default $5): when it is hit, the manager pauses and alerts you.
- `MAX_JOB_COST_USD` (default $0.75): a runaway job fails instead of draining credit.
- A typical job costs $0.01–$0.15. A 30-min transcript is roughly $0.05–0.10 on Gemini Flash.
- You can swap any tier for any OpenRouter model in `.env`.

## Tests

```bash
uv run pytest
```
