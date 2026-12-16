#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
p=native/android-host/phone-app/src/debug/java/cl/iberfit/m26/phone
kotlinc "$p"/{Connected360NativeAccountBinding,Connected360ForegroundAccountAuthority,Connected360FreeActivityNativeCipher,Connected360NativeCaptureAuthority,Connected360OfflineCapture,Connected360AthleticQaRepository,Connected360AthleticQaCore,Connected360AthleticQaPulse,Connected360GpsQaCore}.kt tests/fixtures/connected-live360-native-binding/ForegroundAuthorityCheck.kt -include-runtime -d "$tmp/foreground.jar"
java -jar "$tmp/foreground.jar"
