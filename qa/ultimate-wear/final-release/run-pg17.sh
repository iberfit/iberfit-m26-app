#!/usr/bin/env bash
# Fresh throwaway PostgreSQL cluster only; never use named remote connections.
set -euo pipefail
cd "$(dirname "$0")"
[[ "${IBERFIT_PG17_SYNTHETIC_ONLY:-}" == YES && "${PGHOST:-}" == 127.0.0.1 && "${PGPORT:-}" == 5432 && "${PGDATABASE:-}" == postgres && "${PGUSER:-}" == postgres && "${PGPASSWORD:-}" =~ ^[a-f0-9]{64}$ ]] || { echo "BLOCKED: require explicit disposable localhost PostgreSQL 17"; exit 2; }
command -v psql >/dev/null || { echo "BLOCKED: psql unavailable"; exit 2; }
unset PGSERVICE PGSERVICEFILE PGOPTIONS
pg=(psql -X -w -v ON_ERROR_STOP=1)
[[ "$("${pg[@]}" -Atc "SELECT current_setting('server_version_num')::int BETWEEN 170000 AND 179999 AND to_regnamespace('auth') IS NULL AND to_regnamespace('private') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')) AND NOT EXISTS(SELECT 1 FROM pg_tables WHERE schemaname='public')")" == t ]] || { echo "BLOCKED: not fresh PG17"; exit 2; }
"${pg[@]}" -f backend/originals/connected-live360-postgres-fixture.sql -f backend/originals/connected-live360-postgres-candidate.sql -f tests/guided-fixture.sql
for f in ../ultimate-guided-authority/qa-originals/*.sql; do "${pg[@]}" -f "$f"; done
"${pg[@]}" -c "REVOKE ALL ON FUNCTION private.cl360_gateway_v1(text,jsonb),public.iberfit_free_activity_v1(text,jsonb),private.iberfit_u60_occurrence_detail_v1(uuid,uuid),public.iberfit_occurrence_detail_v1(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role; GRANT EXECUTE ON FUNCTION public.iberfit_occurrence_detail_v1(uuid,uuid) TO authenticated;"
"${pg[@]}" -f backend/identity-scope-review.sql -f tests/guided-pg.sql -f backend/consent-read-scope-qa.sql -f tests/consent-read-pg.sql
