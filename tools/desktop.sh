#!/usr/bin/env bash
# A virtual screen an AI can see and use: start it, open apps, take screenshots, click and type.
#   tools/desktop.sh start                 start the screen (1280x800) on display :99
#   tools/desktop.sh open <url-or-file>    open a page in a browser window on it
#   tools/desktop.sh run <command...>      start any desktop app on it
#   tools/desktop.sh shot [file.png]       screenshot (default /tmp/screen.png); view the image to see the screen
#   tools/desktop.sh click <x> <y>         left-click at a point seen in the screenshot
#   tools/desktop.sh type "<text>"         type into whatever has focus
#   tools/desktop.sh key <keys>            press keys, e.g. Return, ctrl+s, alt+F4
#   tools/desktop.sh scroll <up|down> [n]  scroll the mouse wheel n times
#   tools/desktop.sh stop                  close the screen
# Needs: xvfb xdotool imagemagick (installed on first start). It's a screen inside this machine,
# not the owner's own computer.
set -euo pipefail
export DISPLAY="${DISPLAY_NUM:-:99}"
need() { command -v Xvfb >/dev/null && command -v xdotool >/dev/null && command -v import >/dev/null && return
  (apt-get install -y -qq --no-install-recommends xvfb xdotool imagemagick x11-utils || { apt-get update -qq && apt-get install -y -qq --no-install-recommends xvfb xdotool imagemagick x11-utils; }) >/dev/null; }
browser() { ls -d /opt/pw-browsers/chromium*/chrome-linux*/chrome 2>/dev/null | head -1 || command -v chromium || command -v google-chrome; }
case "${1:-}" in
  start) need; pgrep -f "Xvfb $DISPLAY" >/dev/null || (Xvfb "$DISPLAY" -screen 0 "${SIZE:-1280x800}x24" >/dev/null 2>&1 &); sleep 1; echo "screen $DISPLAY ready" ;;
  open)  (nohup "$(browser)" --no-sandbox --no-first-run --disable-gpu --window-position=0,0 --window-size="${SIZE:-1280x800}" \
           --user-data-dir=/tmp/desktop-profile --new-window "$2" >/dev/null 2>&1 &); sleep 3; echo "opened $2" ;;
  run)   shift; (nohup "$@" >/dev/null 2>&1 &); sleep 2; echo "started $1" ;;
  shot)  f="${2:-/tmp/screen.png}"; import -window root "$f"; echo "$f" ;;
  click) xdotool mousemove "$2" "$3" click 1 ;;
  type)  xdotool type --delay 15 "$2" ;;
  key)   xdotool key "$2" ;;
  scroll) b=$([ "$2" = up ] && echo 4 || echo 5); xdotool click --repeat "${3:-3}" "$b" ;;
  stop)  pkill -f "Xvfb $DISPLAY" || true; echo stopped ;;
  *) sed -n '2,13p' "$0"; exit 1 ;;
esac
