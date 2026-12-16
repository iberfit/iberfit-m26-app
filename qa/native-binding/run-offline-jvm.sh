#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
p=native/android-host/phone-app/src/debug/java/cl/iberfit/m26/phone
kotlinc "$p"/{Connected360NativeAccountBinding,Connected360OfflineCapture,Connected360OfflineCaptureRecovery,Connected360FinishedActivityArchive,Connected360IndexedActivityArchive,Connected360NativeActivityExport,Connected360NativeHistoryAccess,Connected360PrivateActivityFiles,Connected360AccountAthleticJournal,Connected360FreeActivityNativeCipher,Connected360AthleticQaRepository,Connected360AthleticQaCore,Connected360AthleticQaPulse,Connected360GpsQaCore}.kt tests/fixtures/connected-live360-offline/OfflineCheck.kt -include-runtime -d "$tmp/offline.jar"
java -jar "$tmp/offline.jar"
