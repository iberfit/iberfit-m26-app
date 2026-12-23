-- QA-only. Derived server-side legacy admission; never claims physical sensor attestation.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $guard$
BEGIN
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA'
 OR NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.activation a WHERE singleton AND NOT enabled AND NOT legacy_fenced AND NOT coalesce((to_jsonb(a)->>'ever_opened')::boolean,false))
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.reservations)
 OR to_regprocedure('iberfit_capture_authority.qa_server_fence_ready(uuid)') IS NOT NULL
 THEN RAISE EXCEPTION 'CAPTURE_FENCE_INSTALL_DRIFT'; END IF;
END $guard$;

-- Fixed fingerprints are the independently reviewed deployed definitions.
-- Check exact trigger bindings, enabled status, deferred semantics and ACLs.
CREATE FUNCTION iberfit_capture_authority.qa_server_fence_ready(c uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $body$
 SELECT coalesce(
  public.iberfit_environment()->>'environment'='QA'
  AND EXISTS(SELECT 1 FROM private.cl360_release_v1 r WHERE singleton AND enabled AND project_ref='gjztkdwfmunnzhtvxrsu' AND qa_client_id=c)
  AND NOT EXISTS(
   SELECT 1 FROM (VALUES
    ('private.cl360_gateway_v1(text,jsonb)','67c40dc3768600b58c94882b26c9cdf62fde1a984bcacfc4cf00c85351ab41f2'),
    ('public.iberfit_wear_consent_read_v1(text,jsonb)','3f411a86882be00eb18aea0e8a76579500e501329539d0ffc798d53e14259e67'),
    ('iberfit_capture_authority.assert_exclusive_outdoor_history()','8fc3a25b115bbd44a496c1fb2be444b3d8505a4ac6f68ec98e03a50b3579c051'),
    ('iberfit_capture_authority.assert_history_admission()','23f9a54406f1d03193b5aaf7e94671593460e0ad4fd4a1e0189e7413d0e6a710'),
    ('iberfit_capture_authority.lock_history_admission()','95967641ce2649c6c82f4e9162d6ef0061db19a23ce645ea2b4157943a46c3f6'),
    ('iberfit_capture_authority.guard_reservation_history()','3231dd6e23fd0bf4c7e3b3762c305a9d2c89e27b9193c6bc81230bd2a3bfd261'),
    ('iberfit_capture_authority.assert_canonical_completion()','52537b2a944df7c42ae28b948ca110f9062e8edd120b37be1b5d439d297e0917')
   ) AS expected(fn,hash)
   WHERE pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure(expected.fn)),'UTF8')),'hex') IS DISTINCT FROM expected.hash
  )
  AND NOT EXISTS(
   SELECT 1 FROM (VALUES
    ('private.cl360_history_v1','capture_history_admission_lock','iberfit_capture_authority.lock_history_admission()',7,false,false),
    ('private.cl360_history_v1','capture_history_admission_at_commit','iberfit_capture_authority.assert_history_admission()',5,true,true),
    ('private.cl360_history_v1','capture_outdoor_exclusive_at_commit','iberfit_capture_authority.assert_exclusive_outdoor_history()',5,true,true),
    ('iberfit_capture_authority.reservations','capture_reservation_history_guard','iberfit_capture_authority.guard_reservation_history()',7,false,false),
    ('iberfit_capture_authority.reservations','canonical_completion_at_commit','iberfit_capture_authority.assert_canonical_completion()',21,true,true)
   ) AS expected(rel,name,fn,kind,deferrable_flag,initially_deferred)
   WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid=pg_catalog.to_regclass(expected.rel) AND t.tgname=expected.name
    AND t.tgfoid=pg_catalog.to_regprocedure(expected.fn) AND t.tgenabled='O'
    AND t.tgtype=expected.kind AND t.tgdeferrable=expected.deferrable_flag AND t.tginitdeferred=expected.initially_deferred AND t.tgqual IS NULL)
  )
  AND NOT EXISTS(
   SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role'),('iberfit_capture_worker')) AS roles(role)
   WHERE pg_catalog.has_function_privilege(roles.role,'public.iberfit_free_activity_v1(text,jsonb)','EXECUTE')
    OR pg_catalog.has_function_privilege(roles.role,'private.cl360_gateway_v1(text,jsonb)','EXECUTE')
    OR pg_catalog.has_table_privilege(roles.role,'private.cl360_history_v1','INSERT,UPDATE,DELETE,TRUNCATE')
  ),false)
 $body$;

CREATE OR REPLACE FUNCTION iberfit_capture_authority.legacy_exclusive(s jsonb) RETURNS boolean
 LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(s->>'project'='gjztkdwfmunnzhtvxrsu'
  AND (SELECT enabled AND legacy_fenced FROM iberfit_capture_authority.activation WHERE singleton)
  AND iberfit_capture_authority.qa_server_fence_ready((s->>'client')::uuid),false)
 $$;

-- Recheck the same predicate for any insert into the reservation table, even
-- if a future trusted worker bypasses a route. Block concurrent trigger DDL.
CREATE FUNCTION iberfit_capture_authority.assert_active_server_fence() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $body$
BEGIN
 LOCK TABLE private.cl360_history_v1 IN ROW EXCLUSIVE MODE;
 PERFORM 1 FROM iberfit_capture_authority.activation WHERE singleton AND enabled AND legacy_fenced FOR SHARE;
 IF NOT FOUND OR NEW.project IS DISTINCT FROM 'gjztkdwfmunnzhtvxrsu'
 OR NOT iberfit_capture_authority.qa_server_fence_ready(NEW.client_id)
 THEN RAISE EXCEPTION 'CAPTURE_SERVER_FENCE_CLOSED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $body$;
CREATE TRIGGER capture_active_server_fence_at_reserve BEFORE INSERT ON iberfit_capture_authority.reservations
 FOR EACH ROW EXECUTE FUNCTION iberfit_capture_authority.assert_active_server_fence();

-- The release operator can request opening, but cannot certify by passing
-- booleans: database derives readiness and checks a live, consenting WATCH.
-- This is server admission only; physical sensor exclusion remains separate.
CREATE FUNCTION iberfit_capture_authority.assert_qa_first_open() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $body$
DECLARE c uuid;
BEGIN
 IF NOT NEW.enabled AND NOT NEW.legacy_fenced THEN RETURN NEW; END IF;
 IF OLD.enabled AND OLD.legacy_fenced AND NEW.enabled AND NEW.legacy_fenced THEN RETURN NEW; END IF;
 IF NOT NEW.enabled OR NOT NEW.legacy_fenced THEN RAISE EXCEPTION 'CAPTURE_PARTIAL_OPEN' USING ERRCODE='42501'; END IF;
 LOCK TABLE private.cl360_history_v1 IN ROW EXCLUSIVE MODE;
 SELECT qa_client_id INTO c FROM private.cl360_release_v1 WHERE singleton AND enabled AND project_ref='gjztkdwfmunnzhtvxrsu' FOR SHARE;
 IF c IS NULL OR NOT iberfit_capture_authority.qa_server_fence_ready(c)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.reservations WHERE closed_at IS NULL)
 OR NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.devices d
   JOIN private.cl360_grant_v1 g ON g.owner_id=d.account_id AND g.client_id=d.client_id AND g.allowed
   JOIN auth.sessions s ON s.id=d.session_id AND s.user_id=d.account_id AND (s.not_after IS NULL OR s.not_after>pg_catalog.clock_timestamp())
   WHERE d.project='gjztkdwfmunnzhtvxrsu' AND d.client_id=c AND d.capture_side='WATCH' AND d.revoked_at IS NULL)
 THEN RAISE EXCEPTION 'CAPTURE_FIRST_OPEN_NOT_READY' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $body$;
CREATE TRIGGER capture_first_open_requires_server_fence BEFORE UPDATE ON iberfit_capture_authority.activation
 FOR EACH ROW EXECUTE FUNCTION iberfit_capture_authority.assert_qa_first_open();

CREATE FUNCTION iberfit_capture_authority.open_qa_capture() RETURNS boolean
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $body$
BEGIN
 UPDATE iberfit_capture_authority.activation SET enabled=true,legacy_fenced=true
 WHERE singleton AND NOT enabled AND NOT legacy_fenced;
 IF NOT FOUND THEN RAISE EXCEPTION 'CAPTURE_OPEN_STATE' USING ERRCODE='42501'; END IF;
 RETURN true;
END $body$;

REVOKE ALL ON FUNCTION iberfit_capture_authority.qa_server_fence_ready(uuid),iberfit_capture_authority.legacy_exclusive(jsonb),
 iberfit_capture_authority.assert_active_server_fence(),iberfit_capture_authority.assert_qa_first_open(),iberfit_capture_authority.open_qa_capture()
 FROM PUBLIC,anon,authenticated,service_role,iberfit_capture_worker;
COMMIT;
