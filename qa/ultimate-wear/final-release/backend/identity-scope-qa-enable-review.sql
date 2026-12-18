-- REVIEW ONLY. Never deploy until exact fingerprints and disposable PG tests pass.
-- Exact QA client/release controls remain in original locked gateway.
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
GRANT EXECUTE ON FUNCTION public.iberfit_native_binding_authority_v1(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.iberfit_wear_guided_authority_v1(jsonb) TO authenticated;
DO $guard$
BEGIN
 IF pg_catalog.has_function_privilege('anon','public.iberfit_native_binding_authority_v1(jsonb)','EXECUTE')
 OR pg_catalog.has_function_privilege('anon','public.iberfit_wear_guided_authority_v1(jsonb)','EXECUTE') THEN
  RAISE EXCEPTION 'WEAR_FINAL_ANON_EXECUTE';
 END IF;
END $guard$;
COMMIT;
