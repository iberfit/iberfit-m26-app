import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const patch=JSON.parse(readFileSync(new URL('./execution_visibility_patch.json',import.meta.url),'utf8'));
const literal=value=>'$cp33_anchor$'+value+'$cp33_anchor$';
const hash=value=>/^[0-9a-f]{32}$/.test(value);
if(![patch.h1,patch.h2,patch.after,patch.afterOuter].every(hash)||
   [patch.old,patch.next,patch.outerOld,patch.outerNew].some(x=>typeof x!=='string'||!x||x.includes('$cp33_anchor$')))
 throw new Error('CP33_PATCH_INVALID');

export function renderExecutionVisibilitySql(mode='rehearse'){
 if(!['rehearse','apply','rollback'].includes(mode))throw new Error('CP33_MODE_INVALID');
 const reverse=mode==='rollback';
 const [innerBefore,innerAfter,outerBefore,outerAfter]=reverse
  ?[patch.after,patch.h1,patch.afterOuter,patch.h2]
  :[patch.h1,patch.after,patch.h2,patch.afterOuter];
 const [innerOld,innerNew,outerOld,outerNew]=reverse
  ?[patch.next,patch.old,patch.outerNew,patch.outerOld]
  :[patch.old,patch.next,patch.outerOld,patch.outerNew];
 return `-- CP33 exact-source QA-only ${mode}; no network, credential or table mutation.
BEGIN ISOLATION LEVEL REPEATABLE READ;
SET LOCAL lock_timeout = '2s';
DO $cp33$
DECLARE
 i regprocedure := 'public.iberfit_bootstrap_v26_rc29()'::regprocedure;
 o regprocedure := 'public.iberfit_bootstrap_v26()'::regprocedure;
 idef text; odef text; ci text; co text;
 imeta jsonb; ometa jsonb; postmeta jsonb;
 ia text := ${literal(innerOld)};
 ib text := ${literal(innerNew)};
 oa text := ${literal(outerOld)};
 ob text := ${literal(outerNew)};
 actor uuid; actor_email text; idx integer := 0;
 emails text[] := ARRAY['qa.rc74.client-a@iberfit.cl','qa.rc74.client-b@iberfit.cl'];
 snapshots jsonb[] := ARRAY[]::jsonb[];
 actual jsonb;
 original_sub text := current_setting('request.jwt.claim.sub',true);
 original_claims text := current_setting('request.jwt.claims',true);
BEGIN
 ${mode==='rehearse'?'BEGIN':''}
 PERFORM set_config('lock_timeout','2s',true);
 IF (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='environment') IS DISTINCT FROM 'QA'
 OR (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='free_client_completed_execution_details_demand_qa_v1') IS DISTINCT FROM 'true'
 OR (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='free_client_completed_execution_scalar_fast_v1') IS DISTINCT FROM 'true'
 OR md5(pg_get_functiondef('public.iberfit_client_completed_history_page_free_v1(text,timestamptz,jsonb,bigint,text,integer)'::regprocedure)) IS DISTINCT FROM 'a254291ca0e199d176b10aefa8b2fd61'
 OR md5(pg_get_functiondef('public.iberfit_m43_client_safe_execution_v1(jsonb)'::regprocedure)) IS DISTINCT FROM '29f09c54467ac50aaa91bce79ebe5680'
 OR md5(pg_get_functiondef('public.iberfit_m43_client_scalar_fields_v1(jsonb,text[])'::regprocedure)) IS DISTINCT FROM '34df411a2b9ce5b60635d6db84ecd240'
 OR md5(pg_get_functiondef('public.iberfit_bootstrap_v26_pre_v65e()'::regprocedure)) IS DISTINCT FROM '384fc9f71774e79a6aad987ad67a0c9a'
 OR md5(pg_get_functiondef('public.iberfit_bootstrap_v26_pre_person_service_v1()'::regprocedure)) IS DISTINCT FROM 'f7f30204f8e84e1d5c9fe43331b7f0c8'
 THEN RAISE EXCEPTION 'CP33_QA_OR_DEPENDENCY_DRIFT'; END IF;
 idef:=pg_get_functiondef(i); odef:=pg_get_functiondef(o);
 IF md5(idef) IS DISTINCT FROM '${innerBefore}' OR md5(odef) IS DISTINCT FROM '${outerBefore}'
 THEN RAISE EXCEPTION 'CP33_SOURCE_DRIFT'; END IF;
 IF (length(idef)-length(replace(idef,ia,'')))<>length(ia)
 OR (length(odef)-length(replace(odef,oa,'')))<>length(oa)
 THEN RAISE EXCEPTION 'CP33_ANCHOR_NOT_UNIQUE'; END IF;
 ci:=replace(idef,ia,ib); co:=replace(odef,oa,ob);
 IF md5(ci) IS DISTINCT FROM '${innerAfter}' OR md5(co) IS DISTINCT FROM '${outerAfter}'
 THEN RAISE EXCEPTION 'CP33_CANDIDATE_HASH_MISMATCH'; END IF;
 SELECT to_jsonb(p)-'prosrc' INTO STRICT imeta FROM pg_proc p WHERE oid=i;
 SELECT to_jsonb(p)-'prosrc' INTO STRICT ometa FROM pg_proc p WHERE oid=o;
 FOREACH actor_email IN ARRAY emails LOOP
  SELECT u.id INTO STRICT actor FROM auth.users u WHERE lower(u.email)=actor_email;
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor::text,'role','authenticated')::text,true);
  IF auth.uid() IS DISTINCT FROM actor OR (public.iberfit_current_role_v26() IN ('client','cliente')) IS NOT TRUE
  OR public.iberfit_client_id() IS NULL THEN RAISE EXCEPTION 'CP33_SYNTHETIC_ACTOR_INVALID'; END IF;
  actual:=public.iberfit_bootstrap_v26();
  IF actual IS NULL OR actual#>>'{user,id}' IS DISTINCT FROM actor::text
  THEN RAISE EXCEPTION 'CP33_SYNTHETIC_BASELINE_INVALID'; END IF;
  snapshots:=array_append(snapshots,actual);
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub',coalesce(original_sub,''),true);
 PERFORM set_config('request.jwt.claims',coalesce(original_claims,''),true);
 EXECUTE ci;
 EXECUTE co;
 IF md5(pg_get_functiondef(i)) IS DISTINCT FROM '${innerAfter}'
 OR md5(pg_get_functiondef(o)) IS DISTINCT FROM '${outerAfter}'
 THEN RAISE EXCEPTION 'CP33_POST_DDL_HASH_DRIFT'; END IF;
 SELECT to_jsonb(p)-'prosrc' INTO STRICT postmeta FROM pg_proc p WHERE oid=i;
 IF postmeta IS DISTINCT FROM imeta THEN RAISE EXCEPTION 'CP33_INNER_METADATA_DRIFT'; END IF;
 SELECT to_jsonb(p)-'prosrc' INTO STRICT postmeta FROM pg_proc p WHERE oid=o;
 IF postmeta IS DISTINCT FROM ometa THEN RAISE EXCEPTION 'CP33_OUTER_METADATA_DRIFT'; END IF;
 FOREACH actor_email IN ARRAY emails LOOP
  idx:=idx+1;
  SELECT u.id INTO STRICT actor FROM auth.users u WHERE lower(u.email)=actor_email;
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor::text,'role','authenticated')::text,true);
  actual:=public.iberfit_bootstrap_v26();
  IF actual IS DISTINCT FROM snapshots[idx] THEN RAISE EXCEPTION 'CP33_FULL_BOOTSTRAP_PARITY_FAILED'; END IF;
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub',coalesce(original_sub,''),true);
 PERFORM set_config('request.jwt.claims',coalesce(original_claims,''),true);
 ${mode==='rehearse'?`RAISE EXCEPTION USING ERRCODE='P0033', MESSAGE='CP33_CONTROLLED_REHEARSAL_ROLLBACK';
 EXCEPTION WHEN SQLSTATE 'P0033' THEN
  IF SQLERRM IS DISTINCT FROM 'CP33_CONTROLLED_REHEARSAL_ROLLBACK' THEN RAISE; END IF;
 END;
 IF md5(pg_get_functiondef(i)) IS DISTINCT FROM '${innerBefore}'
 OR md5(pg_get_functiondef(o)) IS DISTINCT FROM '${outerBefore}'
 THEN RAISE EXCEPTION 'CP33_REHEARSAL_ROLLBACK_DRIFT'; END IF;` : ''}
 RAISE NOTICE 'CP33_EXACT_HASH_METADATA_TWO_SYNTHETIC_CLIENT_PARITY_PASS';
END
$cp33$;
${mode==='rehearse'?'ROLLBACK;':'COMMIT;'}
`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length>3)throw new Error('CP33_MODE_INVALID');
 process.stdout.write(renderExecutionVisibilitySql(process.argv[2]));
}
