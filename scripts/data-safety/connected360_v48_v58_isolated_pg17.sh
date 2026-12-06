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
# Exact pairs from run 46565128682; no general SQL normalization.
normalize_schema_snapshot(){
  python3 -c "$(cat <<'PY_NORMALIZE_SCHEMA'
import sys
pairs = {
    "    CONSTRAINT m26_wearable_exercise_evidence_v46_aggregation_time_zone_check CHECK (((aggregation_time_zone IS NULL) OR (((length(aggregation_time_zone) >= 1) AND (length(aggregation_time_zone) <= 80)) AND (aggregation_time_zone ~ '^[A-Za-z0-9_.+-]+(/[A-Za-z0-9_.+-]+)*$'::text)))),": "    CONSTRAINT m26_wearable_exercise_evidence_v46_aggregation_time_zone_check CHECK (((aggregation_time_zone IS NULL) OR ((length(aggregation_time_zone) >= 1) AND (length(aggregation_time_zone) <= 80) AND (aggregation_time_zone ~ '^[A-Za-z0-9_.+-]+(/[A-Za-z0-9_.+-]+)*$'::text)))),",
    "    CONSTRAINT m26_wearable_heart_rate_daily_v46_aggregation_time_zone_check CHECK (((aggregation_time_zone IS NULL) OR (((length(aggregation_time_zone) >= 1) AND (length(aggregation_time_zone) <= 80)) AND (aggregation_time_zone ~ '^[A-Za-z0-9_.+-]+(/[A-Za-z0-9_.+-]+)*$'::text)))),": "    CONSTRAINT m26_wearable_heart_rate_daily_v46_aggregation_time_zone_check CHECK (((aggregation_time_zone IS NULL) OR ((length(aggregation_time_zone) >= 1) AND (length(aggregation_time_zone) <= 80) AND (aggregation_time_zone ~ '^[A-Za-z0-9_.+-]+(/[A-Za-z0-9_.+-]+)*$'::text)))),",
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
  pgtool pg_dump --schema-only --format=plain | normalize_schema_snapshot > "$1"
  [[ -s "$1" ]]
}
schema_digest(){
  sha256sum "$1" | cut -d ' ' -f 1
}
# Hash all ordinary synthetic tables, including the full authorization ledger,
# legacy events, daily metrics and the bridge row, not only the original subset.
# No personal data is present; emit only a digest, never row contents.
fixture_digest(){
  psql_synthetic -At <<'SQL' | sha256sum | cut -d ' ' -f 1
SELECT format('SELECT %L, md5(coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text COLLATE "C"),''[]''::jsonb)::text) FROM %I.%I AS t',
              n.nspname||'.'||c.relname,n.nspname,c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname IN ('public','private','auth','gx_test') AND c.relkind IN ('r','p')
ORDER BY n.nspname COLLATE "C",c.relname COLLATE "C"
\gexec
SQL
}
restore_copy(){
  local target="$1" stage="$2" original="$PGDATABASE" before_schema before_rows after_schema after_rows
  case "$original:$target:$stage" in
    postgres:gx_v46_restored:baseline|gx_v46_restored:gx_v60_restored:candidate|gx_qa_bridge:gx_qa_v46_restored:qa_baseline|gx_qa_v46_restored:gx_qa_v60_restored:qa_candidate) ;;
    *) echo 'CONNECTED360_RESTORE_TARGET_DENIED' >&2; return 65 ;;
  esac
  schema_snapshot "$work/$stage.before.sql"
  before_schema="$(schema_digest "$work/$stage.before.sql")"
  before_rows="$(fixture_digest)"
  [[ "$before_schema" =~ ^[a-f0-9]{64}$ && "$before_rows" =~ ^[a-f0-9]{64}$ ]]
  pgtool pg_dump --format=custom > "$work/$stage.dump"
  [[ -s "$work/$stage.dump" ]]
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
# Reuse the exact same bridge transaction for rollback rehearsal and a
# committed variant on an isolated synthetic copy. Never on hosted QA.
qa_bridge_rehearsal(){
  case "$PGDATABASE:$1" in
    postgres:ROLLBACK|gx_qa_bridge:COMMIT) ;;
    *) echo 'CONNECTED360_QA_BRIDGE_TARGET_DENIED' >&2; return 65 ;;
  esac
{
  printf 'BEGIN;\n'
  cat qa/sql/connected360-release-chain/qa_bridge_fixture.sql
  cat qa/sql/connected360-release-chain/qa_bridge_cut.sql
  # Keep the historical DDL unchanged except its exact outer transaction.
  python3 - <<'PY_QA_BRIDGE'
from pathlib import Path
for path in (
    "supabase/migrations/20261012160000_connected360_production_native_e2e_macro.sql",
    "supabase/migrations/20261012230000_connected360_v47_prod_daily_health_macro.sql",
):
    lines = Path(path).read_text().splitlines(keepends=True)
    assert sum(line.strip() == "BEGIN;" for line in lines) == 1
    assert sum(line.strip() == "COMMIT;" for line in lines) == 1
    print("".join(line for line in lines if line.strip() not in ("BEGIN;", "COMMIT;")), end="")
PY_QA_BRIDGE
  cat qa/sql/connected360-release-chain/qa_bridge_verify.sql
  printf '\n%s;\n' "$1"
} | psql_synthetic
}
qa_bridge_rehearsal ROLLBACK
psql_synthetic -c "SELECT gx_test.assert(to_regprocedure('public.m26_wearable_v46_cleanup_qa_v1()') IS NULL AND to_regclass('public.m26_wearable_v46_release_control_prod') IS NULL AND NOT EXISTS(SELECT 1 FROM public.m26_wearable_exercise_evidence_v46),'QA rehearsal rolled back completely');"
echo 'CONNECTED360_QA_BRIDGE_TRANSACTION_ROLLBACK_SUCCESS'

# Certify the exact rollback-only hosted-QA assembly on a separate disposable
# baseline before running the existing provider chains. No hosted connection.
(
  pgtool createdb --maintenance-db=template1 --template=postgres gx_hosted_qa_rehearsal
  export PGDATABASE=gx_hosted_qa_rehearsal
  # Use the exact legacy definitions and ACLs, not the nonempty fixture tail.
  # The hosted assembly intentionally refuses nonempty V46 storage.
  python3 - <<'PY_EMPTY_QA' | psql_synthetic
from pathlib import Path
body=Path("qa/sql/connected360-release-chain/qa_bridge_fixture.sql").read_text()
marker="-- An independent synthetic legacy owner"
assert body.count(marker)==1
print(body.split(marker,1)[0],end="")
PY_EMPTY_QA
  psql_synthetic <<'SQL'
CREATE FUNCTION public.iberfit_environment() RETURNS jsonb
 LANGUAGE sql STABLE SET search_path TO '' AS $f$
 SELECT jsonb_build_object(
  'environment',coalesce(nullif(current_setting('gx_rehearsal.environment',true),''),'QA'),
  'realDataAllowed',false,'productionBlocked',true)
$f$;
SQL
  node tests/m26_post_gx350_hosted_qa_rehearsal.test.mjs --emit-rollback-only > "$work/hosted-qa-rollback-only.sql"
  [[ -s "$work/hosted-qa-rollback-only.sql" ]]
  # Both the synthetic helper namespace and a simulated PROD marker must
  # deny the exact same generated SQL before any DDL. No override in its code.
  if psql_synthetic < "$work/hosted-qa-rollback-only.sql" > "$work/hosted-qa-denied.log" 2>&1; then
    echo 'CONNECTED360_HOSTED_QA_SYNTHETIC_NAMESPACE_NOT_DENIED' >&2; exit 65
  fi
  grep -q 'CONNECTED360_HOSTED_QA_ONLY' "$work/hosted-qa-denied.log"
  psql_synthetic -c 'ALTER SCHEMA gx_test RENAME TO gx_rehearsal_helpers'
  if { printf "SET gx_rehearsal.environment='PRODUCTION';\n"; cat "$work/hosted-qa-rollback-only.sql"; } | psql_synthetic > "$work/hosted-qa-denied.log" 2>&1; then
    echo 'CONNECTED360_HOSTED_QA_PRODUCTION_NOT_DENIED' >&2; exit 65
  fi
  grep -q 'CONNECTED360_HOSTED_QA_ONLY' "$work/hosted-qa-denied.log"
  schema_snapshot "$work/hosted-qa-before.sql"
  before="$(fixture_digest)"
  if ! psql_synthetic < "$work/hosted-qa-rollback-only.sql" > "$work/hosted-qa-result.log" 2>&1; then
    cat "$work/hosted-qa-result.log" >&2
    exit 65
  fi
  grep -q 'CONNECTED360_HOSTED_QA_CLOSED_CHAIN_CHECKED' "$work/hosted-qa-result.log"
  schema_snapshot "$work/hosted-qa-after.sql"
  after="$(fixture_digest)"
  cmp -s "$work/hosted-qa-before.sql" "$work/hosted-qa-after.sql"
  [[ "$before" =~ ^[a-f0-9]{64}$ && "$before" == "$after" ]]
  preflight_after="$(psql_synthetic -At -f /repo/qa/sql/connected360-release-chain/hosted_catalog_preflight.sql)"
  [[ "$preflight_after" == QA_BRIDGE_REQUIRED\|* ]]
  echo 'CONNECTED360_HOSTED_QA_EXACT_ASSEMBLY_ROLLBACK_AND_DENIAL_SUCCESS'
  # Separate committed round-trip on this disposable fixture. The emitter
  # independently pins the exact hosted rollback-only assembly and refuses
  # every database except this named local fixture; no hosted installer.
  node tests/m26_post_gx350_qa_closed_cutover.test.mjs --emit-synthetic-install > "$work/closed-install.sql"
  node tests/m26_post_gx350_qa_closed_cutover.test.mjs --emit-synthetic-inverse > "$work/closed-inverse.sql"
  psql_synthetic -c "INSERT INTO public.m26_wearable_consents_v44(actor_user_id,client_id,provider,action) VALUES('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','health_connect','grant'); INSERT INTO public.m26_wearable_revocation_events_v2(owner_user_id,client_id,provider) VALUES('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','health_connect');"
  schema_snapshot "$work/closed-before.sql"
  before="$(fixture_digest)"
  psql_synthetic < "$work/closed-install.sql"
  # Fail closed while activated or while any candidate ledger contains a row.
  # Inject negative fixtures in the inverse transaction; error rolls them back.
  for mutation in "UPDATE public.m26_wearable_v46_release_control_prod SET enabled=true WHERE id;" "INSERT INTO public.m26_wearable_v47_consents_prod(owner_user_id,client_id,grant_id,revocation_cursor,scopes) VALUES('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000001',0,ARRAY['steps']);"; do
    if { printf 'BEGIN;\n%s\n' "$mutation"; tail -n +2 "$work/closed-inverse.sql"; } | psql_synthetic > "$work/closed-denied.log" 2>&1; then
      echo 'CONNECTED360_CLOSED_INVERSE_UNSAFE_ACCEPTANCE' >&2; exit 65
    fi
    grep -q 'C360_CUTOVER_NOT_CLOSED_EMPTY' "$work/closed-denied.log"
  done
  psql_synthetic < "$work/closed-inverse.sql"
  schema_snapshot "$work/closed-after.sql"
  after="$(fixture_digest)"
  if ! cmp -s "$work/closed-before.sql" "$work/closed-after.sql"; then
    diff -u "$work/closed-before.sql" "$work/closed-after.sql" > "$work/closed.diff" || true
    head -n 160 "$work/closed.diff" >&2
    exit 65
  fi
  [[ "$before" =~ ^[a-f0-9]{64}$ && "$before" == "$after" ]]
  preflight_after="$(psql_synthetic -At -f /repo/qa/sql/connected360-release-chain/hosted_catalog_preflight.sql)"
  [[ "$preflight_after" == QA_BRIDGE_REQUIRED\|* ]]
  echo 'CONNECTED360_CLOSED_COMMITTED_INSTALL_INVERSE_SUCCESS'
  # Stage while preserving the legacy explicit-only route. Candidate switches
  # are structurally locked, not merely assumed to stay false.
  node tests/m26_post_gx350_qa_legacy_stage.test.mjs --emit-synthetic-legacy-stage > "$work/legacy-stage.sql"
  node tests/m26_post_gx350_qa_legacy_stage.test.mjs --emit-synthetic-legacy-inverse > "$work/legacy-inverse.sql"
  schema_snapshot "$work/legacy-stage-before.sql"
  psql_synthetic < "$work/legacy-stage.sql"
  psql_synthetic -f /repo/qa/sql/connected360-release-chain/qa_legacy_stage_fixture.sql
  legacy_stage_digest(){
    psql_synthetic -At <<'SQL' | sha256sum | cut -d ' ' -f 1
SELECT md5(coalesce(jsonb_agg(to_jsonb(t)-'active_seconds' ORDER BY t.id),'[]'::jsonb)::text) FROM public.m26_wearable_exercise_evidence_v46 t;
SELECT md5(coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]'::jsonb)::text) FROM public.m26_wearable_heart_rate_daily_v46 t;
SELECT md5(coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb)::text) FROM public.m26_wearable_authorization_sources_v3 t;
SELECT md5(coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb)::text) FROM public.m26_wearable_consents_v44 t;
SELECT md5(coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id),'[]'::jsonb)::text) FROM public.m26_wearable_revocation_events_v2 t;
SQL
  }
  before="$(legacy_stage_digest)"
  [[ "$before" =~ ^[a-f0-9]{64}$ ]]
  # A candidate consent receipt must prevent inverse even with switches closed.
  if { printf 'BEGIN;\n%s\n' "INSERT INTO public.m26_wearable_v47_consents_prod(owner_user_id,client_id,grant_id,revocation_cursor,scopes) VALUES('10000000-0000-4000-8000-000000000003','30000000-0000-4000-8000-000000000002','70000000-0000-4000-8000-000000000003',0,ARRAY['steps']);"; tail -n +2 "$work/legacy-inverse.sql"; } | psql_synthetic > "$work/legacy-inverse-denied.log" 2>&1; then
    echo 'CONNECTED360_LEGACY_STAGE_UNSAFE_INVERSE' >&2; exit 65
  fi
  grep -q 'C360_CUTOVER_NOT_CLOSED_EMPTY' "$work/legacy-inverse-denied.log"
  psql_synthetic < "$work/legacy-inverse.sql"
  schema_snapshot "$work/legacy-stage-after.sql"
  after="$(legacy_stage_digest)"
  [[ "$before" == "$after" ]]
  cmp -s "$work/legacy-stage-before.sql" "$work/legacy-stage-after.sql"
  preflight_after="$(psql_synthetic -At -f /repo/qa/sql/connected360-release-chain/hosted_catalog_preflight.sql)"
  [[ "$preflight_after" == QA_BRIDGE_REQUIRED\|* ]]
  echo 'CONNECTED360_LEGACY_COMPATIBLE_STAGE_AND_DATA_PRESERVING_INVERSE_SUCCESS'
)

# A second isolated baseline starts from the same pristine V46 staging.
pgtool createdb --maintenance-db=template1 --template=postgres gx_qa_bridge
psql_synthetic -f /repo/supabase/migrations/20261012160000_connected360_production_native_e2e_macro.sql
psql_synthetic -f /repo/supabase/migrations/20261012230000_connected360_v47_prod_daily_health_macro.sql
psql_synthetic -f /repo/supabase/migrations/20261103114500_connected360_v47_bounded_owner_history_read.sql
psql_synthetic -f /repo/supabase/migrations/20261111131000_connected360_v47_last_seven_owner_history.sql
psql_synthetic -f /repo/qa/sql/connected360-release-chain/baseline_fingerprints.sql
restore_copy gx_v46_restored baseline
# Focused V48-only activation with legacy V46 running, on restored synthetic
# PROD baseline. Never close the existing service to install a read model.
# All data and DDL here roll back, including the simulated active switch.
v48_active_legacy_proof(){
  [[ "$PGDATABASE" == gx_v46_restored ]] || return 65
  local before after
  before="$(fixture_digest)"
  schema_snapshot "$work/v48-active-before.sql"
  {
    cat <<'SQL'
BEGIN;
UPDATE public.m26_wearable_v46_release_control_prod SET enabled=true WHERE id;
SELECT gx_test.actor('10000000-0000-4000-8000-000000000001');
SET ROLE authenticated;
DO $test$
DECLARE
 g uuid;
 p jsonb;
 t timestamptz := date_trunc('second',now())-interval '1 day';
BEGIN
 g:=(public.m26_wearable_v47_authorize_prod_v1(NULL,0,ARRAY['exerciseSessions','generalHeartRate'])->>'grantId')::uuid;
 PERFORM gx_test.assert(g IS NOT NULL,'legacy grant');
 FOR batch IN 0..1 LOOP
  SELECT jsonb_build_object('schema','iberfit.connected360.v46.ingest.v1','exerciseEvidence',
   jsonb_agg(jsonb_build_object('observationKey',lpad(i::text,64,'0'),'sport','running',
    'startedAt',t-(i/2)*interval '1 hour','endedAt',t-(i/2)*interval '1 hour'+interval '30 minutes',
    'acquiredAt',date_trunc('second',now()),'distanceMeters',5000,'heartRateSamples',100,'avgBpm',145)))
   INTO p FROM generate_series(batch*20+1,least(batch*20+20,25)) i;
  PERFORM gx_test.assert((public.m26_wearable_v46_import_prod_v1(g,p)->>'inserted')::int=CASE WHEN batch=0 THEN 20 ELSE 5 END,'legacy writer before install');
 END LOOP;
 PERFORM gx_test.assert(jsonb_array_length(public.m26_wearable_v46_my_summary_prod_v1()->'exerciseEvidence')=10,'legacy bounded summary before install');
 PERFORM set_config('gx_test.v48_active_grant',g::text,true);
END
$test$;
RESET ROLE;
SQL
    # Exact candidate body, remove only the outer transaction boundary.
    sed ' /^BEGIN;$/d; /^COMMIT;$/d' supabase/release-procedures/connected360_v48_owner_activity_history_v1.sql
    cat <<'SQL'
SELECT gx_test.assert((SELECT enabled FROM public.m26_wearable_v46_release_control_prod WHERE id),'legacy switch untouched');
SET ROLE authenticated;
DO $test$
DECLARE a jsonb; b jsonb; c jsonb; g uuid:=current_setting('gx_test.v48_active_grant')::uuid;
BEGIN
 a:=public.m26_wearable_v48_my_activity_page_prod_v1(NULL,NULL);
 b:=public.m26_wearable_v48_my_activity_page_prod_v1((a#>>'{nextCursor,startedAt}')::timestamptz,(a#>>'{nextCursor,id}')::uuid);
 PERFORM gx_test.assert(jsonb_array_length(a->'exerciseEvidence')=20 AND jsonb_array_length(b->'exerciseEvidence')=5 AND b->'nextCursor'='null'::jsonb,'V48 20+5 terminal pagination');
 PERFORM gx_test.assert((SELECT count(DISTINCT row->>'id')=25 FROM jsonb_array_elements((a->'exerciseEvidence')||(b->'exerciseEvidence')) row),'V48 unique IDs including tied dates');
 PERFORM gx_test.assert(NOT EXISTS(SELECT 1 FROM jsonb_array_elements((a->'exerciseEvidence')||(b->'exerciseEvidence')) row WHERE row->>'authorizationState'<>'current' OR (row->>'avgBpm')::numeric IS DISTINCT FROM 145::numeric),'V48 current grant HR');
 PERFORM gx_test.assert(jsonb_array_length(public.m26_wearable_v46_my_summary_prod_v1()->'exerciseEvidence')=10 AND public.m26_wearable_v46_my_summary_prod_v1()->>'activityHistoryAvailable'='true','legacy summary survives install');
 c:=jsonb_build_object('schema','iberfit.connected360.v46.ingest.v1','exerciseEvidence',jsonb_build_array(jsonb_build_object('observationKey',repeat('f',64),'sport','walking','startedAt',now()-interval '2 hours','endedAt',now()-interval '1 hour','acquiredAt',now(),'distanceMeters',3000)));
 PERFORM gx_test.assert(public.m26_wearable_v46_import_prod_v1(g,c)->>'inserted'='1','legacy writer survives install');
END
$test$;
RESET ROLE;
SELECT gx_test.actor('10000000-0000-4000-8000-000000000003');
SET ROLE authenticated;
SELECT gx_test.assert(jsonb_array_length(public.m26_wearable_v48_my_activity_page_prod_v1(NULL,NULL)->'exerciseEvidence')=0,'foreign owner cannot read active history');
RESET ROLE;
SELECT gx_test.actor('10000000-0000-4000-8000-000000000001');
INSERT INTO public.m26_wearable_revocation_events_v2(owner_user_id,client_id,provider)
 VALUES('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','health_connect');
SET ROLE authenticated;
SELECT gx_test.assert(jsonb_array_length(public.m26_wearable_v48_my_activity_page_prod_v1(NULL,NULL)->'exerciseEvidence')=20,'retained history remains readable');
SELECT gx_test.assert(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.m26_wearable_v48_my_activity_page_prod_v1(NULL,NULL)->'exerciseEvidence') row WHERE row->>'authorizationState'<>'retained' OR row->>'avgBpm' IS NOT NULL OR row->>'heartRateSamples' IS NOT NULL),'revoked grant redacts HR');
RESET ROLE;
SQL
    sed ' /^BEGIN;$/d; /^COMMIT;$/d' supabase/release-procedures/connected360_v48_owner_activity_history_v1.rollback.sql
    cat <<'SQL'
SELECT gx_test.assert((SELECT enabled FROM public.m26_wearable_v46_release_control_prod WHERE id),'legacy switch untouched by inverse');
SELECT gx_test.assert(md5(pg_get_functiondef('public.m26_wearable_v46_my_summary_prod_v1()'::regprocedure))='6dbbb0b2fb17b97fb10cdfb4a158dd33','exact legacy summary inverse');
SELECT gx_test.assert(to_regprocedure('public.m26_wearable_v48_my_activity_page_prod_v1(timestamptz,uuid)') IS NULL,'V48 inverse removes new route');
ROLLBACK;
SQL
  } | psql_synthetic
  after="$(fixture_digest)"
  schema_snapshot "$work/v48-active-after.sql"
  [[ "$before" == "$after" ]] && cmp -s "$work/v48-active-before.sql" "$work/v48-active-after.sql" || return 65
  echo 'CONNECTED360_V48_ACTIVE_LEGACY_25_ROWS_AND_EXACT_INVERSE_SUCCESS'
}
v48_active_legacy_proof
run_provider_candidate(){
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
case "$PGDATABASE" in
  gx_v46_restored) restore_copy gx_v60_restored candidate ;;
  gx_qa_v46_restored) restore_copy gx_qa_v60_restored qa_candidate ;;
  *) echo 'CONNECTED360_CANDIDATE_TARGET_DENIED' >&2; return 65 ;;
esac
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
}
run_provider_candidate
PGDATABASE=postgres psql_synthetic -c "SELECT gx_test.assert(md5(pg_get_functiondef('public.m26_wearable_v46_my_summary_prod_v1()'::regprocedure))='6dbbb0b2fb17b97fb10cdfb4a158dd33' AND to_regprocedure('public.m26_wearable_v48_my_activity_page_prod_v1(timestamptz,uuid)') IS NULL,'original baseline untouched');"
echo 'CONNECTED360_ORIGINAL_BASELINE_PRESERVED_SUCCESS'

# Rehearse the complete candidate against the bridged QA catalog as well.
# The older API definitions remain in place, but cannot be called by API roles.
export PGDATABASE=gx_qa_bridge
qa_bridge_rehearsal COMMIT
psql_synthetic -f /repo/supabase/migrations/20261103114500_connected360_v47_bounded_owner_history_read.sql
psql_synthetic -f /repo/supabase/migrations/20261111131000_connected360_v47_last_seven_owner_history.sql
psql_synthetic -f /repo/qa/sql/connected360-release-chain/baseline_fingerprints.sql
legacy_observation_digest(){
  psql_synthetic -At -c "SELECT md5((to_jsonb(e)-'active_seconds')::text) FROM public.m26_wearable_exercise_evidence_v46 e WHERE id='60000000-0000-4000-8000-000000000001';"
}
qa_bridge_denied(){
  psql_synthetic <<'SQL'
SELECT gx_test.assert(NOT EXISTS(
 SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) AS r(role_name)
 CROSS JOIN unnest(ARRAY['public.m26_wearable_v46_extend_scopes_explicit_qa_v1(uuid,bigint,text[])','public.m26_wearable_v46_import_explicit_qa_v1(uuid,jsonb)']) AS f(signature)
 WHERE has_function_privilege(r.role_name,f.signature,'EXECUTE')),'QA legacy writers remain inaccessible');
SELECT gx_test.assert((SELECT count(*)=2 AND bool_and(tgfoid='public.m26_wearable_v46_cleanup_prod_v1()'::regprocedure AND tgenabled='O') FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'm26_wearable_v46_cleanup%'),'QA candidate has one cleanup per event');
SQL
}
qa_bridge_denied
legacy_before="$(legacy_observation_digest)"
[[ "$legacy_before" =~ ^[a-f0-9]{32}$ ]]
restore_copy gx_qa_v46_restored qa_baseline
run_provider_candidate
qa_bridge_denied
[[ "$(legacy_observation_digest)" == "$legacy_before" ]]
echo 'CONNECTED360_QA_BRIDGE_FULL_CHAIN_RESTORE_AND_LIFECYCLE_SUCCESS'
export PGDATABASE=gx_qa_bridge
qa_bridge_denied
[[ "$(legacy_observation_digest)" == "$legacy_before" ]]
psql_synthetic -c "SELECT gx_test.assert(to_regprocedure('public.m26_wearable_v48_my_activity_page_prod_v1(timestamptz,uuid)') IS NULL,'original bridged QA baseline untouched');"
echo 'CONNECTED360_ORIGINAL_QA_BRIDGE_BASELINE_PRESERVED_SUCCESS'
