#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
p=native/android-host/phone-app/src/debug/java/cl/iberfit/m26/phone
kotlinc "$p/Connected360AuthenticatedBleSegment.kt" tests/fixtures/connected-live360-offline-service/BleSegmentCheck.kt -include-runtime -d "$tmp/segment.jar"
java -jar "$tmp/segment.jar"
# Optional path to exact base dependencies when running on an overlay only.
base=${1:-.}
b=native/android/ble
kotlinc tests/fixtures/connected-live360-athletic/ble-transport/*.kt "$b/IBERFITAndroidBleHeartRateTransport.kt" "$b/IBERFITBleQaCaptureGate.kt" "$base/$b/IBERFITBleHeartRateTransport.kt" "$base/$b/IBERFITBleHeartRateProtocol.kt" -include-runtime -d "$tmp/transport.jar"
java -jar "$tmp/transport.jar"
