#!/usr/bin/env bash
# Installs the APK on a running emulator with a simulated second display and walks through the app.
# Usage: try-on-emulator.sh <apk> <folder for screenshots and logs> <size> <dpi>
set -uo pipefail
apk=$1 out=$2
app=io.github.lexpaje.raachievementcompanion.trial
mkdir -p "$out"
shot() { sleep 3; adb exec-out screencap -p > "$out/$1.png"; }
keys() { for k in "$@"; do adb shell input gamepad keyevent "$k"; sleep 0.4; done; }

timeout 60 adb wait-for-device || { echo "The emulator did not start"; exit 1; }
timeout 240 adb shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 1; done' || exit 1
adb shell wm size "$3"; adb shell wm density "$4"
adb shell settings put global overlay_display_devices 1280x960/240
# A phone-shaped screen is turned on its side, as handhelds are.
[ "$3" = 1080x1920 ] && adb shell settings put system user_rotation 1
adb shell settings put system accelerometer_rotation 0
adb install "$apk" || exit 1
adb shell appops set $app MANAGE_EXTERNAL_STORAGE allow
adb shell pm grant $app android.permission.WRITE_EXTERNAL_STORAGE
adb shell 'mkdir -p /sdcard/ROMs/nes; head -c 40976 /dev/urandom > /sdcard/ROMs/nes/made-up.nes'
adb logcat -c
adb shell am start -W -n $app/.MainActivity
sleep 20
shot 1-start
keys BUTTON_R1 DPAD_DOWN BUTTON_X BUTTON_B
shot 2-buttons
adb shell dumpsys display > "$out/displays.txt"
keys BUTTON_R1; shot 3-screens
adb shell uiautomator dump /sdcard/ui.xml >/dev/null; adb pull /sdcard/ui.xml "$out/screens.xml"
# The highlight starts on "Method 1". "Method 2" is beside it, or below on a narrow screen.
beside=DPAD_RIGHT; [ "$3" = 1080x1920 ] || beside=DPAD_DOWN
keys BUTTON_A; shot 4-method-1
adb shell dumpsys window displays > "$out/windows-1.txt"
keys $beside BUTTON_A; shot 5-method-2
adb shell dumpsys window displays > "$out/windows-2.txt"
keys BUTTON_R1; shot 6-folders
keys BUTTON_A; shot 7-drive
keys DPAD_RIGHT BUTTON_A; sleep 10; shot 8-write-test
keys BUTTON_R1; shot 9-results
adb shell dumpsys webviewupdate > "$out/webview.txt"
adb logcat -d > "$out/logcat.txt"
adb shell ls -la /sdcard/ > "$out/sdcard.txt"
grep -E "FATAL|AndroidRuntime|RustStdoutStderr|chromium.*(ERROR|CONSOLE)" "$out/logcat.txt" | head -40
adb shell pidof $app
