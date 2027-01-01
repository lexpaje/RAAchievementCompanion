#!/usr/bin/env bash
# Installs the APK on a running emulator and goes through the app with gamepad buttons.
# Usage: try-on-android.sh <apk> <folder for pictures and logs> <size> <dpi>
set -uo pipefail
apk=$1 out=$2
app=io.github.lexpaje.tassei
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
# Right after starting, Android can still put its own size back.
for _ in 1 2 3; do adb shell wm size "$3"; adb shell wm density "$4"; sleep 5; done
adb shell wm size | tee /dev/stderr | grep -q "Override size: $3" || { echo "The screen size wasn't set"; exit 1; }
adb shell settings put system accelerometer_rotation 0
adb install "$apk" || exit 1
# As the user allows once, when Android asks about the first update.
adb shell appops set $app REQUEST_INSTALL_PACKAGES allow
adb shell settings put global package_verifier_enable 0
# Patching, copying and the rest of the shared code, on Android's own file system.
# The skipped test compares two source files, which are not on the device.
adb push "$(dirname "$apk")/shared-tests" /data/local/tmp/ > /dev/null
adb shell 'cd /data/local/tmp && chmod 755 shared-tests && TMPDIR=/data/local/tmp ./shared-tests --skip every_emulator_link; echo "exit $?"' | tee "$out/shared-tests.txt"
grep -q "^exit 0" "$out/shared-tests.txt" && echo "ok: shared tests" || { echo "MISSING: shared tests"; failed=1; }
# Made-up games: the right shape, but only noise inside.
adb shell 'mkdir -p /sdcard/ROMs/nes /sdcard/ROMs/gba
  (printf "NES\032\002\001\000\000\000\000\000\000\000\000\000\000"; head -c 40960 /dev/urandom) > "/sdcard/ROMs/nes/Amber Trail (USA).nes"
  head -c 262144 /dev/urandom > "/sdcard/ROMs/gba/Cloud Courier (Europe).gba"
  md5sum /sdcard/ROMs/*/* ' | tee "$out/before.txt"
# Android explains full screen once, over the app.
adb shell settings put secure immersive_mode_confirmations confirmed
adb logcat -c
adb shell am start -W -n $app/.MainActivity
sleep 12
adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; adb exec-out cat /sdcard/ui.xml > "$out/ui.xml"
tap "Got it" || tap "GOT IT"
see "What RetroAchievements is" 20; shot 1-intro
keys BUTTON_A BUTTON_A
see "Let Tassei see"; shot 2-permission
keys BUTTON_A; shot 3-android-asks
if [ "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" -ge 30 ]; then
  adb shell appops set $app MANAGE_EXTERNAL_STORAGE allow
else
  adb shell pm grant $app android.permission.READ_EXTERNAL_STORAGE
  adb shell pm grant $app android.permission.WRITE_EXTERNAL_STORAGE
fi
adb shell am start -W -n $app/.MainActivity
see "system"; see "found"; shot 4-folders
keys BUTTON_A; see "How patching works"; shot 5-new-copy
keys BUTTON_A; see "Connect your account"; shot 6-account
keys BUTTON_X; see "Sign in to your emulator"; shot 7-emulator
keys BUTTON_A; sleep 3; shot 8-after-introduction
# Depending on how fast the games were read, one more page is open. On the list, A would open a game.
adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; adb exec-out cat /sdcard/ui.xml > "$out/ui.xml"
grep -qF "Cloud Courier" "$out/ui.xml" || keys BUTTON_A
see "Amber Trail" 20; see "Cloud Courier"; shot 10-games
keys DPAD_DOWN BUTTON_A
see "Connect RetroAchievements"; shot 11-game
keys BUTTON_B BUTTON_R1; sleep 1; shot 12-discover
keys BUTTON_R1; see "Popular games"; shot 12b-popular
keys BUTTON_R1; shot 13-my-achievements
keys BUTTON_R1; see "ROM folder"; shot 14-settings
keys DPAD_DOWN DPAD_DOWN BUTTON_A; see "Not available"; shot 15-emulators
keys BUTTON_B
adb shell 'md5sum /sdcard/ROMs/*/*' > "$out/after.txt"
cmp "$out/before.txt" "$out/after.txt" && echo "ok: originals unchanged" || failed=1
see "Buttons"

# Updates. This APK asks the computer for them, see build.yml. First one signed with another key,
# which Android refuses, then one that it accepts.
updates=$(mktemp -d)
python3 -m http.server 8123 --bind 127.0.0.1 --directory "$updates" > /dev/null 2>&1 &
server=$!
release() {
  printf '{"tag_name":"v9.9.9","html_url":"http://10.0.2.2:8123","assets":[{"name":"Tassei_9.9.9_x86_64.apk","size":%s,"digest":"sha256:%s","browser_download_url":"http://10.0.2.2:8123/%s"}]}' \
    "$(stat -c %s "$updates/$1")" "$(sha256sum "$updates/$1" | cut -d' ' -f1)" "$1" > "$updates/latest.json"
}
keytool -genkeypair -keystore "$updates/key.jks" -storepass android -alias key -dname CN=Other -keyalg RSA -validity 10000 2> /dev/null
cp "$apk" "$updates/good.apk"
"$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)/apksigner" sign --ks "$updates/key.jks" --ks-pass pass:android --out "$updates/other.apk" "$apk"
release other.apk
keys DPAD_DOWN DPAD_DOWN DPAD_DOWN BUTTON_A; see "You have Tassei"
keys BUTTON_A; see "Update to 9.9.9"; shot 16-update
keys DPAD_DOWN BUTTON_A; see "signed with another key"; shot 17-other-key
release good.apk
keys DPAD_UP BUTTON_A; sleep 2
installed() { adb shell dumpsys package $app | grep -m1 lastUpdateTime; }
before=$(installed)
keys DPAD_DOWN BUTTON_A; sleep 6
adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; adb exec-out cat /sdcard/ui.xml > "$out/ui.xml"
shot 18-android-asks
tap Update || tap UPDATE || tap Install || tap INSTALL
for _ in $(seq 20); do [ "$(installed)" != "$before" ] && break; sleep 2; done
shot 19-installed
[ "$(installed)" != "$before" ] && echo "ok: updated" || { echo "MISSING: the update"; failed=1; }
kill $server
adb shell am start -W -n $app/.MainActivity
see "Amber Trail" 20; shot 20-after-update
adb logcat -d > "$out/logcat.txt"
grep -E "FATAL|AndroidRuntime: |CONSOLE" "$out/logcat.txt" | head -30
adb shell dumpsys package $app | grep -q "versionName=0\." && echo "ok: version" || { echo "MISSING: version 0.x"; failed=1; }
adb shell pidof $app || { echo "The app closed by itself"; failed=1; }
exit $failed
