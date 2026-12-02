// Disposable PG17 closed-install/inverse certification. Not a hosted installer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const exact=execFileSync(process.execPath,['tests/m26_post_gx350_hosted_qa_rehearsal.test.mjs','--emit-rollback-only'],{encoding:'utf8',maxBuffer:1024*1024});
const sha=createHash('sha1').update('blob '+Buffer.byteLength(exact)+'\0').update(exact).digest('hex');
const expectedAssemblySha='21cc927f8b47983f0bbc611f21026c264d5df2b3';
function requireAssembly(condition,reason){if(!condition)throw new Error('C360_CUTOVER_ASSEMBLY_'+reason);}
requireAssembly(sha===expectedAssemblySha,'HASH');
const functions=[...new Set([...exact.matchAll(/^\s*create\s+(?:or replace\s+)?function\s+((?:public|private)\.\w+)\s*\(([^)]*)\)/gim)].map(([,name,args])=>name+'('+args.split(',').filter(a=>a.trim()).map(a=>{const m=a.trim().match(/^\w+\s+([a-z0-9_.]+(?:\[\])?)(?:\s+DEFAULT NULL)?$/i);requireAssembly(m!==null,'ARGUMENT');return m[1];}).join(',')+')'))].sort();
const tables=[...exact.matchAll(/^CREATE TABLE ((?:public|private)\.\w+)\s*\(/gim)].map(m=>m[1]).sort();
const triggers=[...exact.matchAll(/^CREATE TRIGGER (\w+)\s+AFTER\s+[A-Z ]+?\s+ON\s+((?:public|private)\.\w+)/gim)].map(([,name,table])=>({name,table}));
requireAssembly(functions.length===72&&tables.length===5&&triggers.length===4,'INVENTORY');
const literal=s=>"'"+s.replaceAll("'","''")+"'";
const names=functions.map(f=>f.split('(')[0]);
const fixtureGuard=`DO $fixture_only$ BEGIN
 IF current_database()<>'gx_hosted_qa_rehearsal' OR current_user<>'postgres'
 OR to_regnamespace('gx_rehearsal_helpers') IS NULL
 OR to_regnamespace('gx_test') IS NOT NULL
 OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
 OR (public.iberfit_environment() @> '{"environment":"QA","realDataAllowed":false,"productionBlocked":true}'::jsonb) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'C360_CUTOVER_FIXTURE_ONLY'; END IF;
END $fixture_only$;\n`;
const absent=`DO $inventory$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname||'.'||p.proname IN (${names.map(literal).join(',')}))
 OR EXISTS(SELECT 1 FROM unnest(ARRAY[${tables.map(literal).join(',')}]) t(name) WHERE to_regclass(t.name) IS NOT NULL)
 OR EXISTS(SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgname IN (${triggers.map(t=>literal(t.name)).join(',')}))
 THEN RAISE EXCEPTION 'C360_CUTOVER_INVENTORY_COLLISION'; END IF;
END $inventory$;\n`;
const install=exact.replace('BEGIN;\n','BEGIN;\n'+fixtureGuard+absent).replace('\nROLLBACK;\n-- Independent post-rollback catalog recheck is mandatory. No install occurred.\n','\nCOMMIT;\n');
requireAssembly((install.match(/^COMMIT;$/gm)||[]).length===1,'COMMIT_COUNT');
const legacyWriters='public.m26_wearable_v46_extend_scopes_explicit_qa_v1(uuid,bigint,text[]),public.m26_wearable_v46_import_explicit_qa_v1(uuid,jsonb)';
const inverse=`BEGIN;
${fixtureGuard}SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
LOCK TABLE public.m26_wearable_consents_v44,public.m26_wearable_revocation_events_v2,public.m26_wearable_exercise_evidence_v46,public.m26_wearable_heart_rate_daily_v46,public.client_assignments,public.iberfit_coach_client_assignments,${tables.join(',')} IN ACCESS EXCLUSIVE MODE;
DO $closed$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.m26_wearable_v46_release_control_prod WHERE id AND NOT enabled AND NOT swimming_enabled AND NOT apple_exercise_enabled AND change_ticket='CONNECTED360_RELEASE_NOT_YET_CERTIFIED')
 OR (SELECT count(*) FROM public.m26_wearable_v46_release_control_prod)<>1
 OR EXISTS(SELECT 1 FROM public.m26_wearable_exercise_evidence_v46)
 OR EXISTS(SELECT 1 FROM public.m26_wearable_heart_rate_daily_v46)
 ${tables.filter(t=>!t.endsWith('release_control_prod')).map(t=>'OR EXISTS(SELECT 1 FROM '+t+')').join('\n ')}
 OR md5(pg_get_functiondef('public.m26_wearable_v46_cleanup_qa_v1()'::regprocedure)) IS DISTINCT FROM '024494d9c2e9ba98e72cc1623b089480'
 OR md5(pg_get_functiondef('public.m26_wearable_v46_extend_scopes_explicit_qa_v1(uuid,bigint,text[])'::regprocedure)) IS DISTINCT FROM 'd9565a3f385fc5e52882fe0fb18b121b'
 OR md5(pg_get_functiondef('public.m26_wearable_v46_import_explicit_qa_v1(uuid,jsonb)'::regprocedure)) IS DISTINCT FROM '693072671ff3162dcd57756f2eb2a0e7'
 OR EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role_name) CROSS JOIN unnest(ARRAY[${legacyWriters.split(/,(?=public\.)/).map(literal).join(',')}]) f(signature) WHERE has_function_privilege(r.role_name,f.signature,'EXECUTE'))
 THEN RAISE EXCEPTION 'C360_CUTOVER_NOT_CLOSED_EMPTY'; END IF;
END $closed$;
${triggers.map(t=>'DROP TRIGGER '+t.name+' ON '+t.table+' RESTRICT;').join('\n')}
DROP FUNCTION ${functions.join(',\n ')} RESTRICT;
DROP TABLE ${tables.join(',\n ')} RESTRICT;
ALTER TABLE public.m26_wearable_exercise_evidence_v46
 DROP CONSTRAINT m26_v51_apple_workout_minimal_check,
 DROP CONSTRAINT m26_v51_workout_active_seconds_check,
 DROP CONSTRAINT m26_wearable_exercise_evidence_v46_provider_check,
 DROP CONSTRAINT m26_wearable_exercise_evidence_v46_sport_check,
 DROP COLUMN active_seconds RESTRICT,
 ADD CONSTRAINT m26_wearable_exercise_evidence_v46_provider_check CHECK (provider='health_connect'),
 ADD CONSTRAINT m26_wearable_exercise_evidence_v46_sport_check CHECK (sport IN ('running','interval_running','hiit','cycling','walking','strength','other'));
GRANT EXECUTE ON FUNCTION ${legacyWriters} TO service_role;
GRANT EXECUTE ON FUNCTION ${legacyWriters} TO authenticated;
CREATE TRIGGER m26_wearable_v46_cleanup_on_delete_consent_qa_v1 AFTER INSERT ON public.m26_wearable_consents_v44 FOR EACH ROW WHEN (new.action='delete') EXECUTE FUNCTION public.m26_wearable_v46_cleanup_qa_v1();
CREATE TRIGGER m26_wearable_v46_cleanup_on_erase_all_qa_v1 AFTER INSERT ON public.m26_wearable_revocation_events_v2 FOR EACH ROW WHEN (new.provider='*') EXECUTE FUNCTION public.m26_wearable_v46_cleanup_qa_v1();
COMMIT;
`;
if(process.argv[2]==='--emit-synthetic-install')process.stdout.write(install);
else if(process.argv[2]==='--emit-synthetic-inverse')process.stdout.write(inverse);
else {
 test('synthetic committed closed cutover is separate from immutable hosted rollback-only assembly',()=>{
  assert.equal(sha,expectedAssemblySha);assert.deepEqual([functions.length,tables.length,triggers.length],[72,5,4]);
  assert.match(exact,/^ROLLBACK;$/m);assert.doesNotMatch(exact,/^COMMIT;$/m);
  for(const sql of [install,inverse]){assert.ok(sql.includes(fixtureGuard));assert.equal((sql.match(/^BEGIN;$/gm)||[]).length,1);assert.equal((sql.match(/^COMMIT;$/gm)||[]).length,1);assert.ok(sql.indexOf(fixtureGuard)<sql.indexOf('LOCK TABLE'));}
  assert.match(install,/C360_CUTOVER_INVENTORY_COLLISION/);assert.ok(install.indexOf(absent)<install.indexOf('REVOKE EXECUTE'));
 });
 test('closed inverse refuses data and activation before explicit restricted drops',()=>{
  assert.doesNotMatch(inverse,/\bCASCADE\b|DELETE FROM|TRUNCATE|DROP SCHEMA/i);
  for(const table of ['public.m26_wearable_exercise_evidence_v46','public.m26_wearable_heart_rate_daily_v46',...tables.filter(t=>!t.endsWith('release_control_prod'))])assert.ok(inverse.includes('EXISTS(SELECT 1 FROM '+table+')'));
  assert.ok(inverse.indexOf('C360_CUTOVER_NOT_CLOSED_EMPTY')<inverse.indexOf('DROP TRIGGER'));
  assert.ok(inverse.includes('NOT enabled AND NOT swimming_enabled AND NOT apple_exercise_enabled'));
  assert.ok(inverse.includes('TO service_role;')&&inverse.includes('TO authenticated;'));
  assert.doesNotMatch(inverse,/DROP TABLE public\.m26_wearable_exercise_evidence_v46/);
 });
}
