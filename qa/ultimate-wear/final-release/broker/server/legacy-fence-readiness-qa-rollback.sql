-- Restore previous admission only before first opening; preserve all device evidence.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $guard$
BEGIN
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA'
 OR NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.activation a WHERE singleton AND NOT enabled AND NOT legacy_fenced AND NOT coalesce((to_jsonb(a)->>'ever_opened')::boolean,false))
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.reservations)
 THEN RAISE EXCEPTION 'CAPTURE_FENCE_ROLLBACK_UNSAFE'; END IF;
END $guard$;
DROP TRIGGER capture_first_open_requires_server_fence ON iberfit_capture_authority.activation;
DROP TRIGGER capture_active_server_fence_at_reserve ON iberfit_capture_authority.reservations;
CREATE OR REPLACE FUNCTION iberfit_capture_authority.legacy_exclusive(s jsonb) RETURNS boolean
 LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT s->>'project'='gjztkdwfmunnzhtvxrsu' AND coalesce((SELECT enabled AND legacy_fenced FROM iberfit_capture_authority.activation WHERE singleton),false)
 $$;
DROP FUNCTION iberfit_capture_authority.open_qa_capture();
DROP FUNCTION iberfit_capture_authority.assert_qa_first_open();
DROP FUNCTION iberfit_capture_authority.assert_active_server_fence();
DROP FUNCTION iberfit_capture_authority.qa_server_fence_ready(uuid);
COMMIT;
