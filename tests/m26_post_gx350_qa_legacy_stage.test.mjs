// QA compatibility staging rehearsal ONLY. Existing hosted rollback-only
// assembly and its closed committed synthetic inverse remain unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

const emit=mode=>execFileSync(process.execPath,
 ['tests/m26_post_gx350_qa_closed_cutover.test.mjs',mode],
 {encoding:'utf8',maxBuffer:1024*1024});
const installBase=emit('--emit-synthetic-install');
const inverseBase=emit('--emit-synthetic-inverse');
const replaceOnce=(source,old,next)=>{
 assert.equal(source.split(old).length,2,'unexpected source boundary: '+old);
 return source.replace(old,next);
};
const legacy='public.m26_wearable_v46_extend_scopes_explicit_qa_v1(uuid,bigint,text[]),public.m26_wearable_v46_import_explicit_qa_v1(uuid,jsonb)';
const constraint='m26_c360_qa_legacy_stage_closed';
const legacyGuard=`DO $legacy_acl$ BEGIN
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['public.m26_wearable_v46_extend_scopes_explicit_qa_v1(uuid,bigint,text[])','public.m26_wearable_v46_import_explicit_qa_v1(uuid,jsonb)']) f(signature)
 WHERE NOT has_function_privilege('authenticated',f.signature,'EXECUTE')
 OR NOT has_function_privilege('service_role',f.signature,'EXECUTE')
 OR has_function_privilege('anon',f.signature,'EXECUTE'))
 THEN RAISE EXCEPTION 'C360_LEGACY_STAGE_ACL_DRIFT'; END IF;
END $legacy_acl$;
`;
const stagedInstall=replaceOnce(installBase,'\nCOMMIT;\n',`
-- A staged QA install is NOT an activation. Preserve the old Android
-- explicit-only path and physically prevent enabling any candidate switch.
ALTER TABLE public.m26_wearable_v46_release_control_prod
 ADD CONSTRAINT ${constraint} CHECK (NOT enabled AND NOT swimming_enabled AND NOT apple_exercise_enabled);
GRANT EXECUTE ON FUNCTION ${legacy} TO service_role;
GRANT EXECUTE ON FUNCTION ${legacy} TO authenticated;
${legacyGuard}COMMIT;
`);
const inverseGuard=`DO $stage_guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint
  WHERE conrelid='public.m26_wearable_v46_release_control_prod'::regclass
  AND conname='${constraint}' AND contype='c' AND convalidated
  AND pg_get_expr(conbin,conrelid) IN (
   '((NOT enabled) AND (NOT swimming_enabled) AND (NOT apple_exercise_enabled))',
   '(((NOT enabled) AND (NOT swimming_enabled)) AND (NOT apple_exercise_enabled))'))
 THEN RAISE EXCEPTION 'C360_LEGACY_STAGE_CONSTRAINT_DRIFT'; END IF;
END $stage_guard$;
${legacyGuard}REVOKE EXECUTE ON FUNCTION ${legacy} FROM PUBLIC,anon,authenticated,service_role;
`;
let stagedInverse=replaceOnce(inverseBase,'DO $closed$ BEGIN',inverseGuard+'DO $closed$ BEGIN');
// Existing explicit-only Android rows can survive the inverse intact. Never
// discard a new provider, swimming classification or active-time observation.
// All new consent/detail ledgers must remain empty, and the switches closed.
stagedInverse=replaceOnce(stagedInverse,
 'OR EXISTS(SELECT 1 FROM public.m26_wearable_exercise_evidence_v46)',
 `OR EXISTS(SELECT 1 FROM public.m26_wearable_exercise_evidence_v46
 WHERE provider IS DISTINCT FROM 'health_connect' OR active_seconds IS NOT NULL
 OR sport NOT IN ('running','interval_running','hiit','cycling','walking','strength','other')
 OR source_identity_verified OR automatic_sync_certified)`);
stagedInverse=replaceOnce(stagedInverse,
 'OR EXISTS(SELECT 1 FROM public.m26_wearable_heart_rate_daily_v46)',
 `OR EXISTS(SELECT 1 FROM public.m26_wearable_heart_rate_daily_v46
 WHERE provider IS DISTINCT FROM 'health_connect' OR source_identity_verified OR automatic_sync_certified)`);

// The immutable install assembly contains existing FK deletion policies and
// privilege names, not executable TRUNCATE or cascading DROP statements.
// Exempt only those known spellings for the install; the inverse stays strict.
const installSafetyText=sql=>sql
 .replace(/REFERENCES (?:auth\.users|public\.clients)\(id\) ON DELETE CASCADE\b/g,'REFERENCES verified_fk')
 .replace(/'(?:SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER|TRUNCATE)'/g,"'verified_acl'");
const destructiveSql=/\bCASCADE\b|\bTRUNCATE\b|\bDROP\s+SCHEMA\b/i;

if(process.argv[2]==='--emit-synthetic-legacy-stage')process.stdout.write(stagedInstall);
else if(process.argv[2]==='--emit-synthetic-legacy-inverse')process.stdout.write(stagedInverse);
else {
 test('install safety check distinguishes existing FK and ACL syntax from destructive SQL',()=>{
  const knownFk='owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,';
  const knownAcl="SELECT has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER');";
  assert.doesNotMatch(installSafetyText(knownFk+'\n'+knownAcl),destructiveSql);
  for(const unsafe of ['DROP TABLE t CASCADE;','TRUNCATE TABLE t;','DROP\nSCHEMA x;',
   knownFk+'\nDROP TABLE t CASCADE;',knownAcl+'\nTRUNCATE t;',"SELECT 'TRUNCATE';\nTRUNCATE t;"])
   assert.match(installSafetyText(unsafe),destructiveSql);
  assert.match(knownFk,destructiveSql);
  assert.match(knownAcl,destructiveSql);
 });
 test('legacy-compatible staging remains fixture-only and physically closed',()=>{
  for(const sql of [stagedInstall,stagedInverse]){
   assert.match(sql,/C360_CUTOVER_FIXTURE_ONLY/);
   assert.equal((sql.match(/^BEGIN;$/gm)||[]).length,1);
   assert.equal((sql.match(/^COMMIT;$/gm)||[]).length,1);
   assert.doesNotMatch(sql===stagedInstall?installSafetyText(sql):sql,destructiveSql);
  }
  assert.ok(stagedInstall.indexOf('ADD CONSTRAINT '+constraint)<stagedInstall.lastIndexOf('GRANT EXECUTE ON FUNCTION '+legacy));
  assert.match(stagedInstall,/CHECK \(NOT enabled AND NOT swimming_enabled AND NOT apple_exercise_enabled\)/);
  assert.ok(stagedInverse.indexOf('C360_LEGACY_STAGE_CONSTRAINT_DRIFT')<stagedInverse.indexOf('DROP TRIGGER'));
  assert.ok(stagedInverse.indexOf('C360_CUTOVER_NOT_CLOSED_EMPTY')<stagedInverse.indexOf('DROP TRIGGER'));
  assert.match(stagedInverse,/provider IS DISTINCT FROM 'health_connect' OR active_seconds IS NOT NULL/);
  assert.match(stagedInverse,/source_identity_verified OR automatic_sync_certified/);
  for(const t of ['public.m26_wearable_v46_consents_prod','public.m26_wearable_v47_consents_prod','public.m26_wearable_daily_health_v47','private.m26_wearable_coach_consent_v49'])
    assert.ok(stagedInverse.includes('EXISTS(SELECT 1 FROM '+t+')'));
  assert.doesNotMatch(stagedInverse,/DROP TABLE public\.m26_wearable_exercise_evidence_v46/);
 });
}
