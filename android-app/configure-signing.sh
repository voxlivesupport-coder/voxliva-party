#!/usr/bin/env bash
# Configure Gradle release signing from CI environment variables. No keystore or passwords are written into source files.
set -euo pipefail
cd "$(dirname "$0")"
: "${KEYSTORE_PATH:?KEYSTORE_PATH is required}"
: "${KEYSTORE_PASSWORD:?KEYSTORE_PASSWORD is required}"
: "${KEY_ALIAS:?KEY_ALIAS is required}"
: "${KEY_PASSWORD:?KEY_PASSWORD is required}"
GRADLE_FILE=android/app/build.gradle
[ -f "$GRADLE_FILE" ] || { echo "Missing $GRADLE_FILE; run Capacitor sync first." >&2; exit 1; }
if ! grep -q 'voxlivaCiSigning' "$GRADLE_FILE"; then
cat >> "$GRADLE_FILE" <<'GRADLE'

// VoxLiva CI release signing; credentials are injected through environment variables.
ext.voxlivaCiSigning = true
android {
  signingConfigs {
    release {
      storeFile file(System.getenv('KEYSTORE_PATH'))
      storePassword System.getenv('KEYSTORE_PASSWORD')
      keyAlias System.getenv('KEY_ALIAS')
      keyPassword System.getenv('KEY_PASSWORD')
    }
  }
  buildTypes {
    release { signingConfig signingConfigs.release }
  }
}
GRADLE
fi
