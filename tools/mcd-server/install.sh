#!/bin/bash
# McD-Server: install or update the Jarvis house jobs. Safe to run again.
#   1. Wall feed builder: every 10 minutes (com.mcd.jarvisserver.feed)
#   2. TV updater: every 30 minutes (com.mcd.jarvisserver.tvupdate)
#   3. Status page on port 8788 (com.mcd.jarvisserver.serve)
# Everything lives in ~/Library/Application Support/JarvisServer. It uses the private Node.js that the house
# guide installed (JarvisGuide) and Google's adb (a copy in ~/Documents/TV-debloat/platform-tools, or a fresh
# download). No Homebrew, no sudo.
# It only runs on McD-Server: on any other Mac it stops before it changes anything.
# The results go to out/ next to this script: install.log, feed-pubkey.txt, tv-report.json.
# To remove everything: bash uninstall.sh
set -uo pipefail
SRC="$(cd "$(dirname "$0")" && pwd)"
OUT="$SRC/out"; mkdir -p "$OUT"
exec > >(tee "$OUT/install.log") 2>&1
echo "=== McD-Server install $(date) ==="
DIR="$HOME/Library/Application Support/JarvisServer"
GUIDE="$HOME/Library/Application Support/JarvisGuide"
WALL_COMMIT="21cb0e4e0e44a6712633c75b55e2060484b7b60a"   # jmcdermott0/McD-TV, Dec 18, 2026 (cloudflare/wall)
fail() { echo "INSTALL FAILED: $*"; exit 1; }

[ -x "$GUIDE/node/bin/node" ] || fail "this is not McD-Server: the house guide (JarvisGuide) is not installed here"
export PATH="$GUIDE/node/bin:/usr/bin:/bin:/usr/sbin:/sbin"
echo "node $(node -v)"
mkdir -p "$DIR/logs" "$DIR/status" "$DIR/apk" "$HOME/Library/LaunchAgents"

# --- adb (Google's own platform-tools; no Homebrew). A copy already on this Mac is used first.
ADBSRC="$HOME/Documents/TV-debloat/platform-tools"
if [ -x "$ADBSRC/adb" ]; then
  rm -rf "$DIR/platform-tools.new" && cp -R "$ADBSRC" "$DIR/platform-tools.new" \
    && rm -rf "$DIR/platform-tools" && mv "$DIR/platform-tools.new" "$DIR/platform-tools"
elif [ ! -x "$DIR/platform-tools/adb" ]; then
  rm -rf "$DIR/pt-tmp" && mkdir -p "$DIR/pt-tmp"
  curl -fsSL -o "$DIR/pt-tmp/pt.zip" "https://dl.google.com/android/repository/platform-tools-latest-darwin.zip" || fail "adb download"
  (cd "$DIR/pt-tmp" && unzip -q pt.zip) || fail "adb unzip"
  rm -rf "$DIR/platform-tools" && mv "$DIR/pt-tmp/platform-tools" "$DIR/platform-tools" && rm -rf "$DIR/pt-tmp"
fi
[ -x "$DIR/platform-tools/adb" ] || fail "adb is missing"
echo "adb: $("$DIR/platform-tools/adb" version 2>&1 | head -1)"

# --- the adb key the TVs already allow (made on this Mac in October 2026), so they do not ask again
KEYSRC="$HOME/Documents/TV-strip/adb"
if [ -s "$KEYSRC/adbkey" ]; then
  mkdir -p "$DIR/adbkeys" && chmod 700 "$DIR/adbkeys"
  cp -f "$KEYSRC/adbkey" "$DIR/adbkeys/tv.adb_key" && chmod 600 "$DIR/adbkeys/tv.adb_key" && echo "using the key the TVs already allow"
fi

# --- scripts
for f in feed.sh update-tvs.sh serve.sh server.js release.mjs pubkey.mjs uninstall.sh; do cp -f "$SRC/$f" "$DIR/$f" || fail "copy $f"; done
chmod +x "$DIR"/*.sh

# --- Wall feed builder code (the same files GitHub Actions runs), pinned to one commit
if [ ! -f "$DIR/wall/.commit" ] || [ "$(cat "$DIR/wall/.commit")" != "$WALL_COMMIT" ]; then
  rm -rf "$DIR/wall-tmp" "$DIR/repo-tmp" && mkdir -p "$DIR/repo-tmp"
  curl -fsSL "https://codeload.github.com/jmcdermott0/McD-TV/tar.gz/$WALL_COMMIT" \
    | tar -xz -C "$DIR/repo-tmp" --strip-components 1 "McD-TV-$WALL_COMMIT/cloudflare/wall" || fail "could not download the Wall builder"
  mv "$DIR/repo-tmp/cloudflare/wall" "$DIR/wall-tmp" && rm -rf "$DIR/repo-tmp"
  (cd "$DIR/wall-tmp" && npm ci --omit=dev --no-audit --no-fund --ignore-scripts >/dev/null) || fail "npm ci for the Wall builder"
  echo "$WALL_COMMIT" >"$DIR/wall-tmp/.commit"
  rm -rf "$DIR/wall" && mv "$DIR/wall-tmp" "$DIR/wall"
fi
echo "wall builder at ${WALL_COMMIT:0:7}"

# --- this Mac's feed key (made once; the private half never leaves ~/.jarvis)
export WALL_KEYFILE="$HOME/.jarvis/wall-feed.key"
if [ ! -s "$WALL_KEYFILE" ]; then (cd "$DIR/wall" && node builder/keygen.mjs >/dev/null) || fail "keygen"; fi
chmod 600 "$WALL_KEYFILE"
node "$DIR/pubkey.mjs" >"$OUT/feed-pubkey.txt" || fail "public key"
echo "feed public key written to out/feed-pubkey.txt"

# --- launchd jobs
for n in feed tvupdate serve; do
  cp -f "$SRC/launchd/com.mcd.jarvisserver.$n.plist" "$HOME/Library/LaunchAgents/" || fail "plist $n"
  launchctl bootout "gui/$(id -u)/com.mcd.jarvisserver.$n" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.mcd.jarvisserver.$n.plist" || fail "launchctl $n"
done
launchctl list | grep jarvisserver || true

# --- first look at the TVs (report only: installs nothing)
echo "--- TV report"
bash "$DIR/update-tvs.sh" --check | tee "$OUT/tv-report.txt" | tail -n 12
cp -f "$DIR/status/tvs.json" "$OUT/tv-report.json" 2>/dev/null || true

ok=0
for i in 1 2 3 4 5 6 7 8; do curl -fsS -m 5 http://127.0.0.1:8788/health >/dev/null 2>&1 && { ok=1; break; }; sleep 2; done
[ "$ok" = 1 ] && echo "status page: running on port 8788" || echo "status page: not answering yet (see /tmp/com.mcd.jarvisserver.serve.log)"
echo "=== done $(date) ==="
echo
echo "You can close this window."
