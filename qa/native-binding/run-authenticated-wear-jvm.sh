#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
p=native/android-host/phone-app/src/debug/java/cl/iberfit/m26/phone
kotlinc "$p/Connected360AthleticQaWearSession.kt" native/android-host/phone-app/src/main/java/cl/iberfit/m26/phone/Connected360WearQaCapture.kt tests/fixtures/connected-live360-athletic/wear-session/WearSessionCheck.kt -include-runtime -d "$tmp/wear.jar"
java -jar "$tmp/wear.jar"
kotlinc "$p/Connected360AuthenticatedPulseFence.kt" tests/fixtures/connected-live360-offline-service/PulseFenceCheck.kt -include-runtime -d "$tmp/fence.jar"
java -jar "$tmp/fence.jar"
