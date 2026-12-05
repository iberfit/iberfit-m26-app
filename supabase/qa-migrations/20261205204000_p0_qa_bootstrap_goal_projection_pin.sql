-- QA ONLY. Restore existing synthetic A/B projection reuse after GX350 goal sanitizer drift.
-- No business DML, ACL, RLS, timeout, PROD or frontend changes. Fail closed on any fingerprint or full response mismatch.
DO $qa_patch$
DECLARE
 v_old text; v_new text; v_claims text; v_uid uuid; v_label text;
 v_baseline jsonb[]:=ARRAY[]::jsonb[]; v_candidate jsonb; v_acl aclitem[];
 v_owner oid; v_security boolean; v_config text[]; i integer:=0;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.iberfit_system_settings WHERE key='environment' AND value#>>'{}'='QA') THEN RAISE EXCEPTION 'QA_GOAL_PIN_ENVIRONMENT'; END IF;
 v_old:=pg_get_functiondef('public.iberfit_bootstrap_v26()'::regprocedure);
 IF md5(v_old)<>'e460264e965db3688709101bc30e10fa'
 OR md5(pg_get_functiondef('public.iberfit_bootstrap_v26_rc29()'::regprocedure))<>'2dd44be13127df848e335c33febfd183'
 OR md5(pg_get_functiondef('public.iberfit_bootstrap_v26_pre_v65e()'::regprocedure))<>'384fc9f71774e79a6aad987ad67a0c9a'
 OR md5(pg_get_functiondef('public.iberfit_bootstrap_v26_pre_person_service_v1()'::regprocedure))<>'f7f30204f8e84e1d5c9fe43331b7f0c8'
 OR md5(pg_get_functiondef('public.iberfit_m43_client_safe_plan_v2(jsonb)'::regprocedure))<>'1dcefdd36d0e44912cffc21e61eac28b'
 OR md5(pg_get_functiondef('private.iberfit_gx_goal_definition_v1(jsonb,date)'::regprocedure))<>'165e9e01382a8ecebcdf0731d492f730'
 OR md5(pg_get_functiondef('public.iberfit_m43_client_safe_execution_v1(jsonb)'::regprocedure))<>'29f09c54467ac50aaa91bce79ebe5680'
 OR md5(pg_get_functiondef('public.iberfit_m43_client_safe_session_v2(jsonb)'::regprocedure))<>'2c0f16829cd8731af964f107969f025a'
 OR md5(pg_get_functiondef('public.iberfit_m43_client_scalar_fields_v1(jsonb,text[])'::regprocedure))<>'34df411a2b9ce5b60635d6db84ecd240'
 OR md5(pg_get_functiondef('public.iberfit_m43_client_safe_block_v2(jsonb)'::regprocedure))<>'d8ac8222cef323f45224e1fcc58c4131'
 THEN RAISE EXCEPTION 'QA_GOAL_PIN_SOURCE_DRIFT'; END IF;
 SELECT proacl,proowner,prosecdef,proconfig INTO STRICT v_acl,v_owner,v_security,v_config FROM pg_proc WHERE oid='public.iberfit_bootstrap_v26()'::regprocedure;
 v_new:=replace(v_old,$old$and md5(pg_get_functiondef('public.iberfit_m43_client_safe_plan_v2(jsonb)'::regprocedure))='56ee5426a2a83ea3ad00fd863f65e007'$old$,$new$and (md5(pg_get_functiondef('public.iberfit_m43_client_safe_plan_v2(jsonb)'::regprocedure))='56ee5426a2a83ea3ad00fd863f65e007' OR (md5(pg_get_functiondef('public.iberfit_m43_client_safe_plan_v2(jsonb)'::regprocedure))='1dcefdd36d0e44912cffc21e61eac28b' AND md5(pg_get_functiondef('private.iberfit_gx_goal_definition_v1(jsonb,date)'::regprocedure))='165e9e01382a8ecebcdf0731d492f730'))$new$);
 IF v_new=v_old OR md5(v_new)<>'6f2277c81250fd251288a5883d685d4e' THEN RAISE EXCEPTION 'QA_GOAL_PIN_CANDIDATE_DRIFT'; END IF;
 v_claims:=current_setting('request.jwt.claims',true);
 FOREACH v_label IN ARRAY ARRAY['a','b'] LOOP
  SELECT id INTO STRICT v_uid FROM auth.users WHERE email='qa.rc74.client-'||v_label||'@iberfit.cl';
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_uid,'role','authenticated','aal','aal1')::text,true);
  IF auth.uid() IS DISTINCT FROM v_uid OR public.iberfit_current_role_v26() NOT IN ('client','cliente') THEN RAISE EXCEPTION 'QA_GOAL_PIN_IDENTITY'; END IF;
  v_baseline:=array_append(v_baseline,public.iberfit_bootstrap_v26());
 END LOOP;
 EXECUTE v_new;
 IF md5(pg_get_functiondef('public.iberfit_bootstrap_v26()'::regprocedure))<>'6f2277c81250fd251288a5883d685d4e'
 OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid='public.iberfit_bootstrap_v26()'::regprocedure AND proacl IS NOT DISTINCT FROM v_acl AND proowner=v_owner AND prosecdef=v_security AND proconfig IS NOT DISTINCT FROM v_config)
 THEN RAISE EXCEPTION 'QA_GOAL_PIN_METADATA_DRIFT'; END IF;
 FOREACH v_label IN ARRAY ARRAY['a','b'] LOOP
  i:=i+1;
  SELECT id INTO STRICT v_uid FROM auth.users WHERE email='qa.rc74.client-'||v_label||'@iberfit.cl';
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_uid,'role','authenticated','aal','aal1')::text,true);
  IF auth.uid() IS DISTINCT FROM v_uid OR public.iberfit_current_role_v26() NOT IN ('client','cliente') THEN RAISE EXCEPTION 'QA_GOAL_PIN_IDENTITY'; END IF;
  v_candidate:=public.iberfit_bootstrap_v26();
  IF v_candidate IS DISTINCT FROM v_baseline[i] THEN RAISE EXCEPTION 'QA_GOAL_PIN_FULL_JSON_PARITY_%',v_label; END IF;
 END LOOP;
 PERFORM set_config('request.jwt.claims',coalesce(v_claims,'{}'),true);
END $qa_patch$;
