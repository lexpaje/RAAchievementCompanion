#!/usr/bin/env bash
# Tries the app on an emulator with a second, simulated screen. Android draws that screen as a window over the first.
# Usage: try-two-screens.sh <apk> <folder for pictures and logs> <size> <dpi> <presentation|activity>
set -uo pipefail
apk=$1 out=$2 how=$5
app=io.github.lexpaje.tassei
mkdir -p "$out"
failed=0
shot() { sleep 2; adb exec-out screencap -p > "$out/$1.png"; }
keys() { for k in "$@"; do adb shell input gamepad keyevent "$k"; sleep 0.8; done; }
ok() { echo "ok: $1"; }
bad() { echo "MISSING: $1"; failed=1; }
log() { adb logcat -d -s TasseiSecond:I; }
# Waits until the app's log has a line, this many times.
logged() {
  for _ in $(seq 15); do [ "$(log | grep -c "$1")" -ge "${2:-1}" ] && ok "$1, ${2:-1} times" && return; sleep 2; done
  bad "$1, ${2:-1} times"
}
sdk=
# Android 11 and newer can also tell what is written on the other screen.
see() {
  [ "$sdk" -ge 30 ] || return 0
  for _ in $(seq 8); do
    adb shell uiautomator dump --windows /sdcard/ui.xml > /dev/null 2>&1
    adb exec-out cat /sdcard/ui.xml > "$out/ui.xml"
    grep -qiF "$1" "$out/ui.xml" && ok "$1" && return
    sleep 2
  done
  bad "$1"
}

timeout 120 adb wait-for-device || { echo "The emulator did not start"; exit 1; }
timeout 240 adb shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 1; done' || exit 1
sdk=$(adb shell getprop ro.build.version.sdk | tr -d '\r')
for _ in 1 2 3; do adb shell wm size "$3"; adb shell wm density "$4"; sleep 5; done
adb shell settings put system accelerometer_rotation 0
adb shell settings put secure immersive_mode_confirmations confirmed
adb install "$apk" || exit 1
if [ "$sdk" -ge 30 ]; then adb shell appops set $app MANAGE_EXTERNAL_STORAGE allow; else
  adb shell pm grant $app android.permission.READ_EXTERNAL_STORAGE
  adb shell pm grant $app android.permission.WRITE_EXTERNAL_STORAGE
fi
adb shell 'mkdir -p /sdcard/ROMs/nes /sdcard/ROMs/gba
  (printf "NES\032\002\001\000\000\000\000\000\000\000\000\000\000"; head -c 40960 /dev/urandom) > "/sdcard/ROMs/nes/Amber Trail (USA).nes"
  head -c 262144 /dev/urandom > "/sdcard/ROMs/gba/Cloud Courier (Europe).gba"'
adb shell settings put global overlay_display_devices 1240x1080/420
sleep 4
adb logcat -c
start() { adb shell am start -W -n $app/.MainActivity "$@"; }
start --ez only_activities "$([ "$how" = activity ] && echo true || echo false)"
logged "the page has its window on display [0-9]*, $how"
see "Old games"; shot 1-intro
second=$(log | grep -o 'display [0-9]*,' | tail -1 | grep -o '[0-9]*')
echo "The second screen is display $second"
keys BUTTON_A; shot 2-folder
keys BUTTON_A; sleep 4; shot 3-folders
keys BUTTON_A; sleep 2; see "A patch makes a new copy"; shot 4-new-copy
keys BUTTON_A; see "Connect your account"; shot 5-account
# Typing on the second screen.
if [ "$sdk" -ge 30 ]; then
  at=$(tr '>' '\n' < "$out/ui.xml" | grep 'EditText' | head -1 | grep -o 'bounds="[^"]*"' | grep -o '[0-9]\+' | xargs)
  # shellcheck disable=SC2086
  set -- $at
  if [ $# = 4 ]; then
    adb shell input -d "$second" tap $((($1 + $3) / 2)) $((($2 + $4) / 2)); sleep 3; shot 6-keyboard
    adb shell input -d "$second" text lantern; sleep 1
    see "lantern"; shot 7-typed
  else bad "a text field on the second screen"; fi
  # Closes the keyboard only while there is one.
  adb shell dumpsys input_method | grep -q "mInputShown=true" && { ok "keyboard"; adb shell input keyevent 111; sleep 1; }
fi
keys BUTTON_X; shot 8-emulator
keys BUTTON_A; sleep 4; shot 9-after
keys BUTTON_A BUTTON_B BUTTON_B; sleep 1; shot 10-games
see "Cloud Courier"; see "Connect RetroAchievements"
keys DPAD_DOWN; shot 11-next-game
keys BUTTON_A; shot 12-in-the-page
keys BUTTON_B BUTTON_R1 BUTTON_R1 BUTTON_R1; see "ROM folder"; see "Second screen"; shot 13-settings
# Home, and back again: the same window returns.
adb shell input keyevent HOME; sleep 3; shot 14-home
start; sleep 3; see "Lists"; shot 15-back
# The second screen is switched off and on.
adb shell settings put global overlay_display_devices '""'; sleep 4
adb shell settings delete global overlay_display_devices; sleep 2; see "ROM folder"; shot 16-one-screen
keys BUTTON_A; shot 17-one-screen-page
adb shell settings put global overlay_display_devices 1240x1080/420
logged "the page has its window" 2; sleep 3; see "ROM folder"; shot 18-two-again
adb logcat -d > "$out/logcat.txt"
log | head -40
grep -E "FATAL|AndroidRuntime: |CONSOLE" "$out/logcat.txt" | head -30
adb shell pidof $app || { echo "The app closed by itself"; failed=1; }
exit $failed
