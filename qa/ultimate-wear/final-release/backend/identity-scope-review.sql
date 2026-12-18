-- IBERFIT WEAR FINAL — inert QA installation proposal.
-- Run ONLY against a disposable copy first; not a hosted migration.
-- Independently verify exact preflight definitions and ACL before review.
-- These wrappers never grant the original multi-operation gateway.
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
BEGIN
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA' THEN
  RAISE EXCEPTION 'WEAR_FINAL_QA_ONLY';
 END IF;
 IF pg_catalog.to_regprocedure('public.iberfit_native_binding_authority_v1(jsonb)') IS NOT NULL
    OR pg_catalog.to_regprocedure('public.iberfit_wear_guided_authority_v1(jsonb)') IS NOT NULL THEN
  RAISE EXCEPTION 'WEAR_FINAL_SCOPE_ALREADY_EXISTS';
 END IF;
 IF pg_catalog.has_function_privilege('authenticated','public.iberfit_free_activity_v1(text,jsonb)','EXECUTE')
    OR pg_catalog.has_function_privilege('anon','public.iberfit_free_activity_v1(text,jsonb)','EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated','private.cl360_gateway_v1(text,jsonb)','EXECUTE')
    OR pg_catalog.has_function_privilege('anon','private.cl360_gateway_v1(text,jsonb)','EXECUTE') THEN
  RAISE EXCEPTION 'WEAR_FINAL_GENERAL_GATEWAY_DRIFT';
 END IF;
END $guard$;

-- This narrow SECURITY DEFINER entrypoint is required because both original
-- functions are closed; it fixes the operation, checks authenticated identity,
-- then uses the original private gateway's exact role/owner/session/release checks.
CREATE FUNCTION public.iberfit_native_binding_authority_v1(p_request jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
 v_identity jsonb;
BEGIN
 IF auth.uid() IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false'
    OR public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA'
    OR pg_catalog.jsonb_typeof(p_request) IS DISTINCT FROM 'object'
    OR pg_catalog.octet_length(p_request::text)>1024
    OR NOT coalesce(private.cl360_exact_v1(p_request,ARRAY['clientId','challenge']),false)
    OR pg_catalog.jsonb_typeof(p_request->'clientId') IS DISTINCT FROM 'string'
    OR pg_catalog.jsonb_typeof(p_request->'challenge') IS DISTINCT FROM 'string'
    OR (p_request->>'clientId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    OR (p_request->>'challenge') !~ '^[0-9a-f]{64}$' THEN
  RAISE EXCEPTION 'WEAR_FINAL_SCOPE_DENIED' USING ERRCODE='42501';
 END IF;
 v_identity:=private.cl360_gateway_v1('native-binding-authority',p_request);
 IF v_identity->>'schema' IS DISTINCT FROM 'iberfit.native-binding-authority.v1'
    OR v_identity->>'projectRef' IS DISTINCT FROM 'gjztkdwfmunnzhtvxrsu'
    OR v_identity->>'ownerId' IS DISTINCT FROM auth.uid()::text
    OR v_identity->>'clientId' IS DISTINCT FROM p_request->>'clientId'
    OR v_identity->>'sessionId' IS DISTINCT FROM auth.jwt()->>'session_id'
    OR v_identity->>'challenge' IS DISTINCT FROM p_request->>'challenge' THEN
  RAISE EXCEPTION 'WEAR_FINAL_SCOPE_DENIED' USING ERRCODE='42501';
 END IF;
 RETURN v_identity;
END
$function$;

-- One transaction, same authenticated bearer, original private occurrence
-- reader. No full training payload crosses into Edge or the watch.
CREATE FUNCTION public.iberfit_wear_guided_authority_v1(p_request jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
 v_id jsonb;
 v_detail jsonb;
 v_occ jsonb;
 v_exec jsonb;
 v_snapshot jsonb;
 v_key text;
BEGIN
 IF auth.uid() IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false') <> 'false'
    OR public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA'
    OR pg_catalog.jsonb_typeof(p_request) IS DISTINCT FROM 'object'
    OR pg_catalog.octet_length(p_request::text)>2048
    OR NOT coalesce(private.cl360_exact_v1(p_request,ARRAY['accountId','clientId','authSession','occurrenceId','sessionId','executionId','challenge']),false)
    OR pg_catalog.jsonb_typeof(p_request->'challenge') IS DISTINCT FROM 'string'
    OR (p_request->>'challenge') !~ '^[0-9a-f]{64}$' THEN
  RAISE EXCEPTION 'WEAR_FINAL_SCOPE_DENIED' USING ERRCODE='42501';
 END IF;
 FOREACH v_key IN ARRAY ARRAY['accountId','clientId','authSession','occurrenceId','sessionId','executionId'] LOOP
  IF pg_catalog.jsonb_typeof(p_request->v_key) IS DISTINCT FROM 'string'
     OR (p_request->>v_key) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
   RAISE EXCEPTION 'WEAR_FINAL_SCOPE_DENIED' USING ERRCODE='42501';
  END IF;
 END LOOP;
 IF p_request->>'accountId' IS DISTINCT FROM auth.uid()::text
    OR p_request->>'authSession' IS DISTINCT FROM auth.jwt()->>'session_id' THEN
  RAISE EXCEPTION 'WEAR_FINAL_SCOPE_DENIED' USING ERRCODE='42501';
 END IF;
 -- The original gateway takes share locks on canonical actor, owner,
 -- QA release and session; these locks persist until this transaction ends.
 v_id:=public.iberfit_native_binding_authority_v1(pg_catalog.jsonb_build_object(
   'clientId',p_request->>'clientId','challenge',p_request->>'challenge'));
 v_detail:=private.iberfit_u60_occurrence_detail_v1((p_request->>'clientId')::uuid,(p_request->>'occurrenceId')::uuid);
 v_occ:=v_detail->'occurrence'; v_exec:=v_detail->'executionBody'; v_snapshot:=v_detail->'prescriptionSnapshot';
 IF v_detail->>'kind' IS DISTINCT FROM 'private-occurrence'
    OR v_occ->>'id' IS DISTINCT FROM p_request->>'occurrenceId'
    OR v_occ->>'clientId' IS DISTINCT FROM v_id->>'clientId'
    OR v_occ->>'sessionId' IS DISTINCT FROM p_request->>'sessionId'
    OR v_occ->>'executionId' IS DISTINCT FROM p_request->>'executionId'
    OR v_occ->>'status' IS DISTINCT FROM 'en_curso'
    OR v_exec->>'id' IS DISTINCT FROM p_request->>'executionId'
    OR v_exec->>'clientId' IS DISTINCT FROM v_id->>'clientId'
    OR v_exec->>'sessionId' IS DISTINCT FROM p_request->>'sessionId'
    OR v_exec->>'occurrenceId' IS DISTINCT FROM p_request->>'occurrenceId'
    OR coalesce(v_exec->>'status','') NOT IN ('en_curso','pausada')
    OR v_snapshot->>'clientId' IS DISTINCT FROM v_id->>'clientId'
    OR v_snapshot->>'sessionId' IS DISTINCT FROM p_request->>'sessionId'
    OR pg_catalog.jsonb_typeof(v_snapshot->'queue') IS DISTINCT FROM 'array'
    OR pg_catalog.jsonb_typeof(v_snapshot->'blocks') IS DISTINCT FROM 'array' THEN
  RAISE EXCEPTION 'WEAR_FINAL_SCOPE_DENIED' USING ERRCODE='42501';
 END IF;
 IF pg_catalog.jsonb_array_length(v_snapshot->'queue')=0 OR pg_catalog.jsonb_array_length(v_snapshot->'blocks')=0 THEN
  RAISE EXCEPTION 'WEAR_FINAL_SCOPE_DENIED' USING ERRCODE='42501';
 END IF;
 RETURN pg_catalog.jsonb_build_object(
  'schema','iberfit.wear-guided-authority.v1',
  'projectRef',v_id->>'projectRef','accountId',v_id->>'ownerId',
  'clientId',v_id->>'clientId','authSession',v_id->>'sessionId',
  'occurrenceId',v_occ->>'id','sessionId',v_occ->>'sessionId',
  'executionId',v_exec->>'id','challenge',v_id->>'challenge');
END
$function$;

-- Revoke default grants in the same creation transaction. These functions
-- remain INERT, including authenticated. QA activation is a separate step.
REVOKE ALL ON FUNCTION public.iberfit_native_binding_authority_v1(jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.iberfit_wear_guided_authority_v1(jsonb) FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
