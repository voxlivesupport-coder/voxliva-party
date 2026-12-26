#!/usr/bin/env bash
# Generate and configure the Capacitor Android project from the source wrapper.
set -euo pipefail
cd "$(dirname "$0")"
[ -f capacitor.config.json ] || { echo "capacitor.config.json missing" >&2; exit 1; }
if grep -q YOUR-DOMAIN-HERE capacitor.config.json; then echo "Set server.url to your public HTTPS domain first." >&2; exit 1; fi
npm install
[ -d android ] || npx cap add android
# Enable the Google provider's native SDK for Capacitor 6.
VARS=android/variables.gradle
if [ -f "$VARS" ] && ! grep -q 'rgcfaIncludeGoogle' "$VARS"; then sed -i '/ext {/a\    rgcfaIncludeGoogle = true' "$VARS"; fi
if [ -n "${GOOGLE_SERVICES_JSON_B64:-}" ]; then printf '%s' "$GOOGLE_SERVICES_JSON_B64" | base64 -d > android/app/google-services.json; fi
if [ ! -f android/app/google-services.json ]; then echo 'WARNING: google-services.json missing; native Firebase Google Sign-In cannot be verified in this build.'; fi
# Preserve the supplied VoxLiva launcher art; do not replace it with generic Capacitor icons.
cp -r ../android-icons/res/. android/app/src/main/res/
MAN=android/app/src/main/AndroidManifest.xml
for permission in RECORD_AUDIO MODIFY_AUDIO_SETTINGS INTERNET ACCESS_NETWORK_STATE POST_NOTIFICATIONS WAKE_LOCK; do
  if ! grep -q "android.permission.$permission" "$MAN"; then
    sed -i "s#<application#<uses-permission android:name=\"android.permission.$permission\"/>\\n    <application#" "$MAN"
  fi
done
# Native app: never let the screen sleep while VoxLiva is in front.
ACT=$(find android/app/src/main/java -name MainActivity.java | head -1)
if [ -n "$ACT" ] && ! grep -q FLAG_KEEP_SCREEN_ON "$ACT"; then
  sed -i 's/public class MainActivity extends BridgeActivity {}/public class MainActivity extends BridgeActivity {\n  @Override\n  public void onCreate(android.os.Bundle b) {\n    super.onCreate(b);\n    getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);\n  }\n}/' "$ACT"
  grep -q FLAG_KEEP_SCREEN_ON "$ACT" || echo 'WARNING: could not add keep-screen-on to MainActivity.java' >&2
fi
npx cap sync android
