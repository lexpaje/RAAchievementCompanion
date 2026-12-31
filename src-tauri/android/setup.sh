#!/usr/bin/env bash
# Adds the app's own Android parts to the project that `tauri android init` generates.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
app="$here/../gen/android/app"
cp "$here"/*.kt "$app/src/main/java/io/github/lexpaje/raachievementcompanion/"
cp "$here/device.pro" "$app/"
rm -rf "$app"/src/main/res/mipmap-* "$app"/src/main/res/drawable*/ic_launcher*
cp -r "$here"/res/* "$app/src/main/res/"
python3 - "$app/src/main/AndroidManifest.xml" <<'PY'
import sys
path = sys.argv[1]
text = open(path).read()
def add(before, new):
    global text
    assert text.count(before) == 1, before
    text = text.replace(before, new + before)
if "MANAGE_EXTERNAL_STORAGE" not in text:
    add('    <!-- AndroidTV support -->\n    <uses-feature',
        '    <uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />\n'
        '    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />\n\n')
    add('        android:theme="@style', '        android:requestLegacyExternalStorage="true"\n        android:allowBackup="false"\n')
    open(path, "w").write(text)
PY
grep -q 'android:allowBackup="false"' "$app/src/main/AndroidManifest.xml"
