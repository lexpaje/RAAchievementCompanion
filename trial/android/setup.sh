#!/usr/bin/env bash
# Adds the trial's Android parts to the project that `tauri android init` generates.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
app="$here/../src-tauri/gen/android/app"
cp "$here"/*.kt "$app/src/main/java/io/github/lexpaje/raachievementcompanion/trial/"
cp "$here/trial.pro" "$app/"
python3 - "$app/src/main/AndroidManifest.xml" <<'PY'
import sys
path = sys.argv[1]
text = open(path).read()
def add(before, new):
    global text
    assert text.count(before) == 1, before
    text = text.replace(before, new + before)
if "SecondActivity" not in text:
    add('    <!-- AndroidTV support -->\n    <uses-feature',
        '    <uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />\n'
        '    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />\n\n')
    add('        android:theme="@style', '        android:requestLegacyExternalStorage="true"\n')
    add('        <provider\n', '''        <activity
            android:name=".SecondActivity"
            android:configChanges="orientation|keyboardHidden|keyboard|screenSize|smallestScreenSize|screenLayout|uiMode"
            android:excludeFromRecents="true"
            android:exported="false"
            android:resizeableActivity="true"
            android:taskAffinity=".second" />

''')
    open(path, "w").write(text)
PY
