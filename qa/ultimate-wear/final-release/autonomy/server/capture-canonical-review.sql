-- QA REVIEW ONLY; after CP18/21/22/24/25/26 review SQL. No public RPC.
-- Original history + original owner/consent gateway; no second activity table.
-- Only a trusted backend with verified claims and proof may call these routines.
BEGIN;
DO $guard$
BEGIN
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA'
 OR pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef('private.cl360_gateway_v1(text,jsonb)'::regprocedure),'UTF8')),'hex')
 IS DISTINCT FROM '67c40dc3768600b58c94882b26c9cdf62fde1a984bcacfc4cf00c85351ab41f2'
 OR pg_catalog.has_function_privilege('authenticated','private.cl360_gateway_v1(text,jsonb)','EXECUTE')
 OR pg_catalog.has_function_privilege('anon','private.cl360_gateway_v1(text,jsonb)','EXECUTE')
 OR pg_catalog.has_function_privilege('service_role','private.cl360_gateway_v1(text,jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'CAPTURE_ORIGINAL_DRIFT'; END IF;
END $guard$;

-- No deployment, no consent overrides, no enrollment via public RPC.
-- A release operator must establish the bilateral legacy fence before enabling.
CREATE TABLE iberfit_capture_authority.activation (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false,
 legacy_fenced boolean NOT NULL DEFAULT false,
 CHECK(NOT enabled OR legacy_fenced)
);
INSERT INTO iberfit_capture_authority.activation DEFAULT VALUES;
ALTER TABLE iberfit_capture_authority.activation ENABLE ROW LEVEL SECURITY;
-- Server-owned enrollment evidence. The registering flow must establish proof
-- of possession and derive scope from canonical auth. No client write access.
CREATE TABLE iberfit_capture_authority.devices (
 project text NOT NULL CHECK(project='gjztkdwfmunnzhtvxrsu'),
 account_id uuid NOT NULL,client_id uuid NOT NULL,session_id uuid NOT NULL,
 device text NOT NULL CHECK(device ~ '^[0-9a-f]{64}$'),
 capture_side text NOT NULL CHECK(capture_side IN ('PHONE','WATCH')),
 spki bytea NOT NULL CHECK(octet_length(spki) BETWEEN 1 AND 512 AND device=encode(sha256(spki),'hex')),
 revoked_at timestamptz,
 PRIMARY KEY(project,device)
);
ALTER TABLE iberfit_capture_authority.devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON iberfit_capture_authority.activation,iberfit_capture_authority.devices FROM PUBLIC,anon,authenticated,service_role;

-- Provenance belongs to existing reservation, not a new history. Minimal exact
-- binary summary for reconciliation (no raw GPS, access token, or sensor IDs).
ALTER TABLE iberfit_capture_authority.reservations
 ADD COLUMN canonical_wire text,
 ADD COLUMN canonical_digest text,
 ADD COLUMN canonical_proof jsonb,
 ADD CONSTRAINT canonical_provenance_all_or_none CHECK (
 (canonical_wire IS NULL AND canonical_digest IS NULL AND canonical_proof IS NULL)
 OR (canonical_wire IS NOT NULL AND (pg_catalog.octet_length(canonical_wire) BETWEEN 1 AND 1024 AND canonical_wire ~ '^[A-Za-z0-9_-]+$')
 AND canonical_digest IS NOT NULL AND canonical_digest ~ '^[0-9a-f]{64}$'
 AND canonical_proof IS NOT NULL AND jsonb_typeof(canonical_proof)='object'
 AND recovery_kind IS NULL)
 );

CREATE FUNCTION iberfit_capture_authority.legacy_exclusive(s jsonb) RETURNS boolean
 LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT s->>'project'='gjztkdwfmunnzhtvxrsu' AND coalesce((SELECT enabled AND legacy_fenced FROM iberfit_capture_authority.activation WHERE singleton),false)
 $$;

-- Take canonical auth/consent locks BEFORE the existing reservation locks.
-- Same original gateway advisory lock shared by all canonical history writes.
CREATE FUNCTION iberfit_capture_authority.canonical_context(s jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a jsonb; g jsonb; d iberfit_capture_authority.devices%rowtype; now_ms bigint;
BEGIN
 IF NOT coalesce(private.cl360_exact_v1(s,ARRAY['project','account','client','session','device','side','activity','sport','nonce']),false)
 OR pg_catalog.octet_length(s::text)>1200 OR s->>'project' IS DISTINCT FROM 'gjztkdwfmunnzhtvxrsu'
 OR public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA'
 OR s->>'side' IS NULL OR s->>'side' NOT IN ('PHONE','WATCH')
 OR s->>'sport' IS NULL OR s->>'sport' NOT IN ('WALKING','RUNNING','CYCLING')
 OR (s->>'device') IS NULL OR (s->>'device') !~ '^[0-9a-f]{64}$'
 OR (s->>'nonce') IS NULL OR (s->>'nonce') !~ '^[0-9a-f]{64}$'
 THEN RAISE EXCEPTION 'CAPTURE_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM iberfit_capture_authority.activation WHERE singleton AND enabled AND legacy_fenced FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CAPTURE_CLOSED' USING ERRCODE='42501'; END IF;
 a:=private.cl360_gateway_v1('native-binding-authority',pg_catalog.jsonb_build_object('clientId',s->>'client','challenge',s->>'nonce'));
 IF a->>'projectRef' IS DISTINCT FROM s->>'project' OR a->>'ownerId' IS DISTINCT FROM s->>'account'
 OR a->>'clientId' IS DISTINCT FROM s->>'client' OR a->>'sessionId' IS DISTINCT FROM s->>'session'
 THEN RAISE EXCEPTION 'CAPTURE_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
 g:=private.cl360_gateway_v1('grant',pg_catalog.jsonb_build_object('clientId',s->>'client','purpose','free-activity-owner-sync-v1'));
 IF g->'allowed' IS DISTINCT FROM 'true'::jsonb OR g->>'ownerId' IS DISTINCT FROM s->>'account'
 THEN RAISE EXCEPTION 'CAPTURE_CONSENT_DENIED' USING ERRCODE='42501'; END IF;
 SELECT * INTO d FROM iberfit_capture_authority.devices WHERE project=s->>'project' AND device=s->>'device' FOR SHARE;
 IF NOT FOUND OR d.revoked_at IS NOT NULL OR ROW(d.account_id::text,d.client_id::text,d.session_id::text,d.capture_side)
 IS DISTINCT FROM ROW(s->>'account',s->>'client',s->>'session',s->>'side')
 THEN RAISE EXCEPTION 'CAPTURE_DEVICE_DENIED' USING ERRCODE='42501'; END IF;
 now_ms:=pg_catalog.floor(EXTRACT(epoch FROM pg_catalog.clock_timestamp())*1000)::bigint;
 RETURN pg_catalog.jsonb_build_object('project',d.project,'account',d.account_id,'client',d.client_id,'session',d.session_id,
 'device',d.device,'side',d.capture_side,'pin',d.device,'spki',pg_catalog.encode(d.spki,'hex'),'now',now_ms,'revision',g->'revision');
END $$;

CREATE FUNCTION iberfit_capture_authority.canonical_read(s jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE h private.cl360_history_v1%rowtype; r iberfit_capture_authority.reservations%rowtype;
BEGIN
 PERFORM iberfit_capture_authority.canonical_context(s);
 SELECT * INTO h FROM private.cl360_history_v1 WHERE owner_id=(s->>'account')::uuid AND client_id=(s->>'client')::uuid AND activity_id=(s->>'activity')::uuid;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO r FROM iberfit_capture_authority.reservations WHERE project=s->>'project' AND activity_id=(s->>'activity')::uuid;
 IF r.canonical_wire IS NOT NULL AND r.canonical_digest IS DISTINCT FROM h.digest THEN RAISE EXCEPTION 'CAPTURE_CANONICAL_READBACK'; END IF;
 RETURN pg_catalog.jsonb_build_object('digest',h.digest,'summary',h.summary,'fence',r.fence::text,'wire',r.canonical_wire,'proof',r.canonical_proof);
END $$;

CREATE FUNCTION iberfit_capture_authority.canonical_write(s jsonb,item jsonb,wire text,proof jsonb) RETURNS boolean
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a jsonb; r iberfit_capture_authority.reservations%rowtype; response jsonb; item_receipt jsonb;
 grant_message text; g text; w text; t text;
BEGIN
 a:=iberfit_capture_authority.canonical_context(s);
 -- Same exact activity + nonce lock order as prior reserve/closure routines.
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended((s->>'project')||'|'||(s->>'activity'),72120));
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended((s->>'project')||'|'||(s->>'device')||'|'||(s->>'nonce'),72121));
 SELECT * INTO r FROM iberfit_capture_authority.reservations WHERE project=s->>'project' AND activity_id=(s->>'activity')::uuid FOR UPDATE;
 IF NOT FOUND OR r.closed_at IS NOT NULL OR r.canonical_wire IS NOT NULL OR r.recovery_kind IS NOT NULL
 OR ROW(r.account_id::text,r.client_id::text,r.session_id::text,r.device,r.capture_side,r.sport,r.nonce)
 IS DISTINCT FROM ROW(s->>'account',s->>'client',s->>'session',s->>'device',s->>'side',s->>'sport',s->>'nonce')
 OR item->>'activityId' IS DISTINCT FROM s->>'activity'
 OR item->'summary'->>'sport' IS DISTINCT FROM pg_catalog.lower(s->>'sport')
 OR wire IS NULL OR (pg_catalog.octet_length(wire) NOT BETWEEN 1 AND 1024 OR wire !~ '^[A-Za-z0-9_-]+$')
 THEN RAISE EXCEPTION 'CAPTURE_CANONICAL_CONFLICT'; END IF;
 grant_message:=pg_catalog.concat_ws('|','IBERFIT_EXCLUSIVE_CAPTURE_V1',r.project,r.account_id,r.client_id,r.session_id,r.device,r.capture_side,r.activity_id,r.sport,r.nonce,r.fence,r.issued_ms,r.expires_ms);
 g:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(grant_message,'UTF8')),'hex');
 w:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(wire,'UTF8')),'hex');
 t:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.concat_ws('|','IBERFIT_'||r.capture_side||'_TERMINAL_V1',g,w,'STOPPED_RETIRED_FINISHED'),'UTF8')),'hex');
 IF proof IS DISTINCT FROM pg_catalog.jsonb_build_object('grant',g,'record',w,'terminal',t)
 OR EXISTS (SELECT 1 FROM private.cl360_history_v1 h WHERE h.owner_id=r.account_id AND h.client_id=r.client_id AND h.activity_id=r.activity_id)
 THEN RAISE EXCEPTION 'CAPTURE_CANONICAL_CONFLICT'; END IF;
 -- Original SQL validates canonical digest, schema, consent and inserts row.
 response:=private.cl360_gateway_v1('commit',pg_catalog.jsonb_build_object('clientId',r.client_id,'consentRevision',a->'revision','items',pg_catalog.jsonb_build_array(item)));
 item_receipt:=response->'items'->0;
 IF item_receipt->>'status' IS DISTINCT FROM 'stored' OR item_receipt->>'digest' IS DISTINCT FROM item->>'digest'
 OR item_receipt->>'activityId' IS DISTINCT FROM s->>'activity'
 THEN RAISE EXCEPTION 'CAPTURE_CANONICAL_UNCONFIRMED'; END IF;
 UPDATE iberfit_capture_authority.reservations SET canonical_wire=wire,canonical_digest=item->>'digest',canonical_proof=proof WHERE fence=r.fence AND closed_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'CAPTURE_CANONICAL_UNCONFIRMED'; END IF;
 RETURN true;
END $$;

CREATE FUNCTION iberfit_capture_authority.canonical_recovery_read(s jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r iberfit_capture_authority.reservations%rowtype;
BEGIN
 PERFORM iberfit_capture_authority.canonical_context(s);
 SELECT * INTO r FROM iberfit_capture_authority.reservations WHERE project=s->>'project' AND activity_id=(s->>'activity')::uuid;
 IF NOT FOUND OR r.recovery_kind IS NULL THEN RETURN NULL; END IF;
 IF ROW(r.account_id::text,r.client_id::text,r.session_id::text,r.device,r.capture_side,r.sport,r.nonce)
 IS DISTINCT FROM ROW(s->>'account',s->>'client',s->>'session',s->>'device',s->>'side',s->>'sport',s->>'nonce')
 OR r.closed_at IS NULL OR r.canonical_wire IS NOT NULL
 THEN RAISE EXCEPTION 'CAPTURE_RECOVERY_CONFLICT'; END IF;
 RETURN pg_catalog.jsonb_build_object('project',r.project,'account',r.account_id,'client',r.client_id,'activity',r.activity_id,
 'side',r.capture_side,'fence',r.fence::text,'kind',r.recovery_kind,'journal',r.recovery_checkpoint,'receipt',r.recovery_receipt);
END $$;
-- At transaction end, even a trusted caller using the older low-level close
-- routine cannot commit a completed reservation without the exact original row.
-- Query final row, not NEW's intermediate pre-close image.
CREATE FUNCTION iberfit_capture_authority.assert_canonical_completion() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r iberfit_capture_authority.reservations%rowtype; h private.cl360_history_v1%rowtype;
BEGIN
 SELECT * INTO r FROM iberfit_capture_authority.reservations WHERE fence=NEW.fence;
 IF NOT FOUND THEN RAISE EXCEPTION 'CAPTURE_RESERVATION_REMOVED'; END IF;
 IF r.completion_grant_sha IS NULL AND r.canonical_wire IS NULL THEN RETURN NULL; END IF;
 IF r.closed_at IS NULL OR r.canonical_wire IS NULL OR r.completion_grant_sha IS NULL
 OR r.canonical_proof IS DISTINCT FROM pg_catalog.jsonb_build_object('grant',r.completion_grant_sha,'record',r.completion_record_sha,'terminal',r.completion_terminal_sha)
 OR r.completion_record_sha IS DISTINCT FROM pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(r.canonical_wire,'UTF8')),'hex')
 THEN RAISE EXCEPTION 'CAPTURE_ATOMIC_COMPLETION_REQUIRED'; END IF;
 SELECT * INTO h FROM private.cl360_history_v1 WHERE owner_id=r.account_id AND client_id=r.client_id AND activity_id=r.activity_id;
 IF NOT FOUND OR h.digest IS DISTINCT FROM r.canonical_digest THEN RAISE EXCEPTION 'CAPTURE_CANONICAL_MISSING'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER canonical_completion_at_commit
 AFTER INSERT OR UPDATE ON iberfit_capture_authority.reservations
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 EXECUTE FUNCTION iberfit_capture_authority.assert_canonical_completion();
REVOKE ALL ON FUNCTION iberfit_capture_authority.assert_canonical_completion() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION iberfit_capture_authority.legacy_exclusive(jsonb),iberfit_capture_authority.canonical_context(jsonb),
 iberfit_capture_authority.canonical_read(jsonb),iberfit_capture_authority.canonical_write(jsonb,jsonb,text,jsonb),
 iberfit_capture_authority.canonical_recovery_read(jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
