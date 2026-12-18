-- QA REVIEW ONLY; apply after final-release/autonomy/server/capture-canonical-review.sql.
-- Dedicated backend membership only. No LOGIN/password, no hosted migration,
-- no grant to PostgREST roles, no exposed schema. Trusted bearer verification
-- and key proof take place in broker before the private transaction routines.
BEGIN;
DO $guard$
BEGIN
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA'
 OR pg_catalog.to_regnamespace('iberfit_capture_broker') IS NOT NULL
 OR EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='iberfit_capture_worker')
 THEN RAISE EXCEPTION 'CAPTURE_BROKER_DRIFT'; END IF;
END $guard$;
CREATE ROLE iberfit_capture_worker NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE SCHEMA iberfit_capture_broker;
REVOKE ALL ON SCHEMA iberfit_capture_broker FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA iberfit_capture_broker TO iberfit_capture_worker;

-- Stable device identity retains original session provenance; only the
-- current session is permitted to issue a fresh reservation. Historical rows
-- are kept to reconcile exact signed pending evidence, never for new grants.
CREATE TABLE iberfit_capture_authority.device_sessions (
 project text NOT NULL, device text NOT NULL, session_id uuid NOT NULL,
 registered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(project,device,session_id),
 FOREIGN KEY(project,device) REFERENCES iberfit_capture_authority.devices(project,device) ON DELETE RESTRICT
);
INSERT INTO iberfit_capture_authority.device_sessions(project,device,session_id)
 SELECT project,device,session_id FROM iberfit_capture_authority.devices;
ALTER TABLE iberfit_capture_authority.device_sessions ENABLE ROW LEVEL SECURITY;
CREATE TABLE iberfit_capture_authority.enrollment_challenges (
 project text NOT NULL,account_id uuid NOT NULL,client_id uuid NOT NULL,session_id uuid NOT NULL,
 device text NOT NULL,capture_side text NOT NULL CHECK(capture_side IN ('WATCH','PHONE')),
 spki bytea NOT NULL CHECK(octet_length(spki) BETWEEN 1 AND 512 AND device=encode(sha256(spki),'hex')),
 nonce text NOT NULL CHECK(nonce ~ '^[0-9a-f]{64}$'),
 expires_ms bigint NOT NULL, used_at timestamptz,
 PRIMARY KEY(project,account_id,client_id,device), UNIQUE(nonce)
);
ALTER TABLE iberfit_capture_authority.enrollment_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON iberfit_capture_authority.device_sessions,iberfit_capture_authority.enrollment_challenges FROM PUBLIC,anon,authenticated,service_role,iberfit_capture_worker;

-- Canonical actor/client/consent lock always acquired before device lock,
-- reservation lock or challenge lock. Revocation may proceed without sync
-- consent (with original live identity); it never releases a reservation.
CREATE FUNCTION iberfit_capture_authority.broker_identity(c text,n text,need_consent boolean) RETURNS jsonb
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a jsonb; g jsonb;
BEGIN
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA' OR n IS NULL OR n !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'CAPTURE_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM iberfit_capture_authority.activation WHERE singleton AND (NOT need_consent OR (enabled AND legacy_fenced)) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CAPTURE_CLOSED' USING ERRCODE='42501'; END IF;
 a:=private.cl360_gateway_v1('native-binding-authority',pg_catalog.jsonb_build_object('clientId',c,'challenge',n));
 IF a->>'projectRef' IS DISTINCT FROM 'gjztkdwfmunnzhtvxrsu' OR a->>'ownerId' IS NULL OR a->>'sessionId' IS NULL THEN RAISE EXCEPTION 'CAPTURE_AUTH' USING ERRCODE='42501'; END IF;
 g:=private.cl360_gateway_v1('grant',pg_catalog.jsonb_build_object('clientId',c,'purpose','free-activity-owner-sync-v1'));
 IF g->>'ownerId' IS DISTINCT FROM a->>'ownerId' OR (need_consent AND g->'allowed' IS DISTINCT FROM 'true'::jsonb) THEN RAISE EXCEPTION 'CAPTURE_CONSENT_DENIED' USING ERRCODE='42501'; END IF;
 RETURN a||pg_catalog.jsonb_build_object('revision',g->'revision');
END $$;

CREATE FUNCTION iberfit_capture_authority.enrollment_scope(s jsonb,spki64 text,n text) RETURNS bytea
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

CREATE FUNCTION iberfit_capture_broker.enrollment_challenge(s jsonb,spki64 text,n text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE raw bytea; d iberfit_capture_authority.devices%rowtype; now_ms bigint;
BEGIN
 raw:=iberfit_capture_authority.enrollment_scope(s,spki64,n);
 SELECT * INTO d FROM iberfit_capture_authority.devices WHERE project=s->>'project' AND device=s->>'device' FOR UPDATE;
 IF FOUND AND (d.revoked_at IS NOT NULL OR ROW(d.account_id::text,d.client_id::text,d.capture_side,d.spki) IS DISTINCT FROM ROW(s->>'account',s->>'client',s->>'side',raw)
 OR (d.session_id::text IS DISTINCT FROM s->>'session' AND EXISTS(SELECT 1 FROM iberfit_capture_authority.device_sessions h WHERE h.project=d.project AND h.device=d.device AND h.session_id=(s->>'session')::uuid)))
 THEN RAISE EXCEPTION 'CAPTURE_ENROLL_CONFLICT'; END IF;
 now_ms:=pg_catalog.floor(EXTRACT(epoch FROM pg_catalog.clock_timestamp())*1000)::bigint;
 -- Expired challenge only; never delete device, reservation or history.
 DELETE FROM iberfit_capture_authority.enrollment_challenges h WHERE h.project=s->>'project' AND h.account_id=(s->>'account')::uuid AND h.client_id=(s->>'client')::uuid AND h.expires_ms<=now_ms;
 IF (SELECT pg_catalog.count(*) FROM iberfit_capture_authority.enrollment_challenges h WHERE h.project=s->>'project' AND h.account_id=(s->>'account')::uuid AND h.client_id=(s->>'client')::uuid AND h.device<>s->>'device')>=8
 THEN RAISE EXCEPTION 'CAPTURE_ENROLL_BUSY'; END IF;
 INSERT INTO iberfit_capture_authority.enrollment_challenges(project,account_id,client_id,session_id,device,capture_side,spki,nonce,expires_ms)
 VALUES(s->>'project',(s->>'account')::uuid,(s->>'client')::uuid,(s->>'session')::uuid,s->>'device',s->>'side',raw,n,now_ms+60000)
 ON CONFLICT(project,account_id,client_id,device) DO UPDATE SET session_id=excluded.session_id,capture_side=excluded.capture_side,spki=excluded.spki,nonce=excluded.nonce,expires_ms=excluded.expires_ms,used_at=NULL;
 RETURN pg_catalog.jsonb_build_object('nonce',n,'expires',now_ms+60000);
END $$;

CREATE FUNCTION iberfit_capture_broker.enrollment_finish(s jsonb,spki64 text,n text,expiry bigint) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE raw bytea; h iberfit_capture_authority.enrollment_challenges%rowtype; d iberfit_capture_authority.devices%rowtype; now_ms bigint;
BEGIN
 raw:=iberfit_capture_authority.enrollment_scope(s,spki64,n);
 SELECT * INTO h FROM iberfit_capture_authority.enrollment_challenges WHERE project=s->>'project' AND account_id=(s->>'account')::uuid AND client_id=(s->>'client')::uuid AND device=s->>'device' FOR UPDATE;
 now_ms:=pg_catalog.floor(EXTRACT(epoch FROM pg_catalog.clock_timestamp())*1000)::bigint;
 IF NOT FOUND OR ROW(h.session_id::text,h.capture_side,h.spki,h.nonce,h.expires_ms) IS DISTINCT FROM ROW(s->>'session',s->>'side',raw,n,expiry) OR now_ms>=h.expires_ms THEN RAISE EXCEPTION 'CAPTURE_ENROLL_EXPIRED'; END IF;
 SELECT * INTO d FROM iberfit_capture_authority.devices WHERE project=s->>'project' AND device=s->>'device' FOR UPDATE;
 IF FOUND THEN
  IF d.revoked_at IS NOT NULL OR ROW(d.account_id::text,d.client_id::text,d.capture_side,d.spki) IS DISTINCT FROM ROW(s->>'account',s->>'client',s->>'side',raw) THEN RAISE EXCEPTION 'CAPTURE_ENROLL_CONFLICT'; END IF;
  -- A consumed challenge can confirm an ambiguous response only if current
  -- scope still matches. A prior session can never become current again.
  IF d.session_id::text IS DISTINCT FROM s->>'session' THEN
   IF h.used_at IS NOT NULL OR EXISTS(SELECT 1 FROM iberfit_capture_authority.device_sessions x WHERE x.project=d.project AND x.device=d.device AND x.session_id=(s->>'session')::uuid) THEN RAISE EXCEPTION 'CAPTURE_ENROLL_STALE'; END IF;
   UPDATE iberfit_capture_authority.devices SET session_id=(s->>'session')::uuid WHERE project=d.project AND device=d.device;
  END IF;
 ELSE
  IF h.used_at IS NOT NULL THEN RAISE EXCEPTION 'CAPTURE_ENROLL_CONFLICT'; END IF;
  INSERT INTO iberfit_capture_authority.devices(project,account_id,client_id,session_id,device,capture_side,spki)
  VALUES(s->>'project',(s->>'account')::uuid,(s->>'client')::uuid,(s->>'session')::uuid,s->>'device',s->>'side',raw);
 END IF;
 INSERT INTO iberfit_capture_authority.device_sessions(project,device,session_id) VALUES(s->>'project',s->>'device',(s->>'session')::uuid) ON CONFLICT DO NOTHING;
 UPDATE iberfit_capture_authority.enrollment_challenges SET used_at=coalesce(used_at,pg_catalog.clock_timestamp()) WHERE nonce=n;
 RETURN pg_catalog.jsonb_build_object('device',s->>'device','session',s->>'session','result','registered');
END $$;

CREATE FUNCTION iberfit_capture_broker.revoke_device(c uuid,pin text) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a jsonb;
BEGIN
 IF pin IS NULL OR pin !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'CAPTURE_REVOKE_INVALID'; END IF;
 a:=iberfit_capture_authority.broker_identity(c::text,pin,false);
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended((a->>'projectRef')||'|'||pin,72125));
 UPDATE iberfit_capture_authority.devices SET revoked_at=coalesce(revoked_at,pg_catalog.clock_timestamp())
 WHERE project=a->>'projectRef' AND device=pin AND account_id=(a->>'ownerId')::uuid AND client_id=c;
 IF NOT FOUND THEN RAISE EXCEPTION 'CAPTURE_REVOKE_DENIED' USING ERRCODE='42501'; END IF;
 RETURN true;
END $$;

-- Historic provenance is accepted solely for reconciliation by the same
-- device key after explicit enrollment under the current live session.
-- The current session is returned independently for the fresh-reserve guard.
CREATE OR REPLACE FUNCTION iberfit_capture_authority.canonical_context(s jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a jsonb; d iberfit_capture_authority.devices%rowtype; now_ms bigint;
BEGIN
 IF NOT coalesce(private.cl360_exact_v1(s,ARRAY['project','account','client','session','device','side','activity','sport','nonce']),false)
 OR pg_catalog.octet_length(s::text)>1200 OR s->>'project' IS DISTINCT FROM 'gjztkdwfmunnzhtvxrsu'
 OR s->>'side' IS NULL OR s->>'side' NOT IN ('PHONE','WATCH')
 OR s->>'sport' IS NULL OR s->>'sport' NOT IN ('WALKING','RUNNING','CYCLING')
 OR s->>'device' IS NULL OR s->>'device' !~ '^[0-9a-f]{64}$' OR s->>'nonce' IS NULL OR s->>'nonce' !~ '^[0-9a-f]{64}$'
 THEN RAISE EXCEPTION 'CAPTURE_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
 a:=iberfit_capture_authority.broker_identity(s->>'client',s->>'nonce',true);
 IF ROW(a->>'projectRef',a->>'ownerId',a->>'clientId') IS DISTINCT FROM ROW(s->>'project',s->>'account',s->>'client') THEN RAISE EXCEPTION 'CAPTURE_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
 SELECT * INTO d FROM iberfit_capture_authority.devices WHERE project=s->>'project' AND device=s->>'device' FOR SHARE;
 IF NOT FOUND OR d.revoked_at IS NOT NULL OR ROW(d.account_id::text,d.client_id::text,d.session_id::text,d.capture_side) IS DISTINCT FROM ROW(s->>'account',s->>'client',a->>'sessionId',s->>'side')
 OR NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.device_sessions h WHERE h.project=d.project AND h.device=d.device AND h.session_id=(s->>'session')::uuid)
 THEN RAISE EXCEPTION 'CAPTURE_DEVICE_DENIED' USING ERRCODE='42501'; END IF;
 now_ms:=pg_catalog.floor(EXTRACT(epoch FROM pg_catalog.clock_timestamp())*1000)::bigint;
 RETURN pg_catalog.jsonb_build_object('project',d.project,'account',d.account_id,'client',d.client_id,'session',s->>'session','currentSession',d.session_id,
 'device',d.device,'side',d.capture_side,'pin',d.device,'spki',pg_catalog.encode(d.spki,'hex'),'now',now_ms,'revision',a->'revision');
END $$;

-- Return provenance only to the exact original registered scope. A canonical
-- row from another source is a conflict sentinel, never adopt or disclose
-- another device's stored wire to this reconciliation.
CREATE OR REPLACE FUNCTION iberfit_capture_authority.canonical_read(s jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE h private.cl360_history_v1%rowtype; r iberfit_capture_authority.reservations%rowtype;
BEGIN
 PERFORM iberfit_capture_authority.canonical_context(s);
 SELECT * INTO h FROM private.cl360_history_v1 WHERE owner_id=(s->>'account')::uuid AND client_id=(s->>'client')::uuid AND activity_id=(s->>'activity')::uuid;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO r FROM iberfit_capture_authority.reservations WHERE project=s->>'project' AND activity_id=(s->>'activity')::uuid;
 IF NOT FOUND OR ROW(r.account_id::text,r.client_id::text,r.session_id::text,r.device,r.capture_side,r.sport,r.nonce)
 IS DISTINCT FROM ROW(s->>'account',s->>'client',s->>'session',s->>'device',s->>'side',s->>'sport',s->>'nonce')
 THEN RETURN pg_catalog.jsonb_build_object('digest',h.digest,'summary',h.summary,'fence',NULL,'wire',NULL,'proof',NULL); END IF;
 IF r.canonical_wire IS NOT NULL AND r.canonical_digest IS DISTINCT FROM h.digest THEN RAISE EXCEPTION 'CAPTURE_CANONICAL_READBACK'; END IF;
 RETURN pg_catalog.jsonb_build_object('digest',h.digest,'summary',h.summary,'fence',r.fence::text,'wire',r.canonical_wire,'proof',r.canonical_proof);
END $$;

-- Scope reconstruction from the exact grant. Existing locked procedures
-- independently compare the full canonical grant, activity, device and nonce.
CREATE FUNCTION iberfit_capture_authority.grant_scope(g text) RETURNS jsonb
 LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE f text[];
BEGIN
 IF g IS NULL OR pg_catalog.length(g)>768 THEN RAISE EXCEPTION 'CAPTURE_GRANT'; END IF;
 f:=pg_catalog.string_to_array(g,'|');
 IF pg_catalog.cardinality(f)<>13 OR f[1]<>'IBERFIT_EXCLUSIVE_CAPTURE_V1' THEN RAISE EXCEPTION 'CAPTURE_GRANT'; END IF;
 RETURN pg_catalog.jsonb_build_object('project',f[2],'account',f[3],'client',f[4],'session',f[5],'device',f[6],'side',f[7],'activity',f[8],'sport',f[9],'nonce',f[10]);
END $$;
-- A single *private* allowlisted dispatcher. No dynamic SQL and no grants on
-- the canonical tables, original functions, sequences or earlier low-level
-- state transitions. The trusted worker still must verify signatures.
CREATE FUNCTION iberfit_capture_broker.capture_call(op text,v jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s jsonb; a jsonb; result text;
BEGIN
 IF pg_catalog.jsonb_typeof(v) IS DISTINCT FROM 'array' OR pg_catalog.octet_length(v::text)>16000 THEN RAISE EXCEPTION 'CAPTURE_BROKER_REQUEST'; END IF;
 IF op IN ('context','legacy','read','recovery-read','write') THEN
  IF pg_catalog.jsonb_array_length(v)<>(CASE WHEN op='write' THEN 4 ELSE 1 END) THEN RAISE EXCEPTION 'CAPTURE_BROKER_REQUEST'; END IF;
  s:=v->0; PERFORM iberfit_capture_authority.canonical_context(s);
  CASE op WHEN 'context' THEN RETURN pg_catalog.jsonb_build_object('authority',iberfit_capture_authority.canonical_context(s));
   WHEN 'legacy' THEN RETURN pg_catalog.jsonb_build_object('ok',iberfit_capture_authority.legacy_exclusive(s));
   WHEN 'read' THEN RETURN pg_catalog.jsonb_build_object('saved',iberfit_capture_authority.canonical_read(s));
   WHEN 'recovery-read' THEN RETURN pg_catalog.jsonb_build_object('saved',iberfit_capture_authority.canonical_recovery_read(s));
   WHEN 'write' THEN RETURN pg_catalog.jsonb_build_object('ok',iberfit_capture_authority.canonical_write(s,v->1,v->>2,v->3));
  END CASE;
 ELSIF op IN ('reserve','cancel') THEN
  IF pg_catalog.jsonb_array_length(v)<>10 THEN RAISE EXCEPTION 'CAPTURE_BROKER_REQUEST'; END IF;
  s:=pg_catalog.jsonb_build_object('project',v->>0,'account',v->>1,'client',v->>2,'session',v->>3,'device',v->>4,'side',v->>5,'activity',v->>6,'sport',v->>7,'nonce',v->>8);
  a:=iberfit_capture_authority.canonical_context(s);
  IF op='reserve' THEN
   IF a->>'currentSession' IS DISTINCT FROM s->>'session' THEN RAISE EXCEPTION 'CAPTURE_STALE_SESSION'; END IF;
   result:=iberfit_capture_authority.reserve(v->>0,(v->>1)::uuid,(v->>2)::uuid,(v->>3)::uuid,v->>4,v->>5,(v->>6)::uuid,v->>7,v->>8,(v->>9)::bigint);
   IF iberfit_capture_authority.canonical_read(s) IS NOT NULL THEN RAISE EXCEPTION 'CAPTURE_CANONICAL_CONFLICT'; END IF;
   RETURN pg_catalog.jsonb_build_object('grant',result);
  END IF;
  result:=iberfit_capture_authority.cancel_unstarted_bilateral(v->>0,(v->>1)::uuid,(v->>2)::uuid,(v->>3)::uuid,v->>4,v->>5,(v->>6)::uuid,v->>7,v->>8,v->>9);
  IF iberfit_capture_authority.canonical_read(s) IS NOT NULL THEN RAISE EXCEPTION 'CAPTURE_CANONICAL_CONFLICT'; END IF;
  RETURN pg_catalog.jsonb_build_object('receipt',result);
 ELSIF op IN ('lock','close','recover') THEN
  IF pg_catalog.jsonb_array_length(v)<>(CASE WHEN op='recover' THEN 10 ELSE 7 END) THEN RAISE EXCEPTION 'CAPTURE_BROKER_REQUEST'; END IF;
  s:=iberfit_capture_authority.grant_scope(v->>4);
  IF ROW(s->>'project',s->>'activity',s->>'device',s->>'nonce') IS DISTINCT FROM ROW(v->>0,v->>1,v->>2,v->>3) THEN RAISE EXCEPTION 'CAPTURE_GRANT_SCOPE'; END IF;
  PERFORM iberfit_capture_authority.canonical_context(s);
  CASE op
   WHEN 'lock' THEN result:=iberfit_capture_authority.lock_finished(v->>0,(v->>1)::uuid,v->>2,v->>3,v->>4,v->>5,v->>6);
   WHEN 'close' THEN result:=iberfit_capture_authority.close_finished(v->>0,(v->>1)::uuid,v->>2,v->>3,v->>4,v->>5,v->>6);
   WHEN 'recover' THEN
    result:=iberfit_capture_authority.close_bound_recovery(v->>0,(v->>1)::uuid,v->>2,v->>3,v->>4,v->>5,v->>6,v->>7,v->>8,v->>9);
    IF iberfit_capture_authority.canonical_read(s) IS NOT NULL THEN RAISE EXCEPTION 'CAPTURE_CANONICAL_CONFLICT'; END IF;
  END CASE;
  RETURN pg_catalog.jsonb_build_object('receipt',result);
 END IF;
 RAISE EXCEPTION 'CAPTURE_BROKER_OPERATION';
END $$;

-- Deferred trigger runs at COMMIT under the actual worker login. It needs
-- only its definer owner to inspect original private history.
ALTER FUNCTION iberfit_capture_authority.assert_canonical_completion() SECURITY DEFINER;
REVOKE ALL ON FUNCTION iberfit_capture_authority.assert_canonical_completion(),iberfit_capture_authority.broker_identity(text,text,boolean),
 iberfit_capture_authority.enrollment_scope(jsonb,text,text),iberfit_capture_authority.grant_scope(text) FROM PUBLIC,anon,authenticated,service_role,iberfit_capture_worker;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA iberfit_capture_broker FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION iberfit_capture_broker.enrollment_challenge(jsonb,text,text),iberfit_capture_broker.enrollment_finish(jsonb,text,text,bigint),
 iberfit_capture_broker.revoke_device(uuid,text),iberfit_capture_broker.capture_call(text,jsonb) TO iberfit_capture_worker;
COMMIT;
