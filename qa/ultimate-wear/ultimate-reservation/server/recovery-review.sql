-- CP21 REVIEW ONLY. Apply on top of CP18 review schema in disposable QA.
-- NOT a production migration or public RPC. Real importer/registry/RLS required.
-- Database backend must authenticate/verify the exact device assertion before
-- calling cancel_unstarted, and check canonical history in this SAME transaction.
BEGIN;
CREATE TABLE iberfit_capture_authority.unstarted_tombstones (
  project text NOT NULL CHECK (project ~ '^[a-z0-9]{20}$'),
  account_id uuid NOT NULL, client_id uuid NOT NULL, session_id uuid NOT NULL,
  device text NOT NULL CHECK (device ~ '^[0-9a-f]{64}$'),
  activity_id uuid NOT NULL,
  sport text NOT NULL CHECK (sport IN ('WALKING','RUNNING','CYCLING')),
  nonce text NOT NULL CHECK (nonce ~ '^[0-9a-f]{64}$'),
  request_digest text NOT NULL CHECK (request_digest ~ '^[0-9a-f]{64}$'),
  closed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(project,activity_id), UNIQUE(project,device,nonce)
);
ALTER TABLE iberfit_capture_authority.unstarted_tombstones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON iberfit_capture_authority.unstarted_tombstones FROM PUBLIC, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION iberfit_capture_authority.reserve(
  p_project text,p_account uuid,p_client uuid,p_session uuid,p_device text,
  p_side text,p_activity uuid,p_sport text,p_nonce text,p_duration_ms bigint
) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE r iberfit_capture_authority.reservations%ROWTYPE; n bigint;
BEGIN
  IF p_duration_ms IS NULL OR p_duration_ms NOT BETWEEN 1 AND 21600000 THEN RAISE EXCEPTION 'CAPTURE_INVALID_DURATION'; END IF;
  -- Same exact activity lock as cancellation: a late reserve cannot cross a tombstone.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_project||'|'||p_activity::text, 72120));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_project||'|'||p_device||'|'||p_nonce, 72121));
  IF EXISTS (SELECT 1 FROM iberfit_capture_authority.unstarted_tombstones t
             WHERE t.project=p_project AND (t.activity_id=p_activity OR (t.device=p_device AND t.nonce=p_nonce)))
  THEN RAISE EXCEPTION 'CAPTURE_CANCELLED'; END IF;
  n := floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
  INSERT INTO iberfit_capture_authority.reservations(project,account_id,client_id,session_id,device,capture_side,activity_id,sport,nonce,issued_ms,expires_ms)
  VALUES(p_project,p_account,p_client,p_session,p_device,p_side,p_activity,p_sport,p_nonce,n,n+p_duration_ms)
  ON CONFLICT DO NOTHING RETURNING * INTO r;
  IF NOT FOUND THEN
    SELECT * INTO r FROM iberfit_capture_authority.reservations WHERE project=p_project AND activity_id=p_activity;
    IF NOT FOUND THEN RAISE EXCEPTION 'CAPTURE_BUSY_OR_CONFLICT'; END IF;
  END IF;
  IF r.closed_at IS NOT NULL OR r.expires_ms<=floor(extract(epoch FROM clock_timestamp())*1000)::bigint OR
     ROW(r.account_id,r.client_id,r.session_id,r.device,r.capture_side,r.sport,r.nonce,r.expires_ms-r.issued_ms)
     IS DISTINCT FROM ROW(p_account,p_client,p_session,p_device,p_side,p_sport,p_nonce,p_duration_ms)
  THEN RAISE EXCEPTION 'CAPTURE_BUSY_OR_CONFLICT'; END IF;
  RETURN concat_ws('|','IBERFIT_EXCLUSIVE_CAPTURE_V1',r.project,r.account_id,r.client_id,r.session_id,r.device,r.capture_side,r.activity_id,r.sport,r.nonce,r.fence,r.issued_ms,r.expires_ms);
END;
$$;
REVOKE ALL ON FUNCTION iberfit_capture_authority.reserve(text,uuid,uuid,uuid,text,text,uuid,text,text,bigint) FROM PUBLIC, anon, authenticated, service_role;
-- Only trusted transaction boundary; no bool from device that bypasses history checks.
-- Digest is independently computed from canonical request by caller.
CREATE FUNCTION iberfit_capture_authority.cancel_unstarted(
 p_project text,p_account uuid,p_client uuid,p_session uuid,p_device text,
 p_activity uuid,p_sport text,p_nonce text,p_request_digest text
) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE r iberfit_capture_authority.reservations%ROWTYPE;
 t iberfit_capture_authority.unstarted_tombstones%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p_project||'|'||p_activity::text, 72120));
 PERFORM pg_advisory_xact_lock(hashtextextended(p_project||'|'||p_device||'|'||p_nonce, 72121));
 SELECT * INTO t FROM iberfit_capture_authority.unstarted_tombstones
 WHERE project=p_project AND activity_id=p_activity;
 IF FOUND THEN
   IF ROW(t.account_id,t.client_id,t.session_id,t.device,t.sport,t.nonce,t.request_digest)
      IS DISTINCT FROM ROW(p_account,p_client,p_session,p_device,p_sport,p_nonce,p_request_digest)
   THEN RAISE EXCEPTION 'CAPTURE_CANCEL_CONFLICT'; END IF;
   RETURN 'IBERFIT_CAPTURE_CANCEL_V1|'||t.request_digest||'|TOMBSTONE_COMMITTED';
 END IF;
 SELECT * INTO r FROM iberfit_capture_authority.reservations
 WHERE project=p_project AND activity_id=p_activity FOR UPDATE;
 IF FOUND THEN
   IF r.closed_at IS NOT NULL OR
      ROW(r.account_id,r.client_id,r.session_id,r.device,r.capture_side,r.sport,r.nonce)
      IS DISTINCT FROM ROW(p_account,p_client,p_session,p_device,'WATCH'::text,p_sport,p_nonce)
   THEN RAISE EXCEPTION 'CAPTURE_CANCEL_CONFLICT'; END IF;
   UPDATE iberfit_capture_authority.reservations SET closed_at=clock_timestamp()
     WHERE fence=r.fence AND closed_at IS NULL;
   IF NOT FOUND THEN RAISE EXCEPTION 'CAPTURE_CANCEL_CONFLICT'; END IF;
 ELSE
   IF EXISTS(SELECT 1 FROM iberfit_capture_authority.reservations
      WHERE project=p_project AND device=p_device AND nonce=p_nonce)
   THEN RAISE EXCEPTION 'CAPTURE_CANCEL_CONFLICT'; END IF;
 END IF;
 -- If insertion fails, the reservation update rolls back as well.
 INSERT INTO iberfit_capture_authority.unstarted_tombstones
 (project,account_id,client_id,session_id,device,activity_id,sport,nonce,request_digest)
 VALUES(p_project,p_account,p_client,p_session,p_device,p_activity,p_sport,p_nonce,p_request_digest);
 RETURN 'IBERFIT_CAPTURE_CANCEL_V1|'||p_request_digest||'|TOMBSTONE_COMMITTED';
END $$;
REVOKE ALL ON FUNCTION iberfit_capture_authority.cancel_unstarted(text,uuid,uuid,uuid,text,uuid,text,text,text) FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
