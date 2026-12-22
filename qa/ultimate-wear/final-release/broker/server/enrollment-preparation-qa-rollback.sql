-- Restores original enrollment gate only before any device/challenge was created.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $guard$
BEGIN
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA'
 OR NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.activation a WHERE singleton AND NOT enabled AND NOT legacy_fenced AND NOT coalesce((to_jsonb(a)->>'ever_opened')::boolean,false))
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.devices)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.enrollment_challenges)
 OR EXISTS(SELECT 1 FROM iberfit_capture_authority.reservations)
 THEN RAISE EXCEPTION 'CAPTURE_ENROLLMENT_ROLLBACK_UNSAFE'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION iberfit_capture_authority.enrollment_scope(s jsonb,spki64 text,n text) RETURNS bytea
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a jsonb; raw bytea;
BEGIN
 IF NOT coalesce(private.cl360_exact_v1(s,ARRAY['project','account','client','session','device','side']),false)
 OR pg_catalog.octet_length(s::text)>1000 OR s->>'project' IS DISTINCT FROM 'gjztkdwfmunnzhtvxrsu'
 OR s->>'device' IS NULL OR s->>'device' !~ '^[0-9a-f]{64}$' OR s->>'side' IS NULL OR s->>'side' NOT IN ('WATCH','PHONE')
 OR spki64 IS NULL OR (pg_catalog.octet_length(spki64) NOT BETWEEN 1 AND 683 OR spki64 !~ '^[A-Za-z0-9_-]+$')
 THEN RAISE EXCEPTION 'CAPTURE_ENROLL_SCOPE'; END IF;
 raw:=pg_catalog.decode(pg_catalog.translate(spki64,'-_','+/')||pg_catalog.repeat('=',(4-pg_catalog.length(spki64)%4)%4),'base64');
 IF pg_catalog.octet_length(raw) NOT BETWEEN 1 AND 512 OR pg_catalog.encode(pg_catalog.sha256(raw),'hex') IS DISTINCT FROM s->>'device' THEN RAISE EXCEPTION 'CAPTURE_ENROLL_KEY'; END IF;
 a:=iberfit_capture_authority.broker_identity(s->>'client',n,true);
 IF ROW(a->>'projectRef',a->>'ownerId',a->>'clientId',a->>'sessionId') IS DISTINCT FROM ROW(s->>'project',s->>'account',s->>'client',s->>'session') THEN RAISE EXCEPTION 'CAPTURE_ENROLL_SCOPE'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended((s->>'project')||'|'||(s->>'device'),72125));
 RETURN raw;
END $$;
REVOKE ALL ON FUNCTION iberfit_capture_authority.enrollment_scope(jsonb,text,text) FROM PUBLIC,anon,authenticated,service_role,iberfit_capture_worker;
COMMIT;
