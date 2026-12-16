#!/usr/bin/env bash
# Synthetic keys, temporary files only. Never uses a hosted token or real data.
set -euo pipefail
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
node qa/native-binding/generate-vectors.mjs "$tmp/vectors.txt"
p=native/android-host/phone-app/src/debug/java/cl/iberfit/m26/phone
kotlinc "$p"/{Connected360NativeAccountBinding,Connected360AccountAthleticJournal,Connected360AccountAthleticSession,Connected360AccountAthleticController,Connected360FreeActivityNativeCipher,Connected360AthleticQaRepository,Connected360AthleticQaCore,Connected360AthleticQaPulse,Connected360GpsQaCore}.kt tests/fixtures/connected-live360-native-binding/BindingCheck.kt -include-runtime -d "$tmp/binding.jar"
java -jar "$tmp/binding.jar" "$tmp/vectors.txt"
