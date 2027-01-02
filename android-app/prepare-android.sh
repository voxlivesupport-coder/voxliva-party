#!/usr/bin/env bash
# Generate and configure the Capacitor Android project from the source wrapper.
set -euo pipefail
cd "$(dirname "$0")"
[ -f capacitor.config.json ] || { echo "capacitor.config.json missing" >&2; exit 1; }
STAGING_SERVER_URL='https://voxliva-staging-app-staging.up.railway.app'
if [ "${APP_SERVER_URL:-}" != "$STAGING_SERVER_URL" ]; then
  echo "APP_SERVER_URL must match the configured VoxLiva staging URL." >&2
  exit 1
fi
node <<'NODE'
const fs = require('node:fs');
const configPath = 'capacitor.config.json';
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
if (config.appId !== 'com.voxliva.app') throw new Error('Unexpected Android application ID.');
config.server = { ...config.server, url: process.env.APP_SERVER_URL };
if (config.server.cleartext !== false) throw new Error('Cleartext Android traffic must remain disabled.');
fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
NODE
npm install
if [ "${REQUIRE_FIREBASE_CONFIG:-false}" = 'true' ] && [ -z "${GOOGLE_SERVICES_JSON_B64:-}" ]; then
  echo "GOOGLE_SERVICES_JSON_B64 is required for this Android build." >&2
  exit 1
fi
[ -d android ] || npx cap add android
# Use an Android Gradle Plugin version that supports API 36 with Java 17.
sed -i "s/com.android.tools.build:gradle:[0-9.]*/com.android.tools.build:gradle:8.10.1/" android/build.gradle
sed -i 's/compileSdkVersion = [0-9]*/compileSdkVersion = 36/' android/variables.gradle
sed -i 's/targetSdkVersion = [0-9]*/targetSdkVersion = 36/' android/variables.gradle
sed -i 's#distributionUrl=.*#distributionUrl=https\\://services.gradle.org/distributions/gradle-8.11.1-all.zip#' android/gradle/wrapper/gradle-wrapper.properties
grep -q 'com.android.tools.build:gradle:8.10.1' android/build.gradle
grep -q 'compileSdkVersion = 36' android/variables.gradle
grep -q 'targetSdkVersion = 36' android/variables.gradle
grep -q 'gradle-8.11.1-all.zip' android/gradle/wrapper/gradle-wrapper.properties
# Enable Google's native provider in Capacitor Firebase Authentication.
VARS=android/variables.gradle
if [ -f "$VARS" ] && ! grep -q 'rgcfaIncludeGoogle' "$VARS"; then sed -i '/ext {/a\    rgcfaIncludeGoogle = true' "$VARS"; fi
if [ -n "${GOOGLE_SERVICES_JSON_B64:-}" ]; then
  printf '%s' "$GOOGLE_SERVICES_JSON_B64" | base64 --decode > android/app/google-services.json
  node <<'NODE'
const fs = require('node:fs');
const config = JSON.parse(fs.readFileSync('android/app/google-services.json', 'utf8'));
if (!config.project_info?.project_id) throw new Error('Firebase Android project ID is missing.');
const app = config.client?.find(
  (client) => client.client_info?.android_client_info?.package_name === 'com.voxliva.app'
);
if (!app) throw new Error('Firebase configuration does not contain com.voxliva.app.');
if (!app.oauth_client?.some((client) => client.client_type === 3 && client.client_id)) {
  throw new Error('Firebase configuration is missing the Google web OAuth client.');
}
NODE
fi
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
