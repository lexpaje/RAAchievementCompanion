#!/usr/bin/env bash
# Tries the app on an emulator with a second, simulated screen. Android draws that screen as a window over the first.
# Usage: try-two-screens.sh <apk> <folder for pictures and logs> <size> <dpi> <presentation|activity>
set -uo pipefail
all=("$@")
apk=$1 out=$2 how=$5
app=io.github.lexpaje.tassei
mkdir -p "$out"
failed=0
# On a fresh emulator Google's own services can update themselves, and Android then closes every app that got
# letters from them. That says nothing about Tassei, so start over, once. Any other end of the app is a failure.
closed() {
  [ -n "${pid:-}" ] && [ "$(adb shell pidof $app | tr -d '\r')" != "$pid" ] || return 0
  adb logcat -d | grep -E "Killing $pid:$app.*depends on provider com.google.android.gms" || return 0
  [ -z "${AGAIN:-}" ] || return 0
  echo "Android closed the app together with Google's services. Starting over."
  adb uninstall $app; adb shell 'rm -rf /sdcard/ROMs; settings delete global overlay_display_devices'
  AGAIN=1 exec "$0" "${all[@]}"
}
shot() { closed; sleep 2; adb exec-out screencap -p > "$out/$1.png"; }
keys() { for k in "$@"; do adb shell input gamepad keyevent "$k"; sleep 0.8; done; }
ok() { echo "ok: $1"; }
bad() { echo "MISSING: $1"; failed=1; }
log() { adb logcat -d -s TasseiSecond:I; }
# Waits until the app's log has a line, this many times.
logged() {
  for _ in $(seq 15); do [ "$(log | grep -c "$1")" -ge "${2:-1}" ] && ok "$1, ${2:-1} times" && return; sleep 2; done
  bad "$1, ${2:-1} times"
}
# Also keeps the log when the test takes too long.
trap 'adb logcat -d > "$out/logcat.txt"; log | head -40; exit 1' TERM
sdk=
# What is written on the second screen. Up to Android 13 nothing tells, so there the pictures have to do.
there() { [ "$sdk" -lt 36 ] || see "$1"; }
see() {
  [ "$sdk" -ge 30 ] || return 0
  for _ in $(seq 8); do
    # Without the old answer, which would stay when this one fails.
    adb shell "rm -f /sdcard/ui.xml; uiautomator dump --windows /sdcard/ui.xml" > /dev/null 2>&1
    adb exec-out cat /sdcard/ui.xml > "$out/ui.xml"
    grep -qiF "$1" "$out/ui.xml" && ok "$1" && return
    sleep 2
  done
  closed
  bad "$1"
  # What is there instead, so that the log of the run is enough to find out why.
  echo "  on the screens: $(grep -oE '(text|content-desc)="[^"]+"' "$out/ui.xml" | cut -d'"' -f2 | sort -u | head -30 | paste -sd'|')"
  echo "  in front: $(adb shell dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' | tr -s ' \r\n' ' ')"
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
pid=$(adb shell pidof $app | tr -d '\r')
there "What RetroAchievements is"; shot 1-intro
second=$(log | grep -o 'display [0-9]*,' | tail -1 | grep -o '[0-9]*')
echo "The second screen is display $second"
keys BUTTON_A; shot 2-folder
keys BUTTON_A; sleep 4; shot 3-folders
keys BUTTON_A; sleep 2; there "How patching works"; shot 4-new-copy
keys BUTTON_A; there "Connect your account"; shot 5-account
# Typing on the second screen, and leaving the field in two ways: by closing the keyboard, and with B.
shown() { adb shell dumpsys input_method | grep -q "mInputShown=true"; }
field() {
  local at
  # Not the tiny unseen field on the first screen, which takes the keys.
  at=$(tr '>' '\n' < "$out/ui.xml" | grep 'EditText' | grep -o 'bounds="[^"]*"' | tr -c '0-9\n' ' ' | awk '$3 - $1 > 100 { print $1, $2, $3, $4; exit }')
  # shellcheck disable=SC2086
  set -- $at
  if [ $# != 4 ]; then
    [ "$sdk" -lt 36 ] || { bad "a text field on the second screen"; return; }
    set -- 530 138 1190 208
  fi
  adb shell input -d "$second" tap $((($1 + $3) / 2)) $((($2 + $4) / 2)); sleep 4
  shown && ok "keyboard opens" || bad "keyboard opens"
}
if [ "$sdk" -ge 33 ]; then
  field; shot 6-keyboard
  adb shell input text lantern; sleep 1
  see "lantern"; shot 7-typed
  keys BUTTON_B; sleep 3; there "How patching works"
  shown && bad "keyboard closes"
  keys BUTTON_A; there "Connect your account"; there "lantern"
  field; adb shell input keyevent BACK; sleep 2
  shown && bad "keyboard closes on Back"
  there "Connect your account"
  adb shell input keyevent BACK; sleep 1; there "How patching works"
  keys BUTTON_A; there "Connect your account"
fi
keys BUTTON_X; there "Sign in to your emulator"; shot 8-emulator
keys BUTTON_A; sleep 4; shot 9-after
keys BUTTON_A BUTTON_B BUTTON_B; sleep 1; shot 10-games
see "Cloud Courier"; there "Connect RetroAchievements"
keys DPAD_DOWN; shot 11-next-game
keys BUTTON_A; shot 12-in-the-page
keys BUTTON_B BUTTON_R1 BUTTON_R1 BUTTON_R1 BUTTON_R1; see "ROM folder"; see "Second screen"; shot 13-settings
# Home, and back again: the same window returns.
adb shell input keyevent HOME; sleep 3; shot 14-home
start; sleep 3; there "Lists"; see "ROM folder"
grep -q 'text="Back"' "$out/ui.xml" && bad "the focus stays in the list"
shot 15-back
# The second screen is switched off and on.
adb shell settings put global overlay_display_devices '""'; sleep 4
adb shell settings delete global overlay_display_devices; sleep 2; see "ROM folder"; shot 16-one-screen
keys BUTTON_A; shot 17-one-screen-page
adb shell settings put global overlay_display_devices 1240x1080/420
logged "the page has its window" 2; sleep 3; see "ROM folder"; shot 18-two-again
adb logcat -d > "$out/logcat.txt"
log | head -40
# Crashes, also outside of Java, and apps that Android closed by itself.
grep -E "FATAL|Fatal signal|ANR in|has died|Killing |lowmemorykiller|RustStdoutStderr|CONSOLE" "$out/logcat.txt" | grep -E "FATAL|ANR|tassei|webview|lowmemory|CONSOLE|Rust" | grep -v s_gl | cut -c1-240 | tail -40
adb shell pidof $app || { echo "The app closed by itself"; failed=1; }
exit $failed
