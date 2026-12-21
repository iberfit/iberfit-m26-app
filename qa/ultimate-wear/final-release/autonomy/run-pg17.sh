#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
[[ "${IBERFIT_PG17_SYNTHETIC_ONLY:-}" == YES && "${PGHOST:-}" == 127.0.0.1 && "${PGPORT:-}" == 5432 && "${PGDATABASE:-}" == postgres && "${PGUSER:-}" == postgres && "${PGPASSWORD:-}" =~ ^[a-f0-9]{64}$ ]] || { echo "BLOCKED: disposable PG17 required"; exit 2; }
command -v psql >/dev/null || { echo "BLOCKED: psql unavailable"; exit 2; }
unset PGSERVICE PGSERVICEFILE PGOPTIONS
pg=(psql -X -w -v ON_ERROR_STOP=1)
[[ "$("${pg[@]}" -Atc "SELECT current_setting('server_version_num')::int BETWEEN 170000 AND 179999 AND to_regnamespace('auth') IS NULL AND to_regnamespace('private') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')) AND NOT EXISTS(SELECT 1 FROM pg_tables WHERE schemaname='public')")" == t ]] || { echo "BLOCKED: not fresh PG17"; exit 2; }
"${pg[@]}" -f ../backend/originals/connected-live360-postgres-fixture.sql -f ../backend/originals/connected-live360-postgres-candidate.sql -f ../../ultimate-guided-authority/qa-originals/private.cl360_gateway_v1.sql
"${pg[@]}" -c 'REVOKE ALL ON FUNCTION private.cl360_gateway_v1(text,jsonb) FROM PUBLIC,anon,authenticated,service_role'
for f in ultimate-authority/server/reservation-review.sql ultimate-reservation/server/recovery-review.sql ultimate-bound-recovery/server/bound-recovery-review.sql ultimate-completion/server/completion-review.sql ultimate-bilateral/server/bilateral-review.sql ultimate-bilateral-recovery/server/recovery-review.sql; do "${pg[@]}" -f "../../$f"; done
"${pg[@]}" -f server/capture-canonical-review.sql -f server/history-admission-fence-qa.sql -f tests/capture-pg.sql

# Certify the scoped strict guard separately: canonical completion still works, unreserved outdoor writes fail.
"${pg[@]}" -f server/exclusive-outdoor-history-fence-qa.sql -f tests/capture-pg.sql -f ../../capture-sql/rollback-exclusive-outdoor-fence-preuse.sql
echo 'CAPTURE_EXCLUSIVE_OUTDOOR_FENCE_PG17_PASS'
