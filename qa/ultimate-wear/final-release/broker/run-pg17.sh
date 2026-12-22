#!/usr/bin/env bash
# Never connect this script to hosted QA or production. It creates roles/schema
# in a fresh throwaway localhost cluster only, using original fixture.
set -euo pipefail
cd "$(dirname "$0")"
bash ../autonomy/run-pg17.sh
unset PGSERVICE PGSERVICEFILE PGOPTIONS
pg=(psql -X -w -v ON_ERROR_STOP=1)
"${pg[@]}" -f server/registry-role-review.sql -f tests/registry-pg.sql -f server/owner-history-review.sql -f tests/owner-history-pg.sql

# Existing hosted-install sequence: strict fence first, then pre-use enrollment upgrade.
"${pg[@]}" -f ../autonomy/server/exclusive-outdoor-history-fence-qa.sql -f server/enrollment-preparation-qa.sql -f tests/enrollment-preparation-pg.sql -f tests/registry-pg.sql -f server/enrollment-preparation-qa-rollback.sql -f tests/registry-pg.sql
echo 'CAPTURE_ENROLLMENT_PREPARATION_PG17_PASS'

# Derive live server admission against the exact deployed guard definitions.
"${pg[@]}" -f ../backend/consent-read-scope-qa.sql -f server/enrollment-preparation-qa.sql -f server/legacy-fence-readiness-qa.sql -f tests/legacy-fence-readiness-pg.sql
echo 'CAPTURE_DERIVED_LEGACY_SERVER_FENCE_PG17_PASS'
