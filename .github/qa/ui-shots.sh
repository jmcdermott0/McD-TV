#!/bin/bash
# Screenshots of the screens named in $SCREENS (see .github/workflows/ui-shots.yml). Pictures and the on-screen
# text of each screen go to shots-out/.
mkdir -p shots-out qa-m3u
adb install -r app/build/outputs/apk/release/app-release.apk || exit 1
# First launch: skip the intro and the profile picker, start the home-network setup page (port 8642).
adb shell am start -n com.mcd.tv/.MainActivity --ez qa true --ez qa_mode true >/dev/null
sleep 14
adb forward tcp:8642 tcp:8642 >/dev/null
if [ "$PLAYLIST" = "true" ]; then
  python3 .github/qa/make_m3u.py qa-m3u/test.m3u qa-m3u/favs.txt >/dev/null
  python3 -m http.server 8765 --directory qa-m3u >/dev/null 2>&1 < /dev/null &
  sleep 2
  curl -sf -m 15 --data "m3u=http%3A%2F%2F10.0.2.2%3A8765%2Ftest.m3u" http://127.0.0.1:8642/ -o /dev/null && echo "playlist saved" || echo "playlist NOT saved"
  sleep 3
fi
for s in $SCREENS; do
  n="${s//:/-}"
  adb shell am start -S -n com.mcd.tv/.MainActivity --ez qa true --es screen "$s" >/dev/null
  case "$s" in live:guide) sleep 40 ;; live|multiview|home|games) sleep 22 ;; *) sleep 10 ;; esac
  adb exec-out screencap -p > "shots-out/$n.png"
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb pull /sdcard/ui.xml "shots-out/$n.xml" >/dev/null 2>&1
  echo "shot $n"
  if [ "$s" = "live:guide" ]; then
    # Into the grid, so the picture shows the panel for a show in focus.
    # The deep link opens with no focus, and where the first keys land has varied by one rail entry. So two
    # tries: down the rail to My Guide, right to the group chips, down to the first show; then the same one
    # entry lower. One of the two pictures shows a show in focus.
    for k in DPAD_RIGHT DPAD_DOWN DPAD_DOWN DPAD_DOWN DPAD_DOWN DPAD_DOWN DPAD_RIGHT DPAD_DOWN; do adb shell input keyevent $k; sleep 2; done
    sleep 2
    adb exec-out screencap -p > "shots-out/$n-focus-a.png"
    for k in DPAD_LEFT DPAD_LEFT DPAD_DOWN DPAD_RIGHT DPAD_DOWN; do adb shell input keyevent $k; sleep 2; done
    sleep 2
    adb exec-out screencap -p > "shots-out/$n-focus.png"
    echo "shot $n-focus"
  fi
done
adb logcat -d -s AndroidRuntime:E | tail -40 > shots-out/crashes.txt
exit 0
