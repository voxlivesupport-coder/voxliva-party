#!/usr/bin/env bash
# Builds a debug APK on a machine with internet, JDK 17 and Android SDK (ANDROID_HOME set).
set -euo pipefail
cd "$(dirname "$0")"
bash ./prepare-android.sh
cd android
./gradlew assembleDebug
echo "APK: android-app/android/app/build/outputs/apk/debug/app-debug.apk"
