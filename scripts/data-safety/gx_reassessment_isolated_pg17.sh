#!/usr/bin/env bash
# CI-only synthetic PostgreSQL; candidate SQL is not rewritten.
set -Eeuo pipefail
if [[ "${IBERFIT_PG17_SYNTHETIC_ONLY:-}" != YES || "${PGHOST:-}" != 127.0.0.1 ||
      "${PGPORT:-}" != 5432 || "${PGUSER:-}" != postgres || "${PGDATABASE:-}" != postgres ||
      ! "${PGPASSWORD:-}" =~ ^[a-f0-9]{64}$ ]]; then
  echo GX_REASSESSMENT_ISOLATED_PG17_ONLY >&2; exit 65
fi
cd "$(dirname "$0")/../.."
psql_synthetic(){
  docker run --interactive --rm --network host \
    -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER -e PGDATABASE \
    -v "$PWD:/repo:ro" postgres:17-alpine psql -X -q -v ON_ERROR_STOP=1 "$@"
}
[[ "$(psql_synthetic -Atc "SELECT current_setting('server_version_num')::int/10000=17 AND NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname IN ('auth','private','gx_test')) AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m'))")" == t ]] || { echo GX_REASSESSMENT_FRESH_PG17_REQUIRED >&2; exit 65; }
psql_synthetic -f /repo/qa/sql/connected360-document/fixture.sql
psql_synthetic -f /repo/qa/sql/gx-reassessment/baseline.sql
# Reconstitute baseline function definitions verbatim; do not run historical
# hosted installer preflights against intentionally synthetic adapters.
python3 - <<'PY' | psql_synthetic
from pathlib import Path
base=Path('supabase/release-procedures')
def read(name):
    return (base/name).read_text()
def between(s,a,b):
    assert s.count(a)==1 and s.count(b)==1
    return s[s.index(a):s.index(b,s.index(a))]
def function(s,name,delimiter='$f$'):
    marker='CREATE FUNCTION '+name+'('
    assert s.count(marker)==1, name
    start=s.index(marker)
    return s[start:s.index(delimiter+';',start)+len(delimiter)+1]
follow=read('gx_followup_v1.sql')
for name in ['text','number','shape','valid','can_coach']:
    print(function(follow,'private.iberfit_gx_followup_'+name+'_v1'))
publication=read('gx_publication_v1.sql')
print(between(publication,'CREATE TABLE private.iberfit_gx_publication_event_v1 (','-- Private helpers are never exposed'))
print(function(publication,'private.iberfit_gx_publication_normalize_v1'))
evidence=read('gx_report_evidence_v1.sql')
for name in ['row','pair_core','evidence_current','body_has_refs','body_current','client_visible']:
    fn='private.iberfit_gx_report_'+('evidence_row' if name=='row' else name)+'_v1'
    print(function(evidence,fn))
print('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC,anon,authenticated,service_role;')
print('GRANT EXECUTE ON FUNCTION private.iberfit_gx_report_client_visible_v1(uuid,uuid) TO authenticated;')
draft=Path('supabase/migrations/20261015141000_m44_report_canonical_draft_bootstrap_v1.sql').read_text()
print(draft)
print('ALTER FUNCTION public.iberfit_m44_create_report_draft_v1(uuid,uuid,jsonb) RENAME TO iberfit_m44_create_report_draft_impl_v1;')
print('REVOKE ALL ON FUNCTION public.iberfit_m44_create_report_draft_impl_v1(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;')
print('GRANT EXECUTE ON FUNCTION public.iberfit_m44_create_report_draft_impl_v1(uuid,uuid,jsonb) TO service_role;')
assurance=Path('supabase/migrations/20261015151000_m44_privileged_assurance_fence_v1.sql').read_text()
print(between(assurance,'CREATE OR REPLACE FUNCTION public.iberfit_m44_require_privileged_assurance_v1()','-- Create private implementations.'))
print(function(assurance,'public.iberfit_m44_create_report_draft_v1','$function$'))
print('REVOKE ALL ON FUNCTION public.iberfit_m44_create_report_draft_v1(uuid,uuid,jsonb) FROM PUBLIC,anon;')
print('GRANT EXECUTE ON FUNCTION public.iberfit_m44_create_report_draft_v1(uuid,uuid,jsonb) TO authenticated,service_role;')
guards=read('gx_report_guards_v1.sql')
start='GRANT EXECUTE ON FUNCTION private.iberfit_gx_report_body_has_refs_v1(jsonb) TO authenticated;'
assert guards.count(start)==1 and guards.rstrip().endswith('COMMIT;')
print(guards[guards.index(start):guards.rindex('COMMIT;')])
print("REVOKE ALL ON FUNCTION public.iberfit_m44_authorize_evolution_report_pdf_v1(uuid),public.iberfit_m44_prepare_evolution_report_issue_v1(uuid) FROM PUBLIC,anon;")
print("GRANT EXECUTE ON FUNCTION public.iberfit_m44_authorize_evolution_report_pdf_v1(uuid),public.iberfit_m44_prepare_evolution_report_issue_v1(uuid) TO authenticated,service_role;")
PY
dir=/repo/supabase/release-procedures
guard="$dir/gx_reassessment_report_guard_v1.sql"
draft="$dir/gx_reassessment_draft_creation_v1.sql"
undo_guard="$dir/gx_reassessment_report_guard_v1.rollback.sql"
undo_draft="$dir/gx_reassessment_draft_creation_v1.rollback.sql"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
expect_fail(){
  if psql_synthetic -f "$1" >"$work/denial.log" 2>&1; then
    echo "GX_REASSESSMENT_EXPECTED_DENIAL: $2" >&2; exit 1
  fi
  grep -Fq "$2" "$work/denial.log" || { cat "$work/denial.log" >&2; exit 1; }
}
orphan="INSERT INTO public.domain_entities_v26(entity_type,entity_id,client_id,status,revision,body) VALUES ('report','90000000-0000-4000-8000-000000000099','30000000-0000-4000-8000-000000000001','borrador',1,'{\"reportType\":\"reassessment\"}')"
remove_orphan="DELETE FROM public.domain_entities_v26 WHERE entity_id='90000000-0000-4000-8000-000000000099'"
psql_synthetic -c "$orphan"
expect_fail "$guard" GX_REASSESSMENT_BASELINE_DRIFT
psql_synthetic -c "$remove_orphan"
psql_synthetic -f "$guard"
psql_synthetic -f "$draft"
expect_fail "$undo_guard" GX_REASSESSMENT_ROLLBACK_REQUIRES_DRAFT_CREATION_ROLLBACK
psql_synthetic -f "$undo_draft"
psql_synthetic -c "$orphan"
expect_fail "$undo_guard" GX_REASSESSMENT_ROLLBACK_REQUIRES_RETAINED_HISTORY_PLAN
psql_synthetic -c "$remove_orphan"
psql_synthetic -f "$undo_guard"
psql_synthetic -c "SELECT gx_test.assert(md5(pg_get_functiondef('private.iberfit_gx_report_body_current_v1(uuid,jsonb)'::regprocedure))='e8c34e1e1937f57f5f3feafbe4c02f12' AND to_regprocedure('private.iberfit_gx_reassessment_body_current_v1(uuid,jsonb)') IS NULL,'exact empty guard rollback');"
psql_synthetic -f "$guard"
psql_synthetic -f "$draft"
psql_synthetic -f /repo/qa/sql/gx-reassessment/lifecycle.sql
psql_synthetic -f "$undo_draft"
expect_fail "$undo_guard" GX_REASSESSMENT_ROLLBACK_REQUIRES_RETAINED_HISTORY_PLAN
psql_synthetic -c "SELECT gx_test.assert((SELECT count(*) FROM public.reports WHERE report_type='reassessment')=1 AND (SELECT count(*) FROM public.domain_entities_v26 WHERE body->>'reportType'='reassessment')=1,'rollback retains both ledgers');"
echo GX_REASSESSMENT_EXACT_INSTALL_ROLLBACK_LIFECYCLE_PG17_OK
