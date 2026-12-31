#!/usr/bin/env bash
# Installs the APK on a running emulator and goes through the app with gamepad buttons.
# Usage: try-on-android.sh <apk> <folder for pictures and logs> <size> <dpi>
set -uo pipefail
apk=$1 out=$2
app=io.github.lexpaje.raachievementcompanion
mkdir -p "$out"
failed=0
shot() { sleep 2; adb exec-out screencap -p > "$out/$1.png"; }
keys() { for k in "$@"; do adb shell input gamepad keyevent "$k"; sleep 0.6; done; }
# Touches a text in the last ui.xml.
tap() {
  local at
  at=$(tr '>' '\n' < "$out/ui.xml" | grep -F "text=\"$1\"" | tail -1 | grep -o 'bounds="[^"]*"' | grep -o '[0-9]\+' | xargs)
  [ -n "$at" ] || return 1
  # shellcheck disable=SC2086
  set -- $at
  adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2))
}
# Waits until the screen shows a text.
see() {
  for _ in $(seq "${2:-8}"); do
    adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
    adb exec-out cat /sdcard/ui.xml > "$out/ui.xml"
    grep -qiF "$1" "$out/ui.xml" && echo "ok: $1" && return
    sleep 2
  done
  echo "MISSING: $1"; failed=1
}

timeout 120 adb wait-for-device || { echo "The emulator did not start"; exit 1; }
timeout 240 adb shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 1; done' || exit 1
adb shell wm size "$3"; adb shell wm density "$4"
# A phone-shaped screen is turned on its side, as handhelds are.
[ "$3" = 1080x1920 ] && adb shell settings put system user_rotation 1
adb shell settings put system accelerometer_rotation 0
adb install "$apk" || exit 1
# Made-up games: the right shape, but only noise inside.
adb shell 'mkdir -p /sdcard/ROMs/nes /sdcard/ROMs/gba
  (printf "NES\032\002\001\000\000\000\000\000\000\000\000\000\000"; head -c 40960 /dev/urandom) > "/sdcard/ROMs/nes/Amber Trail (USA).nes"
  head -c 262144 /dev/urandom > "/sdcard/ROMs/gba/Cloud Courier (Europe).gba"
  md5sum /sdcard/ROMs/*/* ' | tee "$out/before.txt"
adb logcat -c
adb shell am start -W -n $app/.MainActivity
see "Old games" 20; shot 1-intro
keys BUTTON_A BUTTON_A BUTTON_A
see "Let the app see"; shot 2-permission
keys BUTTON_A; shot 3-android-asks
if [ "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" -ge 30 ]; then
  adb shell appops set $app MANAGE_EXTERNAL_STORAGE allow
else
  adb shell pm grant $app android.permission.READ_EXTERNAL_STORAGE
  adb shell pm grant $app android.permission.WRITE_EXTERNAL_STORAGE
fi
adb shell am start -W -n $app/.MainActivity
see "systems found"; shot 4-folders
keys BUTTON_A; sleep 3; shot 5-after-folder
for n in 6 7 8 9; do
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  adb exec-out cat /sdcard/ui.xml > "$out/ui.xml"
  grep -q "All systems" "$out/ui.xml" && break
  tap Skip || tap Done || tap "Go to my games" || tap "Not now"; shot $n-introduction
done
see "Amber Trail" 20; see "Cloud Courier"; shot 10-games
keys DPAD_DOWN DPAD_DOWN BUTTON_A
see "Nothing to patch"; shot 11-game
keys BUTTON_B BUTTON_R1; sleep 1; shot 12-discover
keys BUTTON_R1; shot 13-my-achievements
keys BUTTON_R1; see "ROM folder"; shot 14-settings
adb shell 'md5sum /sdcard/ROMs/*/*' > "$out/after.txt"
cmp "$out/before.txt" "$out/after.txt" && echo "ok: originals unchanged" || failed=1
adb logcat -d > "$out/logcat.txt"
grep -E "FATAL|AndroidRuntime: |RustStdoutStderr|chromium.*(ERROR|CONSOLE)" "$out/logcat.txt" | head -30
adb shell pidof $app || { echo "The app closed by itself"; failed=1; }
exit $failed
