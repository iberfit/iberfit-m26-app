-- Run only after exact original definitions and inert narrow wrappers are installed.
\set ON_ERROR_STOP on
CREATE FUNCTION public.test_guided_request() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
 SELECT jsonb_build_object('accountId',public.test_guided_id(1),'clientId',public.test_guided_id(10),'authSession',public.test_guided_id(21),'occurrenceId',public.test_guided_id(104),'sessionId',public.test_guided_id(105),'executionId',public.test_guided_id(106),'challenge',repeat('a',64)) $$;
CREATE FUNCTION public.test_guided_denied(q jsonb) RETURNS void LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN
 BEGIN PERFORM public.iberfit_wear_guided_authority_v1(q);
 EXCEPTION WHEN insufficient_privilege THEN RETURN; END;
 RAISE EXCEPTION 'TEST_EXPECTED_DENIAL'; END $$;
BEGIN;
SELECT set_config('cl360.actor',public.test_guided_id(1)::text,true),set_config('cl360.jwt',jsonb_build_object('session_id',public.test_guided_id(21))::text,true);
SET LOCAL ROLE authenticated;
SELECT public.test_guided_denied(public.test_guided_request());
RESET ROLE;
-- Simulate activation only inside rollback transaction, never on actual QA.
GRANT EXECUTE ON FUNCTION public.iberfit_native_binding_authority_v1(jsonb),public.iberfit_wear_guided_authority_v1(jsonb) TO authenticated;
SET LOCAL ROLE authenticated;
SELECT public.test_guided_denied(public.test_guided_request());
RESET ROLE;
UPDATE private.cl360_release_v1 SET enabled=true,qa_client_id=public.test_guided_id(10) WHERE singleton;
SET LOCAL ROLE authenticated;
DO $test$
DECLARE q jsonb:=public.test_guided_request(); r jsonb;
BEGIN
 r:=public.iberfit_wear_guided_authority_v1(q);
 IF r IS DISTINCT FROM q||'{"schema":"iberfit.wear-guided-authority.v1","projectRef":"gjztkdwfmunnzhtvxrsu"}'::jsonb THEN RAISE EXCEPTION 'TEST_RECEIPT_DRIFT: %',r; END IF;
 r:=public.iberfit_native_binding_authority_v1(jsonb_build_object('clientId',q->'clientId','challenge',q->'challenge'));
 IF r->>'ownerId' IS DISTINCT FROM q->>'accountId' OR r->>'sessionId' IS DISTINCT FROM q->>'authSession' THEN RAISE EXCEPTION 'TEST_IDENTITY_DRIFT'; END IF;
 PERFORM public.test_guided_denied(q||jsonb_build_object('accountId',public.test_guided_id(2)));
 PERFORM public.test_guided_denied(q||jsonb_build_object('clientId',public.test_guided_id(11)));
 PERFORM public.test_guided_denied(q||jsonb_build_object('authSession',public.test_guided_id(22)));
 PERFORM public.test_guided_denied(q||jsonb_build_object('occurrenceId',public.test_guided_id(999)));
 PERFORM public.test_guided_denied(q||jsonb_build_object('sessionId',public.test_guided_id(999)));
 PERFORM public.test_guided_denied(q||jsonb_build_object('executionId',public.test_guided_id(999)));
 PERFORM public.test_guided_denied(q||'{"extra":true}');
 PERFORM public.test_guided_denied(q||'{"challenge":"stale"}');
 IF has_function_privilege(current_user,'public.iberfit_free_activity_v1(text,jsonb)','EXECUTE') OR has_function_privilege(current_user,'private.cl360_gateway_v1(text,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'TEST_GENERAL_GATEWAY_OPEN'; END IF;
END $test$;
RESET ROLE;
SET LOCAL ROLE anon;
SELECT public.test_guided_denied(public.test_guided_request());
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT public.test_guided_denied(public.test_guided_request());
RESET ROLE;
UPDATE public.session_executions SET revision=2;
SET LOCAL ROLE authenticated;
SELECT public.test_guided_denied(public.test_guided_request());
RESET ROLE;
UPDATE public.session_executions SET revision=1;
UPDATE public.domain_entities_v26 SET status='pausada' WHERE entity_type='session_execution';
UPDATE public.session_executions SET execution_status='pausada';
SET LOCAL ROLE authenticated;
SELECT public.iberfit_wear_guided_authority_v1(public.test_guided_request())->>'schema' AS paused_receipt;
RESET ROLE;
UPDATE public.domain_entities_v26 SET body=body||'{"visibleToClient":false}' WHERE entity_type='session';
SET LOCAL ROLE authenticated;
SELECT public.test_guided_denied(public.test_guided_request());
RESET ROLE;
UPDATE public.domain_entities_v26 SET body=body||'{"visibleToClient":true}' WHERE entity_type='session';
UPDATE public.training_session_occurrences_v1 SET status='completada';
SET LOCAL ROLE authenticated;
SELECT public.test_guided_denied(public.test_guided_request());
RESET ROLE;
UPDATE public.training_session_occurrences_v1 SET status='en_curso';
UPDATE auth.sessions SET not_after=clock_timestamp()-interval '1 minute' WHERE id=public.test_guided_id(21);
SET LOCAL ROLE authenticated;
SELECT public.test_guided_denied(public.test_guided_request());
RESET ROLE;
ROLLBACK;
DO $test$ BEGIN
 IF has_function_privilege('authenticated','public.iberfit_wear_guided_authority_v1(jsonb)','EXECUTE') OR EXISTS (SELECT 1 FROM private.cl360_release_v1 WHERE enabled) THEN RAISE EXCEPTION 'TEST_ROLLBACK_FAILED'; END IF;
END $test$;
SELECT 'GUIDED_PG17_MATRIX_PASS' AS result;
