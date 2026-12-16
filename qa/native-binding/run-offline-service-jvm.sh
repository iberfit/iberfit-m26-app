#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
node qa/native-binding/generate-offline-vectors.mjs "$tmp/vectors.txt"
p=native/android-host/phone-app/src/debug/java/cl/iberfit/m26/phone
kotlinc "$p"/{Connected360NativeAccountBinding,Connected360OfflineCapture,Connected360OfflineWorkoutController,Connected360OfflineServiceOrchestrator,Connected360FreeActivityNativeCipher,Connected360AthleticQaRepository,Connected360AthleticQaCore,Connected360AthleticQaPulse,Connected360GpsQaCore}.kt tests/fixtures/connected-live360-offline-service/OfflineServiceCheck.kt -include-runtime -d "$tmp/service.jar"
java -jar "$tmp/service.jar" "$tmp/vectors.txt"
