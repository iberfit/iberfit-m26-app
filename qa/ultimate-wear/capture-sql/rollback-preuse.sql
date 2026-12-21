-- Pre-use rollback ONLY; no CASCADE, no data deletion, no original schema mutation.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
SELECT pg_catalog.pg_advisory_xact_lock(761260195);
DO $guard$
BEGIN
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA' OR current_user IS DISTINCT FROM 'postgres'
 OR EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='iberfit_capture_login')
 OR EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON r.oid=m.roleid OR r.oid=m.member
   WHERE r.rolname='iberfit_capture_worker' AND NOT (m.roleid=r.oid AND m.member=current_user::regrole
     AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option))
 THEN RAISE EXCEPTION 'CAPTURE_ROLLBACK_TARGET_OR_ROLE'; END IF;
END $guard$;
LOCK TABLE iberfit_capture_authority.activation,iberfit_capture_authority.reservations,
 iberfit_capture_authority.unstarted_tombstones,iberfit_capture_authority.devices,
 iberfit_capture_authority.device_sessions,iberfit_capture_authority.enrollment_challenges IN ACCESS EXCLUSIVE MODE;
DO $empty$
BEGIN
 IF (SELECT count(*) FROM iberfit_capture_authority.activation)<>1
 OR NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.activation WHERE singleton AND NOT enabled AND NOT legacy_fenced AND NOT ever_opened)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.reservations)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.unstarted_tombstones)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.devices)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.device_sessions)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.enrollment_challenges)
 THEN RAISE EXCEPTION 'CAPTURE_ROLLBACK_USED_FORWARD_ONLY'; END IF;
END $empty$;
DROP TRIGGER canonical_completion_at_commit ON iberfit_capture_authority.reservations;
DROP TRIGGER remember_activation ON iberfit_capture_authority.activation;
DROP FUNCTION
 iberfit_capture_broker.owner_history(jsonb,text),
 iberfit_capture_broker.enrollment_challenge(jsonb,text,text),
 iberfit_capture_broker.enrollment_finish(jsonb,text,text,bigint),
 iberfit_capture_broker.revoke_device(uuid,text),
 iberfit_capture_broker.capture_call(text,jsonb),
 iberfit_capture_authority.remember_activation(),
 iberfit_capture_authority.assert_canonical_completion(),
 iberfit_capture_authority.legacy_exclusive(jsonb),
 iberfit_capture_authority.canonical_context(jsonb),
 iberfit_capture_authority.canonical_read(jsonb),
 iberfit_capture_authority.canonical_write(jsonb,jsonb,text,jsonb),
 iberfit_capture_authority.canonical_recovery_read(jsonb),
 iberfit_capture_authority.broker_identity(text,text,boolean),
 iberfit_capture_authority.enrollment_scope(jsonb,text,text),
 iberfit_capture_authority.grant_scope(text),
 iberfit_capture_authority.reserve(text,uuid,uuid,uuid,text,text,uuid,text,text,bigint),
 iberfit_capture_authority.cancel_unstarted_bilateral(text,uuid,uuid,uuid,text,text,uuid,text,text,text),
 iberfit_capture_authority.cancel_unstarted(text,uuid,uuid,uuid,text,uuid,text,text,text),
 iberfit_capture_authority.close_bound_recovery(text,uuid,text,text,text,text,text,text,text,text),
 iberfit_capture_authority.lock_finished(text,uuid,text,text,text,text,text),
 iberfit_capture_authority.close_finished(text,uuid,text,text,text,text,text) RESTRICT;
DROP TABLE iberfit_capture_authority.activation,iberfit_capture_authority.reservations,
 iberfit_capture_authority.unstarted_tombstones,iberfit_capture_authority.devices,
 iberfit_capture_authority.device_sessions,iberfit_capture_authority.enrollment_challenges RESTRICT;
DROP SCHEMA iberfit_capture_broker,iberfit_capture_authority RESTRICT;
DROP ROLE iberfit_capture_worker;
COMMIT;
