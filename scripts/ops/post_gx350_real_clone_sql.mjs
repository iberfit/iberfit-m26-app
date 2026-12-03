// Protected restored-clone transaction only. Never a production installer.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {loadInventory,verifyInventory} from './verify_post_gx350_cutover_inventory.mjs';
const e=process.env;
assert.equal(e.GITHUB_ACTIONS,'true');assert.equal(e.RUNNER_OS,'Linux');
assert.equal(e.GITHUB_REF,'refs/heads/canary/rc74-4');
assert.equal(e.IBERFIT_POST_GX350_REAL_CLONE,'YES');
assert.equal(e.PGHOST,'127.0.0.1');assert.equal(e.PGPORT,'5432');assert.equal(e.PGDATABASE,'iberfit_recovery_acl_test');
for(const key of ['IBERFIT_PROD_DATABASE_URL','SUPABASE_ACCESS_TOKEN','IBERFIT_PROD_STORAGE_SERVICE_KEY','IBERFIT_BACKUP_PASSPHRASE','DATABASE_URL','SUPABASE_DB_URL','GITHUB_TOKEN','GH_TOKEN'])assert.ok(!e[key],'forbidden environment');
const m=loadInventory();verifyInventory(m);
assert.equal(m.sourceSha,'96738afed67fbbb042c79ee7ab40f6734d946cff');
const o=JSON.parse(readFileSync(new URL('../../docs/ops/POST_GX350_SQL_ORDER_REVIEW.json',import.meta.url),'utf8'));
assert.equal(o.sourceSha,m.sourceSha);
assert.equal(o.productionAuthorized,false);
assert.deepEqual([...o.installOrder].sort((a,b)=>a<b?-1:a>b?1:0),m.sqlPairs.map(x=>x.install).sort((a,b)=>a<b?-1:a>b?1:0));
assert.deepEqual(o.installOrder.slice(0,13),m.connected360Order);
const read=p=>execFileSync('/usr/bin/git',['show',m.sourceSha+':'+p],{encoding:'utf8',maxBuffer:2*1024*1024});
const statements=o.installOrder.map((p,i)=>{
 const s=read(p);
 assert.equal((s.match(/^BEGIN;$/gm)||[]).length,1);assert.equal((s.match(/^COMMIT;$/gm)||[]).length,1);
 assert.ok(s.trimEnd().endsWith('COMMIT;'));
 return '\\echo POST_GX350_REAL_STEP_'+String(i+1).padStart(2,'0')+'\n'+s.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'');
});
const begin=`BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
SET LOCAL ROLE postgres;
DO $guard$ BEGIN
 IF current_database()<>'iberfit_recovery_acl_test' OR current_user<>'postgres'
 OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 OR to_regnamespace('gx_test') IS NOT NULL
 OR (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='environment') IS DISTINCT FROM 'PRODUCTION'
 OR NOT EXISTS(SELECT 1 FROM public.m26_wearable_v46_release_control_prod WHERE id AND enabled)
 OR (SELECT count(*) FROM public.m26_wearable_v46_release_control_prod)<>1
 OR to_regprocedure('public.m26_wearable_v48_my_activity_page_prod_v1(timestamptz,uuid)') IS NOT NULL
 OR to_regprocedure('public.m26_wearable_v60_android_coach_activity_page_v1(uuid,timestamptz,uuid)') IS NOT NULL
 THEN RAISE EXCEPTION 'POST_GX350_REAL_CLONE_BASELINE_REJECTED'; END IF;
END $guard$;
LOCK TABLE public.m26_wearable_v46_release_control_prod IN ACCESS EXCLUSIVE MODE;
CREATE TEMP TABLE stage_before_functions ON COMMIT DROP AS SELECT p.oid,n.nspname,p.proname,
 has_function_privilege('anon',p.oid,'EXECUTE') AS a,has_function_privilege('authenticated',p.oid,'EXECUTE') AS u,has_function_privilege('service_role',p.oid,'EXECUTE') AS s
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','private');
CREATE TEMP TABLE stage_before_tables ON COMMIT DROP AS SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private') AND c.relkind IN ('r','p');
CREATE TEMP TABLE stage_before_switch ON COMMIT DROP AS SELECT to_jsonb(t) AS body FROM public.m26_wearable_v46_release_control_prod t;
CREATE TEMP TABLE stage_before_summary ON COMMIT DROP AS SELECT pg_get_functiondef('public.m26_wearable_v46_my_summary_prod_v1()'::regprocedure) AS definition;
UPDATE public.m26_wearable_v46_release_control_prod SET enabled=false WHERE id;
`;
const restoreLegacy=`
-- Restore active legacy service before document stages; no transaction commits.
DO $summary$ BEGIN EXECUTE (SELECT definition FROM stage_before_summary); END $summary$;
ALTER TABLE public.m26_wearable_v46_release_control_prod ADD CONSTRAINT c360_active_stage_new_providers_closed CHECK (NOT swimming_enabled AND NOT apple_exercise_enabled);
UPDATE public.m26_wearable_v46_release_control_prod SET enabled=true WHERE id;
`;
// The restored PROD ACL differs from the original closed-stage expectation.
// Keep service SELECT and existing definer RPCs; remove only direct writes.
// This is deliberately within the rollback-only localhost transaction.
assert.equal(o.installOrder[29],'supabase/release-procedures/gx_connected360_document_issuance_boundary_v1.sql');
const issuanceAcl=`
\\echo POST_GX350_REAL_CHECK_ISSUANCE_ACL
LOCK TABLE public.iberfit_evolution_report_issuances_v1 IN SHARE ROW EXCLUSIVE MODE;
DO $acl$
DECLARE
 ledger regclass:='public.iberfit_evolution_report_issuances_v1'::regclass;
 finalize regprocedure:='public.iberfit_m44_finalize_evolution_report_issue_v1(uuid,uuid,bigint,text,text,text,bigint,text,text,uuid)'::regprocedure;
 withdraw regprocedure:='public.iberfit_m44_withdraw_evolution_report_pdf_v1(uuid,text)'::regprocedure;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=ledger AND relowner='postgres'::regrole AND relrowsecurity)
 OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=finalize AND prosecdef AND proowner='postgres'::regrole)
 OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=withdraw AND prosecdef AND proowner='postgres'::regrole)
 OR NOT has_function_privilege('service_role',finalize,'EXECUTE')
 OR NOT has_function_privilege('authenticated',withdraw,'EXECUTE')
 OR has_function_privilege('anon',finalize,'EXECUTE')
 OR has_function_privilege('authenticated',finalize,'EXECUTE')
 OR has_function_privilege('anon',withdraw,'EXECUTE')
 OR EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated']) a(role_name)
  WHERE has_table_privilege(a.role_name,ledger,'INSERT,UPDATE,DELETE,TRUNCATE')
  OR has_any_column_privilege(a.role_name,ledger,'INSERT,UPDATE'))
 OR NOT has_table_privilege('service_role',ledger,'SELECT')
 OR NOT has_table_privilege('service_role',ledger,'INSERT')
 OR NOT has_table_privilege('service_role',ledger,'UPDATE')
 OR has_table_privilege('service_role',ledger,'DELETE,TRUNCATE')
 OR (SELECT array_agg(a.privilege_type ORDER BY a.privilege_type) FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
     WHERE c.oid=ledger AND a.grantee='service_role'::regrole AND a.grantor='postgres'::regrole AND NOT a.is_grantable)
    IS DISTINCT FROM ARRAY['INSERT','SELECT','UPDATE']::text[]
 THEN RAISE EXCEPTION 'POST_GX350_ISSUANCE_ACL_BASELINE_DRIFT'; END IF;
END $acl$;
REVOKE INSERT,UPDATE ON TABLE public.iberfit_evolution_report_issuances_v1 FROM service_role;
DO $acl$
DECLARE ledger regclass:='public.iberfit_evolution_report_issuances_v1'::regclass;
BEGIN
 IF NOT has_table_privilege('service_role',ledger,'SELECT')
 OR EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) a(role_name)
  WHERE has_table_privilege(a.role_name,ledger,'INSERT,UPDATE,DELETE,TRUNCATE')
  OR has_any_column_privilege(a.role_name,ledger,'INSERT,UPDATE'))
 OR NOT has_function_privilege('service_role','public.iberfit_m44_finalize_evolution_report_issue_v1(uuid,uuid,bigint,text,text,text,bigint,text,text,uuid)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.iberfit_m44_withdraw_evolution_report_pdf_v1(uuid,text)','EXECUTE')
 THEN RAISE EXCEPTION 'POST_GX350_ISSUANCE_ACL_CLOSURE_FAILED'; END IF;
END $acl$;
\\echo POST_GX350_REAL_ISSUANCE_ACL_CLOSED_SELECT_AND_RPC_RETAINED
`;
const end=`
\\echo POST_GX350_REAL_CHECK_CLOSED_BOUNDARIES
DO $close$ DECLARE f record; BEGIN
 FOR f IN SELECT p.oid,n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) args
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('public','private') AND NOT EXISTS(SELECT 1 FROM stage_before_functions b WHERE b.oid=p.oid)
 LOOP
  IF f.proname !~ '^(m26_(wearable_)?v(48|49|5[0-9]|60)_|gx_document_|m26_gx_connected360_|iberfit_gx_|gx_|iberfit_)' THEN RAISE EXCEPTION 'POST_GX350_UNEXPECTED_ROUTINE'; END IF;
  EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM PUBLIC,anon,authenticated,service_role',f.nspname,f.proname,f.args);
 END LOOP;
 IF (SELECT (to_jsonb(t)-'swimming_enabled'-'apple_exercise_enabled') IS DISTINCT FROM (SELECT body FROM stage_before_switch) OR swimming_enabled OR apple_exercise_enabled FROM public.m26_wearable_v46_release_control_prod t)
 OR EXISTS(SELECT 1 FROM stage_before_functions b LEFT JOIN pg_proc p ON p.oid=b.oid WHERE p.oid IS NULL OR b.a IS DISTINCT FROM has_function_privilege('anon',p.oid,'EXECUTE') OR b.u IS DISTINCT FROM has_function_privilege('authenticated',p.oid,'EXECUTE') OR b.s IS DISTINCT FROM has_function_privilege('service_role',p.oid,'EXECUTE'))
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE n.nspname IN ('public','private') AND NOT EXISTS(SELECT 1 FROM stage_before_functions b WHERE b.oid=p.oid) AND has_function_privilege(r.role_name,p.oid,'EXECUTE'))
 OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE n.nspname IN ('public','private') AND c.relkind IN ('r','p') AND NOT EXISTS(SELECT 1 FROM stage_before_tables b WHERE b.oid=c.oid) AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR has_table_privilege(r.role_name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')))
 OR md5(pg_get_functiondef('public.m26_wearable_v46_my_summary_prod_v1()'::regprocedure)) IS DISTINCT FROM '6dbbb0b2fb17b97fb10cdfb4a158dd33'
 THEN RAISE EXCEPTION 'POST_GX350_REAL_CLOSED_BOUNDARY_DRIFT'; END IF;
END $close$;
ROLLBACK;
\\echo POST_GX350_REAL_TRANSACTION_ROLLED_BACK
`;
process.stdout.write(begin+'\n'+statements.slice(0,13).join('\n')+'\n'+restoreLegacy+'\n'+statements.slice(13,29).join('\n')+'\n'+issuanceAcl+'\n'+statements.slice(29).join('\n')+'\n'+end);
