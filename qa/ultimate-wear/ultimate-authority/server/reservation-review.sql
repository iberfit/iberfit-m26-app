-- CP18 REVIEW ONLY: not a migration; no execution until exact schema, role,
-- authentication/device registry and legacy signing path are inspected.
-- A dedicated backend DB role should receive only EXECUTE on reserve; no
-- mobile/frontend access and no new exposed schema. Run in one transaction.
BEGIN;
CREATE SCHEMA iberfit_capture_authority;
REVOKE ALL ON SCHEMA iberfit_capture_authority FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE iberfit_capture_authority.reservations (
  fence bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project text NOT NULL CHECK (project ~ '^[a-z0-9]{20}$'),
  account_id uuid NOT NULL,
  client_id uuid NOT NULL,
  session_id uuid NOT NULL,
  device text NOT NULL CHECK (device ~ '^[0-9a-f]{64}$'),
  capture_side text NOT NULL CHECK (capture_side IN ('PHONE','WATCH')),
  activity_id uuid NOT NULL,
  sport text NOT NULL CHECK (sport IN ('WALKING','RUNNING','CYCLING')),
  nonce text NOT NULL CHECK (nonce ~ '^[0-9a-f]{64}$'),
  issued_ms bigint NOT NULL CHECK (issued_ms BETWEEN 1 AND 8640000000000000-21600000),
  expires_ms bigint NOT NULL CHECK (expires_ms > issued_ms AND expires_ms-issued_ms <= 21600000),
  closed_at timestamptz,
  UNIQUE (project,activity_id),
  UNIQUE (project,device,nonce)
);
-- Scope is CLIENT, not logged-in account or device. Expiry NEVER frees it.
CREATE UNIQUE INDEX one_unresolved_capture_per_client ON iberfit_capture_authority.reservations(project,client_id) WHERE closed_at IS NULL;
ALTER TABLE iberfit_capture_authority.reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA iberfit_capture_authority FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA iberfit_capture_authority FROM PUBLIC, anon, authenticated, service_role;
-- Caller MUST derive account, client, session and device from verified auth,
-- consent, active registration and a fresh proof of possession. All params
-- remain internal. No API exposure. Never sign before transaction commits.
CREATE FUNCTION iberfit_capture_authority.reserve(
  p_project text,p_account uuid,p_client uuid,p_session uuid,p_device text,
  p_side text,p_activity uuid,p_sport text,p_nonce text,p_duration_ms bigint
) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE r iberfit_capture_authority.reservations%ROWTYPE; n bigint;
BEGIN
  IF p_duration_ms IS NULL OR p_duration_ms NOT BETWEEN 1 AND 21600000 THEN RAISE EXCEPTION 'CAPTURE_INVALID_DURATION'; END IF;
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
-- Deliberately no grant or close endpoint. CP19 must prove durable terminal
-- receipt + exact reservation + sensor shutdown (or explicitly authorized
-- recovery) and keep historical fence rows. Do not delete/recycle on expiry.
COMMIT;
