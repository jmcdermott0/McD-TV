#!/bin/bash
# Screenshots of the screens named in $SCREENS (see .github/workflows/ui-shots.yml). Pictures and the on-screen
# text of each screen go to shots-out/. A screen may be followed by remote keys, pressed before the picture:
# live:all+RIGHT+DOWN+FF+OK+BACK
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
# A key press leaves touch mode, so the button that has focus shows it, as it does with a remote.
adb shell input keyevent KEYCODE_DPAD_UP; sleep 1
for s in $SCREENS; do
  n="${s//:/-}"; n="${n//+/_}"; keys="${s#*+}"; [ "$keys" = "$s" ] && keys=""; s="${s%%+*}"
  adb shell am start -S -n com.mcd.tv/.MainActivity --ez qa true --es screen "$s" >/dev/null
  case "$s" in live:*) sleep 40 ;; live|multiview|home|games) sleep 22 ;; *) sleep 10 ;; esac # My Guide is built after the playlist loads
  for k in ${keys//+/ }; do
    case "$k" in
      OK) adb shell input keyevent KEYCODE_DPAD_CENTER; sleep 5 ;;
      BACK) adb shell input keyevent KEYCODE_BACK; sleep 4 ;;
      FF) adb shell input keyevent KEYCODE_MEDIA_FAST_FORWARD; sleep 2 ;;
      REW) adb shell input keyevent KEYCODE_MEDIA_REWIND; sleep 2 ;;
      *) adb shell input keyevent "KEYCODE_DPAD_$k"; sleep 1 ;;
    esac
  done
  adb exec-out screencap -p > "shots-out/$n.png"
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb pull /sdcard/ui.xml "shots-out/$n.xml" >/dev/null 2>&1
  echo "shot $n"
done
adb logcat -d -s AndroidRuntime:E | tail -40 > shots-out/crashes.txt
