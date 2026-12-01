#!/usr/bin/env bash
# Exact release installers on a new local synthetic PG17 only. Never hosted.
set -Eeuo pipefail
if [[ "${IBERFIT_PG17_SYNTHETIC_ONLY:-}" != YES || "${PGHOST:-}" != 127.0.0.1 ||
      "${PGPORT:-}" != 5432 || "${PGUSER:-}" != postgres ||
      "${PGDATABASE:-}" != postgres || ! "${PGPASSWORD:-}" =~ ^[a-f0-9]{64}$ ]]; then
  echo 'CONNECTED360_CHAIN_ISOLATED_PG17_ONLY' >&2
  exit 65
fi
psql_synthetic(){
  docker run --interactive --rm --network host \
    -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER -e PGDATABASE \
    -v "$PWD:/repo:ro" postgres:17-alpine psql -X -q -v ON_ERROR_STOP=1 "$@"
}
# All archives contain synthetic rows only; never upload or retain them.
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
chmod 700 "$work"
pgtool(){
  docker run --interactive --rm --network host \
    -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER -e PGDATABASE \
    postgres:17-alpine "$@"
}
# Compare normalized schema including ACLs, constraints and definitions.
# Recent pg_dump generates random psql restrict keys; they are not schema.
# PostgreSQL 17 reparses nested associative AND groups on logical restore.
# These four exact before/after pairs were observed in the failed baseline
# restore (run 46565128682). No blanket whitespace, parentheses, ACL or DDL
# normalization: any other constraint expression remains byte-exact.
normalize_schema_snapshot(){
  python3 -c "$(cat <<'PY_NORMALIZE_SCHEMA'
import sys
pairs = {
    "    CONSTRAINT m26_wearable_exercise_evidence_v46_aggregation_time_zone_check CHECK (((aggregation_time_zone IS NULL) OR (((length(aggregation_time_zone) >= 1) AND (length(aggregation_time_zone) <= 80)) AND (aggregation_time_zone ~ '^[A-Za-z0-9_.+-]+(/[A-Za-z0-9_.+-]+)*
schema_digest(){
  sha256sum "$1" | cut -d ' ' -f 1
}
# Explicit known synthetic fixture tables; order-independent row digest.
fixture_digest(){
  psql_synthetic -At <<'SQL'
SELECT md5(concat_ws('|',
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM auth.users x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM auth.sessions x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.clients x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY user_id),'[]')::text FROM public.user_profiles x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY client_id,coach_user_id),'[]')::text FROM public.client_assignments x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.iberfit_coach_client_assignments x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.m26_wearable_exercise_evidence_v46 x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.m26_wearable_v46_release_control_prod x)));
SQL
}
restore_copy(){
  local target="$1" stage="$2" original="$PGDATABASE" before_schema before_rows after_schema after_rows
  case "$original:$target:$stage" in
    postgres:gx_v46_restored:baseline|gx_v46_restored:gx_v60_restored:candidate) ;;
    *) echo 'CONNECTED360_RESTORE_TARGET_DENIED' >&2; return 65 ;;
  esac
  schema_snapshot "$work/$stage.before.sql"
  before_schema="$(schema_digest "$work/$stage.before.sql")"
  before_rows="$(fixture_digest)"
  [[ "$before_schema" =~ ^[a-f0-9]{64}$ && "$before_rows" =~ ^[a-f0-9]{32}$ ]]
  pgtool pg_dump --format=custom > "$work/$stage.dump"
  test -s "$work/$stage.dump"
  pgtool createdb --template=template0 "$target"
  pgtool pg_restore --exit-on-error --single-transaction --dbname="$target" < "$work/$stage.dump"
  export PGDATABASE="$target"
  schema_snapshot "$work/$stage.after.sql"
  after_schema="$(schema_digest "$work/$stage.after.sql")"
  after_rows="$(fixture_digest)"
  if [[ "$before_schema" != "$after_schema" ]]; then
    echo "CONNECTED360_RESTORE_DIGEST_MISMATCH: stage=$stage schema_before=$before_schema schema_after=$after_schema" >&2
    # Only synthetic schema; never log archived data or credentials.
    diff -u "$work/$stage.before.sql" "$work/$stage.after.sql" > "$work/$stage.diff" || true
    head -n 160 "$work/$stage.diff" >&2
  fi
  if [[ "$before_rows" != "$after_rows" ]]; then
    echo "CONNECTED360_RESTORE_DIGEST_MISMATCH: stage=$stage synthetic_rows_before=$before_rows synthetic_rows_after=$after_rows" >&2
  fi
  [[ "$before_schema" == "$after_schema" && "$before_rows" == "$after_rows" ]] || return 65
  psql_synthetic -c "SELECT gx_test.assert((SELECT NOT enabled FROM public.m26_wearable_v46_release_control_prod WHERE id),'restored release switch closed');"
  rm -f -- "$work/$stage.dump" "$work/$stage.before.sql" "$work/$stage.after.sql"
  echo "CONNECTED360_${stage^^}_SCHEMA_FIXTURE_RESTORE_SUCCESS"
}
psql_synthetic <<'SQL'
DO $guard$
BEGIN
 IF current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname IN ('auth','private','gx_test'))
 OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f'))
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public')
 THEN RAISE EXCEPTION 'CONNECTED360_CHAIN_FRESH_PG17_REQUIRED'; END IF;
END
$guard$;
SQL
psql_synthetic -f /repo/qa/sql/connected360-release-chain/legacy_fixture.sql
psql_synthetic -f /repo/supabase/migrations/20261008190500_connected360_authorization_provider_domain_v5.sql
psql_synthetic -f /repo/supabase/migrations/20261012070000_connected360_v46_production_closed_staging.sql
psql_synthetic -f /repo/supabase/migrations/20261012160000_connected360_production_native_e2e_macro.sql
psql_synthetic -f /repo/supabase/migrations/20261012230000_connected360_v47_prod_daily_health_macro.sql
psql_synthetic -f /repo/supabase/migrations/20261103114500_connected360_v47_bounded_owner_history_read.sql
psql_synthetic -f /repo/supabase/migrations/20261111131000_connected360_v47_last_seven_owner_history.sql
psql_synthetic -f /repo/qa/sql/connected360-release-chain/baseline_fingerprints.sql
restore_copy gx_v46_restored baseline
# Recheck exact hosted fingerprints after restoration, then install on copy.
psql_synthetic -f /repo/qa/sql/connected360-release-chain/baseline_fingerprints.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v48_owner_activity_history_v1.sql
# Certify exact V48 inverse before any dependent stage; then reinstall.
psql_synthetic -f /repo/supabase/release-procedures/connected360_v48_owner_activity_history_v1.rollback.sql
psql_synthetic -c "SELECT gx_test.assert(md5(pg_get_functiondef('public.m26_wearable_v46_my_summary_prod_v1()'::regprocedure))='6dbbb0b2fb17b97fb10cdfb4a158dd33' AND to_regprocedure('public.m26_wearable_v48_my_activity_page_prod_v1(timestamptz,uuid)') IS NULL,'V48 exact rollback');"
v48_install=/repo/supabase/release-procedures/connected360_v48_owner_activity_history_v1.sql
psql_synthetic -f "$v48_install"
echo 'CONNECTED360_V48_EXACT_ROLLBACK_REINSTALL_SUCCESS'
psql_synthetic -f /repo/supabase/release-procedures/connected360_v49_coach_activity_consent_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v50_provider_selective_cleanup_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v51_exercise_storage_v1.sql
# Certify both directions before V52, including private guard and complete rollback.
psql_synthetic -c "SELECT gx_test.assert(NOT has_function_privilege('authenticated','private.m26_v51_assert_storage_prerequisites()','EXECUTE') AND NOT has_function_privilege('service_role','private.m26_v51_assert_storage_prerequisites()','EXECUTE'),'V51 guard inaccessible');"
psql_synthetic -f /repo/supabase/release-procedures/connected360_v51_exercise_storage_v1.rollback.sql
psql_synthetic -c "SELECT gx_test.assert(to_regprocedure('private.m26_v51_assert_storage_prerequisites()') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.m26_wearable_exercise_evidence_v46'::regclass AND attname='active_seconds' AND NOT attisdropped),'V51 exact storage rollback');"
v51_install=/repo/supabase/release-procedures/connected360_v51_exercise_storage_v1.sql
psql_synthetic -f "$v51_install"
echo 'CONNECTED360_V51_ROLLBACK_REINSTALL_SUCCESS'
psql_synthetic -f /repo/supabase/release-procedures/connected360_v52_android_swimming_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v53_apple_exercise_authorization_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v54_apple_exercise_import_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v55_apple_owner_history_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v56_apple_coach_consent_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v57_apple_owner_trends_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v58_apple_coach_trends_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v59_apple_coach_activity_detail_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v60_android_coach_activity_detail_v1.sql
echo 'CONNECTED360_V48_V60_EXACT_INSTALLERS_SUCCESS'
restore_copy gx_v60_restored candidate
# All permission/consent/selective erasure and disable tests run on the
# restored candidate, never on the original V46 database.
psql_synthetic -f /repo/qa/sql/connected360-release-chain/role_lifecycle.sql
psql_synthetic -f /repo/qa/sql/connected360-release-chain/android_isolation.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v60_android_coach_activity_detail_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v59_apple_coach_activity_detail_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v58_apple_coach_trends_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v57_apple_owner_trends_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v56_apple_coach_consent_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v55_apple_owner_history_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v54_apple_exercise_import_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v49_coach_activity_consent_v1.rollback.sql
psql_synthetic -f /repo/qa/sql/connected360-release-chain/disabled_surfaces.sql
echo 'CONNECTED360_V48_V60_SYNTHETIC_ROLE_LIFECYCLE_AND_DISABLE_SUCCESS'
PGDATABASE=postgres psql_synthetic -c "SELECT gx_test.assert(md5(pg_get_functiondef('public.m26_wearable_v46_my_summary_prod_v1()'::regprocedure))='6dbbb0b2fb17b97fb10cdfb4a158dd33' AND to_regprocedure('public.m26_wearable_v48_my_activity_page_prod_v1(timestamptz,uuid)') IS NULL,'original baseline untouched');"
echo 'CONNECTED360_ORIGINAL_BASELINE_PRESERVED_SUCCESS'
::text)))),": "    CONSTRAINT m26_wearable_exercise_evidence_v46_aggregation_time_zone_check CHECK (((aggregation_time_zone IS NULL) OR ((length(aggregation_time_zone) >= 1) AND (length(aggregation_time_zone) <= 80) AND (aggregation_time_zone ~ '^[A-Za-z0-9_.+-]+(/[A-Za-z0-9_.+-]+)*
schema_digest(){
  sha256sum "$1" | cut -d ' ' -f 1
}
# Explicit known synthetic fixture tables; order-independent row digest.
fixture_digest(){
  psql_synthetic -At <<'SQL'
SELECT md5(concat_ws('|',
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM auth.users x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM auth.sessions x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.clients x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY user_id),'[]')::text FROM public.user_profiles x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY client_id,coach_user_id),'[]')::text FROM public.client_assignments x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.iberfit_coach_client_assignments x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.m26_wearable_exercise_evidence_v46 x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.m26_wearable_v46_release_control_prod x)));
SQL
}
restore_copy(){
  local target="$1" stage="$2" original="$PGDATABASE" before_schema before_rows after_schema after_rows
  case "$original:$target:$stage" in
    postgres:gx_v46_restored:baseline|gx_v46_restored:gx_v60_restored:candidate) ;;
    *) echo 'CONNECTED360_RESTORE_TARGET_DENIED' >&2; return 65 ;;
  esac
  schema_snapshot "$work/$stage.before.sql"
  before_schema="$(schema_digest "$work/$stage.before.sql")"
  before_rows="$(fixture_digest)"
  [[ "$before_schema" =~ ^[a-f0-9]{64}$ && "$before_rows" =~ ^[a-f0-9]{32}$ ]]
  pgtool pg_dump --format=custom > "$work/$stage.dump"
  test -s "$work/$stage.dump"
  pgtool createdb --template=template0 "$target"
  pgtool pg_restore --exit-on-error --single-transaction --dbname="$target" < "$work/$stage.dump"
  export PGDATABASE="$target"
  schema_snapshot "$work/$stage.after.sql"
  after_schema="$(schema_digest "$work/$stage.after.sql")"
  after_rows="$(fixture_digest)"
  if [[ "$before_schema" != "$after_schema" ]]; then
    echo "CONNECTED360_RESTORE_DIGEST_MISMATCH: stage=$stage schema_before=$before_schema schema_after=$after_schema" >&2
    # Only synthetic schema; never log archived data or credentials.
    diff -u "$work/$stage.before.sql" "$work/$stage.after.sql" > "$work/$stage.diff" || true
    head -n 160 "$work/$stage.diff" >&2
  fi
  if [[ "$before_rows" != "$after_rows" ]]; then
    echo "CONNECTED360_RESTORE_DIGEST_MISMATCH: stage=$stage synthetic_rows_before=$before_rows synthetic_rows_after=$after_rows" >&2
  fi
  [[ "$before_schema" == "$after_schema" && "$before_rows" == "$after_rows" ]] || return 65
  psql_synthetic -c "SELECT gx_test.assert((SELECT NOT enabled FROM public.m26_wearable_v46_release_control_prod WHERE id),'restored release switch closed');"
  rm -f -- "$work/$stage.dump" "$work/$stage.before.sql" "$work/$stage.after.sql"
  echo "CONNECTED360_${stage^^}_SCHEMA_FIXTURE_RESTORE_SUCCESS"
}
psql_synthetic <<'SQL'
DO $guard$
BEGIN
 IF current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname IN ('auth','private','gx_test'))
 OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f'))
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public')
 THEN RAISE EXCEPTION 'CONNECTED360_CHAIN_FRESH_PG17_REQUIRED'; END IF;
END
$guard$;
SQL
psql_synthetic -f /repo/qa/sql/connected360-release-chain/legacy_fixture.sql
psql_synthetic -f /repo/supabase/migrations/20261008190500_connected360_authorization_provider_domain_v5.sql
psql_synthetic -f /repo/supabase/migrations/20261012070000_connected360_v46_production_closed_staging.sql
psql_synthetic -f /repo/supabase/migrations/20261012160000_connected360_production_native_e2e_macro.sql
psql_synthetic -f /repo/supabase/migrations/20261012230000_connected360_v47_prod_daily_health_macro.sql
psql_synthetic -f /repo/supabase/migrations/20261103114500_connected360_v47_bounded_owner_history_read.sql
psql_synthetic -f /repo/supabase/migrations/20261111131000_connected360_v47_last_seven_owner_history.sql
psql_synthetic -f /repo/qa/sql/connected360-release-chain/baseline_fingerprints.sql
restore_copy gx_v46_restored baseline
# Recheck exact hosted fingerprints after restoration, then install on copy.
psql_synthetic -f /repo/qa/sql/connected360-release-chain/baseline_fingerprints.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v48_owner_activity_history_v1.sql
# Certify exact V48 inverse before any dependent stage; then reinstall.
psql_synthetic -f /repo/supabase/release-procedures/connected360_v48_owner_activity_history_v1.rollback.sql
psql_synthetic -c "SELECT gx_test.assert(md5(pg_get_functiondef('public.m26_wearable_v46_my_summary_prod_v1()'::regprocedure))='6dbbb0b2fb17b97fb10cdfb4a158dd33' AND to_regprocedure('public.m26_wearable_v48_my_activity_page_prod_v1(timestamptz,uuid)') IS NULL,'V48 exact rollback');"
v48_install=/repo/supabase/release-procedures/connected360_v48_owner_activity_history_v1.sql
psql_synthetic -f "$v48_install"
echo 'CONNECTED360_V48_EXACT_ROLLBACK_REINSTALL_SUCCESS'
psql_synthetic -f /repo/supabase/release-procedures/connected360_v49_coach_activity_consent_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v50_provider_selective_cleanup_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v51_exercise_storage_v1.sql
# Certify both directions before V52, including private guard and complete rollback.
psql_synthetic -c "SELECT gx_test.assert(NOT has_function_privilege('authenticated','private.m26_v51_assert_storage_prerequisites()','EXECUTE') AND NOT has_function_privilege('service_role','private.m26_v51_assert_storage_prerequisites()','EXECUTE'),'V51 guard inaccessible');"
psql_synthetic -f /repo/supabase/release-procedures/connected360_v51_exercise_storage_v1.rollback.sql
psql_synthetic -c "SELECT gx_test.assert(to_regprocedure('private.m26_v51_assert_storage_prerequisites()') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.m26_wearable_exercise_evidence_v46'::regclass AND attname='active_seconds' AND NOT attisdropped),'V51 exact storage rollback');"
v51_install=/repo/supabase/release-procedures/connected360_v51_exercise_storage_v1.sql
psql_synthetic -f "$v51_install"
echo 'CONNECTED360_V51_ROLLBACK_REINSTALL_SUCCESS'
psql_synthetic -f /repo/supabase/release-procedures/connected360_v52_android_swimming_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v53_apple_exercise_authorization_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v54_apple_exercise_import_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v55_apple_owner_history_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v56_apple_coach_consent_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v57_apple_owner_trends_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v58_apple_coach_trends_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v59_apple_coach_activity_detail_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v60_android_coach_activity_detail_v1.sql
echo 'CONNECTED360_V48_V60_EXACT_INSTALLERS_SUCCESS'
restore_copy gx_v60_restored candidate
# All permission/consent/selective erasure and disable tests run on the
# restored candidate, never on the original V46 database.
psql_synthetic -f /repo/qa/sql/connected360-release-chain/role_lifecycle.sql
psql_synthetic -f /repo/qa/sql/connected360-release-chain/android_isolation.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v60_android_coach_activity_detail_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v59_apple_coach_activity_detail_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v58_apple_coach_trends_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v57_apple_owner_trends_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v56_apple_coach_consent_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v55_apple_owner_history_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v54_apple_exercise_import_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v49_coach_activity_consent_v1.rollback.sql
psql_synthetic -f /repo/qa/sql/connected360-release-chain/disabled_surfaces.sql
echo 'CONNECTED360_V48_V60_SYNTHETIC_ROLE_LIFECYCLE_AND_DISABLE_SUCCESS'
PGDATABASE=postgres psql_synthetic -c "SELECT gx_test.assert(md5(pg_get_functiondef('public.m26_wearable_v46_my_summary_prod_v1()'::regprocedure))='6dbbb0b2fb17b97fb10cdfb4a158dd33' AND to_regprocedure('public.m26_wearable_v48_my_activity_page_prod_v1(timestamptz,uuid)') IS NULL,'original baseline untouched');"
echo 'CONNECTED360_ORIGINAL_BASELINE_PRESERVED_SUCCESS'
::text)))),",
    "    CONSTRAINT m26_wearable_heart_rate_daily_v46_aggregation_time_zone_check CHECK (((aggregation_time_zone IS NULL) OR (((length(aggregation_time_zone) >= 1) AND (length(aggregation_time_zone) <= 80)) AND (aggregation_time_zone ~ '^[A-Za-z0-9_.+-]+(/[A-Za-z0-9_.+-]+)*
schema_digest(){
  sha256sum "$1" | cut -d ' ' -f 1
}
# Explicit known synthetic fixture tables; order-independent row digest.
fixture_digest(){
  psql_synthetic -At <<'SQL'
SELECT md5(concat_ws('|',
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM auth.users x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM auth.sessions x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.clients x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY user_id),'[]')::text FROM public.user_profiles x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY client_id,coach_user_id),'[]')::text FROM public.client_assignments x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.iberfit_coach_client_assignments x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.m26_wearable_exercise_evidence_v46 x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.m26_wearable_v46_release_control_prod x)));
SQL
}
restore_copy(){
  local target="$1" stage="$2" original="$PGDATABASE" before_schema before_rows after_schema after_rows
  case "$original:$target:$stage" in
    postgres:gx_v46_restored:baseline|gx_v46_restored:gx_v60_restored:candidate) ;;
    *) echo 'CONNECTED360_RESTORE_TARGET_DENIED' >&2; return 65 ;;
  esac
  schema_snapshot "$work/$stage.before.sql"
  before_schema="$(schema_digest "$work/$stage.before.sql")"
  before_rows="$(fixture_digest)"
  [[ "$before_schema" =~ ^[a-f0-9]{64}$ && "$before_rows" =~ ^[a-f0-9]{32}$ ]]
  pgtool pg_dump --format=custom > "$work/$stage.dump"
  test -s "$work/$stage.dump"
  pgtool createdb --template=template0 "$target"
  pgtool pg_restore --exit-on-error --single-transaction --dbname="$target" < "$work/$stage.dump"
  export PGDATABASE="$target"
  schema_snapshot "$work/$stage.after.sql"
  after_schema="$(schema_digest "$work/$stage.after.sql")"
  after_rows="$(fixture_digest)"
  if [[ "$before_schema" != "$after_schema" ]]; then
    echo "CONNECTED360_RESTORE_DIGEST_MISMATCH: stage=$stage schema_before=$before_schema schema_after=$after_schema" >&2
    # Only synthetic schema; never log archived data or credentials.
    diff -u "$work/$stage.before.sql" "$work/$stage.after.sql" > "$work/$stage.diff" || true
    head -n 160 "$work/$stage.diff" >&2
  fi
  if [[ "$before_rows" != "$after_rows" ]]; then
    echo "CONNECTED360_RESTORE_DIGEST_MISMATCH: stage=$stage synthetic_rows_before=$before_rows synthetic_rows_after=$after_rows" >&2
  fi
  [[ "$before_schema" == "$after_schema" && "$before_rows" == "$after_rows" ]] || return 65
  psql_synthetic -c "SELECT gx_test.assert((SELECT NOT enabled FROM public.m26_wearable_v46_release_control_prod WHERE id),'restored release switch closed');"
  rm -f -- "$work/$stage.dump" "$work/$stage.before.sql" "$work/$stage.after.sql"
  echo "CONNECTED360_${stage^^}_SCHEMA_FIXTURE_RESTORE_SUCCESS"
}
psql_synthetic <<'SQL'
DO $guard$
BEGIN
 IF current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname IN ('auth','private','gx_test'))
 OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f'))
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public')
 THEN RAISE EXCEPTION 'CONNECTED360_CHAIN_FRESH_PG17_REQUIRED'; END IF;
END
$guard$;
SQL
psql_synthetic -f /repo/qa/sql/connected360-release-chain/legacy_fixture.sql
psql_synthetic -f /repo/supabase/migrations/20261008190500_connected360_authorization_provider_domain_v5.sql
psql_synthetic -f /repo/supabase/migrations/20261012070000_connected360_v46_production_closed_staging.sql
psql_synthetic -f /repo/supabase/migrations/20261012160000_connected360_production_native_e2e_macro.sql
psql_synthetic -f /repo/supabase/migrations/20261012230000_connected360_v47_prod_daily_health_macro.sql
psql_synthetic -f /repo/supabase/migrations/20261103114500_connected360_v47_bounded_owner_history_read.sql
psql_synthetic -f /repo/supabase/migrations/20261111131000_connected360_v47_last_seven_owner_history.sql
psql_synthetic -f /repo/qa/sql/connected360-release-chain/baseline_fingerprints.sql
restore_copy gx_v46_restored baseline
# Recheck exact hosted fingerprints after restoration, then install on copy.
psql_synthetic -f /repo/qa/sql/connected360-release-chain/baseline_fingerprints.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v48_owner_activity_history_v1.sql
# Certify exact V48 inverse before any dependent stage; then reinstall.
psql_synthetic -f /repo/supabase/release-procedures/connected360_v48_owner_activity_history_v1.rollback.sql
psql_synthetic -c "SELECT gx_test.assert(md5(pg_get_functiondef('public.m26_wearable_v46_my_summary_prod_v1()'::regprocedure))='6dbbb0b2fb17b97fb10cdfb4a158dd33' AND to_regprocedure('public.m26_wearable_v48_my_activity_page_prod_v1(timestamptz,uuid)') IS NULL,'V48 exact rollback');"
v48_install=/repo/supabase/release-procedures/connected360_v48_owner_activity_history_v1.sql
psql_synthetic -f "$v48_install"
echo 'CONNECTED360_V48_EXACT_ROLLBACK_REINSTALL_SUCCESS'
psql_synthetic -f /repo/supabase/release-procedures/connected360_v49_coach_activity_consent_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v50_provider_selective_cleanup_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v51_exercise_storage_v1.sql
# Certify both directions before V52, including private guard and complete rollback.
psql_synthetic -c "SELECT gx_test.assert(NOT has_function_privilege('authenticated','private.m26_v51_assert_storage_prerequisites()','EXECUTE') AND NOT has_function_privilege('service_role','private.m26_v51_assert_storage_prerequisites()','EXECUTE'),'V51 guard inaccessible');"
psql_synthetic -f /repo/supabase/release-procedures/connected360_v51_exercise_storage_v1.rollback.sql
psql_synthetic -c "SELECT gx_test.assert(to_regprocedure('private.m26_v51_assert_storage_prerequisites()') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.m26_wearable_exercise_evidence_v46'::regclass AND attname='active_seconds' AND NOT attisdropped),'V51 exact storage rollback');"
v51_install=/repo/supabase/release-procedures/connected360_v51_exercise_storage_v1.sql
psql_synthetic -f "$v51_install"
echo 'CONNECTED360_V51_ROLLBACK_REINSTALL_SUCCESS'
psql_synthetic -f /repo/supabase/release-procedures/connected360_v52_android_swimming_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v53_apple_exercise_authorization_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v54_apple_exercise_import_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v55_apple_owner_history_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v56_apple_coach_consent_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v57_apple_owner_trends_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v58_apple_coach_trends_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v59_apple_coach_activity_detail_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v60_android_coach_activity_detail_v1.sql
echo 'CONNECTED360_V48_V60_EXACT_INSTALLERS_SUCCESS'
restore_copy gx_v60_restored candidate
# All permission/consent/selective erasure and disable tests run on the
# restored candidate, never on the original V46 database.
psql_synthetic -f /repo/qa/sql/connected360-release-chain/role_lifecycle.sql
psql_synthetic -f /repo/qa/sql/connected360-release-chain/android_isolation.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v60_android_coach_activity_detail_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v59_apple_coach_activity_detail_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v58_apple_coach_trends_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v57_apple_owner_trends_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v56_apple_coach_consent_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v55_apple_owner_history_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v54_apple_exercise_import_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v49_coach_activity_consent_v1.rollback.sql
psql_synthetic -f /repo/qa/sql/connected360-release-chain/disabled_surfaces.sql
echo 'CONNECTED360_V48_V60_SYNTHETIC_ROLE_LIFECYCLE_AND_DISABLE_SUCCESS'
PGDATABASE=postgres psql_synthetic -c "SELECT gx_test.assert(md5(pg_get_functiondef('public.m26_wearable_v46_my_summary_prod_v1()'::regprocedure))='6dbbb0b2fb17b97fb10cdfb4a158dd33' AND to_regprocedure('public.m26_wearable_v48_my_activity_page_prod_v1(timestamptz,uuid)') IS NULL,'original baseline untouched');"
echo 'CONNECTED360_ORIGINAL_BASELINE_PRESERVED_SUCCESS'
::text)))),": "    CONSTRAINT m26_wearable_heart_rate_daily_v46_aggregation_time_zone_check CHECK (((aggregation_time_zone IS NULL) OR ((length(aggregation_time_zone) >= 1) AND (length(aggregation_time_zone) <= 80) AND (aggregation_time_zone ~ '^[A-Za-z0-9_.+-]+(/[A-Za-z0-9_.+-]+)*
schema_digest(){
  sha256sum "$1" | cut -d ' ' -f 1
}
# Explicit known synthetic fixture tables; order-independent row digest.
fixture_digest(){
  psql_synthetic -At <<'SQL'
SELECT md5(concat_ws('|',
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM auth.users x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM auth.sessions x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.clients x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY user_id),'[]')::text FROM public.user_profiles x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY client_id,coach_user_id),'[]')::text FROM public.client_assignments x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.iberfit_coach_client_assignments x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.m26_wearable_exercise_evidence_v46 x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.m26_wearable_v46_release_control_prod x)));
SQL
}
restore_copy(){
  local target="$1" stage="$2" original="$PGDATABASE" before_schema before_rows after_schema after_rows
  case "$original:$target:$stage" in
    postgres:gx_v46_restored:baseline|gx_v46_restored:gx_v60_restored:candidate) ;;
    *) echo 'CONNECTED360_RESTORE_TARGET_DENIED' >&2; return 65 ;;
  esac
  schema_snapshot "$work/$stage.before.sql"
  before_schema="$(schema_digest "$work/$stage.before.sql")"
  before_rows="$(fixture_digest)"
  [[ "$before_schema" =~ ^[a-f0-9]{64}$ && "$before_rows" =~ ^[a-f0-9]{32}$ ]]
  pgtool pg_dump --format=custom > "$work/$stage.dump"
  test -s "$work/$stage.dump"
  pgtool createdb --template=template0 "$target"
  pgtool pg_restore --exit-on-error --single-transaction --dbname="$target" < "$work/$stage.dump"
  export PGDATABASE="$target"
  schema_snapshot "$work/$stage.after.sql"
  after_schema="$(schema_digest "$work/$stage.after.sql")"
  after_rows="$(fixture_digest)"
  if [[ "$before_schema" != "$after_schema" ]]; then
    echo "CONNECTED360_RESTORE_DIGEST_MISMATCH: stage=$stage schema_before=$before_schema schema_after=$after_schema" >&2
    # Only synthetic schema; never log archived data or credentials.
    diff -u "$work/$stage.before.sql" "$work/$stage.after.sql" > "$work/$stage.diff" || true
    head -n 160 "$work/$stage.diff" >&2
  fi
  if [[ "$before_rows" != "$after_rows" ]]; then
    echo "CONNECTED360_RESTORE_DIGEST_MISMATCH: stage=$stage synthetic_rows_before=$before_rows synthetic_rows_after=$after_rows" >&2
  fi
  [[ "$before_schema" == "$after_schema" && "$before_rows" == "$after_rows" ]] || return 65
  psql_synthetic -c "SELECT gx_test.assert((SELECT NOT enabled FROM public.m26_wearable_v46_release_control_prod WHERE id),'restored release switch closed');"
  rm -f -- "$work/$stage.dump" "$work/$stage.before.sql" "$work/$stage.after.sql"
  echo "CONNECTED360_${stage^^}_SCHEMA_FIXTURE_RESTORE_SUCCESS"
}
psql_synthetic <<'SQL'
DO $guard$
BEGIN
 IF current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname IN ('auth','private','gx_test'))
 OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f'))
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public')
 THEN RAISE EXCEPTION 'CONNECTED360_CHAIN_FRESH_PG17_REQUIRED'; END IF;
END
$guard$;
SQL
psql_synthetic -f /repo/qa/sql/connected360-release-chain/legacy_fixture.sql
psql_synthetic -f /repo/supabase/migrations/20261008190500_connected360_authorization_provider_domain_v5.sql
psql_synthetic -f /repo/supabase/migrations/20261012070000_connected360_v46_production_closed_staging.sql
psql_synthetic -f /repo/supabase/migrations/20261012160000_connected360_production_native_e2e_macro.sql
psql_synthetic -f /repo/supabase/migrations/20261012230000_connected360_v47_prod_daily_health_macro.sql
psql_synthetic -f /repo/supabase/migrations/20261103114500_connected360_v47_bounded_owner_history_read.sql
psql_synthetic -f /repo/supabase/migrations/20261111131000_connected360_v47_last_seven_owner_history.sql
psql_synthetic -f /repo/qa/sql/connected360-release-chain/baseline_fingerprints.sql
restore_copy gx_v46_restored baseline
# Recheck exact hosted fingerprints after restoration, then install on copy.
psql_synthetic -f /repo/qa/sql/connected360-release-chain/baseline_fingerprints.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v48_owner_activity_history_v1.sql
# Certify exact V48 inverse before any dependent stage; then reinstall.
psql_synthetic -f /repo/supabase/release-procedures/connected360_v48_owner_activity_history_v1.rollback.sql
psql_synthetic -c "SELECT gx_test.assert(md5(pg_get_functiondef('public.m26_wearable_v46_my_summary_prod_v1()'::regprocedure))='6dbbb0b2fb17b97fb10cdfb4a158dd33' AND to_regprocedure('public.m26_wearable_v48_my_activity_page_prod_v1(timestamptz,uuid)') IS NULL,'V48 exact rollback');"
v48_install=/repo/supabase/release-procedures/connected360_v48_owner_activity_history_v1.sql
psql_synthetic -f "$v48_install"
echo 'CONNECTED360_V48_EXACT_ROLLBACK_REINSTALL_SUCCESS'
psql_synthetic -f /repo/supabase/release-procedures/connected360_v49_coach_activity_consent_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v50_provider_selective_cleanup_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v51_exercise_storage_v1.sql
# Certify both directions before V52, including private guard and complete rollback.
psql_synthetic -c "SELECT gx_test.assert(NOT has_function_privilege('authenticated','private.m26_v51_assert_storage_prerequisites()','EXECUTE') AND NOT has_function_privilege('service_role','private.m26_v51_assert_storage_prerequisites()','EXECUTE'),'V51 guard inaccessible');"
psql_synthetic -f /repo/supabase/release-procedures/connected360_v51_exercise_storage_v1.rollback.sql
psql_synthetic -c "SELECT gx_test.assert(to_regprocedure('private.m26_v51_assert_storage_prerequisites()') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.m26_wearable_exercise_evidence_v46'::regclass AND attname='active_seconds' AND NOT attisdropped),'V51 exact storage rollback');"
v51_install=/repo/supabase/release-procedures/connected360_v51_exercise_storage_v1.sql
psql_synthetic -f "$v51_install"
echo 'CONNECTED360_V51_ROLLBACK_REINSTALL_SUCCESS'
psql_synthetic -f /repo/supabase/release-procedures/connected360_v52_android_swimming_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v53_apple_exercise_authorization_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v54_apple_exercise_import_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v55_apple_owner_history_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v56_apple_coach_consent_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v57_apple_owner_trends_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v58_apple_coach_trends_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v59_apple_coach_activity_detail_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v60_android_coach_activity_detail_v1.sql
echo 'CONNECTED360_V48_V60_EXACT_INSTALLERS_SUCCESS'
restore_copy gx_v60_restored candidate
# All permission/consent/selective erasure and disable tests run on the
# restored candidate, never on the original V46 database.
psql_synthetic -f /repo/qa/sql/connected360-release-chain/role_lifecycle.sql
psql_synthetic -f /repo/qa/sql/connected360-release-chain/android_isolation.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v60_android_coach_activity_detail_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v59_apple_coach_activity_detail_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v58_apple_coach_trends_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v57_apple_owner_trends_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v56_apple_coach_consent_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v55_apple_owner_history_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v54_apple_exercise_import_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v49_coach_activity_consent_v1.rollback.sql
psql_synthetic -f /repo/qa/sql/connected360-release-chain/disabled_surfaces.sql
echo 'CONNECTED360_V48_V60_SYNTHETIC_ROLE_LIFECYCLE_AND_DISABLE_SUCCESS'
PGDATABASE=postgres psql_synthetic -c "SELECT gx_test.assert(md5(pg_get_functiondef('public.m26_wearable_v46_my_summary_prod_v1()'::regprocedure))='6dbbb0b2fb17b97fb10cdfb4a158dd33' AND to_regprocedure('public.m26_wearable_v48_my_activity_page_prod_v1(timestamptz,uuid)') IS NULL,'original baseline untouched');"
echo 'CONNECTED360_ORIGINAL_BASELINE_PRESERVED_SUCCESS'
::text)))),",
    "    CONSTRAINT m26_wearable_v46_consents_prod_scopes_check CHECK ((((cardinality(scopes) >= 1) AND (cardinality(scopes) <= 2)) AND (scopes <@ ARRAY['generalHeartRate'::text, 'exerciseSessions'::text])))": "    CONSTRAINT m26_wearable_v46_consents_prod_scopes_check CHECK (((cardinality(scopes) >= 1) AND (cardinality(scopes) <= 2) AND (scopes <@ ARRAY['generalHeartRate'::text, 'exerciseSessions'::text])))",
    "    CONSTRAINT m26_wearable_v47_consents_prod_scopes_check CHECK ((((cardinality(scopes) >= 1) AND (cardinality(scopes) <= 3)) AND (scopes <@ ARRAY['steps'::text, 'sleepMinutes'::text, 'restingHeartRate'::text])))": "    CONSTRAINT m26_wearable_v47_consents_prod_scopes_check CHECK (((cardinality(scopes) >= 1) AND (cardinality(scopes) <= 3) AND (scopes <@ ARRAY['steps'::text, 'sleepMinutes'::text, 'restingHeartRate'::text])))",
}
for line in sys.stdin:
    if line.startswith(("\\restrict ", "\\unrestrict ")):
        continue
    raw = line.removesuffix("\n")
    sys.stdout.write(pairs.get(raw, raw) + ("\n" if line.endswith("\n") else ""))
PY_NORMALIZE_SCHEMA
)"
}
schema_snapshot(){
  # Keep the normalized snapshot for a bounded diagnostic diff on failure.
  pgtool pg_dump --schema-only --format=plain | normalize_schema_snapshot > "$1"
  test -s "$1"
}
schema_digest(){
  sha256sum "$1" | cut -d ' ' -f 1
}
# Explicit known synthetic fixture tables; order-independent row digest.
fixture_digest(){
  psql_synthetic -At <<'SQL'
SELECT md5(concat_ws('|',
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM auth.users x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM auth.sessions x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.clients x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY user_id),'[]')::text FROM public.user_profiles x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY client_id,coach_user_id),'[]')::text FROM public.client_assignments x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.iberfit_coach_client_assignments x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.m26_wearable_exercise_evidence_v46 x),
 (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY id),'[]')::text FROM public.m26_wearable_v46_release_control_prod x)));
SQL
}
restore_copy(){
  local target="$1" stage="$2" original="$PGDATABASE" before_schema before_rows after_schema after_rows
  case "$original:$target:$stage" in
    postgres:gx_v46_restored:baseline|gx_v46_restored:gx_v60_restored:candidate) ;;
    *) echo 'CONNECTED360_RESTORE_TARGET_DENIED' >&2; return 65 ;;
  esac
  schema_snapshot "$work/$stage.before.sql"
  before_schema="$(schema_digest "$work/$stage.before.sql")"
  before_rows="$(fixture_digest)"
  [[ "$before_schema" =~ ^[a-f0-9]{64}$ && "$before_rows" =~ ^[a-f0-9]{32}$ ]]
  pgtool pg_dump --format=custom > "$work/$stage.dump"
  test -s "$work/$stage.dump"
  pgtool createdb --template=template0 "$target"
  pgtool pg_restore --exit-on-error --single-transaction --dbname="$target" < "$work/$stage.dump"
  export PGDATABASE="$target"
  schema_snapshot "$work/$stage.after.sql"
  after_schema="$(schema_digest "$work/$stage.after.sql")"
  after_rows="$(fixture_digest)"
  if [[ "$before_schema" != "$after_schema" ]]; then
    echo "CONNECTED360_RESTORE_DIGEST_MISMATCH: stage=$stage schema_before=$before_schema schema_after=$after_schema" >&2
    # Only synthetic schema; never log archived data or credentials.
    diff -u "$work/$stage.before.sql" "$work/$stage.after.sql" > "$work/$stage.diff" || true
    head -n 160 "$work/$stage.diff" >&2
  fi
  if [[ "$before_rows" != "$after_rows" ]]; then
    echo "CONNECTED360_RESTORE_DIGEST_MISMATCH: stage=$stage synthetic_rows_before=$before_rows synthetic_rows_after=$after_rows" >&2
  fi
  [[ "$before_schema" == "$after_schema" && "$before_rows" == "$after_rows" ]] || return 65
  psql_synthetic -c "SELECT gx_test.assert((SELECT NOT enabled FROM public.m26_wearable_v46_release_control_prod WHERE id),'restored release switch closed');"
  rm -f -- "$work/$stage.dump" "$work/$stage.before.sql" "$work/$stage.after.sql"
  echo "CONNECTED360_${stage^^}_SCHEMA_FIXTURE_RESTORE_SUCCESS"
}
psql_synthetic <<'SQL'
DO $guard$
BEGIN
 IF current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname IN ('auth','private','gx_test'))
 OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f'))
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public')
 THEN RAISE EXCEPTION 'CONNECTED360_CHAIN_FRESH_PG17_REQUIRED'; END IF;
END
$guard$;
SQL
psql_synthetic -f /repo/qa/sql/connected360-release-chain/legacy_fixture.sql
psql_synthetic -f /repo/supabase/migrations/20261008190500_connected360_authorization_provider_domain_v5.sql
psql_synthetic -f /repo/supabase/migrations/20261012070000_connected360_v46_production_closed_staging.sql
psql_synthetic -f /repo/supabase/migrations/20261012160000_connected360_production_native_e2e_macro.sql
psql_synthetic -f /repo/supabase/migrations/20261012230000_connected360_v47_prod_daily_health_macro.sql
psql_synthetic -f /repo/supabase/migrations/20261103114500_connected360_v47_bounded_owner_history_read.sql
psql_synthetic -f /repo/supabase/migrations/20261111131000_connected360_v47_last_seven_owner_history.sql
psql_synthetic -f /repo/qa/sql/connected360-release-chain/baseline_fingerprints.sql
restore_copy gx_v46_restored baseline
# Recheck exact hosted fingerprints after restoration, then install on copy.
psql_synthetic -f /repo/qa/sql/connected360-release-chain/baseline_fingerprints.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v48_owner_activity_history_v1.sql
# Certify exact V48 inverse before any dependent stage; then reinstall.
psql_synthetic -f /repo/supabase/release-procedures/connected360_v48_owner_activity_history_v1.rollback.sql
psql_synthetic -c "SELECT gx_test.assert(md5(pg_get_functiondef('public.m26_wearable_v46_my_summary_prod_v1()'::regprocedure))='6dbbb0b2fb17b97fb10cdfb4a158dd33' AND to_regprocedure('public.m26_wearable_v48_my_activity_page_prod_v1(timestamptz,uuid)') IS NULL,'V48 exact rollback');"
v48_install=/repo/supabase/release-procedures/connected360_v48_owner_activity_history_v1.sql
psql_synthetic -f "$v48_install"
echo 'CONNECTED360_V48_EXACT_ROLLBACK_REINSTALL_SUCCESS'
psql_synthetic -f /repo/supabase/release-procedures/connected360_v49_coach_activity_consent_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v50_provider_selective_cleanup_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v51_exercise_storage_v1.sql
# Certify both directions before V52, including private guard and complete rollback.
psql_synthetic -c "SELECT gx_test.assert(NOT has_function_privilege('authenticated','private.m26_v51_assert_storage_prerequisites()','EXECUTE') AND NOT has_function_privilege('service_role','private.m26_v51_assert_storage_prerequisites()','EXECUTE'),'V51 guard inaccessible');"
psql_synthetic -f /repo/supabase/release-procedures/connected360_v51_exercise_storage_v1.rollback.sql
psql_synthetic -c "SELECT gx_test.assert(to_regprocedure('private.m26_v51_assert_storage_prerequisites()') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.m26_wearable_exercise_evidence_v46'::regclass AND attname='active_seconds' AND NOT attisdropped),'V51 exact storage rollback');"
v51_install=/repo/supabase/release-procedures/connected360_v51_exercise_storage_v1.sql
psql_synthetic -f "$v51_install"
echo 'CONNECTED360_V51_ROLLBACK_REINSTALL_SUCCESS'
psql_synthetic -f /repo/supabase/release-procedures/connected360_v52_android_swimming_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v53_apple_exercise_authorization_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v54_apple_exercise_import_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v55_apple_owner_history_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v56_apple_coach_consent_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v57_apple_owner_trends_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v58_apple_coach_trends_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v59_apple_coach_activity_detail_v1.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v60_android_coach_activity_detail_v1.sql
echo 'CONNECTED360_V48_V60_EXACT_INSTALLERS_SUCCESS'
restore_copy gx_v60_restored candidate
# All permission/consent/selective erasure and disable tests run on the
# restored candidate, never on the original V46 database.
psql_synthetic -f /repo/qa/sql/connected360-release-chain/role_lifecycle.sql
psql_synthetic -f /repo/qa/sql/connected360-release-chain/android_isolation.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v60_android_coach_activity_detail_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v59_apple_coach_activity_detail_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v58_apple_coach_trends_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v57_apple_owner_trends_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v56_apple_coach_consent_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v55_apple_owner_history_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v54_apple_exercise_import_v1.rollback.sql
psql_synthetic -f /repo/supabase/release-procedures/connected360_v49_coach_activity_consent_v1.rollback.sql
psql_synthetic -f /repo/qa/sql/connected360-release-chain/disabled_surfaces.sql
echo 'CONNECTED360_V48_V60_SYNTHETIC_ROLE_LIFECYCLE_AND_DISABLE_SUCCESS'
PGDATABASE=postgres psql_synthetic -c "SELECT gx_test.assert(md5(pg_get_functiondef('public.m26_wearable_v46_my_summary_prod_v1()'::regprocedure))='6dbbb0b2fb17b97fb10cdfb4a158dd33' AND to_regprocedure('public.m26_wearable_v48_my_activity_page_prod_v1(timestamptz,uuid)') IS NULL,'original baseline untouched');"
echo 'CONNECTED360_ORIGINAL_BASELINE_PRESERVED_SUCCESS'
