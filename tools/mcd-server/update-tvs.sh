#!/bin/bash
# McD-Server: keep Jarvis current on every TV in the house, with no button press on the TV.
# Run by launchd every 30 minutes (com.mcd.jarvisserver.tvupdate).
#
#   update-tvs.sh            look for TVs, install the latest release where the rules below allow it
#   update-tvs.sh --check    report only: installs nothing, changes nothing on a TV
#
# How it works: finds devices on the home network with adb turned on (port 5555), keeps the ones that have
# Jarvis (com.mcd.tv), and compares their version with the latest GitHub release of jmcdermott0/McD-TV.
# The APK comes only from that release, over https, and its size (and SHA-256 when GitHub gives one) is
# checked. Android itself refuses an APK that is not signed with the Jarvis key.
#
# Rules, so nobody is disturbed:
#   - A build from before December 24, 2026 opens itself and plays the intro after any update, so the script
#     never touches one: press Update Jarvis on that TV once. The script tells the builds apart by the
#     BootStart receiver, which the newer ones have. Everything below is for the newer builds.
#   - Jarvis is playing something on that TV: wait.
#   - Jarvis is on screen but idle (the Wall, or Home): update only from 2 AM to 6 AM, then open Jarvis again
#     without the intro ("--ez quiet true"). A TV that showed the Wall opens the Wall again.
#   - Jarvis is not on screen, or the TV is asleep: update at any time. Nothing shows on the TV.
# A TV that never allowed this Mac's adb key is listed as "not allowed" and left alone.
set -uo pipefail
DIR="$HOME/Library/Application Support/JarvisServer"
NODE="$HOME/Library/Application Support/JarvisGuide/node/bin"
ADB="$DIR/platform-tools/adb"
PKG="com.mcd.tv"
# Keys the TVs already allow (install.sh), next to this Mac's own in ~/.android. Read when the adb server starts.
export ADB_VENDOR_KEYS="$DIR/adbkeys"
MODE="${1:-update}"
LOG="$DIR/logs/tvupdate.log"
mkdir -p "$DIR/logs" "$DIR/status" "$DIR/apk"
if [ "$MODE" != "--check" ]; then
  exec >>"$LOG" 2>&1
  [ "$(wc -c <"$LOG")" -gt 1000000 ] && tail -n 3000 "$LOG" >"$LOG.1" && mv "$LOG.1" "$LOG"
fi
export PATH="$NODE:/usr/bin:/bin:/usr/sbin:/sbin"
say() { echo "$(date '+%F %T') $*"; }
# macOS has no "timeout": perl's alarm ends a command that hangs (an adb call to a TV that went away).
tmo() { local t="$1"; shift; perl -e 'alarm shift; exec @ARGV' "$t" "$@"; }

LOCK="$DIR/.tvupdate.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  # A lock older than 40 minutes is from a run that died.
  if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +40 2>/dev/null)" ]; then rmdir "$LOCK" 2>/dev/null; mkdir "$LOCK" 2>/dev/null || exit 0
  else say "another run is still going"; exit 0; fi
fi
trap 'rmdir "$LOCK" 2>/dev/null' EXIT

[ -x "$ADB" ] || { say "adb is missing at $ADB"; exit 1; }
REL="$(tmo 40 node "$DIR/release.mjs" 2>&1)" || { say "latest release not readable: $REL"; exit 1; }
read -r CODE SIZE SHA URL <<<"$REL"
case "$CODE" in ''|*[!0-9]*) say "bad release line"; exit 1;; esac
APK="$DIR/apk/Jarvis-$CODE.apk"

fetch_apk() {
  if [ -s "$APK" ] && [ "$(stat -f %z "$APK")" = "$SIZE" ]; then return 0; fi
  rm -f "$APK.part"
  curl -fsSL -m 900 -o "$APK.part" "$URL" || { say "download failed"; return 1; }
  [ "$(stat -f %z "$APK.part")" = "$SIZE" ] || { say "download has the wrong size"; rm -f "$APK.part"; return 1; }
  if [ "$SHA" != "-" ]; then
    [ "$(shasum -a 256 "$APK.part" | awk '{print $1}')" = "$SHA" ] || { say "download has the wrong SHA-256"; rm -f "$APK.part"; return 1; }
  fi
  find "$DIR/apk" -name 'Jarvis-*.apk' ! -name "Jarvis-$CODE.apk" -delete 2>/dev/null
  mv -f "$APK.part" "$APK"
}

# The home network's address prefix, from this Mac's own address.
MYIP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
PRE="${MYIP%.*}"; [ -n "$PRE" ] || PRE="192.168.1"
OPEN="$DIR/status/adb-open.txt"; : >"$OPEN.tmp"
for i in $(seq 2 253); do
  [ "$PRE.$i" = "$MYIP" ] && continue
  ( nc -z -G 2 "$PRE.$i" 5555 >/dev/null 2>&1 && echo "$PRE.$i" >>"$OPEN.tmp" ) &
done
wait
sort -t. -k4 -n "$OPEN.tmp" >"$OPEN"; rm -f "$OPEN.tmp"

HOUR=$((10#$(date +%H)))
NIGHT=0; [ "$HOUR" -ge 2 ] && [ "$HOUR" -lt 6 ] && NIGHT=1
ROWS="$DIR/status/tvs.tmp"; : >"$ROWS"
esc() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g' | tr -d '\000-\037'; }
row() { # ip name model version state note
  printf '{"ip":"%s","name":"%s","model":"%s","version":"%s","state":"%s","note":"%s"}\n' \
    "$(esc "$1")" "$(esc "$2")" "$(esc "$3")" "$(esc "$4")" "$(esc "$5")" "$(esc "$6")" >>"$ROWS"
}
ash() { local ip="$1"; shift; tmo 25 "$ADB" -s "$ip:5555" shell "$@" </dev/null 2>/dev/null | tr -d '\r'; }

"$ADB" kill-server >/dev/null 2>&1 # so the keys above are read
say "latest release 0.2.$CODE; adb open on: $(tr '\n' ' ' <"$OPEN")"
while read -r ip; do
  [ -n "$ip" ] || continue
  tmo 10 "$ADB" connect "$ip:5555" </dev/null >/dev/null 2>&1
  st=""
  for _ in 1 2 3 4 5 6; do
    st="$("$ADB" devices 2>/dev/null | awk -v d="$ip:5555" '$1==d{print $2}')"
    [ "$st" = "device" ] && break; sleep 1
  done
  if [ "$st" != "device" ]; then
    say "$ip: adb is on but this Mac is not allowed (${st:-no answer})"
    row "$ip" "" "" "" "not allowed" "Allow this Mac once on that TV (Always allow)."
    tmo 5 "$ADB" disconnect "$ip:5555" </dev/null >/dev/null 2>&1
    continue
  fi
  if [ "$(ash "$ip" pm list packages "$PKG" | grep -cx "package:$PKG")" != "1" ]; then
    say "$ip: no Jarvis on it, left alone"
    tmo 5 "$ADB" disconnect "$ip:5555" </dev/null >/dev/null 2>&1
    continue
  fi
  dump="$(ash "$ip" dumpsys package "$PKG")"
  cur="$(printf '%s\n' "$dump" | sed -n 's/.*versionCode=\([0-9][0-9]*\).*/\1/p' | head -1)"
  quiet=0; printf '%s\n' "$dump" | grep -q "$PKG/.data.BootStart" && quiet=1
  model="$(ash "$ip" getprop ro.product.model)"
  name="$(ash "$ip" settings get global device_name)"; [ "$name" = "null" ] && name=""
  wake="$(ash "$ip" dumpsys power | sed -n 's/.*mWakefulness=\([A-Za-z]*\).*/\1/p' | head -1)"
  jtop=0; ash "$ip" dumpsys activity activities | grep -E 'mResumedActivity|topResumedActivity|ResumedActivity:' | head -4 | grep -q "$PKG/" && jtop=1
  playing="$(ash "$ip" dumpsys media_session | grep -cE 'state=PlaybackState \{state=(PLAYING\()?3[,)]')"
  awake=0; [ "$wake" = "Awake" ] && awake=1
  # Lets Jarvis open itself when the TV starts (Android 10 and later block that without it). Harmless elsewhere.
  [ "$MODE" = "--check" ] || ash "$ip" appops set "$PKG" SYSTEM_ALERT_WINDOW allow >/dev/null
  case "$cur" in ''|*[!0-9]*) say "$ip ($name): version not readable"; row "$ip" "$name" "$model" "" "unknown" ""; continue;; esac
  if [ "$cur" -ge "$CODE" ]; then
    say "$ip ($name, $model): 0.2.$cur, current"
    row "$ip" "$name" "$model" "0.2.$cur" "current" ""
    continue
  fi
  why=""
  if [ "$jtop" = 1 ] && [ "$awake" = 1 ] && [ "${playing:-0}" -gt 0 ]; then why="Jarvis is playing"
  elif [ "$jtop" = 1 ] && [ "$awake" = 1 ] && [ "$NIGHT" = 0 ]; then why="Jarvis is on screen; waits for 2 AM to 6 AM"
  fi
  [ "$quiet" = 0 ] && why="older build: press Update Jarvis on this TV once"
  if [ -n "$why" ] || [ "$MODE" = "--check" ]; then
    say "$ip ($name, $model): 0.2.$cur, behind 0.2.$CODE. ${why:-would update now}"
    row "$ip" "$name" "$model" "0.2.$cur" "behind" "${why:-would update now}"
    continue
  fi
  fetch_apk || { row "$ip" "$name" "$model" "0.2.$cur" "behind" "download failed"; continue; }
  say "$ip ($name, $model): installing 0.2.$CODE over 0.2.$cur"
  out="$(tmo 300 "$ADB" -s "$ip:5555" install -r "$APK" </dev/null 2>&1 | tail -1)"
  now="$(ash "$ip" dumpsys package "$PKG" | sed -n 's/.*versionCode=\([0-9][0-9]*\).*/\1/p' | head -1)"
  if [ "$now" = "$CODE" ]; then
    if [ "$jtop" = 1 ] && [ "$awake" = 1 ]; then
      sleep 4
      ash "$ip" am start -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER -n "$PKG/.MainActivity" --ez quiet true >/dev/null
    fi
    say "$ip ($name): now 0.2.$now"
    row "$ip" "$name" "$model" "0.2.$now" "current" "updated $(date '+%F %H:%M')"
  else
    say "$ip ($name): install did not take: $out"
    row "$ip" "$name" "$model" "0.2.${now:-$cur}" "behind" "install failed"
  fi
done <"$OPEN"

{ printf '{"at":"%s","latest":"0.2.%s","tvs":[' "$(date -u +%FT%TZ)" "$CODE"; paste -sd, "$ROWS"; printf ']}\n'; } >"$DIR/status/tvs.json.tmp" \
  && mv -f "$DIR/status/tvs.json.tmp" "$DIR/status/tvs.json"
rm -f "$ROWS"
[ "$MODE" = "--check" ] && cat "$DIR/status/tvs.json"
exit 0
