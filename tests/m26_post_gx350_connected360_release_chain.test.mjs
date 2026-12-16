import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
const path='scripts/data-safety/connected360_v48_v58_isolated_pg17.sh';
const source=fs.readFileSync(path,'utf8');
const workflow=fs.readFileSync('.github/workflows/m26-c-connected360-isolated-pg17.yml','utf8');
test('provider release chain harness only permits disposable local PG17',()=>{
 assert.equal(spawnSync('bash',['-n',path]).status,0);
 const disposableDbCredential=Array.from({length:64},()=> 'a').join('');
 const env={PATH:process.env.PATH,IBERFIT_PG17_SYNTHETIC_ONLY:'YES',PGHOST:'127.0.0.1',PGPORT:'5432',PGUSER:'postgres',PGDATABASE:'postgres',PGPASSWORD:disposableDbCredential};
 for(const key of Object.keys(env).filter(k=>k!=='PATH')){
  const result=spawnSync('bash',[path],{env:{...env,[key]:'invalid'},encoding:'utf8',timeout:5000});
  assert.equal(result.status,65,key);
  assert.match(result.stderr,/CONNECTED360_CHAIN_ISOLATED_PG17_ONLY/u);
 }
 assert.match(source,/CONNECTED360_CHAIN_FRESH_PG17_REQUIRED/u);
});
test('provider chain runs every unmodified candidate in order and retains the two original jobs',()=>{
 const stages=[...source.matchAll(/-f \/repo\/supabase\/release-procedures\/connected360_v(\d+)_\w+_v1\.sql/g)].map(m=>Number(m[1]));
 assert.deepEqual(stages,Array.from({length:13},(_,i)=>48+i));
 assert.match(source,/baseline_fingerprints\.sql/u);
 assert.match(source,/role_lifecycle\.sql/u);
 assert.match(source,/android_isolation\.sql/u);
 assert.match(source,/disabled_surfaces\.sql/u);
 assert.match(workflow,/isolated-pg17-provider-release-chain:/u);
 assert.match(workflow,/isolated-pg17-roles-and-rollback:/u);
 assert.match(workflow,/isolated-pg17-document-consent:/u);
 assert.doesNotMatch(workflow,/secrets\./u);
});

test('disposable PG17 CI uses per-run random credentials, loopback and cleanup',()=>{
 const launcher='scripts/data-safety/run_disposable_pg17_ci.sh';
 const body=fs.readFileSync(launcher,'utf8');
 assert.equal(spawnSync('bash',['-n',launcher]).status,0);
 assert.match(body,/openssl rand -hex 32/u);
 assert.match(body,/add-mask/u);
 assert.match(body,/-p 127\.0\.0\.1:5432:5432/u);
 assert.match(body,/trap 'docker rm -f "\$container_id"/u);
 const expected=[
  'scripts/data-safety/connected360_v48_v58_isolated_pg17.sh',
  'scripts/data-safety/connected_live360_history_isolated_pg17.sh',
  'scripts/data-safety/gx_document_consent_isolated_pg17.sh',
  'scripts/data-safety/gx_reassessment_isolated_pg17.sh',
  'scripts/data-safety/m26_c_v47_isolated_pg17.sh',
 ].sort();
 const invoked=[...workflow.matchAll(/^\s+run: bash scripts\/data-safety\/run_disposable_pg17_ci\.sh (scripts\/data-safety\/[a-z0-9_]+\.sh)$/gmu)].map(m=>m[1]).sort();
 const allowlist=body.match(/^  (scripts\/data-safety\/[a-z0-9_./|]+\.sh(?:\|scripts\/data-safety\/[a-z0-9_./]+\.sh)*)\) ;;$/mu);
 assert.ok(allowlist,'exact runner allowlist');
 assert.deepEqual(invoked,expected,'all five required isolated suites exactly once');
 const stagedWorkflow=fs.readFileSync('.github/workflows/post-gx350-cutover-inventory.yml','utf8');
 const extra='scripts/data-safety/post_gx350_legacy_active_stage_pg17.sh';
 assert.equal((stagedWorkflow.match(/run: bash scripts\/data-safety\/run_disposable_pg17_ci\.sh scripts\/data-safety\/post_gx350_legacy_active_stage_pg17\.sh/gmu)||[]).length,1);
 assert.doesNotMatch(stagedWorkflow,/secrets\./u);
 assert.deepEqual(allowlist[1].split('|').sort(),[...expected,extra].sort(),'launcher permits only the five required suites and the exact legacy compatibility rehearsal');
 assert.match(body,/^\s*\*\) exit 65 ;;$/mu);
 assert.equal((workflow.match(/run_disposable_pg17_ci\.sh scripts\/data-safety\//gu)||[]).length,expected.length);
 assert.doesNotMatch(workflow,/synthetic-local-only/u);
 const result=spawnSync('bash',[launcher,path],{env:{PATH:process.env.PATH},encoding:'utf8',timeout:5000});
 assert.equal(result.status,65);
 assert.match(result.stderr,/DISPOSABLE_PG17_CI_ONLY/u);
});

test('V48 summary transformation and rollback use the exact inverse with pinned catalog hashes',()=>{
 const base='supabase/release-procedures/connected360_v48_owner_activity_history_v1';
 const forward=fs.readFileSync(base+'.sql','utf8'),reverse=fs.readFileSync(base+'.rollback.sql','utf8');
 const pairs=s=>[...s.matchAll(/d:=replace\(d,\$before\$([^]*?)\$before\$,\$after\$([^]*?)\$after\$\);/gu)].map(m=>[m[1],m[2]]);
 assert.equal(pairs(forward).length,5);
 assert.deepEqual(pairs(reverse),pairs(forward).map(([a,b])=>[b,a]));
 for(const text of [forward,reverse]){
  assert.match(text,/6dbbb0b2fb17b97fb10cdfb4a158dd33/u);
  assert.match(text,/74ce2bde4cb3edef05b2be6e6ed0d071/u);
  assert.match(text,/M26_V48_SUMMARY_VERIFY_DRIFT/u);
  assert.doesNotMatch(text,/CREATE OR REPLACE FUNCTION public\.m26_wearable_v46_my_summary_prod_v1/u);
 }
 assert.match(source,/CONNECTED360_V48_EXACT_ROLLBACK_REINSTALL_SUCCESS/u);
});

test('provider chain restores separate synthetic databases before install and before authorization lifecycle',()=>{
 const first=source.indexOf('restore_copy gx_v46_restored baseline'),second=source.indexOf('restore_copy gx_v60_restored candidate');
 assert.ok(first>source.indexOf('baseline_fingerprints.sql')&&first<source.indexOf('-f /repo/supabase/release-procedures/connected360_v48_'));
 assert.ok(second>source.indexOf('CONNECTED360_V48_V60_EXACT_INSTALLERS_SUCCESS')&&second<source.indexOf('role_lifecycle.sql'));
 for(const part of ['pg_dump --format=custom','pg_restore --exit-on-error --single-transaction','createdb --template=template0','before_schema','before_rows','after_schema','after_rows','CONNECTED360_RESTORE_DIGEST_MISMATCH','CONNECTED360_ORIGINAL_BASELINE_PRESERVED_SUCCESS'])assert.ok(source.includes(part),part);
 assert.doesNotMatch(source,/--no-acl|--no-privileges|--no-owner|--clean/);
 assert.match(source,/trap 'rm -rf -- "\$work"' EXIT/);
});

test('restore failures distinguish exact schema and synthetic row digests and expose bounded schema-only diagnostics',()=>{
 assert.match(source,/schema_snapshot "\$work\/\$stage\.before\.sql"/);
 assert.match(source,/schema_snapshot "\$work\/\$stage\.after\.sql"/);
 assert.match(source,/diff -u "\$work\/\$stage\.before\.sql" "\$work\/\$stage\.after\.sql"/);
 assert.match(source,/head -n 160 "\$work\/\$stage\.diff"/);
 assert.match(source,/synthetic_rows_before=\$before_rows synthetic_rows_after=\$after_rows/);
 assert.match(source,/\[\[ "\$before_schema" == "\$after_schema" && "\$before_rows" == "\$after_rows" \]\] \|\| return 65/);
});

test('restore canonicalization accepts only the four observed associative CHECK rewrites',()=>{
 const start=source.indexOf("normalize_schema_snapshot(){"),end=source.indexOf("\nschema_snapshot(){",start);
 assert.ok(start>=0&&end>start);
 const fn=source.slice(start,end);
 const pairs=[["    CONSTRAINT m26_wearable_exercise_evidence_v46_aggregation_time_zone_check CHECK (((aggregation_time_zone IS NULL) OR (((length(aggregation_time_zone) >= 1) AND (length(aggregation_time_zone) <= 80)) AND (aggregation_time_zone ~ '^[A-Za-z0-9_.+-]+(/[A-Za-z0-9_.+-]+)*$'::text)))),","    CONSTRAINT m26_wearable_exercise_evidence_v46_aggregation_time_zone_check CHECK (((aggregation_time_zone IS NULL) OR ((length(aggregation_time_zone) >= 1) AND (length(aggregation_time_zone) <= 80) AND (aggregation_time_zone ~ '^[A-Za-z0-9_.+-]+(/[A-Za-z0-9_.+-]+)*$'::text)))),"],["    CONSTRAINT m26_wearable_heart_rate_daily_v46_aggregation_time_zone_check CHECK (((aggregation_time_zone IS NULL) OR (((length(aggregation_time_zone) >= 1) AND (length(aggregation_time_zone) <= 80)) AND (aggregation_time_zone ~ '^[A-Za-z0-9_.+-]+(/[A-Za-z0-9_.+-]+)*$'::text)))),","    CONSTRAINT m26_wearable_heart_rate_daily_v46_aggregation_time_zone_check CHECK (((aggregation_time_zone IS NULL) OR ((length(aggregation_time_zone) >= 1) AND (length(aggregation_time_zone) <= 80) AND (aggregation_time_zone ~ '^[A-Za-z0-9_.+-]+(/[A-Za-z0-9_.+-]+)*$'::text)))),"],["    CONSTRAINT m26_wearable_v46_consents_prod_scopes_check CHECK ((((cardinality(scopes) >= 1) AND (cardinality(scopes) <= 2)) AND (scopes <@ ARRAY['generalHeartRate'::text, 'exerciseSessions'::text])))","    CONSTRAINT m26_wearable_v46_consents_prod_scopes_check CHECK (((cardinality(scopes) >= 1) AND (cardinality(scopes) <= 2) AND (scopes <@ ARRAY['generalHeartRate'::text, 'exerciseSessions'::text])))"],["    CONSTRAINT m26_wearable_v47_consents_prod_scopes_check CHECK ((((cardinality(scopes) >= 1) AND (cardinality(scopes) <= 3)) AND (scopes <@ ARRAY['steps'::text, 'sleepMinutes'::text, 'restingHeartRate'::text])))","    CONSTRAINT m26_wearable_v47_consents_prod_scopes_check CHECK (((cardinality(scopes) >= 1) AND (cardinality(scopes) <= 3) AND (scopes <@ ARRAY['steps'::text, 'sleepMinutes'::text, 'restingHeartRate'::text])))"]];
 const changed=pairs[0][0].replace('<= 80','<= 81');
 const acl='GRANT SELECT ON TABLE public.m26_wearable_exercise_evidence_v46 TO authenticated;';
 const input=[...pairs.flatMap(([a,b])=>[a,b]),changed,acl,'\\restrict randomkey','\\unrestrict randomkey'].join('\n')+'\n';
 const expected=[...pairs.flatMap(([,b])=>[b,b]),changed,acl].join('\n')+'\n';
 const result=spawnSync('bash',['-c',fn+'\nnormalize_schema_snapshot'],{input,encoding:'utf8',timeout:5000});
 assert.equal(result.status,0,result.stderr);
 assert.equal(result.stdout,expected);
});

test('QA compatibility rehearsal uses existing V46 storage and rolls back exact historical bodies atomically',()=>{
 for(const part of ['qa_bridge_fixture.sql','qa_bridge_cut.sql','qa_bridge_verify.sql','CONNECTED360_QA_BRIDGE_TRANSACTION_ROLLBACK_SUCCESS'])assert.ok(source.includes(part),part);
 const cut=fs.readFileSync('qa/sql/connected360-release-chain/qa_bridge_cut.sql','utf8');
 for(const part of ['024494d9c2e9ba98e72cc1623b089480','d9565a3f385fc5e52882fe0fb18b121b','693072671ff3162dcd57756f2eb2a0e7','REVOKE EXECUTE','DROP TRIGGER m26_wearable_v46_cleanup_on_delete_consent_qa_v1','DROP TRIGGER m26_wearable_v46_cleanup_on_erase_all_qa_v1'])assert.ok(cut.includes(part),part);
 assert.doesNotMatch(cut,/DROP TABLE|DROP FUNCTION|GRANT EXECUTE|DELETE FROM/i);
 const verify=fs.readFileSync('qa/sql/connected360-release-chain/qa_bridge_verify.sql','utf8');
 for(const part of ['preserves storage OIDs and rows','one cleanup per event','legacy definitions preserved','legacy writers suspended','closed production writer denied'])assert.ok(verify.includes(part),part);
 assert.ok(source.indexOf('CONNECTED360_QA_BRIDGE_TRANSACTION_ROLLBACK_SUCCESS')<source.indexOf('restore_copy gx_v46_restored baseline'));
});

test('full bridged QA variant uses the same restored candidate and preserves legacy evidence and closed writers',()=>{
 for(const part of ['qa_bridge_rehearsal ROLLBACK','qa_bridge_rehearsal COMMIT','--maintenance-db=template1 --template=postgres gx_qa_bridge','restore_copy gx_qa_v46_restored qa_baseline','restore_copy gx_qa_v60_restored qa_candidate','legacy_observation_digest','QA legacy writers remain inaccessible','QA candidate has one cleanup per event','CONNECTED360_QA_BRIDGE_FULL_CHAIN_RESTORE_AND_LIFECYCLE_SUCCESS','CONNECTED360_ORIGINAL_QA_BRIDGE_BASELINE_PRESERVED_SUCCESS'])assert.ok(source.includes(part),part);
 assert.equal((source.match(/^run_provider_candidate$/gm)||[]).length,2);
 assert.match(source,/anon','authenticated','service_role/);
 assert.match(source,/jsonb_agg\(to_jsonb\(t\) ORDER BY to_jsonb\(t\)::text COLLATE "C"\)/);
 assert.match(source,/n\.nspname IN \('public','private','auth','gx_test'\)/);
 assert.match(source,/\[\[ "\$\(legacy_observation_digest\)" == "\$legacy_before" \]\]/);
});

test('synthetic digest binds its row alias and the integral register retains all master criteria',()=>{
 assert.match(source,/FROM %I\.%I AS t'/);
 const register=fs.readFileSync('docs/product/IBERFIT_POST_GX350_INTEGRAL_CLOSURE_REGISTER.md','utf8');
 const gx=[...register.matchAll(/^\| GX(\d{2}) \|/gm)].map(m=>Number(m[1]));
 assert.deepEqual(gx,Array.from({length:48},(_,i)=>i+1));
 for(const [heading,next,count] of [['## Signature Elite 1–9','## UNIVERSAL 1–22',9],['## UNIVERSAL 1–22','## Rutas y familias',22]]){
  const segment=register.split(heading)[1]?.split(next)[0]||'';
  assert.deepEqual([...segment.matchAll(/^(\d+)\. /gm)].map(m=>Number(m[1])),Array.from({length:count},(_,i)=>i+1));
 }
});
