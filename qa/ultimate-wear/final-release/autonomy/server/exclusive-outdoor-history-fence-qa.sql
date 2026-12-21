-- Only the active QA release client and the three exclusive outdoor sports.
-- Existing history is not modified. Never activates the broker or claims local sensor exclusion.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $guard$
BEGIN
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA'
 OR NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.activation a WHERE singleton AND NOT enabled AND NOT legacy_fenced AND NOT coalesce((to_jsonb(a)->>'ever_opened')::boolean,false))
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.reservations)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.devices)
 OR NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='private.cl360_history_v1'::regclass AND tgname='capture_history_admission_at_commit' AND tgenabled='O')
 THEN RAISE EXCEPTION 'CAPTURE_EXCLUSIVE_HISTORY_TARGET_DRIFT'; END IF;
END $guard$;
CREATE FUNCTION iberfit_capture_authority.assert_exclusive_outdoor_history() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $body$
BEGIN
 IF NEW.sport IN ('running','walking','cycling') AND EXISTS(
  SELECT 1 FROM private.cl360_release_v1 c WHERE c.singleton AND c.enabled AND c.project_ref='gjztkdwfmunnzhtvxrsu' AND c.qa_client_id=NEW.client_id
 ) AND NOT EXISTS(
  SELECT 1 FROM iberfit_capture_authority.reservations r
  WHERE r.project='gjztkdwfmunnzhtvxrsu' AND r.activity_id=NEW.activity_id AND r.account_id=NEW.owner_id AND r.client_id=NEW.client_id
   AND r.closed_at IS NOT NULL AND r.canonical_wire IS NOT NULL AND r.canonical_digest=NEW.digest AND r.completion_grant_sha IS NOT NULL
 ) THEN RAISE EXCEPTION 'CAPTURE_EXCLUSIVE_HISTORY_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN NULL;
END $body$;
-- Deferred so the same transaction may insert canonical history and close its reservation.
-- Name sorts AFTER existing activity-level guard, preserving its precise error.
CREATE CONSTRAINT TRIGGER capture_outdoor_exclusive_at_commit AFTER INSERT ON private.cl360_history_v1
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION iberfit_capture_authority.assert_exclusive_outdoor_history();
REVOKE ALL ON FUNCTION iberfit_capture_authority.assert_exclusive_outdoor_history() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
