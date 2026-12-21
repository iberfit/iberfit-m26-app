-- QA only. Preserve the existing canonical consent and read logic, never expose legacy commit.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $guard$
BEGIN
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA'
 OR pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef('private.cl360_gateway_v1(text,jsonb)'::regprocedure),'UTF8')),'hex') IS DISTINCT FROM '67c40dc3768600b58c94882b26c9cdf62fde1a984bcacfc4cf00c85351ab41f2'
 OR pg_catalog.has_function_privilege('authenticated','public.iberfit_free_activity_v1(text,jsonb)','EXECUTE')
 OR pg_catalog.has_function_privilege('anon','public.iberfit_free_activity_v1(text,jsonb)','EXECUTE')
 OR pg_catalog.has_function_privilege('service_role','public.iberfit_free_activity_v1(text,jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'WEAR_CONSENT_TARGET_DRIFT'; END IF;
END $guard$;
CREATE FUNCTION public.iberfit_wear_consent_read_v1(p_operation text,p_request jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $body$
BEGIN
 IF auth.uid() IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false')<>'false'
 OR public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA'
 OR p_operation IS NULL OR p_operation NOT IN ('grant','set-grant','recipients','coach-history','inspect')
 OR pg_catalog.jsonb_typeof(p_request) IS DISTINCT FROM 'object'
 OR pg_catalog.octet_length(p_request::text)>45000
 THEN RAISE EXCEPTION 'WEAR_CONSENT_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
 -- Original gateway enforces QA release client, active session, assignment,
 -- WebAuthn for coach, CAS revision, exact operation schema and consent.
 RETURN private.cl360_gateway_v1(p_operation,p_request);
END $body$;
REVOKE ALL ON FUNCTION public.iberfit_wear_consent_read_v1(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.iberfit_wear_consent_read_v1(text,jsonb) TO authenticated;
COMMIT;
