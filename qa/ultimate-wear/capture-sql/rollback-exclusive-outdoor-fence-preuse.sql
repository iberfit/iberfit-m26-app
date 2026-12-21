BEGIN;
DO $guard$ BEGIN
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA'
 OR NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.activation a WHERE singleton AND NOT enabled AND NOT legacy_fenced AND NOT coalesce((to_jsonb(a)->>'ever_opened')::boolean,false))
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.reservations)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.devices)
 THEN RAISE EXCEPTION 'CAPTURE_EXCLUSIVE_FENCE_ROLLBACK_BLOCKED'; END IF;
END $guard$;
DROP TRIGGER capture_outdoor_exclusive_at_commit ON private.cl360_history_v1;
DROP FUNCTION iberfit_capture_authority.assert_exclusive_outdoor_history() RESTRICT;
COMMIT;
