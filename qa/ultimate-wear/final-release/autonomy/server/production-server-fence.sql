-- Production server admission. Does not claim native sensor attestation.
-- The staging builder binds exact fingerprints to this reviewed source.
BEGIN;
CREATE FUNCTION iberfit_capture_authority.production_server_fence_ready() RETURNS boolean
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $body$
 SELECT coalesce(
  public.iberfit_environment()->>'environment'='PRODUCTION'
  AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('private.cl360_gateway_v1(text,jsonb)')),'UTF8')),'hex')='__GATEWAY_HASH__'
  AND NOT EXISTS(
   SELECT 1 FROM (VALUES __BODY_HASHES__) expected(fn,hash,definer)
   LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(expected.fn)
   WHERE p.oid IS NULL OR pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p.prosrc,'UTF8')),'hex') IS DISTINCT FROM expected.hash
    OR p.prosecdef IS DISTINCT FROM expected.definer
    OR p.proowner IS DISTINCT FROM 'postgres'::regrole::oid
    OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']::text[]
  )
  AND NOT EXISTS(
   SELECT 1 FROM (VALUES
    ('private.cl360_history_v1','capture_history_admission_lock','iberfit_capture_authority.lock_history_admission()',7,false,false),
    ('private.cl360_history_v1','capture_history_admission_at_commit','iberfit_capture_authority.assert_history_admission()',5,true,true),
    ('private.cl360_history_v1','capture_outdoor_exclusive_at_commit','iberfit_capture_authority.assert_exclusive_outdoor_history()',5,true,true),
    ('iberfit_capture_authority.reservations','capture_reservation_history_guard','iberfit_capture_authority.guard_reservation_history()',7,false,false),
    ('iberfit_capture_authority.reservations','canonical_completion_at_commit','iberfit_capture_authority.assert_canonical_completion()',21,true,true),
    ('iberfit_capture_authority.reservations','capture_active_server_fence_at_reserve','iberfit_capture_authority.assert_active_production_fence()',7,false,false)
   ) expected(rel,name,fn,kind,deferrable_flag,initially_deferred)
   WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid=pg_catalog.to_regclass(expected.rel) AND t.tgname=expected.name
    AND t.tgfoid=pg_catalog.to_regprocedure(expected.fn) AND t.tgenabled='O'
    AND t.tgtype=expected.kind AND t.tgdeferrable=expected.deferrable_flag AND t.tginitdeferred=expected.initially_deferred AND t.tgqual IS NULL)
  )
  AND NOT EXISTS(
   SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role'),('iberfit_capture_worker')) roles(role)
   WHERE pg_catalog.has_function_privilege(roles.role,'public.iberfit_free_activity_v1(text,jsonb)','EXECUTE')
    OR pg_catalog.has_function_privilege(roles.role,'private.cl360_gateway_v1(text,jsonb)','EXECUTE')
    OR pg_catalog.has_table_privilege(roles.role,'private.cl360_history_v1','INSERT,UPDATE,DELETE,TRUNCATE')
    OR pg_catalog.has_table_privilege(roles.role,'iberfit_capture_authority.activation','INSERT,UPDATE,DELETE,TRUNCATE')
  ),false)
 $body$;

CREATE OR REPLACE FUNCTION iberfit_capture_authority.legacy_exclusive(s jsonb) RETURNS boolean
 LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT coalesce(s->>'project'='pjhmrhejsoofmouedavw'
  AND (SELECT enabled AND legacy_fenced FROM iberfit_capture_authority.activation WHERE singleton)
  AND (SELECT enabled FROM private.cl360_release_v1 WHERE singleton AND project_ref='pjhmrhejsoofmouedavw')
  AND iberfit_capture_authority.production_server_fence_ready(),false)
 $$;

-- A bypass of the broker route still cannot insert a reservation. Verify real
-- session, registered device and current owner consent; acquire locks so
-- revocation, release close and sensor reservation cannot race.
CREATE FUNCTION iberfit_capture_authority.assert_active_production_fence() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $body$
BEGIN
 LOCK TABLE private.cl360_history_v1 IN ROW EXCLUSIVE MODE;
 PERFORM 1 FROM iberfit_capture_authority.activation WHERE singleton AND enabled AND legacy_fenced FOR SHARE;
 IF NOT FOUND OR NEW.project IS DISTINCT FROM 'pjhmrhejsoofmouedavw' OR NOT iberfit_capture_authority.production_server_fence_ready()
 THEN RAISE EXCEPTION 'CAPTURE_SERVER_FENCE_CLOSED' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM private.cl360_release_v1 WHERE singleton AND enabled AND project_ref=NEW.project FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CAPTURE_SERVER_FENCE_CLOSED' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM iberfit_capture_authority.devices d
 JOIN private.cl360_grant_v1 g ON g.owner_id=d.account_id AND g.client_id=d.client_id AND g.allowed
 JOIN auth.sessions s ON s.id=d.session_id AND s.user_id=d.account_id
 JOIN public.client_access_v26 a ON a.auth_user_id=d.account_id AND a.client_id=d.client_id AND a.status='activo'
 JOIN public.user_profiles p ON p.user_id=d.account_id AND p.client_id=d.client_id AND p.role::text='client'
 WHERE d.project=NEW.project AND d.account_id=NEW.account_id AND d.client_id=NEW.client_id
  AND d.session_id=NEW.session_id AND d.device=NEW.device AND d.capture_side=NEW.capture_side AND d.revoked_at IS NULL
  AND g.assignment_id='00000000-0000-0000-0000-000000000000'
  AND (s.not_after IS NULL OR s.not_after>pg_catalog.clock_timestamp())
 FOR SHARE OF d,g,s,a,p;
 IF NOT FOUND THEN RAISE EXCEPTION 'CAPTURE_SERVER_FENCE_IDENTITY' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $body$;
CREATE TRIGGER capture_active_server_fence_at_reserve BEFORE INSERT ON iberfit_capture_authority.reservations
 FOR EACH ROW EXECUTE FUNCTION iberfit_capture_authority.assert_active_production_fence();

REVOKE ALL ON FUNCTION iberfit_capture_authority.production_server_fence_ready(),iberfit_capture_authority.legacy_exclusive(jsonb),
 iberfit_capture_authority.assert_active_production_fence() FROM PUBLIC,anon,authenticated,service_role,iberfit_capture_worker;
COMMIT;
