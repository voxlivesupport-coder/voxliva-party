#!/usr/bin/env bash
# Generate and configure the Capacitor Android project from the source wrapper.
set -euo pipefail
cd "$(dirname "$0")"
CONFIG=capacitor.config.json
[ -f "$CONFIG" ] || { echo "$CONFIG missing" >&2; exit 1; }
: "${APP_SERVER_URL:?APP_SERVER_URL must be the HTTPS app URL for this build}"
BACKUP=$(mktemp)
cp "$CONFIG" "$BACKUP"
restore_config() { cp "$BACKUP" "$CONFIG"; rm -f "$BACKUP"; }
trap restore_config EXIT
APP_SERVER_URL="$APP_SERVER_URL" node - "$CONFIG" <<'NODE'
const fs = require('fs');
const file = process.argv[2];
const config = JSON.parse(fs.readFileSync(file, 'utf8'));
const url = new URL(process.env.APP_SERVER_URL);
if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
  throw new Error('APP_SERVER_URL must be an HTTPS origin without credentials, path, query, or fragment');
}
if (config.appId !== 'com.voxliva.app' || config.appName !== 'VoxLiva') {
  throw new Error('Capacitor appId/appName must remain com.voxliva.app / VoxLiva');
}
config.server = { ...(config.server || {}), url: url.origin };
fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
NODE
npm ci --no-audit --no-fund
[ -d android ] || npx cap add android
# Enable the Google provider's native SDK for Capacitor 6.
VARS=android/variables.gradle
if [ -f "$VARS" ] && ! grep -q 'rgcfaIncludeGoogle' "$VARS"; then sed -i '/ext {/a\    rgcfaIncludeGoogle = true' "$VARS"; fi
if [ -n "${GOOGLE_SERVICES_JSON_B64:-}" ]; then
  printf '%s' "$GOOGLE_SERVICES_JSON_B64" | base64 -d > android/app/google-services.json
  node -e '
    const c = require("./capacitor.config.json");
    const g = require("./android/app/google-services.json");
    if (!g.client?.some((x) => x.client_info?.android_client_info?.package_name === c.appId)) {
      throw new Error("google-services.json has no Android client for " + c.appId);
    }
  '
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
# Target API 36 with the Android Gradle Plugin and wrapper versions that support it.
node <<'NODE'
const fs = require('fs');
function replaceOne(file, pattern, replacement, label) {
  const text = fs.readFileSync(file, 'utf8');
  const globalPattern = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  const matches = [...text.matchAll(globalPattern)];
  if (matches.length !== 1) throw new Error(`${file}: expected exactly one ${label}, found ${matches.length}`);
  fs.writeFileSync(file, text.replace(pattern, replacement));
}
replaceOne('android/variables.gradle', /(compileSdkVersion\s*=\s*)\d+/, (_match, prefix) => `${prefix}36`, 'compileSdkVersion');
replaceOne('android/variables.gradle', /(targetSdkVersion\s*=\s*)\d+/, (_match, prefix) => `${prefix}36`, 'targetSdkVersion');
replaceOne('android/build.gradle', /classpath ['"]com\.android\.tools\.build:gradle:[^'"]+['"]/, "classpath 'com.android.tools.build:gradle:8.10.1'", 'Android Gradle Plugin version');
replaceOne('android/gradle/wrapper/gradle-wrapper.properties', /distributionUrl=.*gradle-[0-9.]+-(?:all|bin)\.zip/, 'distributionUrl=https\\://services.gradle.org/distributions/gradle-8.11.1-all.zip', 'Gradle wrapper version');
NODE
