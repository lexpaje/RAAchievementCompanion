#!/usr/bin/env bash
# Adds the app's own Android parts to the project that `tauri android init` generates.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
app="$here/../gen/android/app"
cp "$here"/*.kt "$app/src/main/java/io/github/lexpaje/tassei/"
cp "$here/device.pro" "$app/"
rm -rf "$app"/src/main/res/mipmap-* "$app"/src/main/res/drawable*/ic_launcher*
cp -r "$here"/res/* "$app/src/main/res/"
python3 - "$app/src/main/AndroidManifest.xml" "$here/../../ui/src/emulators.json" <<'PY'
import json, sys
path = sys.argv[1]
text = open(path).read()
def add(before, new):
    global text
    assert text.count(before) == 1, before
    text = text.replace(before, new + before)
if "MANAGE_EXTERNAL_STORAGE" not in text:
    add('    <!-- AndroidTV support -->\n    <uses-feature',
        '    <uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />\n'
        '    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />\n'
        '    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n\n')
    add('        android:theme="@style', '        android:requestLegacyExternalStorage="true"\n        android:allowBackup="false"\n'
        # Android 16 would otherwise close things on Back by itself, without asking Device.kt.
        '        android:enableOnBackInvokedCallback="false"\n')
    # Since Android 11 an app only sees the other apps that it names.
    emulators = json.load(open(sys.argv[2]))["emulators"].values()
    packages = [p for e in emulators for p in e.get("android", [])]
    add('    <!-- AndroidTV support -->\n    <uses-feature',
        "    <queries>\n" + "".join(f'        <package android:name="{p}" />\n' for p in packages) + "    </queries>\n\n")
    # The second screen of handhelds that have two, see Second.kt.
    add('    <!-- AndroidTV support -->\n    <uses-feature', '    <uses-permission android:name="android.permission.REORDER_TASKS" />\n\n')
    add("    </application>",
        '        <activity android:name=".SecondActivity" android:exported="false" android:excludeFromRecents="true"\n'
        '            android:taskAffinity="io.github.lexpaje.tassei.second" android:resizeableActivity="true"\n'
        '            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode|density|navigation" />\n')
    open(path, "w").write(text)
PY
grep -q 'android:allowBackup="false"' "$app/src/main/AndroidManifest.xml"
grep -q 'android:enableOnBackInvokedCallback="false"' "$app/src/main/AndroidManifest.xml"
grep -q 'android:name=".SecondActivity"' "$app/src/main/AndroidManifest.xml"
grep -q '<package android:name="com.retroarch" />' "$app/src/main/AndroidManifest.xml"
# Device.kt hands a new version to Android through this.
grep -q 'android:authorities="${applicationId}.fileprovider"' "$app/src/main/AndroidManifest.xml"
grep -q '<cache-path' "$app/src/main/res/xml/file_paths.xml"
