# Running Carcass offline

Offline here means one specific thing: **the app, the agents and the data all live on your
machine, and the thinking comes from a model running on your machine too.** No Anthropic key, no
API bill, no internet connection at run time.

What it cannot mean: an agent that thinks with no model at all. The agents are a loop around a
language model. Offline, that loop runs against a local model server instead of Claude.

## What changes offline

| | Online (Claude) | Offline (local model) |
|---|---|---|
| Where thinking happens | Anthropic API | your machine (Ollama, LM Studio, llama.cpp, vLLM) |
| Cost per run | real money, logged | $0.00, logged |
| Web search / fetch | available | **gone** (they are Anthropic server tools) |
| Card payments | Stripe | **off** (needs internet) |
| Board, memory, approvals, delegation, schedules | same | same |
| Model choice | per agent (Opus/Sonnet/Haiku) | one model for every agent |

The agents keep their skills, their memory, the shared board, delegation and the approval gate.
They just stop being able to look things up, so briefs have to carry the facts in.

## One-time setup (this part needs internet)

```bat
:: Python 3.13, then from the project folder:
python -m venv .venv
.venv\Scripts\pip install -e .
:: a local model server, e.g. Ollama, then pull a model that can call tools:
ollama pull llama3.1:8b
```

Small models are cheap to run and weak at multi-step tool use. 8B is the floor for the crew to be
useful; a 14B or larger model behaves noticeably better if your machine can carry it. Anything
that advertises tool calling will work, since the agents are just tools plus a prompt.

## Run it from a cmd prompt

```bat
powershell -ExecutionPolicy Bypass -File .\start-offline.ps1
```

That binds to `127.0.0.1:8787` only, so nothing on your network can reach it and no login is
needed. If you would rather type the commands yourself:

```bat
set CARCASS_DATA_DIR=%CD%\data
set CARCASS_OFFLINE=1
set CARCASS_LOCAL_BASE_URL=http://127.0.0.1:11434/v1
set CARCASS_LOCAL_MODEL=llama3.1:8b
set CARCASS_ALLOW_ANONYMOUS_OWNER=1
.venv\Scripts\python -m uvicorn carcass.app:app --host 127.0.0.1 --port 8787
```

Open http://127.0.0.1:8787. The crew bootstraps itself on first start.

## Being genuinely disconnected

`CARCASS_OFFLINE=1` enforces the parts that matter:

- the provider defaults to `local`, so no Anthropic call is attempted;
- any model endpoint that is not `127.0.0.1` / `localhost` is refused, so a misconfigured base URL
  cannot quietly send your work to a cloud provider;
- web search and fetch are never added to an agent's tools;
- Stripe is switched off, so no checkout can be started.

Two things still want the internet the first time: `pip install` and pulling the model. After
that, unplug and it runs. To make the install itself offline, pre-download the wheels on a
connected machine (`pip download -e . -d wheels`), carry them over, and install with
`pip install --no-index --find-links wheels -e .`.

## Mixed mode

`CARCASS_PROVIDER=local` without `CARCASS_OFFLINE=1` runs the local model but keeps the app's other
online abilities. Useful when the local model is on another machine in your house, for example.
Web tools still stay off, because they belong to the cloud model, not to the app.

## If it will not start

- `No local model server answered at http://127.0.0.1:11434/v1` - the server is not running, or
  the port is wrong. Start it (`ollama serve`) and confirm `ollama list` shows the model you set in
  `CARCASS_LOCAL_MODEL`.
- The model answers but never uses tools - pick a model that supports tool calling, or give it a
  simpler brief. Agents that cannot call tools cannot post to the board or save memory.
- Runs feel slow - that is the trade for free. Lower `CARCASS_MAX_TURNS`, and keep briefs short.
