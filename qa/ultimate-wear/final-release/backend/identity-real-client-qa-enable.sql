-- Exact synthetic QA account only. No capture, legacy_fenced, or broker activation.
BEGIN;

DO $fingerprint$
BEGIN
 IF EXISTS (SELECT 1 FROM (
WITH expected(signature,definition_hash,acl,auth_exec,anon_exec) AS (VALUES
 ('private.cl360_gateway_v1(text,jsonb)','67c40dc3768600b58c94882b26c9cdf62fde1a984bcacfc4cf00c85351ab41f2','{postgres=X/postgres}',false,false),
 ('private.iberfit_u60_occurrence_detail_v1(uuid,uuid)','9cbfe7e2281131ec83679dea64fe13aa5da4c2bac75a7cbaaa2e69ce086af772','{postgres=X/postgres}',false,false),
 ('public.iberfit_free_activity_v1(text,jsonb)','fe467283165cc9ecf2cc4a4d6ae9bc6801ee4df9b216a32a2d48964437707db8','{postgres=X/postgres}',false,false),
 ('public.iberfit_occurrence_detail_v1(uuid,uuid)','de773104fd9a7e66c80dfc1622c17d8b7569e266fd8e8a6777afc8456ebbd3ca','{postgres=X/postgres,authenticated=X/postgres}',true,false)
)
SELECT expected.signature,coalesce(
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(p.oid),'UTF8')),'hex')=expected.definition_hash
 AND p.proacl::text=expected.acl
 AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')=expected.auth_exec
 AND pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')=expected.anon_exec,false) AS exact_match
FROM expected LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(expected.signature)
ORDER BY expected.signature
) AS measured WHERE NOT measured.exact_match) THEN
  RAISE EXCEPTION 'WEAR_FINAL_ORIGINAL_DEFINITION_OR_ACL_DRIFT';
 END IF;
END $fingerprint$;
DO $guard$
DECLARE sig text;
BEGIN
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA' THEN RAISE EXCEPTION 'WEAR_FINAL_QA_ONLY'; END IF;
 -- Global/general endpoints must still be denied. Grant only these narrow routes.
 FOREACH sig IN ARRAY ARRAY['public.iberfit_free_activity_v1(text,jsonb)','private.cl360_gateway_v1(text,jsonb)'] LOOP
  IF pg_catalog.has_function_privilege('authenticated',sig,'EXECUTE') OR pg_catalog.has_function_privilege('anon',sig,'EXECUTE') THEN
   RAISE EXCEPTION 'WEAR_FINAL_GENERAL_GATEWAY_DRIFT';
  END IF;
 END LOOP;
END $guard$;

DO $scope$
DECLARE c uuid; n integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.activation WHERE singleton AND NOT enabled AND NOT ever_opened AND NOT legacy_fenced FOR UPDATE)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.devices)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.reservations) THEN RAISE EXCEPTION 'QA_IDENTITY_CAPTURE_ALREADY_OPENED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM private.cl360_release_v1 WHERE singleton AND project_ref='gjztkdwfmunnzhtvxrsu' AND NOT enabled AND qa_client_id IS NULL FOR UPDATE) THEN RAISE EXCEPTION 'QA_IDENTITY_SCOPE_NOT_PRISTINE'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.iberfit_native_binding_authority_v1(jsonb)')
 AND encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex')='0a79daccf2465ae4ae4f13ecadb76d6d03bca2da1dab29df2aade1b5da8e68b5' AND p.proacl::text='{postgres=X/postgres}') THEN RAISE EXCEPTION 'QA_IDENTITY_WRAPPER_DRIFT'; END IF;
 SELECT count(*) INTO n FROM public.client_access_v26 a JOIN auth.users u ON u.id=a.auth_user_id
 JOIN public.m26_canary_clients_v26 q ON q.client_id=a.client_id AND q.active
 JOIN public.user_profiles p ON p.user_id=a.auth_user_id AND p.client_id=a.client_id AND p.role::text='client'
 WHERE a.status='activo' AND lower(u.email)='qa.rc74.client-a@iberfit.cl';
 IF n<>1 THEN RAISE EXCEPTION 'QA_IDENTITY_FIXTURE_SCOPE'; END IF;
 SELECT a.client_id INTO STRICT c FROM public.client_access_v26 a JOIN auth.users u ON u.id=a.auth_user_id
 JOIN public.m26_canary_clients_v26 q ON q.client_id=a.client_id AND q.active
 JOIN public.user_profiles p ON p.user_id=a.auth_user_id AND p.client_id=a.client_id AND p.role::text='client'
 WHERE a.status='activo' AND lower(u.email)='qa.rc74.client-a@iberfit.cl';
 UPDATE private.cl360_release_v1 SET enabled=true,qa_client_id=c WHERE singleton AND NOT enabled AND qa_client_id IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'QA_IDENTITY_SCOPE_RACE'; END IF;
END $scope$;
GRANT EXECUTE ON FUNCTION public.iberfit_native_binding_authority_v1(jsonb) TO authenticated;
DO $post$
BEGIN
 IF NOT has_function_privilege('authenticated','public.iberfit_native_binding_authority_v1(jsonb)','EXECUTE')
 OR has_function_privilege('anon','public.iberfit_native_binding_authority_v1(jsonb)','EXECUTE')
 OR has_function_privilege('service_role','public.iberfit_native_binding_authority_v1(jsonb)','EXECUTE')
 OR has_function_privilege('authenticated','public.iberfit_free_activity_v1(text,jsonb)','EXECUTE')
 OR has_function_privilege('authenticated','public.iberfit_wear_guided_authority_v1(jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'QA_IDENTITY_BOUNDARY_DRIFT'; END IF;
END $post$;
COMMIT;
