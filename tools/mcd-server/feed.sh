#!/bin/bash
# McD-Server: build the Jarvis Wall feed (calendars and weather) and push it to the Wall Worker.
# Run by launchd every 10 minutes (com.mcd.jarvisserver.feed). It signs each push with this Mac's own
# Ed25519 key (~/.jarvis/wall-feed.key). The log holds counts only: no links, no calendar names.
set -uo pipefail
DIR="$HOME/Library/Application Support/JarvisServer"
NODE="$HOME/Library/Application Support/JarvisGuide/node/bin"
LOG="$DIR/logs/feed.log"
mkdir -p "$DIR/logs" "$DIR/status"
exec >>"$LOG" 2>&1
[ "$(wc -c <"$LOG")" -gt 1000000 ] && tail -n 2000 "$LOG" >"$LOG.1" && mv "$LOG.1" "$LOG"
export PATH="$NODE:/usr/bin:/bin"
export WALL_SITE="https://jarvis-wall.jmcdermott0.workers.dev"
export WALL_KEYFILE="$HOME/.jarvis/wall-feed.key"
cd "$DIR/wall" || { echo "$(date -u +%FT%TZ) no wall folder"; exit 1; }
if node builder/build-feed.mjs; then
  printf '{"ok":true,"at":"%s"}\n' "$(date -u +%FT%TZ)" >"$DIR/status/feed.json"
else
  printf '{"ok":false,"at":"%s"}\n' "$(date -u +%FT%TZ)" >"$DIR/status/feed-last-fail.json"
  exit 1
fi
