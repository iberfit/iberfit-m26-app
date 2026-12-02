// Rollback-only QA assembly. No DB client, connection, credentials or installer.
// Source manifest pins the exact reviewed HEAD; deliberate review on any drift.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const manifest=[
  [
    "qa/sql/connected360-release-chain/hosted_catalog_preflight.sql",
    "8606ca4fdee8c62c6a64a99082f1b2d44143e655",
    false
  ],
  [
    "supabase/migrations/20261012160000_connected360_production_native_e2e_macro.sql",
    "4096974a8d36a08bf785636ca66df8e00751967d",
    true
  ],
  [
    "supabase/migrations/20261012230000_connected360_v47_prod_daily_health_macro.sql",
    "7e12682f9424851977cdca1556aef1df6a6e81ef",
    true
  ],
  [
    "supabase/migrations/20261103114500_connected360_v47_bounded_owner_history_read.sql",
    "7e82615cb89e3f04dacd1a5c4ed9e22a47d5340d",
    false
  ],
  [
    "supabase/migrations/20261111131000_connected360_v47_last_seven_owner_history.sql",
    "22cad19b0758fe806a8160562d5801a797d24958",
    false
  ],
  [
    "supabase/release-procedures/connected360_v48_owner_activity_history_v1.sql",
    "ccdd7fe1ff646f14ba1a3df769c34455add55209",
    true
  ],
  [
    "supabase/release-procedures/connected360_v49_coach_activity_consent_v1.sql",
    "8328ec8a6486e1239a70654d43718af0a8f33d3d",
    true
  ],
  [
    "supabase/release-procedures/connected360_v50_provider_selective_cleanup_v1.sql",
    "1244f025ab46b9534c943cc0684b4221f2ca59ad",
    true
  ],
  [
    "supabase/release-procedures/connected360_v51_exercise_storage_v1.sql",
    "565c0b55d3451cc629fce2c2e42d2815430a5313",
    true
  ],
  [
    "supabase/release-procedures/connected360_v52_android_swimming_v1.sql",
    "e4e854d636dcaf37ed37927d4ea3ea5d36529067",
    true
  ],
  [
    "supabase/release-procedures/connected360_v53_apple_exercise_authorization_v1.sql",
    "a42b85a994a24da97f26f2e89939c53ce332dcb1",
    true
  ],
  [
    "supabase/release-procedures/connected360_v54_apple_exercise_import_v1.sql",
    "77b4af817fbca4deee5f854bd40fbbf127c6f5dd",
    true
  ],
  [
    "supabase/release-procedures/connected360_v55_apple_owner_history_v1.sql",
    "c632544b9db58cabfe44ddf756c56b4d7414adc7",
    true
  ],
  [
    "supabase/release-procedures/connected360_v56_apple_coach_consent_v1.sql",
    "fec3943e6fac2b262d9fa53f935dc8910461dde5",
    true
  ],
  [
    "supabase/release-procedures/connected360_v57_apple_owner_trends_v1.sql",
    "6de26e461e88b01763447c843cebd9da8bcb8509",
    true
  ],
  [
    "supabase/release-procedures/connected360_v58_apple_coach_trends_v1.sql",
    "65566493cc18b26f405d5f1c9923bddefe5982c1",
    true
  ],
  [
    "supabase/release-procedures/connected360_v59_apple_coach_activity_detail_v1.sql",
    "b6bb1e6802c59b97e501bcfffa55ca518eb3629c",
    true
  ],
  [
    "supabase/release-procedures/connected360_v60_android_coach_activity_detail_v1.sql",
    "c666ac7a2ab86b2ebbfbca594a9d5b363af0dc07",
    true
  ]
];
const prefix="-- CANDIDATE / ROLLBACK-ONLY. Not an installer. Never use on PROD.\n-- Requires authorized QA maintenance, verified backup/restore, isolated PG17\n-- certification of this exact assembly and current Free budget preflight.\nBEGIN;\nSET LOCAL lock_timeout='3s';\nSET LOCAL statement_timeout='60s';\nDO $qa_gate$\nBEGIN\n IF current_user <> 'postgres'\n OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999\n OR public.iberfit_environment() IS NULL\n OR NOT (public.iberfit_environment() @> '{\"environment\":\"QA\",\"realDataAllowed\":false,\"productionBlocked\":true}'::jsonb)\n OR to_regnamespace('gx_test') IS NOT NULL\n THEN RAISE EXCEPTION 'CONNECTED360_HOSTED_QA_ONLY'; END IF;\nEND $qa_gate$;\nLOCK TABLE public.m26_wearable_consents_v44,public.m26_wearable_revocation_events_v2,\n public.m26_wearable_exercise_evidence_v46,public.m26_wearable_heart_rate_daily_v46 IN ACCESS EXCLUSIVE MODE;\nCREATE TEMP TABLE gx_hosted_qa_preflight ON COMMIT DROP AS\n";
const cut="\nDO $qa_cut$\nBEGIN\n IF NOT EXISTS(SELECT 1 FROM pg_temp.gx_hosted_qa_preflight WHERE catalog_state='QA_BRIDGE_REQUIRED' AND release_authorized=false)\n OR md5(pg_get_functiondef('public.m26_wearable_v46_cleanup_qa_v1()'::regprocedure)) IS DISTINCT FROM '024494d9c2e9ba98e72cc1623b089480'\n OR md5(pg_get_functiondef('public.m26_wearable_v46_extend_scopes_explicit_qa_v1(uuid,bigint,text[])'::regprocedure)) IS DISTINCT FROM 'd9565a3f385fc5e52882fe0fb18b121b'\n OR md5(pg_get_functiondef('public.m26_wearable_v46_import_explicit_qa_v1(uuid,jsonb)'::regprocedure)) IS DISTINCT FROM '693072671ff3162dcd57756f2eb2a0e7'\n OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.m26_wearable_consents_v44'::regclass AND tgname='m26_wearable_v46_cleanup_on_delete_consent_qa_v1' AND tgfoid='public.m26_wearable_v46_cleanup_qa_v1()'::regprocedure AND tgenabled='O')\n OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.m26_wearable_revocation_events_v2'::regclass AND tgname='m26_wearable_v46_cleanup_on_erase_all_qa_v1' AND tgfoid='public.m26_wearable_v46_cleanup_qa_v1()'::regprocedure AND tgenabled='O')\n OR EXISTS(SELECT 1 FROM public.m26_wearable_exercise_evidence_v46)\n OR EXISTS(SELECT 1 FROM public.m26_wearable_heart_rate_daily_v46)\n OR EXISTS(SELECT 1 FROM information_schema.column_privileges WHERE table_schema='public' AND table_name IN ('m26_wearable_exercise_evidence_v46','m26_wearable_heart_rate_daily_v46') AND grantee IN ('anon','authenticated','PUBLIC'))\n THEN RAISE EXCEPTION 'CONNECTED360_HOSTED_QA_BASELINE_DRIFT'; END IF;\nEND $qa_cut$;\nCREATE TEMP TABLE gx_hosted_qa_oids ON COMMIT DROP AS\n SELECT 'public.m26_wearable_exercise_evidence_v46'::regclass::oid AS exercise_oid,\n 'public.m26_wearable_heart_rate_daily_v46'::regclass::oid AS heart_rate_oid;\nREVOKE EXECUTE ON FUNCTION public.m26_wearable_v46_extend_scopes_explicit_qa_v1(uuid,bigint,text[]),public.m26_wearable_v46_import_explicit_qa_v1(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;\nDROP TRIGGER m26_wearable_v46_cleanup_on_delete_consent_qa_v1 ON public.m26_wearable_consents_v44;\nDROP TRIGGER m26_wearable_v46_cleanup_on_erase_all_qa_v1 ON public.m26_wearable_revocation_events_v2;\n";
const suffix="\nDO $qa_verify$\nBEGIN\n IF NOT EXISTS(SELECT 1 FROM pg_temp.gx_hosted_qa_oids WHERE exercise_oid='public.m26_wearable_exercise_evidence_v46'::regclass::oid AND heart_rate_oid='public.m26_wearable_heart_rate_daily_v46'::regclass::oid)\n OR EXISTS(SELECT 1 FROM public.m26_wearable_exercise_evidence_v46)\n OR EXISTS(SELECT 1 FROM public.m26_wearable_heart_rate_daily_v46)\n OR NOT EXISTS(SELECT 1 FROM public.m26_wearable_v46_release_control_prod WHERE id=true AND enabled=false)\n OR (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'm26_wearable_v46_cleanup%')<>2\n OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.m26_wearable_consents_v44'::regclass AND tgname='m26_wearable_v46_cleanup_on_delete_consent_prod_v1' AND tgfoid='public.m26_wearable_v46_cleanup_prod_v1()'::regprocedure AND tgenabled='O')\n OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.m26_wearable_revocation_events_v2'::regclass AND tgname='m26_wearable_v46_cleanup_on_erase_all_prod_v1' AND tgfoid='public.m26_wearable_v46_cleanup_prod_v1()'::regprocedure AND tgenabled='O')\n OR md5(pg_get_functiondef('public.m26_wearable_v46_cleanup_prod_v1()'::regprocedure)) IS DISTINCT FROM '5f8d8f5e93d9a09bc66d2af8f1a88bad'\n OR EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r(role_name)\n CROSS JOIN unnest(ARRAY['public.m26_wearable_v46_extend_scopes_explicit_qa_v1(uuid,bigint,text[])','public.m26_wearable_v46_import_explicit_qa_v1(uuid,jsonb)']) f(signature)\n WHERE has_function_privilege(r.role_name,f.signature,'EXECUTE'))\n OR (SELECT count(*) FROM pg_class WHERE oid IN ('public.m26_wearable_exercise_evidence_v46'::regclass,'public.m26_wearable_heart_rate_daily_v46'::regclass,'private.m26_wearable_coach_consent_v49'::regclass) AND relrowsecurity AND relforcerowsecurity)<>3\n THEN RAISE EXCEPTION 'CONNECTED360_HOSTED_QA_REHEARSAL_FAILED'; END IF;\n RAISE NOTICE 'CONNECTED360_HOSTED_QA_CLOSED_CHAIN_CHECKED';\nEND $qa_verify$;\nROLLBACK;\n-- Independent post-rollback catalog recheck is mandatory. No install occurred.\n";
const baseline="\n-- V46 is newly created in this transaction from the pinned historical SQL.\n-- Only its two reviewed catalog representations are equivalent. Never use\n-- a general whitespace normalizer or accept a different definition.\nDO $qa_v46_baseline$\nDECLARE d text:=pg_get_functiondef('public.m26_wearable_v46_cleanup_prod_v1()'::regprocedure);\n delimiter text:='$function$';\nBEGIN\n IF md5(d) IS DISTINCT FROM '28bb4b1e77b2d64e2c579e2eeb50eb23' THEN\n  IF md5(d) IS DISTINCT FROM '62fe6921b08b96bb51323c49e4ebdbbf'\n   OR length(d)-length(replace(d,delimiter,''))<>2*length(delimiter)\n  THEN RAISE EXCEPTION 'CONNECTED360_HOSTED_QA_V46_DEFINITION_DRIFT'; END IF;\n  EXECUTE split_part(d,delimiter,1)||delimiter||\n   replace(split_part(d,delimiter,2),chr(10),chr(13)||chr(10))||\n   delimiter||split_part(d,delimiter,3);\n END IF;\n IF md5(pg_get_functiondef('public.m26_wearable_v46_my_summary_prod_v1()'::regprocedure)) IS DISTINCT FROM '6dbbb0b2fb17b97fb10cdfb4a158dd33'\n OR md5(pg_get_functiondef('public.m26_wearable_v46_cleanup_prod_v1()'::regprocedure)) IS DISTINCT FROM '28bb4b1e77b2d64e2c579e2eeb50eb23'\n OR md5(pg_get_functiondef('public.m26_wearable_v46_import_prod_v1(uuid,jsonb)'::regprocedure)) IS DISTINCT FROM '01e380756bb0bb584b95459e16bad689'\n OR md5(pg_get_functiondef('public.m26_wearable_v46_capabilities_prod_v1()'::regprocedure)) IS DISTINCT FROM '0049ade9c829d330ba8db94381a35666'\n THEN RAISE EXCEPTION 'CONNECTED360_HOSTED_QA_V46_BASELINE_DRIFT'; END IF;\nEND $qa_v46_baseline$;\n";
function assemble(read,manifest,prefix,cut,suffix){
 const bodies=manifest.map(([path,expected,transaction])=>{
  const {content,sha}=read(path);
  if(sha!==expected||typeof content!=="string")throw Error("SOURCE_DRIFT:"+path);
  if(/^\s*\\/mu.test(content)||/^\s*(?:ROLLBACK(?:\s+TO)?|START TRANSACTION|PREPARE TRANSACTION)\b/imu.test(content))throw Error("TRANSACTION_DRIFT:"+path);
  const lines=content.split("\n");
  const begin=lines.flatMap((s,i)=>s.trim()==="BEGIN;"?[i]:[]);
  const commit=lines.flatMap((s,i)=>s.trim()==="COMMIT;"?[i]:[]);
  if(begin.length!==Number(transaction)||commit.length!==Number(transaction)||transaction&&begin[0]>=commit[0])throw Error("TRANSACTION_DRIFT:"+path);
  if(transaction&&(lines.slice(0,begin[0]).some(s=>s.trim()&&!s.trim().startsWith("--"))||lines.slice(commit[0]+1).some(s=>s.trim()&&!s.trim().startsWith("--"))))throw Error("OUTER_BOUNDARY_DRIFT:"+path);
  return lines.filter((s,i)=>!transaction||(i!==begin[0]&&i!==commit[0])).join("\n");
 });
 const sql=prefix+bodies[0]+"\n"+cut+bodies.slice(1).map((s,i)=>"\n-- Source: "+manifest[i+1][0]+"\n"+s+"\n"+(i===3?baseline:"")).join("")+suffix;
 if((sql.match(/^BEGIN;$/gm)||[]).length!==1||(sql.match(/^ROLLBACK;$/gm)||[]).length!==1||/^\s*COMMIT;\s*$/mu.test(sql))throw Error("REHEARSAL_BOUNDARY_DRIFT");
 return sql;
}

function read(path){
 const bytes=readFileSync(path);
 const sha=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
 return {sha,content:bytes.toString('utf8')};
}
if(process.argv.length===3&&process.argv[2]==='--emit-rollback-only'){
 process.stdout.write(assemble(read,manifest,prefix,cut,suffix));
}else{
 test('hosted QA rehearsal pins every source, one transaction, never commits',()=>{
  const sql=assemble(read,manifest,prefix,cut,suffix);
  assert.equal(manifest.length,18);
  const normalized=sql.indexOf('DO $qa_v46_baseline$');
  assert.ok(normalized>sql.indexOf('-- Source: '+manifest[4][0])&&normalized<sql.indexOf('-- Source: '+manifest[5][0]));
  for(const hash of ['62fe6921b08b96bb51323c49e4ebdbbf','28bb4b1e77b2d64e2c579e2eeb50eb23','6dbbb0b2fb17b97fb10cdfb4a158dd33','01e380756bb0bb584b95459e16bad689','0049ade9c829d330ba8db94381a35666'])assert.ok(baseline.includes(hash),hash);
  assert.match(sql,/CONNECTED360_HOSTED_QA_CLOSED_CHAIN_CHECKED/);
  assert.equal((sql.match(/^BEGIN;$/gm)||[]).length,1);
  assert.equal((sql.match(/^ROLLBACK;$/gm)||[]).length,1);
  assert.doesNotMatch(sql,/^\s*COMMIT;\s*$/mu);
  for(const name of ['CONNECTED360_HOSTED_QA_ONLY','QA_BRIDGE_REQUIRED','CONNECTED360_HOSTED_QA_BASELINE_DRIFT','CONNECTED360_HOSTED_QA_REHEARSAL_FAILED','enabled=false','ACCESS EXCLUSIVE MODE','productionBlocked'])assert.ok(sql.includes(name),name);
 });
 test('each pinned source drift and transaction boundary injection fails closed',()=>{
  for(const [path] of manifest)assert.throws(()=>assemble(p=>p===path?{...read(p),sha:'0'}:read(p),manifest,prefix,cut,suffix),/SOURCE_DRIFT/);
  for(const addition of ['\nCOMMIT;\n','\n\\connect other\n','\nROLLBACK;\n']){
   const path=manifest[1][0];
   assert.throws(()=>assemble(p=>p===path?{...read(p),content:read(p).content+addition}:read(p),manifest,prefix,cut,suffix));
  }
 });
}
