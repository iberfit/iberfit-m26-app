-- QA-only additive history admission fence. This does not activate capture,
-- migrate history, or claim that legacy sensor starts have been fenced.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $guard$
BEGIN
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA'
 OR pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef('private.cl360_gateway_v1(text,jsonb)'::regprocedure),'UTF8')),'hex')
 IS DISTINCT FROM '67c40dc3768600b58c94882b26c9cdf62fde1a984bcacfc4cf00c85351ab41f2'
 OR NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.activation WHERE singleton AND NOT enabled AND NOT legacy_fenced)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.reservations)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.unstarted_tombstones)
 THEN RAISE EXCEPTION 'CAPTURE_HISTORY_FENCE_TARGET_DRIFT'; END IF;
END $guard$;

-- Serialize both admissions using the exact existing reservation activity lock.
-- The original gateway already takes its owner/consent lock before history writes.
CREATE FUNCTION iberfit_capture_authority.lock_history_admission() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $body$
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('gjztkdwfmunnzhtvxrsu|'||NEW.activity_id::text,72120));
 RETURN NEW;
END $body$;
CREATE TRIGGER capture_history_admission_lock BEFORE INSERT ON private.cl360_history_v1
 FOR EACH ROW EXECUTE FUNCTION iberfit_capture_authority.lock_history_admission();

-- A direct legacy commit for a reserved ID must roll back in the same
-- transaction. A real broker commit writes provenance and closes the exact
-- reservation before COMMIT. That existing deferred constraint also checks
-- the canonical history and digest. Unreserved historical imports are unchanged.
CREATE FUNCTION iberfit_capture_authority.assert_history_admission() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $body$
DECLARE r iberfit_capture_authority.reservations%rowtype;
BEGIN
 SELECT * INTO r FROM iberfit_capture_authority.reservations
 WHERE project='gjztkdwfmunnzhtvxrsu' AND activity_id=NEW.activity_id
 AND account_id=NEW.owner_id AND client_id=NEW.client_id;
 IF FOUND AND (r.closed_at IS NULL OR r.canonical_wire IS NULL
 OR r.canonical_digest IS DISTINCT FROM NEW.digest OR r.completion_grant_sha IS NULL)
 THEN RAISE EXCEPTION 'CAPTURE_HISTORY_RESERVED' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM iberfit_capture_authority.unstarted_tombstones t
 WHERE t.project='gjztkdwfmunnzhtvxrsu' AND t.activity_id=NEW.activity_id
 AND t.account_id=NEW.owner_id AND t.client_id=NEW.client_id)
 THEN RAISE EXCEPTION 'CAPTURE_HISTORY_RETIRED' USING ERRCODE='42501'; END IF;
 RETURN NULL;
END $body$;
CREATE CONSTRAINT TRIGGER capture_history_admission_at_commit
 AFTER INSERT ON private.cl360_history_v1 DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION iberfit_capture_authority.assert_history_admission();

-- The inverse race: a legacy commit wins before reserve. Refuse to adopt it.
CREATE FUNCTION iberfit_capture_authority.guard_reservation_history() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $body$
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(NEW.project||'|'||NEW.activity_id::text,72120));
 IF EXISTS(SELECT 1 FROM private.cl360_history_v1 h
 WHERE h.owner_id=NEW.account_id AND h.client_id=NEW.client_id AND h.activity_id=NEW.activity_id)
 THEN RAISE EXCEPTION 'CAPTURE_HISTORY_ALREADY_EXISTS' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $body$;
CREATE TRIGGER capture_reservation_history_guard BEFORE INSERT ON iberfit_capture_authority.reservations
 FOR EACH ROW EXECUTE FUNCTION iberfit_capture_authority.guard_reservation_history();

REVOKE ALL ON FUNCTION iberfit_capture_authority.lock_history_admission(),iberfit_capture_authority.assert_history_admission(),iberfit_capture_authority.guard_reservation_history() FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
