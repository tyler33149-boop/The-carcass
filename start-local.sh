#!/usr/bin/env bash
# Start Carcass on this computer with a local model (Ollama) as the brain: no Claude credits.
# Linux, macOS and ChromeOS (Linux). On Windows use start-offline.ps1.
#
#   bash start-local.sh                                  # llama3.1:8b; the crew can still read web pages
#   CARCASS_LOCAL_MODEL=qwen3.5:2b bash start-local.sh   # smaller and faster, weaker at multi-step work
#   CARCASS_LOCAL_CONTEXT=8192 bash start-local.sh       # less memory, shorter prompts fit
#   CARCASS_OFFLINE=1 bash start-local.sh                # nothing leaves this machine: no web at all
#
# Needs Ollama running and uv installed. Details in OFFLINE.md.
set -euo pipefail
cd "$(dirname "$0")"

base="${CARCASS_AI_MODEL:-${CARCASS_LOCAL_MODEL:-llama3.1:8b}}"
ctx="${CARCASS_LOCAL_CONTEXT:-16384}"   # Ollama's default context is small and the crew's prompts are long
port="${CARCASS_PORT:-8787}"
export CARCASS_DATA_DIR="${CARCASS_DATA_DIR:-$PWD/data}"
export CARCASS_PROVIDER=local
unset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN   # local brain only: never fall back to Claude or a stale key
export CARCASS_LOCAL_BASE_URL="${CARCASS_LOCAL_BASE_URL:-http://127.0.0.1:11434/v1}"
export CARCASS_LOCAL_TIMEOUT="${CARCASS_LOCAL_TIMEOUT:-900}"   # a laptop CPU can take minutes per step
export CARCASS_BOOTSTRAP="${CARCASS_BOOTSTRAP:-1}"
# No owner token: tokenless requests act as the owner. Safe because the server listens on 127.0.0.1 only.
[ -n "${CARCASS_OWNER_TOKEN:-}" ] || export CARCASS_ALLOW_ANONYMOUS_OWNER=1
if [ "${CARCASS_OFFLINE:-0}" = "1" ]; then export CARCASS_MAX_WEB_USES="${CARCASS_MAX_WEB_USES:-0}"; fi

command -v uv >/dev/null || { echo "uv is not installed. Install it with: curl -LsSf https://astral.sh/uv/install.sh | sh" >&2; exit 1; }
command -v ollama >/dev/null || { echo "Ollama is not installed. See https://ollama.com/download" >&2; exit 1; }
ollama list >/dev/null 2>&1 || { echo "Ollama is not running. Start it with 'ollama serve' in another terminal, then run this again." >&2; exit 1; }

# A copy of the model that reads up to $ctx tokens at once: same weights, nothing new to download.
model="carcass-$(printf '%s' "$base" | tr ':/' '--')-$ctx"
if ! ollama show "$model" >/dev/null 2>&1; then
  ollama show "$base" >/dev/null 2>&1 || ollama pull "$base"
  mkdir -p "$CARCASS_DATA_DIR"
  printf 'FROM %s\nPARAMETER num_ctx %s\n' "$base" "$ctx" > "$CARCASS_DATA_DIR/Modelfile"
  ollama create "$model" -f "$CARCASS_DATA_DIR/Modelfile"
fi
export CARCASS_AI_MODEL="$model"

url="http://localhost:$port/station"
echo
echo "  CARCASS - local brain"
echo "  station:  $url"
echo "  brain:    $model ($base, reads up to $ctx tokens) at ${CARCASS_AI_BASE_URL:-$CARCASS_LOCAL_BASE_URL}"
echo "  data:     $CARCASS_DATA_DIR"
echo "  Ctrl+C to stop."
echo
if [ "${CARCASS_NO_BROWSER:-0}" != "1" ]; then
  opener="$(command -v xdg-open || command -v open || true)"
  if [ -n "$opener" ]; then   # open the station once the server answers
    ( for _ in $(seq 90); do curl -s -o /dev/null "http://127.0.0.1:$port/" && break; sleep 2; done; "$opener" "$url" >/dev/null 2>&1 ) &
  fi
fi
exec uv run uvicorn carcass.app:app --host 127.0.0.1 --port "$port"
