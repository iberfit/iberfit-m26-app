// Synthetic PostgreSQL only: proof of atomic staging with old Android service ON.
// Never emit a production installer. The database guard and fixture are mandatory.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {loadInventory,verifyInventory} from '../../scripts/ops/verify_post_gx350_cutover_inventory.mjs';
const m=loadInventory();verifyInventory(m);
const read=p=>execFileSync('/usr/bin/git',['show',m.sourceSha+':'+p],{encoding:'utf8',maxBuffer:2*1024*1024});
const bodies=m.connected360Order.map(p=>{
 const s=read(p);assert.equal((s.match(/^BEGIN;$/gm)||[]).length,1);assert.equal((s.match(/^COMMIT;$/gm)||[]).length,1);
 assert.ok(s.trimEnd().endsWith('COMMIT;'));return s.replace(/^BEGIN;$/m,'').replace(/^COMMIT;$/m,'');
});
assert.equal(bodies.length,13);
const fault=process.argv[2]==='--inject-failure';
assert.ok(process.argv.length===2||(process.argv.length===3&&fault));
const begin=`BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
DO $fixture$ BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres' OR to_regnamespace('gx_test') IS NULL
 OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 THEN RAISE EXCEPTION 'C360_ACTIVE_STAGE_FIXTURE_ONLY'; END IF;
END $fixture$;
LOCK TABLE public.m26_wearable_v46_release_control_prod IN ACCESS EXCLUSIVE MODE;
SELECT gx_test.assert((SELECT count(*)=1 AND bool_and(enabled) FROM public.m26_wearable_v46_release_control_prod),'old release active before staging');
CREATE TEMP TABLE stage_before_functions ON COMMIT DROP AS SELECT p.oid,n.nspname,p.proname,
 has_function_privilege('anon',p.oid,'EXECUTE') AS a,has_function_privilege('authenticated',p.oid,'EXECUTE') AS u,has_function_privilege('service_role',p.oid,'EXECUTE') AS s
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','private');
CREATE TEMP TABLE stage_before_tables ON COMMIT DROP AS SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private') AND c.relkind IN ('r','p');
CREATE TEMP TABLE stage_before_switch ON COMMIT DROP AS SELECT to_jsonb(t) AS body FROM public.m26_wearable_v46_release_control_prod t;
CREATE TEMP TABLE stage_before_summary ON COMMIT DROP AS SELECT pg_get_functiondef('public.m26_wearable_v46_my_summary_prod_v1()'::regprocedure) AS definition;
UPDATE public.m26_wearable_v46_release_control_prod SET enabled=false WHERE id;
`;
const end=`
-- New functionality remains inaccessible to API actors. The old summary is
-- kept byte-for-byte, so it cannot advertise history while the RPC is closed.
DO $close$ DECLARE f record; BEGIN
 FOR f IN SELECT p.oid,n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) args
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname IN ('public','private') AND NOT EXISTS(SELECT 1 FROM stage_before_functions b WHERE b.oid=p.oid)
 LOOP
  IF f.proname !~ '^m26_(wearable_)?v(48|49|5[0-9]|60)_' THEN RAISE EXCEPTION 'C360_STAGE_UNEXPECTED_ROUTINE'; END IF;
  EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM PUBLIC,anon,authenticated,service_role',f.nspname,f.proname,f.args);
 END LOOP;
 EXECUTE (SELECT definition FROM stage_before_summary);
END $close$;
ALTER TABLE public.m26_wearable_v46_release_control_prod ADD CONSTRAINT c360_active_stage_new_providers_closed CHECK (NOT swimming_enabled AND NOT apple_exercise_enabled);
UPDATE public.m26_wearable_v46_release_control_prod SET enabled=true WHERE id;
SELECT gx_test.assert((SELECT (to_jsonb(t)-'swimming_enabled'-'apple_exercise_enabled')=(SELECT body FROM stage_before_switch) AND NOT swimming_enabled AND NOT apple_exercise_enabled FROM public.m26_wearable_v46_release_control_prod t),'original switch metadata preserved');
SELECT gx_test.assert(NOT EXISTS(SELECT 1 FROM stage_before_functions b LEFT JOIN pg_proc p ON p.oid=b.oid WHERE p.oid IS NULL OR b.a IS DISTINCT FROM has_function_privilege('anon',p.oid,'EXECUTE') OR b.u IS DISTINCT FROM has_function_privilege('authenticated',p.oid,'EXECUTE') OR b.s IS DISTINCT FROM has_function_privilege('service_role',p.oid,'EXECUTE')),'legacy RPC permissions preserved');
SELECT gx_test.assert(NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE n.nspname IN ('public','private') AND NOT EXISTS(SELECT 1 FROM stage_before_functions b WHERE b.oid=p.oid) AND has_function_privilege(r.role_name,p.oid,'EXECUTE')),'every new routine denied to API roles');
SELECT gx_test.assert(NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role_name) WHERE n.nspname IN ('public','private') AND c.relkind IN ('r','p') AND NOT EXISTS(SELECT 1 FROM stage_before_tables b WHERE b.oid=c.oid) AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR has_table_privilege(r.role_name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))),'new ledgers forced RLS and no direct grants');
SELECT gx_test.assert(md5(pg_get_functiondef('public.m26_wearable_v46_my_summary_prod_v1()'::regprocedure))='6dbbb0b2fb17b97fb10cdfb4a158dd33','legacy summary exact');
COMMIT;
`;
const closing=fault?end.replace(/\nCOMMIT;\n$/u,"\nDO $fault$ BEGIN RAISE EXCEPTION 'C360_ACTIVE_STAGE_INJECTED_FAILURE'; END $fault$;\nCOMMIT;\n"):end;
if(fault)assert.ok(closing.includes('C360_ACTIVE_STAGE_INJECTED_FAILURE'));
process.stdout.write(begin+'\n'+bodies.join('\n')+'\n'+closing);
