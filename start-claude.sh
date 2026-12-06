#!/usr/bin/env bash
# Start Carcass on this computer with Claude as the brain, through your own Anthropic API key.
# Linux, macOS and ChromeOS (Linux). The key is billed per use by Anthropic, separately from a
# claude.ai plan. For a free local model instead, use start-local.sh.
#
#   bash start-claude.sh                              # asks for the key once, then remembers it
#   bash start-claude.sh --new-key                    # replace the saved key
#   CARCASS_DAILY_CAP_USD=5 bash start-claude.sh      # raise the daily spending cap (default $2)
#
# The key is saved only on this computer, readable by you alone:
#   ${XDG_CONFIG_HOME:-~/.config}/carcass/anthropic-key
set -euo pipefail
cd "$(dirname "$0")"

keyfile="${XDG_CONFIG_HOME:-$HOME/.config}/carcass/anthropic-key"
if [ "${1:-}" = "--new-key" ]; then rm -f "$keyfile"; fi
command -v uv >/dev/null || { echo "uv is not installed. Install it with: curl -LsSf https://astral.sh/uv/install.sh | sh" >&2; exit 1; }

if [ ! -s "$keyfile" ]; then
  echo "Create a key at https://console.anthropic.com (Settings > API Keys) and add billing there."
  key=""; read -rsp "Paste your Anthropic API key (it won't show on screen), then press Enter: " key || true; echo
  key="$(printf '%s' "$key" | tr -d '[:space:]')"
  case "$key" in
    sk-ant-*) ;;
    *) echo "That doesn't look like an Anthropic API key (they start with sk-ant-). Nothing was saved." >&2; exit 1 ;;
  esac
  ( umask 077; mkdir -p "$(dirname "$keyfile")"; printf '%s\n' "$key" > "$keyfile" )
  echo "Key saved for next time. To replace it: bash start-claude.sh --new-key"
fi

port="${CARCASS_PORT:-8787}"
export ANTHROPIC_API_KEY="$(tr -d '[:space:]' < "$keyfile")"
unset ANTHROPIC_AUTH_TOKEN CARCASS_OFFLINE CARCASS_AI_BASE_URL CARCASS_AI_MODEL CARCASS_AI_API_KEY
export CARCASS_PROVIDER=anthropic
export CARCASS_DATA_DIR="${CARCASS_DATA_DIR:-$PWD/data}"
export CARCASS_BOOTSTRAP="${CARCASS_BOOTSTRAP:-1}"
export CARCASS_MODEL="${CARCASS_MODEL:-claude-sonnet-5-5}"   # the server's own scheduled agents
# A low daily cap while you try it: runs stop for the day once Claude spending reaches it.
export CARCASS_DAILY_CAP_USD="${CARCASS_DAILY_CAP_USD:-2}"
export CARCASS_PLATFORM_CAP_USD="${CARCASS_PLATFORM_CAP_USD:-$CARCASS_DAILY_CAP_USD}"
export CARCASS_DAILY_API_CAP_USD="${CARCASS_DAILY_API_CAP_USD:-$CARCASS_DAILY_CAP_USD}"
# No owner token: tokenless requests act as the owner. Safe because the server listens on 127.0.0.1 only.
[ -n "${CARCASS_OWNER_TOKEN:-}" ] || export CARCASS_ALLOW_ANONYMOUS_OWNER=1

url="http://localhost:$port/station"
echo
echo "  CARCASS - Claude brain"
echo "  station:  $url"
echo "  brains:   Quick, Standard and Advanced run on Claude Haiku, Sonnet and Opus"
echo "  cap:      \$$CARCASS_DAILY_CAP_USD of Claude use a day (change with CARCASS_DAILY_CAP_USD)"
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
