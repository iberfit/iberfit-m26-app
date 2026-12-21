-- Before any sporting activation only; no data deletion.
BEGIN;
DO $guard$
BEGIN
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA' OR NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.activation WHERE singleton AND NOT enabled AND NOT ever_opened AND NOT legacy_fenced FOR UPDATE) THEN RAISE EXCEPTION 'QA_IDENTITY_ROLLBACK_REFUSED'; END IF;
END $guard$;
REVOKE EXECUTE ON FUNCTION public.iberfit_native_binding_authority_v1(jsonb) FROM authenticated;
UPDATE private.cl360_release_v1 SET enabled=false,qa_client_id=NULL WHERE singleton AND project_ref='gjztkdwfmunnzhtvxrsu';
COMMIT;
