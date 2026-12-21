-- Roll back ONLY this additive QA fence before first use; no history mutation.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
SELECT pg_catalog.pg_advisory_xact_lock(761260195);
LOCK TABLE iberfit_capture_authority.activation,iberfit_capture_authority.reservations,
 iberfit_capture_authority.unstarted_tombstones,iberfit_capture_authority.devices,
 iberfit_capture_authority.device_sessions,iberfit_capture_authority.enrollment_challenges IN ACCESS EXCLUSIVE MODE;
DO $guard$
BEGIN
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA' OR current_user IS DISTINCT FROM 'postgres'
 OR NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.activation WHERE singleton AND NOT enabled AND NOT legacy_fenced AND NOT ever_opened)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.reservations)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.unstarted_tombstones)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.devices)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.device_sessions)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.enrollment_challenges)
 THEN RAISE EXCEPTION 'CAPTURE_FENCE_ROLLBACK_USED_FORWARD_ONLY'; END IF;
END $guard$;
DROP TRIGGER capture_history_admission_at_commit ON private.cl360_history_v1;
DROP TRIGGER capture_history_admission_lock ON private.cl360_history_v1;
DROP TRIGGER capture_reservation_history_guard ON iberfit_capture_authority.reservations;
DROP FUNCTION iberfit_capture_authority.lock_history_admission(),iberfit_capture_authority.assert_history_admission(),iberfit_capture_authority.guard_reservation_history() RESTRICT;
COMMIT;
